(ns rt1-neighbours
  "[DX-RT1] The row-text check's neighbour cases (beside the review's s5/rawtext6.clj): every wire form a client's raw
  row text reaches the store by, with a text that disagrees with its row in the header (valid times, reference region),
  the position frame or a column; each must be refused 400 with nothing stored, and each form's consistent control must
  be stored and read back. After every case the read-only audit (rt1/audit.clj) runs on that toy database and must
  find 0 disagreeing rows; a last case plants one disagreeing row of each kind directly (no gateway) and the audit
  must report each, and only it, without writing. One DX-RT1_CASE line per case. Run by rt1/run.sh."
  (:require [clojure.data.json :as json] [clojure.string :as str] [clojure.test :refer [deftest is]]
            [datomic.api :as d] [triplex.gateway.storage :as storage] [triplex.gateway.main :as main]
            [s5-fuzz :as fz] [wide-gate :as wide] [wfix1-regression :as reference] [rt1-audit :as audit])
  (:import [java.util UUID]))

(def counter (atom 71000000))
(def results (atom []))
(defn- block [] (assoc (wide/identity-block :wide (swap! counter inc)) :kind :wide))
(defn- head [conn] (storage/head-position (d/db conn)))
(defn- op [] (str "op-rt1-" (swap! counter inc)))
(defn- save [conn facts] (second (fz/input-of {:seed 0 :counter counter} {:operation (op) :block (block) :source (head conn) :retires [] :facts facts})))
(defn- line [m] (swap! results conj m) (println "DX-RT1_CASE" (json/write-str m)) m)

;; ---------------------------------------------------------------- text surgery (the review's, plus valid times)
(defn- id-end ^long [^String text] (+ 5 (Integer/parseInt text 1 5 16)))
(defn- json-start ^long [^String text]
  (let [p (+ (id-end text) 32) ref-len (Integer/parseInt text (int p) (int (+ p 4)) 16)] (+ p 4 ref-len 1)))
(defn- columns [^String text] (json/read-str (subs text (json-start text))))
(defn- retext [^String text f] (let [s (json-start text)] (str (subs text 0 s) (json/write-str (f (json/read-str (subs text s)))))))
(defn- set-ref-region [^String text ^String ref]
  (let [p (+ (id-end text) 32) size (Integer/parseInt text (int p) (int (+ p 4)) 16)]
    (str (subs text 0 p) (format "%04x" (count ref)) ref (subs text (+ p 4 size)))))
(defn- bits16 [x] (format "%016x" (Double/doubleToRawLongBits (double x))))
(defn- set-valid-from [^String text x] (let [s (id-end text)] (str (subs text 0 s) (bits16 x) (subs text (+ s 16)))))
(defn- set-valid-to [^String text to] (let [s (+ 16 (id-end text))] (str (subs text 0 s) (if to (bits16 to) "----------------") (subs text (+ s 16)))))
(defn- spaced-body [^String text] (let [s (json-start text)] (str (subs text 0 s) "[ " (subs text (inc s)))))
(defn- business-id [input owner field]
  (some (fn [id] (let [c (columns (get-in input ["rowTexts" id]))] (when (and (= owner (nth c 2)) (= field (nth c 3))) id)))
        (get input "newIds")))

;; ---------------------------------------------------------------- the wire forms
(defn- compact [input] (assoc input "rowMode" "texts" "rowOrder" (vec (get input "newIds")) "rows" []))
(defn- ordered [input]
  (-> input (dissoc "newIds") (assoc "rowMode" "texts" "rowOrder" "assertions-first-v1" "rows" []
                                    "rowTexts" (mapv #(get-in input ["rowTexts" %]) (get input "newIds")))))
(defn- fresh [input]
  (-> input (dissoc "rows" "newIds" "rowTexts" "rowOrder") (assoc "rowMode" "texts" "freshTexts" (mapv #(get-in input ["rowTexts" %]) (get input "newIds")))))
(def forms {"rows" identity "compact" compact "ordered" ordered "fresh" fresh})

(defn- read-rows [name entity]
  (let [r (reference/route name "v1" "read" {"entityIds" [entity] "basis" {"validAt" 5.0}})]
    [(:status r) (vec (for [row (get-in r [:body "rows"])] [(get-in row ["attribute" "v"]) (get-in row ["value_string" "v"])]))]))
(defn- stored-rows [conn entity]
  (let [db (d/db conn) e (d/entid db [:triplex.entity/id entity])] (if e (count (seq (d/datoms db :eavt e :triplex.entity/row))) 0)))
(defn- audited [name conn] (audit/audit (d/db conn) {:name name}))

(defn- in-layout [layout f]
  (let [key (json/write-str ["triplex-scope-v1" "test" "rt1-neighbours" (str (UUID/randomUUID)) 0])]
    (with-redefs [main/uri-template "datomic:mem://{db}"]
      (let [name (:db (main/create-scope! nil key layout true true)) conn (main/connection (main/db-uri name))]
        (try (f name conn) (finally (main/delete-scope! nil key)))))))

;; One case: a save of one fact in `form`, its text changed by `change` (nil: the control), in a scope of `layout`.
(defn- run-case [layout form label change & [{:keys [type value] :or {type :string value "the checked value"}}]]
  (in-layout layout
    (fn [name conn]
      (when (= type :ref) (reference/send name (save conn [{:owner value :field ":a/f0" :type :string :value "seed" :pred nil}])))
      (let [S (str "acct/rt1/subject/s" (swap! counter inc))
            input (save conn [{:owner S :field ":a/f0" :type type :value value :pred nil}])
            id (business-id input S ":a/f0")
            input (cond-> input change (update-in ["rowTexts" id] change))
            reply (reference/send name ((forms form) input))
            report (audited name conn)
            r (line {:case label :layout layout :form form :control (nil? change)
                     :save (reference/outcome reply) :message (get-in reply [:body "message"])
                     :storedRows (stored-rows conn S) :read (read-rows name S)
                     :audit (select-keys report [:rows :disagreeing :byRule])})]
        (if change
          (do (is (= 400 (first (:save r))) [layout form label "refused 400"])
              (is (zero? (:storedRows r)) [layout form label "nothing stored"]))
          (do (is (= 200 (first (:save r))) [layout form label "the control is stored"])
              (is (= 1 (:storedRows r)) [layout form label "the control's row is stored"])))
        (is (zero? (:disagreeing report)) [layout form label "the audit finds 0 disagreeing rows"])))))

(deftest every-form-every-part
  (doseq [form ["rows" "compact" "ordered" "fresh"]]
    (run-case "lean" form "control" nil)
    (run-case "lean" form "control, a reference" nil {:type :ref :value "acct/rt1/subject/target"})
    (run-case "lean" form "valid_from's characters are another time" #(set-valid-from % 99.0))
    (run-case "lean" form "valid_to's characters name an end the row does not have" #(set-valid-to % 1.0e15))
    (run-case "lean" form "the reference region is not the value (same length)" #(set-ref-region % "acct/rt1/subject/other0")
              {:type :ref :value "acct/rt1/subject/target"})
    (run-case "lean" form "a non-reference row carries a reference region" #(set-ref-region % "acct/rt1/subject/x"))
    (run-case "lean" form "the body does not start at the position frame (a space)" spaced-body))
  ;; rows mode only: a column differs (the review's R6-1 covers value, attribute and account; these are the others)
  (doseq [[label change] [["valid_from in the body" (fn [t] (retext t #(assoc % 11 99.0)))]
                          ["recorded_at" (fn [t] (retext t #(assoc % 10 1.0)))]
                          ["entity_id" (fn [t] (retext t #(assoc % 2 "acct/other/subject/z")))]
                          ["value_type" (fn [t] (retext t #(assoc % 4 "json")))]
                          ["tx_id" (fn [t] (retext t #(assoc % 16 "_tx/another")))]
                          ["created_by" (fn [t] (retext t #(assoc % 13 "someone")))]
                          ["schema_version" (fn [t] (retext t #(assoc % 15 2)))]
                          ["the position in the body" (fn [t] (retext t #(assoc % 0 "0000000000000999")))]
                          ["a body that is not JSON" (fn [t] (str (subs t 0 (json-start t)) "[\"0000000000000001\", oops"))]]]
    (run-case "lean" "rows" (str "rows mode: " label) change))
  ;; the legacy layout stores fact datoms from the row and the text beside them
  (run-case "legacy" "rows" "legacy layout: control" nil)
  (run-case "legacy" "rows" "legacy layout: the value differs" (fn [t] (retext t #(assoc % 5 "the stored value"))))
  (run-case "legacy" "rows" "legacy layout: the reference region" #(set-ref-region % "acct/rt1/subject/other0")
            {:type :ref :value "acct/rt1/subject/target"}))

(deftest a-staged-read
  ;; A read that stages a save (`staged`, held snapshot) runs the same preparation (storage/tx-data) on a speculative
  ;; database: a staged text that disagrees with its row is refused, and the answer never shows the text's value.
  (in-layout "lean"
    (fn [name conn]
      (let [S (str "acct/rt1/subject/st" (swap! counter inc))
            input (save conn [{:owner S :field ":a/f0" :type :string :value "the checked value" :pred nil}])
            id (business-id input S ":a/f0")
            bad (update-in input ["rowTexts" id] (fn [t] (retext t #(assoc % 5 "the staged text's value"))))
            handle (get-in (reference/route name "v1" "snapshot" {}) [:body "handle"])
            read (fn [staged] (reference/route name "v1" "read" {"handle" handle "staged" staged "entityIds" [S] "basis" {"validAt" 5.0}}))
            good (read input) wrong (read bad)
            r (line {:case "a staged read" :control [(:status good) (count (get-in good [:body "rows"]))]
                     :disagreeing [(:status wrong) (get-in wrong [:body "code"])]
                     :showsTheTextsValue (str/includes? (json/write-str (:body wrong)) "the staged text's value")})]
        (is (= 200 (first (:control r))))
        (is (= 400 (first (:disagreeing r))))
        (is (false? (:showsTheTextsValue r)))))))

(defn- stored-texts-containing [conn ^String needle]
  (let [db (d/db conn)]
    (count (for [a [:triplex.entity/row :triplex.entity/retired] :when (d/entid db a)
                 x (d/datoms db :aevt a) :when (and (string? (:v x)) (str/includes? (:v x) needle))] x))))

(deftest report-only-a-change-record-naming-another-attribute
  ;; [Report only: an open neighbour, not asserted] Under a sealed declaration, envelope/protect seals a journal change
  ;; record's value only when the record's own "attribute" is protected. A client whose row and text agree (so the
  ;; row-text check passes) but whose change record names the protected row's tripleId under another attribute stores
  ;; the plain value in the journal. The SDK writes the row's own attribute there.
  (with-redefs-fn {(requiring-resolve 'triplex.gateway.envelope/wrapping-key) (delay (byte-array 32 (byte 7)))}
    (fn []
      (in-layout "lean"
        (fn [name conn]
          (let [declared (reference/route name "v1" "protection" {"attributes" [":p/secret"] "sealed" true})
                S (str "acct/rt1/subject/j" (swap! counter inc)) secret (str "plain-secret-" (swap! counter inc))
                input (save conn [{:owner S :field ":p/secret" :type :string :value secret :pred nil}])
                ids (get input "newIds")
                change-id (some (fn [id] (let [c (columns (get-in input ["rowTexts" id]))]
                                           (when (and (= ":_tx/change" (nth c 3)) (str/includes? (str (nth c 9)) secret)) id))) ids)
                rename (fn [^String json-text] (json/write-str (assoc (json/read-str json-text) "attribute" ":a/f0")))
                input (-> input
                          (update-in ["rowTexts" change-id] (fn [t] (retext t #(update % 9 rename))))
                          (update "rows" (fn [rows] (mapv (fn [r] (if (= change-id (get-in r ["id" "v"])) (update-in r ["value_json" "v"] rename) r)) rows))))
                reply (reference/send name input)]
            (line {:case "report only: a change record names the protected row under another attribute (sealed)"
                   :declared (:status declared) :save (reference/outcome reply)
                   :plainCopiesInStore (stored-texts-containing conn secret)
                   :audit (select-keys (audited name conn) [:rows :disagreeing :byRule])})))))))

;; ---------------------------------------------------------------- the audit: planted rows of each kind
(defn- text [row]
  (let [id (:id row) ref (if (= "ref" (:value_type row)) (:value_string row) "")]
    (str "2" (format "%04x" (count id)) id (bits16 (:valid_from row)) (if-let [to (:valid_to row)] (bits16 to) "----------------")
         (format "%04x" (count ref)) ref "-"
         (json/write-str (mapv (fn [c] (let [v (get row c)] (if (= c :recorded_position) (format "%016d" v) v)))
                               [:recorded_position :id :entity_id :attribute :value_type :value_string :value_number :value_boolean
                                :value_datetime :value_json :recorded_at :valid_from :valid_to :created_by :entity_type :schema_version :tx_id])))))

(deftest the-audit-reports-each-kind-and-writes-nothing
  ;; [DX-RT1 review] ten kinds since R1-4 (marker, body)
  (in-layout "lean"
    (fn [name conn]
      (let [E "acct/pa/subject/plant" Y "acct/pa/subject/y" base {:entity_id E :attribute ":a/f0" :value_type "string" :value_string "v"
                                                                 :recorded_at 1.0 :recorded_position 1 :valid_from 1.0 :schema_version 1}
            good (text (assoc base :id "plant-good"))
            planted {"decodes" (str (subs good 0 (json-start good)) "[\"0000000000000001\", oops")
                     "prefix-id" (str/replace (text (assoc base :id "plant-pa")) #"\"plant-pa\"" "\"plant-pb\"")
                     "entity" (text (assoc base :id "plant-en" :entity_id "acct/pa/subject/someone-else"))
                     "reference" (set-ref-region (text (assoc base :id "plant-rf" :value_type "ref" :value_string Y)) "acct/pa/subject/z")
                     "valid-times" (set-valid-from (text (assoc base :id "plant-vt")) 2.0)
                     "position" (spaced-body (text (assoc base :id "plant-po")))
                     "sealed" (text (assoc base :id "plant-se" :attribute ":p/secret" :value_string "plain"))
                     "account" (text (assoc base :id "plant-ac" :attribute ":subject/account" :value_string "another-account"))
                     ;; [review R1-4] the two rules added for R1-2
                     "marker" (let [t (text (assoc base :id "plant-mk"))] (str (subs t 0 (dec (json-start t))) "P" (subs t (json-start t))))
                     "body" (let [t (text (assoc base :id "plant-bd"))] (str (subs t 0 (dec (count t))) ",\"an 18th column\"]"))}
            options {:protected #{":p/secret"} :sealed true}
            before (audit/audit (d/db conn) options)
            _ @(d/transact conn (into [{:db/id "e" :triplex.entity/id E :triplex.entity/row good} {:db/id "y" :triplex.entity/id Y}]
                                      (for [t (vals planted)] [:db/add "e" :triplex.entity/row t])))
            db (d/db conn)
            after (audit/audit db options)
            limited (audit/audit db (assoc options :attributes #{":p/secret" ":subject/account"}))
            r (line {:case "the audit: one planted row of each kind" :before (select-keys before [:rows :disagreeing])
                     :after (dissoc after :millis) :limitedToTwoAttributes (select-keys limited [:rows :skipped :disagreeing :byRule])})]
        (is (zero? (:disagreeing before)))
        (is (= (count planted) (:disagreeing after)) "each planted row disagrees")
        (is (= (zipmap (keys planted) (repeat 1)) (:byRule after)) "each kind reported once, and only its own rule")
        (doseq [[k t] planted] (is (= [(subs t 5 (id-end t))] (get-in after [:examples k])) k))
        (is (= (:basisT after) (:basisTAfter after) (d/basis-t (d/db conn))) "the audit wrote nothing")
        (is (= {"sealed" 1 "account" 1} (:byRule limited)) "limited by attribute")))))

(defn main []
  (let [res (clojure.test/run-tests 'rt1-neighbours)]
    (println "DX-RT1_NEIGHBOURS" (json/write-str {:test (:test res) :pass (:pass res) :fail (:fail res) :error (:error res) :cases (count @results)
                                                 :settings (into (sorted-map) (filter (fn [[k]] (str/starts-with? k "TX2_")) (System/getenv)))}))
    (shutdown-agents)
    (System/exit (if (zero? (+ (:fail res) (:error res))) 0 1))))
