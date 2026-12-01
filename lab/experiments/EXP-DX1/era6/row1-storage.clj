;; [DX-ERA6, the ninth review's condition on row 1 of section 0] An unprotected database whose storage driver fails (an
;; SQLException in the cause chain, as Datomic on PostgreSQL storage raises it) on a read and on a save, with every
;; option off: the answers must equal the one branch's. Runs on any gateway source (the regression helpers only):
;; era6/row1-storage.sh runs it on the one branch's and on the head's and compares. Prints ERA6_ROW1_STORAGE.
(load-file "/lab/regression.clj")
(require '[datomic.api :as d] '[clojure.data.json :as json])
(alias 'reference 'wfix1-regression)
(defn- driver-failure [& _]
  (throw (RuntimeException. "storage read failed" (java.sql.SQLException. "the storage driver failed" "08006"))))
(def result
  (reference/in-scope
    (fn [name conn]
      (let [control (reference/outcome (reference/send name (reference/save "row1-control" "row1-a" nil)))
            read-ok (reference/outcome (reference/route name "v1" "read" {"entityIds" ["row1-a"]}))
            read (with-redefs [d/db driver-failure]
                   (reference/outcome (reference/route name "v1" "read" {"entityIds" ["row1-a"]})))
            save (with-redefs [d/transact driver-failure d/transact-async driver-failure]
                   (reference/outcome (reference/send name (reference/save "row1-save" "row1-b" nil))))
            fence (with-redefs [d/transact driver-failure d/transact-async driver-failure]
                    (reference/outcome (reference/route name "v1" "fence" {"operationId" "row1-op"})))]
        {:control control :read-ok read-ok :read read :save save :fence fence}))))
(println "ERA6_ROW1_STORAGE" (json/write-str result))
(shutdown-agents)
(System/exit 0)
