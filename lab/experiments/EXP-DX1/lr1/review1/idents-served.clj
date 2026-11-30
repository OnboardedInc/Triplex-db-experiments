;; [DX-LR1R] Q4: the stored-function identities in the order a served gateway takes, not after (require main) alone.
;; serve! first (on the pinned build its hook loads the six namespaces; on the base nothing extra), then what a fresh
;; gateway's first requests do over HTTP: open a lean and a legacy scope, declare protection, a refused second
;; declaration (the answer path loads on the base), a refused read and a refused save. Then two dumps:
;; - DX-S3_IDENTS: s3/idents.clj's map (every triplex.gateway var holding a triplex keyword, a 64-hex string or quoted code);
;; - LR1R_STORED: what was actually installed, per scope: every :db/fn ident and the SHA-256 of its lang, params,
;;   requires, imports and code text.
;; The writer setting is the environment of the container (b2-keys/gate.sh's eleven, plus import).
(load-file "/review/common.clj")
(require 'triplex.gateway.main '[datomic.api :as d] '[clojure.data.json :as json])
(import '[java.security MessageDigest])
(def port 18080)
(def http lr1r-common/http)
(future (try ((resolve 'triplex.gateway.main/serve!) @(resolve 'triplex.gateway.main/handler) port)
             (catch Throwable t (println "LR1R_SERVE_FAILED" (class t) (.getMessage t)))))
(assert (lr1r-common/wait-port port 90000))
(defn- sha [^String s] (apply str (map #(format "%02x" %) (.digest (MessageDigest/getInstance "SHA-256") (.getBytes s "UTF-8")))))
(def scopes
  (into {} (for [layout ["lean" "legacy"]]
             (let [r (http "POST" port "/v1/db/create" {"scope" (lr1r-common/scope-wire layout) "layout" layout})]
               [layout (if (= 200 (:status r)) (get-in r [:json "db"]) (do (println "LR1R_CREATE_REFUSED" layout (pr-str (dissoc r :json))) nil))]))))
(def lean (scopes "lean"))
(def replies
  (when lean
    [(http "POST" port (str "/v2/db/" lean "/protection") {"attributes" [":v"] "sealed" false})
     (http "POST" port (str "/v2/db/" lean "/protection") {"attributes" [":w"] "sealed" false})
     (http "POST" port (str "/v1/db/" lean "/read") {"entityIds" 7})
     (http "POST" port (str "/v1/db/" lean "/transact") {})]))
(assert (every? string? (vals scopes)) "Both scopes must be created over HTTP")
(assert (= [[200 nil] [409 "ProtectionPolicyMismatch"] [400 "GatewayError"] [400 "TransactionRejected"]]
           (mapv (juxt :status :code) replies)) (pr-str replies))
(println "LR1R_REPLIES" (pr-str (mapv (juxt :status :code) replies)))
(println "LR1R_NOT_LOADED" (pr-str (sort (distinct (map #(namespace (symbol %)) (keys (lr1r-common/not-bound)))))))
(let [out (into (sorted-map)
                (for [n (all-ns)
                      :let [ns-name (str (ns-name n))]
                      :when (.startsWith ns-name "triplex.gateway")
                      [sym v] (ns-interns n)
                      :let [x (try @v (catch Throwable _ ::unbound))
                            k (str ns-name "/" sym)]
                      :when (or (and (keyword? x) (namespace x) (.startsWith ^String (namespace x) "triplex"))
                                (and (string? x) (re-matches #"[0-9a-f]{64}" x))
                                (and (seq? x) (not (instance? clojure.lang.LazySeq x))))]
                  [k (cond (keyword? x) (str x) (string? x) x :else (str "code:" (sha (pr-str x))))]))]
  (println "DX-S3_IDENTS" (json/write-str out)))
(doseq [[layout db] scopes :when db]
  (let [conn (d/connect (str "datomic:mem://" db)) v (d/db conn)
        fns (into (sorted-map) (for [[i f] (d/q '[:find ?i ?f :where [?e :db/fn ?f] [?e :db/ident ?i]] v)]
                                 [(str i) (sha (pr-str [(:lang f) (:params f) (:requires f) (:imports f) (str (:code f))]))]))]
    (println "LR1R_STORED" layout (json/write-str fns))))
(shutdown-agents)
(System/exit 0)
