(ns triplex.gateway.main
  (:require [triplex.gateway.privacy :as privacy] [triplex.gateway.envelope :as envelope] [triplex.gateway.erase :as erase]
            [triplex.gateway.group :as group] [triplex.gateway.group-prepare :as prepared] [triplex.gateway.trace :as trace] [datomic.api :as d] [clojure.data.json :as json] [ring.adapter.jetty :as jetty] [triplex.gateway.save-ledger :as ledger] [triplex.gateway.pinned :as pinned] [triplex.gateway.group-cut :as group-cut]
            [triplex.gateway.recent :as recent] [triplex.gateway.entity-cache :as entity-cache] [triplex.gateway.lean :as lean] [triplex.gateway.journal :as journal] [triplex.gateway.stats :as stats] [triplex.gateway.commit :as commit] [triplex.gateway.feed :as feed] [triplex.gateway.reach :as reach] [triplex.gateway.scope :as scope] [triplex.gateway.query :as query] [triplex.gateway.storage :as storage] [triplex.gateway.codec :as codec] [triplex.gateway.schema :as schema]
            [triplex.gateway.predecessor :as pred] [triplex.gateway.packed-journal :as packed]
            [triplex.gateway.write-wire :as write-wire]
            [triplex.gateway.lean-feed :as lean-feed] [triplex.gateway.lean-query :as lean-query]
            [triplex.gateway.small-row :as small-row] [triplex.gateway.write-policy :as policy]
            [triplex.gateway.subject-save :as subject] [triplex.gateway.owner-layout :as owner-layout]
            [triplex.gateway.at-least :as at-least]
            [triplex.gateway.general-prefetch :as general-prefetch] [triplex.gateway.admission :as admission]
            [triplex.gateway.subject-hints :as subject-hints]
            [triplex.gateway.ids :as ids] [triplex.gateway.sweep :as sweep]
            [triplex.gateway.question-reader :as qr]
            ;; [DX-ERA6] the save line's two namespaces stay after the removal branch's, the removal scope last of all
            ;; (every installed function's generated names depend on what loads before them)
            [triplex.gateway.subject-owners :as subject-owners]
            [triplex.gateway.subject-create :as subject-create]
            [triplex.gateway.omit-protected :as omit-protected]
            [triplex.gateway.cross-find :as cross-find]
            ;; [DX-XQ10] Last, so its option (TX2_INDEX_HINTS) can extend the two lookup functions; off, it changes nothing.
            [triplex.gateway.index-hints :as index-hints]
            ;; [DX-INT5, the form of DX-XQ10] Last: it fills lean/prefetch-hook with TX2_READ_PREFETCH=1; loaded before
            ;; commit.clj it moved the stored functions' identities with every option off (READINESS.md, step 0).
            [triplex.gateway.uncached :as uncached]
            ;; [DX-API1, DX-INT5's late form] Fills privacy/drop-hook (the entity cache's drops at a removal); after commit.clj.
            [triplex.gateway.removal-drops :as removal-drops]
            ;; [DX-API1, DX-INT5's late form] Fills reach's stopAt and reference-attribute hooks; after commit.clj.
            [triplex.gateway.reach-late :as reach-late]
            ;; [DX-API1] After uncached, which it requires; behind TX2_READ_BATCH=1.
            [triplex.gateway.batch :as batch]
            ;; [DX-ERA2 seventh pass, identities] last: it loads after every installed function's code has been read
            [triplex.gateway.removal-scope :as removal-scope]
            ;; [DX-RD7] Last: with TX2_PINNED_CUT_LOOKUP=1 it replaces group-cut/member-at with the lookup that checks the
            ;; position's history; after commit.clj and removal-scope.clj, so no stored function's identity moves (it
            ;; defines none). Off, it replaces nothing.
            [triplex.gateway.group-cut-guard])
  (:gen-class))

(set! *warn-on-reflection* false)

;; [EXP-DA00] Why: own bounded HTTP gateway on official Peer API (R29/Jepsen pattern). Rejected: undocumented peer-server wire protocol.
;; [DX-H1] Why: SQL storage places the database before the JDBC query. Rejected: suffix concatenation (dev-only).
(def slim-rows? (= "1" (System/getenv "TX2_SLIM_ROWS")))
(def write-options-attempt (System/getenv "TX2_WRITE_OPTIONS_ATTEMPT"))
(def uri-template (or (System/getenv "DATOMIC_URI_TEMPLATE") "datomic:dev://127.0.0.1:4334/{db}"))
(defn db-uri [name] (clojure.string/replace uri-template "{db}" name))
(def connections (atom {}))

 ;; [EXP-DX1] Why: opening a connection must not introduce a no-argument sync on a read route.
;; Rejected: lazy initial sync inside connection (a cold read would contact the transactor).
 ;; [DX-B7-S3] Why: bind every cached read to its connection generation, even when delete/recreate races an old response.
;; Rejected: database name or a lazily recreated config token alone (an old request can republish either).
(defn connection-view
  ([uri] (connection-view uri false))
  ([uri created-here?]
   (or (@connections uri)
       (locking connections
         (or (@connections uri)
             (let [conn (d/connect uri)
                   profile (cond
                             privacy/catalogue-enabled?
                             (do ((requiring-resolve 'triplex.gateway.catalogue-write/open!) conn) nil)
                             ;; Only the native creation winner can enroll, so a fresh off birth is already known.
                             created-here? :ordinary
                             ;; [DX-CAT2] Why: keep profile helpers in the existing late-loaded removal namespace.
                             ;; Rejected: compiling new helpers before the reader generates the layout replay function's name.
                             :else ((requiring-resolve 'triplex.gateway.removal-commit/catalogue-writer-profile) (d/db conn)))
                   watch (feed/subscribe! conn (when recent/enabled #(recent/make-state (d/basis-t (trace/span "d/db" "peer-call" (d/db conn))))))
                   view {:conn conn :generation (Object.) :recent (:recent watch) :catalogue-writer profile}]
               (swap! connections assoc uri view) view))))))
(defn connection [uri] (:conn (connection-view uri)))
(defn sync-db [uri] (let [result (trace/span "d/sync" "peer-wait" (deref (d/sync (connection uri)) 2000 ::timeout))]
                     (when (= result ::timeout) (throw (ex-info "Sync deadline exceeded" {:status 503 :code "SyncTimeout"}))) result))
(def scope-name scope/name-for)
(defn stored-scope [db] (when (d/entid db :triplex.scope/key) (:v (first (d/datoms db :aevt :triplex.scope/key)))))

(defn assert-scope [db scope]
  (when-let [existing (stored-scope db)]
    (when-not (= existing scope) (throw (ex-info "Database name collision" {:status 409 :code "ScopeCollision"})))))
(defn initialize-scope!
  ;; [DX-B8] Why: direct legacy gateway fixtures still exercise the old scope-CAS contract.
  ;; Rejected: silently marking an existing scope v2 during schema installation.
  ([uri scope] (initialize-scope! uri scope "legacy" false))
  ([uri scope layout] (initialize-scope! uri scope layout true))
  ([uri scope layout head-v2] (initialize-scope! uri scope layout head-v2 false))
  ([uri scope layout head-v2 strict-clocks] (initialize-scope! uri scope layout head-v2 strict-clocks nil))
  ([uri scope layout head-v2 strict-clocks birth]
  ;; [EXP-DA01] Why: a stale first opener must never reset a writer's position. Rejected: check-then-upsert of the scope header (concurrent initialization race).
  (try
    (let [ops [{:db/id (d/tempid :db.part/user) :triplex.scope/bootstrap "singleton"}
               (cond-> {:triplex.scope/key scope :triplex.scope/strict-record-clocks (boolean strict-clocks) :triplex.scope/position 0 :triplex.scope/position-regular true :triplex.scope/rows-version (if (= layout "lean") (if slim-rows? 4 3) 2) :triplex.scope/feed-version 2 :triplex.scope/schema-hash schema/schema-hash}
                 head-v2 (assoc :triplex.scope/head-version 2))]]
      (:db-after (trace/span "d/transact" "peer-wait" @(d/transact (connection uri) (if birth (conj ops birth) ops)))))
    (catch Exception e
      (let [current (sync-db uri)]
        (assert-scope current scope)
        (if (stored-scope current) current (throw e)))))))
(defn create-scope!
  ([base scope] (create-scope! base scope "legacy" false))
  ([base scope layout] (create-scope! base scope layout true))
  ([base scope layout head-v2] (create-scope! base scope layout head-v2 false))
  ([base scope layout head-v2 strict-clocks]
  ;; [DX-R3] Why: clock policy is written only by the unique bootstrap winner, never on reopen.
  ;; Rejected: upgrading existing scopes (older/importing writers may regress their clocks).
  (when-not (instance? Boolean strict-clocks) (codec/invalid "strictRecordClocks must be boolean"))
  (when-not (#{"legacy" "lean"} layout) (codec/invalid "Unknown layout"))
  ;; [DX-T1-15] Why: a follower reopen needs one fresh peer cut, and schema or function writes already return their exact db-after.
  ;; Rejected: a no-argument sync for each metadata lookup (the third timed out on the populated 100k scope), or using a stale peer value without sync.
  (let [name (scope-name scope)
        uri (db-uri name)
        opened (when privacy/catalogue-enabled?
                 ((requiring-resolve 'triplex.gateway.attribute-catalogue/open-scope!) name uri scope layout head-v2 strict-clocks))
        created (if opened (:created opened) (d/create-database uri))
        conn (if opened (:conn opened) (:conn (connection-view uri created)))
        initial (if opened (:db opened) (sync-db uri))
        _ (when-not opened (assert-scope initial scope))
        _ (when-not opened
            ((requiring-resolve 'triplex.gateway.removal-commit/ensure-catalogue-writer!)
             connections uri (connection-view uri) initial))
        existing (if opened (:existing opened) (some? (stored-scope initial)))
        _ (trace/attribute! :scopeReopen existing)
        initialized (if opened
                      initial
                      (if existing
                        initial
                        (let [after-schema (:db-after (trace/span "d/transact" "peer-wait" @(d/transact conn schema/schema)))]
                          (assert-scope after-schema scope)
                          (if (stored-scope after-schema)
                            after-schema
                            (initialize-scope! uri scope layout head-v2 strict-clocks)))))
        _ (when-not opened
            ((requiring-resolve 'triplex.gateway.removal-commit/ensure-catalogue-writer!)
             connections uri (connection-view uri) initialized))
        schema-ready (if (= schema/schema-hash (:triplex.scope/schema-hash (d/entity initialized [:triplex.scope/key scope])))
                       initialized
                       (do
                         (trace/span "d/transact" "peer-wait" @(d/transact conn schema/schema))
                         (:db-after (trace/span "d/transact" "peer-wait" @(d/transact conn [{:triplex.scope/key scope :triplex.scope/schema-hash schema/schema-hash}])))))
        ;; [DX-S6b] S5 R3-1: every stored function this open writes respects the account-ID setting (account_claims.clj
        ;; `installing`): under it, a moved writer's body goes to its twin and never back under the old ident.
        current ((requiring-resolve 'triplex.gateway.account-claims/installing) conn
                 (fn []
                   (let [current (subject/install! conn (group/install! conn (commit/install! conn scope schema-ready)))
                         current (owner-layout/install! conn current)
                         ;; [DX-W3] Why: the lookup-only hint function is installed only when its option is on (default off).
                         current (general-prefetch/install! conn current)
                         ;; [DX-W4] Why: the per-subject writer's lookup-only hint function, installed only when its option is on.
                         current (subject-hints/install! conn current)
                         ;; [DX-S3] Why: the several-owners function is installed only when its option is on (default off).
                         current (subject-owners/install! conn current)]
                     ;; [DX-S4] Why: the creation function is installed only when its option is on (default off).
                     (subject-create/install! conn current))))
        ;; [DX-XQ4] The index fence (sequence 0) from the moment a scope is opened with the option on.
        current (if (and cross-find/enabled (lean/enabled? current)) (cross-find/ensure-installed! conn current) current)]

    (cond-> {:db name :created created :schemaHash schema/schema-hash
             :strictRecordClocks (true? (:triplex.scope/strict-record-clocks (d/entity current [:triplex.scope/key scope])))}
      (lean/enabled? current) (assoc :layout "lean" :orderedRowTexts true :journalCuts true)))))
(defn delete-scope! [base scope]
  (let [name (scope-name scope) uri (db-uri name)
        existed (some #{name} (d/get-database-names (db-uri "*")))]
    (when existed
      (let [db (sync-db uri)]
        (assert-scope db scope)
        (when-not privacy/catalogue-enabled?
          ((requiring-resolve 'triplex.gateway.removal-commit/ensure-catalogue-writer!)
           connections uri (connection-view uri) db))))
    ;; [EXP-DA00] Why: releasing the last mem peer may destroy it before delete. Rejected: release-first (selftest-3 returned false).
    (let [deleted (d/delete-database uri)]
      ;; [DX-ERA2 sixth pass, V5] guarded per account (the option on): its removal log and keys leave the authority too.
      ;; A delete whose retirement failed (the authority refused it) answers that failure; the delete sent again, the
      ;; database already gone, retires the log then.
      (when (and removal-scope/enabled (or deleted (not existed))) ((requiring-resolve 'triplex.gateway.removal-repair/retire-log!) name))
      (reach/forget! name)
      (when-let [view (@connections uri)]
        (let [conn (:conn view)]
          (feed/unsubscribe! conn)
          (when privacy/catalogue-enabled? ((requiring-resolve 'triplex.gateway.catalogue-write/close!) conn))
          (d/release conn)
          (swap! connections dissoc uri)))
        {:db name :deleted deleted})))
(defn basis
  ([base name] (basis base name nil))
  ;; [DX-RD4] Why: with `atLeast` the head answered is at or after the reader's receipt; the reply echoes the request.
  ;; Rejected: a new route (every reader already resolves its head here) or answering at the asked position.
  ([base name wanted]
  (when-not (re-matches #"(s-[0-9a-f]{32}|s2-[A-Za-z0-9_-]+)" name) (codec/invalid "Invalid database name"))
  (let [conn (connection (db-uri name)) current (trace/span "d/db" "peer-call" (d/db conn)) scope (stored-scope current)]
    (when-not scope (throw (ex-info "Scope not initialized" {:status 409 :code "ScopeUninitialized"})))
    (let [{:keys [db waitMicros]} (if wanted (at-least/await! name conn current wanted) {:db current})
          entity (d/entid db [:triplex.scope/key scope])]
      (cond-> {:t (codec/encode-value "long" (d/basis-t db))
               :position (codec/encode-value "long" (storage/head-position name db))
               :recordedAt nil :schemaHash (storage/value db entity :triplex.scope/schema-hash)}
        wanted (assoc :atLeast (:position wanted) :atLeastWaitMicros waitMicros))))))
(defn write-options [name]
  ;; [DX-WFIX1] Why: an enabled launcher option can still select the base function on an unopened scope.
  ;; Rejected: an environment listing or a readback from a different database.
  (let [db (sync-db (db-uri name))
        entity (scope/entity db)
        selected (commit/entry db {} (lean/enabled? db))
        selected-id (d/entid db selected)
        installed? (and selected-id (some? (storage/value db selected-id :db/fn)))
        guard (when prepared/enabled
                (if prepared/basis-enabled prepared/basis-ident (prepared/active-guard)))
        guard-id (when guard (d/entid db guard))
        subject-t (when subject/enabled (subject/installed db))]
    (cond-> {:database name :attempt write-options-attempt
             :gatewaySourceHash (System/getenv "GATEWAY_SOURCE_SHA256")
             :t (str (d/basis-t db)) :position (storage/head-position name db)
             :strictRecordClocks (true? (storage/value db entity :triplex.scope/strict-record-clocks))
             :rowsVersion (storage/value db entity :triplex.scope/rows-version)
             :commitFunction (str selected) :commitFunctionInstalled (boolean installed?)
             :baseFunctionHash (storage/value db entity :triplex.scope/commit-fn-hash)
             :preparedWriter (when guard {:mode (if prepared/basis-enabled "basis" "full")
                                          :guard (str guard)
                                          :installed (boolean (and guard-id (storage/value db guard-id :db/fn)))})
             :options {:predecessorLookup pred/enabled :groupCommit group/enabled
                       :livePriority policy/priority? :fieldCoalesce policy/field-only?
                       :queueClock group/queue-clock :stageClock group/stage-clock
                       :smallRows small-row/enabled :reusePrepared group/reuse-prepared
                       :maxMembers group/batch-limit :budgetMicros policy/budget-us
                       :bulkRows policy/bulk-rows :bulkBytes policy/bulk-bytes
                       :ledger (boolean (or ledger/enabled packed/enabled))
                       :packedJournal (boolean packed/enabled) :fastReply (boolean group/fast-reply)
                       :pinnedShortcut pinned/enabled :pinnedCutLookup group-cut/current-lookup}}
      ;; [DX-W3] Why: report the option only when it is on, so default readbacks stay byte-identical.
      general-prefetch/enabled (assoc-in [:options :generalPrefetch] (general-prefetch/installed? db))
      ;; [DX-W4] Why: report the option only when it is on, so default readbacks stay byte-identical.
      subject-hints/enabled (assoc-in [:options :subjectHints] (subject-hints/installed? db))
      ;; [DX-XQ10] The index hint fix (TX2_INDEX_HINTS), reported only when on.
      index-hints/enabled (assoc-in [:options :indexHints] {:subject (str index-hints/subject-ident) :general (str index-hints/general-ident)})
      ;; [DX-RD5] Why: the uncached-read options, reported only when on, as the two above.
      uncached/prefetch? (assoc-in [:options :readPrefetch] true)
      ;; [DX-API1] Why: the batched read route, reported only when on, as the two above.
      batch/enabled (assoc-in [:options :readBatch] true)
      (System/getProperty "datomic.readAheadPool") (assoc-in [:options :readAheadPool] (System/getProperty "datomic.readAheadPool"))
      ;; [DX-IMP2] Why: report the option only when it is on, so default readbacks stay byte-identical.
      policy/import-whole? (update :options assoc :importWholeSubject true :importCommitMicros policy/import-commit-us)
      subject/enabled (assoc :subjectSave true :subjectFunction (when subject-t (str subject/ident))
                             :subjectNumericOwner subject/numeric-owner?
                             :subjectOrderedIds subject/ordered-ids?
                             :subjectNarrowRevision subject/narrow-revision?
                             :subjectReusePredecessor subject/reuse-predecessor?
                             :subjectAppendRetirement subject/append-retirement?
                             :subjectOwnerHead (boolean (and owner-layout/enabled (owner-layout/installed? db)))
                             :subjectOwnerHeadFunction (when (and owner-layout/enabled (owner-layout/installed? db))
                                                         (str owner-layout/ident))
                             :subjectPrefetch (boolean (and subject/prefetch? (d/entid db subject/prefetch-ident)))
                             :subjectFunctionTx (some-> subject-t str))
      ;; [Opus W2] Why: launchers read back the actual wide-save switch; the reply is unchanged with the option off.
      subject/wide? (assoc :subjectWide true :subjectWideFacts subject/wide-facts)
      ;; [DX-S3] Why: launchers read the switch back; the reply is unchanged with the option off.
      subject-owners/enabled (assoc :subjectSeveralOwners subject-owners/max-owners
                                    :subjectSeveralOwnersFunction (when (subject-owners/installed db)
                                                                    (str subject-owners/ident)))
      ;; [DX-S4] Why: launchers read the switch back; the reply is unchanged with the option off.
      subject-create/enabled (assoc :subjectCreate subject-create/max-owners
                                    :subjectCreateFunction (when (subject-create/installed db)
                                                             (str subject-create/ident))))))
(defn response [status data] {:status status :headers {"Content-Type" "application/json; charset=utf-8"}
                             :body (trace/read-span "gateway.json-encode" "gateway" (json/write-str data))})
;; [DX-B2-N3] Why: include UTF-8 encoding before the elapsed header is captured.
;; Rejected: timing the StringBuilder alone (response bytes are not ready yet).
(def ^ThreadLocal request-parse-micros (ThreadLocal.))
(defn timed [start response]
  (let [body (:body response)
        response (if (string? body) (assoc response :body (.getBytes ^String body "UTF-8")) response)]
    (-> response
        (assoc-in [:headers "x-tx2-request-parse-micros"] (str (.get request-parse-micros)))
        (assoc-in [:headers "x-tx2-gateway-micros"] (str (quot (- (System/nanoTime) start) 1000))))))
(defn request-index! [name conn input]
  (let [wait-ms (get input "waitMs")]
    (when-not (and (integer? wait-ms) (<= 1 wait-ms 600000)) (codec/invalid "waitMs must be 1..600000"))
    (let [t (d/basis-t (trace/span "d/db" "peer-call" (d/db conn))) requested (System/currentTimeMillis) job (str (java.util.UUID/randomUUID))]
      (d/request-index conn)
      (let [result (deref (d/sync-index conn t) wait-ms ::timeout) completed (not= result ::timeout)]
        {:job job :database name :requestedT (str t) :requestedAtMs requested :completed completed
         :completedAtMs (when completed (System/currentTimeMillis))}))))
(defn request-json [body]
  (when-not body (codec/invalid "Missing JSON body"))
  (let [bytes (.readNBytes ^java.io.InputStream body 4194305)]
    (when (> (alength bytes) 4194304) (codec/invalid "Request too large"))
    (let [start (System/nanoTime)
          ;; [DX-S6d] S5 R5-5: a body that is not JSON is refused 400 (nothing was submitted), not 503 OutcomeUnknown.
          input (trace/span "gateway.request-parse" "gateway"
                  (try (json/read-str (String. bytes "UTF-8"))
                       (catch Exception _ (codec/invalid "The request body is not JSON"))))]
      ;; [DX-RT1] S5 R6-4: every route takes a JSON object; any other JSON value is refused 400 (nothing was submitted).
      (.set request-parse-micros (quot (- (System/nanoTime) start) 1000))
      (if (map? input) (with-meta input {:wire-bytes (alength bytes)}) (codec/invalid "The request body must be a JSON object")))))
(defn writer-definition [function]
  ;; [DX-W1] Why: the stored function exposes the normalized source fields as data.
  ;; Rejected: Object.toString on a compiled function (its display can depend on the instance).
  (pr-str (mapv #(get function %) [:lang :imports :requires :params :code])))
(defn write-layout-options [db database]
  (let [selected (commit/entry db {} (lean/enabled? db))
        [variant body] (commit/variants [true false])
        actual (:db/fn (d/entity db selected))
        source (when actual (writer-definition actual))
        expected (d/function {:lang :clojure :params '[db payload]
                               :requires '[[datomic.api :as d] [clojure.data.json :as json]]
                               :code (if (= selected variant) body commit/code)})]
    {:database database :scope (stored-scope db) :basis (str (d/basis-t db))
     :predecessorRequested (boolean pred/enabled) :predecessorSelected (= selected variant)
     :selectedFunction (str selected) :selectedDefinitionSha256 (when source (schema/sha256 source))
     :installedDefinitionMatches (and (some? source) (= source (writer-definition expected)))
     :ledger (boolean (or ledger/enabled packed/enabled)) :packedJournal (boolean packed/enabled)
     :packedJournalCount (if (d/entid db :triplex.journal/packed)
                           (reduce (fn [n _] (inc n)) 0 (d/datoms db :aevt :triplex.journal/packed)) 0)
     :fastReply (boolean group/fast-reply)
     :leanNativeQuery (boolean lean-query/enabled) :leanNativeLog (boolean lean-feed/enabled)}))
;; [DX-W3] Why: Jetty's own pool says how many web threads are busy and how many requests wait for one.
;; Rejected: inferring thread starvation from client latency alone (the 2026-11-23 runs recorded no thread counts).
(def http-max-threads
  (let [n (Integer/parseInt (or (not-empty (System/getenv "TX2_HTTP_MAX_THREADS")) "512"))]
    (when-not (<= 8 n 4096) (throw (IllegalArgumentException. "TX2_HTTP_MAX_THREADS must be 8..4096"))) n))
(defonce jetty-server (atom nil))
(defonce thread-peaks (atom {:busyPeak 0 :queuedPeak 0 :samples 0 :samplesWithQueue 0 :samplesNoIdle 0}))
(defn- pool-now []
  (when-let [^org.eclipse.jetty.server.Server server @jetty-server]
    (let [^org.eclipse.jetty.util.thread.QueuedThreadPool pool (.getThreadPool server)]
      {:maxThreads (.getMaxThreads pool) :threads (.getThreads pool) :idleThreads (.getIdleThreads pool)
       :busyThreads (.getBusyThreads pool) :queuedRequests (.getQueueSize pool)})))
(defn thread-stats []
  (merge {:http (pool-now) :peaks @thread-peaks :sampling (= "1" (System/getenv "TX2_THREAD_COUNTERS"))
          :atMs (System/currentTimeMillis)}
         (admission/read-stats)))
(defn reset-thread-peaks! []
  (reset! thread-peaks {:busyPeak 0 :queuedPeak 0 :samples 0 :samplesWithQueue 0 :samplesNoIdle 0})
  (admission/reset-peaks!))
;; [DX-W3] Why: a starved gateway cannot answer the stats route, so peaks are sampled from inside, every 50 ms.
;; Default off (TX2_THREAD_COUNTERS=1): no background thread unless asked for.
(defn start-thread-sampler! []
  (when (= "1" (System/getenv "TX2_THREAD_COUNTERS"))
    (doto (Thread. (fn []
                     (loop []
                       (when-let [{:keys [busyThreads queuedRequests idleThreads]} (pool-now)]
                         (swap! thread-peaks (fn [p] (-> p (update :samples inc)
                                                         (update :busyPeak max busyThreads)
                                                         (update :queuedPeak max queuedRequests)
                                                         (cond-> (pos? queuedRequests) (update :samplesWithQueue inc)
                                                                 (zero? idleThreads) (update :samplesNoIdle inc))))))
                       (Thread/sleep 50)
                       (recur)))
                   "tx2-thread-sampler")
      (.setDaemon true) (.start))))
;; [DX-ERA2 fifth pass] A failure of the PostgreSQL removal authority itself (its session killed or closed mid-way, the
;; server unreachable), anywhere in an exception's causes. It is the authority's state, not the request's fault: the
;; answer is a typed 503, and on a database guarded per account the gateway completes any removal the failure left
;; pending (with a fresh session) once the request has released its locks.
(defn- authority-fault?
  "[DX-ERA2 fifth pass] An SQLException in the cause chain, answered 503 ErasureFrontierUnavailable with the completion
  tag. [DX-ERA6, the ninth review's condition on row 1] Only with the per-account option (TX2_REMOVAL_PER_ACCOUNT=1):
  with every option off every failure is answered as on the one branch (a save 503 OutcomeUnknown, which the SDK's
  claimed-command path decides by lookup; a read 400). The classifier is broad (Datomic on PostgreSQL storage raises
  SQLExceptions too); narrowing it to the authority's own calls is open (option on)."
  [^Throwable e]
  (boolean (and removal-scope/enabled
                (some #(instance? java.sql.SQLException %) (take 8 (take-while some? (iterate #(.getCause ^Throwable %) e)))))))
(defn- authority-refusal [^Throwable e]
  (ex-info "The removal authority failed mid-way (its session was lost); this gateway completes what it left pending. Send the request again."
           {:status 503 :code "ErasureFrontierUnavailable" :removal-pending true :authority-fault true} e))

(defn write-status
  "[DX-S6] 400 for a decided failure of a write route (or any failure of another route), 503 for an unknown one."
  [request-method uri e]
  (if (= :post request-method)
    (if (re-find #"/(?:transact|fence|settings|erase|protection|restore-erasure|create|delete)$" uri)
      ((requiring-resolve 'triplex.gateway.outcome/route-status) e)
      400)
    400))
(defn route-handler-base [{:keys [request-method uri body query-string privacy-input]}]
  (stats/bump! [:routes (str (name request-method) " " (clojure.string/replace uri #"/s2?-[^/]+/" "/{db}/"))] 1)
  (try
    (cond
      (and (= :get request-method) (re-matches #"/v2/db/(?:s-[0-9a-f]{32}|s2-[A-Za-z0-9_-]+)/write-options" uri))
      (let [name (nth (clojure.string/split uri #"/") 3)]
        (response 200 (write-layout-options (sync-db (db-uri name)) name)))
      ;; [DX-W3] Why: say whether reads, the web thread pool or the permit queue hold a request back.
      (and (= :get request-method) (= uri "/v2/admin/threads")) (response 200 (thread-stats))
      (and (= :post request-method) (= uri "/v2/admin/threads/reset")) (do (reset-thread-peaks!) (response 200 (thread-stats)))
      (= uri "/v2/admin/scan-stats") (response 200 (cond-> (assoc @stats/counts :idMemo (reach/id-memo-stats) :pinnedShortcut (pinned/stats) :readPrefetch (uncached/stats) :entityCache (let [base (entity-cache/stats) extra (recent/stats)] (assoc (merge base extra) :bytes (+ (:bytes base) (:recentBytes extra)))))
                                                     privacy/catalogue-enabled? (assoc :attributeCatalogue ((requiring-resolve 'triplex.gateway.catalogue-write/stats)))
                                                     ;; [DX-XQ7] Present only with their options on (default off: the answer is as before).
                                                     qr/enabled (assoc :questionReader (qr/stats))
                                                     qr/read-io-enabled (assoc :readIo @qr/read-io)
                                                     ;; [DX-SCALE2] Accounts holding a sweep gate (only when the sweep is on).
                                                     sweep/enabled (assoc :sweepGates (sweep/gate-count))
                                                     ;; [DX-API1] The batched read's counts, only with its option on.
                                                     batch/enabled (assoc :readBatch (batch/stats-now))))
      (and (= :post request-method) (= uri "/v2/admin/scan-stats/reset")) (do (reset! stats/counts {}) (when qr/read-io-enabled (qr/reset-read-io!)) (response 200 {}))
      (and (= :post request-method) (re-matches #"/v2/db/(?:s-[0-9a-f]{32}|s2-[A-Za-z0-9_-]+)/(transactions|command|journal|entity-transactions)" uri))
      (let [name (nth (clojure.string/split uri #"/") 3) input (request-json body) start (System/nanoTime)
            conn (connection (db-uri name))]
        (timed start {:status 200 :headers {"Content-Type" "application/json; charset=utf-8"}
                     :body (case (last (clojure.string/split uri #"/"))
                             "transactions"
                             (trace/span "journal/page" "gateway" (journal/page conn name input))
                             "journal"
                             (trace/span "journal/entity" "gateway" (journal/entity (trace/span "d/db" "peer-call" (d/db conn)) name input))
                             "entity-transactions"
                             (trace/span "journal/entity-positions" "gateway" (journal/entity-positions (d/db conn) name input))
                             "command"
                             (trace/span "journal/command" "gateway" (journal/command (trace/span "d/db" "peer-call" (d/db conn)) name (vary-meta input assoc :conn conn))))}))
      (and (= :get request-method) (= "/health" uri))
      (do (trace/span "d/db" "peer-call" (d/db (connection (db-uri "tx2-health"))))
          (response 200 (cond-> {:datomicVersion "1.0.7745" :gatewaySourceHash (System/getenv "GATEWAY_SOURCE_SHA256")}
            ;; [DX-ERA6 ninth pass, F4] protected saves that stated no removal stamp under the replay rule, since start
            ;; (present only once there is one, so every option off answers as on the one branch)
            (some? (:removalStampMissing @stats/counts)) (assoc :removalStampMissing (:removalStampMissing @stats/counts))
            ;; [DX-S6d] S5 R5-6: the test-only override of the setting's predecessor-lookup rule is reported, never silent.
            (= "1" (System/getenv "TX2_ACCOUNT_IDS_NOPRED_FOR_TESTS")) (assoc :accountIdsNopredForTests true)
            (= "1" (System/getenv "TX2_LOAD2_TIMING"))
            (assoc :loadClock {:bootId (get-in trace/identity-fields [:clock :bootId])
                               :run (:run trace/identity-fields) :monoMs (/ (double (System/nanoTime)) 1000000.0)}))))
      (and (= :post request-method) (= "/v1/db/create" uri))
      (response 200 (let [input (request-json body)] (create-scope! uri-template (get input "scope") (get input "layout" "legacy") true (get input "strictRecordClocks" false))))
      (and (= :post request-method) (= "/v1/db/delete" uri))
      (response 200 (delete-scope! uri-template (get (request-json body) "scope")))
      (and (= :get request-method) (re-matches #"/v1/db/(?:s-[0-9a-f]{32}|s2-[A-Za-z0-9_-]+)/basis" uri))
      (let [start (System/nanoTime)]
        (timed start (response 200 (basis uri-template (nth (clojure.string/split uri #"/") 3) (at-least/from-query query-string)))))
      (and (= :get request-method) (re-matches #"/v1/db/(?:s-[0-9a-f]{32}|s2-[A-Za-z0-9_-]+)/write-options" uri))
      (response 200 (write-options (nth (clojure.string/split uri #"/") 3)))
      (and (= :get request-method) (re-matches #"/v1/db/(?:s-[0-9a-f]{32}|s2-[A-Za-z0-9_-]+)/log" uri))
      (let [name (nth (clojure.string/split uri #"/") 3) start (System/nanoTime)
            params (into {} (map (fn [part] (let [[k v] (clojure.string/split part #"=" 2)]
                                             (let [^String encoded (or v "")] [k (java.net.URLDecoder/decode encoded "UTF-8")])))
                                  (remove empty? (clojure.string/split (or query-string "") #"&"))))]
        (let [conn (connection (db-uri name)) lean? (lean/enabled? (trace/span "d/db" "peer-call" (d/db conn)))
              protected? (some? privacy/*cut*)]
          ;; [DX-THIN1] Why: protected log requests must use the verified current erasure sequence even at an earlier native t.
          ;; Rejected: choosing the unprotected projector when the native log option is also enabled.
          (when (and lean? (not protected?) (not lean-feed/enabled)) (lean/unsupported! "log"))
          ;; [DX-DEMO1] Why: report the gateway's own time on the feed, as on journal pages. Rejected: client wall time through a tunnel.
          (timed start (response 200 (assoc (feed/log-page conn params (cond protected? feed/project-protected
                                                              lean? lean-feed/project
                                                              lean-feed/enabled feed/project-application
                                                              :else feed/project)
                                             (when (and lean? (not protected?)) lean-feed/assert-unprotected!)) :database name)))))
      (and (= :post request-method) (re-matches #"/v1/db/(?:s-[0-9a-f]{32}|s2-[A-Za-z0-9_-]+)/transact" uri))
      (let [name (nth (clojure.string/split uri #"/") 3) input (or privacy-input (request-json body)) start (System/nanoTime) db-uri (db-uri name)]
        (try (timed start (response 200 (trace/span "storage/commit!" "gateway" (storage/commit! name (connection db-uri) (trace/span "d/db" "peer-call" (d/db (connection db-uri))) input))))
             (finally (when (get input "release") (storage/release! name (get input "handle"))))))
      ;; [DX-XQ4] Questions across subjects: the declaration, the offline backfill and the find route (TX2_CROSS_INDEX=1).
      (re-matches #"/v2/db/(?:s-[0-9a-f]{32}|s2-[A-Za-z0-9_-]+)/(find|index-declaration|index-backfill)" uri)
      (let [name (nth (clojure.string/split uri #"/") 3) action (last (clojure.string/split uri #"/"))
            start (System/nanoTime) conn (connection (db-uri name)) protected (or (:attrs privacy/*cut*) #{})]
        (timed start
          (response 200
            (case [request-method action]
              [:post "find"] (trace/span "cross/find" "gateway" (cross-find/find! name conn protected (request-json body)))
              [:post "index-declaration"] (cross-find/declare! name conn protected (request-json body))
              [:get "index-declaration"] (cross-find/declaration-view name conn)
              [:post "index-backfill"] (cross-find/backfill! name conn protected (when body (let [b (request-json body)] b)))
              (throw (ex-info "Unknown method" {:status 404 :code "NotFound"}))))))
      (and (= :post request-method) (re-matches #"/v2/db/(?:s-[0-9a-f]{32}|s2-[A-Za-z0-9_-]+)/request-index" uri))
      (let [name (nth (clojure.string/split uri #"/") 3) input (request-json body)]
        (response 200 (request-index! name (connection (db-uri name)) input)))
      (and (= :post request-method) (re-matches #"/v2/db/(?:s-[0-9a-f]{32}|s2-[A-Za-z0-9_-]+)/begin" uri))
      (let [name (nth (clojure.string/split uri #"/") 3) input (request-json body) start (System/nanoTime)]
        (timed start (response 200 (trace/span "storage/begin-command!" "gateway" (storage/begin-command! name (trace/span "d/db" "peer-call" (d/db (connection (db-uri name)))) (vary-meta input assoc :conn (connection (db-uri name))))))))
      (and (= :post request-method) (re-matches #"/v2/db/(?:s-[0-9a-f]{32}|s2-[A-Za-z0-9_-]+)/(reach|reach-many)" uri))
      (let [name (nth (clojure.string/split uri #"/") 3) input (trace/read-span "gateway.request-decode" "gateway" (request-json body)) start (System/nanoTime)
            view (connection-view (db-uri name)) conn (:conn view)
            initial (trace/span "d/db" "peer-call" (d/db conn)) p (get-in input ["basis" "recordedPosition"])
            wanted (at-least/from-body input)
            waited (and (some? p) (> p (storage/head-position name initial)))
            db (if waited (trace/span "storage/await-position" "gateway" (storage/await-position initial p
                 (get input "basisWaitMs")
                 (fn [remaining] (if-let [t (get input "basisT")]
                                   (trace/span "d/sync" "peer-wait" (deref (d/sync conn (Long/parseLong ^String t)) remaining :triplex.gateway.storage/timeout))
                                   (trace/span "d/db" "peer-call" (d/db conn)))) conn)) initial)
            ;; [DX-RD4] An unpinned reach with atLeastPosition answers at the peer's head once it has that position.
            {db :db at-least-micros :waitMicros} (if wanted (at-least/await! name conn db wanted) {:db db})
            db (trace/span "storage/await-record-time" "gateway" (storage/await-record-time name conn db input))]
        (timed start {:status 200 :headers (cond-> {"Content-Type" "application/json; charset=utf-8" "x-tx2-waited" (str (boolean waited))}
                                             wanted (assoc "x-tx2-at-least" (str (:position wanted)) "x-tx2-at-least-wait-micros" (str at-least-micros)))
         :body (trace/span "reach/response" "gateway" (reach/response name db (if (.endsWith ^String uri "reach-many") input (assoc input "roots" [(get input "root")])) (:generation view) (:recent view)))}))
      (re-matches #"/v1/db/(?:s-[0-9a-f]{32}|s2-[A-Za-z0-9_-]+)/(snapshot|release|transact|read|q|claim|fence|settings|operation/[^/]+)" uri)
      (let [[_ _ _ name action id] (clojure.string/split uri #"/") db-uri (db-uri name) start (System/nanoTime)
            input (when (= request-method :post) (trace/read-span "gateway.request-decode" "gateway" (request-json body)))
            conn (when (and (not= action "release") (or (= action "transact") (not (get input "handle")))) (connection db-uri))
            ;; [EXP-DA01] Why: held queries need no transactor sync and must never substitute a new db between requests (Q89d). Rejected: unconditional per-request sync.
            db (when conn
                 (trace/span "storage/await-position" "gateway" (storage/await-position (trace/span "d/db" "peer-call" (d/db conn))
                   (if (= action "claim") (get input "position") (get-in input ["basis" "recordedPosition"]))
                   (get input "basisWaitMs")
                   (fn [remaining] (if-let [t (get input "basisT")]
                                     (trace/span "d/sync" "peer-wait" (deref (d/sync conn (Long/parseLong ^String t)) remaining :triplex.gateway.storage/timeout))
                                     (trace/span "d/db" "peer-call" (d/db conn)))) conn)))
            ;; [DX-RD4] Why: snapshot, read and q resolve an unpinned basis from the peer's head; atLeastPosition makes
            ;; that head at least the reader's receipt. Rejected: accepting it silently on routes that never read a head.
            wanted (when (contains? input "atLeastPosition")
                     (when-not (#{"snapshot" "read" "q"} action)
                       (codec/invalid "atLeastPosition is accepted only on basis, snapshot, read, q, reach and reach-many"))
                     (at-least/from-body input))
            {db :db at-least-micros :waitMicros} (if wanted (at-least/await! name conn db wanted) {:db db})
            db (when conn (trace/span "storage/await-record-time" "gateway" (storage/await-record-time name conn db input)))]
        ;; [DX-DEMO1] Why: every read route reports the gateway's own time beside the reply.
        ;; Rejected: inferring server time from the client's round trip.
        (timed start (let [result (case action
            "snapshot" (storage/begin! name db)
            "release" (storage/release! name (get input "handle"))
            "transact" (try (trace/span "storage/commit!" "gateway" (storage/commit! name conn db input))
                         (finally (when (get input "release") (storage/release! name (get input "handle")))))
            "read" (trace/span "storage/read-rows" "gateway"
                     ;; [DX-XQ7] With TX2_READ_IO_COUNTERS=1 each read's io-stats are summed (question_reader.clj).
                     (if (and qr/read-io-enabled (not (trace/read-sample?)))
                       (qr/count-read-io #(storage/read-rows name db input))
                       (storage/read-rows name db input)))
            "q" (trace/span "query/run" "gateway"
                  (do (when (and privacy/*cut* (not (lean/enabled? (or db (storage/held-db name (get input "handle"))))))
                        (throw (ex-info "Lean queries need current erasure-aware value semantics"
                                        {:status 409 :code "ErasureQueryUnsupported" :route "q"})))
                      (when (and (nil? privacy/*cut*) lean-query/enabled (lean/enabled? (or db (storage/held-db name (get input "handle")))))
                        (lean-query/assert-unprotected! (or db (d/db (connection db-uri)))))
                      (query/run name db input)))
            ;; [DX-S6] An operation ID has one stored form, the client's own, on every gateway (S5 R2-1).
            "operation" (do ((requiring-resolve 'triplex.gateway.account-claims/check-ids!) [(java.net.URLDecoder/decode ^String id "UTF-8")])
                            (storage/operation db id))
            ;; [DX-S6] Why: a caller with an unknown outcome makes it decided: committed, or fenced and never committed.
            ;; Rejected: waiting a fixed time for the original (a stopped gateway's save can still be in the transactor).
            "fence" ((requiring-resolve 'triplex.gateway.outcome/fence!) conn (get input "operationId") storage/operation)
            ;; [DX-S6] Turns the database's account-ID setting on (one way); only a process with TX2_ACCOUNT_CLAIMS=1 may.
            "settings" (do (when-not (true? (get input "accountIds")) (codec/invalid "Only {\"accountIds\": true} is accepted"))
                           ;; [DX-S6b] The answer names the transaction that turned it on (its Datomic t), so a
                           ;; caller can tell saves committed before it from saves after it.
                           (let [db ((requiring-resolve 'triplex.gateway.account-claims/turn-on!) conn)]
                             {:accountIds true :t ((requiring-resolve 'triplex.gateway.account-claims/setting-t) db)}))
            "claim" (let [cut (storage/at-position db (get input "position"))
                          id (get input "commandId")
                          _ ((requiring-resolve 'triplex.gateway.account-claims/check-ids!) [id])
                          ;; [DX-S6] A caller naming its account finds its own claim only; a plain claim of other accounts
                          ;; is answered taken, never returned (S5 R2-4).
                          account ((requiring-resolve 'triplex.gateway.account-claims/account-for) cut input)
                          [claim status] (if account
                                           ((requiring-resolve 'triplex.gateway.account-claims/find-claim) conn cut id account)
                                           [(d/entid cut [:triplex.claim/command-id id])])
                          tx (when claim (ledger/claim-tx cut claim))
                          pos (when (and tx (d/entid cut :triplex.group/position)) (storage/value cut tx :triplex.group/position))
                          visible (and claim (or (nil? pos) (nil? (get input "position")) (<= pos (get input "position"))))
                          tx-id (when visible (ledger/claim-tx-id cut claim))]
                      (cond-> {:txId tx-id}
                        (= status :taken) (assoc :taken true)
                        (and visible (true? (get input "receipt"))) (assoc :commandId id
                          :receipt (storage/operation cut (storage/value cut tx :triplex.tx/operation-id))))))]
          (cond-> (response 200 (cond-> result (and wanted (map? result)) (assoc :atLeast (:position wanted))))
            wanted (assoc-in [:headers "x-tx2-at-least-wait-micros"] (str at-least-micros))))))
      ;; [DX-XQ3] The ID list route (questions across subjects, step 0); absent unless TX2_ID_LISTS=1.
      (and ids/enabled (= :post request-method) (re-matches #"/v2/db/(?:s-[0-9a-f]{32}|s2-[A-Za-z0-9_-]+)/ids" uri))
      (let [name (nth (clojure.string/split uri #"/") 3) input (request-json body) start (System/nanoTime)]
        (try (timed start (response 200 (trace/span "ids/page" "gateway" (ids/page name (connection (db-uri name)) input))))
             (catch clojure.lang.ExceptionInfo e
               (let [{:keys [status code maximum retryAfterMs]} (ex-data e)]
                 (if (and status code)
                   (timed start (response status (cond-> {:code code :message ((requiring-resolve 'triplex.gateway.reply/message) e name) :route "ids"}
                                                   (some? maximum) (assoc :maximum maximum)
                                                   (some? retryAfterMs) (assoc :retryAfterMs retryAfterMs))))
                   (throw e))))))
      ;; [DX-API1] One API call's reads at one position in one request (batch.clj); absent unless TX2_READ_BATCH=1.
      (and batch/enabled (= :post request-method) (re-matches #"/v2/db/(?:s-[0-9a-f]{32}|s2-[A-Za-z0-9_-]+)/batch" uri))
      (let [name (nth (clojure.string/split uri #"/") 3) input (trace/read-span "gateway.request-decode" "gateway" (request-json body))
            start (System/nanoTime) view (connection-view (db-uri name))]
        (timed start {:status 200 :headers {"Content-Type" "application/json; charset=utf-8"}
                      :body (trace/span "batch/run" "gateway" (batch/run name view input))}))
      ;; [DX-XQ6] The exact sweep (questions across subjects, read subject by subject); absent unless TX2_SWEEP=1.
      (and sweep/enabled (= :post request-method) (re-matches #"/v2/db/(?:s-[0-9a-f]{32}|s2-[A-Za-z0-9_-]+)/sweep" uri))
      (let [name (nth (clojure.string/split uri #"/") 3) input (request-json body) start (System/nanoTime)
            protected (or (:attrs privacy/*cut*) #{})]
        (try (timed start (response 200 (trace/span "sweep/page" "gateway" (sweep/page name (connection (db-uri name)) protected input))))
             (catch clojure.lang.ExceptionInfo e
               (let [{:keys [status code maximum retryAfterMs]} (ex-data e)]
                 (if (and status code)
                   (timed start (response status (cond-> {:code code :message ((requiring-resolve 'triplex.gateway.reply/message) e name) :route "sweep"}
                                                   (some? maximum) (assoc :maximum maximum)
                                                   (some? retryAfterMs) (assoc :retryAfterMs retryAfterMs))))
                   (throw e))))))
      :else (response 404 {:code "NotFound"}))
    (catch Exception e0
      ;; [DX-ERA2 fifth pass] the PostgreSQL authority's session lost mid-way: a typed 503, never a 400; on a database
      ;; route with the completion tag, so route-handler completes what it left pending
      (let [db-route? (boolean (re-matches #"/v[12]/db/s2-[A-Za-z0-9_-]+/.+" uri))
            e (if (authority-fault? e0)
                (do ((requiring-resolve 'triplex.gateway.failures/note!) "authority" uri e0)
                    (if db-route? (authority-refusal e0)
                      (ex-info "The removal authority is unavailable" {:status 503 :code "ErasureFrontierUnavailable"} e0)))
                e0)]
      ;; [DX-ERA2 fifth pass, Z3] a refusal that starts a completion (a pending removal, a missing log) leaves with its
      ;; tag: route-handler completes it once the request's locks are released
      (when (:removal-pending (ex-data e)) (throw e))
      (when (:removal-log-missing (ex-data e)) (throw e))
      ;; [DX-S6] A write route's failure without a status is a refusal only when decided; otherwise 503 OutcomeUnknown.
      ;; [DX-N1, N3] a typed refusal keeps its own message; any other exception answers a fixed text and is logged
      ;; here, scrubbed (reply/message)
      (response (or (:status (ex-data e)) (if (= uri "/health") 503 (write-status request-method uri e)))
                                (cond-> {:code (or (:code (ex-data e)) (if (= 503 (write-status request-method uri e)) "OutcomeUnknown" "GatewayError")) :message ((requiring-resolve 'triplex.gateway.reply/message) e nil "gateway-error") :maximum (or (:maximum (ex-data e)) (:expectedSequence (ex-data e))) :route (:route (ex-data e))}
                                  (:expectedSequence (ex-data e)) (assoc :expectedSequence (:expectedSequence (ex-data e)))
                                  (:retryAfterMs (ex-data e)) (assoc :retryAfterMs (:retryAfterMs (ex-data e)))
                                  (:estimatedMicros (ex-data e)) (assoc :estimatedMicros (:estimatedMicros (ex-data e)))
                                  ;; [DX-XQ4] find's refusals say whether the exact sweep answers the same question.
                                  (:fallback (ex-data e)) (assoc :fallback (:fallback (ex-data e)))
                                  ;; [DX-S6] An unknown outcome names the failure's class (S5 R2-8).
                                  (string? (:cause (ex-data e))) (assoc :cause (:cause (ex-data e)))))))))
(defn- with-privacy-guards [scopes work]
  (if-let [[scope & more] (seq scopes)]
    (privacy/guard scope #(with-privacy-guards more work))
    (work)))

(defn route-handler-routed [{:keys [uri request-method body query-string] :as request}]
  (if-let [[_ name action] (re-matches #"/v[12]/db/(s2-[A-Za-z0-9_-]+)/(.+)" uri)]
    ;; [DX-ERA2 fifth pass] a delivery's source database, kept for the refusal handler below
    (let [delivery-source (volatile! nil)]
    (try
      (let [[conn db] (trace/span "privacy/current-data" "gateway"
                        (let [uri (db-uri name)
                              view (connection-view uri)
                              conn (:conn view)]
                          ;; [DX-S6d] S5 R5-4: every POST to a database closes an older build's window first.
                          (when (= :post request-method)
                            (let [known (:catalogue-writer view)
                                  profile (when-not privacy/catalogue-enabled?
                                            (if (#{:ordinary :marked} known)
                                              known
                                              ((requiring-resolve 'triplex.gateway.removal-commit/writer-profile!)
                                               connections uri view nil)))
                                  writes? (#{"transact" "fence" "settings" "request-index" "protection" "erase"
                                             "restore-erasure" "removal-per-account" "removal-commit-boundary"
                                             "removal-log-reconcile" "removal-log-rebuild" "removal-replay-rule"
                                             "removal-stamp-required" "removal-policy-copy-drop" "catalogue-retire"} action)]
                              ;; POST also serves reads. Skip native window maintenance for a read-only peer.
                              (if (#{:marked :opening} profile)
                                (when writes?
                                  (if (= :opening profile) (privacy/unavailable!)
                                    ((requiring-resolve 'triplex.gateway.removal-commit/catalogue-writer-required!))))
                                ((requiring-resolve 'triplex.gateway.account-claims/close-window!) conn))))
                          [conn (d/db conn)]))
            ;; [DX-ERA2] A database guarded per account (TX2_REMOVAL_PER_ACCOUNT=1 and the database moved): requests use
            ;; the published cut while another removal is prepared, and writes are fenced on their own accounts.
            per-account (removal-scope/per-account? db)]
        (cond
          (when privacy/catalogue-enabled?
            (when (= :post request-method) (= action "catalogue-retire")))
          (response 200 ((requiring-resolve 'triplex.gateway.attribute-catalogue/retire!) name conn (request-json body)))

          (and (= :post request-method) (= action "protection"))
          (let [input (request-json body)]
            ;; [DX-XQ4] A declared attribute is keyed by value; protecting it would make the index a lookup by protected value.
            (when (if privacy/catalogue-enabled?
                    ((requiring-resolve 'triplex.gateway.attribute-catalogue/ready) name db)
                    true)
              (cross-find/refuse-protecting-declared! db input))
            ;; [DX-ERA2 sixth pass, V1] guarded per account: compared with the policy stored in the database, never the log
            (let [declared (if per-account
                             ((requiring-resolve 'triplex.gateway.removal-commit/protect!) name conn input)
                             (erase/declare! name conn db input))]
              ;; [DX-ERA6 ninth pass] a process allowed to turns the database's replay rule on once it is protected
              (when @(requiring-resolve 'triplex.gateway.removal-commit/replay-rule)
                ((requiring-resolve 'triplex.gateway.removal-commit/turn-on-replay-rule!) name conn))
              (response 200 declared)))
          (and (= :post request-method) (= action "erase"))
          ;; [DX-ERA6, the save line's third review R3-2, route 2] a removal's command ID is stored as a claim: it may not
          ;; begin with the reserved account prefix (400 InvalidValue, as on every other route), so a removal can never
          ;; take an account's scoped command ID first
          (let [input (request-json body)]
            (when (map? input) ((requiring-resolve 'triplex.gateway.account-claims/check-ids!) [(get input "commandId")]))
            (response 200 (erase/erase! name conn input)))
          (and (= :post request-method) (= action "restore-erasure"))
          (do
            ;; [DX-ERA2 seventh pass, X12] guarded per account: this gateway's cut is first refreshed through log-cut,
            ;; which re-reads a head whose policy copy another gateway rewrote (same chain only), so the route's own
            ;; read of the log is not refused once by a stale cache
            (when (removal-scope/per-account? db)
              (try ((requiring-resolve 'triplex.gateway.removal-commit/log-cut) name db)
                   (catch Exception e ((requiring-resolve 'triplex.gateway.failures/note!) "restore-refresh" name e))))
            (response 200 (erase/replay-after-restore! name conn)))
          (and removal-scope/enabled (= :post request-method) (= action "removal-per-account"))
          (let [input (request-json body)
                ;; [DX-ERA2 sixth pass] back to the database-wide rule: the log's policy copy made the database's first
                _ (when (and per-account (map? input) (true? (get input "back")))
                    ((requiring-resolve 'triplex.gateway.removal-commit/before-move-back!) name conn)
                    ;; [DX-ERA6 ninth pass] the replay rule is one-way: a database that ran it per account keeps it
                    ((requiring-resolve 'triplex.gateway.removal-commit/turn-on-replay-rule!) name conn))
                moved (removal-scope/per-account! name conn input)
                ;; [DX-ERA2 fifth pass, Z2] a database guarded per account holds its own protection policy
                _ (when (:perAccount moved) ((requiring-resolve 'triplex.gateway.removal-commit/adopt-policy!) name conn (d/db conn)))]
            ;; [DX-ERA2 fifth pass] a process allowed to turns the commit boundary on once the database is per account
            (response 200 (if (and (:perAccount moved) @(requiring-resolve 'triplex.gateway.removal-commit/may-turn-on))
                            (assoc moved :boundary (:boundary ((requiring-resolve 'triplex.gateway.removal-commit/turn-on!) name conn)))
                            moved)))
          ;; [DX-ERA2 fifth pass] the one-way move to the commit boundary (a process allowed to: TX2_REMOVAL_COMMIT_BOUNDARY=1)
          (and removal-scope/enabled (= :post request-method) (= action "removal-commit-boundary"))
          (response 200 ((requiring-resolve 'triplex.gateway.removal-commit/turn-on!) name conn))
          ;; [DX-ERA2 fifth pass] the operator's way out of RemovalLogConflict (records that differ only in position)
          (and removal-scope/enabled (= :post request-method) (= action "removal-log-reconcile"))
          (response 200 ((requiring-resolve 'triplex.gateway.removal-commit/reconcile!) name conn (request-json body)))
          ;; [DX-ERA2 fourth pass] the removal log rebuilt from the data (behind, a pending copy, or missing)
          (and removal-scope/enabled (= :post request-method) (= action "removal-log-rebuild"))
          (response 200 ((requiring-resolve 'triplex.gateway.removal-commit/rebuild-log!) name conn (request-json body)))
          ;; [DX-ERA6 ninth pass] the database's replay rule turned on for good (a process allowed to; the route exists
          ;; only there)
          (and @(requiring-resolve 'triplex.gateway.removal-commit/replay-rule) (= :post request-method) (= action "removal-replay-rule"))
          (response 200 ((requiring-resolve 'triplex.gateway.removal-commit/replay-rule-route!) name conn (request-json body)))
          ;; [DX-ERA6 ninth pass, F4] the database's stamp requirement turned on for good (its own permission)
          (and @(requiring-resolve 'triplex.gateway.removal-commit/stamp-required-permitted) (= :post request-method) (= action "removal-stamp-required"))
          (response 200 ((requiring-resolve 'triplex.gateway.removal-commit/stamp-required!) name conn (request-json body)))
          ;; [DX-ERA6 eighth pass, R3] the way out of RemovalPolicyBehind that protects nothing new
          (and removal-scope/enabled (= :post request-method) (= action "removal-policy-copy-drop"))
          (response 200 ((requiring-resolve 'triplex.gateway.removal-commit/drop-copy-attributes!) name conn (request-json body)))
          :else
          (let [[protected-wire input] (when (and (= :post request-method) (= action "transact"))
                                        (write-wire/open name (request-json body)))
                managed-write? (and input (trace/span "privacy/write-policy" "gateway" (privacy/managed? name db)))
                ;; [DX-ERA6 ninth pass] the replay rule is the database's: a process allowed to turns it on before the
                ;; first protected save is judged, and the request runs the rule read here, once (`*replay-rule*`)
                db (if managed-write? ((requiring-resolve 'triplex.gateway.removal-commit/ensure-replay-rule!) name conn db) db)
                ;; [DX-ERA6, the merge with b75d15488] read when first needed (a save that states frameSourceK, an answer of
                ;; a protected database, a check under the binding below), so a request that needs no rule reads none: with
                ;; every option off a log or read route does exactly the one branch's reads
                ;; The read runs with `*replay-rule*` cleared: forced inside the binding below, it would otherwise find
                ;; this delay bound and force itself again (a stack overflow)
                rule (delay (with-bindings {(requiring-resolve 'triplex.gateway.removal-commit/*replay-rule*) nil}
                              ((requiring-resolve 'triplex.gateway.removal-commit/replay-rule?) db)))
                source (get input "erasureSourceDatabase")
                _ (when (and source (not (and (string? source) (re-matches #"s2-[A-Za-z0-9_-]+" source))))
                    (codec/invalid "Invalid source scope for protected delivery"))
                _ (vreset! delivery-source source)
                ;; [DX-ERA2] Per account, a ticket naming its source accounts holds those accounts' locks only.
                ticket-accounts (when (and per-account managed-write? (nil? source)) (removal-scope/ticket-accounts input))
                [independent db] (if (and managed-write? (or subject/enabled per-account) (nil? source)
                                          (not (contains? input "erasureSeq"))
                                          (not (true? (get input "erasureReplay"))))
                                   (let [[cut db] (if per-account (removal-scope/request-cut name conn db) [(privacy/cut name db) db])]
                                     ;; [DX-ERA2 fourth pass] a write waits while the data is behind the log
                                     ;; [DX-ERA6 eighth pass, R3] and a save of an attribute the stored policy lacks
                                     (when per-account ((requiring-resolve 'triplex.gateway.removal-commit/check-writes!) cut db input))
                                     [(when (or (not (:sealed cut)) (envelope/shared?)) cut) db])
                                   [nil db])
                ;; [DX-ERA7, the ninth review's V6] the protected-transport rule before the path is chosen: a sealed
                ;; database's save on the unlocked path (the per-subject writer with a shared key store, or a database
                ;; guarded per account) is refused over the plain transport as the locked path refuses it below
                _ (when (and (:sealed independent) (write-wire/required?) (not protected-wire))
                    (privacy/failure! 400 "ProtectedWriteRequired" "Use the configured protected save transport"))
                ;; [DX-ERA6] with the replay rule on, the merged rule (removal-commit/decline-check!, before the save) judges
                ;; the frame from all three points it states; the writers then see the request without `frameSourceK`, so
                ;; the save line's own check (first source only, a null first source counting as before every removal)
                ;; does not decline a replay the merged rule lets through (its R3-6). With the rule off nothing changes.
                request (cond-> request input (assoc :privacy-input (if (and (map? input) (contains? input "frameSourceK")
                                                                              @rule)
                                                                       (dissoc input "frameSourceK")
                                                                       input)))
                run (fn [cut]
                      (trace/attribute! :erasureGuarded (boolean cut))
                      (binding [privacy/*cut* cut privacy/*database* name privacy/*data* db
                                ;; [DX-ERA2 sixth pass] guarded per account, a value of an attribute added to the policy
                                ;; later may be stored in clear (saved before the addition): it is read as stored
                                privacy/*unseal* (fn [id e a value]
                                                   (if (and (contains? (:added cut) a) (not= value (envelope/token id)))
                                                     value
                                                     (envelope/decode! name (d/db conn) id e a value)))]
                        (let [answer (if (and (= :get request-method) (= action "erasure-frontier"))
                                       (response 200 (cond-> {:database name :protected (boolean cut)
                                                              :seq (or (:seq cut) 0) :erased (or (:erased cut) {})}
                                                       ;; [DX-ERA2 fifth pass, B5] what a cache keys on; [seventh pass, (a)] only
                                                       ;; where the replay rule runs (every
                                                       ;; option off: the frontier as on the merged line)
                                                       ;; [DX-ERA7, the ninth review's V8] an unprotected database (no
                                                       ;; cut) reads no rule: it has none
                                                       (and cut (or (:per-account cut) @rule))
                                                       (assoc :removalStamp (or (:stamp cut) (:seq cut) 0))
                                                       (:per-account cut)
                                                       (merge (removal-scope/frontier-fields cut query-string))
                                                       ;; [DX-ERA2 sixth pass, V3] the stamp alone (the SDK reads it once
                                                       ;; before an optimistic commit that holds none)
                                                       (and query-string (re-find #"(^|&)stampOnly=1(&|$)" query-string))
                                                       (dissoc :erased)
                                                       ;; [DX-IMP2] The removed families an importer must leave out.
                                                       policy/import-whole? (assoc :families (vec (sort (:families cut))))))
                                       ;; [DX-ERA6 eighth pass] the input as sent, for the creation rule (M1-c)
                                       (with-bindings {(requiring-resolve 'triplex.gateway.removal-commit/*frame-input*) input}
                                         (route-handler-base request)))]
                          (cond-> answer
                            cut (assoc-in [:headers "x-triplex-erasure-seq"] (str (:seq cut)))
                            ;; [DX-ERA2 fifth pass, B5] the value that changes at the commit with the commit boundary
                            (and cut (or (:per-account cut) @rule))
                            (assoc-in [:headers "x-triplex-removal-stamp"] (str (or (:stamp cut) (:seq cut))))))))]
            ;; [DX-ERA6 ninth pass] every check of this request runs the one rule read above (the delay, read at most once)
            (with-bindings {(requiring-resolve 'triplex.gateway.removal-commit/*replay-rule*) rule}
            (cond
              independent
              ;; [DX-ERA2] Per account the cut was checked by request-cut; the fence decides at the serial point.
              (do (when-not per-account (privacy/verify-data! independent db))
                  ;; [DX-ERA2 fifth pass, R2-2] a save framed before a removal of its subject, or under a declined command
                  ;; [DX-ERA7, the ninth review's V3] with the replay rule on the decline check refuses (and records) here,
                  ;; before the writers, so the save line's guard! (S5 R4-1, R4-4: first, before any check that can refuse)
                  ;; runs first here too; with the rule off the check does nothing and guard! stays first in the writers
                  (when @rule ((requiring-resolve 'triplex.gateway.account-claims/guard!) conn))
                  ((requiring-resolve 'triplex.gateway.removal-commit/decline-check!) name conn db input)
                  ((requiring-resolve 'triplex.gateway.removal-commit/after-refusal) name conn input
                   (let [answer (run independent)]
                     ;; [DX-ERA2 sixth pass, V9] refused at the serial point because its database moved to the commit
                     ;; boundary after it was planned: planned once more on the database as it is now
                     (if ((requiring-resolve 'triplex.gateway.removal-commit/boundary-moved?) conn independent answer)
                       (let [[again db-again] (removal-scope/request-cut name conn (erase/sync! conn))]
                         ((requiring-resolve 'triplex.gateway.removal-commit/check-writes!) again db-again input)
                         ((requiring-resolve 'triplex.gateway.removal-commit/decline-check!) name conn db-again input)
                         (run again))
                       answer))))

              (and input (or managed-write? source))
              ;; [DX-ERASE1] Why: the source cannot publish an erasure between validation and recipient commit.
              ;; Rejected: an HTTP recheck followed by an independent recipient write.
              (with-privacy-guards (if ticket-accounts
                                     (sort (map #(removal-scope/lock-name name %) ticket-accounts))
                                     (sort (cond-> #{} managed-write? (conj name) source (conj source))))
                (fn []
                  (let [[current next] (trace/span "privacy/write-frontier" "gateway"
                                         (let [current (d/db conn)]
                                           (if (and per-account managed-write?)
                                             (let [[cut current] (removal-scope/request-cut name conn current)]
                                               ((requiring-resolve 'triplex.gateway.removal-commit/check-writes!) cut current input)
                                               [current cut])
                                             [current (privacy/cut name current)])))]
                    (when (and managed-write? (nil? next)) (privacy/unavailable!))
                    (when (and (:sealed next) (write-wire/required?) (not protected-wire))
                      (privacy/failure! 400 "ProtectedWriteRequired" "Use the configured protected save transport"))
                    (when-not (:per-account next) (trace/span "privacy/verify-write" "gateway" (privacy/verify-data! next current)))
                    (when (or source (contains? input "erasureSeq"))
                      (if source
                        ;; [DX-ERA2 fifth pass, Z6] a source that does not exist is refused like a source whose ticket
                        ;; is stale: the answer does not tell whether a database of that name exists
                        (let [source-db (try (d/db (connection (db-uri source)))
                                             (catch Exception e
                                               ((requiring-resolve 'triplex.gateway.failures/note!) "delivery-source" source e)
                                               (privacy/stale!)))]
                          (if removal-scope/enabled
                            ;; [DX-ERA3 M4] a pending removal in the source refuses with the tagged 503 naming it
                            ((requiring-resolve 'triplex.gateway.removal-commit/check-source!) source source-db (get input "erasureSeq"))
                            (let [source-cut (privacy/cut source source-db)]
                              (privacy/verify-data! source-cut source-db)
                              (privacy/ensure-seq! source-cut (get input "erasureSeq")))))
                        (removal-scope/ensure-ticket! next input)))
                    ;; [DX-ERA2 fifth pass, R2-2] the same on the general writer's path
                    (if managed-write?
                      (do ;; [DX-ERA7, V3] guard! before the decline check, as on the unlocked path above
                          (when @rule ((requiring-resolve 'triplex.gateway.account-claims/guard!) conn))
                          ((requiring-resolve 'triplex.gateway.removal-commit/decline-check!) name conn current input)
                          ((requiring-resolve 'triplex.gateway.removal-commit/after-refusal) name conn input
                           (let [answer (run next)]
                             ;; [DX-ERA2 sixth pass, V9] the same on this path (its locks are still held): planned once
                             ;; more when the database moved to the commit boundary after the plan; its ticket is
                             ;; checked again
                             (if (and per-account ((requiring-resolve 'triplex.gateway.removal-commit/boundary-moved?) conn next answer))
                               (let [[again db-again] (removal-scope/request-cut name conn (erase/sync! conn))]
                                 ((requiring-resolve 'triplex.gateway.removal-commit/check-writes!) again db-again input)
                                 (when (and (nil? source) (contains? input "erasureSeq")) (removal-scope/ensure-ticket! again input))
                                 (run again))
                               answer))))
                      (run next)))))
              ;; [DX-ERASE1] Why: a guarded write only needs the cut verified inside the writer lock.
              ;; Rejected: reading and hashing the authority twice on every guarded save.
              :else
              (let [read-cut (when-not input
                               (trace/span "privacy/frontier" "gateway"
                                 (if per-account (first (removal-scope/request-cut name conn db)) (privacy/cut name db))))]
                (when (and read-cut (not per-account)) (trace/span "privacy/verify-data" "gateway" (privacy/verify-data! read-cut db)))
                ;; [DX-ERA3 M1] on the log's boundary a read never serves a pending removal already committed in the data
                ;; from the log before it: that removal is published first
                (let [read-cut (if (:committed-pending read-cut)
                                 ((requiring-resolve 'triplex.gateway.removal-commit/publish-for-read!) name conn)
                                 read-cut)]
                (when (contains? input "erasureSeq") (removal-scope/ensure-ticket! read-cut input))
                (run read-cut))))))))
      (catch Exception e0
        (let [;; [DX-ERA2 fifth pass] the PostgreSQL authority's session lost mid-way (the removal route, or anything
              ;; else that reached the authority here): a typed 503 with the completion tag, never a 400
              e (if (and (authority-fault? e0) (not (:authority-fault (ex-data e0))))
                  (do ((requiring-resolve 'triplex.gateway.failures/note!) "authority" name e0) (authority-refusal e0))
                  e0)
              info (ex-data e)
              per-account? (fn [db-name] (try (removal-scope/per-account? (d/db (connection (db-uri db-name))))
                                              (catch Exception _ false)))
              source @delivery-source]
          ;; [DX-ERA3 N1] a write refused by a pending removal: this gateway completes that removal (its locks released)
          ;; [DX-ERA3 M4] or the delivery's source database, when its pending removal refused the delivery
          ;; [DX-ERA2 fifth pass] after an authority fault only on a database guarded per account (under today's
          ;; database-wide rule completing a removal without its client is the owner's decision)
          (when (and (:removal-pending info) (or (not (:authority-fault info)) (per-account? name)))
            (let [target (or (:removal-database info) name)]
              (when ((requiring-resolve 'triplex.gateway.removal-commit/catalogue-writable?) connections target)
                ((requiring-resolve 'triplex.gateway.removal-commit/complete-pending!) target (connection (db-uri target))))))
          ;; [DX-ERA2 fifth pass] a delivery refused with an untagged 503 while its source database has a removal pending
          ;; (a source check that does not carry the tag, as the account-ticket line's source-ticket! did): this gateway
          ;; completes the source's removal as the tag would have, so the delivery's next try can pass
          (when (and source (not (:removal-pending info)) (= 503 (:status info)) (= "ErasureFrontierUnavailable" (:code info))
                     (per-account? source) (some? (privacy/pending source)))
            (when ((requiring-resolve 'triplex.gateway.removal-commit/catalogue-writable?) connections source)
              (try ((requiring-resolve 'triplex.gateway.removal-commit/complete-pending!) source (connection (db-uri source)))
                   (catch Exception x ((requiring-resolve 'triplex.gateway.failures/note!) "source-completion" source x)))))
          ;; [DX-ERA2 fifth pass, Z2] a missing removal log is rebuilt from the data and the database's policy (locks
          ;; released); this request answers 503 and the next one is served
          (when (:removal-log-missing info)
            (when ((requiring-resolve 'triplex.gateway.removal-commit/catalogue-writable?) connections name)
              (try ((requiring-resolve 'triplex.gateway.removal-commit/rebuild-log!) name (connection (db-uri name)) {})
                   (catch Exception x ((requiring-resolve 'triplex.gateway.failures/note!) "log-rebuild" name x)))))
          ;; [DX-ERA2 sixth pass, V3] a refusal that carries headers (a declined save carries the current removal stamp)
          ;; [DX-N1, N3] a typed refusal keeps its own message; any other exception answers a fixed text
          ;; [DX-S6] a failure without a status is a refusal only when decided; otherwise 503 OutcomeUnknown, which names
          ;; the failure's class (S5 R2-8)
          (let [status (or (:status info) (write-status request-method uri e))]
            (update (response status (cond-> {:code (or (:code info) (if (= 503 status) "OutcomeUnknown" "GatewayError")) :message ((requiring-resolve 'triplex.gateway.reply/message) e name)}
                                       (= 503 status) (assoc :cause (or (:cause info) ((requiring-resolve 'triplex.gateway.outcome/kind) e)))))
                    :headers merge (:headers info)))))))
    (route-handler-base request)))

;; [DX-XQ7] Why: a question reader serves only questions across subjects, and a gateway beside one refuses them, before
;; any privacy or database work (question_reader.clj). With both options unset `qr/guard` is nil for every request.
(defn route-handler [request] (or (qr/guard request) (route-handler-routed request)))
;; [DX-N1, N3] Why: nothing an exception carries reaches a caller, also from outside the routes' own catches (the
;; question reader's guard, an Error): a last answer with a fixed text, the detail logged (reply/message).
;; Rejected: Jetty's error page (it prints the exception's message).
(defn- route-handler-guarded [request]
  (try (route-handler request)
       (catch Throwable t (response 500 {:code "GatewayError" :message ((requiring-resolve 'triplex.gateway.reply/message) t nil)}))))
;; [DX-LR2, review F4 and F6] Why: the last guard of every handler Jetty is given (this one, ha-observer's wrapper,
;; ha-shared's) must not call what may have failed: reply/message (or failures/note! under it) throwing in a last catch
;; left the handler and Jetty answered its HTML page with the exception's class and message. So it answers a literal
;; fixed text, byte for byte (response 500 {:code "GatewayError" :message reply/fixed}), and logs at `where` inside its
;; own try. Rejected: reply/message here (the function that failed); a copy of the literal per handler.
(defn last-answer [where ^Throwable t]
  (try ((requiring-resolve 'triplex.gateway.failures/note!) where nil t)
       (catch Throwable _ nil))
  {:status 500
   :headers {"Content-Type" "application/json; charset=utf-8"}
   :body "{\"code\":\"GatewayError\",\"message\":\"The gateway could not complete the request\"}"})
;; [DX-N1R F1] the last answer is around the trace wrapper too: an exception it raises answers the same fixed JSON
(defn handler [request]
  (try (trace/handler route-handler-guarded request)
       (catch Throwable t (last-answer "handler" t))))
;; [DX-LR1] The namespaces a request or a worker resolves lazily (requiring-resolve) on a path that can run in two
;; threads at once, loaded before a gateway entry point starts a worker or accepts a request.
;; Why: requiring-resolve resolves first and requires only when that fails, and the compiler interns a defn's var
;; before it compiles the body and binds it. So at a namespace's first use a second thread can get the var while the
;; first is still loading the namespace, and call it unbound: an IllegalStateException in the answer path itself
;; (reply/message, outcome/kind), which turns a typed refusal into 503 OutcomeUnknown, 500, or, when every lookup loses,
;; Jetty's own error page with the exception's text (the derived-copies builder's series: 4 of 657,579 oracles).
;; Loaded here, after every namespace main requires: a stored function's code is built when its own namespace loads,
;; before this point, so no stored-function identity moves (lr1/gate: identities against the one branch).
;; Rejected: requiring them from an early namespace (it moves the stored functions' generated names, as on 2026-11-25);
;; a lock around every lookup (every answer would pay it); catching the unbound call (the catch is the path that fails).
(def answer-path-namespaces
  "Every gateway namespace resolved lazily at request or worker time that main does not load: the reply texts, the
  outcome rule, the failure lines, the account IDs (its install hooks are the ones a scope's open loads first; with
  the account setting absent they transact exactly what they are given), the PostgreSQL key pool, the import bound."
  '[triplex.gateway.reply triplex.gateway.outcome triplex.gateway.failures triplex.gateway.account-claims
    triplex.gateway.key-pool triplex.gateway.import-bound
    ;; [DX-ERA6, the load hook's second commit (lr1/REVIEW-1.md Q8)] removal on request: resolved lazily from early
    ;; files (erase, storage, envelope, subject-create, removal-scope) and from main, never required by main. Last, after
    ;; account-claims: removal-commit's stored function is a quoted literal without generated names (`commit-code`), so
    ;; its text is the same whenever it loads; its load reads only environment settings (era6/REMOVAL-ON-SAVE-LINE.md 11).
    triplex.gateway.removal-ack triplex.gateway.removal-repair triplex.gateway.removal-commit])

(defn load-answer-path!
  "[DX-LR1] Loads `answer-path-namespaces`; idempotent. serve! calls it first, and so does every entry point that
  starts Jetty without serve! (ha-observer's fleet mode, ha-shared, the engine's dedicated reader: lr1/ENTRY-POINTS.md)."
  []
  ;; [DX-LR2, review F3] Why: the lock requiring-resolve's serialized-require takes, so two callers at once (or a
  ;; lookup beside it) load each file once. Rejected: plain require (two threads in the hook both load every file).
  (locking clojure.lang.RT/REQUIRE_LOCK
    (doseq [n (if privacy/catalogue-enabled?
                (conj answer-path-namespaces 'triplex.gateway.attribute-catalogue 'triplex.gateway.catalogue-write)
                answer-path-namespaces)]
      (require n))))

(defn removal-start-check!
  "[DX-ERA3 N5, DX-ERA6 eighth pass R5 and (iii)] The removal's start check, over the databases `names` returns: every
  database guarded per account whose data and removal log disagree; with an acknowledgement journal, every protected
  database's lost removals; with protection-sealed-only, every database protecting attributes unsealed. Runs only
  where one of those is on."
  [names]
  (when privacy/catalogue-enabled?
    ((requiring-resolve 'triplex.gateway.removal-commit/recover-catalogue-policies!) (names)))
  (when (or removal-scope/enabled @(requiring-resolve 'triplex.gateway.removal-ack/journal)
            @(requiring-resolve 'triplex.gateway.removal-commit/protection-sealed-only))
    ((requiring-resolve 'triplex.gateway.removal-commit/start-check!) (names) (fn [name] (connection (db-uri name))))))

(defn start-fleet-removal-work!
  "[DX-ERA7, the ninth review's V5] Failover option B's fleet gateway (ha-observer with HA1_FLEET_HTTP=1) starts Jetty
  without serve!, so the removal's background work starts here, as serve! starts it: the key-shred worker (it deletes
  each published removal's keys after the grace, and completes removals left pending where that is on) and the start
  check. A fleet gateway's URI cannot list every database, so the check reads the databases the removal authority
  holds: every protected database has its log there. Called after the answer path is loaded, before Jetty."
  []
  (envelope/start!)
  (removal-start-check! #(if (or privacy/root (envelope/shared?)) (#'envelope/authority-scopes) [])))

(defn- print-release-profile! []
  ;; [DX-PRF1] Why: report the loaded settings from this gateway process once before serving requests.
  ;; Rejected: echoing launch arguments, which cannot show what the gateway and JVM applied.
  (when-let [profile (System/getenv "TX2_RELEASE_PROFILE")]
    (let [role (System/getenv "TX2_RELEASE_GATEWAY_ROLE")
          bit #(if % "1" "0")
          settings (merge
                     {"TX2_LEAN_NATIVE_QUERY" (bit lean-query/enabled)
                      "TX2_LEAN_NATIVE_LOG" (bit lean-feed/enabled)
                      "TX2_PINNED_SHORTCUT" (bit pinned/enabled)
                      "TX2_PINNED_CUT_LOOKUP" (bit group-cut/current-lookup)
                      "TX2_CROSS_INDEX" (bit cross-find/enabled)
                      "TX2_QUESTION_ROUTES" (clojure.string/join "," (sort qr/routes))
                      "TX2_REMOVAL_PER_ACCOUNT" (bit removal-scope/enabled)
                      "TX2_ATTRIBUTE_CATALOGUE" (bit privacy/catalogue-enabled?)
                      "TX2_REMOVAL_REPLAY_RULE" (bit @(requiring-resolve 'triplex.gateway.removal-commit/replay-rule))
                      "TX2_REMOVAL_WORKER_DATABASE_WIDE" (bit @(requiring-resolve 'triplex.gateway.removal-commit/worker-database-wide))
                      "TX2_REMOVAL_WORKER_COMPLETE_MS" (str (or @(requiring-resolve 'triplex.gateway.removal-commit/worker-complete-ms) 0))}
                     (case role
                       "write" {"TX2_SUBJECT_SAVE" (bit subject/enabled)
                                "TX2_SUBJECT_NUMERIC_OWNER" (bit subject/numeric-owner?)
                                "TX2_SUBJECT_ORDERED_IDS" (bit subject/ordered-ids?)
                                "TX2_PREDECESSOR_LOOKUP" (bit pred/enabled)
                                "TX2_GROUP_COMMIT" (bit group/enabled)}
                       "read" {"TX2_READ_FILTER_EARLY" (bit lean/early-attribute-filter)
                               "TX2_READ_PERMITS" (str admission/read-permits)
                               "TX2_ID_LISTS" (bit ids/enabled)
                               "TX2_SWEEP" (bit sweep/enabled)
                               "reader.cores" (str (.availableProcessors (Runtime/getRuntime)))
                               "reader.cache" (System/getProperty "datomic.objectCacheMax")}
                       (throw (IllegalArgumentException. "Profile gateway role must be write or read"))))]
      (println (str "TRIPLEX_RELEASE_PROFILE "
                    (json/write-str {:profile profile :role role :source (System/getenv "GATEWAY_SOURCE_SHA256")
                                     :settings settings}))))))

(defn serve! [serve-handler port]
  ;; [DX-LR1] before the key-shred worker starts and before Jetty accepts a request
  (load-answer-path!)
  (envelope/start!)
  (d/create-database (db-uri "tx2-health"))
  ;; [EXP-DX1] Why: synchronize existing databases before accepting HTTP, not from their first read.
  ;; Rejected: per-read initialization barriers.
  ;; [DX-B2-N3] Why: a scope may be deleted after catalog enumeration during startup.
  ;; Rejected: swallowing all startup failures (would hide a storage outage).
  (doseq [name (d/get-database-names (db-uri "*"))]
    (try (sync-db (db-uri name))
         (catch Exception e
           (when (some #{name} (d/get-database-names (db-uri "*"))) (throw e)))))
  ;; [DX-ERA3 N5, DX-ERA6 eighth pass] the removal's start check, over every database Datomic lists
  (removal-start-check! #(d/get-database-names (db-uri "*")))
  (print-release-profile!)
  (start-thread-sampler!)
  (jetty/run-jetty serve-handler {:port port
                           :host "0.0.0.0" :join? true :min-threads 8 :max-threads http-max-threads
                           :configurator (fn [server] (reset! jetty-server server))}))

(defn -main [& [port]]
  ;; [DX-S6d] S5 R5-6: the test-only override is logged at start (and reported on /health).
  (when (= "1" (System/getenv "TX2_ACCOUNT_IDS_NOPRED_FOR_TESTS"))
    (binding [*out* *err*] (println "WARNING TX2_ACCOUNT_IDS_NOPRED_FOR_TESTS=1: a test-only override; this gateway serves saves under the account-ID setting with predecessor lookup off")))
  (serve! handler (if port (Integer/parseInt port) 8080)))
