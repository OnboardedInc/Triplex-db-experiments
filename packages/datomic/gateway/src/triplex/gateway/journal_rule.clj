(ns triplex.gateway.journal-rule
  "[DX-RT2, RT1 review R1-3] A save's journal must describe the save's own facts.

  envelope/protect seals a journal change record's value only when the record's own `attribute` is protected, and
  nothing compared a record with the fact it describes. So a client that writes its own journal could keep a plain copy
  of a sealed value past a removal on request (the record names the protected row under another attribute; the value
  copied into another key; a second record whose attribute is misspelled), and could make the change feed name another
  account's entity or show a value no read ever had. The rule, on every new journal row of a save (entity type
  `_Transaction`), before anything is checked or sealed:
  - a `:_tx/change` record is a JSON object with only the keys the SDK writes (core `transactionChangeFromTriple`):
    `op`, `tripleId`, `entityId`, `attribute`, `entityType`, `value`, `validFrom`, `validTo`, `recordedAt`,
    `retractedAt`, `assertionTxId`, `retractionTxId`; `op` is `assert` or `retract` (`erase` records are the gateway's
    own and never come from a client);
  - an `assert` record names by `tripleId` a new business row of this save, and its `entityId`, `attribute` and
    `value` equal that row's (the value as the change feed and the commit function read a row: commit.clj
    `recorded-row`);
  - a `retract` record names by `tripleId` a row this save retires (an older row or a born-retired new one), and its
    `entityId` and `attribute` equal that row's (an older row's attribute read from its stored text). Its value is not
    compared: under the server's record clock the commit function replaces it with the stored row's (commit.clj
    `change-code`), and with the attribute equal, envelope/protect seals it;
  - a `:_tx/changed-entity` row names an entity this save writes or retires.
  Otherwise the save is refused `400` before anything is submitted. With the attribute equal to the fact's, sealing by
  attribute seals every journal copy of a protected value.

  Loaded with the answer path (main/answer-path-namespaces), and resolved lazily from storage/tx-data, so no stored
  function's generated names move."
  (:require [clojure.data.json :as json] [triplex.gateway.codec :as codec] [triplex.gateway.lean :as lean]))

(def sdk-keys #{"op" "tripleId" "entityId" "attribute" "entityType" "value" "validFrom" "validTo" "recordedAt"
                "retractedAt" "assertionTxId" "retractionTxId"})

(defn- refuse! [why] (codec/invalid (str "A journal record must describe this save's facts: " why)))

(defn- journal? [row] (= "_Transaction" (:entity_type row)))

(defn- same?
  "Deep equality with numbers compared by value (two doubles by their raw bits; otherwise exactly)."
  [a b]
  (cond
    (and (number? a) (number? b))
    (if (and (instance? Double a) (instance? Double b))
      (== (Double/doubleToRawLongBits (double a)) (Double/doubleToRawLongBits (double b)))
      (and (not (and (instance? Double a) (= Long/MIN_VALUE (Double/doubleToRawLongBits (double a)))))
           (not (and (instance? Double b) (= Long/MIN_VALUE (Double/doubleToRawLongBits (double b)))))
           (zero? (.compareTo (if (instance? Double a) (java.math.BigDecimal. (double a)) (java.math.BigDecimal. (biginteger a)))
                              (if (instance? Double b) (java.math.BigDecimal. (double b)) (java.math.BigDecimal. (biginteger b)))))))
    (and (map? a) (map? b)) (and (= (set (keys a)) (set (keys b))) (every? #(same? (get a %) (get b %)) (keys a)))
    (and (sequential? a) (sequential? b)) (and (= (count a) (count b)) (every? true? (map same? a b)))
    :else (= a b)))

(defn row-value
  "A decoded row's value as a change record carries it (commit.clj recorded-row)."
  [row]
  (let [kind (:value_type row)
        n (fn [x] (if (= "-0" x) -0.0 x))
        value (case kind
                ("ref" "integer" "string" "blob") (:value_string row)
                "number" (n (:value_number row))
                "boolean" (some-> (:value_boolean row) double zero? not)
                "datetime" (n (:value_datetime row))
                "json" (json/read-str (:value_json row))
                ::unknown)]
    (if (= "blob" kind)
      (merge (json/read-str (:value_json row)) {"type" kind "value" value})
      {"type" kind "value" value})))

(defn- stored-attribute [db id]
  (when-let [datom (lean/by-id db id)] (:attribute (lean/decode (:v datom)))))

(defn check!
  "Refuses (400) a save whose journal does not describe its facts. `rows` are the save's decoded rows, `new-ids` its
  new row IDs."
  [db rows new-ids]
  (let [journal-rows (filter #(and (journal? %) (new-ids (:id %))) rows)]
    (when (seq journal-rows)
      (let [business (remove journal? rows)
            ;; new rows, a born-retired one included (the SDK journals its assertion and its retraction)
            fresh (into {} (keep (fn [r] (when (new-ids (:id r)) [(:id r) r]))) business)
            retired (into {} (keep (fn [r] (when (:retracted_at r) [(:id r) r]))) business)
            entities (set (map :entity_id business))]
        (doseq [j journal-rows]
          (case (:attribute j)
            ":_tx/change"
            (let [c (try (json/read-str (:value_json j)) (catch Exception _ ::bad))]
              (when-not (map? c) (refuse! "a change record is a JSON object"))
              (when-not (every? sdk-keys (keys c)) (refuse! "a change record has only the SDK's keys"))
              (case (get c "op")
                "assert" (let [r (get fresh (get c "tripleId"))]
                           (when-not r (refuse! "an assert record names a new row of this save"))
                           (when-not (and (= (:entity_id r) (get c "entityId")) (= (:attribute r) (get c "attribute")))
                             (refuse! "an assert record names its row's entity and attribute"))
                           (when-not (same? (row-value r) (get c "value"))
                             (refuse! "an assert record carries its row's value")))
                "retract" (let [id (get c "tripleId") r (get retired id)]
                            (when-not r (refuse! "a retract record names a row this save retires"))
                            (when-not (= (:entity_id r) (get c "entityId"))
                              (refuse! "a retract record names its row's entity"))
                            (when-not (= (or (:attribute r) (stored-attribute db id)) (get c "attribute"))
                              (refuse! "a retract record names its row's attribute")))
                (refuse! "a change record's op is assert or retract")))
            ":_tx/changed-entity"
            (when-not (contains? entities (:value_string j))
              (refuse! "a changed-entity row names an entity this save writes"))
            nil))))))
