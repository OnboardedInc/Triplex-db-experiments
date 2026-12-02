(ns rt2-journal-audit
  "[DX-RT2, RT1 review R1-3 and R1-4] The read-only audit of stored journal records against the facts they describe.

  One peer pass over the current journal rows (`:triplex.entity/row` datoms whose text has entity type `_Transaction`,
  attributes `:_tx/change` and `:_tx/changed-entity`). Nothing is written (no transact; the report carries the basis t
  before and after). Rules:
    keys           a change record is a JSON object with only the SDK's keys (journal_rule.clj `sdk-keys`), or one of
                   the gateway's own `erase` records (op `erase`, with `erasureSeq`);
    target         an `assert` or `retract` record names by `tripleId` a row the store holds or held (history), with
                   the record's `entityId` and `attribute`;
    value          an `assert` record's value is its row's as first written (history), unless the row's attribute is
                   under a sealed declaration (then the row holds a token and the sealed rule applies);
    sealed         under a sealed declaration, every record whose own attribute or whose row's attribute is protected,
                   and that carries a `value`, carries the envelope token for its tripleId (or a removed value); and no
                   record carries any key other than the SDK's (a copy of a value under another key fails `keys`);
    changed-entity a journal's `:_tx/changed-entity` rows are distinct, name every entity its change records name, and
                   name only entities those records name or rows this journal's save wrote or retired [third pass];
    count          no change (`op`, `tripleId`) is recorded twice in a journal; a row with no record is not reported
                   (the SDK's maintenance and SPI writes have none) [third pass].
  What it cannot do: recover a value a client wrote in place of its fact when the store holds nothing else (a
  self-consistent forgery). The report names rules, counts and journal row IDs (at most five per rule), never a value.
  Fails (a disagreeing count of at least 1, `declarationUnreadable`) when the database holds a protection ledger and
  its declaration cannot be read.
    (rt2-journal-audit/audit db {:name <database>})   or   {:protected #{...} :sealed true}"
  (:require [clojure.data.json :as json] [datomic.api :as d] [triplex.gateway.lean :as lean])
  (:import [java.math BigDecimal BigInteger MathContext RoundingMode]))

(def sdk-keys #{"op" "tripleId" "entityId" "attribute" "entityType" "value" "validFrom" "validTo" "recordedAt"
                "retractedAt" "assertionTxId" "retractionTxId"})
(defn token [id] (str "triplex-sealed-v1/" id))

(defn- row-value [row]
  (let [kind (:value_type row) n (fn [x] (if (= "-0" x) -0.0 x))
        value (case kind
                ("ref" "integer" "string" "blob") (:value_string row)
                "number" (n (:value_number row))
                "boolean" (some-> (:value_boolean row) double zero? not)
                "datetime" (n (:value_datetime row))
                "json" (try (json/read-str (:value_json row)) (catch Exception _ ::bad))
                ::unknown)]
    (if (= "blob" kind) (merge (try (json/read-str (:value_json row)) (catch Exception _ {})) {"type" kind "value" value})
        {"type" kind "value" value})))


;; [second pass] The rule's comparisons, copied (journal_rule.clj `shortest`, `same?`, `record-of`) so the audit reads
;; any database without the gateway code it audits.
(defn- shortest
  "The decimal JavaScript prints for a finite double (Number::toString): the fewest significant digits that read back
  as the same double, the closest such decimal, ties to even."
  ^BigDecimal [^double d]
  (if (zero? d) BigDecimal/ZERO
    (let [exact (BigDecimal. d)]
      (loop [p 1]
        (let [ok (fn [^RoundingMode mode]
                   (let [r (.round exact (MathContext. (int p) mode))] (when (== (.doubleValue r) d) r)))
              down (ok RoundingMode/DOWN) up (ok RoundingMode/UP)]
          (cond
            (and down up) (let [dd (.abs (.subtract exact ^BigDecimal down)) du (.abs (.subtract exact ^BigDecimal up))
                                c (.compareTo dd du)]
                            (cond (neg? c) down (pos? c) up
                                  :else (.round exact (MathContext. (int p) RoundingMode/HALF_EVEN))))
            (or down up) (or down up)
            :else (recur (inc p))))))))

(defn- decimal ^BigDecimal [x]
  (cond (instance? Double x) (shortest (double x))
        (instance? Float x) (shortest (double x))
        (instance? BigDecimal x) x
        (instance? clojure.lang.BigInt x) (BigDecimal. (.toBigInteger ^clojure.lang.BigInt x))
        (instance? BigInteger x) (BigDecimal. ^BigInteger x)
        :else (BigDecimal/valueOf (long x))))

(defn- same?
  "Deep equality; two numbers agree when they denote the same decimal, a double read as the SDK prints it (`shortest`)."
  [a b]
  (cond
    (and (number? a) (number? b)) (zero? (.compareTo (decimal a) (decimal b)))
    (and (map? a) (map? b)) (and (= (set (keys a)) (set (keys b))) (every? #(same? (get a %) (get b %)) (keys a)))
    (and (sequential? a) (sequential? b)) (and (= (count a) (count b)) (every? true? (map same? a b)))
    :else (= a b)))

(defn- read-json [^String text] (json/read-str text :bigdec true))

(def ^:private row-keys ["recordedAt" "validFrom" "validTo" "entityType" "assertionTxId"])
(defn- record-of
  "A decoded row as a change record carries it (commit.clj `recorded-row`): the keys of `row-keys` the row has."
  [row]
  (let [kind (:value_type row)
        n (fn [x] (if (= "-0" x) -0.0 x))
        value (case kind
                ("ref" "integer" "string" "blob") (:value_string row)
                "number" (n (:value_number row))
                "boolean" (some-> (:value_boolean row) double zero? not)
                "datetime" (n (:value_datetime row))
                "json" (some-> (:value_json row) read-json)
                ::unknown)]
    (cond-> {"entityId" (:entity_id row) "attribute" (:attribute row)
             "value" (if (= "blob" kind)
                       (merge (some-> (:value_json row) read-json) {"type" kind "value" value})
                       {"type" kind "value" value})
             "recordedAt" (n (:recorded_at row)) "validFrom" (n (:valid_from row))}
      (some? (:valid_to row)) (assoc "validTo" (n (:valid_to row)))
      (:entity_type row) (assoc "entityType" (:entity_type row))
      (:tx_id row) (assoc "assertionTxId" (:tx_id row)))))


(defn- first-written
  "The row with this ID as first written (the earliest asserted text in history), decoded; nil when the store never
  held it."
  [hist id]
  (let [p (lean/prefix id)
        texts (for [x (d/index-range hist :triplex.entity/row p nil) :while (.startsWith ^String (:v x) p) :when (:added x)] x)]
    (when-let [x (first (sort-by :tx texts))] (try (lean/decode (:v x)) (catch Exception _ nil)))))

(defn audit [db {:keys [name protected sealed]}]
  (let [declared (cond (some? protected) {:protected (set protected) :sealed (boolean sealed)}
                       name (let [cut (try ((requiring-resolve 'triplex.gateway.privacy/cut) name db) (catch Exception _ nil))
                                  ledger (try ((requiring-resolve 'triplex.gateway.privacy/managed?) name db) (catch Exception _ true))]
                              {:protected (set (:attrs cut)) :sealed (boolean (:sealed cut)) :unreadable (boolean (and ledger (nil? cut)))})
                       :else {:protected #{} :sealed false})
        {:keys [protected sealed]} declared
        hist (d/history db) t0 (d/basis-t db)
        all-rows (for [x (if (d/entid db :triplex.entity/row) (d/datoms db :aevt :triplex.entity/row) [])
                       :let [row (try (lean/decode (:v x)) (catch Exception _ nil))] :when row]
                   row)
        journal (filter #(and (= "_Transaction" (:entity_type %))
                              (#{":_tx/change" ":_tx/changed-entity" ":_tx/instant"} (:attribute %))) all-rows)
        by-journal (group-by :entity_id journal)
        ;; [second pass, RT2-3] the rows each journal's save wrote (tx_id) and retired (retract_tx_id)
        written-by (group-by :tx_id (remove #(= "_Transaction" (:entity_type %)) all-rows))
        retired-by (group-by :retract_tx_id
                             (concat (filter :retract_tx_id (remove #(= "_Transaction" (:entity_type %)) all-rows))
                                     (for [x (if (d/entid db :triplex.entity/retired) (d/datoms db :aevt :triplex.entity/retired) [])
                                           :let [r (try (lean/retirement (:v x)) (catch Exception _ nil))] :when r] r)))
        result (reduce
                 (fn [acc [tx rows]]
                   (let [changes (keep (fn [r] (when (= ":_tx/change" (:attribute r))
                                                 [r (try (read-json (:value_json r)) (catch Exception _ ::bad))])) rows)
                         named (set (keep (fn [[_ c]] (when (map? c) (get c "entityId"))) changes))
                         instant (some #(when (= ":_tx/instant" (:attribute %)) (:value_datetime %)) rows)
                         erase-journal (some (fn [[_ c]] (and (map? c) (= "erase" (get c "op")))) changes)
                         counts (frequencies (keep (fn [[_ c]] (when (map? c) [(get c "op") (get c "tripleId")])) changes))
                         flag (fn [acc rule id] (-> acc (update-in [:byRule rule] (fnil inc 0))
                                                    (update-in [:examples rule] #(if (< (count %) 5) (conj (or % []) id) %))))]
                     (as-> acc acc
                       (reduce (fn [acc [r c]]
                                 (let [broken
                                       (if-not (map? c) #{"keys"}
                                         (let [op (get c "op") gateway-erase (and (= "erase" op) (contains? c "erasureSeq"))
                                               target (when (#{"assert" "retract"} op) (first-written hist (get c "tripleId")))
                                               attr-protected (or (contains? protected (get c "attribute"))
                                                                  (contains? protected (:attribute target)))]
                                           (cond-> #{}
                                             (not (or gateway-erase (and (#{"assert" "retract"} op) (every? sdk-keys (keys c))))) (conj "keys")
                                             ;; [second pass, RT2-1] a retraction's keys on a retract only, and always there
                                             (and (#{"assert" "retract"} op)
                                                  (not= (= "retract" op) (contains? c "retractedAt") (contains? c "retractionTxId")))
                                             (conj "keys")
                                             ;; [second pass, RT2-1, RT2-2, RT2-4] every row-derived key is the row's own (a
                                             ;; retract's value too), present exactly when the row has it; a retract's
                                             ;; retractionTxId is this journal's and its retractedAt this journal's instant
                                             (and target (#{"assert" "retract"} op)
                                                  (let [e (record-of target)
                                                        value-judged (and (= "retract" op) (not (and sealed attr-protected))
                                                                          (not= "erased" (:value_type target))
                                                                          (not= "erased" (get-in c ["value" "type"])))]
                                                    (or (some #(not (and (= (contains? c %) (contains? e %)) (same? (get c %) (get e %)))) row-keys)
                                                        (and value-judged (not (same? (get c "value") (get e "value"))))
                                                        ;; [fourth pass, RT2R3-2] an assert record sits in its
                                                        ;; row's transaction's journal
                                                        (and (= "assert" op) (contains? e "assertionTxId")
                                                             (not= tx (get e "assertionTxId")))
                                                        (and (= "retract" op)
                                                             (or (not= tx (get c "retractionTxId"))
                                                                 (and instant (not (same? instant (get c "retractedAt")))))))))
                                             (conj "fields")
                                             (and (#{"assert" "retract"} op)
                                                  (not (and target (= (:entity_id target) (get c "entityId"))
                                                            (= (:attribute target) (get c "attribute")))))
                                             (conj "target")
                                             (and (= "assert" op) target (not (and sealed attr-protected)) (contains? c "value")
                                                  ;; a removal on request rewrites both the row and its records
                                                  (not= "erased" (:value_type target)) (not= "erased" (get-in c ["value" "type"]))
                                                  (not (same? (row-value target) (get c "value"))))
                                             (conj "value")
                                             (and sealed attr-protected (contains? c "value")
                                                  (= "string" (get-in c ["value" "type"]))
                                                  (not= (token (get c "tripleId")) (get-in c ["value" "value"])))
                                             (conj "sealed"))))]
                                   (cond-> (update acc :records inc)
                                     (seq broken) (update :disagreeing inc)
                                     (seq broken) (as-> a (reduce #(flag %1 %2 (:id r)) a broken)))))
                               acc changes)
                       (let [entities (filter #(= ":_tx/changed-entity" (:attribute %)) rows)
                             seen (frequencies (map :value_string entities))]
                         (as-> acc acc
                           ;; [third pass] a changed-entity row names an entity its journal's records name, or one
                           ;; this journal's save wrote or retired without a record (the SDK's unjournaled writes)
                           (reduce (fn [acc r]
                                     (if (and (or (contains? named (:value_string r))
                                                  (some #(= (:value_string r) (:entity_id %)) (concat (get written-by tx) (get retired-by tx))))
                                              (= 1 (seen (:value_string r))))
                                       (update acc :records inc)
                                       (-> acc (update :records inc) (update :disagreeing inc) (flag "changed-entity" (:id r)))))
                                   acc entities)
                           ;; [second pass, RT2-3] every entity a record names has its changed-entity row
                           (reduce (fn [acc entity] (-> acc (update :disagreeing inc) (flag "changed-entity" (str tx " " entity))))
                                   acc (remove seen named))))
                       ;; [third pass] no change recorded twice in a journal (a row with no record is the SDK's
                       ;; unjournaled maintenance or SPI write; the removal's own journals are skipped)
                       (if erase-journal acc
                         (reduce (fn [acc [op id]] (-> acc (update :disagreeing inc) (flag "count" (str op " " id))))
                                 acc (for [[k n] counts :when (> n 1)] k))))))
                 {:records 0 :disagreeing 0 :byRule {} :examples {}}
                 by-journal)]
    (cond-> (assoc result :journals (count by-journal) :basisT t0 :basisTAfter (d/basis-t db)
                          :protectedAttributes (count protected) :sealed sealed)
      (:unreadable declared) (assoc :declarationUnreadable true :disagreeing (inc (:disagreeing result))))))

(defn print-report [label report] (println "DX-RT2_JOURNAL_AUDIT" (json/write-str (assoc report :label label))) report)

(defn audit-all
  "Every database behind a URI template (`{db}` in place of the name): one line each and a total; returns the number
  of disagreeing records."
  [template]
  (let [names (sort (d/get-database-names (.replace ^String template "{db}" "*")))
        reports (doall (for [n names :when (not= n "tx2-health")]
                         (print-report n (audit (d/db (d/connect (.replace ^String template "{db}" n))) {:name n}))))
        total {:databases (count reports) :records (reduce + (map :records reports))
               :disagreeing (reduce + (map :disagreeing reports)) :byRule (apply merge-with + {} (map :byRule reports))}]
    (println "DX-RT2_JOURNAL_AUDIT_TOTAL" (json/write-str total))
    (:disagreeing total)))
