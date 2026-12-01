(ns rt1r-attack
  "[DX-RT1 review] Attacks on the row-text check (rt1, 09e7724ac): what a stored text may still carry beyond the checked
  row (bytes after its JSON array, columns past 17, the marker character, number and string spellings), with and
  without the commit function's own rewrite of the body (assignRecordTime); a text valid for another row of the same
  request; journal change records and changed-entity rows against the facts they describe (the builder's 8b, and the
  same shape elsewhere); and two first saves at once against the lazily loaded check. Reviewer's tests: no gateway
  code changes. One RT1R_CASE line per case. Loaded after wfix1/regression.clj, w2/wide_gate.clj and s5/fuzz.clj."
  (:require [clojure.data.json :as json] [clojure.string :as str] [clojure.test :refer [deftest is]]
            [datomic.api :as d] [triplex.gateway.storage :as storage] [triplex.gateway.main :as main]
            [triplex.gateway.selftest :as selftest] [triplex.gateway.lean :as lean]
            [s5-fuzz :as fz] [wide-gate :as wide] [wfix1-regression :as reference])
  (:import [java.io ByteArrayInputStream] [java.nio.charset StandardCharsets] [java.util.concurrent CountDownLatch]))

(def only (some-> (System/getenv "RT1R_ONLY") (str/split #",") set))
(defn- run? [k] (or (nil? only) (contains? only k)))
(def counter (atom 81000000))
(defn- block [] (assoc (wide/identity-block :wide (swap! counter inc)) :kind :wide))
(defn- head [conn] (storage/head-position (d/db conn)))
(defn- op [] (str "op-rt1r-" (swap! counter inc)))
(defn- save [conn facts] (second (fz/input-of {:seed 0 :counter counter} {:operation (op) :block (block) :source (head conn) :retires [] :facts facts})))
(defn- line [m] (println "RT1R_CASE" (json/write-str m)) m)
(defn- outcome [reply] [(:status reply) (get-in reply [:body "code"]) (some-> (get-in reply [:body "message"]) (subs 0 (min 90 (count (get-in reply [:body "message"])))))])

;; ---------------------------------------------------------------- text surgery
(defn- id-end ^long [^String text] (+ 5 (Integer/parseInt text 1 5 16)))
(defn- marker-at ^long [^String text]
  (let [p (+ (id-end text) 32) ref-len (Integer/parseInt text (int p) (int (+ p 4)) 16)] (+ p 4 ref-len)))
(defn- json-start ^long [^String text] (inc (marker-at text)))
(defn- columns [^String text] (json/read-str (subs text (json-start text))))
(defn- business-id [input owner field]
  (some (fn [id] (let [c (columns (get-in input ["rowTexts" id]))] (when (and (= owner (nth c 2)) (= field (nth c 3))) id)))
        (get input "newIds")))
(defn- raw-column
  "The text with column `i` of its body written as the raw JSON token `token` (the other columns as JSON writes them)."
  [^String t i ^String token]
  (let [s (json-start t) cols (columns t)]
    (str (subs t 0 s) "[" (str/join "," (map-indexed (fn [k v] (if (= k i) token (json/write-str v))) cols)) "]")))

;; the wire forms (saves of new facts only: no retired rows)
(defn- compact [input] (assoc input "rowMode" "texts" "rowOrder" (vec (get input "newIds")) "rows" []))
(defn- fresh [input] (-> input (dissoc "rows" "newIds" "rowTexts" "rowOrder")
                         (assoc "rowMode" "texts" "freshTexts" (mapv #(get-in input ["rowTexts" %]) (get input "newIds")))))
(defn- ordered [input] (-> input (dissoc "newIds")
                           (assoc "rowMode" "texts" "rowOrder" "assertions-first-v1" "rows" []
                                  "rowTexts" (mapv #(get-in input ["rowTexts" %]) (get input "newIds")))))
(def forms {"rows" identity "compact" compact "fresh" fresh "ordered" ordered})

;; rewrite decoded rows consistently (row and text), as a client that writes both would
(defn- rewrite-rows [input pred f]
  (let [rows (mapv storage/decode-row (get input "rows"))
        rows (mapv (fn [r] (if (pred r) (f r) r)) rows)]
    (assoc input "rows" (mapv storage/wire-row rows)
                 "rowTexts" (into {} (for [r rows :when (some #{(:id r)} (get input "newIds"))] [(:id r) (selftest/row-text r)])))))

;; ---------------------------------------------------------------- reads
(defn- raw [method uri body]
  (let [{:keys [status body]} (main/route-handler {:request-method method :uri uri
                                                   :body (when body (ByteArrayInputStream. (.getBytes ^String body StandardCharsets/UTF_8)))})]
    [status (cond (nil? body) "" (string? body) body :else (String. ^bytes body StandardCharsets/UTF_8))]))
(defn- parses? [^String text] (try (json/read-str text) true (catch Exception _ false)))
(defn- read-rows [name entity]
  (let [r (reference/route name "v1" "read" {"entityIds" [entity] "basis" {"validAt" 5.0}})]
    {:status (:status r) :rows (vec (for [row (get-in r [:body "rows"]) :when (nil? (get-in row ["retracted_at" "v"]))]
                                      [(get-in row ["attribute" "v"]) (or (get-in row ["value_string" "v"]) (get-in row ["value_number" "v"]))]))}))
(defn- reach [name root extra]
  (let [[status text] (raw :post (str "/v2/db/" name "/reach") (json/write-str (merge {"root" root "basis" {"validAt" 5.0}} extra)))]
    {:status status :parses (parses? text) :victim (str/includes? text "acct/v7/") :fabricated (str/includes? text "injected-by-text")
     :length (count text)}))
(defn- feed [name]
  (let [[status text] (raw :post (str "/v2/db/" name "/transactions") (json/write-str {"after" 0 "limit" 1000}))]
    {:status status :parses (parses? text) :text text}))
(defn- stored-text [conn id]
  (let [db (d/db conn)]
    (some (fn [x] (when (and (string? (:v x)) (str/starts-with? (:v x) (str "2" (format "%04x" (count id)) id))) (:v x)))
          (d/datoms db :aevt :triplex.entity/row))))
(defn- stored-containing [conn ^String needle]
  (let [db (d/db conn)]
    (count (for [a [:triplex.entity/row :triplex.entity/retired] :when (d/entid db a)
                 x (d/datoms db :aevt a) :when (and (string? (:v x)) (str/includes? (:v x) needle))] x))))

;; ---------------------------------------------------------------- 1. what a text may still carry

(def fabricated-row
  (str ",[\"0000000000000001\",\"FAKEROW-1\",\"acct/v7/subject/victim\",\":a/f0\",\"string\",\"injected-by-text\","
       "null,null,null,null,1000.0,0.0,null,null,\"subject\",1,\"_tx/fake\"]"))
(def tails
  {"bytes after the array (not JSON)" (fn [^String t] (str t " x"))
   "a fabricated row after the array" (fn [^String t] (str t fabricated-row))
   "an 18th column" (fn [^String t] (let [s (json-start t)] (str (subs t 0 s) (json/write-str (conj (columns t) "extra")))))
   "the marker character is a quote" (fn [^String t] (let [m (marker-at t)] (str (subs t 0 m) "\"" (subs t (inc m)))))})

(deftest what-a-text-may-still-carry
  (when (run? "tails")
    (doseq [[form-label form] (sort forms) [tail-label tail] (sort tails) server-clock [true false]]
      (reference/in-scope
        (fn [name conn]
          (let [E (str "acct/a7/subject/e" (swap! counter inc))
                input (save conn [{:owner E :field ":a/f0" :type :string :value "the checked value" :pred nil}])
                id (business-id input E ":a/f0")
                input (cond-> (update-in input ["rowTexts" id] tail) (not server-clock) (assoc "assignRecordTime" false))
                reply (reference/send name (form input))
                stored (stored-text conn id)
                r {:case "a text that carries more than its row" :form form-label :tail tail-label :serverClock server-clock
                   :save (outcome reply)
                   :storedKeepsTail (when stored (boolean (or (str/ends-with? stored " x") (str/includes? stored "injected-by-text")
                                                              (str/includes? stored "\"extra\"") (= \" (.charAt ^String stored (marker-at stored))))))
                   :read (read-rows name E) :reach (reach name E {}) :reachRowPage (reach name E {"rowPage" true})
                   :feed (dissoc (let [f (feed name)] (assoc f :fabricated (str/includes? (:text f) "injected-by-text"))) :text)}]
            (line r)
            (is (not (:fabricated (:reach r))) [form-label tail-label server-clock "no reach answer may carry a row the store does not hold"])
            (is (not (:fabricated (:reachRowPage r))) [form-label tail-label server-clock "nor a row page"])
            (is (:parses (:reach r)) [form-label tail-label server-clock "a reach answer must stay JSON"])))))))

;; ---------------------------------------------------------------- 2. spellings

(deftest spellings
  (when (run? "spellings")
    (doseq [[label row-value token] [["a long integer beside its double" 9007199254740992.0 "9007199254740993"]
                                     ["1.50 beside 1.5" 1.5 "1.50"]
                                     ["15e-1 beside 1.5" 1.5 "15e-1"]
                                     ["0 beside -0" -0.0 "0"]
                                     ["-0.0 beside -0" -0.0 "-0.0"]
                                     ["\"-0\" beside 0" 0.0 "\"-0\""]]
            :let [text-edit (fn [t] (raw-column t 6 token))]
            [form-label form] [["rows" identity] ["compact" compact]]]
      (reference/in-scope
        (fn [name conn]
          (let [E (str "acct/a7/subject/n" (swap! counter inc))
                input (save conn [{:owner E :field ":a/n" :type :number :value row-value :pred nil}])
                id (business-id input E ":a/n")
                before (get-in input ["rowTexts" id])
                input (update-in input ["rowTexts" id] text-edit)
                changed (not= before (get-in input ["rowTexts" id]))
                reply (reference/send name (form input))
                r {:case "a number spelled another way" :spelling label :form form-label :textChanged changed :save (outcome reply)
                   :stored (some-> (stored-text conn id) (#(subs % (json-start %))) (#(subs % 0 (min 140 (count %)))))
                   :read (read-rows name E)}]
            (line r))))))
  (when (run? "spellings")
    (doseq [[form-label form] [["rows" identity] ["compact" compact]]]
      (reference/in-scope
        (fn [name conn]
          (let [E (str "acct/a7/subject/u" (swap! counter inc))
                input (save conn [{:owner E :field ":a/s" :type :string :value "ABC" :pred nil}])
                id (business-id input E ":a/s")
                input (update-in input ["rowTexts" id] #(str/replace % "\"ABC\"" "\"\\u0041B\\u0043\""))
                reply (reference/send name (form input))]
            (line {:case "a string spelled with escapes" :form form-label :save (outcome reply) :read (read-rows name E)})))))))

;; ---------------------------------------------------------------- 3. another row's text; a duplicate row

(deftest another-rows-text
  (when (run? "other")
    (reference/in-scope
      (fn [name conn]
        (let [E (str "acct/a7/subject/o" (swap! counter inc))
              input (save conn [{:owner E :field ":a/f0" :type :string :value "zero" :pred nil}
                                {:owner E :field ":a/f1" :type :string :value "one" :pred nil}])
              a (business-id input E ":a/f0") b (business-id input E ":a/f1")
              swapped (-> input (assoc-in ["rowTexts" a] (get-in input ["rowTexts" b])) (assoc-in ["rowTexts" b] (get-in input ["rowTexts" a])))
              dup (let [rows (get input "rows") w (first (filter #(= a (get-in % ["id" "v"])) rows))]
                    (assoc input "rows" (conj (vec rows) (assoc w "value_string" {"t" "string" "v" "a second row with the same ID"}))))]
          (line {:case "two rows' texts swapped" :save (outcome (reference/send name swapped))})
          (line {:case "a second row with the same ID and another value" :save (outcome (reference/send name dup)) :read (read-rows name E)})
          (is (not= 200 (:status (reference/send name (assoc swapped "operationId" (op)))))))))))

;; ---------------------------------------------------------------- 4. journal records against the facts they describe

(defn- change-of [r] (json/read-str (:value_json r)))
(defn- journal-change? [r] (and (= "_Transaction" (:entity_type r)) (= ":_tx/change" (:attribute r))))

(deftest journal-against-facts
  (when (run? "journal")
    (doseq [sealed [true false]
            [label f] [["8b: the change record names the sealed row's tripleId under another attribute"
                        (fn [input S id secret] (rewrite-rows input #(and (journal-change? %) (= id (get (change-of %) "tripleId")))
                                                              #(assoc % :value_json (json/write-str (assoc (change-of %) "attribute" ":a/other")))))]
                       ["the change record keeps its attribute and copies the value into another key"
                        (fn [input S id secret] (rewrite-rows input #(and (journal-change? %) (= id (get (change-of %) "tripleId")))
                                                              #(assoc % :value_json (json/write-str (assoc (change-of %) "note" secret)))))]
                       ["a second change record with a new tripleId, the protected attribute's name misspelled"
                        (fn [input S id secret]
                          (let [rows (mapv storage/decode-row (get input "rows"))
                                c (first (filter #(and (journal-change? %) (= id (get (change-of %) "tripleId"))) rows))
                                extra (assoc c :id (str (:id c) "x") :value_json (json/write-str (assoc (change-of c) "tripleId" "TRIPLE-X" "attribute" ":p/Secret")))]
                            (-> input (update "rows" conj (storage/wire-row extra)) (update "newIds" conj (:id extra))
                                (assoc-in ["rowTexts" (:id extra)] (selftest/row-text extra)))))]]]
      (with-redefs-fn {(requiring-resolve 'triplex.gateway.envelope/wrapping-key) (delay (byte-array 32 (byte 7)))}
        (fn []
          (reference/in-scope
            (fn [name conn]
              (let [declared (reference/route name "v1" "protection" {"attributes" [":p/secret"] "sealed" sealed})
                    S (str "acct/a7/subject/p" (swap! counter inc))
                    secret (str "plain-secret-" (swap! counter inc))
                    input (save conn [{:owner S :field ":p/secret" :type :string :value secret :pred nil}])
                    id (business-id input S ":p/secret")
                    input (f input S id secret)
                    reply (reference/send name input)
                    before {:plainInStore (stored-containing conn secret) :feedHasPlain (str/includes? (:text (feed name)) secret)}
                    removal (reference/route name "v1" "erase" {"commandId" (str "rm-rt1r-" (swap! counter inc)) "selectors" [{"entityId" S "attribute" ":p/secret"}]})
                    after {:plainInStore (stored-containing conn secret) :feedHasPlain (str/includes? (:text (feed name)) secret)}
                    r {:case label :sealed sealed :declared (:status declared) :save (outcome reply) :before before
                       :removal [(:status removal) (get-in removal [:body "code"])] :after after}]
                (line r)
                (when sealed (is (zero? (:plainInStore after)) [label "no plain copy of a sealed value after its removal"])))))))))
  (when (run? "journal")
    (doseq [[label f] [["the change record names another account's entity"
                        (fn [input E id] (rewrite-rows input #(and (journal-change? %) (= id (get (change-of %) "tripleId")))
                                                       #(assoc % :value_json (json/write-str (assoc (change-of %) "entityId" "acct/v7/subject/victim")))))]
                       ["a changed-entity row names another account's entity"
                        (fn [input E id] (rewrite-rows input #(and (= "_Transaction" (:entity_type %)) (= ":_tx/changed-entity" (:attribute %)))
                                                       #(assoc % :value_string "acct/v7/subject/victim")))]
                       ["the change record's value is not the fact's"
                        (fn [input E id] (rewrite-rows input #(and (journal-change? %) (= id (get (change-of %) "tripleId")))
                                                       #(assoc % :value_json (json/write-str (assoc-in (change-of %) ["value" "value"] "the feed's value")))))]]]
      (reference/in-scope
        (fn [name conn]
          (let [E (str "acct/a7/subject/j" (swap! counter inc))
                input (save conn [{:owner E :field ":a/f0" :type :string :value "the store's value" :pred nil}])
                id (business-id input E ":a/f0")
                reply (reference/send name (f input E id))
                fd (feed name)
                r {:case label :save (outcome reply) :read (read-rows name E) :feedParses (:parses fd)
                   :feedNamesVictim (str/includes? (:text fd) "victim") :feedHasFeedValue (str/includes? (:text fd) "the feed's value")
                   :irregular (boolean (:triplex.scope/feed-irregular (d/entity (d/db conn) (:e (first (d/datoms (d/db conn) :aevt :triplex.scope/key))))))}]
            (line r)))))))

;; ---------------------------------------------------------------- 4b. journal texts the SDK's feed reader refuses; a tail on the same entity

(defn- sdk-accepts?
  "The structural checks of the SDK's decodeRowText (rowText.ts 147-167) that a stored text can fail: the body is one
  JSON value with nothing after it (JSON.parse), an array of exactly 17 columns (decodeRowTextColumns), and the marker
  the header comparison allows ('-' on every row, as the gateway's own fixture encoder writes it and the SDK accepts for
  a position row; 'P' only on a :_tx/position row, as the SDK writes it)."
  [^String text]
  (try
    (let [s (json-start text)
          rd (java.io.PushbackReader. (java.io.StringReader. (subs text s)) 64)
          v (json/read rd)
          rest-ok (loop [] (let [c (.read rd)] (cond (= -1 c) true (Character/isWhitespace (char c)) (recur) :else false)))
          marker (.charAt text (dec s))]
      (and rest-ok (vector? v) (= 17 (count v)) (or (= marker \-) (and (= marker \P) (= ":_tx/position" (nth v 3))))))
    (catch Exception _ false)))
(defn- id-of [input pred]
  (some (fn [id] (when (pred (columns (get-in input ["rowTexts" id]))) id)) (get input "newIds")))
(defn- feed-refused [name edited-id]
  (let [{:keys [status text]} (feed name)
        page (json/read-str text)
        texts (for [t (get page "transactions") x (nth t 2)] x)
        edited? (fn [^String x] (str/starts-with? x (str "2" (format "%04x" (count edited-id)) edited-id)))
        refused (remove sdk-accepts? texts)]
    {:status status :texts (count texts) :editedInFeed (count (filter edited? texts))
     :editedRefused (count (filter edited? refused)) :othersRefused (count (remove edited? refused))
     :sampleOtherRefused (some-> (first (remove edited? refused)) (#(subs % 0 (min 220 (count %)))))
     ;; every text of the page, for the SDK's own decoder on the host (rt1r/feed-decode.mjs); toy values only
     :pageTexts (vec texts)}))
(defn- reach-rows [name entity]
  (let [[status text] (raw :post (str "/v2/db/" name "/reach") (json/write-str {"root" entity "basis" {"validAt" 5.0}}))]
    {:status status :parses (parses? text) :fake (count (re-seq #"FAKE-SAME" text)) :plainCopy (str/includes? text "plain-copy-")}))

(def journal-edits
  {"an 18th column" (fn [^String t] (let [s (json-start t)] (str (subs t 0 s) (json/write-str (conj (columns t) "extra")))))
   "bytes after the array" (fn [^String t] (str t " x"))
   "the marker character is a quote" (fn [^String t] (let [m (marker-at t)] (str (subs t 0 m) "\"" (subs t (inc m)))))})

(deftest journal-texts-and-same-entity-tails
  (when (run? "tails2")
    ;; a change record's stored text that the SDK's feed reader refuses: one account's save, read by every feed consumer
    (doseq [[label edit] (sort journal-edits) server-clock [true false]]
      (reference/in-scope
        (fn [name conn]
          (let [E (str "acct/a7/subject/f" (swap! counter inc))
                input (save conn [{:owner E :field ":a/f0" :type :string :value "v" :pred nil}])
                cid (id-of input #(= ":_tx/change" (nth % 3)))
                input (cond-> (update-in input ["rowTexts" cid] edit) (not server-clock) (assoc "assignRecordTime" false))
                reply (reference/send name (compact input))
                stored (stored-text conn cid)
                ;; a later, ordinary save by another account
                F (str "acct/b8/subject/g" (swap! counter inc))
                other (reference/send name (compact (save conn [{:owner F :field ":a/f0" :type :string :value "w" :pred nil}])))
                r {:case "a change record's text the SDK's feed reader refuses" :edit label :serverClock server-clock
                   :save (outcome reply) :storedSdkAccepts (when stored (sdk-accepts? stored)) :laterSave (outcome other)
                   :feed (feed-refused name cid) :read (read-rows name E)}]
            (line r)
            (is (zero? (get-in r [:feed :editedRefused])) [label server-clock "no stored journal text may be one the SDK's feed reader refuses"])))))
    ;; a fabricated :subject/account row of the same entity in a tail, in a request that names the account
    (doseq [server-clock [true false]]
      (reference/in-scope
        (fn [name conn]
          (let [E (str "acct/a7/subject/k" (swap! counter inc))
                input (assoc (save conn [{:owner E :field ":a/f0" :type :string :value "v" :pred nil}
                                         {:owner E :field ":subject/account" :type :string :value "a7" :pred nil}]) "account" "a7")
                id (business-id input E ":a/f0")
                fake (str ",[\"0000000000000001\",\"FAKE-SAME-2\"," (json/write-str E) ",\":subject/account\",\"string\",\"b8\""
                          ",null,null,null,null,1000.0,0.0,null,null,\"subject\",1,\"_tx/fake\"]")
                input (cond-> (update-in input ["rowTexts" id] #(str % fake)) (not server-clock) (assoc "assignRecordTime" false))
                reply (reference/send name (compact input))
                [status text] (raw :post (str "/v2/db/" name "/reach") (json/write-str {"root" E "basis" {"validAt" 5.0}}))
                r {:case "a tail with a fabricated :subject/account row of the same entity, the request naming the account"
                   :serverClock server-clock :save (outcome reply) :read (read-rows name E)
                   :reach {:status status :parses (parses? text) :accountB8 (str/includes? text "\"b8\"")}}]
            (line r)
            (is (not (get-in r [:reach :accountB8])) [server-clock "no reach answer may give the entity another account"])))))
    ;; a fabricated row of the same entity in a business row's tail, carrying a plain copy of a sealed attribute's value
    (doseq [server-clock [true false]]
      (with-redefs-fn {(requiring-resolve 'triplex.gateway.envelope/wrapping-key) (delay (byte-array 32 (byte 7)))}
        (fn []
          (reference/in-scope
            (fn [name conn]
              (let [declared (reference/route name "v1" "protection" {"attributes" [":p/secret"] "sealed" true})
                    E (str "acct/a7/subject/t" (swap! counter inc))
                    secret (str "plain-copy-" (swap! counter inc))
                    input (save conn [{:owner E :field ":a/f0" :type :string :value "the checked value" :pred nil}
                                      {:owner E :field ":p/secret" :type :string :value secret :pred nil}])
                    id (business-id input E ":a/f0")
                    fake (str ",[\"0000000000000001\",\"FAKE-SAME-1\"," (json/write-str E) ",\":p/secret\",\"string\"," (json/write-str secret)
                              ",null,null,null,null,1000.0,0.0,null,null,\"subject\",1,\"_tx/fake\"]")
                    input (cond-> (update-in input ["rowTexts" id] #(str % fake)) (not server-clock) (assoc "assignRecordTime" false))
                    reply (reference/send name (compact input))
                    before {:plainInStore (stored-containing conn secret) :reach (reach-rows name E) :read (read-rows name E)}
                    removal (reference/route name "v1" "erase" {"commandId" (str "rm-rt1r-" (swap! counter inc)) "selectors" [{"entityId" E "attribute" ":p/secret"}]})
                    after {:plainInStore (stored-containing conn secret) :reach (reach-rows name E) :read (read-rows name E)}
                    r {:case "a tail with a fabricated row of the same entity carrying a sealed value in plain" :serverClock server-clock
                       :declared (:status declared) :save (outcome reply) :before before
                       :removal [(:status removal) (get-in removal [:body "code"])] :after after}]
                (line r)
                (is (zero? (get-in r [:before :reach :fake])) [server-clock "no reach answer may carry a row the store does not hold"])
                (is (zero? (:plainInStore after)) [server-clock "no plain copy of a sealed value after its removal"])))))))))

;; ---------------------------------------------------------------- 4c. RT2's journal rule against further shapes (review 2)

(defn- save-with [conn facts retires]
  (second (fz/input-of {:seed 0 :counter counter} {:operation (op) :block (block) :source (head conn) :retires retires :facts facts})))
(defn- compact-all
  "The compact map with retirements kept: retired rows as the SDK sends them (id, entity, type and the three retraction
  columns), new rows by their texts."
  [input]
  (let [new-ids (vec (get input "newIds")) fresh (set new-ids)
        retired (vec (for [w (get input "rows") :let [id (get-in w ["id" "v"])] :when (not (fresh id))]
                       (select-keys w ["id" "entity_id" "entity_type" "retracted_at" "retracted_position" "retract_tx_id"])))]
    (assoc input "rowMode" "texts" "rows" retired "rowOrder" (into new-ids (map #(get-in % ["id" "v"]) retired))
                 "rowTexts" (select-keys (get input "rowTexts") new-ids))))
(defn- add-row [input row]
  (-> input (update "rows" conj (storage/wire-row row)) (update "newIds" conj (:id row))
      (assoc-in ["rowTexts" (:id row)] (selftest/row-text row))))
(defn- drop-row [input id]
  (-> input (update "rows" (fn [ws] (vec (remove #(= id (get-in % ["id" "v"])) ws))))
      (update "newIds" (fn [ids] (vec (remove #{id} ids)))) (update "rowTexts" dissoc id)))
(defn- rows-of [input] (mapv storage/decode-row (get input "rows")))
(defn- record-for [input id] (first (filter #(and (journal-change? %) (= id (get (change-of %) "tripleId"))) (rows-of input))))

(deftest journal-rule-shapes
  (when (run? "journal2")
    (with-redefs-fn {(requiring-resolve 'triplex.gateway.envelope/wrapping-key) (delay (byte-array 32 (byte 7)))}
      (fn []
        (doseq [[label f server-clock]
                (for [[label f] [["an SDK key the rule does not compare (entityType) carries the sealed value"
                                  (fn [input S id secret] (rewrite-rows input #(= (:id %) (:id (record-for input id)))
                                                                        #(assoc % :value_json (json/write-str (assoc (change-of %) "entityType" secret)))))]
                                 ["an SDK key the rule does not compare (assertionTxId) carries the sealed value"
                                  (fn [input S id secret] (rewrite-rows input #(= (:id %) (:id (record-for input id)))
                                                                        #(assoc % :value_json (json/write-str (assoc (change-of %) "assertionTxId" secret)))))]
                                 ["an SDK key the rule does not compare (validTo) carries the sealed value as a string"
                                  (fn [input S id secret] (rewrite-rows input #(= (:id %) (:id (record-for input id)))
                                                                        #(assoc % :value_json (json/write-str (assoc (change-of %) "validTo" secret)))))]
                                 ["another journal attribute on the save's own journal entity carries the sealed value"
                                  (fn [input S id secret] (let [c (record-for input id)]
                                                            (add-row input (assoc c :id (str (:id c) "m") :attribute ":_tx/memo" :value_type "string"
                                                                                    :value_string secret :value_json nil))))]
                                 ["the record carries the sealed value's envelope token instead of the value (control: refused)"
                                  (fn [input S id secret] (rewrite-rows input #(= (:id %) (:id (record-for input id)))
                                                                        #(assoc % :value_json (json/write-str (assoc-in (change-of %) ["value" "value"] (str "triplex-sealed-v1/" id))))))]
                                 ["the journal unchanged (control: stored)" (fn [input S id secret] input)]]
                      server-clock [true false]]
                  [label f server-clock])]
          (reference/in-scope
            (fn [name conn]
              (let [declared (reference/route name "v1" "protection" {"attributes" [":p/secret"] "sealed" true})
                    S (str "acct/a7/subject/w" (swap! counter inc))
                    secret (str "plain-journal-" (swap! counter inc))
                    input (save conn [{:owner S :field ":p/secret" :type :string :value secret :pred nil}
                                      {:owner S :field ":a/f0" :type :string :value "v" :pred nil}])
                    id (business-id input S ":p/secret")
                    input (cond-> (f input S id secret) (not server-clock) (assoc "assignRecordTime" false))
                    reply (reference/send name (compact-all input))
                    before {:plainInStore (stored-containing conn secret) :feedHasPlain (str/includes? (:text (feed name)) secret)}
                    removal (reference/route name "v1" "erase" {"commandId" (str "rm-rt1r-" (swap! counter inc)) "selectors" [{"entityId" S "attribute" ":p/secret"}]})
                    after {:plainInStore (stored-containing conn secret) :feedHasPlain (str/includes? (:text (feed name)) secret)}
                    r {:case label :serverClock server-clock :declared (:status declared) :save (outcome reply) :before before
                       :removal [(:status removal) (get-in removal [:body "code"])] :after after}]
                (line r)
                ;; [RT2 review 2, question 5] the journal attribute the SDK does not write is outside the rule by design
                ;; (review 1's N1): it is recorded, not asserted
                (if (str/starts-with? label "another journal attribute")
                  (is (= 200 (:status reply)) [label server-clock "outside the rule (N1): stored"])
                  (is (zero? (:plainInStore after)) [label server-clock "no plain copy of a sealed value after its removal"]))))))
        ;; a retract record's value: not compared by the rule
        (doseq [server-clock [true false] sealed-retired [false true]]
          (reference/in-scope
            (fn [name conn]
              (let [declared (reference/route name "v1" "protection" {"attributes" [":p/secret"] "sealed" true})
                    S (str "acct/a7/subject/x" (swap! counter inc))
                    secret (str "plain-retract-" (swap! counter inc))
                    field (if sealed-retired ":p/secret" ":a/f0")
                    first-input (save conn [{:owner S :field ":p/secret" :type :string :value secret :pred nil}
                                            {:owner S :field ":a/f0" :type :string :value "old" :pred nil}])
                    first-reply (reference/send name (compact-all first-input))
                    old-id (business-id first-input S field)
                    input (save-with conn [{:owner S :field ":a/f1" :type :string :value "new" :pred nil}]
                                     [{:owner S :field field :pred {:id old-id :value (if sealed-retired secret "old") :type :string}}])
                    input (rewrite-rows input #(and (journal-change? %) (= old-id (get (change-of %) "tripleId")))
                                        #(assoc % :value_json (json/write-str (assoc (change-of %) "value" {"type" "string" "value" (str secret " copied")}))))
                    ;; a client clock must pass the scope maximum the first (server-clock) save set
                    t (double (+ (System/currentTimeMillis) 60000))
                    input (cond-> input (not server-clock)
                            (-> (rewrite-rows (constantly true)
                                              #(cond-> % (some #{(:id %)} (get input "newIds")) (assoc :recorded_at t)
                                                       (:retracted_at %) (assoc :retracted_at t)))
                                (assoc "assignRecordTime" false)))
                    reply (reference/send name (compact-all input))
                    removal (reference/route name "v1" "erase" {"commandId" (str "rm-rt1r-" (swap! counter inc)) "selectors" [{"entityId" S "attribute" ":p/secret"}]})
                    after {:plainInStore (stored-containing conn (str secret " copied")) :feedHasPlain (str/includes? (:text (feed name)) (str secret " copied"))}
                    r {:case "a retract record carries a value its row never had (a copy of the sealed value)" :retiredField field
                       :serverClock server-clock :first (outcome first-reply) :save (outcome reply)
                       :removal [(:status removal) (get-in removal [:body "code"])] :after after}]
                (line r)
                (is (zero? (:plainInStore after)) [field server-clock "no plain copy of a sealed value after its removal"])))))
        ;; what the rule does not require: a record for every fact, one record per fact, a changed-entity row per entity
        (doseq [[label f] [["a fact with no change record"
                            (fn [input E id] (drop-row input (:id (record-for input id))))]
                           ["one fact with two identical change records"
                            (fn [input E id] (let [c (record-for input id)] (add-row input (assoc c :id (str (:id c) "d")))))]
                           ["no changed-entity row for a written entity"
                            (fn [input E id] (reduce drop-row input (map :id (filter #(and (= "_Transaction" (:entity_type %)) (= ":_tx/changed-entity" (:attribute %)))
                                                                                       (rows-of input)))))]
                           ["the record spells the row's number 9007199254740992 as 9007199254740993"
                            (fn [input E id] (rewrite-rows input #(= (:id %) (:id (record-for input id)))
                                                           #(assoc % :value_json (json/write-str (assoc-in (change-of %) ["value" "value"] 9007199254740993)))))]]]
          (reference/in-scope
            (fn [name conn]
              (let [E (str "acct/a7/subject/y" (swap! counter inc))
                    number? (str/includes? label "9007199254740993")
                    input (save conn [(if number? {:owner E :field ":a/n" :type :number :value 9007199254740992.0 :pred nil}
                                          {:owner E :field ":a/f0" :type :string :value "the fact" :pred nil})])
                    id (business-id input E (if number? ":a/n" ":a/f0"))
                    edited (f input E id)
                    reply (reference/send name (compact-all edited))
                    fd (feed name)
                    r {:case label :save (outcome reply) :read (read-rows name E)
                       :feedChangeRecords (count (for [t (get (json/read-str (:text fd)) "transactions") x (nth t 2)
                                                       :let [c (try (columns x) (catch Exception _ nil))]
                                                       :when (and c (= ":_tx/change" (nth c 3))
                                                                  (= id (get (try (json/read-str (nth c 9)) (catch Exception _ nil)) "tripleId")))] x))
                       :feedNamesEntity (str/includes? (:text fd) (str/replace E "/" "\\/"))
                       :feedHas9007199254740993 (str/includes? (:text fd) "9007199254740993")}]
                (line r)))))))))

;; ---------------------------------------------------------------- 4c'. the retirement records, the client clock, order (review 2)

(defn- rows-clock-only
  "Review 1's client-clock helper, kept as a named case for RT2 review 2 (question 5): it moves the rows' record times,
  every retirement and every claim, but not the change records' `recordedAt` and `retractedAt` nor the `:_tx/instant`
  row, a pair the SDK never sends (core recordClock.ts `assignRecordTime` moves them together)."
  [input]
  (let [t (double (+ (System/currentTimeMillis) 60000)) fresh (set (get input "newIds"))]
    (-> (rewrite-rows input (constantly true)
                      #(cond-> % (fresh (:id %)) (assoc :recorded_at t) (:retracted_at %) (assoc :retracted_at t)))
        (update "claims" (fn [cs] (mapv #(assoc % "timestamp" t) cs)))
        (assoc "assignRecordTime" false))))

(defn- client-clock
  "The save as the SDK's client clock sends it (datomic/src/recordClock.ts `assignRecordTime`, applied to every row of
  the save, and the claims' timestamp): one instant t on every new row's recorded time, every retirement, the
  `:_tx/instant` row, a new change record's `recordedAt` when it names a new row of the save, and every change record's
  `retractedAt`; t above the scope maximum the earlier saves set. [RT2 review 2, question 5: review 1's helper moved
  the rows only.]"
  [input]
  (let [t (double (+ (System/currentTimeMillis) 60000)) fresh (set (get input "newIds"))]
    (-> (rewrite-rows input (constantly true)
                      (fn [r]
                        (let [journal (= "_Transaction" (:entity_type r)) new? (fresh (:id r))
                              r (cond-> r new? (assoc :recorded_at t) (:retracted_at r) (assoc :retracted_at t))]
                          (cond
                            (and new? journal (= ":_tx/change" (:attribute r)) (:value_json r))
                            (let [c (json/read-str (:value_json r))]
                              (assoc r :value_json (json/write-str (cond-> c (fresh (get c "tripleId")) (assoc "recordedAt" t)
                                                                           (contains? c "retractedAt") (assoc "retractedAt" t)))))
                            (and new? journal (= ":_tx/instant" (:attribute r))) (assoc r :value_datetime t)
                            :else r))))
        (update "claims" (fn [cs] (mapv #(assoc % "timestamp" t) cs)))
        (assoc "assignRecordTime" false))))

(deftest journal-rule-shapes-3
  (when (run? "journal3")
    (with-redefs-fn {(requiring-resolve 'triplex.gateway.envelope/wrapping-key) (delay (byte-array 32 (byte 7)))}
      (fn []
        ;; a retract record's value under the client's clock (the rule leaves it to the commit function, which replaces
        ;; it only under the server's clock); the unchanged retirement first, as the control
        (doseq [[label copy? clocked] [["a client-clock retirement, the journal unchanged (control: stored)" false client-clock]
                                       ["a client-clock retire record carries a value its row never had (a copy of the sealed value)" true client-clock]
                                       ["review 1's helper: the rows' times moved, the records' not (a pair the SDK never sends)" false rows-clock-only]]
                sealed-retired [false true]]
          (reference/in-scope
            (fn [name conn]
              (let [declared (reference/route name "v1" "protection" {"attributes" [":p/secret"] "sealed" true})
                    S (str "acct/a7/subject/z" (swap! counter inc))
                    secret (str "plain-retract-" (swap! counter inc))
                    field (if sealed-retired ":p/secret" ":a/f0")
                    first-input (save conn [{:owner S :field ":p/secret" :type :string :value secret :pred nil}
                                            {:owner S :field ":a/f0" :type :string :value "old" :pred nil}])
                    first-reply (reference/send name (compact-all first-input))
                    old-id (business-id first-input S field)
                    input (save-with conn [{:owner S :field ":a/f1" :type :string :value "new" :pred nil}]
                                     [{:owner S :field field :pred {:id old-id :value (if sealed-retired secret "old") :type :string}}])
                    input (cond-> input copy?
                            (rewrite-rows #(and (journal-change? %) (= old-id (get (change-of %) "tripleId")))
                                          #(assoc % :value_json (json/write-str (assoc (change-of %) "value" {"type" "string" "value" (str secret " copied")})))))
                    reply (reference/send name (compact-all (clocked input)))
                    copies (fn [] {:plainInStore (stored-containing conn (str secret " copied"))
                                   :feedHasPlain (str/includes? (:text (feed name)) (str secret " copied"))})
                    before (copies)
                    removal (reference/route name "v1" "erase" {"commandId" (str "rm-rt1r-" (swap! counter inc)) "selectors" [{"entityId" S "attribute" ":p/secret"}]})
                    after (copies)
                    r {:case label :retiredField field :declared (:status declared) :first (outcome first-reply) :save (outcome reply)
                       :before before :removal [(:status removal) (get-in removal [:body "code"])] :after after
                       :read (read-rows name S)}]
                (line r)
                (is (= 200 (:status first-reply)))
                (when (and (not copy?) (= clocked client-clock)) (is (= 200 (:status reply)) [label field "a client-clock retirement is stored"]))
                (is (zero? (:plainInStore after)) [label field "no plain copy of a sealed value after its removal"])))))
        ;; the retirement records, order and op, under the server's clock
        (doseq [[label f] [["the change records in reverse order, before the business rows"
                            (fn [input S old-id] (let [ids (set (map :id (filter journal-change? (rows-of input))))]
                                                   (update input "newIds" (fn [xs] (vec (concat (reverse (filter ids xs)) (remove ids xs)))))))]
                           ["a retract record for a live row this save does not retire"
                            (fn [input S old-id] (let [c (first (filter journal-change? (rows-of input)))]
                                                   (add-row input (assoc c :id (str (:id c) "r")
                                                                         :value_json (json/write-str (assoc (change-of c) "op" "retract" "tripleId" old-id "attribute" ":a/f0"))))))]
                           ["an assert record for an older row (not new in this save)"
                            (fn [input S old-id] (let [c (first (filter journal-change? (rows-of input)))]
                                                   (add-row input (assoc c :id (str (:id c) "a")
                                                                         :value_json (json/write-str (assoc (change-of c) "tripleId" old-id "attribute" ":a/f0"
                                                                                                            "value" {"type" "string" "value" "old"}))))))]
                           ["a client record with the gateway's own op erase"
                            (fn [input S old-id] (rewrite-rows input journal-change? #(assoc % :value_json (json/write-str (assoc (change-of %) "op" "erase")))))]
                           ["a change record that is a JSON array, not an object"
                            (fn [input S old-id] (rewrite-rows input journal-change? #(assoc % :value_json (json/write-str [(change-of %)]))))]
                           ["a change record without op"
                            (fn [input S old-id] (rewrite-rows input journal-change? #(assoc % :value_json (json/write-str (dissoc (change-of %) "op")))))]]]
          (reference/in-scope
            (fn [name conn]
              (let [S (str "acct/a7/subject/q" (swap! counter inc))
                    first-input (save conn [{:owner S :field ":a/f0" :type :string :value "old" :pred nil}])
                    first-reply (reference/send name (compact-all first-input))
                    old-id (business-id first-input S ":a/f0")
                    input (save conn [{:owner S :field ":a/f1" :type :string :value "new" :pred nil}])
                    reply (reference/send name (compact-all (f input S old-id)))
                    r {:case label :first (outcome first-reply) :save (outcome reply) :read (read-rows name S)}]
                (line r)))))))))

;; ---------------------------------------------------------------- 4e. every key of a change record (RT2 review 2)

(def ^:private sdk-written-keys ["entityType" "validFrom" "validTo" "recordedAt" "retractedAt" "assertionTxId" "retractionTxId"])
(def ^:private not-sdk-keys ["text" "note"])

(defn- store-texts-containing
  "The stored row texts (current datoms of :triplex.entity/row) that contain the needle, each cut to 400 characters."
  [conn ^String needle]
  (let [db (d/db conn)]
    (vec (for [datom (d/datoms db :aevt :triplex.entity/row) :let [v (:v datom)]
               :when (and (string? v) (.contains ^String v needle))]
           (subs v 0 (min 400 (count v)))))))

(deftest every-key-of-a-change-record
  (when (run? "journal4")
    (with-redefs-fn {(requiring-resolve 'triplex.gateway.envelope/wrapping-key) (delay (byte-array 32 (byte 7)))}
      (fn []
        ;; an assert record: the secret in each key the SDK writes besides op, tripleId, entityId, attribute and value,
        ;; and in two keys it does not; the journal unchanged as the control. Sealed and unsealed declarations; the
        ;; server's clock and the client's (the SDK's recordClock, applied before the edit).
        (doseq [sealed [true false] server-clock [true false] [form-label form] (sort forms)
                k (concat [nil] sdk-written-keys not-sdk-keys)]
          (reference/in-scope
            (fn [name conn]
              (let [declared (reference/route name "v1" "protection" {"attributes" [":p/secret"] "sealed" sealed})
                    S (str "acct/a7/subject/k" (swap! counter inc))
                    secret (str "plain-key-" (swap! counter inc))
                    input (save conn [{:owner S :field ":p/secret" :type :string :value secret :pred nil}
                                      {:owner S :field ":a/f0" :type :string :value "v" :pred nil}])
                    id (business-id input S ":p/secret")
                    input (cond-> input (not server-clock) client-clock)
                    input (if k (rewrite-rows input #(= (:id %) (:id (record-for input id)))
                                              #(assoc % :value_json (json/write-str (assoc (change-of %) k secret))))
                              input)
                    reply (reference/send name (form input))
                    before {:plainInStore (stored-containing conn secret) :feedHasPlain (str/includes? (:text (feed name)) secret)}
                    removal (reference/route name "v1" "erase" {"commandId" (str "rm-rt1r-" (swap! counter inc)) "selectors" [{"entityId" S "attribute" ":p/secret"}]})
                    after {:plainInStore (stored-containing conn secret) :feedHasPlain (str/includes? (:text (feed name)) secret)}
                    r {:case "an assert record carries the secret in one key" :form form-label :key (or k "none (control)") :sealed sealed :serverClock server-clock
                       :declared (:status declared) :save (outcome reply) :before before :removal [(:status removal) (get-in removal [:body "code"])]
                       :after after :storedTexts (when (pos? (:plainInStore after)) (store-texts-containing conn secret))}]
                (line r)
                (if k
                  (is (= 400 (:status reply)) [form-label k sealed server-clock "an assert record with a key not its row's is refused"])
                  (is (= 200 (:status reply)) [form-label sealed server-clock "the journal unchanged is stored"]))
                (when sealed (is (zero? (:plainInStore after)) [form-label k server-clock "no plain copy of a sealed value after its removal"]))))))
        ;; a retract record: the secret in its value, each key the SDK writes, and two it does not; the retired row is
        ;; :a/f0 (unprotected) or :p/secret (sealed or unsealed); the journal unchanged as the control.
        (doseq [sealed [true false] server-clock [true false] retired-field [":a/f0" ":p/secret"]
                [form-label form] [["compact" compact-all] ["rows" identity]]
                k (concat [nil "value"] sdk-written-keys not-sdk-keys)]
          (reference/in-scope
            (fn [name conn]
              (let [declared (reference/route name "v1" "protection" {"attributes" [":p/secret"] "sealed" sealed})
                    S (str "acct/a7/subject/r" (swap! counter inc))
                    secret (str "plain-retire-" (swap! counter inc))
                    first-input (save conn [{:owner S :field ":p/secret" :type :string :value secret :pred nil}
                                            {:owner S :field ":a/f0" :type :string :value "old" :pred nil}])
                    first-reply (reference/send name (compact-all first-input))
                    old-id (business-id first-input S retired-field)
                    input (save-with conn [{:owner S :field ":a/f1" :type :string :value "new" :pred nil}]
                                     [{:owner S :field retired-field :pred {:id old-id :value (if (= retired-field ":p/secret") secret "old") :type :string}}])
                    input (cond-> input (not server-clock) client-clock)
                    copy (str secret " copied")
                    input (if k (rewrite-rows input #(and (journal-change? %) (= old-id (get (change-of %) "tripleId")))
                                              #(assoc % :value_json (json/write-str (assoc (change-of %) k (if (= k "value") {"type" "string" "value" copy} copy)))))
                              input)
                    reply (reference/send name (form input))
                    before {:copyInStore (stored-containing conn copy) :feedHasCopy (str/includes? (:text (feed name)) copy)}
                    removal (reference/route name "v1" "erase" {"commandId" (str "rm-rt1r-" (swap! counter inc)) "selectors" [{"entityId" S "attribute" ":p/secret"}]})
                    after {:copyInStore (stored-containing conn copy) :feedHasCopy (str/includes? (:text (feed name)) copy)
                           :plainInStore (stored-containing conn secret)}
                    r {:case "a retract record carries a copy of the secret in one key" :form form-label :key (or k "none (control)") :retiredField retired-field
                       :sealed sealed :serverClock server-clock :declared (:status declared) :first (outcome first-reply) :save (outcome reply)
                       :before before :removal [(:status removal) (get-in removal [:body "code"])] :after after
                       :storedTexts (when (pos? (:copyInStore after)) (store-texts-containing conn copy))}]
                (line r)
                (is (= 200 (:status first-reply)))
                (cond (nil? k) (is (= 200 (:status reply)) [form-label retired-field sealed server-clock "the retirement as framed is stored"])
                      (some #{k} ["retractedAt" "retractionTxId"]) (is (= 400 (:status reply)) [form-label k retired-field sealed server-clock "a retraction key not the save's is refused"])
                      (some #{k} not-sdk-keys) (is (= 400 (:status reply)) [form-label k retired-field sealed server-clock "a key the SDK does not write is refused"])
                      :else (is (zero? (:copyInStore before)) [form-label k retired-field sealed server-clock "a row-derived key is replaced: no copy stored"]))
                (is (zero? (:copyInStore after)) [form-label k retired-field sealed server-clock "no copy after the removal"])))))))))

;; ---------------------------------------------------------------- 4d. rows written by the old fixture encoder (review 2)

(defn- old-row-text
  "selftest/row-text as it was before RT1's second pass (b75d15488): marker `-` on every row, the position as a
  :_tx/position row's payload. AGE1's loader wrote every save with it."
  [row]
  (let [id (:id row) ref (if (= "ref" (:value_type row)) (:value_string row) "")
        bits #(format "%016x" (Double/doubleToRawLongBits (double %)))]
    (str "2" (format "%04x" (.length ^String id)) id (bits (:valid_from row))
         (if-let [to (:valid_to row)] (bits to) "----------------")
         (format "%04x" (.length ^String ref)) ref "-"
         (json/write-str (mapv (fn [column]
                                 (let [v (get row column)]
                                   (cond (= column :recorded_position) (format "%016d" v)
                                         (storage/negative-zero? v) "-0" :else v))) lean/columns)))))

(deftest rows-of-the-old-fixture-encoder
  (when (run? "aged")
    (reference/in-scope
      (fn [name conn]
        (let [check-vars (keep resolve '[triplex.gateway.row-text/frame! triplex.gateway.row-text/rows-mode!])
              E (str "acct/a7/subject/old" (swap! counter inc)) F (str "acct/a7/subject/new" (swap! counter inc))
              old-input (save conn [{:owner E :field ":a/f0" :type :string :value "written before" :pred nil}
                                    {:owner E :field ":a/n" :type :number :value 5.0 :pred nil}])
              old-input (assoc old-input "rowTexts" (into {} (for [r (rows-of old-input) :when (some #{(:id r)} (get old-input "newIds"))]
                                                               [(:id r) (old-row-text r)])))
              ;; written as a gateway before this change stored it: the row-text check switched off for this one save
              old-reply (with-redefs-fn (zipmap check-vars (repeat (fn [& _] nil))) #(reference/send name (compact-all old-input)))
              old-position (some (fn [x] (when (and (string? (:v x)) (str/includes? (:v x) ":_tx\\/position")) (:v x)))
                                 (d/datoms (d/db conn) :aevt :triplex.entity/row))
              same-old-now (reference/send name (compact-all (assoc old-input "operationId" (op))))
              reads {:read (read-rows name E) :reach (reach-rows name E)
                     :rowPage (let [[st t] (raw :post (str "/v2/db/" name "/reach") (json/write-str {"root" E "basis" {"validAt" 5.0} "rowPage" true}))] [st (parses? t)])}
              old-id (business-id old-input E ":a/f0")
              update-input (save-with conn [{:owner E :field ":a/f0" :type :string :value "written after" :pred nil}]
                                      [{:owner E :field ":a/f0" :pred {:id old-id :value "written before" :type :string}}])
              update-reply (reference/send name (compact-all update-input))
              other-reply (reference/send name (compact-all (save conn [{:owner F :field ":a/f0" :type :string :value "v" :pred nil}])))
              fd (feed-refused name "no-such-id")
              r {:case "rows the old fixture encoder wrote: read, retired and written beside after the change"
                 :checkSwitchedOffFor (count check-vars) :oldSave (outcome old-reply)
                 :oldPositionMarker (when old-position (str (.charAt ^String old-position (dec (json-start old-position)))))
                 :sameOldTextsNow (outcome same-old-now)
                 :reads reads :readAfter (read-rows name E) :retireAndUpdate (outcome update-reply) :otherSave (outcome other-reply)
                 :feed fd}]
          (line r)
          (is (= 200 (first (:oldSave r))))
          (is (= 200 (first (:retireAndUpdate r))) "a save that retires an old row is stored")
          (is (= 200 (first (:otherSave r)))))))))

;; ---------------------------------------------------------------- 5. two first saves at once (the lazily loaded check)

(defn- unload-row-text! []
  (remove-ns 'triplex.gateway.row-text)
  (dosync (commute @#'clojure.core/*loaded-libs* disj 'triplex.gateway.row-text)))

(deftest two-first-saves-at-once
  (when (run? "race")
    (reference/in-scope
      (fn [name conn]
        (let [rounds (Integer/parseInt (or (System/getenv "RT1R_RACE_ROUNDS") "200"))
              threads 8
              E (str "acct/a7/subject/r" (swap! counter inc))
              input (compact (save conn [{:owner E :field ":a/f0" :type :string :value "x" :pred nil}]))
              lean (storage/lean? (d/db conn))
              new-ids (set (get input "newIds"))
              tally (atom {})]
          (dotimes [_ rounds]
            (unload-row-text!)
            (let [latch (CountDownLatch. 1)
                  fs (vec (for [_ (range threads)]
                            (future (.await latch)
                                    ;; staggered: a thread that arrives while another is compiling the file can find a
                                    ;; var interned but not yet bound (the load race's shape)
                                    (let [k (rand-int 4)] (when (pos? k) (Thread/sleep (long (rand-int (* k 15))) (int (rand-int 999999)))))
                                    (try (storage/input-rows (storage/ordered-row-texts input) lean new-ids) :ok
                                         (catch IllegalStateException e (if (re-find #"unbound" (str (.getMessage e))) :unbound :illegal-state))
                                         (catch Exception e (keyword (str "other-" (.getSimpleName (class e)))))))))]
              (.countDown latch)
              (doseq [f fs] (swap! tally update @f (fnil inc 0)))))
          (let [r {:case "8 first saves at once, the check's namespace unloaded before each round" :rounds rounds :threads threads :tally @tally}]
            (line r)
            (is (zero? (get @tally :unbound 0)) "no save may call the check unbound"))))))
  ;; the same through the transact route: what a client is answered when its save loses the race
  (when (run? "race-route")
    (reference/in-scope
      (fn [name conn]
        (let [rounds (Integer/parseInt (or (System/getenv "RT1R_RACE_ROUTE_ROUNDS") "100"))
              tally (atom {})]
          (dotimes [_ rounds]
            (let [inputs (vec (for [k (range 8)]
                                (compact (save conn [{:owner (str "acct/a7/subject/q" (swap! counter inc)) :field ":a/f0" :type :string :value (str "x" k) :pred nil}]))))]
              (unload-row-text!)
              (let [latch (CountDownLatch. 1)
                    fs (vec (for [input inputs]
                              (future (.await latch)
                                      (let [k (rand-int 4)] (when (pos? k) (Thread/sleep (long (rand-int (* k 15))) (int (rand-int 999999)))))
                                      (let [reply (reference/send name input)]
                                        [(:status reply) (get-in reply [:body "code"])
                                         (boolean (re-find #"(?i)unbound" (str (get-in reply [:body "message"]))))]))))]
                (.countDown latch)
                (doseq [f fs] (swap! tally update (str @f) (fnil inc 0))))))
          (let [r {:case "8 first saves at once through the transact route, the check unloaded before each round" :rounds rounds :tally @tally}]
            (line r)
            (is (every? #(str/starts-with? % "[200 ") (keys @tally)) "every first save stored")))))))

(defn main []
  (let [res (clojure.test/run-tests 'rt1r-attack)]
    (println "RT1R_RESULT" (json/write-str {:test (:test res) :pass (:pass res) :fail (:fail res) :error (:error res)
                                           :settings (into (sorted-map) (filter (fn [[k]] (str/starts-with? k "TX2_")) (System/getenv)))}))
    (shutdown-agents)
    (System/exit (if (zero? (+ (:fail res) (:error res))) 0 1))))
