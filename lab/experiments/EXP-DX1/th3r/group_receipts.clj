(ns th3r-group-receipts
  "[DX-TH3 review] The four repaired suites check the added txId only for the first member of a grouped commit (the
  edit in wfix1-regression's replacement-resends and exact-resend grouped mode); the peer's receipt is never compared.
  This test commits two saves as one grouped physical commit (wfix1-regression's ready-batch: a leader, then two queued
  members) and requires each member's operation receipt, command claim and claim receipt to name that member's own
  submitted transaction ID and position, with one native t shared by both. Loaded after wfix1/regression.clj."
  (:require [clojure.test :refer [deftest is]]
            [triplex.gateway.group :as group] [triplex.gateway.write-policy :as policy]
            [wfix1-regression :as r]))

(deftest grouped-members-name-their-own-transaction
  (with-redefs [group/enabled true policy/priority? true policy/field-only? false]
    (r/in-scope
     (fn [name conn]
       (let [edit (r/save "edit" "new" "old")
             peer (r/save "peer" "acct/peer/person" "peer-row" nil)
             result (r/ready-batch name conn (r/save "seed" "old" nil) [edit peer])
             op-e (r/operation name "edit") op-p (r/operation name "peer")
             claim-e (r/claim name "edit") claim-p (r/claim name "peer")]
         (println "TH3R_GROUP_RECEIPTS" (pr-str {:acks (mapv #(select-keys (:body %) ["operationId" "position" "t" "txId"]) result)
                                                 :edit op-e :peer op-p}))
         (is (= [[200 nil] [200 nil] [200 nil]] (mapv r/outcome result)))
         (is (= ["_tx/edit" "_tx/peer"] [(get-in edit ["claims" 0 "txId"]) (get-in peer ["claims" 0 "txId"])]))
         (is (= (get op-e "t") (get op-p "t")) "the two members share one physical commit")
         (is (not= (get-in result [0 :body "t"]) (get op-e "t")) "the leader committed on its own")
         (is (= ["_tx/edit" "_tx/peer"] [(get op-e "txId") (get op-p "txId")]))
         (is (= ["2" "3"] [(get-in op-e ["position" "v"]) (get-in op-p ["position" "v"])]))
         (is (= ["_tx/edit" "_tx/peer"] [(get claim-e "txId") (get claim-p "txId")]))
         (is (= [op-e op-p] [(get claim-e "receipt") (get claim-p "receipt")]))
         (is (= [(get op-e "position") (get op-p "position")] (mapv #(get-in % [:body "position"]) (rest result))))
         (is (= [["_tx/seed" 1] ["_tx/edit" 2] ["_tx/peer" 3]] (mapv #(subvec % 0 2) (r/feed name 0 10)))))))))
