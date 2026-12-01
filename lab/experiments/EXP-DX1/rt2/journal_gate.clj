(ns rt2-journal-gate
  "[DX-RT2] The journal rule's gate (beside the review's rt1r/attack.clj `journal` cases): every journal shape the RT1
  review found (R1-3, the builder's 8b) and its neighbours, under a sealed and an unsealed declaration, through the
  transact route: each refused 400 with nothing stored, and after a removal on request of the protected field 0 plain
  copies of its value anywhere in the store; the controls (journals as the save line's frame writes them, an update that
  retires the earlier value) stored. After every case the read-only journal audit (rt2/journal_audit.clj) finds 0; a
  last case plants one record of each kind directly (no gateway) and the audit reports each. One DX-RT2_CASE line per
  case. Loaded after wfix1/regression.clj, w2/wide_gate.clj, s5/fuzz.clj, rt2/journal_audit.clj, and (fourth pass)
  rt1r/attack.clj and rt2r3/attack3.clj, whose frames the third review's route cases use."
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

(defn- case!
  ([sealed label edit] (case! sealed label edit (nil? edit)))
  ([sealed label edit control?]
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
                r (line {:case label :sealed sealed :declared (:status declared) :control control? :save (outcome reply)
                         :before before :removal [(:status removal) (get-in removal [:body "code"])] :after after
                         :audit (select-keys report [:records :disagreeing :byRule])})]
            (if-not control?
              (do (is (= 400 (first (:save r))) [sealed label "refused 400"])
                  (is (zero? (:rows before)) [sealed label "nothing stored"]))
              (is (= 200 (first (:save r))) [sealed label "the control is stored"]))
            ;; a sealed value never stays plain after its removal (unsealed protection keeps the value as plain text by
            ;; design: its counts are reported, and a refused save stores none)
            (when sealed
              (is (zero? (:plainInStore after)) [label "0 plain copies after the removal"])
              (is (false? (:feedHasPlain after)) [label "the feed shows no plain copy after the removal"]))
            (when-not control? (is (zero? (:plainInStore before)) [sealed label "a refused save stores no copy"]))
            (is (zero? (:disagreeing report)) [sealed label "the journal audit finds 0"]))))))))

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
  ;; reads a double, not by exact value.
  ;; [DX-S7, for the row-text rule] The SDK prints that spelling in all three places, every one through JSON.stringify
  ;; of the JavaScript number 2**69 (590295810358705700000: below 1e21, so no exponent):
  ;;   - the row text's body, column value_number (packages/datomic/src/rowText.ts `encode`);
  ;;   - the change record's "value": {"type": "number", "value": 590295810358705700000}, inside the record row's
  ;;     value_json (packages/core/src/store/transactionMetadata.ts `transactionChangeFromTriple`, then JSON.stringify);
  ;;   - the tagged wire row's value_number.
  ;; So the case writes the spelling into the rows first and computes every text after (selftest/row-text prints the
  ;; integer as written), then sends each wire form an SDK sends: rows mode, the compact map, the ordered frame and
  ;; fresh texts. Before, it rewrote the wire rows after the texts were made, so in rows mode the pair differed (refused
  ;; by the row-text rule, rightly) and the text forms never carried the spelling at all. Expected: stored, 200.
  (doseq [form ["rows" "compact" "ordered" "freshTexts"]]
    (reference/in-scope
      (fn [name conn]
        (let [S (str "acct/rt2/subject/n" (swap! counter inc))
              spelled 590295810358705700000N
              input (save conn [{:owner S :field ":a/n" :type :number :value (double spelled) :pred nil}])
              id (business-id input S ":a/n")
              ;; rows and texts together: the record's value and the business row's value_number, both spelled
              input (rewrite-rows input #(or ((names? id) %) (= id (:id %)))
                                  (fn [r] (if (= id (:id r))
                                            (assoc r :value_number spelled)
                                            (assoc r :value_json (json/write-str (assoc-in (change-of r) ["value" "value"] spelled))))))
              ;; the tagged wire row carries the integer as written (wire-row would print the double's spelling)
              input (update input "rows" (fn [rows] (mapv (fn [r] (if (= id (get-in r ["id" "v"])) (assoc-in r ["value_number" "v"] spelled) r)) rows)))
              ids (vec (get input "newIds"))
              texts (mapv #(get-in input ["rowTexts" %]) ids)
              _ (assert (str/includes? (get-in input ["rowTexts" id]) "590295810358705700000") "the business row's text carries the spelling")
              input (case form
                      "rows" input
                      "compact" (assoc input "rowMode" "texts" "rowOrder" ids "rows" [])
                      "ordered" (-> input (dissoc "newIds") (assoc "rowMode" "texts" "rowOrder" "assertions-first-v1" "rowTexts" texts "rows" []))
                      "freshTexts" (-> input (dissoc "rows" "newIds" "rowTexts" "rowOrder") (assoc "rowMode" "texts" "freshTexts" texts)))
              reply (reference/send name input)
              r (line {:case "an SDK number spelling: 2^69 as the integer 590295810358705700000" :form form
                       :save (outcome reply) :rows (stored-rows conn S)})]
          (is (= 200 (first (:save r))) [(:form r) "an SDK-built save is never refused"]))))))

(defn- drop-rows [input pred]
  (let [gone (set (keep (fn [r] (when (pred r) (:id r))) (mapv storage/decode-row (get input "rows"))))]
    (-> input (update "rows" (fn [rows] (vec (remove #(gone (:id (storage/decode-row %))) rows))))
        (update "newIds" (fn [ids] (vec (remove gone ids))))
        (update "rowTexts" #(apply dissoc % gone)))))
(defn- copy-row [input pred]
  (let [r (first (filter pred (mapv storage/decode-row (get input "rows")))) copy (assoc r :id (str (:id r) "c"))]
    (-> input (update "rows" conj (storage/wire-row copy)) (update "newIds" conj (:id copy))
        (assoc-in ["rowTexts" (:id copy)] (selftest/row-text copy)))))
(defn- journal-attr? [attr] #(and (= "_Transaction" (:entity_type %)) (= attr (:attribute %))))
(defn- with-key [id k v] (fn [input _ _ _] (rewrite-rows input (names? id) #(assoc % :value_json (json/write-str (assoc (change-of %) k v))))))
(defn- client-clock [input] (assoc input "assignRecordTime" false))
(defn- later
  "A second save under the client's clock must commit after the first (the fixture stamps 1000.0): this save's own
  times (rows, retirements, its instant, its records' recordedAt on asserts and retractedAt) move to 2000.0; a retract
  record's recordedAt stays the retired row's."
  [input]
  (-> (rewrite-rows input (constantly true)
                    (fn [r]
                      (cond-> r
                        (= 1000.0 (:recorded_at r)) (assoc :recorded_at 2000.0)
                        (:retracted_at r) (assoc :retracted_at 2000.0)
                        (= ":_tx/instant" (:attribute r)) (assoc :value_datetime 2000.0)
                        (change-row? r) (assoc :value_json (json/write-str (let [c (change-of r)]
                                                                             (cond-> c
                                                                               (= "assert" (get c "op")) (assoc "recordedAt" 2000.0)
                                                                               (contains? c "retractedAt") (assoc "retractedAt" 2000.0))))))))
      (update "claims" (fn [cs] (mapv #(assoc % "timestamp" 2000.0) cs)))))

(def shapes-2
  "[second pass, RT2-1, RT2-3] label -> (fn [input subject row-id secret] edited-input), on the protected fact's save."
  {"RT2-1: the record carries the value in entityType" (fn [i s id secret] ((with-key id "entityType" secret) i s id secret))
   "RT2-1: the record carries the value in assertionTxId" (fn [i s id secret] ((with-key id "assertionTxId" secret) i s id secret))
   "RT2-1: the record carries the value in validTo" (fn [i s id secret] ((with-key id "validTo" secret) i s id secret))
   "RT2-1: the record carries the value in validFrom" (fn [i s id secret] ((with-key id "validFrom" secret) i s id secret))
   "RT2-1: the record carries the value in recordedAt" (fn [i s id secret] ((with-key id "recordedAt" secret) i s id secret))
   "RT2-1: the record carries the value in retractedAt" (fn [i s id secret] ((with-key id "retractedAt" secret) i s id secret))
   "RT2-1: the record carries the value in retractionTxId" (fn [i s id secret] ((with-key id "retractionTxId" secret) i s id secret))
   ;; [third pass] stored now: a row with no record is how the SDK's maintenance and SPI writes look beside a journal
   "control (third pass): the fact has no change record (an unjournaled write beside its journal)" (fn [input _ id _] (drop-rows input (names? id)))
   "RT2-3: two identical change records" (fn [input _ id _] (copy-row input (names? id)))
   "RT2-3: no changed-entity row" (fn [input _ _ _] (drop-rows input (journal-attr? ":_tx/changed-entity")))
   "RT2-3: two changed-entity rows for the entity" (fn [input _ _ _] (copy-row input (journal-attr? ":_tx/changed-entity")))})

(deftest review-2-shapes
  ;; every shape refused under both record clocks, sealed and unsealed; the controls (the save as framed, its journal
  ;; rows in reverse order, and [third pass] the fact with no record) stored
  (doseq [client [false true] sealed [true false]
          [label edit] (concat [["control" nil]
                                ["control: the journal rows in reverse order"
                                 (fn [input _ _ _] (update input "rows" (fn [rows] (let [{j true b false} (group-by #(= "_Transaction" (:entity_type (storage/decode-row %))) rows)]
                                                                                    (vec (concat b (reverse j)))))))]]
                               (sort shapes-2))]
    (let [label (str label (if client " (client clock)" " (server clock)"))
          control (str/starts-with? label "control")]
      (case! sealed label
             (cond (and control (nil? edit)) (when client (fn [input _ _ _] (client-clock input)))
                   :else (fn [input s id secret] (cond-> (edit input s id secret) client client-clock)))
             control))))

(deftest retract-records
  ;; [second pass, RT2-2, RT2-1 on a retract, RT2-3] A subject holds a sealed protected field and a plain field; a second
  ;; save updates the plain field, so its journal carries a retract record naming the plain field's older row. Under both
  ;; clocks: the secret in that record's value, assertionTxId, validTo or entityType is replaced by the retired row's own
  ;; (stored, 0 plain copies after the removal of the protected field); in retractedAt or retractionTxId, or two retract
  ;; records, refused; [third pass] no retract record, stored. Control: the update as framed.
  (doseq [client [false true]
          [label edit expect]
          [["control: an update retires the earlier value" nil 200]
           ["RT2-2: the retract record carries the secret as its value" (fn [c secret] (assoc c "value" {"type" "string" "value" secret})) 200]
           ["RT2-1: the retract record carries the secret in assertionTxId" (fn [c secret] (assoc c "assertionTxId" secret)) 200]
           ["RT2-1: the retract record carries the secret in validTo" (fn [c secret] (assoc c "validTo" secret)) 200]
           ["RT2-1: the retract record carries the secret in entityType" (fn [c secret] (assoc c "entityType" secret)) 200]
           ["RT2-1: the retract record carries the secret in retractedAt" (fn [c secret] (assoc c "retractedAt" secret)) 400]
           ["RT2-1: the retract record carries the secret in retractionTxId" (fn [c secret] (assoc c "retractionTxId" secret)) 400]
           ;; [third pass] stored now: an SPI retirement takes no record (the SDK's adapter retract with no journal)
           ["third pass: the update has no retract record (an unjournaled retirement beside the journal)" :drop 200]
           ["RT2-3: the update has two retract records" :copy 400]]]
    (with-redefs-fn {(requiring-resolve 'triplex.gateway.envelope/wrapping-key) (delay (byte-array 32 (byte 7)))}
      (fn []
        (reference/in-scope
          (fn [name conn]
            (let [_ (reference/route name "v1" "protection" {"attributes" [":p/secret"] "sealed" true})
                  S (str "acct/rt2/subject/r" (swap! counter inc)) secret (str "plain-secret-" (swap! counter inc))
                  first-save (save conn [{:owner S :field ":p/secret" :type :string :value secret :pred nil}
                                         {:owner S :field ":a/f0" :type :string :value "first" :pred nil}])
                  first-id (business-id first-save S ":a/f0")
                  first-reply (reference/send name (cond-> first-save client client-clock))
                  upd (cond-> (save conn [{:owner S :field ":a/f0" :type :string :value "second" :pred {:id first-id :value "first" :type :string}}])
                        client later)
                  retract? #(and (change-row? %) (= first-id (get (change-of %) "tripleId")) (= "retract" (get (change-of %) "op")))
                  upd (cond (nil? edit) upd
                            (= :drop edit) (drop-rows upd retract?)
                            (= :copy edit) (copy-row upd retract?)
                            :else (rewrite-rows upd retract? #(assoc % :value_json (json/write-str (edit (change-of %) secret)))))
                  reply (reference/send name (cond-> upd client client-clock))
                  removal (reference/route name "v1" "erase" {"commandId" (str "rm-rt2-" (swap! counter inc)) "selectors" [{"entityId" S "attribute" ":p/secret"}]})
                  label (str label (if client " (client clock)" " (server clock)"))
                  report (audit/audit (d/db conn) {:name name})
                  r (line {:case label :first (outcome first-reply) :save (outcome reply) :removal (:status removal)
                           :afterRemoval {:plainInStore (stored-containing conn secret) :feedHasPlain (feed-has name secret)}
                           :audit (select-keys report [:records :disagreeing :byRule])})]
              (is (= 200 (first (:first r))) [label "the first save is stored"])
              (is (= expect (first (:save r))) [label expect])
              (is (zero? (get-in r [:afterRemoval :plainInStore])) [label "0 plain copies after the removal"])
              (is (false? (get-in r [:afterRemoval :feedHasPlain])) [label "the feed shows no plain copy after the removal"])
              (is (zero? (:disagreeing report)) [label "the journal audit finds 0"]))))))))

(deftest a-retirement-of-a-row-the-peer-does-not-see
  ;; [second pass] A retire record whose row this peer does not see (here: no such row), carrying a copy of the sealed
  ;; value as its value. The rule does not refuse it 400 (a row created by an earlier save of the same group batch, or
  ;; through another gateway, is not visible yet either): under the server's clock the commit decides (a row it does not
  ;; hold conflicts), under the client's clock the rule answers 409 CasConflict. Either way nothing is stored and no copy.
  (doseq [client [false true]]
    (with-redefs-fn {(requiring-resolve 'triplex.gateway.envelope/wrapping-key) (delay (byte-array 32 (byte 7)))}
      (fn []
        (reference/in-scope
          (fn [name conn]
            (let [_ (reference/route name "v1" "protection" {"attributes" [":p/secret"] "sealed" true})
                  S (str "acct/rt2/subject/v" (swap! counter inc)) secret (str "plain-secret-" (swap! counter inc))
                  first-reply (reference/send name (cond-> (save conn [{:owner S :field ":p/secret" :type :string :value secret :pred nil}]) client client-clock))
                  upd (cond-> (save conn [{:owner S :field ":a/f0" :type :string :value "second" :pred {:id "ROW-NOT-HELD" :value "first" :type :string}}])
                        client later)
                  upd (rewrite-rows upd #(and (change-row? %) (= "retract" (get (change-of %) "op")))
                                    #(assoc % :value_json (json/write-str (assoc (change-of %) "value" {"type" "string" "value" secret}))))
                  reply (reference/send name (cond-> upd client client-clock))
                  _ (reference/route name "v1" "erase" {"commandId" (str "rm-rt2-" (swap! counter inc)) "selectors" [{"entityId" S "attribute" ":p/secret"}]})
                  label (str "a retirement of a row the peer does not see, its record carrying the secret" (if client " (client clock)" " (server clock)"))
                  r (line {:case label :first (outcome first-reply) :save (outcome reply) :rows (stored-rows conn S)
                           :afterRemoval {:plainInStore (stored-containing conn secret)}})]
              (is (= 200 (first (:first r))) label)
              (is (= [409 "CasConflict"] (vec (take 2 (:save r)))) label)
              (is (zero? (get-in r [:afterRemoval :plainInStore])) [label "0 plain copies"]))))))))

(deftest a-number-spelling-the-row-does-not-hold
  ;; [second pass, RT2-4] A record spelling 9007199254740993 beside a row holding the double 9007199254740992: refused,
  ;; rows mode and the compact map (the 2^69 control above is stored).
  (doseq [compact? [false true]]
    (reference/in-scope
      (fn [name conn]
        (let [S (str "acct/rt2/subject/m" (swap! counter inc))
              input (save conn [{:owner S :field ":a/n" :type :number :value 9007199254740992.0 :pred nil}])
              id (business-id input S ":a/n")
              input (rewrite-rows input (names? id) #(assoc % :value_json (json/write-str (assoc-in (change-of %) ["value" "value"] 9007199254740993))))
              input (if compact? (assoc input "rowMode" "texts" "rowOrder" (vec (get input "newIds")) "rows" []) input)
              reply (reference/send name input)
              r (line {:case "RT2-4: a record spelling 9007199254740993 beside the row's 9007199254740992" :form (if compact? "compact" "rows")
                       :save (outcome reply) :rows (stored-rows conn S)})]
          (is (= 400 (first (:save r))) [(:form r) "refused"])
          (is (zero? (:rows r)) [(:form r) "nothing stored"]))))))

(deftest a-journal-attribute-the-sdk-does-not-write
  ;; [second pass, outside the rule by design] A journal row under an attribute the SDK does not write (:_tx/memo)
  ;; carrying the protected value: an ordinary unprotected field of the transaction entity, stored, and kept after the
  ;; removal, as the same value written under any unprotected attribute would be. Recorded, not a failure.
  (with-redefs-fn {(requiring-resolve 'triplex.gateway.envelope/wrapping-key) (delay (byte-array 32 (byte 7)))}
    (fn []
      (reference/in-scope
        (fn [name conn]
          (let [_ (reference/route name "v1" "protection" {"attributes" [":p/secret"] "sealed" true})
                S (str "acct/rt2/subject/o" (swap! counter inc)) secret (str "plain-secret-" (swap! counter inc))
                input (save conn [{:owner S :field ":p/secret" :type :string :value secret :pred nil}])
                memo (assoc (first (filter (journal-attr? ":_tx/changed-entity") (mapv storage/decode-row (get input "rows"))))
                            :attribute ":_tx/memo" :value_type "string" :value_string secret)
                memo (assoc memo :id (str (:id memo) "m"))
                input (-> input (update "rows" conj (storage/wire-row memo)) (update "newIds" conj (:id memo))
                          (assoc-in ["rowTexts" (:id memo)] (selftest/row-text memo)))
                reply (reference/send name input)
                _ (reference/route name "v1" "erase" {"commandId" (str "rm-rt2-" (swap! counter inc)) "selectors" [{"entityId" S "attribute" ":p/secret"}]})
                r (line {:case "outside the rule: a :_tx/memo journal row carrying the protected value" :save (outcome reply)
                         :plainInStoreAfterRemoval (stored-containing conn secret)})]
            (is (= 200 (first (:save r))) "stored: not a field the rule judges")))))))

;; ---------------------------------------------------------------- [third pass] the shapes the SDK builds, at the rule
;; The SDK's live files (packages/datomic/test/journal-fast.test.ts) send saves the second pass refused: two
;; Triples.transact calls inside one adapter withTransaction (one save, two journals, the same entity named by both),
;; and one transact beside an unjournaled SPI insert. The fuzz (rt2/journalfuzz.ts, RT2_NESTED=1) and the live files
;; send them through the SDK; here each shape, and each neighbour the rule still refuses, is given to
;; journal-rule/check! directly as decoded rows (no route, no database), rebuilt from the shapes (not the recorded bodies).
(def ^:private jr-check (delay (requiring-resolve 'triplex.gateway.journal-rule/check!)))
(def ^:private jr-record-of (delay (requiring-resolve 'triplex.gateway.journal-rule/record-of)))
(defn- fact [id e v tx & [by at]]
  (cond-> {:id id :entity_id e :attribute ":t/v" :value_type "string" :value_string v :recorded_at 1000.0 :valid_from 0.0
           :recorded_position 1 :schema_version 1 :tx_id tx}
    by (assoc :retracted_at at :retracted_position 2 :retract_tx_id by)))
(defn- rec [op r & [by at]]
  (cond-> (merge (@jr-record-of r) {"op" op "tripleId" (:id r)})
    (= "retract" op) (assoc "retractedAt" at "retractionTxId" by)))
(defn- journal
  "A journal as metadataInputs writes it: position, instant, optional command, changed-entity rows, then the records."
  [tx {:keys [entities records command]}]
  (let [j (fn [suffix attr m] (merge {:id (str tx "/" suffix) :entity_id tx :entity_type "_Transaction" :attribute attr
                                      :recorded_at 1000.0 :valid_from 0.0 :recorded_position 1 :schema_version 1 :tx_id tx} m))]
    (concat [(j "p" ":_tx/position" {:value_type "number" :value_number 1.0})
             (j "i" ":_tx/instant" {:value_type "datetime" :value_datetime 1000.0})]
            (when command [(j "cmd" ":_tx/command-id" {:value_type "string" :value_string command})])
            (map-indexed (fn [k e] (j (str "e" k) ":_tx/changed-entity" {:value_type "ref" :value_string e})) entities)
            (map-indexed (fn [k c] (j (str "c" k) ":_tx/change" {:value_type "json" :value_json (json/write-str c)})) records))))
(defn- at-rule
  "check! on rows (new: every row but the older ones in `older`); `older` maps a retired older row's ID to the row as
  stored. Returns :stored or [:refused status message]."
  [rows older]
  (let [new-ids (set (remove (set (keys older)) (map :id rows)))]
    (try (@jr-check {"rowTexts" {}} rows new-ids (fn [id] (some-> (get older id) (@jr-record-of))) true) :stored
         (catch clojure.lang.ExceptionInfo e [:refused (:status (ex-data e)) (.getMessage e)]))))
(def sdk-shapes
  "label -> [expected rows older]"
  (let [J1 "_tx/j1" J2 "_tx/j2" J3 "_tx/j3"
        O (fact "row-O" "e1" "older" "_tx/j0") O' (assoc O :retracted_at 1000.0 :retracted_position 2 :retract_tx_id J1)
        K (fact "row-K" "e2" "first" J1) S (fact "row-S" "e2" "second" J2)
        X (fact "row-X" "e1" "born" J1 J2 1000.0) Y (fact "row-Y" "e1" "after" J2)
        T (fact "tail-row" "maintenance" "tail" "tail")
        two (fn [j1 j2 & more] (vec (concat [O' K] (journal J1 j1) [S] (journal J2 j2) more)))]
    {"stored: two journals in one save, both naming e2 (journal-fast line 65's shape)"
     [:stored (two {:command "cmd-3" :entities ["e1" "e2"] :records [(rec "retract" O' J1 1000.0) (rec "assert" K)]}
                   {:entities ["e2"] :records [(rec "assert" S)]})
      {"row-O" O}]
     "stored: one journal and an unjournaled SPI insert of another entity (journal-fast line 177's shape)"
     [:stored (vec (concat [K] (journal J1 {:entities ["e2"] :records [(rec "assert" K)]}) [T])) {}]
     "stored: an entity created by the first journal and retired by the second (born retired inside the save)"
     [:stored (vec (concat [X] (journal J1 {:entities ["e1"] :records [(rec "assert" X)]})
                           [Y] (journal J2 {:entities ["e1"] :records [(rec "retract" X J2 1000.0) (rec "assert" Y)]}))) {}]
     "stored: three journals, an SPI insert between the second and the third"
     [:stored (vec (concat (two {:entities ["e1" "e2"] :records [(rec "retract" O' J1 1000.0) (rec "assert" K)]}
                                {:entities ["e2"] :records [(rec "assert" S)]})
                           [T (fact "row-Z" "e2" "third" J3)]
                           (journal J3 {:entities ["e2"] :records [(rec "assert" (fact "row-Z" "e2" "third" J3))]})))
      {"row-O" O}]
     "stored: an older row retired with no record beside a journal (an SPI retirement)"
     [:stored (vec (concat [(assoc O :retracted_at 1000.0 :retracted_position 2 :retract_tx_id "maint") K]
                           (journal J1 {:entities ["e2"] :records [(rec "assert" K)]}))) {"row-O" O}]
     "stored: a journal with changed-entity rows and no records (the XQ4 loader's frames)"
     [:stored (vec (concat [K] (journal J1 {:command "xq4-op" :entities ["e2"] :records []}))) {}]
     "stored: a journal with no changed entity and no record beside a row (an empty transact beside an SPI write)"
     [:stored (vec (concat [T] (journal J1 {:entities [] :records []}))) {}]
     "refused: the same change recorded in both journals"
     [:refused (two {:entities ["e1" "e2"] :records [(rec "retract" O' J1 1000.0) (rec "assert" K)]}
                    {:entities ["e2"] :records [(rec "assert" S) (rec "assert" K)]})
      {"row-O" O}]
     "refused: the second journal's record names e2, its changed-entity row is only in the first journal"
     [:refused (two {:entities ["e1" "e2"] :records [(rec "retract" O' J1 1000.0) (rec "assert" K)]}
                    {:entities [] :records [(rec "assert" S)]})
      {"row-O" O}]
     "refused: the second journal names an entity this save does not write (another account's)"
     [:refused (two {:entities ["e1" "e2"] :records [(rec "retract" O' J1 1000.0) (rec "assert" K)]}
                    {:entities ["e2" "acct/v9/subject/victim"] :records [(rec "assert" S)]})
      {"row-O" O}]
     "refused: a changed-entity row repeated inside one journal"
     [:refused (two {:entities ["e1" "e2" "e2"] :records [(rec "retract" O' J1 1000.0) (rec "assert" K)]}
                    {:entities ["e2"] :records [(rec "assert" S)]})
      {"row-O" O}]
     "refused: a journal with records and no changed-entity row"
     [:refused (vec (concat [K] (journal J1 {:entities [] :records [(rec "assert" K)]}))) {}]
     "refused: a record in the second journal carries another value (RT2's value rule, unchanged)"
     [:refused (two {:entities ["e1" "e2"] :records [(rec "retract" O' J1 1000.0) (rec "assert" K)]}
                    {:entities ["e2"] :records [(assoc-in (rec "assert" S) ["value" "value"] "the feed's value")]})
      {"row-O" O}]}))

(deftest the-shapes-the-sdk-builds-at-the-rule
  (doseq [[label [expected rows older]] (sort sdk-shapes)]
    (let [got (at-rule rows older)
          r (line {:case (str "at the rule: " label) :expected expected :got (if (= :stored got) "stored" (vec (rest got)))})]
      (if (= :stored expected)
        (is (= :stored got) label)
        (is (and (vector? got) (= 400 (second got))) label)))))


;; ---------------------------------------------------------------- [fourth pass] the third review's findings
;; At the rule: RT2R3-1 (a journal names an entity only another journal of the save changed), RT2R3-2 (a record in
;; another journal than its transaction's), RT2R3-3 (rows added to an earlier save's journal), RT2R3-N1 (a retirement
;; sent with another entity than the stored row's); and through the route with the review's own frames
;; (rt2r3/attack3.clj: nested saves as one withTransaction sends them), with what a read then answers.
(def r3-shapes
  "label -> [expected rows older]"
  (let [J1 "_tx/j1" J2 "_tx/j2" J0 "_tx/j0"
        K (fact "row-K" "e2" "first" J1) S (fact "row-S" "e2" "second" J2) M (fact "row-M" "m" "only-j2" J2)
        O (fact "row-O" "e1" "older" J0)]
    {"refused (RT2R3-1): the first journal names m, which only the second journal's transaction writes"
     [:refused (vec (concat [K] (journal J1 {:entities ["e2" "m"] :records [(rec "assert" K)]})
                            [M] (journal J2 {:entities ["m"] :records [(rec "assert" M)]}))) {}]
     "stored (RT2R3-1 control): a journal names an entity its own transaction writes, with no record of it"
     [:stored (vec (concat [K (fact "row-T" "m" "tail" J1)] (journal J1 {:entities ["e2" "m"] :records [(rec "assert" K)]}))) {}]
     "refused (RT2R3-2): the first journal's assert record sits in the second journal"
     [:refused (vec (concat [K] (journal J1 {:entities [] :records []})
                            [S] (journal J2 {:entities ["e2"] :records [(rec "assert" S) (rec "assert" K)]}))) {}]
     "refused (RT2R3-2): a retract record sits in another journal than its retractionTxId's"
     [:refused (vec (concat [(assoc O :retracted_at 1000.0 :retracted_position 2 :retract_tx_id J1) K]
                            (journal J1 {:entities ["e2"] :records [(rec "assert" K)]})
                            [S] (journal J2 {:entities ["e2" "e1"] :records [(rec "assert" S) (rec "retract" (assoc O :retracted_at 1000.0 :retract_tx_id J1) J1 1000.0)]})))
      {"row-O" O}]
     "refused (RT2R3-3): a record and a changed-entity row added to an earlier save's journal (no position row here)"
     [:refused (let [later (fact "row-L" "m" "later" J1)
                     own (journal J1 {:entities [] :records []})
                     old (filter #(#{":_tx/change" ":_tx/changed-entity"} (:attribute %))
                                 (journal J0 {:entities ["m"] :records [(rec "assert" later)]}))]
                 (vec (concat [later] own (map #(assoc % :id (str "x-" (:id %))) old)))) {}]
     "refused (RT2R3-N1): a retirement sent with another account's entity, the journal naming that entity"
     [:refused (let [gone (assoc O :entity_id "acct/v9/subject/victim" :retracted_at 1000.0 :retracted_position 2 :retract_tx_id J1)]
                 (vec (concat [gone K] (journal J1 {:entities ["e2" "acct/v9/subject/victim"] :records [(rec "assert" K)]}))))
      {"row-O" O}]
     "stored (RT2R3-N1 control): the same retirement sent with its own entity, the journal naming it"
     [:stored (vec (concat [(assoc O :retracted_at 1000.0 :retracted_position 2 :retract_tx_id J1) K]
                           (journal J1 {:entities ["e2" "e1"] :records [(rec "assert" K)]}))) {"row-O" O}]}))

(deftest the-third-review-at-the-rule
  (doseq [[label [expected rows older]] (sort r3-shapes)]
    (let [got (at-rule rows older)
          r (line {:case (str "at the rule: " label) :expected expected :got (if (= :stored got) "stored" (vec (rest got)))})]
      (if (= :stored expected)
        (is (= :stored got) label)
        (is (and (vector? got) (= 400 (second got))) label)))))

(defn- r3 [sym] @(ns-resolve 'rt2r3-attack3 sym))
(defn- irregular? [conn]
  (let [db (d/db conn)] (boolean (:triplex.scope/feed-irregular (d/entity db (:e (first (d/datoms db :aevt :triplex.scope/key))))))))

(deftest the-third-review-through-the-route
  ;; the server's record clock (the conditions do not depend on the clock; the review's file runs both clocks for
  ;; the born-retired shape, and a second save under the client's clock would need later record times)
  (doseq [form ["compact" "rows"]]
    (let [post (fn [name in] ((r3 'post) name in form))
          tag (str " (" form ")")]
      ;; RT2R3-3: a later save writes a record and a changed-entity row into an earlier save's journal entity
      (reference/in-scope
        (fn [name conn]
          (let [E (str "acct/rt2/subject/h" (swap! counter inc)) M (str "acct/rt2/subject/h" (swap! counter inc))
                first-save ((r3 'frame) conn {:facts [{:owner E :field ":a/f0" :type :string :value "first"}]})
                first-reply (post name first-save)
                later ((r3 'frame) conn {:facts [{:owner M :field ":a/f0" :type :string :value "later"}]})
                old-tx ((r3 'journal-of) first-save)
                bad ((r3 'edit-rows) later #(or ((r3 'change?) %) ((r3 'changed?) %)) #(assoc % :entity_id old-tx))
                reply (post name bad)
                after ((r3 'frame) conn {:facts [{:owner M :field ":a/f1" :type :string :value "after"}]})
                after-reply (post name after)
                r (line {:case (str "RT2R3-3: a later save writes into an earlier save's journal entity" tag)
                         :first (outcome first-reply) :save (outcome reply) :rowsM (stored-rows conn M) :irregular (irregular? conn)
                         :after (outcome after-reply) :historyE ((r3 'history) conn name E) :historyM ((r3 'history) conn name M)
                         :feedE ((r3 'feed-naming) name E)})]
            (is (= 200 (first (:first r))) [tag "RT2R3-3: the earlier save is stored"])
            (is (= 400 (first (:save r))) [tag "RT2R3-3: refused"])
            ;; (the outcome keeps the message's first 100 characters)
            (is (str/includes? (str (nth (:save r) 2)) "a journal row belongs to a journal this save") [tag "RT2R3-3: the typed message"])
            (is (false? (:irregular r)) [tag "RT2R3-3: the feed is not marked irregular"])
            (is (= 200 (first (:after r))) [tag "RT2R3-3: the next save is stored"])
            (is (= 1 (:rowsM r)) [tag "RT2R3-3: nothing of the refused save stored (M holds the next save's row only)"])
            (is (vector? (:historyE r)) [tag "RT2R3-3: E's history still answers"])
            (is (not= :declined (first (:feedE r))) [tag "RT2R3-3: the feed still answers"]))))
      ;; RT2R3-2: the first journal's assert record moved to the second journal
      (reference/in-scope
        (fn [name conn]
          (let [E (str "acct/rt2/subject/k" (swap! counter inc)) M (str "acct/rt2/subject/k" (swap! counter inc))
                A ((r3 'frame) conn {:facts [{:owner E :field ":a/f0" :type :string :value "v"}]})
                B ((r3 'frame) conn {:facts [{:owner M :field ":a/f0" :type :string :value "w"}] :no-command true})
                in ((r3 'nested) A B) txA ((r3 'journal-of) A) txB ((r3 'journal-of) B)
                bad (-> in
                        ((r3 'drop-rows) #(and ((r3 'changed?) %) (= txA (:entity_id %)) (= E (:value_string %))))
                        ((r3 'edit-rows) #(and ((r3 'change?) %) (= txA (:entity_id %))) #(assoc % :entity_id txB :tx_id txB :recorded_position 2))
                        ((r3 'add-rows) [((r3 'journal-row) in txB ":_tx/changed-entity" {:value_type "ref" :value_string E :recorded_position 2})]))
                reply (post name bad)
                r (line {:case (str "RT2R3-2: a record sits in another journal than its transaction's" tag) :save (outcome reply)
                         :rowsE (stored-rows conn E)})]
            (is (= 400 (first (:save r))) [tag "RT2R3-2: refused"])
            (is (zero? (:rowsE r)) [tag "RT2R3-2: nothing stored"]))))
      ;; RT2R3-5: a row born retired across two journals (the first asserts it, the second retires it): stored, and read
      ;; back retired; E's history lists both journals
      (reference/in-scope
        (fn [name conn]
          (let [E (str "acct/rt2/subject/b" (swap! counter inc))
                A ((r3 'frame) conn {:facts [{:owner E :field ":a/f0" :type :string :value "born"}]})
                id ((r3 'fact-id) A E ":a/f0")
                B ((r3 'frame) conn {:retires [{:owner E :field ":a/f0" :pred {:id id :value "born" :type :string}}]
                                     :facts [{:owner E :field ":a/f1" :type :string :value "after"}] :no-command true})
                reply (post name ((r3 'nested) A B))
                r (line {:case (str "control: a row born retired across two journals" tag) :save (outcome reply)
                         :read ((r3 'read-rows) name E) :history ((r3 'history) conn name E)})]
            (is (= 200 (first (:save r))) [tag "born retired across two journals: stored"])
            (is (= 2 (count (:history r))) [tag "born retired across two journals: E's history lists both journals"])))))))

(deftest the-journal-audit-reports-each-kind
  ;; One planted journal per kind (written directly, no gateway), each otherwise whole, so each kind is reported once and
  ;; only by its own rule; and one whole journal that is reported by none.
  (reference/in-scope
    (fn [name conn]
      (let [row (fn [id E attr v tx] {:id id :entity_id E :attribute attr :value_type "string" :value_string v
                                      :recorded_at 1.0 :recorded_position 1 :valid_from 1.0 :schema_version 1 :tx_id tx})
            j (fn [id tx attr m] (merge {:id id :entity_id tx :entity_type "_Transaction" :attribute attr :recorded_at 1.0
                                         :recorded_position 1 :valid_from 1.0 :schema_version 1 :tx_id tx} m))
            change (fn [id tx c] (j id tx ":_tx/change" {:value_type "json" :value_json (json/write-str c)}))
            changed (fn [id tx E] (j id tx ":_tx/changed-entity" {:value_type "ref" :value_string E}))
            record (fn [r] {"op" "assert" "tripleId" (:id r) "entityId" (:entity_id r) "attribute" (:attribute r)
                            "value" {"type" "string" "value" (:value_string r)} "validFrom" 1.0 "recordedAt" 1.0 "assertionTxId" (:tx_id r)})
            kind (fn [k]
                   (let [tx (str "_tx/plant-" k) E (str "acct/pa/subject/" k) secret? (= k "sealed")
                         r (row (str "plant-" k) E (if secret? ":p/secret" ":a/f0") (if secret? (audit/token (str "plant-" k)) "v") tx)
                         c (record r)
                         facts [r] records [(change (str "j-" k) tx c)] entities [(changed (str "e-" k) tx E)]]
                     (case k
                       "keys" {:facts facts :journal (into [(change (str "j-" k) tx (assoc c "note" "a copy"))] entities) :flag (str "j-" k)}
                       "target" {:facts facts :journal (into (conj records (change (str "j-" k "2") tx (assoc c "tripleId" "TRIPLE-NONE"))) entities) :flag (str "j-" k "2")}
                       "value" {:facts facts :journal (into [(change (str "j-" k) tx (assoc-in c ["value" "value"] "another value"))] entities) :flag (str "j-" k)}
                       "sealed" {:facts facts :journal (into [(change (str "j-" k) tx (assoc c "value" {"type" "string" "value" "plain"}))] entities) :flag (str "j-" k)}
                       "fields" {:facts facts :journal (into [(change (str "j-" k) tx (assoc c "assertionTxId" "another"))] entities) :flag (str "j-" k)}
                       "changed-entity" {:facts facts :journal (into records (conj entities (changed (str "e-" k "2") tx "acct/v9/subject/victim"))) :flag (str "e-" k "2")}
                       ;; [third pass] a change recorded twice (a row with no record is the SDK's unjournaled write)
                       "count" {:facts facts :journal (into (conj records (change (str "j-" k "2") tx c)) entities) :flag (str "assert plant-" k)}
                       "whole" {:facts facts :journal (into records entities)})))
            kinds ["keys" "target" "value" "sealed" "fields" "changed-entity" "count"]
            options {:protected #{":p/secret"} :sealed true}
            before (audit/audit (d/db conn) options)
            plants (into {} (for [k (conj kinds "whole")] [k (kind k)]))
            _ @(d/transact conn (vec (apply concat
                                            (for [[k {:keys [facts journal]}] plants
                                                  :let [E (str "acct/pa/subject/" k) tx (str "_tx/plant-" k)]]
                                              (concat [{:db/id (str "e" k) :triplex.entity/id E} {:db/id (str "t" k) :triplex.entity/id tx}]
                                                      (for [r facts] [:db/add (str "e" k) :triplex.entity/row (selftest/row-text r)])
                                                      (for [r journal] [:db/add (str "t" k) :triplex.entity/row (selftest/row-text r)]))))))
            db (d/db conn)
            after (audit/audit db options)
            r (line {:case "the journal audit: one planted journal of each kind" :before (select-keys before [:records :disagreeing])
                     :after after})]
        (is (zero? (:disagreeing before)))
        (is (= (count kinds) (:disagreeing after)) "each planted kind disagrees once; the whole journal not at all")
        (is (= (zipmap kinds (repeat 1)) (:byRule after)) "each kind reported once, and only its own rule")
        (doseq [k kinds] (is (= [(get-in plants [k :flag])] (get-in after [:examples k])) k))
        (is (= (:basisT after) (:basisTAfter after) (d/basis-t (d/db conn))) "the audit wrote nothing")))))

(defn main []
  (let [res (clojure.test/run-tests 'rt2-journal-gate)]
    (println "DX-RT2_RESULT" (json/write-str {:test (:test res) :pass (:pass res) :fail (:fail res) :error (:error res) :cases (count @results)
                                             :settings (into (sorted-map) (filter (fn [[k]] (str/starts-with? k "TX2_")) (System/getenv)))}))
    (shutdown-agents)
    (System/exit (if (zero? (+ (:fail res) (:error res))) 0 1))))
