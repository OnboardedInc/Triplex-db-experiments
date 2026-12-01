(ns rt1-fuzz
  "[DX-RT1] Reads rt1/sdk-fuzz.ts's SDK-built request bodies (stdin, one JSON line per save) and hands each to the
  gateway's peer preparation exactly as the transact route does: storage/input-rows (where the row-text check runs)
  and storage/tx-data on a lean scope (and, for rows mode, on a legacy scope too). Counts every save and row, and every
  refusal with its message. Expected: 0 refused. Prints one DX-RT1_FUZZ line; exit 1 on any refusal."
  (:require [clojure.data.json :as json] [clojure.java.io :as io] [datomic.api :as d]
            [triplex.gateway.storage :as storage] [triplex.gateway.main :as main] [triplex.gateway.scope :as scope])
  (:import [java.util UUID]))

(defn- scope-db [layout]
  (let [key (json/write-str ["triplex-scope-v1" "test" "rt1-fuzz" (str (UUID/randomUUID)) 0])
        name (:db (main/create-scope! nil key layout true false))]
    [name (main/connection (main/db-uri name))]))

(defn -main [& _]
  (with-redefs [main/uri-template "datomic:mem://{db}"]
    (let [[_ lean-conn] (scope-db "lean") [_ legacy-conn] (scope-db "legacy")
          lean-db (d/db lean-conn) legacy-db (d/db legacy-conn)
          stats (atom {:saves 0 :rows 0 :protectedRows 0 :refused 0 :messages {} :byWire {}})]
      (doseq [line (line-seq (io/reader System/in)) :when (seq line)]
        (let [{:strs [lean body newRows protectedRows wire]} (json/read-str line)
              targets (if lean [[true lean-db]] [[true lean-db] [false legacy-db]])
              failures (for [[l db] targets
                             :let [e (try (let [input (storage/ordered-row-texts (storage/expand-fresh body l))]
                                            (storage/input-rows input l (set (get input "newIds")))
                                            (storage/tx-data db body (scope/entity db))
                                            nil)
                                          (catch clojure.lang.ExceptionInfo e e))]
                             :when e] (str (if l "lean: " "legacy: ") (.getMessage ^Exception e)))]
          (swap! stats (fn [s] (cond-> (-> s (update :saves inc) (update :rows + newRows) (update :protectedRows + protectedRows)
                                           (update-in [:byWire wire :saves] (fnil inc 0)) (update-in [:byWire wire :rows] (fnil + 0) newRows))
                                 (seq failures) (update :refused inc)
                                 (seq failures) (update :messages #(merge-with + % (frequencies failures))))))))
      (println "DX-RT1_FUZZ" (json/write-str @stats))
      (shutdown-agents)
      (System/exit (if (zero? (:refused @stats)) 0 1)))))
