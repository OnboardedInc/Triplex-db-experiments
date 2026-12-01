;; OPUS-INT15 (the coordinator's measurement): a peer JVM inside the running dev stack container (docker exec), on the
;; database named by the last argument. Read only, except that nothing here transacts: the replay is speculative (d/with).
;;   fns DB         every stored function: ident and sha256 of its printed body; basis-t; the last 5 transactions' t
;;   since DB T     every transaction after t=T: its t and the idents of the attributes it asserts or retracts
;;   replay DB      the selftest's speculative layout replay (speculative-layout-pricing) on this database: the replay
;;                  schema and functions applied with d/with, one save's payload, every shape against shape "A"
(require '[datomic.api :as d] 'triplex.gateway.main 'triplex.gateway.selftest '[triplex.gateway.storage :as storage]
         '[triplex.gateway.layout-replay :as replay] '[clojure.data.json :as json])
(import '[java.security MessageDigest])
(defn sha [^String s] (apply str (map #(format "%02x" %) (.digest (MessageDigest/getInstance "SHA-256") (.getBytes s "UTF-8")))))
(let [[mode dbname t0] *command-line-args*
      uri (triplex.gateway.main/db-uri dbname) conn (d/connect uri) db (d/db conn)
      out (fn [k v] (println "INT15_PEER" mode k (json/write-str v)))]
  (case mode
    "fns" (do (out "functions" (into (sorted-map) (for [[e i] (d/q '[:find ?e ?i :where [?e :db/fn] [?e :db/ident ?i]] db)]
                                                   [(str i) (sha (pr-str (:db/fn (d/entity db e))))])))
              (out "basis-t" (d/basis-t db))
              (out "last-t" (mapv :t (take-last 5 (seq (d/tx-range (d/log conn) nil nil))))))
    "since" (doseq [tx (d/tx-range (d/log conn) (inc (Long/parseLong t0)) nil)]
              (out "tx" {:t (:t tx) :attrs (vec (sort (distinct (map #(str (d/ident db (:a %))) (:data tx)))))
                         :datoms (count (:data tx))}))
    "replay" (let [raw db
                   head (storage/head-position dbname raw)
                   sdb (:db-after (d/with raw (vec (concat replay/replay-schema (replay/functions)))))
                   fact {:id "int15-fact" :entity_id "int15-replay" :attribute ":v" :value_type "string"
                         :value_string "quotes \" and , commas" :recorded_at 100.0 :recorded_position (inc head)
                         :valid_from -500.0 :valid_to 5000.0 :schema_version 1 :tx_id "int15-journal"}
                   change (assoc fact :id "int15-change" :entity_id "int15-journal" :entity_type "_Transaction"
                                 :attribute ":_tx/change" :value_type "json" :value_string nil
                                 :value_json (json/write-str {"tripleId" "int15-fact" "recordedAt" 1.0 "text" "[,]"}))
                   input (triplex.gateway.selftest/row-input
                           {"sourceK" 0 "scopeWide" false "position" (inc head) "operationId" "int15-replay-op"
                            "newIds" ["int15-fact" "int15-change"] "claims" [] "rows" (mapv storage/wire-row [fact change])})
                   payload (assoc (get-in (storage/tx-data raw input) [0 1]) :replay/head nil)
                   expected (replay/logical-delta (:report (replay/apply-one sdb "A" payload)))]
               (out "head" head)
               (doseq [shape replay/shapes]
                 (let [delta (replay/logical-delta (:report (replay/apply-one sdb shape payload)))]
                   (out "shape" {:shape shape :deltaCount (count delta) :equalToA (= expected delta)})))
               (out "unchanged" {:basisBefore (d/basis-t raw) :basisAfter (d/basis-t (d/db conn))}))))
(shutdown-agents)
(System/exit 0)
