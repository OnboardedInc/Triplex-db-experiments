(ns era3-review9one
  "[DX-ERA3, ninth review] Cases that run on the one branch's gateway source AND on the head's, every removal option
  off, the file authority (era3/run.sh ERA3_MAIN=r9one; ERA3_SOURCE_REF picks the source). Needs nothing the one
  branch lacks (privacy, erase, storage, selftest, main, wfix1/regression.clj). Each case prints ERA3_R9 lines; the
  oracles that must hold on both print ERA3_VIOLATION when broken.
    F3     a removal publication by a writer whose view is stale (its lock did not hold) on the file authority, the
           head on disk two removals past it: written or refused; then what every route answers, whether a removed
           value is answered, and whether the restore route repairs it
    FAULT  failures whose causes hold a java.sql.SQLException (a PostgreSQL authority's, or a storage driver's), thrown
           where each route meets them: a save (before Datomic), a read of an unprotected database, a removal; the
           answer's status and code on each source
    SRC    a delivery (erasureSourceDatabase) naming a source database that does not exist, and one whose source
           cannot be opened (a failure, not absence): the answer, and whether anything was stored
    COST   diagnostic Mac times: the replay rule's read per request (head only), and a read route's time on each
           source (never a result)"
  (:require [clojure.data.json :as json] [clojure.string :as str] [datomic.api :as d]
            [triplex.gateway.erase :as erase] [triplex.gateway.privacy :as privacy]
            [triplex.gateway.storage :as storage] [triplex.gateway.selftest :as selftest]
            [triplex.gateway.main :as main] [wfix1-regression :as offers])
  (:import [java.util UUID]))

(def violations (atom 0))
(def oracles (atom 0))
(defn oracle! [case ok message & [detail]]
  (swap! oracles inc)
  (when-not ok
    (swap! violations inc)
    (println "ERA3_VIOLATION" (pr-str {:case case :message message :detail detail}))))
(defn line [tag m] (println "ERA3_R9" tag (json/write-str m)))
(def source-label (if (find-ns 'triplex.gateway.removal-commit) "head" (if (try (require 'triplex.gateway.removal-commit) true (catch Exception _ false)) "head" "one")))

(defn secret [owner tag] (str "SECRET-" (str/replace owner "/" "_") "-" tag "-" (UUID/randomUUID)))
(defn- row* [id e attr val tx & [type]]
  {:id id :entity_id e :entity_type type :attribute attr :value_type "string" :value_string val
   :valid_from 0.0 :recorded_at 1000.0 :recorded_position 1 :schema_version 1 :tx_id tx})
(defn save-frame [command owner attr value position]
  (let [tx (str "_tx/" command)
        fact (row* command owner attr value tx)
        j (fn [suffix a] (row* (str command "/" suffix) tx a nil tx "_Transaction"))
        change (json/write-str {"op" "assert" "tripleId" (:id fact) "entityId" owner "attribute" attr
                                "value" {"type" "string" "value" value} "validFrom" 0.0 "recordedAt" 1000.0 "assertionTxId" tx})
        journal [(assoc (j "p" ":_tx/position") :value_type "number" :value_number 1.0)
                 (assoc (j "t" ":_tx/instant") :value_type "datetime" :value_datetime 1000.0)
                 (assoc (j "owner" ":_tx/changed-entity") :value_string owner)
                 (assoc (j "cmd" ":_tx/command-id") :value_string command)
                 (assoc (j "assert" ":_tx/change") :value_type "json" :value_json change)]
        fresh (conj journal fact)]
    (selftest/row-input
      (cond-> {"span" 1 "position" 1 "scopeWide" false "entities" [owner] "operationId" command
               "rows" (mapv storage/wire-row fresh) "newIds" (mapv :id fresh) "live" []
               "claims" [{"commandId" command "txId" tx "timestamp" 1000.0}]}
        position (assoc "sourceK" position)))))
(defn frame [command owner value position] (save-frame command owner ":v" value position))
(defn head [conn] (storage/head-position (d/db conn)))
(defn remove! [name command owner]
  (offers/route name "v2" "erase" {"commandId" command "selectors" [{"entityId" owner "attribute" ":v"}]}))
(defn text [x] (if (string? x) x (json/write-str x)))
(defn safe [f] (try (f) (catch Throwable t {:status 0 :body {"code" (str "thrown " (.getName (class t)))}})))
(defn protected-scope [sealed? f]
  (offers/in-scope
    (fn [name conn]
      (let [p (offers/route name "v2" "protection" {"attributes" [":v"] "sealed" sealed?})]
        (oracle! "setup" (= 200 (:status p)) "protection declared" (offers/outcome p))
        (f name conn)))))

;; ---- F3 ------------------------------------------------------------------------------------------------------------
(defn f3 [sealed?]
  (protected-scope sealed?
    (fn [name conn]
      (let [label (str "F3/" source-label "/" (if sealed? "sealed" "unsealed"))
            owners ["acct/a/one" "acct/b/one" "acct/c/one" "acct/d/one"]
            values (into {} (for [[i o] (map-indexed vector owners)]
                              (let [v (secret o "seed") r (offers/send name (frame (str "f3-seed-" i) o v nil))]
                                (oracle! label (= 200 (:status r)) "seed" (offers/outcome r)) [o v])))
            r1 (remove! name "f3-1" "acct/a/one")
            stale (privacy/cut name (d/db conn) true)
            r2 (remove! name "f3-2" "acct/b/one")
            r3 (remove! name "f3-3" "acct/c/one")
            entry (get-in (privacy/cut name (d/db conn) true) [:commands "f3-2"])
            head-before (privacy/record-text name "head.json")
            _ (privacy/prepare! name entry)
            published (try (privacy/publish! name stale entry) "written"
                           (catch clojure.lang.ExceptionInfo e (or (:code (ex-data e)) (.getMessage e))))
            head-after (privacy/record-text name "head.json")
            _ (java.nio.file.Files/deleteIfExists (privacy/path name "pending.json"))
            ;; every gateway's next request: this gateway's cut forgotten (a fresh gateway, or a restart)
            _ (reset! privacy/cache {})
            routes (fn [tag]
                     (into {} (for [[o v] values]
                                (let [cur (safe #(offers/route name "v1" "read" {"entityIds" [o]}))
                                      his (safe #(offers/route name "v1" "read" {"entityIds" [o] "history" true}))]
                                  [o {:current (:status cur) :history (:status his)
                                      :answered (boolean (or (str/includes? (text (:body cur)) v) (str/includes? (text (:body his)) v)))}]))))
            after-routes (routes "after")
            save-after (safe #(offers/send name (frame "f3-save-after" "acct/d/one" (secret "acct/d/one" "after") nil)))
            removal-after (safe #(remove! name "f3-4" "acct/d/one"))
            restore (safe #(offers/route name "v2" "restore-erasure" {}))
            _ (reset! privacy/cache {})
            restored-routes (routes "restored")
            head-restored (privacy/record-text name "head.json")
            save-restored (safe #(offers/send name (frame "f3-save-restored" "acct/d/one" (secret "acct/d/one" "restored") nil)))
            removed #{"acct/a/one" "acct/b/one" "acct/c/one"}
            seq-of (fn [h] (some-> h json/read-str (get "seq")))
            obs {:removals (mapv offers/outcome [r1 r2 r3]) :published published
                 :head-seq-before (seq-of head-before) :head-seq-after (seq-of head-after)
                 :data-seq (:triplex.scope/erasure-seq (d/entity (d/db conn) [:triplex.scope/key (:triplex.scope/key (d/entity (d/db conn) (ffirst (d/q '[:find ?e :where [?e :triplex.scope/key]] (d/db conn)))))]))
                 :routes-after after-routes :save-after (offers/outcome save-after) :removal-after (offers/outcome removal-after)
                 :restore (offers/outcome restore) :routes-restored restored-routes :head-seq-restored (seq-of head-restored)
                 :save-restored (offers/outcome save-restored)}]
        (line "F3" (assoc obs :label label))
        (doseq [[o r] (concat after-routes restored-routes)]
          (oracle! label (not (and (removed o) (:answered r))) "a removed value is never answered" {:owner o :routes r}))))))

;; ---- FAULT ---------------------------------------------------------------------------------------------------------
(defn sql-fault [] (ex-info "driver failure" {} (java.sql.SQLException. "the session was lost" "57P01")))
(defn fault []
  (doseq [sealed? [false true]]
    (protected-scope sealed?
      (fn [name conn]
        (let [label (str "FAULT/" source-label "/" (if sealed? "sealed" "unsealed"))
              v (secret "acct/a/one" "seed")
              seed (offers/send name (frame "fault-seed" "acct/a/one" v nil))
              ;; a save meeting the failure before Datomic (the key fill or the envelope, on the PostgreSQL authority)
              save (with-redefs [storage/submit! (fn [& _] (throw (sql-fault)))]
                     (safe #(offers/send name (frame "fault-save" "acct/a/one" (secret "acct/a/one" "x") nil))))
              stored? (some? (d/entid (d/db conn) [:triplex.tx/operation-id "fault-save"]))
              ;; a save that reached Datomic and committed, then met the failure (the coordinator's row 1 question)
              submit storage/submit!
              committed (with-redefs [storage/submit! (fn [& args] (let [r (apply submit args)] (when (future? r) @r) (throw (sql-fault))))]
                          (safe #(offers/send name (frame "fault-committed" "acct/a/one" (secret "acct/a/one" "c") nil))))
              committed-stored? (some? (d/entid (d/db conn) [:triplex.tx/operation-id "fault-committed"]))
              committed-lookup (safe #(offers/route name "v1" "operation/fault-committed" nil))
              ;; a read meeting it (a storage driver's failure under the read)
              read (with-redefs [storage/read-rows (fn [& _] (throw (sql-fault)))]
                     (safe #(offers/route name "v1" "read" {"entityIds" ["acct/a/one"]})))
              ;; a removal meeting it after its declaration (the authority's publication)
              removal (with-redefs [privacy/publish! (fn [& _] (throw (sql-fault)))]
                        (safe #(remove! name "fault-rm" "acct/a/one")))
              resend (safe #(remove! name "fault-rm" "acct/a/one"))
              after (safe #(offers/route name "v1" "read" {"entityIds" ["acct/a/one"] "history" true}))
              obs {:label label :seed (offers/outcome seed)
                   :save [(:status save) (get-in save [:body "code"]) (get-in save [:body "message"])] :save-stored stored?
                   :committed [(:status committed) (get-in committed [:body "code"]) (get-in committed [:body "message"])]
                   :committed-stored committed-stored? :committed-lookup [(:status committed-lookup) (get-in committed-lookup [:body "status"])]
                   :read [(:status read) (get-in read [:body "code"]) (get-in read [:body "message"])]
                   :removal [(:status removal) (get-in removal [:body "code"]) (get-in removal [:body "message"])]
                   :resend (offers/outcome resend) :after (offers/outcome after)
                   :value-after (str/includes? (text (:body after)) v)}]
          (line "FAULT" obs)
          (oracle! label (not stored?) "the save that failed before Datomic stored nothing" obs)
          (oracle! label (not (:value-after obs)) "after the resend the removed value is not answered" obs)))))
  ;; the same read on an unprotected database (no removal authority involved at all)
  (offers/in-scope
    (fn [name conn]
      (let [seed (offers/send name (frame "plain-seed" "acct/a/one" "plain value" nil))
            read (with-redefs [storage/read-rows (fn [& _] (throw (sql-fault)))]
                   (safe #(offers/route name "v1" "read" {"entityIds" ["acct/a/one"]})))
            save (with-redefs [storage/submit! (fn [& _] (throw (sql-fault)))]
                   (safe #(offers/send name (frame "plain-save" "acct/a/one" "x" nil))))
            ;; a fence whose operation lookup meets the storage driver's failure
            fence (with-redefs [storage/operation (fn [& _] (throw (sql-fault)))]
                    (safe #(offers/route name "v1" "fence" {"operationId" "plain-fence"})))]
        (line "FAULT" {:label (str "FAULT/" source-label "/unprotected") :seed (offers/outcome seed)
                       :read [(:status read) (get-in read [:body "code"]) (get-in read [:body "message"])]
                       :save [(:status save) (get-in save [:body "code"]) (get-in save [:body "message"])]
                       :fence [(:status fence) (get-in fence [:body "code"]) (get-in fence [:body "message"])]})))))

;; ---- SRC -----------------------------------------------------------------------------------------------------------
(defn src []
  (protected-scope false
    (fn [name conn]
      (let [label (str "SRC/" source-label)
            seq0 (:seq (privacy/cut name (d/db conn) true))
            missing (str "s2-era3-missing-" (UUID/randomUUID))
            a (safe #(offers/send name (assoc (frame "src-missing" "acct/a/one" (secret "acct/a/one" "m") nil)
                                              "erasureSourceDatabase" missing "erasureSeq" 0)))
            a-stored (some? (d/entid (d/db conn) [:triplex.tx/operation-id "src-missing"]))
            ;; a source that exists but cannot be opened now (its connection fails)
            other (str "s2-era3-src-" (UUID/randomUUID))
            _ (d/create-database (main/db-uri other))
            conn-fn main/connection
            b (with-redefs [main/connection (fn [uri] (if (str/includes? (str uri) other) (throw (ex-info "storage timeout" {} (java.net.SocketTimeoutException. "read timed out"))) (conn-fn uri)))]
                (safe #(offers/send name (assoc (frame "src-unreachable" "acct/a/one" (secret "acct/a/one" "u") nil)
                                                "erasureSourceDatabase" other "erasureSeq" 0))))
            b-stored (some? (d/entid (d/db conn) [:triplex.tx/operation-id "src-unreachable"]))
            obs {:label label :seq seq0
                 :missing [(:status a) (get-in a [:body "code"]) (get-in a [:body "message"])] :missing-stored a-stored
                 :unreachable [(:status b) (get-in b [:body "code"]) (get-in b [:body "message"])] :unreachable-stored b-stored}]
        (line "SRC" obs)
        (oracle! label (not a-stored) "a delivery from a missing source stores nothing" obs)
        (oracle! label (not b-stored) "a delivery whose source cannot be opened stores nothing" obs)))))

;; ---- COST (diagnostic) ---------------------------------------------------------------------------------------------
(defn cost []
  (offers/in-scope
    (fn [name conn]
      (let [_ (offers/route name "v2" "protection" {"attributes" [":v"] "sealed" false})
            _ (offers/send name (frame "cost-seed" "acct/a/one" "v" nil))
            db (d/db conn)
            n 1000000
            time-ns (fn [f] (dotimes [_ 20000] (f)) (let [t0 (System/nanoTime)] (dotimes [_ n] (f)) (/ (double (- (System/nanoTime) t0)) n)))
            rule? (try (requiring-resolve 'triplex.gateway.removal-commit/replay-rule?) (catch Exception _ nil))
            entid-ns (time-ns #(d/entid db :triplex.scope/replay-rule))
            rule-ns (when rule? (time-ns #(rule? db)))
            reads 3000
            _ (dotimes [_ 300] (offers/route name "v1" "read" {"entityIds" ["acct/a/one"]}))
            samples (vec (sort (for [_ (range reads)] (let [t0 (System/nanoTime)] (offers/route name "v1" "read" {"entityIds" ["acct/a/one"]}) (- (System/nanoTime) t0)))))]
        (line "COST" {:label (str "COST/" source-label) :diagnostic "Mac, one container, never a result"
                      :entid-absent-ns entid-ns :replay-rule-ns rule-ns
                      :read-route-us {:p50 (/ (samples (quot reads 2)) 1000.0) :p90 (/ (samples (quot (* 9 reads) 10)) 1000.0)}})))))

(defn main []
  (let [phases (set (str/split (or (System/getenv "ERA3_PHASES") "f3 fault src cost") #"\s+"))]
    (when (phases "f3") (f3 false) (f3 true))
    (when (phases "fault") (fault))
    (when (phases "src") (src))
    (when (phases "cost") (cost))
    (println "ERA3_SUMMARY" (str "r9one-" source-label) (pr-str {:oracles @oracles :violations @violations :builder-checks-failed 0}))
    (shutdown-agents)
    (System/exit 0)))
