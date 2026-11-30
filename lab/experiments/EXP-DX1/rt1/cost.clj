(ns rt1-cost
  "[DX-RT1] The row-text check's added time per save and per row, in the peer (diagnostic: the Mac under other
  builders' load). For saves of 1, 4, 15 and 60 facts (plus each save's journal rows), built by the save line's frame
  (s5/fuzz.clj input-of), it times in one JVM, after a warm-up, the median of 7 rounds of 2,000 calls each:
    rows mode:  storage/input-rows (decode the rows, then the check) against the decode alone (the base's rows mode),
                and row-text/rows-mode! alone;
    text modes: row-text/frame! on every new row (the only part that runs there);
    and storage/tx-data whole (the peer's preparation of the save), for scale.
  Prints one DX-RT1_COST line per size and one summary."
  (:require [clojure.data.json :as json] [datomic.api :as d] [triplex.gateway.storage :as storage]
            [triplex.gateway.row-text :as rt] [triplex.gateway.scope :as scope]
            [s5-fuzz :as fz] [wide-gate :as wide] [wfix1-regression :as reference]))

(def counter (atom 81000000))
(defn- median [xs] (nth (sort xs) (quot (count xs) 2)))
(defn- time-ns [n f] (let [t (System/nanoTime)] (dotimes [_ n] (f)) (/ (double (- (System/nanoTime) t)) n)))
(defn- measure [f] (dotimes [_ 20000] (f)) (median (repeatedly 7 #(time-ns 2000 f))))

(defn main []
  (reference/in-scope
    (fn [_name conn]
      (let [db (d/db conn) scope (scope/entity db)
            out (vec
                  (for [facts [1 4 15 60]]
                    (let [owner (str "acct/cost/subject/s" (swap! counter inc))
                          input (second (fz/input-of {:seed 0 :counter counter}
                                                     {:operation (str "op-cost-" (swap! counter inc))
                                                      :block (assoc (wide/identity-block :wide (swap! counter inc)) :kind :wide)
                                                      :source (storage/head-position db) :retires []
                                                      :facts (vec (for [i (range facts)] {:owner owner :field (str ":a/f" i) :type :string
                                                                                          :value (str "a value of moderate length " i) :pred nil}))}))
                          new-ids (set (get input "newIds"))
                          rows (mapv storage/decode-row (get input "rows"))
                          texts (get input "rowTexts")
                          n (count new-ids)
                          with-check (measure #(storage/input-rows input true new-ids))
                          decode-only (measure #(mapv storage/decode-row (get input "rows")))
                          check-only (measure #(rt/rows-mode! input rows new-ids))
                          frame-only (measure #(doseq [r rows :when (new-ids (:id r))] (rt/frame! (get texts (:id r)) r)))
                          prepare (measure #(storage/tx-data db input scope))
                          r {:facts facts :newRows n
                             :rowsMode {:inputRowsWithCheckUs (/ with-check 1e3) :decodeOnlyUs (/ decode-only 1e3)
                                        :addedPerSaveUs (/ (- with-check decode-only) 1e3) :checkAlonePerSaveUs (/ check-only 1e3)
                                        :checkAlonePerRowUs (/ check-only 1e3 n)}
                             :textModes {:framePerSaveUs (/ frame-only 1e3) :framePerRowUs (/ frame-only 1e3 n)}
                             :txDataWholeUs (/ prepare 1e3)
                             :checkShareOfTxData (/ check-only prepare)}]
                      (println "DX-RT1_COST" (json/write-str r))
                      r)))]
        (println "DX-RT1_COST_SUMMARY" (json/write-str {:diagnostic "Mac, lab VM, other builders' load; JIT warm; median of 7 x 2000 calls"
                                                       :sizes (mapv #(select-keys % [:facts :newRows]) out)}))
        (shutdown-agents)
        (System/exit 0)))))
