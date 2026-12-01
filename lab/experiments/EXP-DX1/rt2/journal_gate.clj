(ns rt2-journal-gate
  "[DX-RT2] The journal rule's gate (beside the review's rt1r/attack.clj `journal` cases): every journal shape the RT1
  review found (R1-3, the builder's 8b) and its neighbours, under a sealed and an unsealed declaration, through the
  transact route: each refused 400 with nothing stored, and after a removal on request of the protected field 0 plain
  copies of its value anywhere in the store; the controls (journals as the save line's frame writes them, an update that
  retires the earlier value) stored. After every case the read-only journal audit (rt2/journal_audit.clj) finds 0; a
  last case plants one record of each kind directly (no gateway) and the audit reports each. One DX-RT2_CASE line per
  case. Loaded after wfix1/regression.clj, w2/wide_gate.clj, s5/fuzz.clj and rt2/journal_audit.clj."
  (:require [clojure.data.json :as json] [clojure.string :as str] [clojure.test :refer [deftest is]]
            [datomic.api :as d] [triplex.gateway.storage :as storage] [triplex.gateway.selftest :as selftest]
            [s5-fuzz :as fz] [wide-gate :as wide] [wfix1-regression :as reference] [rt2-journal-audit :as audit]))

(def counter (atom 91000000))
(def results (atom []))
(defn- block [] (assoc (wide/identity-block :wide (swap! counter inc)) :kind :wide))
(defn- head [conn] (storage/head-position (d/db conn)))
(defn- op [] (str "op-rt2-" (swap! counter inc)))
(defn- save [conn facts] (second (fz/input-of {:seed 0 :counter counter} {:operation (op) :block (block) :source (head conn) :retires [] :facts facts})))
(defn- line [m] (swap! results conj m) (println "DX-RT2_CASE" (json/write-str m)) m)
(defn- outcome [reply] [(:status reply) (get-in reply [:body "code"]) (some-> (get-in reply [:body "message"]) (#(subs % 0 (min 100 (count %)))))])

(defn- columns [^String text]
  (let [p (+ 5 (Integer/parseInt text 1 5 16) 32) ref-len (Integer/parseInt text (int p) (int (+ p 4)) 16)]
    (json/read-str (subs text (+ p 4 ref-len 1)))))
(defn- business-id [input owner field]
  (some (fn [id] (let [c (columns (get-in input ["rowTexts" id]))] (when (and (= owner (nth c 2)) (= field (nth c 3))) id)))
        (get input "newIds")))
(defn- rewrite-rows
  "Rewrites decoded rows consistently (row and text), as a client that writes both would (rt1r/attack.clj)."
  [input pred f]
  (let [rows (mapv storage/decode-row (get input "rows"))
        rows (mapv (fn [r] (if (pred r) (f r) r)) rows)]
    (assoc input "rows" (mapv storage/wire-row rows)
                 "rowTexts" (into {} (for [r rows :when (some #{(:id r)} (get input "newIds"))] [(:id r) (selftest/row-text r)])))))
(defn- change-of [r] (json/read-str (:value_json r)))
(defn- change-row? [r] (and (= "_Transaction" (:entity_type r)) (= ":_tx/change" (:attribute r))))
(defn- names? [id] #(and (change-row? %) (= id (get (change-of %) "tripleId"))))
(defn- stored-containing [conn ^String needle]
  (let [db (d/db conn)]
    (count (for [a [:triplex.entity/row :triplex.entity/retired] :when (d/entid db a)
                 x (d/datoms db :aevt a) :when (and (string? (:v x)) (str/includes? (:v x) needle))] x))))
(defn- stored-rows [conn entity]
  (let [db (d/db conn) e (d/entid db [:triplex.entity/id entity])] (if e (count (seq (d/datoms db :eavt e :triplex.entity/row))) 0)))
(defn- feed-has [name ^String needle]
  (str/includes? (json/write-str (:body (reference/route name "v2" "transactions" {"after" 0 "limit" 1000}))) needle))

(def shapes
  "label -> (fn [input subject row-id secret] edited-input)"
  {"8b: the record names the protected row under another attribute"
   (fn [input _ id _] (rewrite-rows input (names? id) #(assoc % :value_json (json/write-str (assoc (change-of %) "attribute" ":a/other")))))
   "the record copies the value into another key"
   (fn [input _ id secret] (rewrite-rows input (names? id) #(assoc % :value_json (json/write-str (assoc (change-of %) "note" secret)))))
   "a second record with a new tripleId and the attribute misspelled"
   (fn [input _ id _]
     (let [c (first (filter (names? id) (mapv storage/decode-row (get input "rows"))))
           extra (assoc c :id (str (:id c) "x") :value_json (json/write-str (assoc (change-of c) "tripleId" "TRIPLE-X" "attribute" ":p/Secret")))]
       (-> input (update "rows" conj (storage/wire-row extra)) (update "newIds" conj (:id extra))
           (assoc-in ["rowTexts" (:id extra)] (selftest/row-text extra)))))
   "the record names another account's entity"
   (fn [input _ id _] (rewrite-rows input (names? id) #(assoc % :value_json (json/write-str (assoc (change-of %) "entityId" "acct/v9/subject/victim")))))
   "a changed-entity row names another account's entity"
   (fn [input _ _ _] (rewrite-rows input #(and (= "_Transaction" (:entity_type %)) (= ":_tx/changed-entity" (:attribute %)))
                                   #(assoc % :value_string "acct/v9/subject/victim")))
   "the record's value is not the fact's"
   (fn [input _ id _] (rewrite-rows input (names? id) #(assoc % :value_json (json/write-str (assoc-in (change-of %) ["value" "value"] "the feed's value")))))
   "the record's op is erase"
   (fn [input _ id _] (rewrite-rows input (names? id) #(assoc % :value_json (json/write-str (assoc (change-of %) "op" "erase")))))})

(defn- case! [sealed label edit]
  (with-redefs-fn {(requiring-resolve 'triplex.gateway.envelope/wrapping-key) (delay (byte-array 32 (byte 7)))}
    (fn []
      (reference/in-scope
        (fn [name conn]
          (let [declared (reference/route name "v1" "protection" {"attributes" [":p/secret"] "sealed" sealed})
                S (str "acct/rt2/subject/p" (swap! counter inc)) secret (str "plain-secret-" (swap! counter inc))
                input (save conn [{:owner S :field ":p/secret" :type :string :value secret :pred nil}])
                id (business-id input S ":p/secret")
                input (if edit (edit input S id secret) input)
                reply (reference/send name input)
                before {:plainInStore (stored-containing conn secret) :feedHasPlain (feed-has name secret) :rows (stored-rows conn S)}
                removal (reference/route name "v1" "erase" {"commandId" (str "rm-rt2-" (swap! counter inc)) "selectors" [{"entityId" S "attribute" ":p/secret"}]})
                after {:plainInStore (stored-containing conn secret) :feedHasPlain (feed-has name secret)}
                report (audit/audit (d/db conn) {:name name})
                r (line {:case label :sealed sealed :declared (:status declared) :control (nil? edit) :save (outcome reply)
                         :before before :removal [(:status removal) (get-in removal [:body "code"])] :after after
                         :audit (select-keys report [:records :disagreeing :byRule])})]
            (if edit
              (do (is (= 400 (first (:save r))) [sealed label "refused 400"])
                  (is (zero? (:rows before)) [sealed label "nothing stored"]))
              (is (= 200 (first (:save r))) [sealed label "the control is stored"]))
            ;; a sealed value never stays plain after its removal (unsealed protection keeps the value as plain text by
            ;; design: its counts are reported, and a refused save stores none)
            (when sealed
              (is (zero? (:plainInStore after)) [label "0 plain copies after the removal"])
              (is (false? (:feedHasPlain after)) [label "the feed shows no plain copy after the removal"]))
            (when edit (is (zero? (:plainInStore before)) [sealed label "a refused save stores no copy"]))
            (is (zero? (:disagreeing report)) [sealed label "the journal audit finds 0"])))))))

(deftest every-shape
  (doseq [sealed [true false] [label edit] (concat [["control" nil]] (sort shapes))]
    (case! sealed label edit)))

(deftest an-update-that-retires
  ;; Control: a second save of the field retires the first (a retract record naming the older row); then the same with
  ;; the retract record naming another attribute (refused).
  (doseq [[label edit] [["control: an update retires the earlier value" nil]
                        ["a retract record names another attribute"
                         (fn [input pred-id] (rewrite-rows input #(and (change-row? %) (= pred-id (get (change-of %) "tripleId")) (= "retract" (get (change-of %) "op")))
                                                          #(assoc % :value_json (json/write-str (assoc (change-of %) "attribute" ":a/other")))))]]]
    (reference/in-scope
      (fn [name conn]
        (let [S (str "acct/rt2/subject/u" (swap! counter inc))
              first-save (save conn [{:owner S :field ":a/f0" :type :string :value "first" :pred nil}])
              first-id (business-id first-save S ":a/f0")
              _ (reference/send name first-save)
              second-save (save conn [{:owner S :field ":a/f0" :type :string :value "second" :pred {:id first-id :value "first" :type :string}}])
              second-save (if edit (edit second-save first-id) second-save)
              reply (reference/send name second-save)
              report (audit/audit (d/db conn) {:name name})
              r (line {:case label :save (outcome reply) :rows (stored-rows conn S) :audit (select-keys report [:records :disagreeing :byRule])})]
          (if edit (is (= 400 (first (:save r))) label) (is (= 200 (first (:save r))) label))
          (is (zero? (:disagreeing report)) [label "the journal audit finds 0"]))))))

(deftest an-sdk-number-spelling
  ;; [DX-RT2] The case that refused 41 SDK-built saves under the rule's first form (the review's generator, rows mode):
  ;; the SDK spells the double 2^69 as the integer 590295810358705700000, in the tagged row and in the change record
  ;; alike; the gateway reads the row as a double (codec "double"). A record and its row must compare as the gateway
  ;; reads a double, not by exact value. Rows mode and the compact map: stored.
  (doseq [compact? [false true]]
    (reference/in-scope
      (fn [name conn]
        (let [S (str "acct/rt2/subject/n" (swap! counter inc))
              spelled 590295810358705700000N
              input (save conn [{:owner S :field ":a/n" :type :number :value (double spelled) :pred nil}])
              id (business-id input S ":a/n")
              input (rewrite-rows input (names? id) #(assoc % :value_json (json/write-str (assoc-in (change-of %) ["value" "value"] spelled))))
              input (update input "rows" (fn [rows] (mapv (fn [r] (if (= id (get-in r ["id" "v"])) (assoc-in r ["value_number" "v"] spelled) r)) rows)))
              input (if compact? (assoc input "rowMode" "texts" "rowOrder" (vec (get input "newIds")) "rows" []) input)
              reply (reference/send name input)
              r (line {:case "an SDK number spelling: 2^69 as the integer 590295810358705700000" :form (if compact? "compact" "rows")
                       :save (outcome reply) :rows (stored-rows conn S)})]
          (is (= 200 (first (:save r))) [(:form r) "an SDK-built save is never refused"]))))))

(deftest the-journal-audit-reports-each-kind
  (reference/in-scope
    (fn [name conn]
      (let [E "acct/pa/subject/plant" tx "_tx/plant"
            fact {:id "plant-fact" :entity_id E :attribute ":p/secret" :value_type "string" :value_string (audit/token "plant-fact")
                  :recorded_at 1.0 :recorded_position 1 :valid_from 1.0 :schema_version 1 :tx_id tx}
            plain {:id "plant-plain" :entity_id E :attribute ":a/f0" :value_type "string" :value_string "v"
                   :recorded_at 1.0 :recorded_position 1 :valid_from 1.0 :schema_version 1 :tx_id tx}
            j (fn [id attr m] (merge {:id id :entity_id tx :entity_type "_Transaction" :attribute attr :recorded_at 1.0
                                      :recorded_position 1 :valid_from 1.0 :schema_version 1 :tx_id tx} m))
            change (fn [id c] (j id ":_tx/change" {:value_type "json" :value_json (json/write-str c)}))
            base {"op" "assert" "tripleId" "plant-plain" "entityId" E "attribute" ":a/f0" "value" {"type" "string" "value" "v"}
                  "validFrom" 1.0 "recordedAt" 1.0}
            planted {"keys" (change "j-keys" (assoc base "note" "a copy"))
                     "target" (change "j-target" (assoc base "tripleId" "TRIPLE-NONE"))
                     "value" (change "j-value" (assoc-in base ["value" "value"] "another value"))
                     "sealed" (change "j-sealed" (assoc base "tripleId" "plant-fact" "attribute" ":p/secret" "value" {"type" "string" "value" "plain"}))
                     "changed-entity" (j "j-changed" ":_tx/changed-entity" {:value_type "ref" :value_string "acct/v9/subject/victim"})}
            good (change "j-good" base)
            options {:protected #{":p/secret"} :sealed true}
            before (audit/audit (d/db conn) options)
            _ @(d/transact conn (into [{:db/id "e" :triplex.entity/id E} {:db/id "t" :triplex.entity/id tx}
                                       [:db/add "e" :triplex.entity/row (selftest/row-text fact)]
                                       [:db/add "e" :triplex.entity/row (selftest/row-text plain)]
                                       [:db/add "t" :triplex.entity/row (selftest/row-text good)]]
                                      (for [r (vals planted)] [:db/add "t" :triplex.entity/row (selftest/row-text r)])))
            db (d/db conn)
            after (audit/audit db options)
            r (line {:case "the journal audit: one planted record of each kind" :before (select-keys before [:records :disagreeing])
                     :after after})]
        (is (zero? (:disagreeing before)))
        (is (= (count planted) (:disagreeing after)) "each planted record disagrees")
        (is (= (zipmap (keys planted) (repeat 1)) (:byRule after)) "each kind reported once, and only its own rule")
        (doseq [[k row] planted] (is (= [(:id row)] (get-in after [:examples k])) k))
        (is (= (:basisT after) (:basisTAfter after) (d/basis-t (d/db conn))) "the audit wrote nothing")))))

(defn main []
  (let [res (clojure.test/run-tests 'rt2-journal-gate)]
    (println "DX-RT2_RESULT" (json/write-str {:test (:test res) :pass (:pass res) :fail (:fail res) :error (:error res) :cases (count @results)
                                             :settings (into (sorted-map) (filter (fn [[k]] (str/starts-with? k "TX2_")) (System/getenv)))}))
    (shutdown-agents)
    (System/exit (if (zero? (+ (:fail res) (:error res))) 0 1))))
