;; [DX-S5 sixth review] For each database named in the file given, read by a peer: every datom ever asserted or
;; retracted for the account-ID setting (its t and whether added), whether the hash bar is on, and the recorded hashes.
;; Run by s5/stack8-run.sh after the driver; prints one DX-S5R6_HISTORY line per database.
(require '[datomic.api :as d] '[clojure.string :as str] '[clojure.data.json :as json])
(let [template (System/getenv "DATOMIC_URI_TEMPLATE")]
  (doseq [n (remove str/blank? (str/split-lines (slurp (first *command-line-args*))))]
    (try
      (let [conn (d/connect (str/replace template "{db}" n)) db (d/sync conn)
            db (deref db 60000 nil)
            a (d/entid db :triplex.scope/account-ids)
            hist (when a (d/q '[:find ?tx ?v ?added :in $ ?a :where [?s ?a ?v ?tx ?added]] (d/history db) a))
            h (d/entid db :triplex.scope/commit-fn-hash)
            bar (when h (vec (map :v (d/datoms db :eavt h :db.attr/preds))))]
        (println "DX-S5R6_HISTORY" (json/write-str {:db n :settingDatoms (vec (sort-by first (map (fn [[tx v added]] [(d/tx->t tx) v added]) hist)))
                                                    :bar (mapv str bar)})))
      (catch Exception e (println "DX-S5R6_HISTORY" (json/write-str {:db n :error (str (.getMessage e))})))))
  (shutdown-agents)
  (System/exit 0))
