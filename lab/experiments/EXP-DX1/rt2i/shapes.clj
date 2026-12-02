(ns dx-rt2i.shapes
  (:require [clojure.data.json :as json]
            [clojure.test :as test :refer [deftest is]]
            [triplex.gateway.journal-rule :as rule]
            [triplex.gateway.selftest :as selftest]))

;; [DX-RT2I] Why: state the expected journal records independently of the decoder under review.
;; Rejected: building record values with rule/record-of (shares the checker’s assumptions).
(defn fact [id entity tx instant]
  {:id id :entity_id entity :attribute ":item/name" :tx_id tx
   :value_type "string" :value_string "sample" :recorded_at instant :valid_from instant})

(defn assertion [id entity tx instant]
  {"op" "assert" "tripleId" id "entityId" entity "attribute" ":item/name"
   "value" {"type" "string" "value" "sample"}
   "assertionTxId" tx "recordedAt" instant "validFrom" instant})

(defn retirement [row tx instant]
  (assoc row :retract_tx_id tx :retracted_at instant))

(defn retraction [record tx instant]
  (assoc record "op" "retract" "retractionTxId" tx "retractedAt" instant))

(defn journal [tx position instant record]
  (let [row (fn [suffix attribute value]
              (merge {:id (str tx suffix) :entity_id tx :entity_type "_Transaction"
                      :tx_id tx :attribute attribute :recorded_at instant} value))]
    [(row "/p" ":_tx/position" {:value_number position})
     (row "/t" ":_tx/instant" {:value_datetime instant})
     (row "/e" ":_tx/changed-entity" {:value_string (get record "entityId")})
     (row "/c" ":_tx/change" {:value_json (json/write-str record)})]))

(deftest nested-assertion-then-retirement
  (let [asserted (assertion "fact" "item" "first" 12)
        row (retirement (fact "fact" "item" "first" 12) "second" 13)
        quiet (fact "quiet" "other-item" "without-journal" 14)
        rows (into [row quiet] (concat (journal "first" 1 12 asserted)
                                       (journal "second" 2 13 (retraction asserted "second" 13))))
        stored (fn [id] (throw (ex-info "Expected the staged assertion" {:id id})))]
    (doseq [server-clock [false true]]
      (let [input {"assignRecordTime" server-clock}]
        (is (= {:input input :rows rows}
               (rule/check! input rows (set (map :id rows)) stored true)))))))

(deftest stored-retirement-and-import-clock
  (let [asserted (assertion "old" "item" "previous" 21)
        rows (into [(retirement (fact "old" "item" "previous" 21) "import" 9)]
                   (journal "import" 5 9 (retraction asserted "import" 9)))
        stored (fn [id] (when (= "old" id) (dissoc asserted "op" "tripleId")))
        new-ids (set (map :id (rest rows)))
        input {"assignRecordTime" false}]
    (doseq [lean [false true]]
      (is (= {:input input :rows rows} (rule/check! input rows new-ids stored lean))))))

(let [vars [#'selftest/speculative-layout-pricing #'nested-assertion-then-retirement
            #'stored-retirement-and-import-clock]]
  (binding [test/*report-counters* (ref test/*initial-report-counters*)]
    (test/test-vars vars)
    (let [{:keys [test pass fail error] :as result} @test/*report-counters*]
      (println "DX-RT2I_CASES" (pr-str result))
      (shutdown-agents)
      (System/exit (if (and (= 3 test) (= 22 pass) (zero? (+ fail error))) 0 1)))))
