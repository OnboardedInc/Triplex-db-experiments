(ns rt2r3-attack3
  "[RT2 review 3] The shapes the journal rule's third pass stores that its second pass refused, each pushed to carry a
  protected value in clear or to misdescribe a stored fact, on the gateway as it runs (route, database, removal on
  request), next to SDK-shaped controls. A nested save is two lab frames (s5/fuzz.clj `frame`, the SDK's journal shape)
  joined as the adapter joins two Triples.transact calls inside one withTransaction: the second at provisional
  position 2, the save's span 2. One RT2R3_CASE line per case (outcome, rows read back, each entity's journal history,
  plain copies before and after a removal). Assertions only where the answer is not in question (controls, and no plain
  copy of a sealed value after its removal); the rest is recorded and judged on the page. Reviewer's tests: no gateway
  code changes. Loaded after wfix1/regression.clj, w2/wide_gate.clj, s5/fuzz.clj and rt1r/attack.clj."
  (:require [clojure.data.json :as json] [clojure.string :as str] [clojure.test :refer [deftest is]]
            [datomic.api :as d] [triplex.gateway.storage :as storage] [triplex.gateway.selftest :as selftest]
            [s5-fuzz :as fz] [wide-gate :as wide] [wfix1-regression :as reference] [rt1r-attack]))

(def counter (atom 93000000))
(defn- a [sym] @(ns-resolve 'rt1r-attack sym))
(defn- block [] (assoc (wide/identity-block :wide (swap! counter inc)) :kind :wide))
(defn- head [conn] (storage/head-position (d/db conn)))
(defn- line [m] (println "RT2R3_CASE" (json/write-str m)) m)
(defn- outcome [reply] [(:status reply) (get-in reply [:body "code"])
                        (some-> (get-in reply [:body "message"]) (#(subs % 0 (min 120 (count %)))))])

(defn- decoded [input] (mapv storage/decode-row (get input "rows")))
(defn- rebuild
  "rows (decoded) back into the input, every row's text computed from its row (as selftest/row-input does)"
  [input rows]
  (assoc input "rows" (mapv storage/wire-row rows)
               "rowTexts" (into {} (for [r rows] [(:id r) (selftest/row-text r)]))))
(defn- frame
  "One SDK-shaped save: facts {:owner :field :type :value :pred}, retires {:owner :field :pred}. Its changed-entity rows
  are references, as the SDK writes them (s5's frame writes them as strings, which the lean history walk does not read:
  journal.clj entity-positions keeps a changed-entity row only of value type `ref`)."
  [conn {:keys [facts retires no-command]}]
  (let [in (fz/frame {:command (str "rt2r3-c" (swap! counter inc)) :operation (str "rt2r3-op" (swap! counter inc))
                      :block (block) :source (head conn) :facts facts :retires (or retires []) :no-command no-command})]
    (rebuild in (mapv #(if (and (= "_Transaction" (:entity_type %)) (= ":_tx/changed-entity" (:attribute %))) (assoc % :value_type "ref") %)
                      (decoded in)))))
(defn- at-position
  "A frame moved to provisional position p (its new rows, its journal's position value, its retirements)."
  [input p]
  (let [new-ids (set (get input "newIds"))]
    (rebuild input (mapv (fn [r] (cond-> r
                                   (new-ids (:id r)) (assoc :recorded_position p)
                                   (and (new-ids (:id r)) (= ":_tx/position" (:attribute r))) (assoc :value_number (double p))
                                   (:retracted_at r) (assoc :retracted_position p)))
                         (decoded input)))))
(defn- nested
  "Frames joined into one save as one withTransaction joins its transacts: the k-th at provisional position k. A later
  frame's retirement of an earlier frame's new row becomes that row's own retirement (born retired inside the save),
  one row, as the adapter sends it."
  [& frames]
  (let [fs (map-indexed (fn [k f] (at-position f (inc k))) frames) [f0] fs n (count fs)
        new-ids (set (mapcat #(get % "newIds") fs))
        own? (fn [f id] (some #{id} (get f "newIds")))
        later (into {} (for [f (rest fs) r (decoded f) :when (and (:retracted_at r) (new-ids (:id r)) (not (own? f (:id r))))]
                         [(:id r) r]))
        rows (vec (for [f fs r (decoded f) :when (not (and (later (:id r)) (not (own? f (:id r)))))]
                    (if-let [x (later (:id r))]
                      (assoc r :retracted_at (:retracted_at x) :retracted_position (:retracted_position x) :retract_tx_id (:retract_tx_id x))
                      r)))
        input {"sourceK" (get f0 "sourceK") "span" n "position" n "scopeWide" false
               "entities" (vec (distinct (mapcat #(get % "entities") fs))) "operationId" (get f0 "operationId")
               "newIds" (vec (mapcat #(get % "newIds") fs)) "claims" (vec (mapcat #(get % "claims") fs))}]
    (rebuild input rows)))
(defn- journal-of [input] (some #(when (= "_Transaction" (:entity_type %)) (:entity_id %)) (decoded input)))
(defn- journal-row? [r] (= "_Transaction" (:entity_type r)))
(defn- change? [r] (and (journal-row? r) (= ":_tx/change" (:attribute r))))
(defn- changed? [r] (and (journal-row? r) (= ":_tx/changed-entity" (:attribute r))))
(defn- change-of [r] (json/read-str (:value_json r)))
(defn- fact-id [input owner field]
  (some #(when (and (= owner (:entity_id %)) (= field (:attribute %)) (not (journal-row? %))) (:id %)) (decoded input)))
(defn- add-rows [input rows]
  (rebuild (-> input (update "newIds" into (map :id rows))) (into (decoded input) rows)))
(defn- drop-rows [input pred]
  (let [gone (set (map :id (filter pred (decoded input))))]
    (rebuild (update input "newIds" (fn [ids] (vec (remove gone ids)))) (vec (remove #(gone (:id %)) (decoded input))))))
(defn- edit-rows [input pred f] (rebuild input (mapv #(if (pred %) (f %) %) (decoded input))))
(defn- journal-row
  "A new row of journal `tx` shaped as the frame's own journal rows."
  [input tx attr m]
  (let [like (first (filter journal-row? (decoded input)))]
    (merge (assoc like :id (str "rt2r3j" (swap! counter inc)) :entity_id tx :tx_id tx :attribute attr
                       :value_type "string" :value_string nil :value_json nil :value_number nil :value_datetime nil)
           m)))
(defn- fact-row
  "A new business row beside the frame's rows (an SPI insert: no record)."
  [input owner field value]
  (let [like (first (remove journal-row? (decoded input)))]
    (assoc like :id (str "rt2r3f" (swap! counter inc)) :entity_id owner :attribute field
                :value_type "string" :value_string value :value_json nil :value_number nil
                :retracted_at nil :retracted_position nil :retract_tx_id nil)))

;; ---------------------------------------------------------------- reads
(defn- history
  "The journals the entity's history lists (journal/entity-positions: by changed-entity rows)."
  [conn name entity]
  (let [[status text] ((a 'raw) :post (str "/v2/db/" name "/entity-transactions")
                       (json/write-str {"entityId" entity "limit" 100 "basis" {"recordedPosition" (head conn)}}))]
    (let [body (try (json/read-str text) (catch Exception _ nil))]
      (if (and (= 200 status) (contains? body "positions")) (get body "positions") [:status status (subs text 0 (min 160 (count text)))]))))
(defn- feed-naming
  "The feed's transactions (first two columns: transaction and position) whose rows mention the entity."
  [name entity]
  (let [{:keys [status text]} ((a 'feed) name) page (try (json/read-str text) (catch Exception _ nil))]
    (cond
      (and (map? page) (contains? page "declined")) [:declined (get page "declined")]
      (map? page)
      (vec (for [t (get page "transactions") :when (some #(and (string? %) (str/includes? % entity)) (nth t 2 nil))] [(nth t 0 nil) (nth t 1 nil)]))
      :else [:status status (subs text 0 (min 160 (count text)))])))
(defn- read-rows [name entity] ((a 'read-rows) name entity))
(defn- plain [conn name ^String needle]
  {:store ((a 'stored-containing) conn needle) :feed (str/includes? (:text ((a 'feed) name)) needle)})
(defn- protect! [name sealed]
  [(:status (reference/route name "v1" "protection" {"attributes" [":p/secret"] "sealed" sealed}))])
(defn- remove! [name entity]
  (let [r (reference/route name "v1" "erase" {"commandId" (str "rm-rt2r3-" (swap! counter inc))
                                              "selectors" [{"entityId" entity "attribute" ":p/secret"}]})]
    [(:status r) (get-in r [:body "code"])]))
(defn- compact
  "The compact map as the adapter sends it: every new row by its text (a born-retired one too), every retired row (new
  or older) by its retirement columns."
  [input]
  (let [new-ids (vec (get input "newIds")) fresh (set new-ids)
        retired (vec (for [w (get input "rows") :when (some? (get-in w ["retracted_at" "v"] (get w "retracted_at")))]
                       (select-keys w ["id" "entity_id" "entity_type" "retracted_at" "retracted_position" "retract_tx_id"])))
        older (remove fresh (map #(get-in % ["id" "v"]) retired))]
    (assoc input "rowMode" "texts" "rows" retired "rowOrder" (into new-ids older)
                 "rowTexts" (select-keys (get input "rowTexts") new-ids))))
(defn- post [name input form] (reference/send name (if (= form "compact") (compact input) input)))

(def forms ["compact" "rows"])
(def sealed-key (delay (byte-array 32 (byte 7))))

;; ---------------------------------------------------------------- 1. the SDK's shapes, stored (controls)

(deftest sdk-shapes-stored
  (doseq [form forms]
    (reference/in-scope
      (fn [name conn]
        (let [E1 (str "acct/a3/subject/n" (swap! counter inc)) E2 (str "acct/a3/subject/n" (swap! counter inc))
              A (frame conn {:facts [{:owner E1 :field ":a/f0" :type :string :value "one"}
                                     {:owner E2 :field ":a/f0" :type :string :value "two"}]})
              B (frame conn {:facts [{:owner E2 :field ":a/f1" :type :string :value "three"}] :no-command true})
              in (nested A B)
              reply (post name in form)
              r (line {:case "two journals, both naming E2 (journal-fast line 65)" :form form :save (outcome reply)
                       :readE2 (read-rows name E2) :historyE2 (history conn name E2)})]
          (is (= 200 (:status reply)) [form (:case r)]))))
    (reference/in-scope
      (fn [name conn]
        (let [E (str "acct/a3/subject/s" (swap! counter inc))
              A (frame conn {:facts [{:owner E :field ":a/f0" :type :string :value "journaled"}]})
              in (add-rows A [(fact-row A "maintenance" ":a/tail" "tail")])
              reply (post name in form)
              r (line {:case "one journal and an unjournaled SPI insert (journal-fast line 177)" :form form :save (outcome reply)
                       :readTail (read-rows name "maintenance") :historyTail (history conn name "maintenance")})]
          (is (= 200 (:status reply)) [form (:case r)]))))))

;; ---------------------------------------------------------------- 2. leaks: a protected value through a new shape

(deftest no-plain-copy-through-a-new-shape
  (with-redefs-fn {(requiring-resolve 'triplex.gateway.envelope/wrapping-key) sealed-key}
    (fn []
      (doseq [form forms server-clock [true false] sealed [true false]
              [label build]
              [["control: one journal records the protected fact (one Triples.transact)"
                (fn [conn S secret]
                  (frame conn {:facts [{:owner S :field ":p/secret" :type :string :value secret}
                                       {:owner S :field ":a/f0" :type :string :value "v"}]}))]
               ["control: two journals, the first records the protected fact, nothing retired"
                (fn [conn S secret]
                  (nested (frame conn {:facts [{:owner S :field ":p/secret" :type :string :value secret}
                                               {:owner S :field ":a/f0" :type :string :value "v"}]})
                          (frame conn {:facts [{:owner S :field ":a/f1" :type :string :value "after"}] :no-command true})))]
               ["born retired across two journals: the first asserts the protected fact, the second retires it"
                (fn [conn S secret]
                  (let [A (frame conn {:facts [{:owner S :field ":p/secret" :type :string :value secret}
                                               {:owner S :field ":a/f0" :type :string :value "v"}]})
                        id (fact-id A S ":p/secret")
                        B (frame conn {:retires [{:owner S :field ":p/secret" :pred {:id id :value secret :type :string}}]
                                       :facts [{:owner S :field ":a/f1" :type :string :value "after"}] :no-command true})]
                    (nested A B)))]
               ["the second journal's retract record of the born-retired fact carries the plain value in every key it may"
                (fn [conn S secret]
                  (let [A (frame conn {:facts [{:owner S :field ":p/secret" :type :string :value secret}
                                               {:owner S :field ":a/f0" :type :string :value "v"}]})
                        id (fact-id A S ":p/secret")
                        B (frame conn {:retires [{:owner S :field ":p/secret" :pred {:id id :value secret :type :string}}]
                                       :facts [{:owner S :field ":a/f1" :type :string :value "after"}] :no-command true})
                        in (nested A B)]
                    (edit-rows in #(and (change? %) (= "retract" (get (change-of %) "op")) (= id (get (change-of %) "tripleId")))
                               #(assoc % :value_json (json/write-str (merge (change-of %) {"value" {"type" "string" "value" (str secret " copy")}
                                                                                            "entityType" (str secret " copy")}))))))]
               ["the protected fact has no record (an SPI write) beside a journal that records another fact"
                (fn [conn S secret]
                  (let [A (frame conn {:facts [{:owner S :field ":a/f0" :type :string :value "v"}]})]
                    (add-rows A [(fact-row A S ":p/secret" secret)])))]
               ["the protected fact has no record and its entity is named by the journal of another fact"
                (fn [conn S secret]
                  (let [O (str S "-other")
                        A (frame conn {:facts [{:owner O :field ":a/f0" :type :string :value "v"}]})
                        tx (journal-of A)]
                    (add-rows A [(fact-row A S ":p/secret" secret)
                                 (journal-row A tx ":_tx/changed-entity" {:value_type "ref" :value_string S})])))]
               ["two journals; the second has no record and names the protected fact's entity, written unjournaled"
                (fn [conn S secret]
                  (let [A (frame conn {:facts [{:owner S :field ":a/f0" :type :string :value "v"}]})
                        B (frame conn {:facts [{:owner S :field ":a/f1" :type :string :value "w"}] :no-command true})
                        in (nested A B)
                        txB (journal-of B)]
                    (-> in (drop-rows #(and (change? %) (= txB (:entity_id %))))
                        (add-rows [(assoc (fact-row in S ":p/secret" secret) :recorded_position 2)]))))]]]
        (reference/in-scope
          (fn [name conn]
            (let [declared (protect! name sealed)
                  S (str "acct/a3/subject/p" (swap! counter inc))
                  secret (str "plain-r3-" (swap! counter inc))
                  in (cond-> (build conn S secret) (not server-clock) (assoc "assignRecordTime" false))
                  reply (post name in form)
                  before (plain conn name secret)
                  copy (plain conn name (str secret " copy"))
                  removal (remove! name S)
                  after (plain conn name secret)
                  r (line {:case label :form form :serverClock server-clock :sealed sealed :declared declared :save (outcome reply)
                           :before before :copyBefore copy :removal removal :after after
                           :read (read-rows name S) :history (history conn name S)})]
              ;; [first pass, 06:12] unsealed values are stored in clear by design and a removal does not delete them
              ;; from the store (only a sealed value's key is destroyed); for unsealed the counts are recorded and compared
              ;; with the controls (one journal recording the fact; two journals, no retirement), not asserted zero
              (when sealed
                (is (zero? (:store after)) [form server-clock sealed label "no plain copy in the store after the removal"]))
              (is (not (:feed after)) [form server-clock sealed label "no plain copy in the feed after the removal"])
              ;; sealed: no plain copy at all, before the removal either (a record keeps the value only as its row does)
              (when sealed
                (is (zero? (:store before)) [form server-clock label "sealed: no plain copy in the store before the removal"]))
              (is (zero? (:store copy)) [form server-clock sealed label "no client-written copy stored"]))))))))

;; ---------------------------------------------------------------- 3. lies: a history that names what did not change

(deftest what-a-journal-may-name
  (doseq [form forms
          [label build]
          [["a journal names an entity written only by an unjournaled row (no record of it anywhere)"
            (fn [conn E M V]
              (let [A (frame conn {:facts [{:owner E :field ":a/f0" :type :string :value "v"}]}) tx (journal-of A)]
                {:input (add-rows A [(fact-row A M ":a/tail" "spi")
                                     (journal-row A tx ":_tx/changed-entity" {:value_type "ref" :value_string M})])
                 :watch [E M]}))]
           ["a journal with no record at all names the save's entity"
            (fn [conn E M V]
              (let [A (frame conn {:facts [{:owner E :field ":a/f0" :type :string :value "v"}]})]
                {:input (drop-rows A change?) :watch [E]}))]
           ["the first journal names the second journal's entity, which it does not change"
            (fn [conn E M V]
              (let [A (frame conn {:facts [{:owner E :field ":a/f0" :type :string :value "v"}]})
                    B (frame conn {:facts [{:owner M :field ":a/f0" :type :string :value "w"}] :no-command true})
                    in (nested A B)]
                {:input (add-rows in [(journal-row in (journal-of A) ":_tx/changed-entity" {:value_type "ref" :value_string M})])
                 :watch [E M]}))]
           ["the first journal's record of its own fact moved to the second journal (the builder's 'which journal a record sits in')"
            (fn [conn E M V]
              (let [A (frame conn {:facts [{:owner E :field ":a/f0" :type :string :value "v"}]})
                    B (frame conn {:facts [{:owner M :field ":a/f0" :type :string :value "w"}] :no-command true})
                    in (nested A B)
                    txA (journal-of A) txB (journal-of B)]
                {:input (-> in
                            (drop-rows #(and (changed? %) (= txA (:entity_id %)) (= E (:value_string %))))
                            (edit-rows #(and (change? %) (= txA (:entity_id %))) #(assoc % :entity_id txB :tx_id txB :recorded_position 2))
                            (add-rows [(journal-row in txB ":_tx/changed-entity" {:value_type "ref" :value_string E :recorded_position 2})]))
                 :watch [E M]}))]
           ["a later save's record and changed-entity row attached to an earlier save's journal entity"
            (fn [conn E M V]
              {:before [(fn [conn] (frame conn {:facts [{:owner E :field ":a/f0" :type :string :value "first"}]}))]
               :input (fn [conn [first-save]]
                        (let [A (frame conn {:facts [{:owner M :field ":a/f0" :type :string :value "later"}]})
                              old-tx (journal-of first-save)]
                          (edit-rows A #(or (change? %) (changed? %)) #(assoc % :entity_id old-tx))))
               :watch [E M]})]
           ["a retirement sent with another account's entity, and the journal naming that entity"
            (fn [conn E M V]
              {:before [(fn [conn] (frame conn {:facts [{:owner V :field ":a/f0" :type :string :value "victim's"}]}))
                        (fn [conn] (frame conn {:facts [{:owner E :field ":a/f0" :type :string :value "first"}]}))]
               :input (fn [conn [_ first-save]]
                        (let [id (fact-id first-save E ":a/f0")
                              A (frame conn {:retires [{:owner E :field ":a/f0" :pred {:id id :value "first" :type :string}}]
                                             :facts [{:owner E :field ":a/f1" :type :string :value "second"}]})
                              tx (journal-of A)]
                          (-> A (edit-rows #(= id (:id %)) #(assoc % :entity_id V))
                              (add-rows [(journal-row A tx ":_tx/changed-entity" {:value_type "ref" :value_string V})]))))
               :watch [E V]})]
           ["control: the same retirement with its own entity (stored)"
            (fn [conn E M V]
              {:before [(fn [conn] (frame conn {:facts [{:owner E :field ":a/f0" :type :string :value "first"}]}))]
               :input (fn [conn [first-save]]
                        (let [id (fact-id first-save E ":a/f0")]
                          (frame conn {:retires [{:owner E :field ":a/f0" :pred {:id id :value "first" :type :string}}]
                                       :facts [{:owner E :field ":a/f1" :type :string :value "second"}]})))
               :watch [E]})]
           ["control: the second journal names an entity no row of the save writes (refused)"
            (fn [conn E M V]
              (let [A (frame conn {:facts [{:owner E :field ":a/f0" :type :string :value "v"}]})
                    B (frame conn {:facts [{:owner M :field ":a/f0" :type :string :value "w"}] :no-command true})
                    in (nested A B)]
                {:input (add-rows in [(journal-row in (journal-of B) ":_tx/changed-entity" {:value_type "ref" :value_string V :recorded_position 2})])
                 :refused true :watch [V]}))]
           ["control: the same change recorded in both journals (refused)"
            (fn [conn E M V]
              (let [A (frame conn {:facts [{:owner E :field ":a/f0" :type :string :value "v"}]})
                    B (frame conn {:facts [{:owner M :field ":a/f0" :type :string :value "w"}] :no-command true})
                    in (nested A B)
                    c (first (filter #(and (change? %) (= (journal-of A) (:entity_id %))) (decoded in)))]
                {:input (add-rows in [(assoc c :id (str "rt2r3d" (swap! counter inc)) :entity_id (journal-of B) :recorded_position 2)
                                      (journal-row in (journal-of B) ":_tx/changed-entity" {:value_type "ref" :value_string E :recorded_position 2})])
                 :refused true :watch [E]}))]]]
    (reference/in-scope
      (fn [name conn]
        (let [E (str "acct/a3/subject/e" (swap! counter inc)) M (str "acct/a3/subject/m" (swap! counter inc))
              V (str "acct/v9/subject/victim" (swap! counter inc))
              {:keys [input before watch refused]} (build conn E M V)
              ;; each earlier save is framed on the head as it stands just before it is sent
              befores (reduce (fn [acc f] (let [in (f conn)] (conj acc [in (outcome (post name in form))]))) [] before)
              before-replies (mapv second befores)
              input (if (fn? input) (input conn (mapv first befores)) input)
              reply (post name input form)
              r (line {:case label :form form :before before-replies :save (outcome reply)
                       :histories (into {} (for [e watch] [e (history conn name e)]))
                       :feedNaming (into {} (for [e watch] [e (feed-naming name e)]))
                       :reads (into {} (for [e watch] [e (read-rows name e)]))})]
          (is (every? #(= 200 (first %)) before-replies) [form label "the saves before"])
          (when refused (is (= 400 (:status reply)) [form label "refused"]))
          (when (str/starts-with? label "control: the same retirement") (is (= 200 (:status reply)) [form label])))))))

;; ---------------------------------------------------------------- 4. RT2R3-1: a journal names only what its own transaction writes

(defn- read-at
  "The entity's live rows read at a recorded position (the read route with a pinned basis)."
  [name entity p]
  (let [r (reference/route name "v1" "read" {"entityIds" [entity] "basis" {"validAt" 5.0 "recordedPosition" p}})]
    [(:status r) (vec (for [row (get-in r [:body "rows"]) :when (nil? (get-in row ["retracted_at" "v"]))]
                        [(get-in row ["attribute" "v"]) (get-in row ["value_string" "v"]) (get-in row ["recorded_position" "v"])]))]))

(deftest rt2r3-1-a-journal-names-only-what-its-own-transaction-writes
  ;; Two journals in one save, as two Triples.transact calls in one withTransaction send them: the first (position 1)
  ;; records E's fact, the second (position 2) records M's. The first journal also names M, which only the second
  ;; journal's transaction changed. Fails on d4a6b9b16 (stored; M's history then lists position 1); passes once the
  ;; rule requires a changed-entity row beyond the journal's records to name an entity its own transaction writes.
  (doseq [form forms]
    (reference/in-scope
      (fn [name conn]
        (let [E (str "acct/a3/subject/e" (swap! counter inc)) M (str "acct/a3/subject/m" (swap! counter inc))
              A (frame conn {:facts [{:owner E :field ":a/f0" :type :string :value "v"}]})
              B (frame conn {:facts [{:owner M :field ":a/f0" :type :string :value "w"}] :no-command true})
              in (nested A B)
              in (add-rows in [(journal-row in (journal-of A) ":_tx/changed-entity" {:value_type "ref" :value_string M})])
              sent (if (= form "compact") (compact in) in)
              _ (println "RT2R3_REQUEST" form (json/write-str sent))
              reply (reference/send name sent)
              r (line {:case "RT2R3-1: the first journal names the second journal's entity" :form form :save (outcome reply)
                       :historyM (history conn name M) :feedNamingM (feed-naming name M)
                       :readM1 (read-at name M 1) :readM2 (read-at name M 2)})]
          (is (= 400 (:status reply)) [form "RT2R3-1: refused (a journal names an entity only another journal of the save changed)"]))))
    ;; controls, each on a fresh database: the same save without the extra row (the SDK's shape), and a journal naming
    ;; an entity its own transaction writes without a record of it (the XQ4 loader's and an SPI row's shape): stored
    (reference/in-scope
      (fn [name conn]
        (let [E (str "acct/a3/subject/e" (swap! counter inc)) M (str "acct/a3/subject/m" (swap! counter inc))
              ok (post name (nested (frame conn {:facts [{:owner E :field ":a/f1" :type :string :value "v2"}]})
                                    (frame conn {:facts [{:owner M :field ":a/f1" :type :string :value "w2"}] :no-command true}))
                       form)]
          (line {:case "RT2R3-1 control: the SDK's two-journal save" :form form :save (outcome ok)})
          (is (= 200 (:status ok)) [form "RT2R3-1 control: the SDK's two-journal save"]))))
    (reference/in-scope
      (fn [name conn]
        (let [E (str "acct/a3/subject/e" (swap! counter inc)) M (str "acct/a3/subject/m" (swap! counter inc))
              A3 (frame conn {:facts [{:owner E :field ":a/f2" :type :string :value "v3"}]})
              A3 (add-rows A3 [(fact-row A3 M ":a/tail" "own transaction")
                               (journal-row A3 (journal-of A3) ":_tx/changed-entity" {:value_type "ref" :value_string M})])
              ok (post name A3 form)]
          (line {:case "RT2R3-1 control: a journal names an entity its own transaction writes (no record)" :form form :save (outcome ok)})
          (is (= 200 (:status ok)) [form "RT2R3-1 control: a journal names an entity its own transaction writes"]))))))

(defn main []
  (let [res (clojure.test/run-tests 'rt2r3-attack3)]
    (println "RT2R3_RESULT" (json/write-str {:test (:test res) :pass (:pass res) :fail (:fail res) :error (:error res)
                                            :settings (into (sorted-map) (filter (fn [[k]] (str/starts-with? k "TX2_")) (System/getenv)))}))
    (shutdown-agents)
    (System/exit (if (zero? (+ (:fail res) (:error res))) 0 1))))
