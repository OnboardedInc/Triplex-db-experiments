(ns review2-cases
  (:require [clojure.data.json :as json]
            [clojure.test :as t :refer [deftest is]]
            [datomic.api :as d]
            [triplex.gateway.envelope :as envelope]
            [triplex.gateway.erase :as erase]
            [triplex.gateway.lean :as lean]
            [triplex.gateway.main :as main]
            [triplex.gateway.privacy :as privacy]
            [triplex.gateway.removal-commit :as removal]
            [triplex.gateway.removal-scope :as removal-scope]
            [triplex.gateway.scope :as scope]
            [triplex.gateway.selftest :as rows]
            [triplex.gateway.storage :as storage]
            [wfix1-regression :as fixture])
  (:import [java.io ByteArrayInputStream]
           [java.nio.charset StandardCharsets]
           [java.util.concurrent CountDownLatch TimeUnit]))

(def ^:dynamic *gateway* nil)
(def initial [":sealed"])
(def owner "acct/review/person")
(def holding [409 "ProtectedAttributeHoldsValues"])

(defn send! [gateway name leg params]
  (binding [*gateway* gateway]
    (let [version (if (= leg "transact") "v1" "v2")
          resp (main/handler {:request-method :post :headers {}
                              :uri (str "/" version "/db/" name "/" leg)
                              :body (ByteArrayInputStream. (.getBytes (json/write-str params) StandardCharsets/UTF_8))})]
      (update resp :body #(json/read-str (if (string? %) % (String. ^bytes % StandardCharsets/UTF_8)))))))

(defn declare! [gateway name attrs]
  (send! gateway name "protection" {"attributes" attrs "sealed" true}))

(defn frame [id attr value]
  (let [row (merge {:id id :entity_id owner :attribute attr :valid_from 0.0 :recorded_at 1000.0
                    :recorded_position 1 :schema_version 1 :tx_id (str "_tx/" id)}
                   (if (string? value)
                     {:value_type "string" :value_string value}
                     {:value_type "number" :value_number (double value)}))]
    (rows/row-input (-> (fixture/save id owner nil nil)
                        (update "rows" conj (storage/wire-row row))
                        (update "newIds" conj id)))))

(defn bounded [result label]
  (let [v (deref result 8000 ::timeout)]
    (when (= ::timeout v) (throw (ex-info (str "Timed out waiting for " label) {})))
    v))

(defn policy-history [db]
  (mapv (fn [datom] [(:tx datom) (json/read-str (:v datom))])
        (sort-by :tx (filter :added (d/datoms (d/history db) :eavt (scope/entity db) :triplex.scope/protection-policy)))))

(defn snapshot [db]
  {:attrs (get (removal/stored-policy db) "attributes")
   :position (storage/head-position db)
   :rows (into #{} (map (juxt :e :a :v :tx :added))
               (d/datoms (d/history db) :aevt :triplex.entity/row))})

(defn with-world [f]
  ;; [DX-CAT3RA] Why: give each in-process Ring caller a separate gateway connection cache.
  ;; Rejected: separate JVMs (the in-memory Datomic authority lives in this process).
  (let [view main/connection-view
        decorate (fn [uri entry]
                   (if-let [gateway *gateway*]
                     (or (@gateway uri)
                         (let [local (assoc entry :generation (Object.))]
                           (get (swap! gateway #(if (contains? % uri) % (assoc % uri local))) uri)))
                     entry))]
    (with-redefs [main/connection-view
                  (fn
                    ([uri] (decorate uri (view uri)))
                    ([uri created?]
                     (decorate uri (view uri created?))))]
      (fixture/in-scope
       (fn [name conn]
         (let [writer (atom {}) declarer (atom {})]
           (is (= [200 nil] (fixture/outcome (declare! declarer name initial))))
           (is (= [200 nil] (fixture/outcome (send! declarer name "removal-per-account" {}))))
           (is (= initial (get (removal/stored-policy (erase/sync! conn)) "attributes")))
           (f name conn writer declarer)))))))

(defn no-scans [& _]
  (throw (ex-info "Enabled declaration called a row scan" {})))

(deftest save-before-pending
  (with-world
    (fn [name conn writer declarer]
      (is (= [200 nil] (fixture/outcome (send! writer name "transact" (frame "prior" ":early" "first")))))
      (let [db (erase/sync! conn)
            seen (first (d/datoms db :eavt :triplex.catalog/ready :triplex.catalog/seen ":early"))
            row (lean/by-id db "prior")
            prior-history (policy-history db)
            observations (atom [])
            lookup-var (requiring-resolve 'triplex.gateway.removal-commit/catalogue-holding!)
            holding-fn @lookup-var]
        (with-redefs [removal/non-string-value no-scans removal/non-string-value-since no-scans
                      removal/holding-values no-scans]
          (with-redefs-fn {lookup-var
                           (fn [scope db generation fields]
                             (swap! observations conj [(d/basis-t db) fields])
                             (holding-fn scope db generation fields))}
            #(is (= holding (fixture/outcome (declare! declarer name [":early"]))))))
        (let [after (erase/sync! conn)
              [[pending-t pending] [finish-t _] :as history]
              (subvec (policy-history after) (count prior-history))]
          (is (= 2 (count history)))
          (is (= (:tx row) (:tx seen)))
          (is (< (:tx row) pending-t finish-t))
          (is (= [[(d/tx->t pending-t) [":early"]]] @observations))
          (is (= [":early"] (get-in pending ["pendingBatch" "fields"])))
          (is (= (snapshot db) (snapshot after))))
        (let [uri (main/db-uri name)]
          (is (not (identical? (:generation (@writer uri)) (:generation (@declarer uri))))))))))

(deftest save-after-pending
  (with-world
    (fn [name conn writer declarer]
      (let [field ":later"
            input (frame "old-plan" field "old clear value")
            start-db (erase/sync! conn)
            seq-before (removal-scope/native-account-seq start-db removal-scope/policy-account)
            planned (promise) allow-submit (promise) entered (promise) allow-finish (promise)
            submit storage/submit! pending-add @#'removal/pending-add!]
        ;; [DX-CAT3RA] Why: expose the optimistic route's native policy fence with the same file authority.
        ;; Rejected: a fixture that replaces the comparison or transactor.
        (with-redefs-fn {#'envelope/shared? (constantly true)
                         #'storage/submit! (fn [conn data input timeline & plans]
                                             (when (= "old-plan" (get input "operationId"))
                                               (deliver planned (:policy-seq privacy/*cut*))
                                               (bounded allow-submit "old save release"))
                                             (apply submit conn data input timeline plans))
                         #'removal/pending-add! (fn [& args]
                                                 (let [after (apply pending-add args)]
                                                   (deliver entered after)
                                                   (bounded allow-finish "declaration release")
                                                   after))}
          (fn []
            (let [save (future (send! writer name "transact" input))]
              (try
                (is (= seq-before (bounded planned "old plan")))
                (let [declaration (future (declare! declarer name [field]))]
                  (try
                    (let [pending (bounded entered "pending commit")]
                      (is (= [field] (get (removal/stored-policy pending) "pending")))
                      (is (= (inc seq-before) (removal-scope/native-account-seq pending removal-scope/policy-account)))
                      (deliver allow-submit true)
                      (is (= [409 "CasConflict"] (fixture/outcome (bounded save "old save result"))))
                      (let [response (send! writer name "transact" (frame "during" field "new clear value"))]
                        (is (= [409 "ProtectedAttributePending"] (fixture/outcome response)))
                        (is (= "1" (get-in response [:headers "Retry-After"]))))
                      (is (= (snapshot start-db) (snapshot (erase/sync! conn)))))
                    (finally (deliver allow-finish true)))
                  (let [response (bounded declaration "declaration result")]
                    (is (= [200 nil] (fixture/outcome response)))
                    (is (= [field] (get-in response [:body "added"])))))
                (finally (deliver allow-submit true) (deliver allow-finish true))))))
        (is (= [200 nil] (fixture/outcome (send! writer name "transact" (frame "sealed-after" field "sealed text")))))
        (is (= (envelope/token "sealed-after")
               (:value_string (lean/decode (:v (lean/by-id (erase/sync! conn) "sealed-after"))))))))))

(deftest mixed-batch
  (with-world
    (fn [name conn writer declarer]
      (is (= [200 nil] (fixture/outcome (send! writer name "transact" (frame "number" ":used" 17)))))
      (let [start (erase/sync! conn)
            before (removal/stored-policy start)
            offset (count (policy-history start))]
        (with-redefs [removal/non-string-value no-scans removal/non-string-value-since no-scans
                      removal/holding-values no-scans]
          (dotimes [_ 2]
            (is (= holding (fixture/outcome (declare! declarer name [":clean" ":used"]))))))
        (let [after (erase/sync! conn)
              changes (mapv second (subvec (policy-history after) offset))]
          (is (= 4 (count changes)))
          (doseq [[begin finish] (partition 2 changes)]
            (is (= [":clean" ":used"] (get begin "pending") (get-in begin ["pendingBatch" "fields"])))
            (is (= before finish)))
          (is (not= (get-in changes [0 "pendingBatch" "id"]) (get-in changes [2 "pendingBatch" "id"])))
          (is (= (snapshot start) (snapshot after))))))))

(defn stop-after-pending! [gateway name fields]
  (let [pending-add @#'removal/pending-add!]
    (try
      (with-redefs-fn {#'removal/pending-add!
                       (fn [& args]
                         (let [after (apply pending-add args)]
                           (throw (ex-info "Fixture stop after the native pending commit" {:review-stop after}))))}
        #(binding [*gateway* gateway]
           (removal/protect! name (main/connection (main/db-uri name)) {"attributes" fields "sealed" true})))
      (catch clojure.lang.ExceptionInfo e
        (or (:review-stop (ex-data e)) (throw e))))))

(defn recovered! [conn name attrs]
  (let [deadline (+ (System/nanoTime) 8000000000)]
    (loop []
      (let [policy (removal/stored-policy (d/db conn))
            head (some-> (privacy/record-text name "head.json") json/read-str)]
        (when-not (and (= attrs (get policy "attributes") (get head "attributes"))
                       (not-any? #(contains? policy %) ["pending" "pendingBatch"]))
          (when (> (System/nanoTime) deadline)
            (throw (ex-info "Recovery did not reach the expected policy" {:policy policy :head head})))
          (Thread/sleep 25)
          (recur))))))

(deftest recovery-without-a-request
  (with-world
    (fn [name conn writer declarer]
      (is (= [200 nil] (fixture/outcome (send! writer name "transact" (frame "preserved" ":unrelated" "keep")))))
      (let [before (erase/sync! conn)
            fields [":recover-one" ":recover-two"]
            pending (stop-after-pending! declarer name fields)
            start-peer (fn []
                         (binding [*gateway* (atom {})]
                           (main/removal-start-check! (constantly [name]))))]
        (is (= fields (get-in (removal/stored-policy pending) ["pendingBatch" "fields"])))
        (is (false? (realized? envelope/shred-worker)))
        (let [arrived (CountDownLatch. 2)
              guard privacy/guard]
          ;; [DX-CAT3RA] Why: both startup calls must see work before either takes the real scope guard.
          ;; Rejected: two unordered calls that may quietly run one after the other.
          (with-redefs [privacy/guard (fn [scope work]
                                       (when (= scope name)
                                         (.countDown arrived)
                                         (when-not (.await arrived 5 TimeUnit/SECONDS)
                                           (throw (ex-info "Two startup recoveries did not reach the guard" {}))))
                                       (guard scope work))]
            (let [first-peer (future (start-peer))
                  second-peer (future (start-peer))]
              (bounded first-peer "first startup")
              (bounded second-peer "second startup")
              (is (zero? (.getCount arrived))))))
        (recovered! conn name (into initial fields))
        (let [after (erase/sync! conn)]
          (is (= (dissoc (snapshot before) :attrs) (dissoc (snapshot after) :attrs)))
          (is (= (+ 2 (count (policy-history before))) (count (policy-history after))))))
      (let [before (erase/sync! conn)
            fields [":worker-only" ":unrelated"]
            pending (stop-after-pending! declarer name fields)]
        (is (= fields (get (removal/stored-policy pending) "pending")))
        (envelope/start!)
        (recovered! conn name (:attrs (snapshot before)))
        (let [after (erase/sync! conn)]
          (is (= (snapshot before) (snapshot after)))
          (is (= (+ 2 (count (policy-history before))) (count (policy-history after)))))))))

(deftest option-transition-preserves-batch-boundary
  (with-world
    (fn [name conn writer declarer]
      (is (= [200 nil] (fixture/outcome (send! writer name "transact" (frame "transition-used" ":used" "keep")))))
      (let [before (snapshot (erase/sync! conn))
            pending (stop-after-pending! declarer name [":clean" ":used"])]
        (is (= [":clean" ":used"] (get-in (removal/stored-policy pending) ["pendingBatch" "fields"])))
        ;; [DX-CAT3RA] Why: a durable pending batch must survive the gateway option changing at restart.
        ;; Rejected: treating a fresh catalogue-mode request as a substitute for the off-mode transition.
        (let [reply (with-redefs [privacy/catalogue-enabled? false]
                      (declare! (atom {}) name [":unrelated"]))]
          (is (= [409 "CatalogueWriterRequired"] (fixture/outcome reply)))
          (is (= (removal/stored-policy pending) (removal/stored-policy (erase/sync! conn)))))
        (main/removal-start-check! (constantly [name]))
        (let [after (erase/sync! conn)
              policy (removal/stored-policy after)]
          (is (not (some #{":clean"} (get policy "attributes"))))
          (is (not-any? #(contains? policy %) ["pending" "pendingBatch"]))
          (is (= (dissoc before :attrs) (dissoc (snapshot after) :attrs))))
        (is (= [200 nil] (fixture/outcome (declare! (atom {}) name [":next"]))))))))

(defn interrupted-retirement! [recover!]
  (with-world
    (fn [name conn writer declarer]
      (is (= [200 nil] (fixture/outcome (send! writer name "transact" (frame "retirement-row" ":unrelated" "keep")))))
      (let [before (snapshot (erase/sync! conn))
            fields [":retirement-pending"]
            pending (stop-after-pending! declarer name fields)
            save-record @#'privacy/save-record!
            stopped (promise)]
        ;; [DX-CAT3RA] Why: stop after durable retirement intent and before its native policy cleanup.
        ;; Rejected: altering the stored generation or replacing the recovery decision.
        (with-redefs-fn {#'privacy/save-record!
                         (fn [scope record wire]
                           (let [result (save-record scope record wire)]
                             (when (and (= "catalogue-admission.json" record)
                                        (true? (get (json/read-str wire) "retired")))
                               (deliver stopped true)
                               (throw (ex-info "Fixture stop after storing retirement intent" {})))
                             result))}
          #(send! declarer name "catalogue-retire" {}))
        (is (true? (bounded stopped "retirement intent")))
        (is (= fields (get (removal/stored-policy pending) "pending")))
        (let [db (erase/sync! conn)
              ready (d/entid db :triplex.catalog/ready)
              intent (privacy/record-text name "catalogue-admission.json")
              record (json/read-str intent)
              head (privacy/record-text name "head.json")]
          (is (true? (get record "retired")))
          (is (= :triplex.catalog/ready (d/ident db ready)))
          ;; [DX-CAT2] Why: old authority data can share a scope name with another native database or generation.
          ;; Rejected: treating a tombstone at the right path as sufficient to clear native policy.
          (try
            (doseq [field ["databaseId" "generation"]]
              (save-record name "catalogue-admission.json" (json/write-str (assoc record field "other")))
              (is (nil? (privacy/guard name
                          #((requiring-resolve 'triplex.gateway.attribute-catalogue/resume-retirement-locked!)
                            name conn (erase/sync! conn)))))
              (is (= (d/basis-t db) (d/basis-t (erase/sync! conn)))))
            (finally (save-record name "catalogue-admission.json" intent)))
          (recover! name)
          (let [after (erase/sync! conn)]
            (is (= :triplex.catalog/retired (d/ident after ready)))
            (is (not-any? #(contains? (removal/stored-policy after) %) ["pending" "pendingBatch"]))
            (is (= before (snapshot after)))
            (is (= head (privacy/record-text name "head.json")))
            (is (= intent (privacy/record-text name "catalogue-admission.json")))
            (is (= (inc (count (policy-history pending))) (count (policy-history after)))))
          (is (= [200 nil] (fixture/outcome
                            (send! writer name "transact" (frame "resume-save" (first fields) "resumed"))))))))))

(deftest interrupted-retirement-does-not-strand-pending
  (t/testing "startup only"
    (interrupted-retirement! #(main/removal-start-check! (constantly [%]))))
  (t/testing "two worker passes without startup recovery"
    (interrupted-retirement!
      (fn [name]
        (let [recover-var (requiring-resolve 'triplex.gateway.removal-commit/recover-catalogue-policy!)
              recover @recover-var
              passes (atom 0)
              polled-twice (promise)]
          (with-redefs-fn {recover-var (fn [scope conn]
                                         (let [result (recover scope conn)]
                                           (when (and (= scope name) (= 2 (swap! passes inc)))
                                             (deliver polled-twice true))
                                           result))}
            #(do (envelope/start!)
                 (bounded polled-twice "two recovery passes"))))))))

(deftest option-off-preserves-bounded-checks
  (with-world
    (fn [name conn writer declarer]
      (is (= [200 nil] (fixture/outcome (send! writer name "transact" (frame "off-number" ":numeric" 19)))))
      (let [before (snapshot (erase/sync! conn))
            calls (atom [])
            original-type removal/non-string-value
            original-tail removal/non-string-value-since
            original-history removal/holding-values]
        (with-redefs [removal/non-string-value
                      (fn [& args] (swap! calls conj :type) (apply original-type args))
                      removal/non-string-value-since
                      (fn [& args] (swap! calls conj :tail) (apply original-tail args))
                      removal/holding-values
                      (fn [& args] (swap! calls conj :history) (apply original-history args))]
          (is (= [409 "ProtectedTypeUnsupported"] (fixture/outcome (declare! declarer name [":numeric"]))))
          (is (= [:type] @calls))
          (reset! calls [])
          (is (= [200 nil] (fixture/outcome (declare! declarer name [":unused"]))))
          (is (= [:type :tail :tail :history] @calls))
          (is (= (dissoc before :attrs) (dissoc (snapshot (erase/sync! conn)) :attrs))))))))

(main/load-answer-path!)
(let [tests (case (System/getenv "DX_CAT3RA_MODE")
              "on" [#'save-before-pending #'save-after-pending #'mixed-batch #'recovery-without-a-request]
              "off" [#'option-off-preserves-bounded-checks]
              "transition" [#'option-transition-preserves-batch-boundary]
              "retirement" [#'interrupted-retirement-does-not-strand-pending])
      totals (binding [t/*report-counters* (ref t/*initial-report-counters*)]
               (t/test-vars tests)
               @t/*report-counters*)]
  (println "DX-CAT3RA" (System/getenv "DX_CAT3RA_MODE") (pr-str totals))
  (shutdown-agents)
  (System/exit (if (and (= (count tests) (:test totals)) (pos? (:pass totals))
                        (zero? (+ (:fail totals) (:error totals)))) 0 1)))
