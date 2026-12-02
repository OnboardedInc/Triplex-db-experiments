(ns triplex.gateway.removal-commit
  "[DX-ERA2] Removal on request that takes its log position at its own commit and checks its selection per subject
  (TX2_REMOVAL_SUBJECT_CHECK=1, default off), on a database guarded per account (TX2_REMOVAL_PER_ACCOUNT=1, moved).
  Why: guarded per account, other accounts' saves no longer pause during a removal, and the removal's database-wide
  check that the head had not moved since its selection retried it whenever any account committed in that window
  (mean tries e^(commits per second x window); 63 tries and 15 s on the toy, no upper limit). What the selection
  depends on is the selected subjects' own datoms, so the removal now proves at its serial point that none of them
  changed since its selection, and takes the next log position there (the journal rows and the log entry are written
  at a provisional position and stamp and rewritten by the installed function, exactly as the save commit function
  shifts a provisional position). A removal whose own subjects keep changing takes a short guard on those subjects only
  (their removal counters go negative, so every save of them fails its fence at the serial point) after
  `narrow-tries`, which bounds it: see era2/REMOVAL-PER-ACCOUNT.md section 13 for the proof and the bound.
  Rejected: keeping the head check (unbounded under load); pausing every save of the database or of the account (it
  refuses saves the removal cannot affect); a guard held through the authority only (a save admitted before it could
  still commit, so the bound would depend on the gateway's in-flight writes).
  Resolved lazily by early files (erase/erase! resolves it), and loaded at every gateway start by main's load hook
  (`answer-path-namespaces`, since the merge with the one branch's b75d15488): its load defines functions and reads
  environment settings, nothing else (era6/REMOVAL-ON-SAVE-LINE.md section 11).
  [DX-ERA3 second review] The order of a removal's steps is: intent (in the log), declaration (native), selection and
  commit (native), publication (log). Every stop leaves a removal the log shows as pending, which every gateway
  answers 503 for the writes it can reach and which any gateway completes (`complete-pending!`): the first derived
  write it refuses, any removal of another command, or its own resend. Rejected: the declaration before the intent
  (a stop between them left a native block no gateway could see, N1); a repair of such a block by any gateway (it
  cannot tell it from a removal between its two steps; with the intent first there is no such state)."
  (:require [clojure.data.json :as json] [datomic.api :as d]
            [triplex.gateway.authority-sql :as sql]
            [triplex.gateway.erase :as erase] [triplex.gateway.privacy :as privacy] [triplex.gateway.envelope :as envelope]
            [triplex.gateway.removal-scope :as removal-scope] [triplex.gateway.scope :as scope]
            [triplex.gateway.storage :as storage] [triplex.gateway.lean :as lean] [triplex.gateway.slim :as slim]
            [triplex.gateway.removal-ack :as removal-ack] [triplex.gateway.owner-root :as owner-root]
            ;; [DX-ERA6, the load hook's second commit] ordinary requires in place of four lazy lookups: both load
            ;; before this namespace on every path (stats with main; removal-repair needs only what this file needs)
            [triplex.gateway.stats :as stats] [triplex.gateway.removal-repair :as removal-repair]))

(def commit-ident :triplex.removal/commit-v1)
(def moved "TRIPLEX_REMOVAL_SUBJECT_MOVED")
;; Tries on the narrow check alone before the subject guard, and tries under the guard before the removal answers 503
;; and stays pending (resumable): at most 4 commit attempts. Under the guard only an unfenced write of the subject can
;; fail a try (an owner-root fold, once per subject); none was observed.
(def narrow-tries 2)
(def guarded-tries 2)
(defn- setting-ms
  "[DX-ERA7, the ninth review's V10] The whole number of milliseconds setting `k` holds, or `default` when it is unset.
  Any other text stops the gateway at start with a message that names the setting (read at load, by the load hook)."
  [k default]
  (let [v (System/getenv k)]
    (if (nil? v)
      default
      (try (Long/parseLong v)
           (catch NumberFormatException _
             (throw (IllegalArgumentException. (str k " must be a whole number of milliseconds; it is \"" v "\""))))))))

;; [DX-ERA3] How long the gateway waits for each of the removal's native transactions before it answers 503 (the
;; transaction may still land: the removal is then pending, declared and possibly committed). A var so a test can force
;; the wait to expire.
(def wait-ms (setting-ms "TX2_REMOVAL_WAIT_MS" 5000))

(defn transact!
  "One native transaction of the removal, waited for at most `wait-ms`. A refused step (a compare-and-set that lost a
  race, a guard) answers 503 like an expired wait: the removal stays pending and its next attempt completes it."
  [conn ops]
  (let [report (try (deref (d/transact-async conn ops) wait-ms ::timeout)
                    (catch Exception e
                      ;; [DX-ERA2 fifth pass] a refusal the removal expects (a guard, a lost compare-and-set) stays quiet;
                      ;; anything else is a fault and is counted and logged before it is answered 503
                      (when-not (re-find #"TRIPLEX_|cas-failed|unique-conflict|:db.error" (str e (.getCause e)))
                        ((requiring-resolve 'triplex.gateway.failures/note!) "removal-step" nil e))
                      (throw (ex-info "A native step of the removal was refused; it stays pending"
                                      {:status 503 :code "ErasureFrontierUnavailable" :removal-step-refused true} e))))]
    (when (= ::timeout report) (privacy/unavailable!))
    report))
(def tries-log (= "1" (System/getenv "TX2_REMOVAL_TRIES_LOG")))

;; [DX-ERA3 second review] A test seam for the stack run that kills a gateway at every step of a removal:
;; TX2_REMOVAL_TEST_PAUSE_AT names one step (intent, declared, committed, prepared, published); the gateway prints it
;; and waits there until it is killed, or for TX2_REMOVAL_TEST_PAUSE_MS when that is set (the lock-lost run). Unset
;; (the default): nothing happens.
(def pause-at (System/getenv "TX2_REMOVAL_TEST_PAUSE_AT"))
(def pause-ms (setting-ms "TX2_REMOVAL_TEST_PAUSE_MS" nil))
(defn- step! [k]
  (when (= pause-at k)
    (println "TRIPLEX_REMOVAL_PAUSED" k)
    (flush)
    (Thread/sleep (long (or pause-ms Long/MAX_VALUE)))
    (println "TRIPLEX_REMOVAL_RESUMED" k)
    (flush)))

(defn declared-seq
  "The declared sequence, or nil on a database that has none (moved by an earlier build, or its value retracted)."
  [db]
  (when (d/entid db :triplex.scope/removal-intent)
    (scope/value db (scope/entity db) :triplex.scope/removal-intent)))

(defn disagreement
  "[DX-ERA3 N5] How the native data and the published removal log disagree, or nil. The log's top is its head, or
  the prepared removal one past it. The data is never ahead of that top: a native removal committed or declared past
  it means the log is behind the data (restored from an older backup), and a declaration or release taken from that
  log could let in a write that read a removed value. The data may be behind the head only until the restore route
  replays the log."
  [db state]
  (let [c (removal-scope/native-seq db) dd (declared-seq db)
        h (:seq state) p (:pending-seq state)
        top (if (and (integer? p) (integer? h) (= p (inc h))) p h)]
    (cond
      (not (and (integer? c) (integer? h))) nil
      (or (> c top) (and (integer? dd) (> dd top))) {:code "RemovalLogBehind" :native c :declared dd :log h :pending p}
      (< c h) {:code "RemovalDataBehind" :native c :declared dd :log h :pending p})))

(defn refuse!
  "A typed 503 for a disagreement, naming the step that clears it."
  [{:keys [code native declared log pending]}]
  (throw (ex-info (str (if (= code "RemovalLogBehind")
                         (str "The removal log is behind the data (restored from an older backup?): put the current "
                              "removal log back, or rebuild it from the data (POST removal-log-rebuild); a declaration "
                              "the log does not show, left by an earlier build, is cleared by moving the database back "
                              "and forward. ")
                         "The data is behind the removal log: replay the log with the restore route. ")
                       "Native removal " native ", declared " declared ", log " log
                       (when (some? pending) (str ", pending " pending)))
                  {:status 503 :code code})))

(def may-turn-on
  "[DX-ERA2 fifth pass] TX2_REMOVAL_COMMIT_BOUNDARY=1 now means only: this process may turn the commit boundary on for a
  database guarded per account. What a request does depends on the database, never on this variable.
  [DX-ERA2 sixth pass] It allows the explicit move routes only (removal-commit-boundary, and removal-per-account on
  this process continuing to the commit boundary); a removal on this process no longer moves its database."
  (= "1" (System/getenv "TX2_REMOVAL_COMMIT_BOUNDARY")))

(def commit-boundary
  "Test seam only, nil in every gateway: the fourth review's in-process emulation of two gateways on different
  boundaries (era3/attack4.clj) sets it to true or false; nil means the database's own setting decides."
  nil)

(defn commit-boundary?
  "[DX-ERA2 fourth pass; fifth pass: a setting in the database] True when this database value removes at the commit:
  its database-wide erasure sequence holds -2 instead of the per-account sentinel -1. A removal then takes effect for
  every request at its commit in Datomic, not at its publication in the removal log: every request is served from the
  log's cut with every removal committed in the data past the log's head applied (`effective`); the log stays the
  acknowledged, ordered record and what a restore of older data replays. Read at each request's own position. The
  value is the one every write and removal fences on at Datomic's serial point, so a plan made before the setting
  changes is refused, and a build that does not know -2 refuses the database (see era2/REMOVAL-PER-ACCOUNT.md 18)."
  [db]
  (if (some? commit-boundary) commit-boundary (= -2 (scope/value db (scope/entity db) :triplex.scope/erasure-seq))))

(def ^:private natives (atom {}))
(defn native-entries
  "The removals committed in this database value, in log order (their transactions are in sequence order):
  {:entries [{:raw text :entry map}] :dense bool}, dense when the sequences are 1..n and each entry's previous seal is
  the one before it. Cached per database and extended from the newest record seen."
  [name db]
  (if-let [attr (d/entid db :triplex.tx/erasure-record)]
    (let [newest (first (d/rseek-datoms db :aevt attr))
          cached (get @natives name)
          still? (fn [c] (when (:last-e c)
                           (when-let [x (first (d/datoms db :eavt (:last-e c) attr))] (= (:v x) (:last-raw c)))))]
      (cond
        (nil? newest) {:entries [] :dense true}
        (and cached (= (:last-e cached) (:e newest)) (= (:last-raw cached) (:v newest))) cached
        :else
        (let [base (if (and cached (still? cached)) cached {:entries [] :dense true})
              more (->> (if (:last-e base) (rest (d/seek-datoms db :aevt attr (:last-e base))) (d/datoms db :aevt attr))
                        (take-while (fn [x] (= attr (:a x)))))
              result (reduce (fn [acc x]
                               (let [entry (json/read-str (:v x)) entries (:entries acc) prior (peek entries)
                                     ok (and (= (get entry "seq") (inc (count entries)))
                                             (= (get entry "previous") (if prior (privacy/sha256 (:raw prior)) privacy/zeros)))]
                                 {:entries (conj entries {:raw (:v x) :entry entry :e (:e x)
                                                          ;; the transaction's own position (after a restore the
                                                          ;; replayed record keeps its published position)
                                                          :position (or (scope/value db (:e x) :triplex.tx/position)
                                                                        (get entry "position"))})
                                  :dense (and (:dense acc) ok)
                                  :last-e (:e x) :last-raw (:v x)}))
                             base more)]
          (swap! natives assoc name result)
          result)))
    {:entries [] :dense true}))

(def ^:private removal-keys ["database" "seq" "previous" "commandId" "selectors"])
(defn- pending-of?
  "This committed entry is the removal the log holds as pending."
  [state entry]
  (and (:pending state) (= (select-keys entry removal-keys) (select-keys (:pending state) removal-keys))))

(defn- seal-at [state k]
  ;; the log's seal after its entry k (k <= head)
  (cond (zero? k) privacy/zeros
        (= k (:seq state)) (:seal state)
        :else (some (fn [e] (when (= k (get e "seq")) (privacy/sha256 (json/write-str e)))) (vals (:commands state)))))

(defn- union-mask [state entries]
  (let [mask (reduce @#'privacy/apply-entry {:seq 0 :erased {} :families #{} :commands {}} (map :entry entries))]
    (-> state (update :erased #(merge (:erased mask) %)) (update :families into (:families mask)))))

(defn effective
  "[commit boundary] The state a request is served from: the log's cut with every removal committed in the data past
  the log's head applied in order (the log behind or missing entries: served from the data). The data behind the log
  (older data restored): the log's cut, which masks more, and writes wait for the restore route. The two disagreeing
  on an entry: reads masked by both, writes refused."
  [name db state]
  (let [{:keys [entries dense]} (native-entries name db)
        c (count entries) h (:seq state)
        ;; [DX-ERA2 fourth pass] false past the data's last entry (the data behind the log): the stack's restore of
        ;; older data found this indexing past the end (an IndexOutOfBounds answered 400 GatewayError)
        agree (fn [k] (or (zero? k) (and (<= k c) (= (privacy/sha256 (:raw (entries (dec k)))) (seal-at state k)))))
        beyond (when (>= c h) (subvec entries h))]
    (cond
      (not dense) (assoc (union-mask state entries) :writes-refused "RemovalLogConflict")
      ;; the one removal in flight, committed but not yet published: masked for reads at its commit; its counters and
      ;; sequence wait for its publication (writes it can reach wait for it as on the log's boundary)
      (and (agree h) (= 1 (count beyond)) (pending-of? state (:entry (first beyond)))) (union-mask state beyond)
      (and (>= c h) (agree h)) (reduce @#'privacy/apply-entry state (map :entry beyond))
      (and (< c h) (agree c)) (assoc state :writes-refused "RemovalDataBehind")
      :else (assoc (union-mask state entries) :writes-refused "RemovalLogConflict"))))

;; ---- [DX-ERA2 sixth pass, V1 and V2 of the fifth review] the policy stored in Datomic is the only policy -------------
(def ^:private policy-schema
  [{:db/ident :triplex.scope/protection-policy :db/valueType :db.type/string :db/cardinality :db.cardinality/one}])

(defn- stored-text [db]
  (when (d/entid db :triplex.scope/protection-policy)
    (scope/value db (scope/entity db) :triplex.scope/protection-policy)))

(defn stored-policy
  "The database's own protection policy ({\"attributes\" [...] \"sealed\" bool \"added\" [...]}), or nil (a database
  moved per account by an earlier build, until its verified log's policy is adopted once). \"added\" lists the
  attributes added after the database was first protected (their values from before the addition may be in clear)."
  [db]
  (some-> (stored-text db) json/read-str))

(defn valid-attribute?
  "[DX-ERA2 seventh pass, X8] An attribute name the protection route accepts: a non-empty string outside the journal's
  own namespace (`:_tx/`). The restore route and adoption apply the same check to the log's copy."
  [a]
  (boolean (and (string? a) (seq a) (not (.startsWith ^String a ":_tx/")))))

(defn policy-behind
  "[DX-ERA2 seventh pass, X1] The attributes the log's copy lists (valid names only) that the database's stored policy
  lacks, or nil. The copy only grows (`sync-policy-copy!`), so this is a stored policy restored from before an
  addition: writes and removals wait for the restore route, which adds them back (`rebuild!`)."
  [state db]
  (when-let [p (when state (stored-policy db))]
    (not-empty (vec (remove (set (get p "attributes")) (filter valid-attribute? (:attrs state)))))))

(defn with-policy
  "The state with the database's stored policy (attributes, seal, attributes added later), never the log head's copy.
  A database with no stored policy keeps its verified head's (an earlier build's move, until adopted)."
  [state db]
  (if-let [p (when state (stored-policy db))]
    (cond-> (assoc state :attrs (set (get p "attributes")) :sealed (true? (get p "sealed")) :added (set (get p "added")))
      ;; [DX-ERA10, fix 2] attributes a declaration is checking (`check-and-add!`): their saves wait (`check-writes!`)
      (seq (get p "pending")) (assoc :policy-pending (set (get p "pending"))))
    state))

(defn served
  "The state a request on a database guarded per account is served from (removal-scope/request-cut).
  [DX-ERA2 seventh pass, X1] A stored policy that lacks an attribute the log's copy lists (data restored from before
  an addition) refuses writes, on both boundaries, until the restore route adds it back; reads are served."
  [name db state]
  (let [policy (with-policy state db) behind (policy-behind state db)]
  (cond-> (assoc (if (commit-boundary? db)
           (effective name db state)
           ;; [DX-ERA3 M1] the log's boundary: a pending removal already committed in the data is flagged; a read then
           ;; publishes it before it is served (main/route-handler, `publish-for-read!`), so a log copy put back with
           ;; that removal pending in it cannot answer its value again, and the removal still takes effect at its
           ;; publication
           (let [p (:pending-seq state) {:keys [entries]} (native-entries name db)]
             (cond-> state
               (and (integer? p) (= p (inc (:seq state))) (<= p (count entries)) (pending-of? state (:entry (entries (dec p)))))
               (assoc :committed-pending true))))
         ;; [DX-ERA2 sixth pass] the database's own policy, not the log's copy
         :attrs (:attrs policy) :sealed (:sealed policy) :added (:added policy)
         ;; [DX-ERA10, finding 5] the policy counter, read from the same database value as the policy: every write
         ;; planned with this policy fences on it (removal-scope/fence-op), so an addition committed after the plan
         ;; refuses the write at the serial point
         :policy-seq (removal-scope/native-account-seq db removal-scope/policy-account)
         :per-account true
         ;; [DX-ERA2 fifth pass] the value every write of this request fences on (-1, or -2 with the commit boundary)
         :erasure-sentinel (scope/value db (scope/entity db) :triplex.scope/erasure-seq)
         ;; [DX-ERA2 fifth pass, B5] the one value a cache keys on: it changes exactly when what a read may answer
         ;; changes. On the log's boundary the published sequence (a read publishes a committed removal first); with the
         ;; commit boundary the number of removals committed in this database value (it moves at the commit, while the
         ;; sequence and the tickets wait for the publication)
         :stamp (if (commit-boundary? db)
                  (max (long (:seq state)) (count (:entries (native-entries name db))))
                  (:seq state)))
    ;; [DX-ERA6 eighth pass, R3] only a save that writes one of these attributes waits (`check-writes!` with its
    ;; input): every other save is served, as reads are
    behind (assoc :policy-behind behind)
    ;; [DX-ERA10, fix 2] the same for an attribute a declaration is checking
    (:policy-pending policy) (assoc :policy-pending (:policy-pending policy)))))

(def ^:private read-publications (atom {}))
(defn publish-for-read!
  "[DX-ERA3 M1, the log's boundary] A read found its database's pending removal already committed in the data: the
  removal is published first (its gateway takes the removal lock; only the log is written), then the read is served
  from the published log. Each such read waits for the publication; none is served from the log before it."
  [name conn]
  (let [started (System/nanoTime) p (privacy/pending name)
        ;; [DX-ERA2 fifth pass] bounded: one publication per database runs at a time on this gateway (the readers that
        ;; find it running wait on it), and a reader waits at most `wait-ms` (the removal lock may be held by a live
        ;; but stalled removal on another gateway); then 503, and the publication goes on without it
        done (when p
               (let [job (get (swap! read-publications
                                     (fn [m] (if (some-> (get m name) future-done? not) m
                                               (assoc m name (future (erase/erase! name conn {"commandId" (get p "commandId")
                                                                                             "selectors" (get p "selectors")}))))))
                              name)]
                 (try (deref job wait-ms ::timeout)
                      ;; the publication's own refusal (typed) is the reader's answer; anything else (a gateway that
                      ;; cannot write the log, Z5 of the fourth review) is counted and answered a typed 503, never 400
                      (catch java.util.concurrent.ExecutionException e
                        (let [c (or (.getCause e) e)]
                          (if (instance? clojure.lang.ExceptionInfo c) (throw c)
                            (do ((requiring-resolve 'triplex.gateway.failures/note!) "read-publication" name c)
                                (privacy/unavailable!))))))))
        state (when-not (= ::timeout done)
                (try (first (removal-scope/request-cut name conn (erase/sync! conn)))
                     (catch clojure.lang.ExceptionInfo e (throw e))
                     (catch Exception e ((requiring-resolve 'triplex.gateway.failures/note!) "read-publication" name e)
                       (privacy/unavailable!))))
        ms (/ (- (System/nanoTime) started) 1.0e6)]
    ;; [DX-ERA2 fifth pass] each such wait is counted and logged (its distribution is measured on the stack)
    (stats/bump! [:removalReadWaits] 1)
    (println (json/write-str {"schema" "triplex.removal-read-wait.v1" "database" name "seq" (get p "seq") "ms" ms
                              "published" (boolean (and state (not (:committed-pending state)))) "timedOut" (= ::timeout done)}))
    (when (or (nil? state) (:committed-pending state)) (privacy/unavailable!))
    state))

(defn consistent?
  "Request time (removal-scope/request-cut): the data and the log agree, declarations included. With the commit boundary,
  served as long as nothing refuses writes (a transient disagreement is retried on a synced database first)."
  [name db state]
  (if (commit-boundary? db)
    (nil? (:writes-refused (effective name db state)))
    (and (removal-scope/consistent? db (:seq state) (:pending-seq state)) (nil? (disagreement db state)))))

(defn refuse-inconsistent!
  "After request-cut's retries: with the commit boundary the request is served (reads; writes are refused by
  `check-writes!`), else the typed disagreement when there is one, else 503."
  [name db state]
  (if (commit-boundary? db)
    [(served name db state) db]
    (do (when-let [b (and state (disagreement db state))] (refuse! b))
        (privacy/unavailable!))))

(declare written-protected)
(defn check-writes!
  "[commit boundary] A write on a state whose data is behind the log, or which disagrees with it, waits (typed 503).
  [DX-ERA6 eighth pass, R3 of the seventh review] With the save's input: a save that writes an attribute the log's
  copy lists and the stored policy lacks waits too (503 RemovalPolicyBehind, naming the attributes), since its value
  would be stored unprotected; every other save of every account is served. Before this pass every write of every
  account waited, whatever it wrote."
  ([state]
   (when-let [code (:writes-refused state)]
     (throw (ex-info (case code
                       "RemovalDataBehind" "The data is behind the removal log: replay the log with the restore route; reads are served meanwhile."
                       "The removal log and the data disagree on a removal: an operator must decide; reads are served meanwhile.")
                     {:status 503 :code code}))))
  ([state db input]
   (check-writes! state)
   (when-let [behind (seq (:policy-behind state))]
     (when (and (map? input) db)
       (let [hit (into (sorted-set) (map second) (written-protected db input (set behind)))]
         (when (seq hit)
           (throw (ex-info (str "This save writes " (clojure.string/join ", " hit) ", which the removal log's copy of the "
                                "protection policy lists and the database's stored policy lacks (data restored from before "
                                "an addition, or a name only the copy holds): it waits. The restore route adds them back; "
                                "removal-policy-copy-drop removes a name nobody added. Other saves and reads are served.")
                           {:status 503 :code "RemovalPolicyBehind"}))))))
   ;; [DX-ERA10, fix 2] a save of an attribute a declaration is checking waits until the declaration adds it or drops
   ;; it: answered 409 with a Retry-After header (seconds), nothing written. Its value then cannot land after the check
   ;; read the history and before the attribute is protected
   (when-let [pending (seq (:policy-pending state))]
     (when (and (map? input) db)
       (let [hit (into (sorted-set) (map second) (written-protected db input (set pending)))]
         (when (seq hit)
           (throw (ex-info (str "This save writes " (clojure.string/join ", " hit) ", which a declaration is adding to the "
                                "protection policy (it is checking that no value of it is stored yet): retry the save "
                                "shortly. Other saves and reads are served.")
                           {:status 409 :code "ProtectedAttributePending" :headers {"Retry-After" "1"}}))))))))

(defn- behind-cache?
  "This gateway verified a newer head than the log now shows, and the data still holds every removal it verified."
  [name db]
  (when-let [prior (get @privacy/cache name)]
    (when-let [wire (privacy/record-text name "head.json")]
      (and (< (get (json/read-str wire) "seq") (:seq prior))
           (>= (count (:entries (native-entries name db))) (:seq prior))))))

(defn- copy-changed?
  "[DX-ERA2 sixth pass] The log's head differs from the cut this gateway verified last only in its policy copy (another
  gateway rewrote it from the database), and is not behind it."
  [name]
  (when-let [prior (get @privacy/cache name)]
    (when-let [wire (privacy/record-text name "head.json")]
      (let [h (json/read-str wire)]
        (and (integer? (get h "seq")) (>= (long (get h "seq")) (long (:seq prior)))
             (or (not= (set (get h "attributes")) (:attrs prior)) (not= (get h "sealed") (:sealed prior))))))))

(defn log-cut
  "The published log's cut (pending removal included). With the commit boundary, a log put back behind a head this
  gateway verified is read again as it is, when the data still holds every removal verified (it is served from the
  data); otherwise refused as before (a restore of both the data and the log to an older copy).
  [DX-ERA2 sixth pass] A head whose policy copy was rewritten (by another gateway, from the database) is read again
  whole, and kept only when its chain is the one this gateway verified, up to it."
  [name db]
  (try (privacy/cut name db true)
       (catch clojure.lang.ExceptionInfo e
         (cond
           (copy-changed? name)
           (let [prior (get @privacy/cache name)]
             (swap! privacy/cache dissoc name)
             (let [c (privacy/cut name db true)]
               (if (= (:seal prior) (seal-at c (:seq prior))) c
                 (do (swap! privacy/cache assoc name prior) (throw e)))))
           (and (commit-boundary? db) (behind-cache? name db))
           (do (swap! privacy/cache dissoc name) (privacy/cut name db true))
           :else (throw e)))))

(defn typed-failure
  "The refusal request-cut throws after its retries: typed when the database is protected and its log is missing."
  [name db e]
  (if (and (privacy/enabled? db) (nil? (privacy/record-text name "head.json")))
    ;; [DX-ERA2 fifth pass, Z2] tagged: the gateway rebuilds the log from the data and the database's own policy once
    ;; this request has released its locks (main/route-handler), so a missing log refuses one request, not all
    (ex-info "The removal log is missing; this gateway rebuilds it from the data. Send the request again."
             {:status 503 :code "RemovalLogMissing" :removal-log-missing true})
    e))

(defn- pending-refusal
  "[DX-ERA3 N1] The refusal of a ticketed write that a removal in flight can reach. It is tagged so the gateway, once the
  write has released its locks, completes that removal before it answers (main/route-handler, `complete-pending!`)."
  []
  (ex-info (str "A removal this write's inputs can reach is in flight; this gateway completes it. "
                "Read the ticket again and send the write again.")
           {:status 503 :code "ErasureFrontierUnavailable" :removal-pending true}))

(defn ticket-intent-ops
  "[DX-ERA3 F1] A ticket naming no account read any account, so at Datomic's serial point it must find no removal
  committed since it (the committed sequence equals the ticket) and none declared since it (the declared sequence is
  where the gateway read it, never past the ticket). A removal of this version declares itself (moves the declared
  sequence) before it selects anything; a removal of an earlier version does not, and its commit is caught by the
  committed sequence [N3]. A database without a declared sequence (moved by an earlier build) is checked on the
  committed sequence only, until its first removal starts one [N2]. A delivery between databases carries the source
  database's ticket, which says nothing about this one [N4]: it is checked against this database's own cut instead
  [M2]. Tickets
  naming accounts are held by those accounts' counters in the fence (`removal-scope/fence-op`).
  [DX-ERA2 third pass] A write that this data already shows declared against (the declared sequence past its ticket,
  or a named account's counter negative) is refused here with the tagged refusal rather than at the serial point, so
  every refusal a declaration causes starts the removal's completion, not only the gateway's early one."
  [scope input db]
  (let [t (get input "erasureSeq") source (get input "erasureSourceDatabase")]
    (cond
      (not (contains? input "erasureSeq")) []
      (contains? input "erasureAccounts")
      (do (when (some (fn [a] (neg? (long (removal-scope/native-account-seq db a))))
                      (conj (vec (removal-scope/ticket-accounts input)) removal-scope/unscoped))
            (throw (pending-refusal)))
          [])
      ;; [DX-ERA3 M2] a ticket naming another database speaks for that database; this database's own removals are
      ;; still checked, at the sequence of this request's own cut (what today's rule does with its one sequence)
      :else (let [dd (declared-seq db)
                  t (if (and (some? source) (not= source privacy/*database*)) (:seq privacy/*cut*) t)]
              (when (and (integer? dd) (integer? t) (> dd t)) (throw (pending-refusal)))
              (cond-> [[:db/cas scope :triplex.scope/removal-seq t t]]
                (integer? dd) (conj [:db/cas scope :triplex.scope/removal-intent (min dd t) (min dd t)]))))))

(defn pending-touches?
  "[DX-ERA3 F1b] A ticketed write waits (503, as the database-wide rule answers) while a removal is in flight that can
  reach what it read: always for a ticket naming no account, else when the removal's accounts meet the ticket's or the
  unscoped account. The serial point enforces the same (`ticket-intent-ops`, the account counters); this answers it
  early with today's code. Here, not in removal_scope.clj, because a new top-level function there would renumber
  the generated names in the installed functions' texts loaded after it."
  [state input]
  (if (:per-account state)
    (if (:pending state)
      (if (contains? input "erasureAccounts")
        (boolean (some (set (conj (vec (removal-scope/ticket-accounts input)) removal-scope/unscoped)) (removal-scope/entry-buckets (:pending state))))
        true)
      false)
    false))

(defn refuse-pending!
  "[DX-ERA3 N1] The refusal of a ticketed write that a pending removal can reach. It is tagged so the gateway, once the
  write has released its locks, completes that removal before it answers (main/route-handler, `complete-pending!`):
  no pending removal outlives the first write it refuses by more than one completion."
  [state input]
  (when (pending-touches? state input)
    (throw (pending-refusal))))

(def commit-code
  ;; No #() and no syntax quote: the stored function text is the same on every gateway.
  '(let [{:keys [basis entities stamp rows record operation txid cols]} payload
         since (d/history (d/since db basis))
         owner-a (d/entid db :triplex.owner/version-owner)
         private-a (d/entid db :triplex.private/entity)
         touched (fn [e] (seq (d/datoms since :eavt e)))
         changed (fn [entity]
                   (let [e (d/entid db [:triplex.entity/id entity])]
                     (or (and e (touched e))
                         (and e owner-a (or (seq (d/datoms since :vaet e owner-a))
                                            (some (fn [link] (touched (:e link))) (d/datoms db :vaet e owner-a))))
                         (and private-a (or (seq (d/datoms since :avet private-a entity))
                                            (some (fn [r] (touched (:e r))) (d/datoms db :avet private-a entity)))))))]
     (when-let [entity (first (filter changed entities))]
       (throw (ex-info "TRIPLEX_REMOVAL_SUBJECT_MOVED" {:entity entity})))
     (let [value (fn [e a] (:v (first (d/datoms db :eavt e a))))
           position-a (d/entid db :triplex.tx/position)
           v2 (and (d/entid db :triplex.scope/head-version) (= 2 (value scope :triplex.scope/head-version)))
           newest (when v2 (let [datom (first (d/rseek-datoms db :aevt position-a (d/t->tx (d/basis-t db))))]
                             (when (and datom (= (:a datom) position-a)) (:e datom))))
           prior (value scope :triplex.scope/position)
           head (or (if v2 (when newest (value newest :triplex.tx/position)) prior) 0)
           latest (if v2 (when newest (value newest :triplex.tx/max-recorded-at)) (value scope :triplex.scope/max-recorded-at))
           position (inc head)
           at (max stamp (inc (long (or latest 0))))
           clock (double at)
           digits (format "%016d" position)
           rewrite (fn [text]
                     (let [id-end (+ 5 (Integer/parseInt (subs text 1 5) 16))
                           ref-end (+ id-end 36)
                           start (inc (+ ref-end (Integer/parseInt (subs text (- ref-end 4) ref-end) 16)))
                           values (assoc (json/read-str (subs text start))
                                         (:position cols) digits (:recorded-at cols) clock)
                           values (if (= ":_tx/instant" (nth values (:attribute cols)))
                                    (assoc values (:datetime cols) clock) values)]
                       (str (subs text 0 start) (json/write-str values))))
           entry (assoc (json/read-str record) "position" position "erasedAt" at)
           ops [{:db/id "datomic.tx" :triplex.tx/position position :triplex.tx/operation-id operation :triplex.tx/id txid
                 :triplex.tx/recorded-at clock :triplex.tx/max-recorded-at clock
                 :triplex.tx/erasure-record (json/write-str entry) :triplex.tx/journals ["privacy-journal"]}
                {:db/id "privacy-journal" :triplex.entity/id txid :triplex.journal/position position
                 :triplex.entity/rev position :triplex.entity/row (mapv rewrite rows)}]]
       (if v2 ops (conj ops [:db/cas scope :triplex.scope/position prior position])))))

(defn- install! [conn db]
  (if (d/entid db commit-ident) db
    (:db-after (transact! conn [{:db/ident commit-ident
                                 :db/fn (d/function {:lang :clojure :params '[db scope payload]
                                                     :requires '[[datomic.api :as d] [clojure.data.json :as json]]
                                                     :code commit-code})}]))))

(defn check-entities
  "The subjects whose selection must be complete at the serial point: every entity a selector names by entity ID. An
  assertion selector names one identity, which no later write can add to."
  [selectors]
  (vec (distinct (keep (fn [s] (get s "entityId")) selectors))))

(def columns
  (into {} (map (fn [[k c]] [k (.indexOf ^java.util.List privacy/columns c)]))
        {:position :recorded_position :attribute :attribute :datetime :value_datetime :recorded-at :recorded_at}))

(defn hold!
  "The subject guard: each subject's removal counter takes the pending removal's negated sequence, which no save's fence
  can expect, so every save of these subjects fails at Datomic's serial point until this removal commits (its commit
  sets the counters again). Other subjects and accounts are untouched."
  [conn entities s]
  ;; [DX-ERA3 second review] only while this removal is declared and uncommitted: a hold whose wait expired and that
  ;; lands after the commit would otherwise refuse the subjects' saves until another removal touches them
  (let [head (scope/entity (d/db conn))]
    (:db-after (transact! conn (into [[:db/cas head :triplex.scope/removal-seq (dec s) (dec s)]
                                      [:db/cas head :triplex.scope/removal-intent s s]]
                                     (removal-scope/counter-ops (map (fn [e] [e (- s)]) entities) nil))))))

(defn- held-accounts [db head]
  (set (json/read-str (or (scope/value db head :triplex.scope/removal-held) "[]"))))

(defn- ensure-declaration!
  "[DX-ERA3 N2] A database moved per account by an earlier build has no declared sequence (no attribute, or no
  value): install the attributes and start it at the committed sequence, before anything is declared."
  [conn db]
  (let [db (if (and (d/entid db :triplex.scope/removal-intent) (d/entid db :triplex.scope/removal-held)) db
             (removal-scope/install! conn db))]
    (if (some? (declared-seq db)) db
      (:db-after (transact! conn [[:db/cas (scope/entity db) :triplex.scope/removal-intent nil (removal-scope/native-seq db)]])))))

(defn declare!
  "[DX-ERA3 F1, F1b] The removal's first native transaction, after its intent is in the log and before it selects
  anything: the declared sequence (`:triplex.scope/removal-intent`) moves to the removal's sequence, and every account
  its selectors can reach takes the negated sequence on its counter. From this transaction on, a ticketed write that
  read any of those accounts (any account, for a ticket naming none) fails at Datomic's serial point
  (`ticket-intent-ops`, the fence's account guards) until the removal is published and the ticket is read again.
  Plain saves fence only on their own subjects and are not touched.
  [DX-ERA3 N5] It lands only while nothing is committed at or past its sequence (the committed sequence is checked in
  the same transaction), and a declaration already at its sequence is taken as its own only when its intent was in
  the log before this attempt (`current` holds it as pending): only then are that declaration's other accounts
  released. Anything else is refused before anything is written."
  [conn db current buckets s]
  (let [head (scope/entity db)
        dd (declared-seq db)
        c (removal-scope/native-seq db)
        own? (= s (get (:pending current) "seq"))
        earlier (if (= dd s) (held-accounts db head) #{})]
    (when-not (and (= c (dec s)) (integer? dd) (or (< dd s) (and (= dd s) own?)))
      (refuse! {:code "RemovalLogBehind" :native c :declared dd :log (:seq current) :pending (get (:pending current) "seq")}))
    (let [ops (-> [[:db/cas head :triplex.scope/removal-intent dd s]
                   [:db/cas head :triplex.scope/removal-seq (dec s) (dec s)]
                   [:db/add head :triplex.scope/removal-held (json/write-str (vec (sort buckets)))]]
                  (into (removal-scope/counter-ops nil (map (fn [b] [b (- s)]) buckets)))
                  (into (removal-scope/counter-ops nil (for [b earlier :when (not (contains? (set buckets) b))]
                                                         [b (removal-scope/bucket-seq current b)]))))]
      (:db-after (transact! conn ops)))))

(defn commit!
  "One try: the removal's native transaction through the installed function, which refuses it if a selected subject
  changed since `view` and otherwise gives it the next position."
  [conn view current entry held]
  (let [db (install! conn view)
        head (scope/entity db)
        s (get entry "seq")
        lost (removal-scope/entry-entities entry)
        payload {:basis (d/basis-t view) :entities (check-entities (get entry "selectors")) :stamp (get entry "erasedAt")
                 :rows (@#'erase/journal-rows entry) :record (json/write-str entry)
                 :operation (@#'erase/operation-id entry) :txid (get entry "txId") :cols columns}
        ;; A held subject or declared account that lost no value goes back to its sequence from the published log.
        lost-accounts (removal-scope/entry-buckets entry)
        released (removal-scope/counter-ops (for [e held :when (not (contains? lost e))] [e (removal-scope/entity-seq current e)])
                                            (for [b (held-accounts db head) :when (not (contains? lost-accounts b))]
                                              [b (removal-scope/bucket-seq current b)]))
        ops (-> [[commit-ident head payload]
                 {:db/id "privacy-claim" :triplex.claim/command-id (get entry "commandId") :triplex.claim/tx "datomic.tx"
                  :triplex.claim/tx-id (get entry "txId")}
                 [:db/cas head :triplex.scope/erasure-seq (scope/value db head :triplex.scope/erasure-seq)
                  (scope/value db head :triplex.scope/erasure-seq)]
                 [:db/cas head :triplex.scope/removal-seq (dec s) s]
                 ;; [DX-ERA3 second review] a commit lands only under its own declaration
                 [:db/cas head :triplex.scope/removal-intent s s]]
                (into (removal-scope/entry-ops entry))
                (into released))]
    (transact! conn ops)))

(defn- moved? [error]
  (some (fn [x] (= moved (ex-message x))) (take-while some? (iterate ex-cause error))))

;; [DX-ERA3 second review] The same removal: the same command and selectors at the same place in the log. Its
;; selection (identities, transaction ID) is the native commit's own: an attempt whose wait expired can commit after
;; a later attempt recorded a fresh selection, and the command's claim admits exactly one commit, checked at its
;; serial point. Rejected: requiring the stored intent's selection (that removal could then never be published).
(defn- same-removal [native entry]
  (= (select-keys native removal-keys) (select-keys entry removal-keys)))

(defn- native-record [db eid entry]
  (let [raw (scope/value db eid :triplex.tx/erasure-record) native (json/read-str raw)]
    (when-not (and (same-removal native entry) (= raw (json/write-str native))) (privacy/unavailable!))
    native))

(defn committed
  "A prepared removal already committed natively (stopped before publication): the stored entry, whose position and
  stamp were given at its commit."
  [db pending]
  (when-let [eid (d/entid db [:triplex.tx/operation-id (@#'erase/operation-id pending)])]
    (native-record db eid pending)))

(defn- intent-wire [name] (privacy/record-text name "pending.json"))
(def ^:private intent-lock (Object.))
(defn- put-intent!
  "[DX-ERA3 second review] Record the removal's intent only over the intent this removal last saw (`expected`, its
  stored text; nil: none), so two removals that both believe they hold the database's lock (one lost it) cannot replace
  each other's intent: the loser answers 503 and nothing of it is in the log. Returns the stored text."
  [name expected item & [head]]
  ;; [DX-ERA3 M5] the first intent is written only while the log's head is the one this removal read: a removal that
  ;; lost its lock cannot record an intent at a sequence another removal has published meanwhile
  (let [wire (json/write-str item)]
    (if sql/url
      (let [n (@#'sql/with-session
                (fn [c]
                  (if (nil? expected)
                    (@#'sql/execute! c (str "INSERT INTO triplex_removal.records(scope,record,payload) "
                                            "SELECT ?, 'pending.json', ? WHERE EXISTS (SELECT 1 FROM triplex_removal.records "
                                            "WHERE scope=? AND record='head.json' AND payload=?) "
                                            "ON CONFLICT (scope,record) DO NOTHING") [name wire name head])
                    (@#'sql/execute! c (str "UPDATE triplex_removal.records SET payload=? "
                                            "WHERE scope=? AND record='pending.json' AND payload=?") [wire name expected]))))]
        (when-not (= 1 n) (privacy/unavailable!)))
      (locking intent-lock
        (when-not (= expected (intent-wire name)) (privacy/unavailable!))
        (when (and (nil? expected) (not= head (privacy/record-text name "head.json"))) (privacy/unavailable!))
        (privacy/prepare! name item)))
    wire))

(defn publish!
  "Publish the committed entry. Its position and stamp were given at the commit, so the intent is first rewritten to
  the committed entry: the PostgreSQL authority publishes only an entry equal to the stored intent (it deletes the
  intent by its exact payload in the same transaction). A crash between the two leaves either form, and both are
  matched to the native commit on resume."
  [name conn current entry wire tries held started]
  (put-intent! name wire entry)
  (step! "prepared")
  (privacy/publish! name current entry)
  (step! "published")
  ;; [DX-ERA2 seventh pass, X10] every acknowledged removal, one line: the record outside both backups that the restore
  ;; procedure compares the start check's state lines with (a restore of the data and the removal authority to the same
  ;; backup is invisible to the gateway itself)
  ;; [DX-ERA6 eighth pass, R5] once per removal, whichever step publishes it (removal-ack)
  (removal-ack/acknowledged! name entry)
  (when tries-log
    (println (json/write-str {"schema" "triplex.removal-tries.v1" "seq" (get entry "seq") "tries" tries
                              "perAccount" true "subjectCheck" true "held" (boolean held)
                              "ms" (/ (- (System/nanoTime) started) 1.0e6)})))
  (erase/response (d/db conn) entry))

(defn- append-log!
  "[DX-ERA2 fourth pass] Append removals committed in the data to the log after its head, each exactly as its commit
  recorded it (its text is the entry its own publication would have written), dropping a pending intent of the same
  removal. Under the removal lock. Returns the log's new cut."
  [name db state entries]
  (loop [state state [x & more] entries]
    (if-not x state
      (let [k (get (:entry x) "seq") raw (:raw x) record (str "erase-" k ".json")
            prior-wire (:wire state)
            head (json/write-str (assoc (json/read-str prior-wire) "seq" k "seal" (privacy/sha256 raw)))
            pending (intent-wire name)
            drop (when pending
                   (let [p (json/read-str pending)]
                     (when (= (select-keys p ["seq" "commandId"]) (select-keys (:entry x) ["seq" "commandId"])) pending)))
            existing (privacy/record-text name record)]
        (when (and existing (not= existing raw)) (privacy/failure! 503 "RemovalLogConflict" "The removal log and the data disagree on a removal: an operator must decide"))
        (if sql/url
          (@#'sql/transaction!
            (fn [c]
              (when-not existing
                (@#'sql/execute! c "INSERT INTO triplex_removal.records(scope,record,payload) VALUES (?,?,?)" [name record raw]))
              (when-not (= 1 (@#'sql/execute! c (str "UPDATE triplex_removal.records SET payload=? "
                                                     "WHERE scope=? AND record='head.json' AND payload=?") [head name prior-wire]))
                (throw (java.sql.SQLException. "Removal authority moved during the catch-up")))
              (when drop
                (@#'sql/execute! c "DELETE FROM triplex_removal.records WHERE scope=? AND record='pending.json' AND payload=?" [name drop]))))
          (do (when-not existing (@#'privacy/save-record! name record raw))
              (@#'privacy/save-record! name "head.json" head)
              (when drop (@#'privacy/remove-record! name "pending.json"))))
        (println (json/write-str {"schema" "triplex.removal-log-catch-up.v1" "seq" k "droppedIntent" (boolean drop)}))
        ;; [DX-ERA6 eighth pass, R5] a removal published by the catch-up (another removal, a read, the rebuild route)
        (removal-ack/acknowledged! name (:entry x))
        (recur (privacy/cut name db true) more)))))

(defn- release-orphan!
  "[commit boundary] A declaration past every commit with no intent in the log (left by an earlier build, or a log put
  back to a copy from before the intent): nothing was committed under it, and a late commit under it is refused (it
  checks its own declaration), so it is released: the declared sequence back to the committed one, its accounts to
  the log's values."
  [conn db current]
  (let [head (scope/entity db) dd (declared-seq db) c (removal-scope/native-seq db)]
    (if (and (integer? dd) (integer? c) (> dd c) (nil? (:pending current)))
      (do (println (json/write-str {"schema" "triplex.removal-orphan-released.v1" "declared" dd "committed" c}))
          (:db-after (transact! conn (-> [[:db/cas head :triplex.scope/removal-intent dd c]
                                          [:db/cas head :triplex.scope/removal-seq c c]
                                          [:db/add head :triplex.scope/removal-held "[]"]]
                                         (into (removal-scope/counter-ops nil (for [b (held-accounts db head)]
                                                                                [b (removal-scope/bucket-seq current b)])))))))
      db)))

(defn catch-up!
  "[commit boundary] Under the removal lock, before anything else: the log brought up to the data (every removal
  committed past its head appended), an orphan declaration released; refused (typed) when the data is behind the log
  or the two disagree. Returns [db current]."
  [name conn db current]
  (let [{:keys [entries]} (native-entries name db)
        e (effective name db current)]
    (check-writes! e)
    (let [current (if (> (count entries) (:seq current)) (append-log! name db current (subvec entries (:seq current))) current)
          db (release-orphan! conn db current)]
      [db current])))

(declare complete-pending! adopt-policy! sync-policy-copy!)

(defn- turn-on-locked!
  "Under the database's removal lock, with no removal pending and the data and the log in agreement (the log's
  boundary rules): the one-way move to the commit boundary, one compare-and-set from -1 to -2. Every write and removal
  planned before it carries -1 and is refused at the serial point. Returns the database after it, or nil when it is
  not done now (already on, a removal pending, or the two disagreeing: the request then follows the log's boundary)."
  [name conn db]
  (let [head (scope/entity db) v (scope/value db head :triplex.scope/erasure-seq) cut (privacy/cut name db true)]
    (when (and (= removal-scope/sentinel v) (removal-scope/per-account? db) cut (nil? (:pending cut))
               (nil? (privacy/pending name)) (= (removal-scope/native-seq db) (:seq cut)) (nil? (disagreement db cut)))
      (transact! conn [[:db/cas head :triplex.scope/erasure-seq removal-scope/sentinel -2]])
      (println (json/write-str {"schema" "triplex.removal-boundary.v1" "database" name "boundary" "commit" "seq" (:seq cut)}))
      (erase/sync! conn))))

(defn turn-on!
  "[DX-ERA2 fifth pass] POST /v2/db/{db}/removal-commit-boundary: a process allowed to (TX2_REMOVAL_COMMIT_BOUNDARY=1)
  moves this database to the commit boundary, for good. A removal left pending is completed first; a removal in
  flight on another gateway holds the removal lock, so this waits for it. Idempotent."
  [name conn]
  (when-not may-turn-on
    (privacy/failure! 403 "RemovalBoundaryNotPermitted" "This process may not move a database to the commit boundary"))
  (when-not (removal-scope/per-account? (erase/sync! conn))
    (privacy/failure! 409 "NotGuardedPerAccount" "Move the database to removal per account first"))
  (complete-pending! name conn)
  (privacy/guard name
    (fn []
      (let [db (erase/sync! conn)]
        (if (commit-boundary? db)
          {:database name :boundary "commit" :changed false}
          (if (turn-on-locked! name conn db)
            {:database name :boundary "commit" :changed true}
            ;; [DX-ERA2 sixth pass] the rollout's refusal says what to clear first (the log or the data behind)
            (do (when-let [b (disagreement db (privacy/cut name db true))] (refuse! b))
                (privacy/unavailable!))))))))

(defn- pending!
  "[DX-ERA2 seventh pass, X7] The intent record, or nil; one that cannot be read (storage damage, state 11) answers the
  typed 503 a client retries, never the parser's exception (an untyped 400 a client takes as final). The rebuild route
  repairs it."
  [name]
  (try (privacy/pending name)
       (catch clojure.lang.ExceptionInfo e (throw e))
       (catch Exception e
         ((requiring-resolve 'triplex.gateway.failures/note!) "intent-unreadable" name e)
         (privacy/failure! 503 "ErasureFrontierUnavailable"
                           "The removal's intent record cannot be read; it is repaired by the rebuild route (removal-log-rebuild)"))))

(defn erase! [name conn input]
  (let [selectors (erase/selectors! input)
        command (get input "commandId")
        started (System/nanoTime)]
    ;; [DX-ERA3 N1] A removal of another command left pending is completed first, exactly as its own resend would.
    (when-let [p (pending! name)]
      (when-not (= command (get p "commandId")) (complete-pending! name conn)))
    (let [buckets (removal-scope/selector-buckets (d/db conn) selectors)]
      (when-not (log-cut name (d/db conn))
        (privacy/failure! 400 "EraseNotProtected" "Declare a protected scope first"))
      (privacy/guard name
        (fn []
          (removal-scope/with-bucket-guards name buckets
            (fn []
              (let [db (erase/sync! conn)
                    current (log-cut name db)
                    _ (when-not current (privacy/failure! 400 "EraseNotProtected" "Declare a protected scope first"))
                    ;; [DX-ERA2 fifth pass, Z2] the database's own policy (adopted from the log once)
                    db (adopt-policy! name conn db)
                    ;; [DX-ERA2 sixth pass] a removal no longer moves its database to the commit boundary on a process
                    ;; allowed to (the fifth pass did, at a database's first removal there): the move is the explicit
                    ;; route only, so the rollout decides when each database moves (page 19, the rollout procedure)
                    ;; [DX-ERA2 sixth pass] the log's copy of the policy rewritten from the database when it differs
                    current (sync-policy-copy! name db (log-cut name db))
                    ;; [DX-ERA2 seventh pass, X1] a stored policy older than the copy (a data restore from before an
                    ;; addition): the removal waits for the restore route, before anything is recorded or declared
                    _ (when-let [behind (policy-behind current db)]
                        (privacy/failure! 503 "RemovalPolicyBehind"
                                          (str "The database's protection policy lacks " (clojure.string/join ", " behind)
                                               ", which its removal log's copy lists (data restored from before they were added, "
                                               "or a name only the copy holds): run the restore route, which adds them back, or "
                                               "removal-policy-copy-drop for a name nobody added")))
                    ;; [DX-ERA2 fourth pass] with the commit boundary the log is first brought up to the data
                    [db current] (if (commit-boundary? db) (catch-up! name conn db current) [db current])
                    ;; [DX-ERA2 sixth pass] the selection uses the database's own policy, never the log's copy
                    current (with-policy current db)]
                (privacy/clear-completed! name current)
                (if-let [before (get-in current [:commands command])]
                  (do (when-not (= selectors (get before "selectors"))
                        (privacy/failure! 409 "EraseCommandConflict" "The command already used different selectors"))
                      ;; [DX-ERA6 eighth pass, R5] its client's 200 after another step published it
                      (removal-ack/acknowledged! name before)
                      (erase/response db before))
                  (let [pending (pending! name)
                        wire (when pending (intent-wire name))
                        ;; [DX-ERA2 sixth pass, V8] the same command resent with other selectors while it is pending: a
                        ;; terminal answer naming the pending removal (it completes as first sent); another command's
                        ;; removal still pending here (its completion above failed): retry later
                        _ (when (and pending (= command (get pending "commandId")) (not= selectors (get pending "selectors")))
                            (privacy/failure! 409 "EraseCommandConflict"
                                              (str "A removal of this command with other selectors is pending (sequence "
                                                   (get pending "seq") "); it completes as first sent")))
                        _ (when (and pending (not= [command selectors] [(get pending "commandId") (get pending "selectors")]))
                            (privacy/unavailable!))
                        _ (when (and (not pending) (d/entid db [:triplex.claim/command-id command]))
                            (privacy/failure! 409 "EraseCommandConflict" "The command identity is already claimed"))
                        s (inc (:seq current))
                        _ (when (and pending (not= s (get pending "seq"))) (privacy/unavailable!))
                        ;; [DX-ERA3 N5] before anything is recorded, declared or released: the data is not ahead of the log
                        ;; (with the commit boundary the catch-up above has already made it so)
                        _ (when-not (commit-boundary? db) (when-let [b (disagreement db current)] (refuse! b)))
                        checked (check-entities selectors)]
                    (if-let [native (and pending (committed db pending))]
                      (publish! name conn current native wire 0 false started)
                      (let [db (ensure-declaration! conn db)
                            ;; [DX-ERA3 N1] the intent first: from here on, every stop leaves a removal that every
                            ;; gateway sees as pending and any gateway completes
                            wire (or wire (put-intent! name nil (erase/make-entry name db current command selectors) (:wire current)))
                            _ (step! "intent")
                            view (do (declare! conn db current (vec buckets) s) (erase/sync! conn))
                            _ (step! "declared")
                            ;; A removal resumed after its guard was taken finds its subjects held and keeps them held.
                            held (into #{} (filter (fn [e] (= (- s) (removal-scope/native-entity-seq view e))) checked))
                            ;; [DX-ERA3 M3] a resumed removal takes its subject guard before its first commit attempt: its
                            ;; earlier attempts' tries are not counted across requests, and a subject saved while each
                            ;; slow commit is in flight would otherwise refuse every attempt
                            [view held] (if (and pending (empty? held) (seq checked))
                                          [(do (hold! conn checked s) (erase/sync! conn)) (set checked)]
                                          [view held])]
                        (loop [view view wire wire tries 1 held held]
                          (let [entry (erase/make-entry name view current command selectors)
                                _ (when-not (every? buckets (removal-scope/entry-buckets entry)) (privacy/unavailable!))
                                wire (put-intent! name wire entry)
                                ;; a commit refused at the serial point may be refused because an earlier attempt's commit
                                ;; (its wait expired) landed first: that commit is then the removal
                                outcome (try {:report (commit! conn view current entry held)}
                                             (catch Exception e
                                               (cond (moved? e) {}
                                                     (:removal-step-refused (ex-data e))
                                                     (if-let [native (committed (erase/sync! conn) entry)] {:native native} (throw e))
                                                     :else (throw e))))]
                            (cond
                              (:report outcome)
                              (let [after (:db-after (:report outcome))]
                                (step! "committed")
                                (publish! name conn current (native-record after (d/t->tx (d/basis-t after)) entry)
                                          wire tries (seq held) started))
                              (:native outcome) (publish! name conn current (:native outcome) wire tries (seq held) started)
                              (>= tries (+ narrow-tries guarded-tries)) (privacy/unavailable!)
                              (and (empty? held) (>= tries narrow-tries))
                              (do (hold! conn checked s) (recur (erase/sync! conn) wire (inc tries) (set checked)))
                              :else (recur (erase/sync! conn) wire (inc tries) held))))))))))))))))

(def ^:private completing (atom #{}))
(defn complete-pending!
  "[DX-ERA3 N1] Complete the removal the log holds as pending, exactly as its own resend would: its intent names its
  command and selectors, every native step is guarded at the serial point (declared and committed sequences,
  the command's claim), and its own client gets the same answer when it resends. Run by a gateway that refused a
  derived write because of it (after the write released its locks) and by a removal of another command. One at a
  time per database on this gateway; a failure leaves it pending for the next contact. Returns nothing."
  [name conn]
  (when-let [p (privacy/pending name)]
    (let [[before _] (swap-vals! completing conj name)]
      (when-not (contains? before name)
        (try
          (let [r (erase/erase! name conn {"commandId" (get p "commandId") "selectors" (get p "selectors")})]
            (println (json/write-str {"schema" "triplex.removal-completion.v1" "seq" (get p "seq") "outcome" "completed"
                                      "position" (:position r)})))
          ;; [DX-ERA2 sixth pass, V7] a completion that fails is counted (`completion`) and logged (one line a minute per
          ;; database and code), not only printed
          (catch Exception e ((requiring-resolve 'triplex.gateway.failures/note!) "completion" name e))
          (finally (swap! completing disj name)))))
    nil))

;; ---- [DX-ERA2 fifth pass] R2-2 of the save line's second review: a save framed before a removal of its subject ----
(defn- written-protected
  "The [entity attribute] pairs of the protected values this save writes (its new rows on a protected attribute).
  [DX-ERA6 ninth pass] Read from the save as the writers read it (storage/tx-data): its compact wire forms (the SDK's
  save-wire `assertions-first-v1` order, and `freshTexts`) normalized first. Until this pass the request was read as
  sent, so every save-wire or fresh-texts save to a database running the rule was refused 400 InvalidValue (\"Invalid
  compact row identities or retirements\"): the version 0.1 profile's SDK saves, per account and with the rule on."
  [db input attrs]
  (let [lean (storage/lean? db)
        input (storage/ordered-row-texts (storage/expand-fresh input lean))
        fresh (set (get input "newIds"))]
    (into #{} (comp (filter #(fresh (:id %))) (filter #(attrs (:attribute %))) (map (juxt :entity_id :attribute)))
          (storage/input-rows input lean fresh))))

(defn- names-value? [entry [e a]]
  (or (some (fn [x] (and (= e (get x "entityId")) (or (nil? (get x "attribute")) (= a (get x "attribute"))))) (get entry "selectors"))
      (some (fn [x] (and (= e (get x "entity")) (= a (get x "attribute")))) (get entry "identities"))))

(def ^:private entity-indexes (atom {}))
(defn- entity-index
  "Per database: entity ID -> the indexes (into the data's removal records, in log order) of the removals that name it
  by a selector or an identity. Extended when the records grew from the same prefix; rebuilt when they changed."
  [name entries]
  (let [cached (get @entity-indexes name)
        n (count entries)
        same-prefix? (and cached (<= (:n cached) n)
                          (or (zero? (:n cached)) (= (:last-raw cached) (:raw (entries (dec (:n cached)))))))
        base (if same-prefix? cached {:n 0 :by {}})
        by (reduce (fn [by i]
                     (let [e (:entry (entries i))
                           ids (distinct (concat (keep #(get % "entityId") (get e "selectors")) (keep #(get % "entity") (get e "identities"))))]
                       (reduce (fn [by id] (update by id (fnil conj []) i)) by ids)))
                   (:by base) (range (:n base) n))
        result {:n n :by by :last-raw (when (pos? n) (:raw (entries (dec n))))}]
    (when-not (= result cached) (swap! entity-indexes assoc name result))
    by))

(defn frame-tests
  "[DX-ERA6, the merged rule of the save line's third review, section 2] When was this save framed, as the tests a
  removal record must pass to be later than its frame. A save is framed at the EARLIEST of the points it states:
  - its first attempt's source (`frameSourceK`, which every replay carries): removals at a later position;
  - its own source (`sourceK`): removals at a later position;
  - the removal stamp the client held when it framed the save (`removalSeen`, the first attempt's on a replay):
    removals with a later sequence.
  A removal is later than the frame when it is later than any point stated. A replay whose first attempt stated no
  source (`frameSourceK` null) and that carries no stamp counts as framed before every removal, and so does a save that
  states none of the three. Returns a predicate on a native record ({:position .. :entry ..})."
  [input]
  (let [frame (get input "frameSourceK") source (get input "sourceK") seen (get input "removalSeen")
        tests (cond-> []
                (integer? frame) (conj (fn [x] (> (long (:position x)) (long frame))))
                (and (contains? input "frameSourceK") (not (integer? frame)) (not (integer? seen))) (conj (constantly true))
                (integer? source) (conj (fn [x] (> (long (:position x)) (long source))))
                (integer? seen) (conj (fn [x] (> (long (get-in x [:entry "seq"] 0)) (long seen)))))]
    (if (seq tests) (fn [x] (boolean (some #(% x) tests))) (constantly true))))

(defn- protected-writes
  "The [entity attribute] pairs of the protected values a save writes, under the database's own policy.
  [DX-ERA2 sixth pass] the database's own policy (an attribute added later counts from its addition); [seventh pass,
  E4 of DX-ERA4] read from the database when it holds one: the rule reads only the data's removal records, so it needs
  no read of the log (this read, unlike the request's own, was not retried)."
  [name db input]
  (let [stored (stored-policy db)
        attrs (if stored (set (get stored "attributes")) (or (:attrs (with-policy (privacy/cut name db true) db)) #{}))]
    (when (seq attrs) (written-protected db input attrs))))

(defn removal-after-source
  "The newest removal committed in the data AFTER this save was framed that names a protected value the save writes
  (by its selectors, so a subject with no value yet counts), or nil. From the data's own records, so it is the same on
  both boundaries and database-wide. When the save was framed: `frame-tests` (the earliest of the first attempt's
  source, its own source and the removal stamp it states; a save that states none counts as framed before every
  removal, the fourth review's Z7). A save sent again under a new command with a fresh source and a fresh
  `removalSeen` is a new save after the removal (case 3) and is not declined; under the same command it is (its
  command was recorded when it was declined)."
  [name db input]
  (let [later? (frame-tests input)]
    (do
      (let [w (protected-writes name db input)]
        (when (seq w)
          ;; [DX-ERA2 seventh pass, X9] only the removals that name an entity the save writes (an index per database,
          ;; extended from the newest record), newest first, instead of every removal ever made
          (let [{:keys [entries]} (native-entries name db)
                by-entity (entity-index name entries)
                candidates (sort > (distinct (mapcat #(get by-entity (first %)) w)))]
            (some (fn [i] (let [x (entries i)]
                            (when (later? x) (when (some #(names-value? (:entry x) %) w) (:entry x)))))
                  (take-while #(later? (entries %)) candidates))))))))

(def ^:private declined-schema
  [{:db/ident :triplex.removal/declined-command :db/valueType :db.type/string :db/cardinality :db.cardinality/one
    :db/unique :db.unique/identity}
   {:db/ident :triplex.removal/declined-by :db/valueType :db.type/string :db/cardinality :db.cardinality/one}])

(defn declined-keys
  "[DX-ERA6 ninth pass, S1 of the eighth review] The one key function of declined commands. Both rules record a
  declined command in this form and look it up through `declined-lookup-keys`: this namespace's merged rule, and
  storage.clj's save-line rule, which calls both through requiring-resolve. The form is the one a save of the command
  is stored in (`account-claims/stored-command`): the account's scoped form once the database's account setting is on
  and the request names its account, else as sent.
  Until this pass the merged rule recorded the scoped form whenever the request named its account, the setting on or
  off, and the save line the stored form, so each rule missed the other's record across the replay rule's seam and
  judged the resend by its fresh points (the review's S1: 4 of 4 named-account cases stored)."
  [db input]
  (let [form (requiring-resolve 'triplex.gateway.account-claims/stored-command)]
    (vec (distinct (for [c (keep #(get % "commandId") (get input "claims")) :when (string? c)]
                     (form db (get input "account") c))))))

(defn declined-lookup-keys
  "[DX-ERA6 ninth pass, S1] Every form a save's commands are looked up in as declined, by both rules: the recorded form
  (`declined-keys`) and, when the request names its account, both the account's scoped form and the form as sent, as
  `account-claims/find-claim` looks up a claim. A command declined before the account setting turned on was recorded
  as sent, and one the eighth pass's merged rule declined was recorded scoped with the setting off; both are found.
  A command recorded as sent refuses every account's save of it: a declined save was never committed, so nothing
  tells whose it was (a plain claim of no one account refuses every account's save the same way)."
  [db input]
  (let [account (get input "account")
        encode (requiring-resolve 'triplex.gateway.account-claims/encode)]
    (vec (distinct (concat (declined-keys db input)
                           (when (string? account)
                             (mapcat (fn [c] [(encode account c) c])
                                     (filter string? (keep #(get % "commandId") (get input "claims"))))))))))

(defn- declined-by [db input]
  (when (d/entid db :triplex.removal/declined-command)
    (some (fn [c] (when-let [e (d/entid db [:triplex.removal/declined-command c])]
                    (:v (first (d/datoms db :eavt e :triplex.removal/declined-by)))))
          (declined-lookup-keys db input))))

(defn current-stamp
  "[DX-ERA2 sixth pass, V3] The removal stamp and erasure sequence a served answer of this database would carry now, as
  headers ({\"x-triplex-removal-stamp\" .. \"x-triplex-erasure-seq\" ..}), or nil (not protected, or not readable now)."
  [name db]
  (try
    (when-let [cut (if (removal-scope/per-account? db) (served name db (log-cut name db)) (privacy/cut name db true))]
      {"x-triplex-erasure-seq" (str (:seq cut)) "x-triplex-removal-stamp" (str (or (:stamp cut) (:seq cut)))})
    (catch Exception _ nil)))

;; ---- [DX-ERA6 eighth pass] the owner's decisions of 2026-11-25: each behind its own switch, every default off ------
(defn switch
  "An option read from the environment variable `env`: \"1\" on, \"0\" off, unset (or anything else) `default`."
  [env default]
  (let [v (some-> (System/getenv env) clojure.string/trim)]
    (cond (= "1" v) true (= "0" v) false :else default)))

;; [The owner's decision (i) of 2026-11-25: the replay rule on by default] Since the ninth pass the rule is a value in
;; the database (`replay-rule?`), never a process setting (the eighth review's S1 and question 5: a rule held per
;; process disagreed with the data). This line is the default of the PERMISSION to turn a database's rule on: false
;; in this pass, true once reviewed (one line, which era2/gate.sh's `flip-i` arms test by changing it in a private
;; copy). TX2_REMOVAL_REPLAY_RULE=1 gives the permission and =0 withholds it whatever this says. What turning it on
;; changes: era6/REMOVAL-ON-SAVE-LINE.md section 7.
(def replay-rule-default false)

(def replay-rule
  "[DX-ERA6 ninth pass] Whether this process may turn a protected database's replay rule on, and does
  (`ensure-replay-rule!`): TX2_REMOVAL_REPLAY_RULE=1 yes, =0 no, unset `replay-rule-default`. It decides no request:
  every request runs the rule its database holds (`replay-rule?`). A process allowed to turns it on, for good, at the
  database's declaration of protection, before its first protected save, and through the operator's route
  (POST /v2/db/{db}/removal-replay-rule). The per-account option is not this permission: a database it moves per
  account runs the rule anyway (and keeps it if moved back), and one it does not move keeps its own value, so the
  option alone changes nothing on such a database (era2/gate.sh's paired log).
  [DX-ERA2 seventh pass, the sixth review's fact 1] With the rule off this gateway's replies and native log equal the
  one branch's."
  (switch "TX2_REMOVAL_REPLAY_RULE" replay-rule-default))

(def replay-rule-seam
  "Test seam only, nil in every gateway: true or false runs every request of this process with the rule on or off
  whatever its database holds, so one process can be a fleet that disagrees, or a build older than this one
  (era2/gate.clj `declined-seam`). nil: the database decides."
  nil)

(def ^:dynamic *replay-rule*
  "The rule of the request being served, read once from its database by main/route-handler, so every check of one
  request runs the same rule whatever another gateway turns on meanwhile (storage.clj's checks and the creation rule
  read it through `replay-rule?`). nil outside a request."
  nil)

(def replay-rule-attr :triplex.scope/replay-rule)

(defn replay-rule-stored?
  "Whether this database value holds the replay rule on (1 on its scope entity)."
  [db]
  (boolean (when (and db (d/entid db replay-rule-attr))
             (when-let [e (scope/entity db)] (= 1 (scope/value db e replay-rule-attr))))))

(defn replay-rule?
  "[DX-ERA6 ninth pass] Whether the replay rule runs for a request on `db`: the test seam when set, else the request's
  own rule (`*replay-rule*`, read once per request), else the database's: on when it is guarded per account or holds
  the rule on (`replay-rule-stored?`). Every gateway reading one database value reads the same rule, as with the
  commit boundary; turning it on is one-way. No fence at Datomic's serial point is needed: the rule changes how a save
  is judged, not what the data holds, a save judged by either rule is judged against every removal committed before
  its check, and both rules key declined commands alike (`declined-keys`)."
  [db]
  (cond (some? replay-rule-seam) replay-rule-seam
        ;; [DX-ERA6] main binds the request's read as a delay (read at most once, only when a check asks)
        (some? *replay-rule*) (let [r *replay-rule*] (if (delay? r) (boolean @r) r))
        :else (boolean (and db (or (removal-scope/per-account? db) (replay-rule-stored? db))))))

(defn turn-on-replay-rule!
  "Turns the database's replay rule on, for good: its attribute installed once, then 1 on the scope entity, one
  `triplex.removal-replay-rule.v1` line. Idempotent; two gateways at once both succeed. Returns the database value
  after it."
  [name conn]
  (let [db (d/db conn)]
    (if (replay-rule-stored? db)
      db
      (do (when-not (d/entid db replay-rule-attr)
            @(d/transact conn [{:db/ident replay-rule-attr :db/valueType :db.type/long :db/cardinality :db.cardinality/one}]))
          (let [db (d/db conn)]
            (when-not (replay-rule-stored? db)
              @(d/transact conn [[:db/add (scope/entity db) replay-rule-attr 1]])
              (println (json/write-str {"schema" "triplex.removal-replay-rule.v1" "database" name "rule" "on"})))
            (erase/sync! conn))))))

(defn ensure-replay-rule!
  "On a process allowed to (`replay-rule`): the protected database's rule turned on before a request is judged on it.
  Returns the database value to judge it on (`db` itself when nothing changed)."
  [name conn db]
  (if (and replay-rule (not (replay-rule-stored? db))) (turn-on-replay-rule! name conn) db))

(defn replay-rule-route!
  "[DX-ERA6 ninth pass] POST /v2/db/{db}/removal-replay-rule, on a process allowed to (the route exists only there): the
  database's rule turned on for good, before any save needs it. Takes nothing from the request."
  [name conn input]
  (when-not (and (map? input) (empty? input)) (privacy/failure! 400 "InvalidValue" "Expected {}"))
  (let [db (erase/sync! conn)
        before (replay-rule-stored? db)]
    (when-not (privacy/managed? name db) (privacy/failure! 400 "EraseNotProtected" "Declare a protected scope first"))
    (turn-on-replay-rule! name conn)
    {:database name :replayRule true :changed (not before)}))

(defn- framed? [input] (or (integer? (get input "sourceK")) (integer? (get input "removalSeen")) (contains? input "frameSourceK")))

(def ^:private decline-lines (atom {}))

(defn- decline!
  "Refuse the save with the terminal answer, carrying the database's current removal stamp (V3: a client that learns
  its stamp from answers, as the SDK does, learns it from this one too, and a save it frames after this answer is a
  new save, case 3).
  [DX-ERA6] What it writes, bounded: the save's commands recorded as declined (case 2: a later save under the same
  command is refused whatever it then states), each command once; a command already recorded writes nothing. (The
  sixth pass recorded only a save that stated a frame; the merged rule records every declined command.)"
  [name conn db input entry]
  ;; [DX-ERA6] the merged rule, point 3: a declined command is recorded whatever the save stated, so every later save
  ;; under it is declined (the save line's R3-3: a resend of the declined command as a new save). Bounded as before:
  ;; one record per command, never rewritten.
  ;; [DX-ERA6 ninth pass, S1] in the one form both rules record and look up (`declined-keys`)
  (let [fresh (vec (remove (fn [c] (and (d/entid db :triplex.removal/declined-command)
                                        (d/entid db [:triplex.removal/declined-command c])))
                           (declined-keys db input)))]
    (when (seq fresh)
      (when-not (d/entid db :triplex.removal/declined-command) @(d/transact conn declined-schema))
      @(d/transact conn (vec (for [c fresh] {:triplex.removal/declined-command c :triplex.removal/declined-by (get entry "txId")}))))
    ;; [DX-ERA2 seventh pass, X9] counted always; one line a minute per database, carrying the number not printed
    (stats/bump! [:removalDeclines] 1)
    (let [now (System/currentTimeMillis)
          [before _] (swap-vals! decline-lines (fn [m] (let [{:keys [at]} (get m name)]
                                                         (if (or (nil? at) (>= (- now at) 60000)) (assoc m name {:at now :suppressed 0})
                                                           (update-in m [name :suppressed] inc)))))
          prior (get before name)]
      (when (or (nil? prior) (>= (- now (:at prior)) 60000))
        (println (json/write-str {"schema" "triplex.removal-declined-save.v1" "database" name "operationId" (get input "operationId")
                                  "commands" (declined-keys db input) "recorded" (count fresh) "removal" (get entry "seq")
                                  "source" (get input "sourceK") "frameSource" (get input "frameSourceK") "removalSeen" (get input "removalSeen")
                                  "suppressedSinceLastLine" (:suppressed prior 0)}))))
    (throw (ex-info (if (framed? input)
                      (str "A removal of a subject this save writes committed after the save was framed (removal "
                           (get entry "seq") "); it is declined, and so is its command")
                      (str "A removal of a subject this save writes was committed (removal " (get entry "seq") ") and the "
                           "save does not say when it was framed (no frame source, no removalSeen); it is declined. A save "
                           "framed after this answer sends removalSeen with this answer's x-triplex-removal-stamp"))
                    {:status 409 :code "ErasureReplayDeclined" :headers (current-stamp name (erase/sync! conn))}))))

(defn already-stored?
  "[DX-ERA6 eighth pass, R6 and M4 of the seventh review, the save line's F1] The save is one the database already
  stored: its operation is committed, or one of its commands is claimed (for its account, when it names one). The rule
  then neither declines it nor records its command: the writer answers it exactly as with every option off (409
  OperationDuplicate, which the SDK resolves by reading the operation's receipt, or the command's own conflict)."
  [conn db input]
  (let [op (get input "operationId")
        find-claim (requiring-resolve 'triplex.gateway.account-claims/find-claim)
        account (get input "account")]
    (boolean
      (or (when (string? op) (d/entid db [:triplex.tx/operation-id op]))
          (some (fn [c] (when (string? c) (first (find-claim conn db c (when (string? account) account)))))
                (keep #(get % "commandId") (get input "claims")))))))

;; ---- [DX-ERA6 ninth pass, F4 of the eighth review] saves of a protected value that state no removal stamp ---------
;; Only `removalSeen` tells a frame-stating SDK from an older one: this branch's SDK states it on every save once the
;; rule is on (every answer carries the stamp, and an optimistic commit reads it first); an SDK older than the save
;; line, replaying across a removal with a fresh `sourceK`, states none and is stored by either rule (F4). Two halves:
;; with the rule on, every such save is counted and logged and none is refused; the refusal is a one-way value in the
;; database, turned on by an operator once the count has stayed 0 (`stamp-required!`), never a process setting.
(def stamp-required-attr :triplex.scope/stamp-required)

(defn stamp-required?
  "Whether this database value refuses a protected save that states no removal stamp (1 on its scope entity)."
  [db]
  (boolean (when (and db (d/entid db stamp-required-attr))
             (when-let [e (scope/entity db)] (= 1 (scope/value db e stamp-required-attr))))))

(def stamp-required-permitted
  "TX2_REMOVAL_STAMP_REQUIRED=1: this process may turn a database's stamp requirement on (its route exists only then).
  Default off."
  (switch "TX2_REMOVAL_STAMP_REQUIRED" false))

(defn- fenced?
  "A write the gateway fences with a ticket it checks against the current frontier, so the ticket is its frame: a
  settlement or derived-copy frame (`erasureSeq`, privacy/ensure-seq!, removal-scope/ensure-ticket!) or a delivery
  (`erasureSourceDatabase`, check-source!). An import is not: `writeClass` and `erasureReplay` are the caller's own
  labels."
  [input]
  (or (contains? input "erasureSeq") (contains? input "erasureSourceDatabase")))

(def ^:private stamp-lines (atom {}))

(defn stamp-check!
  "With the replay rule on, before the merged rule: a save that writes a protected value, states neither
  `removalSeen` nor `frameSourceK` and is not fenced (`fenced?`) is counted (`removalStampMissing`, on /health) and
  logged, one `triplex.removal-stamp-missing.v1` line a minute per database carrying the count. With the database's
  `stamp-required?` on it is then refused 409 RemovalStampRequired, carrying the current removal stamp (a client that
  frames its save again after this answer states it).
  [DX-ERA7, the ninth review's V2] A save stating `frameSourceK` (this SDK's and the one branch's, on every optimistic
  first attempt and replay, a fresh process's first save included) is judged by the merged rule at its earliest point,
  so it is neither counted nor refused; only an SDK older than the save line states neither."
  [name db input]
  (when (and (not (integer? (get input "removalSeen"))) (not (contains? input "frameSourceK")) (not (fenced? input)))
    (when (seq (protected-writes name db input))
      (stats/bump! [:removalStampMissing] 1)
      (let [now (System/currentTimeMillis)
            [before _] (swap-vals! stamp-lines (fn [m] (let [{:keys [at]} (get m name)]
                                                         (if (or (nil? at) (>= (- now at) 60000))
                                                           (-> m (assoc-in [name :at] now) (assoc-in [name :suppressed] 0) (update-in [name :count] (fnil inc 0)))
                                                           (-> m (update-in [name :suppressed] inc) (update-in [name :count] (fnil inc 0)))))))
            prior (get before name)]
        (when (or (nil? (:at prior)) (>= (- now (:at prior)) 60000))
          (println (json/write-str {"schema" "triplex.removal-stamp-missing.v1" "database" name "operationId" (get input "operationId")
                                    "count" (inc (long (:count prior 0))) "suppressedSinceLastLine" (:suppressed prior 0)
                                    "refused" (stamp-required? db)}))))
      (when (stamp-required? db)
        (throw (ex-info (str "This database requires the removal stamp on every save of a protected value: send "
                             "removalSeen with the x-triplex-removal-stamp of the answer this save was framed on")
                        {:status 409 :code "RemovalStampRequired" :headers (current-stamp name db)}))))))

(defn stamp-required!
  "[DX-ERA6 ninth pass, F4's second half] POST /v2/db/{db}/removal-stamp-required on a process allowed to
  (`stamp-required-permitted`; the route exists only there): the database refuses, for good, every protected save
  that states no removal stamp and is not fenced. Refused 409 ReplayRuleOff while the database's replay rule is off
  (no answer carries the stamp then). The operator turns it on once `removalStampMissing` has stayed 0 on every
  gateway for a window; the route does not read the counts (they are per process)."
  [name conn input]
  (when-not (and (map? input) (empty? input)) (privacy/failure! 400 "InvalidValue" "Expected {}"))
  (let [db (erase/sync! conn)
        before (stamp-required? db)]
    (when-not (privacy/managed? name db) (privacy/failure! 400 "EraseNotProtected" "Declare a protected scope first"))
    (when-not (replay-rule? db)
      (privacy/failure! 409 "ReplayRuleOff" "Turn the database's replay rule on first (removal-replay-rule)"))
    (when-not before
      (when-not (d/entid db stamp-required-attr)
        @(d/transact conn [{:db/ident stamp-required-attr :db/valueType :db.type/long :db/cardinality :db.cardinality/one}]))
      (let [db (d/db conn)]
        (when-not (stamp-required? db)
          @(d/transact conn [[:db/add (scope/entity db) stamp-required-attr 1]])
          (println (json/write-str {"schema" "triplex.removal-stamp-required.v1" "database" name "required" true})))))
    (erase/sync! conn)
    {:database name :stampRequired true :changed (not before)}))

(defn decline-check!
  "Before a save (both writers, every mode): refused 409 ErasureReplayDeclined when its command was declined by a
  removal, or when a removal of a subject it writes committed after its own frame source (case 1: the late frame),
  its commands then recorded as declined (case 2). Every refusal carries the current removal stamp.
  [DX-ERA6 eighth pass, R6] A save the database already stored is never declined (`already-stored?`).
  [DX-ERA6 ninth pass] Runs where the database's rule is on (`replay-rule?`); F4's count and refusal first
  (`stamp-check!`)."
  [name conn db input]
  (when (replay-rule? db)
  (when-not (already-stored? conn db input)
  (stamp-check! name db input)
  (when-let [by (declined-by db input)]
    (throw (ex-info (str "This save's command was declined by a removal (" by "); a new command is a new save")
                    {:status 409 :code "ErasureReplayDeclined" :headers (current-stamp name db)})))
  (when-let [entry (removal-after-source name db input)]
    (decline! name conn db input entry)))))

(def ^:dynamic *frame-input*
  "[DX-ERA6 eighth pass] The request's input as sent, bound by main/route-handler around the writers: with the replay
  rule on, the writers see it without `frameSourceK` (the save line's own first-source check must not decline what the
  merged rule lets through), and the creation rule still judges by every point the save stated."
  nil)

(defn creation-removal
  "[DX-ERA6 eighth pass, M1-c of the seventh review] The creation rule under the merged rule
  (subject-create/removed-creation? with the replay rule on): the removal in the log's cut that named this (entity,
  attribute) family and is later than the save's frame (`frame-tests`: the earliest of frameSourceK, sourceK and
  removalSeen; a save stating none counts as framed before every removal), or nil. A creation or an import frame of a
  new subject is judged exactly like every other save: the SDK's optimistic re-creation, which states removalSeen and
  no source, is stored once its stamp is newer than the removal."
  [state family input]
  (let [later? (frame-tests (merge input (select-keys *frame-input* ["frameSourceK"])))
        named? (fn [entry]
                 (or (some #(= family (vec %)) (get entry "families"))
                     (some #(= family [(get % "entity") (get % "attribute")]) (get entry "identities"))
                     (some #(= family (vec %))
                           ((requiring-resolve 'triplex.gateway.import-bound/removal-families) state (get entry "selectors")))))]
    (some (fn [entry] (when (named? entry) (when (later? {:position (get entry "position") :entry entry}) entry)))
          (vals (:commands state)))))

(defn after-refusal
  "After a save was refused at the serial point (409 CasConflict or ErasureFrontierChanged): when the cause is a removal
  of a subject it writes that committed after its frame source (case 1: the race), the same terminal answer as the
  late frame, and its commands recorded as declined (case 2). Any other answer is returned unchanged."
  [name conn input answer]
  (let [body (:body answer)
        code (when (= 409 (:status answer))
               (get (try (json/read-str (if (string? body) body (String. ^bytes body "UTF-8")))
                         (catch Exception e ((requiring-resolve 'triplex.gateway.failures/note!) "refusal-parse" name e) {}))
                    "code"))]
    ;; [DX-ERA6] and a refusal the save line's writers already answered ErasureReplayDeclined (a creation racing a
    ;; removal): its commands are recorded too when the merged rule finds the removal
    (if (and (#{"CasConflict" "ErasureFrontierChanged" "ErasureReplayDeclined"} code) (replay-rule? (d/db conn)))
      (let [db (erase/sync! conn)]
        ;; [DX-ERA6 eighth pass, R6] a save already stored keeps its own answer, and its command is not recorded
        (if-let [entry (when-not (already-stored? conn db input) (removal-after-source name db input))]
          (try (decline! name conn db input entry)
               (catch clojure.lang.ExceptionInfo e
                 ;; [DX-ERA2 sixth pass, V3] the current stamp, not the one the refused plan read
                 {:status 409 :headers (merge (:headers answer) (:headers (ex-data e)))
                  :body (json/write-str {:code "ErasureReplayDeclined" :message ((requiring-resolve 'triplex.gateway.reply/message) e name)})}))
          answer))
      answer)))

;; [The owner's decision (ii) of 2026-11-25: the 30-second completion worker under today's database-wide rule too]
;; false in this pass, true once reviewed (approved; this one line, tested by era2/gate.sh's `flip-ii` arms).
;; TX2_REMOVAL_WORKER_DATABASE_WIDE=1 turns it on and =0 off whatever this says; TX2_REMOVAL_WORKER_COMPLETE_MS still
;; sets the age (0 turns the worker's completion off). What turning it on changes: era6/REMOVAL-ON-SAVE-LINE.md
;; section 7.
(def worker-database-wide-default false)
(def worker-database-wide (switch "TX2_REMOVAL_WORKER_DATABASE_WIDE" worker-database-wide-default))

(def worker-complete-ms
  "[DX-ERA2 fifth pass] The key-shred worker completes a removal left pending longer than this many milliseconds
  since its intent, as its own resend would, so that neither its effect nor its keys wait for a client that went
  away. Part of the per-account rule: on with TX2_REMOVAL_PER_ACCOUNT=1 (30 s unless TX2_REMOVAL_WORKER_COMPLETE_MS
  says otherwise; 0 turns it off). Under the database-wide rule only when TX2_REMOVAL_WORKER_COMPLETE_MS is set, or
  with `worker-database-wide` (30 s)."
  (let [v (setting-ms "TX2_REMOVAL_WORKER_COMPLETE_MS" nil)]
    (cond (some? v) (when (pos? v) v)
          removal-scope/enabled 30000
          ;; [DX-ERA6 eighth pass, the owner's decision (ii)] and under the database-wide rule, with the switch on
          worker-database-wide 30000
          :else nil)))

(defn catalogue-writer-profile [db]
  ;; [DX-CAT2] Why: classify the live mark and scope bootstrap in one lookup before caching a writer profile.
  ;; Rejected: caching a missing mark on a bare database while another peer is still creating the scope.
  (let [marks (d/q '[:find [?mark ...]
                     :where (or-join [?mark]
                              (and [_ :db/ident :triplex.catalog/ready] [(ground :marked) ?mark])
                              (and [?a :db/ident :triplex.scope/key] [_ ?a _] [(ground :scope) ?mark]))] db)]
    (cond (some #{:marked} marks) :marked
          (some #{:scope} marks) :ordinary
          :else :opening)))

(defn- remember-writer-profile [views uri conn profile]
  (let [current (get views uri)]
    (if (and (identical? conn (:conn current))
             (not (#{:marked :ordinary} (:catalogue-writer current))))
      (assoc-in views [uri :catalogue-writer] profile)
      views)))

(defn writer-profile! [connections uri conn db]
  (let [view (@connections uri)
        known (:catalogue-writer view)]
    (cond
      (and (identical? conn (:conn view)) (#{:marked :ordinary} known)) known
      (instance? datomic.Connection conn)
      (let [profile (catalogue-writer-profile (or db (d/db conn)))]
        (when-not (= :opening profile)
          (swap! connections remember-writer-profile uri conn profile))
        profile)
      ;; [DX-CAT2] Why: a substitute for the connection seam cannot have native admission metadata.
      ;; Rejected: re-opening by URI or borrowing a registered profile from a different peer.
      :else :ordinary)))

(defn catalogue-writer-required! []
  (privacy/failure! 409 "CatalogueWriterRequired"
                    "Start the gateway with TX2_ATTRIBUTE_CATALOGUE=1 or retire catalogue admission before writing."))

(defn ensure-catalogue-writer! [connections uri conn db]
  (when (= :marked (writer-profile! connections uri conn db))
    (catalogue-writer-required!)))

(defn catalogue-writable? [connections name]
  (or privacy/catalogue-enabled?
      (let [uri ((requiring-resolve 'triplex.gateway.main/db-uri) name)
            conn ((requiring-resolve 'triplex.gateway.main/connection) uri)]
        (= :ordinary (writer-profile! connections uri conn nil)))))

(defn complete-stale!
  "[DX-ERA2 fifth pass] Called by the key-shred worker on every pass (envelope/maintain-keys!). With
  `worker-complete-ms` set, every database whose pending removal is older than it is completed (`complete-pending!`,
  guarded at the serial point like any resend); a failure is counted and logged and the next pass tries again.
  [DX-ERA2 seventh pass, X2 of the sixth review] A database missing from Datomic's catalog (deleted and being restored,
  or a catalog read that is stale) is skipped and counted (`worker-missing-database`): the worker never retires a log
  or deletes a key because of what the catalog says. Only the delete route retires a database's log and keys (V5)."
  []
  (when worker-complete-ms
    (let [existing (delay (set (d/get-database-names ((requiring-resolve 'triplex.gateway.main/db-uri) "*"))))]
      (doseq [name (@#'envelope/authority-scopes)]
        (try
          (when-let [p (privacy/pending name)]
            (when (> (- (System/currentTimeMillis) (long (get p "erasedAt" 0))) worker-complete-ms)
              (if-not (contains? @existing name)
                ((requiring-resolve 'triplex.gateway.failures/note!) "worker-missing-database" name
                 (ex-info "Not in the catalog; skipped (only the delete route retires a log)" {:code "DatabaseNotInCatalog"}))
                (when (catalogue-writable? @(requiring-resolve 'triplex.gateway.main/connections) name)
                    (println (json/write-str {"schema" "triplex.removal-worker-completion.v1" "database" name "seq" (get p "seq")
                                              "ageMs" (- (System/currentTimeMillis) (long (get p "erasedAt" 0)))}))
                    (complete-pending! name ((requiring-resolve 'triplex.gateway.main/connection)
                                             ((requiring-resolve 'triplex.gateway.main/db-uri) name)))))))
          (catch Exception e ((requiring-resolve 'triplex.gateway.failures/note!) "worker-completion" name e)))))))

(defn check-source!
  "[DX-ERA3 M4] A delivery's source database, checked under its lock (main/route-handler): a pending removal there
  refuses the delivery with the tagged 503 naming that database, so its gateway completes the source's removal; then
  the source's state (served as a request on it would be) must match the delivery's ticket."
  [source db ticket]
  (let [state (log-cut source db)]
    (when (and state (:pending state))
      (throw (ex-info (str "A removal is in flight in the delivery's source database; this gateway completes it. "
                           "Read the source's ticket again and send the delivery again.")
                      {:status 503 :code "ErasureFrontierUnavailable" :removal-pending true :removal-database source})))
    (let [state (if (and state (removal-scope/per-account? db)) (served source db state) state)]
      (if (and state (removal-scope/per-account? db))
        (if (commit-boundary? db) (check-writes! state) (privacy/verify-data! state db))
        (privacy/verify-data! state db))
      (privacy/ensure-seq! state ticket))))

;; ---- [DX-ERA2 fifth pass, Z2; sixth pass, V1, V2, V6] the policy in the database; the log a derived copy ----------
(defn- removed-attributes [entries]
  (into #{} (mapcat (fn [x] (map #(get % "attribute") (get (:entry x) "identities")))) entries))

(defn- covers!
  "A policy is taken (adopted from a verified head, or copied into the log) only when it covers every attribute the
  data's removals removed, and is sealed when the data holds sealed values."
  [name db policy]
  (let [attrs (set (get policy "attributes"))]
    (when-not (every? attrs (removed-attributes (:entries (native-entries name db))))
      (privacy/failure! 409 "ProtectionPolicyMismatch" "The policy does not cover every removed value's attribute"))
    (when (and (not (true? (get policy "sealed"))) (d/entid db :triplex.private/id) (seq (d/datoms db :aevt :triplex.private/id)))
      (privacy/failure! 409 "ProtectionPolicyMismatch" "The data holds sealed values"))))

(defn- verify-restore-authority! [name db state binding-required?]
  ;; [DX-CAT2] Why: a restore may reuse declarations from this database's verified authority.
  ;; Rejected: using admission or a matching scope name as proof that a log belongs to this database.
  (let [verified (removal-repair/verify-log name)
        id (get (some-> (:wire verified) json/read-str) "databaseId")]
    (when-not (and verified (= verified (dissoc state :pending-seq :pending)))
      (privacy/unavailable!))
    (when (if (nil? id) binding-required? (not= id (str (.id ^datomic.Database db))))
      (privacy/failure! 409 "ProtectionCatalogueNotReady"
                        "The removal authority could not be verified for this native database"))))

(defn prepare-restore! [name conn db]
  (let [state (privacy/cut name db true)
        ;; [DX-CAT2] Why: the database-wide policy exists only in the authority.
        ;; Rejected: assuming an unbound wide head leaves the native policy unchanged (there is no copy to compare).
        binding-required? (if (removal-scope/per-account? db)
                            (let [have (set (get (stored-policy db) "attributes"))]
                              (some (complement have) (filter valid-attribute? (:attrs state))))
                            true)]
    (verify-restore-authority! name db state binding-required?)
    ;; [DX-CAT2] Why: retire the old writer coverage before replay, even when the native ID survived.
    ;; Rejected: keeping READY after any portion of the original history may have been replaced.
    ((requiring-resolve 'triplex.gateway.attribute-catalogue/retire-locked!) name conn db)
    state))

(defn adopt-policy!
  "[DX-ERA2 sixth pass, V2] Once, for a database that holds no policy (moved per account by an earlier build): the
  policy of its log's head, taken only from a head that passes the log's own checks first (its database's own name,
  every entry's chain, the head's seal: `privacy/cut`) and that covers every removed value's attribute; nothing is
  stored before those checks. One compare-and-set from no policy, so two gateways adopting different logs cannot both
  win: the second is refused (503) and finds the first's policy on its next try. A database that holds a policy never
  takes one from the log (its log carries a copy derived from it, `sync-policy-copy!`). Returns the database value."
  [name conn db]
  (if (stored-policy db) db
    (if-let [cut (privacy/cut name db true)]
      (let [h (json/read-str (:wire cut))
            ;; [DX-ERA2 seventh pass, X8] only names the protection route accepts
            policy {"attributes" (vec (filter valid-attribute? (get h "attributes"))) "sealed" (true? (get h "sealed"))}]
        (when privacy/catalogue-enabled? (verify-restore-authority! name db cut true))
        (when (empty? (get policy "attributes"))
          (privacy/failure! 409 "ProtectionPolicyMismatch" "The log's head names no attribute the protection route accepts"))
        (covers! name db policy)
        (when-not (d/entid db :triplex.scope/protection-policy) (transact! conn policy-schema))
        (transact! conn [[:db/cas (scope/entity db) :triplex.scope/protection-policy nil (json/write-str policy)]])
        (println (json/write-str {"schema" "triplex.protection-policy-adopted.v1" "database" name}))
        (erase/sync! conn))
      db)))

(defn- write-head!
  "Replace the log's head, only over the head this step read (`expected`): the PostgreSQL authority compares in the
  statement, the file authority under the gateway's intent lock (as `put-intent!`). Anything else answers 503."
  [name expected head]
  (if sql/url
    (when-not (= 1 (@#'sql/with-session
                     (fn [c] (@#'sql/execute! c (str "UPDATE triplex_removal.records SET payload=? "
                                                     "WHERE scope=? AND record='head.json' AND payload=?") [head name expected]))))
      (privacy/unavailable!))
    (locking intent-lock
      (when-not (= expected (privacy/record-text name "head.json")) (privacy/unavailable!))
      (@#'privacy/save-record! name "head.json" head))))

(defn sync-policy-copy!
  "[DX-ERA2 sixth pass; seventh pass: the copy only grows] Under the removal lock: the log's head carries a copy of the database's policy (its attributes
  and seal), which the database-wide rule and the key pass read; a copy that differs (a log put back from before an
  addition, a head rebuilt by an earlier build) is rewritten from the database over the head it read. The copy is
  never an input while the database holds a policy. Returns the log's cut after it."
  [name db current]
  (let [p (when current (stored-policy db))]
    (if-not p current
      (let [h (json/read-str (:wire current))
            ;; [DX-ERA2 seventh pass, X1] the copy only grows: the union of the copy and the stored policy, never the
            ;; stored list alone (a stored policy restored from before an addition must not erase the addition's only
            ;; record; `policy-behind` then holds writes and removals until the restore route adds it back)
            have (vec (get h "attributes"))
            want (into have (remove (set have) (get p "attributes"))) sealed? (true? (get p "sealed"))]
        (if (and (= (set want) (set have)) (= sealed? (get h "sealed"))) current
          (do (covers! name db (assoc p "attributes" want))
              (write-head! name (:wire current) (json/write-str (assoc h "attributes" want "sealed" sealed?)))
              (println (json/write-str {"schema" "triplex.protection-policy-copy.v1" "database" name
                                        "attributes" (count want) "copyHad" (count (get h "attributes"))}))
              (swap! privacy/cache dissoc name)
              (privacy/cut name db true)))))))

(defn drop-copy-attributes!
  "[DX-ERA6 eighth pass, R3 of the seventh review] POST /v2/db/{db}/removal-policy-copy-drop {\"attributes\": [..]}:
  the way out of RemovalPolicyBehind that protects nothing new (the restore route's way out adds every name the copy
  lists to the stored policy, for good). Under the removal lock, every named attribute must be one the log's copy
  lists, the database's stored policy lacks, and no removal in the data or the log removed a value of; then the log's
  copy is rewritten without them, over the head this step read, and logged (triplex.protection-policy-copy-dropped.v1).
  A name a removal removed values of is refused: the copy is right about it, and the restore route is the way out.
  Anything else 409, nothing written. For an operator after a hand edit or storage damage of the log's head; a name
  that a data restore lost (an addition the service still declares) is added back by the service's own protection
  call or by the restore route instead."
  [name conn input]
  (let [attrs (when (map? input) (get input "attributes"))]
    (when-not (and (map? input) (= #{"attributes"} (set (keys input))) (vector? attrs) (seq attrs)
                   (every? string? attrs) (= (count attrs) (count (set attrs))))
      (privacy/failure! 400 "InvalidValue" "Expected {\"attributes\": [names the log's copy lists and the stored policy lacks]}"))
    (privacy/guard name
      (fn []
        (let [db (erase/sync! conn)
              p (or (stored-policy db) (privacy/failure! 409 "ProtectionPolicyUnknown" "The database holds no protection policy"))
              _ (swap! privacy/cache dissoc name)
              current (or (privacy/cut name db true) (privacy/failure! 400 "EraseNotProtected" "Declare a protected scope first"))
              h (json/read-str (:wire current))
              copy (vec (get h "attributes"))
              stored (set (get p "attributes"))
              removed (into (removed-attributes (:entries (native-entries name db)))
                            (mapcat (fn [e] (map #(get % "attribute") (get e "identities")))) (vals (:commands current)))]
          (doseq [a attrs]
            (when-not (some #{a} copy)
              (privacy/failure! 409 "ProtectionPolicyMismatch" (str a " is not in the removal log's copy of the policy")))
            (when (stored a)
              (privacy/failure! 409 "ProtectionPolicyMismatch" (str a " is in the database's stored policy: it stays protected")))
            (when (removed a)
              (privacy/failure! 409 "ProtectionPolicyMismatch"
                                (str "A removal removed values of " a ": the copy is right about it; run the restore route"))))
          (let [keep (vec (remove (set attrs) copy))]
            (write-head! name (:wire current) (json/write-str (assoc h "attributes" keep)))
            (swap! privacy/cache dissoc name)
            (println (json/write-str {"schema" "triplex.protection-policy-copy-dropped.v1" "database" name "dropped" attrs}))
            {:database name :dropped attrs :copy keep :stored (vec (get p "attributes"))}))))))

(defn- intent-state
  "The intent record as stored: nil (none), the intent, or ::unreadable (storage damage: not a removal's intent)."
  [name]
  (when-let [t (privacy/record-text name "pending.json")]
    (let [p (try (json/read-str t) (catch Exception _ nil))]
      (if (and (map? p) (integer? (get p "seq")) (string? (get p "commandId")) (vector? (get p "selectors"))) p ::unreadable))))

(defn- repair-intent!
  "[DX-ERA2 sixth pass, V6] An intent that cannot be read. One removal is in flight per database at a time (under its
  lock), so a removal committed in the data past the log's head is the one it stood for: the intent is deleted and the
  catch-up publishes that removal from the data's own record. With nothing committed past the head the removal never
  committed, so it was never acknowledged: its declaration (accounts and subjects held for it) is released and the
  intent deleted; its content is gone with the damaged record, so only its client's resend starts it again (its
  command and selectors are in the client's request). Neither path changes the policy or drops a published removal."
  [name conn db]
  (when (= ::unreadable (intent-state name))
    (let [h (some-> (privacy/record-text name "head.json") json/read-str)
          committed-past (> (count (:entries (native-entries name db))) (long (get h "seq" 0)))]
      (if sql/url (sql/delete! name "pending.json") (@#'privacy/remove-record! name "pending.json"))
      (swap! privacy/cache dissoc name)
      (println (json/write-str {"schema" "triplex.removal-intent-repaired.v1" "database" name
                                "committedPastTheHead" committed-past}))
      (when-not committed-past
        (when-let [current (privacy/cut name db true)] (release-orphan! conn db current))))))

(defn- repair-entries!
  "[DX-ERA2 sixth pass, V6] A published log that no longer verifies (an entry altered or lost): every entry is
  rewritten from the data's record of the same sequence, only when the data proves the whole published chain: its
  records are dense from 1 and the head's seal is the hash of the data's record at the head's sequence (each record
  carries its predecessor's hash). Nothing else is written; a head that does not match the data is refused (503
  RemovalLogConflict: put back a copy of the log)."
  [name db]
  (when-let [wire (privacy/record-text name "head.json")]
    (when (try (removal-repair/verify-log name) false (catch Exception _ true))
      (let [h (json/read-str wire) n (get h "seq") {:keys [entries dense]} (native-entries name db)]
        (when-not (and (= name (get h "database")) (integer? n) (pos? n) dense (>= (count entries) n)
                       (= (get h "seal") (privacy/sha256 (:raw (entries (dec n))))))
          (privacy/failure! 503 "RemovalLogConflict"
                            "The removal log does not verify and the data does not prove it: put back a copy of the log"))
        (let [fixed (vec (for [k (range 1 (inc n))
                               :let [raw (:raw (entries (dec k))) record (str "erase-" k ".json")]
                               :when (not= raw (privacy/record-text name record))]
                           (do (@#'privacy/save-record! name record raw) k)))]
          (swap! privacy/cache dissoc name)
          (println (json/write-str {"schema" "triplex.removal-log-entries-repaired.v1" "database" name "rewritten" fixed})))))))

(defn- rebuild-locked!
  "The rebuild route's work, under the removal lock: the log made what the data says. `repair?` (the route itself, an
  operator's call) also repairs storage damage first (V6)."
  [name conn repair?]
  (let [db (erase/sync! conn)
        {:keys [entries dense]} (native-entries name db)]
    (when-not (privacy/enabled? db) (privacy/failure! 400 "EraseNotProtected" "Declare a protected scope first"))
    (when-not dense (privacy/failure! 503 "RemovalLogConflict" "The data's removal records are not a dense chain"))
    (when repair? (repair-intent! name conn db) (repair-entries! name db))
    (let [db (erase/sync! conn) wire (privacy/record-text name "head.json")]
      (if wire
        ;; [DX-ERA2 sixth pass, V2] the head's own checks (its database's name, its chain and seal) BEFORE anything is
        ;; stored: a head from another database is refused here and adopts nothing
        (let [_ (swap! privacy/cache dissoc name)
              current (privacy/cut name db true)
              db (adopt-policy! name conn db)
              current (sync-policy-copy! name db current)
              e (effective name db current)
              _ (check-writes! e)
              h (:seq current)
              after (if (> (count entries) h) (append-log! name db current (subvec entries h)) current)]
          (privacy/clear-completed! name after)
          {:database name :seq (:seq after) :appended (- (:seq after) h) :written false})
        (let [policy (or (stored-policy db)
                         (privacy/failure! 409 "ProtectionPolicyUnknown"
                                           "The database holds no protection policy: put back a copy of this database's removal log head"))
              attrs (vec (get policy "attributes")) sealed? (true? (get policy "sealed"))]
          (covers! name db policy)
          (when-not sql/url
            (java.nio.file.Files/createDirectories (.getParent (privacy/path name "head.json"))
                                                   (make-array java.nio.file.attribute.FileAttribute 0)))
          (doseq [x entries] (@#'privacy/save-record! name (str "erase-" (get (:entry x) "seq") ".json") (:raw x)))
          (let [head {"database" name "seq" (count entries)
                      "seal" (if (seq entries) (privacy/sha256 (:raw (peek entries))) privacy/zeros)
                      "attributes" attrs "sealed" sealed?}]
            (@#'privacy/save-record! name "head.json"
             (json/write-str (if privacy/catalogue-enabled?
                               (assoc head "databaseId" (str (.id ^datomic.Database db)))
                               head))))
          (swap! privacy/cache dissoc name)
          (let [after (privacy/cut name db true)]
            (privacy/clear-completed! name after)
            (println (json/write-str {"schema" "triplex.removal-log-rebuilt.v1" "seq" (:seq after) "entries" (count entries)}))
            ;; [DX-ERA6 eighth pass, R5] every removal of a log written whole from the data
            (doseq [x entries] (removal-ack/acknowledged! name (:entry x)))
            {:database name :seq (:seq after) :appended (count entries) :written true}))))))

(defn rebuild-log!
  "[DX-ERA2 fourth pass; fifth pass: the policy from the database; sixth pass: storage damage] POST
  /v2/db/{db}/removal-log-rebuild: the removal log rebuilt from the data, under the removal lock. Every removal
  committed in Datomic carries its entry exactly as published, chained by its previous seal, so the log is the data's
  records in order. A log behind the data (any number of removals, or a copy with a removal pending in it) is caught
  up; a missing log is written whole from the data and the database's own policy; an unreadable intent or a published
  entry that no longer verifies is repaired from the data when the data proves it (V6, `repair-intent!`,
  `repair-entries!`). It takes nothing from the request, so any caller can only make the log what the data says.
  Refused when the data is behind the log (the restore route), when they disagree (the reconcile route), or, for a
  missing log, when the database holds no policy (an earlier build's move: put back a copy of this database's head)."
  [name conn input]
  (when-not (and (map? input) (empty? input))
    (privacy/failure! 400 "InvalidValue" "Expected {}: the policy is the database's own"))
  (privacy/guard name #(rebuild-locked! name conn true)))

(defn- copy-follows!
  "The log's copy rewritten from the stored policy at `db` (after an addition). Returns `db`."
  [name db]
  ;; [DX-ERA2 seventh pass] the copy follows the stored policy even when another writer changed the head between
  ;; this step's read and its write (the removal lock lost): read again and write again, at most three times
  (loop [k 0]
    (let [r (try (swap! privacy/cache dissoc name) (sync-policy-copy! name db (privacy/cut name db true)) nil
                 (catch clojure.lang.ExceptionInfo e (if (< k 2) ::again (throw e))))]
      (when (= ::again r) (recur (inc k)))))
  db)

(defn- add-attributes!
  "One compare-and-set of the stored policy: `extra` appended to its attributes and to its added list. Then the log's
  copy is rewritten from it. Returns the database value after it."
  [name conn db p extra]
  (let [next (assoc p "attributes" (into (vec (get p "attributes")) extra) "added" (into (vec (get p "added")) extra))]
    ;; [DX-ERA10, finding 5] the policy counter moves in the same transaction: a write planned with the policy before
    ;; this one is refused at the serial point (removal-scope/fence-op) and planned again under this one
    (transact! conn (into [[:db/cas (scope/entity db) :triplex.scope/protection-policy (stored-text db) (json/write-str next)]]
                          (removal-scope/counter-ops nil [[removal-scope/policy-account
                                                           (inc (removal-scope/native-account-seq db removal-scope/policy-account))]])))
    (println (json/write-str {"schema" "triplex.protection-policy-added.v1" "database" name "added" (count extra)}))
    (copy-follows! name (erase/sync! conn))))

(defn non-string-value
  "[DX-ERA6 eighth pass, R2 of the seventh review] The value type of a live value of `attr` in this database that is
  not a string, or nil. A protected attribute's values must be strings (privacy/validate-write!: 400
  ProtectedTypeUnsupported), so protecting an attribute that already holds numbers would refuse every later save of it,
  of every account, for good. One pass over every subject's live rows (the attribute is column 3 of every row text, so
  a row of another attribute is not decoded further); run only for an attribute being added to the policy, which is
  rare."
  [db attr]
  (let [owner-of (if (owner-root/installed? db) #(owner-root/owner-of db %) identity)
        eids (distinct (map (comp owner-of :e) (d/datoms db :aevt :triplex.entity/row)))]
    (some (fn [eid]
            (some (fn [x] (when-let [row (lean/decode-live attr (:v x))]
                            (when-not (= "string" (:value_type row)) (:value_type row))))
                  (lean/live-texts db eid nil)))
          eids)))

(defn non-string-value-since
  "[DX-ERA6 ninth pass, L1 of the eighth review] `non-string-value` over only the subjects whose rows were written after
  basis `t0`, on `db`: the row datoms of the transactions after `t0` in the log (its cost is those transactions', not
  the database's; a filtered `d/since` view walks every row datom). With a full scan at `t0` it covers every live
  value at `db`: a value is retracted, never changed, so one live now that was written at or before `t0` was live at
  `t0` and the scan there saw it."
  [conn db t0 attr]
  (let [owner-of (if (owner-root/installed? db) #(owner-root/owner-of db %) identity)
        row (d/entid db :triplex.entity/row)
        eids (distinct (for [{:keys [data]} (d/tx-range (d/log conn) (inc (long t0)) (inc (long (d/basis-t db))))
                             x data :when (and (:added x) (= row (:a x)))]
                         (owner-of (:e x))))]
    (some (fn [eid]
            (some (fn [x] (when-let [row (lean/decode-live attr (:v x))]
                            (when-not (= "string" (:value_type row)) (:value_type row))))
                  (lean/live-texts db eid nil)))
          eids)))

(defn- refuse-type! [a t]
  (privacy/failure! 409 "ProtectedTypeUnsupported"
                    (str a " already holds " t " values; only an attribute whose values are strings can be protected. "
                         "Nothing was added")))

;; ---- [DX-ERA10, fix 2] a declaration over an attribute that already holds values is refused ----------------------
;; Declaring protection over an attribute whose values are already stored left them stored as they were (in clear):
;; with the database-wide rule every read of such a row answered 503 (envelope/decode! refuses a stored value that is
;; not a sealed token: the server session's preparation, fault 26); per account they stayed readable but unprotected
;; (a removal masks them, with no key to delete). Every route that can declare now refuses such a declaration with
;; 409 ProtectedAttributeHoldsValues, before the attribute is protected: the trusted staging route (`staged-check!`)
;; and a per-account addition (`check-and-add!`). The public declaration route already refuses any scope that holds a
;; save (409 ProtectedScopeNeedsMigration, at the gateway and at Datomic's serial point), so it needs no check.

(defn- setting-rows
  "The positive whole number of row records setting `k` holds, or `default` when it is unset. Any other text stops
  the gateway at start with a message that names the setting (read at load, by the load hook)."
  [k default]
  (let [v (System/getenv k)
        n (when v (try (Long/parseLong (clojure.string/trim v)) (catch NumberFormatException _ 0)))]
    (cond (nil? v) default
          (pos? n) n
          :else (throw (IllegalArgumentException. (str k " must be a positive whole number of row records; it is \"" v "\""))))))

;; How many row datoms (assertions and retractions, in the history) one check may read before it refuses
;; (409 ProtectionCheckTooLarge, nothing declared): a per-account addition reads TX2_PROTECTION_CHECK_ROWS, the trusted
;; staging route TX2_PROTECTION_CHECK_STAGED_ROWS (the operator's, over a closed copy: set it to the copy's size to
;; check a large copy). Both default to `check-rows-default`, about two seconds of reading at the rate measured on the
;; toy (era10/DECLARATION-FIXES.md section 2.4); vars so a test can lower them.
(def check-rows-default 2000000)
(def check-rows (setting-rows "TX2_PROTECTION_CHECK_ROWS" check-rows-default))
(def check-rows-staged (setting-rows "TX2_PROTECTION_CHECK_STAGED_ROWS" check-rows-default))

(defn- string-end
  "The index just after the JSON string that starts at `i` (a quote) of `s`, or -1."
  ^long [^String s ^long i]
  (let [n (.length s)]
    (loop [j (inc i)]
      (cond (>= j n) -1
            (= \\ (.charAt s j)) (recur (+ j 2))
            (= \" (.charAt s j)) (inc j)
            :else (recur (inc j))))))

(defn row-attribute
  "Column 3 of a lean row text (its attribute), exactly as `slim/row-columns` reads it. A plain row's body is a JSON
  array: when its first four values are strings, column 3 is read there and the rest is not decoded. Any other row
  (packed, compressed, or another first value) is decoded whole."
  [^String text]
  (let [start (+ 5 (Integer/parseInt text 1 5 16)) ref-start (+ start 36)
        size (Integer/parseInt text (int (+ start 32)) (int ref-start) 16)
        b (+ ref-start size 1)
        n (.length text)
        fast (when (and (< b n) (= \[ (.charAt text b)) (not (.startsWith text "!1" (int (+ b 19)))))
               (loop [i (inc b) k 0]
                 (when (and (< i n) (= \" (.charAt text i)))
                   (let [e (string-end text i)]
                     (cond (neg? e) nil
                           (= k 3) (let [raw (subs text (inc i) (dec e))]
                                     (if (neg? (.indexOf raw "\\")) raw (json/read-str (subs text i e))))
                           (and (< e n) (= \, (.charAt text e))) (recur (inc e) (inc k))
                           :else nil)))))]
    (if (string? fast) fast (nth (slim/row-columns text) 3 nil))))

(defn holding-values
  "Which of `attrs` a row in `db`'s history holds: a value stored at any time, live or retracted. One pass over every
  row datom of the database's history (`:triplex.entity/row` in the AEVT index of the history view): an assertion is
  read for its attribute (column 3 of the row text, `row-attribute`), a retraction is counted and skipped. Lean rows have no index by
  attribute (row texts are indexed by their assertion ID; `:triplex.attr/key` is written for legacy rows only), so no
  narrower read is exact. Stops when every attribute is found, or when `limit` datoms are read and more are left.
  Returns {:rows n :holding #{..} :tooLarge bool :ms ..}."
  [db attrs limit]
  (let [want (set attrs) started (System/nanoTime)
        ^Iterable datoms (if (d/entid db :triplex.entity/row) (d/datoms (d/history db) :aevt :triplex.entity/row) [])
        it (.iterator datoms)
        r (loop [n 0 found (sorted-set)]
            (cond
              (= (count found) (count want)) {:rows n :holding found :tooLarge false}
              (not (.hasNext it)) {:rows n :holding found :tooLarge false}
              (>= n (long limit)) {:rows n :holding found :tooLarge true}
              :else (let [x (.next it)
                          a (when (:added x) (row-attribute (:v x)))]
                      (recur (inc n) (if (contains? want a) (conj found a) found)))))]
    (assoc r :ms (/ (- (System/nanoTime) started) 1.0e6))))

(defn- check-line! [name route attrs r]
  (println (json/write-str {"schema" "triplex.protection-check.v1" "database" name "route" route
                            "attributes" (count attrs) "rows" (:rows r) "ms" (:ms r)
                            "holding" (count (:holding r)) "tooLarge" (:tooLarge r)})))

(defn- refuse-holding!
  "409 for the attributes `bad` of a declaration: ProtectionCheckTooLarge when the check stopped at its bound, else
  ProtectedAttributeHoldsValues, naming them and the supported way."
  [bad too-large? setting limit]
  (let [names (clojure.string/join ", " bad)]
    (if too-large?
      (privacy/failure! 409 "ProtectionCheckTooLarge"
                        (str "Checking that " names " holds no stored value reads every row this database ever stored, "
                             "and it holds more than " limit " (" setting "): too many to check in a request. Nothing "
                             "was declared"))
      (privacy/failure! 409 "ProtectedAttributeHoldsValues"
                        (str names (if (next bad) " already hold" " already holds") " stored values, which a declaration "
                             "cannot seal: protecting it would leave them stored in clear. Protect a new attribute "
                             "instead and move the values to it (save each value under the new attribute, then retract "
                             "it from this one). Nothing was declared")))))

(defn staged-check!
  "erase/declare!'s call on the trusted staging route (a staged position), before anything is written: a database not
  yet protected whose history holds a value of a declared attribute is refused, 409 ProtectedAttributeHoldsValues;
  past `check-rows-staged` row datoms, 409 ProtectionCheckTooLarge. `db` is the value whose head position declare!
  compared with the staged position. The installed declaration refuses at Datomic's serial point when that position
  moved (erase/declare-code: 409 ProtectedScopeNeedsMigration), so a save that lands during this check refuses the
  declaration; a save planned before the declaration that lands after it is refused at the serial point by its own
  writer (TRIPLEX_ERASURE_FRONTIER: it carries no removal fence). An already protected database, or a list the route
  refuses anyway (400), reads nothing here."
  [name db attrs]
  (when (and (not (privacy/enabled? db)) (vector? attrs) (seq attrs) (every? string? attrs))
    (let [r (holding-values db attrs check-rows-staged)]
      (check-line! name "staged" attrs r)
      (cond
        (:tooLarge r) (refuse-holding! attrs true "TX2_PROTECTION_CHECK_STAGED_ROWS" check-rows-staged)
        (seq (:holding r)) (refuse-holding! (vec (:holding r)) false nil nil)))))

(defn- pending-add!
  "The first compare-and-set of a per-account addition: the attributes to check join the stored policy's \"pending\"
  list, and the policy counter (removal-scope/policy-account) moves in the same transaction. From this transaction on,
  every save of a pending attribute is refused before it is planned (`check-writes!`), and every save planned before
  it fails its fence at the serial point. Returns the database value after it: every value of a pending attribute
  that will ever be stored before the attribute is added is in it."
  ([conn db p attrs] (pending-add! conn db p attrs nil))
  ([conn db p attrs batch]
   (let [next (cond-> (assoc p "pending" (into (vec (get p "pending")) (remove (set (get p "pending")) attrs)))
                batch (assoc "pendingBatch" batch))]
     (:db-after (transact! conn (into [[:db/cas (scope/entity db) :triplex.scope/protection-policy (stored-text db) (json/write-str next)]]
                                      (removal-scope/counter-ops nil [[removal-scope/policy-account
                                                                       (inc (removal-scope/native-account-seq db removal-scope/policy-account))]])))))))

(defn- pending-finish!
  "The second compare-and-set: `checked` leave the pending list, `add` join the attributes (and the added list). The
  policy counter does not move: a save planned while they were pending that writes one of them was refused, so no save
  planned since the first compare-and-set can store a value of an added attribute in clear. Returns [db added] (an
  attribute the policy already lists is not added twice)."
  [name conn db checked add]
  (let [p (stored-policy db)
        add (vec (remove (set (get p "attributes")) add))
        left (vec (remove (set checked) (get p "pending")))
        next (cond-> (dissoc p "pending")
               privacy/catalogue-enabled? (dissoc "pendingBatch")
               (seq left) (assoc "pending" left)
               (seq add) (assoc "attributes" (into (vec (get p "attributes")) add) "added" (into (vec (get p "added")) add)))]
    (transact! conn [[:db/cas (scope/entity db) :triplex.scope/protection-policy (stored-text db) (json/write-str next)]])
    (let [db (erase/sync! conn)]
      (when (seq add)
        (println (json/write-str {"schema" "triplex.protection-policy-added.v1" "database" name "added" (count add)})))
      [(if (seq add) (copy-follows! name db) db) add])))

(defn- check-and-add!
  "Under the removal lock, a per-account addition of `extra` (the attributes the request names that the policy lacks),
  finishing `stale` (attributes a stopped declaration left pending) with it: the first compare-and-set marks them all
  pending; the history at that transaction is read (`holding-values`, bound `check-rows`); the second compare-and-set
  adds the clean ones and drops the rest. The request's own attributes are added all or none: when one holds a value,
  or the check stopped at its bound, none is added and the request is refused (409) after the second compare-and-set.
  A stale attribute is added when clean and dropped otherwise (it was never protected); dropping it never refuses this
  request. A stop between the two compare-and-sets leaves them pending: their saves wait (409, retryable) until the
  next declaration of this database, which finishes them. Returns [db added]."
  [name conn db p extra stale]
  (let [check (into (vec extra) stale)
        db1 (pending-add! conn db p check)
        r (holding-values db1 check check-rows)
        _ (check-line! name "addition" check r)
        holding (:holding r)
        bad (if (:tooLarge r) (vec extra) (filterv holding extra))
        add (if (:tooLarge r) [] (into (if (seq bad) [] (vec extra)) (remove holding stale)))
        [db2 added] (pending-finish! name conn db1 check add)]
    (when (seq stale)
      (println (json/write-str {"schema" "triplex.protection-pending-finished.v1" "database" name
                                "finished" (count stale) "added" (count (filter (set added) stale))
                                "tooLarge" (:tooLarge r)})))
    (when (seq bad) (refuse-holding! bad (:tooLarge r) "TX2_PROTECTION_CHECK_ROWS" check-rows))
    [db2 added]))

(defn- catalogue-generation! [name db]
  ((requiring-resolve 'triplex.gateway.attribute-catalogue/require-ready!) name db))

(defn- catalogue-holding! [name db generation attrs]
  (let [ready (catalogue-generation! name db)]
    (when-not (= generation (str (:generation ready)))
      (privacy/failure! 409 "ProtectionCatalogueNotReady" "The catalogue generation changed during declaration"))
    ;; [DX-CAT2] Why: the pending transaction freezes writes of these fields at its durable cut.
    ;; Rejected: using peer-local routing hints or reading current rows (retired assertions still count).
    (filterv (fn [a] (seq (d/datoms db :eavt (:eid ready) :triplex.catalog/seen a))) attrs)))

(defn- finish-catalogue-batch! [name conn db batch]
  (let [policy (stored-policy db)
        fields (get batch "fields")]
    (when-not (and (string? (get batch "id")) (= batch (get policy "pendingBatch"))
                   (vector? fields) (seq fields) (= fields (get policy "pending"))
                   (= (count fields) (count (set fields))) (every? valid-attribute? fields)
                   (not-any? (set (get policy "attributes")) fields))
      (privacy/unavailable!))
    (let [bad (catalogue-holding! name db (get batch "generation") fields)
          [db added] (pending-finish! name conn db fields (if (seq bad) [] fields))]
      [db added bad])))

(defn- catalogue-check-and-add! [name conn db policy attrs]
  (when (or (seq (get policy "pending")) (get policy "pendingBatch")) (privacy/unavailable!))
  ((requiring-resolve 'triplex.gateway.attribute-catalogue/checkpoint!) name db)
  ;; [DX-CAT2] Why: bind the complete request to its generation and distinguish two declarations of the same fields.
  ;; Rejected: inferring batch boundaries from the flat save-refusal list after an interruption.
  (let [batch {"id" (str (java.util.UUID/randomUUID))
               "generation" (str (:generation (catalogue-generation! name db)))
               "fields" attrs}
        pending (pending-add! conn db policy attrs batch)
        [db added bad] (finish-catalogue-batch! name conn pending batch)]
    (when (seq bad) (refuse-holding! bad false nil nil))
    [db added]))

(defn- catalogue-copy-needed? [name policy]
  (let [head (some-> (privacy/record-text name "head.json") json/read-str)]
    (or (nil? head)
        (not= (get policy "sealed") (get head "sealed"))
        (some (complement (set (get head "attributes"))) (get policy "attributes")))))

(defn- catalogue-policy-work? [name db policy]
  (and policy (removal-scope/per-account? db)
       ((requiring-resolve 'triplex.gateway.attribute-catalogue/ready) name db)
       (or (get policy "pendingBatch") (seq (get policy "pending")) (catalogue-copy-needed? name policy))))

(defn- recover-catalogue-policy-locked! [name conn db]
  (let [policy (stored-policy db)]
    (when (catalogue-policy-work? name db policy)
      (let [after (cond
                    (get policy "pendingBatch")
                    (first (finish-catalogue-batch! name conn db (get policy "pendingBatch")))

                    ;; [DX-CAT2] Why: early builds recorded a flat list that can combine several requests.
                    ;; Rejected: granting any part of a request whose original batch cannot be recovered.
                    (seq (get policy "pending"))
                    (first (pending-finish! name conn db (get policy "pending") []))

                    :else db)
            current (stored-policy after)]
        ;; [DX-CAT2] Why: the finishing CAS may have landed before the authority copy was published.
        ;; Rejected: treating an empty pending list as proof that publication happened.
        (when (catalogue-copy-needed? name current)
          (if (privacy/record-text name "head.json")
            (copy-follows! name after)
            (rebuild-locked! name conn false)))))))

(defn- recover-catalogue-policy! [name conn]
  (let [observed (d/db conn)]
    (when (or ((requiring-resolve 'triplex.gateway.attribute-catalogue/pending-retirement) name observed)
              (catalogue-policy-work? name observed (stored-policy observed)))
      (privacy/guard name
        (fn []
          (let [db (erase/sync! conn)]
            (or ((requiring-resolve 'triplex.gateway.attribute-catalogue/resume-retirement-locked!) name conn db)
                (recover-catalogue-policy-locked! name conn db))))))))

(defonce ^:private catalogue-recovery-cursor (atom nil))

(defn recover-catalogue-policies! [names]
  (when privacy/catalogue-enabled?
    (let [work (locking catalogue-recovery-cursor
                 (let [[earlier later] (split-with (fn [name] (not (pos? (compare name @catalogue-recovery-cursor))))
                                                   (sort (distinct names)))
                       selected (vec (take 8 (concat later earlier)))]
                   (when-let [last-name (peek selected)] (reset! catalogue-recovery-cursor last-name))
                   selected))]
      ;; [DX-CAT2] Why: rotate through at most eight scopes per pass, even after a candidate fails.
      ;; Rejected: scanning application rows or depending on a peer-local queue from the stopped gateway.
      (doseq [name work]
        (try (recover-catalogue-policy! name ((requiring-resolve 'triplex.gateway.main/connection)
                                               ((requiring-resolve 'triplex.gateway.main/db-uri) name)))
             (catch Exception e ((requiring-resolve 'triplex.gateway.failures/note!) "catalogue-policy-recovery" name e)))))))

;; [The owner's decision (iii) of 2026-11-25: protected attributes on an unsealed database are refused outside tests]
;; false in this pass, true once reviewed (approved; this one line, tested by era2/gate.sh's `flip-iii` arms).
;; TX2_PROTECTION_SEALED_ONLY=1 turns it on and =0 off whatever this says. What turning it on changes:
;; era6/REMOVAL-ON-SAVE-LINE.md section 7.
(def protection-sealed-only-default false)
(def protection-sealed-only (switch "TX2_PROTECTION_SEALED_ONLY" protection-sealed-only-default))
(def unsealed-for-tests
  "TX2_PROTECTION_UNSEALED_FOR_TESTS=1: the test-only override of `protection-sealed-only` (unsealed protection
  accepted as before, one `triplex.protection-unsealed.v1` line with \"override\": true per declaration). Never set
  it in a deployment."
  (= "1" (some-> (System/getenv "TX2_PROTECTION_UNSEALED_FOR_TESTS") clojure.string/trim)))

(defn- unsealed-line [name attrs extra]
  (println (json/write-str (merge {"schema" "triplex.protection-unsealed.v1" "database" name
                                   "attributes" (vec (sort attrs))}
                                  extra))))

(def unsealed-warning
  "The answer's field on a declaration that an existing unsealed database keeps."
  {"code" "UnsealedProtection"
   "message" (str "This database protects attributes without sealing them (their values are stored in clear and a "
                  "removal masks them; it has no key to delete). It keeps working; protect new attributes in a sealed "
                  "database.")})

(defn unsealed-protection!
  "[The owner's decision (iii)] Called by both protection routes before anything is written, with the database's
  current policy (`existing`: {:attrs [...] :sealed bool}, nil when it protects nothing yet) and the request. With
  `protection-sealed-only` and an unsealed request:
  - the override (`unsealed-for-tests`): accepted as before; one line;
  - nothing protected yet: 409 ProtectionNeedsSeal, nothing written;
  - an existing unsealed policy, the request adding an attribute: 409 ProtectionNeedsSeal, nothing written;
  - an existing unsealed policy, the request adding none: accepted (the database keeps working); one
    `triplex.protection-unsealed.v1` line and the answer's `warning` field (`unsealed-warning`), which this returns.
  A sealed request, a sealed existing policy (its own route refuses the seal's change), a malformed request (its own
  route answers 400) or the switch off: nil, nothing printed."
  [name existing attrs sealed?]
  (when (and protection-sealed-only (not sealed?) (vector? attrs) (seq attrs) (every? string? attrs)
             (not (true? (:sealed existing))))
    (if unsealed-for-tests
      (do (unsealed-line name attrs {"override" true}) nil)
      (let [extra (vec (remove (set (:attrs existing)) attrs))]
        (when (or (nil? existing) (seq extra))
          (privacy/failure! 409 "ProtectionNeedsSeal"
                            (if existing
                              (str "This database is unsealed; it keeps the attributes it protects but adds none outside "
                                   "tests. Protect new attributes in a sealed database")
                              "Protected attributes need a sealed database outside tests: declare with \"sealed\": true")))
        (unsealed-line name (:attrs existing) {"code" "UnsealedProtection" "declared" true})
        unsealed-warning))))

(defn unsealed-declare!
  "erase/declare!'s call (the database-wide rule): the current policy is the log's head (immutable there)."
  [name attrs sealed?]
  (let [prior (some-> (privacy/record-text name "head.json") json/read-str)]
    (unsealed-protection! name (when prior {:attrs (vec (get prior "attributes")) :sealed (true? (get prior "sealed"))})
                          attrs sealed?)))

(defn unsealed-at-start!
  "At gateway start, with `protection-sealed-only`: one `triplex.protection-unsealed.v1` line for a database that
  protects attributes unsealed (it keeps working; the line says so)."
  [name db]
  (when protection-sealed-only
    (let [p (if (removal-scope/per-account? db)
              (some-> (stored-policy db) (#(hash-map :attrs (get % "attributes") :sealed (true? (get % "sealed")))))
              (when (privacy/enabled? db)
                (some-> (privacy/record-text name "head.json") json/read-str
                        (#(hash-map :attrs (get % "attributes") :sealed (true? (get % "sealed")))))))]
      (when (and p (seq (:attrs p)) (not (:sealed p)))
        (unsealed-line name (:attrs p) {"code" "UnsealedProtection" "atStart" true "override" unsealed-for-tests
                                        "message" (get unsealed-warning "message")})))))

(defn protect!
  "[DX-ERA2 sixth pass, V1] POST /v2/db/{db}/protection on a database guarded per account. The policy is the one stored
  in Datomic, and the request is compared with it, never with the log:
  - the same attributes and seal: 200, nothing written (a service declares its policy at every start);
  - more attributes and the same seal: the new ones are added, then the log's copy is rewritten from it. Adding is
    one-way. [DX-ERA10, fix 2] An attribute that already holds a stored value (live or retracted) is refused, 409
    ProtectedAttributeHoldsValues, nothing added: the history is checked between two compare-and-sets of the stored
    policy (`check-and-add!`), saves of the attribute waiting meanwhile. Until this pass the values stored before an
    addition stayed as stored (in clear when the database is sealed), masked by a removal with no key to delete;
  - [seventh pass, X6] any other list: its new attributes are added (the union), and the ones it leaves out stay
    protected (an attribute is never dropped; the answer names them, `notDeclared`), so two callers adding different
    attributes both succeed and an older service whose list lacks an addition still starts;
  - another seal: 409 ProtectionPolicyMismatch, nothing written.
  First, under the removal lock, the log is made what the data says (missing: rebuilt from the data and the stored
  policy; behind: caught up), so this route never writes a log from its request. A database with no stored policy
  adopts its verified log's first; with neither, 409 ProtectionPolicyUnknown."
  [name conn input]
  (let [attrs (get input "attributes") sealed? (true? (get input "sealed"))]
    (when-not (and (vector? attrs) (seq attrs) (= (count attrs) (count (set attrs)))
                   (every? valid-attribute? attrs)
                   (contains? #{nil true false} (get input "sealed")))
      (privacy/failure! 400 "InvalidProtectedAttributes" "Expected distinct declared protected attributes"))
    (let [;; [DX-ERA6 ninth pass, L1] R2's scan of every subject's live rows runs BEFORE the removal lock, at a basis:
          ;; attribute -> the other type it holds there, or nil; then the rows written during it, up to `t0`. Under the
          ;; lock only the subjects written after t0 are read again (`non-string-value-since`), and the refusals come
          ;; in the order they did (seal, then the unsealed rule, then the type). A type found before the lock refuses
          ;; even if that value was retracted since: a retry is then accepted
          db0 (erase/sync! conn)
          p0 (stored-policy db0)
          _ (when privacy/catalogue-enabled?
              (when (seq (remove (set (get p0 "attributes")) attrs))
                ;; [DX-CAT2] Why: a peer can lag a checkpoint from another gateway before acquiring the policy guard.
                ;; Rejected: deciding that a valid concurrent declaration is a restore from an unlocked older cut.
                (when-not ((requiring-resolve 'triplex.gateway.attribute-catalogue/native-ready) name db0)
                  ((requiring-resolve 'triplex.gateway.attribute-catalogue/require-ready!) name db0))))
          scanned (when (and (not privacy/catalogue-enabled?) p0)
                    (into {} (for [a (remove (set (get p0 "attributes")) attrs)] [a (non-string-value db0 a)])))
          ;; a second pass, still before the lock, over what was written during the first, so the lock is held only
          ;; for what is written during this short one
          db1 (if (seq scanned) (erase/sync! conn) db0)
          t0 (d/basis-t db1)
          scanned (when scanned
                    (into {} (for [[a t] scanned] [a (or t (non-string-value-since conn db1 (d/basis-t db0) a))])))
          result
          (privacy/guard name
            (fn []
              (when privacy/catalogue-enabled?
                (let [current (erase/sync! conn)]
                  (when (seq (remove (set (get (stored-policy current) "attributes")) attrs))
                    (catalogue-generation! name current))))
              (rebuild-locked! name conn false)
              (let [db (erase/sync! conn)
                    p (or (stored-policy db)
                          (privacy/failure! 409 "ProtectionPolicyUnknown" "The database holds no protection policy"))
                    have (vec (get p "attributes"))]
                (when-not (= sealed? (true? (get p "sealed")))
                  (privacy/failure! 409 "ProtectionPolicyMismatch" "Whether the database is sealed never changes"))
                ;; [DX-ERA2 seventh pass, X6] additions union: the attributes the request names that the database does
                ;; not protect are added; the ones it leaves out stay protected (never dropped), and the answer lists
                ;; them all (`notDeclared`). Two callers adding different attributes both succeed (each adds its own
                ;; under the removal lock, one compare-and-set), and an older service whose list lacks an addition runs
                (let [extra (vec (remove (set have) attrs))
                      ready? (if privacy/catalogue-enabled?
                               ((requiring-resolve 'triplex.gateway.attribute-catalogue/ready) name db)
                               true)
                      _ (when-not ready?
                          (when (seq extra)
                            ((requiring-resolve 'triplex.gateway.attribute-catalogue/require-ready!) name db)))
                      ;; [DX-ERA6 eighth pass, the owner's decision (iii)] an unsealed database protects nothing new
                      ;; outside tests (refused before anything is added); one that already does keeps working, warned
                      warning (unsealed-protection! name {:attrs have :sealed (true? (get p "sealed"))} attrs sealed?)
                      ;; [DX-ERA6 eighth pass, R2] an attribute that already holds a value the policy cannot protect
                      ;; (not a string) is refused here, to the one caller that asked, before anything is added
                      ;; [DX-ERA6 ninth pass, L1] under the lock: the rows written since the scan at t0 only (an
                      ;; attribute that scan did not cover, the policy then unknown, is scanned whole here)
                      _ (when-not privacy/catalogue-enabled?
                          (doseq [a extra]
                            (when-let [t (if (contains? scanned a)
                                           (or (get scanned a) (non-string-value-since conn db t0 a))
                                           (non-string-value db a))]
                              (refuse-type! a t))))
                      ;; [DX-ERA10, fix 2] an attribute that already holds a value (any type, live or retracted) is
                      ;; refused, 409 ProtectedAttributeHoldsValues, by a check of the history in two compare-and-sets
                      ;; (`check-and-add!`), which also finishes what a stopped declaration left pending
                      [db added] (if privacy/catalogue-enabled?
                                   (if (seq extra) (catalogue-check-and-add! name conn db p extra) [db []])
                                   (let [stale (vec (remove (set extra) (get p "pending")))]
                                     (if (or (seq extra) (seq stale)) (check-and-add! name conn db p extra stale) [db []])))
                      p (stored-policy db)]
                  (cond-> {:database name :attributes (vec (get p "attributes")) :sealed (true? (get p "sealed"))
                           :added added :notDeclared (vec (remove (set attrs) (get p "attributes")))
                           :erasure {:seq (:seq (privacy/cut name db true))}}
                    warning (assoc :warning warning))))))]
      (envelope/provision! name sealed?)
      result)))

(defn before-move-back!
  "[DX-ERA2 sixth pass] Before a database moves back to the database-wide rule (whose policy is the log's): the log's
  copy rewritten from the database's policy; refused for a sealed database whose policy gained attributes (their
  values from before the addition are in clear, which only the per-account rule reads)."
  [name conn]
  (privacy/guard name
    (fn []
      (let [db (erase/sync! conn) p (stored-policy db)]
        (when (and p (true? (get p "sealed")) (seq (get p "added")))
          (privacy/failure! 409 "RemovalBoundaryOneWay" "This sealed database's policy gained attributes; it stays per account"))
        (sync-policy-copy! name db (privacy/cut name db true))
        nil))))

(defn clear-rows
  "[DX-ERA2 sixth pass] In a sealed database, `owner`'s values of attributes added to its policy after it was first
  protected that are stored in clear (saved before the addition, or by a save planned before it): a removal selects
  them as well, so they are masked by identity like every removed value (erase/matches)."
  [db owner policy attribute]
  (when-let [e (d/entid db [:triplex.entity/id owner])]
    (for [a (:added policy) :when (or (nil? attribute) (= a attribute))
          r (lean/history-entity db e nil a)
          :when (not= (:value_string r) (str "triplex-sealed-v1/" (:id r)))]
      r)))

(defn boundary-moved?
  "[DX-ERA2 sixth pass, V9] A write refused at Datomic's serial point (409 ErasureFrontierChanged, or CasConflict on the
  subject writer) while its database moved to the commit boundary after the write was planned: the fence value the
  plan carried is no longer the database's. The gateway plans it once more (main/route-handler); a real conflict is
  refused again by that plan, and its answer is the client's."
  [conn state answer]
  (boolean
    (when (and (:per-account state) (= 409 (:status answer)))
      (let [body (:body answer)
            code (get (try (json/read-str (if (string? body) body (String. ^bytes body "UTF-8"))) (catch Exception _ {})) "code")]
        (when (#{"ErasureFrontierChanged" "CasConflict"} code)
          ;; only the move to the commit boundary (-1 to -2); a move back to the database-wide rule keeps its 409, which
          ;; the client replays on the database-wide rule
          (let [db (erase/sync! conn)]
            (and (= removal-scope/sentinel (:erasure-sentinel state))
                 (= -2 (scope/value db (scope/entity db) :triplex.scope/erasure-seq)))))))))

;; ---- [DX-ERA2 fifth pass] the operator's way out of RemovalLogConflict ---------------------------------------------
(defn reconcile!
  "POST /v2/db/{db}/removal-log-reconcile: the way out of RemovalLogConflict that can neither change the policy nor drop
  a removal. Under the removal lock, every record in the data that differs from the log's entry of the same sequence
  only in its position (a restore's replay by an earlier build, which wrote its new position into the record) is
  rewritten as the published record; after that the data and the log must agree, else it is still refused with what
  differs. Takes nothing from the request."
  [name conn input]
  (when-not (and (map? input) (empty? input)) (privacy/failure! 400 "InvalidValue" "Expected {}"))
  (privacy/guard name
    (fn []
      (let [db (erase/sync! conn)
            cut (or (privacy/cut name db true) (privacy/failure! 400 "EraseNotProtected" "Declare a protected scope first"))
            by-seq (into {} (map (fn [e] [(get e "seq") e]) (vals (:commands cut))))
            fixes (vec (for [x (:entries (native-entries name db))
                             :let [published (by-seq (get-in x [:entry "seq"]))]
                             :when (and published (not= (:entry x) published)
                                        (= (dissoc (:entry x) "position") (dissoc published "position")))]
                         [:db/add (:e x) :triplex.tx/erasure-record (json/write-str published)]))]
        (when (seq fixes) (transact! conn fixes))
        (swap! natives dissoc name)
        (let [db (erase/sync! conn)
              e (effective name db (privacy/cut name db true))]
          (println (json/write-str {"schema" "triplex.removal-log-reconciled.v1" "database" name "rewritten" (count fixes)
                                    "refused" (:writes-refused e)}))
          (when (:writes-refused e)
            (privacy/failure! 503 (:writes-refused e) "The data and the removal log still differ beyond positions: an operator must decide"))
          {:database name :rewritten (count fixes) :seq (:seq e)})))))

(defn acknowledged-lost!
  "[DX-ERA6 eighth pass, R5; step 5 of the restore procedure] With TX2_REMOVAL_ACK_JOURNAL set: every removal the
  journal holds as acknowledged that this database's published log does not hold (a restore of the data and the
  removal authority to a backup taken before it) is reported, by command and sequence, in one start-check line.
  Returns the lost records."
  [name cut]
  (when (and removal-ack/journal cut)
    (let [lost (removal-ack/lost name cut)]
      (when (seq lost)
        (println (json/write-str {"schema" "triplex.removal-start-check.v1" "database" name "agree" false
                                  "code" "RemovalAcknowledgedLost" "log" (:seq cut)
                                  "highestAcknowledged" (reduce max 0 (keep #(when (= name (get % "database")) (get % "seq")) (removal-ack/records)))
                                  "lost" (vec (for [r lost] (select-keys r ["seq" "commandId" "acknowledgedAt"])))})))
      lost)))

(defn start-check!
  "[DX-ERA3 N5] At gateway start: every database guarded per account whose data is ahead of (or behind) its removal
  log is reported. Every request (removal-scope/request-cut) and every removal checks the same again and refuses."
  [names connect]
  (doseq [name names]
    (try
      (let [db (d/db (connect name))]
        (when (removal-scope/per-account? db)
          (let [cut (privacy/cut name db true)
                p (stored-policy db)
                behind (policy-behind cut db)
                ;; [DX-ERA2 seventh pass, X3] the log's copy of the policy differs from the stored policy
                differs (when (and cut p) (or (not= (set (get p "attributes")) (:attrs cut)) (not= (true? (get p "sealed")) (:sealed cut))))]
            (when-let [b (disagreement db cut)]
              (println (json/write-str {"schema" "triplex.removal-start-check.v1" "database" name "agree" false
                                        "code" (:code b) "native" (:native b) "declared" (:declared b) "log" (:log b)})))
            (when (or behind differs)
              (println (json/write-str {"schema" "triplex.removal-start-check.v1" "database" name "agree" false
                                        "code" (if behind "RemovalPolicyBehind" "PolicyCopyDiffers")
                                        "storedAttributes" (count (get p "attributes")) "copyAttributes" (count (:attrs cut))
                                        ;; [DX-ERA6 eighth pass, R3] the names, so an operator sees what the restore route
                                        ;; would protect for good, and what removal-policy-copy-drop could take out
                                        "copyOnly" (vec (sort (remove (set (get p "attributes")) (:attrs cut))))
                                        "storedOnly" (vec (sort (remove (set (:attrs cut)) (get p "attributes"))))
                                        "storedSealed" (true? (get p "sealed")) "copySealed" (:sealed cut)})))
            ;; [DX-ERA2 seventh pass, X10] every database's state at start, for the restore procedure to compare with
            ;; the last `triplex.removal-acknowledged.v1` line of the same database (a restore of the data and the
            ;; removal authority to the same backup agrees with itself; only that outside record shows it)
            (println (json/write-str {"schema" "triplex.removal-start-state.v1" "database" name
                                      "log" (:seq cut) "native" (removal-scope/native-seq db) "declared" (declared-seq db)}))
            (acknowledged-lost! name cut)))
        ;; [DX-ERA6 eighth pass, R5] with a journal, the database-wide rule's protected databases too
        (when (and removal-ack/journal (not (removal-scope/per-account? db)) (privacy/enabled? db))
          (acknowledged-lost! name (privacy/cut name db true)))
        ;; [DX-ERA6 eighth pass, the owner's decision (iii)] a database protecting attributes unsealed, said aloud
        (unsealed-at-start! name db))
      (catch Exception e
        (println (json/write-str {"schema" "triplex.removal-start-check.v1" "database" name "agree" false
                                  "code" (or (:code (ex-data e)) "Unverified")}))))))

(defn stale-counter-ops
  "Counters a database holds natively that the published log does not derive (a held account or subject left by a
  removal that never recorded its intent, a copy restored from mid-removal): back to 0."
  [db state]
  (if (removal-scope/installed? db)
    (let [ents (or (:entities state) {}) bks (or (:buckets state) {})
          native (fn [attr] (d/q '[:find ?k ?s :in $ ?a :where [?e ?a ?k] [?e :triplex.removal/seq ?s]] db attr))]
      (concat (removal-scope/counter-ops (for [[k v] (native :triplex.removal/entity) :when (and (not= 0 v) (not (contains? ents k)))] [k 0]) nil)
              ;; [DX-ERA10] the policy counter is not derived from the log and never goes back (finding 5)
              (removal-scope/counter-ops nil (for [[k v] (native :triplex.removal/account) :when (and (not= 0 v) (not (contains? bks k))
                                                                                                    (not= k removal-scope/policy-account))] [k 0]))))
    []))

(defn rebuild!
  "After a restored copy guarded per account has replayed the log: every counter from the log, nothing declared beyond
  it, no account held."
  [conn db state]
  ;; [DX-ERA3 N5] never from a log behind the data: that would release accounts that lost a value
  (when-let [b (disagreement db state)] (refuse! b))
  ;; [DX-ERA2 sixth pass] the restore route replays the log's policy additions too (adding is one-way): data restored
  ;; from before an addition takes the attributes its verified log's copy has and its stored policy lacks
  (let [h (some-> (:wire state) json/read-str)
        name (get h "database")
        before (stored-policy db)
        extra (when (and before h) (vec (remove (set (get before "attributes")) (get h "attributes"))))
        ;; [DX-ERA2 seventh pass, X8] the copy can only reinstate names accepted by the protection route.
        bad (remove valid-attribute? extra) extra (vec (filter valid-attribute? extra))
        db (if (and privacy/catalogue-enabled? (nil? before)) (adopt-policy! name conn db) db)
        _ (when (seq bad)
            (println (json/write-str {"schema" "triplex.protection-policy-copy-invalid.v1" "database" name "skipped" (count bad)})))
        _ (when (seq extra)
            (when privacy/catalogue-enabled? (verify-restore-authority! name db state true))
            (add-attributes! name conn db before extra))
        head (scope/entity db)
        n (scope/value db head :triplex.scope/removal-seq)
        ops (concat [[:db/add head :triplex.scope/removal-intent n] [:db/add head :triplex.scope/removal-held "[]"]]
                    (removal-scope/counter-ops (:entities state) (:buckets state))
                    (stale-counter-ops db state))]
    (doseq [part (partition-all 1000 ops)] (transact! conn (vec part)))))
