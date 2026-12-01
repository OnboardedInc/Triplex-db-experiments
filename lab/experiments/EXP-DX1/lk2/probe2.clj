(ns lk2-probe
  "[DX-LK2] The runs the DX-LK1 study did not make, for its design D3 (no database lock on saves of the same database).
  In process, in-memory Datomic, the file removal authority, the gateway's own route handler, sources of the one branch
  mounted read-only (lk2/run.sh). Loaded after lk1/probe.clj, whose helpers and lock wrapper it reuses: a request bound
  `lk1-probe/*bypass*` true runs without the lock (the study's emulation of D3; D3 itself is not built).

  - G1: one group (the grouped writer) holding a stale save (read its cut before a removal of its subject) and a fresh
    save of another account (read its cut after the removal). The study read this path only.
  - R8: a save of the removed value framed before a removal and sent while that removal is between its native commit
    and its publication (the study held removals only before their native commit).
  - F1: two concurrent sends of the same sealed save on the file key store (a client's resend while the first is in
    flight), the two key creations forced to overlap: does the committed value keep a readable key?
  - M1: the R1 oracle's control: R1 on the general writer with the save's fence rewritten to the sequence current at
    submit (a save without a fence at its cut's sequence). The check must report the violation, or R1's 0 proves
    nothing."
  (:require [clojure.data.json :as json] [clojure.string :as str] [datomic.api :as d]
            [triplex.gateway.privacy :as privacy] [triplex.gateway.authority-sql :as sql]
            [triplex.gateway.storage :as storage] [triplex.gateway.erase :as erase]
            [triplex.gateway.envelope :as envelope] [triplex.gateway.scope :as scope]
            [triplex.gateway.group :as group] [triplex.gateway.group-test :as fixture]
            [wfix1-regression :as reference] [lk1-probe :as lk1]))

(defn emit [m] (println "DX-LK2_RACE" (json/write-str m)) (flush))
(defn per-account? [] (= "1" (System/getenv "LK1_PER_ACCOUNT")))
(defn status [r] (lk1/outcome r))
(defn erasure-seq [conn] (scope/value (d/db conn) (scope/entity (d/db conn)) :triplex.scope/erasure-seq))
(defn in-future
  "A request in its own thread, never inheriting the caller's PostgreSQL session or lock binding."
  [bypass? f]
  (future (binding [lk1/*bypass* bypass? lk1/*taken* nil sql/*session* nil]
            (try (f) (catch Throwable e {:status "threw" :body {"code" (str e)}})))))

;; ---------------------------------------------------------------- G1: a group with a stale and a fresh member

(defn g1
  "A leader save of account c holds the group writer; save A (account a, the protected value, framed and cut-read before
  the removal) queues; a removal of A's value runs to publication; save B (account b, framed after it) queues; the
  leader is released and the writer takes A and B as one batch. Lock removed for saves (on the database-wide rule the
  grouped writer otherwise locks every save; per account no save locks). With the lock held this shape cannot form:
  the leader would hold the lock while the writer waits for A."
  [kind]
  (reference/in-scope
    (fn [name conn]
      (lk1/declare! name kind) (lk1/per-account! name)
      (let [oa "acct/a/subject/1" ob "acct/b/subject/1" oc "acct/c/subject/1"]
        (lk1/seed! name conn oa kind) (lk1/seed! name conn ob kind) (lk1/seed! name conn oc kind)
        (let [lane (group/lane-for conn)
              batches (atom [])
              started (promise) resume (promise) execute group/execute!
              leader (lk1/frame conn {:facts [(lk1/fact oc lk1/plain "g1-leader" (lk1/current name oc lk1/plain))]})
              stale (lk1/frame conn {:facts [(lk1/fact oa lk1/secret "g1-stale" (lk1/current name oa lk1/secret))]})
              names (atom {(get leader "operationId") "leader" (get stale "operationId") "A-stale"})
              seq-before (erasure-seq conn)]
          (with-redefs [group/execute! (fn [c batch]
                                         (swap! batches conj (mapv :id batch))
                                         (when (= (get leader "operationId") (:id (first batch)))
                                           (deliver started true)
                                           (deref resume 10000 false))
                                         (execute c batch))]
            (let [l (in-future true #(lk1/send! name leader))
                  leader-in (deref started 5000 false)
                  a (in-future true #(lk1/send! name stale))
                  a-queued (try (fixture/wait-until #(= 1 (count (:queue @lane)))) true (catch Throwable _ false))
                  removal (lk1/erase! name "g1-removal" [{"entityId" oa "attribute" lk1/secret}])
                  fresh (lk1/frame conn {:facts [(lk1/fact ob lk1/plain "g1-fresh" (lk1/current name ob lk1/plain))]})
                  _ (swap! names assoc (get fresh "operationId") "B-fresh")
                  b (in-future true #(lk1/send! name fresh))
                  both-queued (try (fixture/wait-until #(= 2 (count (:queue @lane)))) true (catch Throwable _ false))
                  _ (deliver resume true)
                  rl (deref l 20000 {:status "timeout"}) ra (deref a 20000 {:status "timeout"}) rb (deref b 20000 {:status "timeout"})]
              (lk1/shred!)
              {:race "G1 one group: a stale member (cut before a removal of its value) and a fresh member of another account"
               :kind kind :lockRemoved true :leaderReachedWriter leader-in :staleQueued a-queued :bothQueued both-queued
               :batches (mapv (fn [b] (mapv #(get @names % %) b)) @batches)
               :seqBefore seq-before :seqAfter (erasure-seq conn) :removal (status removal)
               :leader (status rl) :stale (status ra) :fresh (status rb)
               :freshGroupSize (get-in rb [:body "groupSize"])
               :freshReads (get-in (lk1/current name ob lk1/plain) [:value])
               :check (lk1/exact? name conn oa #{})
               :ok (and (:ok (lk1/exact? name conn oa #{})) (= 200 (:status rb)) (not= 200 (:status ra)))})))))))

;; ---------------------------------------------------------------- R8: between the native commit and the publication

(defn r8
  "A save of the subject's protected value framed before a removal, sent while the removal is held between its native
  commit and its publication (privacy/publish!, called by both rules). With the lock held a guarded save waits for the
  publication (bounded here by 1.5 s, then the removal is released); unlocked it meets the pending removal."
  [kind bypass?]
  (reference/in-scope
    (fn [name conn]
      (lk1/declare! name kind) (lk1/per-account! name)
      (let [o "acct/a/subject/1"]
        (lk1/seed! name conn o kind)
        (let [in (lk1/frame conn {:facts [(lk1/fact o lk1/secret "r8-framed-before" (lk1/current name o lk1/secret))]})
              at-publish (promise) go (promise) orig @#'privacy/publish!]
          (with-redefs-fn {#'privacy/publish! (fn [& args] (deliver at-publish true) (deref go 10000 nil) (apply orig args))}
            (fn []
              (let [removal (in-future false #(lk1/erase! name "r8-removal" [{"entityId" o "attribute" lk1/secret}]))
                    reached (deref at-publish 5000 false)
                    native-at-hold (erasure-seq conn)
                    t0 (System/nanoTime)
                    save (in-future bypass? #(lk1/send! name in))
                    early (deref save 1500 ::late)
                    _ (deliver go true)
                    s (deref save 20000 {:status "timeout"})
                    r (deref removal 20000 {:status "timeout"})]
                (lk1/shred!)
                {:race "R8 a save framed before a removal, sent between the removal's native commit and its publication"
                 :kind kind :lockRemoved bypass? :removalHeldAtPublication reached :nativeSeqAtHold native-at-hold
                 :saveAnsweredBeforePublication (not= ::late early) :saveMs (lk1/ms (- (System/nanoTime) t0))
                 :save (status s) :removal (status r)
                 :check (lk1/exact? name conn o #{})
                 :ok (:ok (lk1/exact? name conn o #{}))}))))))))

;; ---------------------------------------------------------------- F1: one sealed save sent twice, file key store

(defn f1
  "The same sealed save sent twice at once (same operation, same new IDs), on the file key store, where a value's key is
  a file named by its assertion ID (envelope/issue!, \"called inside the scope's writer lock\"). The two key creations
  are made to overlap: the first send's existence check waits (at most 1.5 s) for the second's, and the second then
  waits 300 ms before it writes, so the first writes its key first and commits. With the lock held the second cannot
  reach its check until the first has committed."
  [bypass?]
  (if sql/url
    {:race "F1" :skipped "file key store only"}
    (reference/in-scope
      (fn [name conn]
        (lk1/declare! name :sealed) (lk1/per-account! name)
        (let [o "acct/a/subject/1"]
          (lk1/seed! name conn o :sealed)
          (let [in (lk1/frame conn {:facts [(lk1/fact o lk1/secret "f1-value" (lk1/current name o lk1/secret))]})
                id (first (get in "newIds"))
                target (envelope/key-file name id)
                calls (atom 0) second-arrived (promise)
                orig @#'privacy/exists?]
            (with-redefs-fn {#'privacy/exists? (fn [p]
                                                 (if (= (str p) (str target))
                                                   (let [n (swap! calls inc) seen (orig p)]
                                                     (if (= 1 n)
                                                       (do (deref second-arrived 1500 nil) seen)
                                                       (do (deliver second-arrived true) (Thread/sleep 300) seen)))
                                                   (orig p)))}
              (fn []
                (let [first-send (in-future bypass? #(lk1/send! name in))
                      _ (Thread/sleep 50)
                      second-send (in-future bypass? #(lk1/send! name in))
                      s1 (deref first-send 20000 {:status "timeout"})
                      s2 (deref second-send 20000 {:status "timeout"})
                      overlapped (realized? second-arrived)
                      h (lk1/history name o lk1/secret)]
                  {:race "F1 one sealed save sent twice at once, file key store"
                   :kind :sealed :lockRemoved bypass? :keyChecksOverlapped overlapped :keyChecks @calls
                   :first (status s1) :second (status s2)
                   :readStatus (:status h) :readCode (get-in h [:body "code"])
                   :valueReadable (boolean (some #(= "f1-value" (:value %)) (:rows h)))
                   :ok (and (= 200 (:status h)) (boolean (some #(= "f1-value" (:value %)) (:rows h))))})))))))))

;; ---------------------------------------------------------------- M1: the R1 oracle bites

(defn m1
  "R1 on the general writer, database-wide rule, the save's fence rewritten at submit to the sequence current after the
  removal (as a save with no fence at its cut's sequence would commit). Expected: the check reports the removed
  subject's new value readable (ok false). If it does not, R1's result says nothing."
  [kind]
  (reference/in-scope
    (fn [name conn]
      (lk1/declare! name kind)
      (let [o "acct/a/subject/1"]
        (lk1/seed! name conn o kind)
        (let [in (lk1/frame conn {:facts [(lk1/fact o lk1/secret "m1-after-removal" (lk1/current name o lk1/secret))]})
              op (get in "operationId") orig @#'storage/submit! removal (atom nil) rewritten (atom nil)]
          (with-redefs-fn {#'storage/submit!
                           (fn [c data input timeline & more]
                             (if (and (= op (get input "operationId")) (nil? @removal))
                               (let [r (deref (in-future false #(lk1/erase! name "m1-removal" [{"entityId" o "attribute" lk1/secret}])) 20000 {:status "timeout"})
                                     cur (erasure-seq conn)
                                     cas? #(and (vector? %) (= :db/cas (first %)) (= :triplex.scope/erasure-seq (nth % 2 nil)))
                                     data (update-in data [0 1 :ops] (fn [ops] (mapv #(if (cas? %) [:db/cas (nth % 1) :triplex.scope/erasure-seq cur cur] %) ops)))]
                                 (reset! removal r) (reset! rewritten cur)
                                 (apply orig c data input timeline more))
                               (apply orig c data input timeline more)))}
            (fn []
              (let [s (binding [lk1/*bypass* true] (lk1/send! name in))
                    chk (do (lk1/shred!) (lk1/exact? name conn o #{}))]
                {:race "M1 control: R1 with the save's fence rewritten to the current sequence (general writer)"
                 :kind kind :lockRemoved true :removal (status @removal) :fenceRewrittenTo @rewritten
                 :save (status s) :check chk
                 ;; this control passes when the oracle reports the violation
                 :ok (false? (:ok chk))}))))))))

(defn main []
  (let [parts (set (str/split (or (not-empty (System/getenv "LK2_PARTS")) "g1 r8 f1 m1") #" "))
        kinds (let [k (System/getenv "LK1_KINDS")] (if (seq k) (mapv keyword (str/split k #" ")) [:unsealed :sealed]))
        run (fn [f] (emit (assoc (try (f) (catch Throwable e {:error (str e)})) :authority lk1/authority
                                 :perAccount (per-account?) :settings (lk1/env-settings))))]
    (when (parts "g1") (doseq [k kinds] (run #(g1 k))))
    (when (parts "r8") (doseq [k kinds b [false true]] (run #(r8 k b))))
    (when (parts "f1") (doseq [b [false true]] (run #(f1 b))))
    (when (parts "m1") (run #(m1 :unsealed)))
    (println "DX-LK2_DONE" (json/write-str {:parts (sort parts)}))
    (flush)
    (shutdown-agents)
    (System/exit 0)))
