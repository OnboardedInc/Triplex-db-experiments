(ns triplex.gateway.journal-rule
  "[DX-RT2, RT1 review R1-3; second pass, RT2 review RT2-1 to RT2-4; third pass, the shapes the SDK's live files build]
  A save's journal must describe the save's own facts.

  envelope/protect seals a journal change record's `value` only when the record's own `attribute` is protected, and
  nothing compared a record with the fact it describes. So a client that writes its own journal could keep a plain copy
  of a sealed value past a removal on request (under another attribute, under another key, in a second record, in any
  key the SDK writes other than `value`, or in a retract record's value under the client's clock), make the change feed
  name another account's entity, show a value no read ever had, or miss or double count a change.

  The SDK's writer (core `store/transactionMetadata.ts` `transactionChangeFromTriple` and `metadataInputs`) writes, per
  saved or retired row, one `:_tx/change` record with exactly these keys: `op`, `tripleId`, `entityId`, `attribute`,
  `value`, `validFrom`, `recordedAt` always; `entityType`, `validTo`, `assertionTxId` when the row has them;
  `retractedAt` (the save's instant) and `retractionTxId` (the save's ID) on a retract only. And one
  `:_tx/changed-entity` row per distinct `entityId` of the records. A save whose meta suppresses the journal writes no
  journal row at all. The rule, on a save with any new journal row (entity type `_Transaction`), before anything is
  checked or sealed:
  - every record is a JSON object of the writer's keys, `op` `assert` or `retract` (`erase` records are the gateway's
    own, written by the removal, never through a save);
  - an `assert` record names a new business row of this save (a born-retired one included), carries no `retractedAt`
    or `retractionTxId`, and every other key equals that row's: entity, attribute, value (as commit.clj `recorded-row`
    reads a row), entity type, both valid times, recorded time, assertion transaction ID, each present exactly when the
    row has it;
  - a `retract` record names a row this save retires (an older row or a born-retired new one), with that row's entity
    and attribute, and its `retractedAt` and `retractionTxId` equal to the save's retirement of that row. Its other
    keys (value, both valid times, recorded time, entity type, assertion transaction ID) are replaced here with the
    retired row's own, as the commit function does under the server's record clock (commit.clj `change-code`), now under
    both clocks and before sealing, so whatever a client wrote there is never stored;
  - no change is recorded twice (the same `op` and `tripleId`). A row with no record is stored: the SDK's maintenance
    and SPI writes take a position without a journal, alone or beside journaled writes in one save [third pass];
  - per journal (one save may carry several: each `Triples.transact` inside one adapter `withTransaction` writes its own
    journal entity, and two may name the same entity) [third pass]: its `:_tx/changed-entity` rows are distinct, include
    every entity its own records name, and name only entities this save writes (a new or a retired row's). Their order
    is not judged (the feed reads a journal as a set).
  - numbers compare as the SDK prints a double (JavaScript's shortest round-trip decimal): two spellings agree when
    they denote the same decimal number, so `590295810358705700000` matches the double 2^69 and `9007199254740993` does
    not match 9007199254740992.
  Otherwise the save is refused `400` before anything is submitted.

  Outside the rule by design: a journal attribute the SDK does not write (for example `:_tx/memo`) is an ordinary
  unprotected field of the transaction entity; a secret written there is the same as a secret written under any
  unprotected attribute.

  Required by storage.clj, last in its ns form (after every namespace whose stored code is compared), so it is loaded
  before any save can call it and no stored function's generated names move. It requires only namespaces storage has
  loaded before it."
  (:require [clojure.data.json :as json] [triplex.gateway.codec :as codec] [triplex.gateway.privacy :as privacy])
  (:import [java.math BigDecimal BigInteger MathContext RoundingMode]))

(def sdk-keys #{"op" "tripleId" "entityId" "attribute" "entityType" "value" "validFrom" "validTo" "recordedAt"
                "retractedAt" "assertionTxId" "retractionTxId"})
(def row-keys
  "The keys a record takes from its row (commit.clj `recorded-row`)."
  ["entityId" "attribute" "value" "recordedAt" "validFrom" "validTo" "entityType" "assertionTxId"])

(defn- refuse! [why] (codec/invalid (str "A journal record must describe this save's facts: " why)))

(defn- journal? [row] (= "_Transaction" (:entity_type row)))

(defn- read-json [^String text] (json/read-str text :bigdec true))

(defn shortest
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

(defn same?
  "Deep equality; two numbers agree when they denote the same decimal, a double read as the SDK prints it (`shortest`)."
  [a b]
  (cond
    (and (number? a) (number? b)) (zero? (.compareTo (decimal a) (decimal b)))
    (and (map? a) (map? b)) (and (= (set (keys a)) (set (keys b))) (every? #(same? (get a %) (get b %)) (keys a)))
    (and (sequential? a) (sequential? b)) (and (= (count a) (count b)) (every? true? (map same? a b)))
    :else (= a b)))

(defn record-of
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

(defn- check-assert! [c r]
  (when-not r (refuse! "an assert record names a new row of this save"))
  (when (or (contains? c "retractedAt") (contains? c "retractionTxId"))
    (refuse! "an assert record carries no retraction"))
  (let [expected (record-of r)]
    (when-not (and (= (get c "entityId") (get expected "entityId")) (= (get c "attribute") (get expected "attribute")))
      (refuse! "an assert record names its row's entity and attribute"))
    (when-not (same? (get c "value") (get expected "value"))
      (refuse! "an assert record carries its row's value"))
    (doseq [k ["recordedAt" "validFrom" "validTo" "entityType" "assertionTxId"]]
      (when-not (and (= (contains? c k) (contains? expected k)) (same? (get c k) (get expected k)))
        (refuse! (str "an assert record's " k " is its row's"))))))

(defn- check-retract! [c retirement prior]
  (when-not retirement (refuse! "a retract record names a row this save retires"))
  (when (and prior (not (and (= (get c "entityId") (get prior "entityId")) (= (get c "attribute") (get prior "attribute")))))
    (refuse! "a retract record names its row's entity and attribute"))
  (when-not (and (contains? c "retractedAt") (same? (get c "retractedAt") (:retracted_at retirement)))
    (refuse! "a retract record's retractedAt is its row's retirement"))
  (when-not (and (contains? c "retractionTxId") (= (get c "retractionTxId") (:retract_tx_id retirement)))
    (refuse! "a retract record's retractionTxId is this save's")))

(defn check!
  "Refuses (400) a save whose journal does not describe its facts, and returns {:input :rows} with each retract record's
  row-derived keys replaced by the retired row's own (texts re-encoded). `rows` are the save's decoded rows, `new-ids`
  its new row IDs, `stored` reads an older row as `record-of` gives it (nil when this peer does not see it), `lean`
  whether the scope is lean.

  A retired row this peer does not see yet (created by an earlier save of the same group batch, or committed through
  another gateway this peer has not caught up with) is not refused: the commit decides, and a row that does not exist
  conflicts there. Under the server's clock on a lean scope the commit function replaces the record from the row it
  reads in the transaction (commit.clj `change-code`), so the record passes as sent. Under the client's clock, or on a
  legacy scope, nothing would replace it, so the save is answered 409 CasConflict (`TRIPLEX_CONFLICT`), which the SDK
  retries after reading again, as the commit answers a retirement of a row it does not hold."
  [input rows new-ids stored lean]
  (let [journal-rows (filter #(and (journal? %) (new-ids (:id %))) rows)]
    (if (empty? journal-rows)
      {:input input :rows rows}
      (let [_ (doseq [[tx js] (group-by :entity_id journal-rows)]
                ;; [fourth pass, RT2 review 3 RT2R3-3] Every new journal row belongs to a journal this save creates: its
                ;; `:_tx/position` row is new in the save (every writer's journal carries one: core metadataInputs, the
                ;; XQ4 loader, the lab frames). A row added to an earlier save's journal entity would be stored and the
                ;; commit would mark the whole database's feed irregular (storage.clj, the journal markers), which declines
                ;; every entity's history and the feed from then on.
                (when-not (some #(= ":_tx/position" (:attribute %)) js)
                  (refuse! (str "a journal row belongs to a journal this save creates (no :_tx/position row of " tx
                                " in this save)"))))
            business (remove journal? rows)
            ;; new rows, a born-retired one included (the SDK journals its assertion and its retraction)
            fresh (into {} (keep (fn [r] (when (new-ids (:id r)) [(:id r) r]))) business)
            retired (into {} (keep (fn [r] (when (:retracted_at r) [(:id r) r]))) business)
            changes (filter #(= ":_tx/change" (:attribute %)) journal-rows)
            records (into {} (for [j changes]
                               (let [c (try (read-json (:value_json j)) (catch Exception _ ::bad))]
                                 (when-not (map? c) (refuse! "a change record is a JSON object"))
                                 (when-not (every? sdk-keys (keys c)) (refuse! "a change record has only the SDK's keys"))
                                 (when-not (#{"assert" "retract"} (get c "op")) (refuse! "a change record's op is assert or retract"))
                                 (when-not (string? (get c "tripleId")) (refuse! "a change record names a row"))
                                 [(:id j) c])))
            journal-of (into {} (map (juxt :id :entity_id)) changes)
            _ (doseq [[jid c] records]
                ;; [fourth pass, RT2R3-2] a record sits in the journal of the transaction that made its change: an assert
                ;; record in the journal its row's `tx_id` names, a retract record in the journal its `retractionTxId`
                ;; names (core transactionChangeFromTriple: both are the transact's own txId, its journal's entity)
                (let [own-tx (if (= "assert" (get c "op"))
                               (some-> (get fresh (get c "tripleId")) :tx_id)
                               (get c "retractionTxId"))]
                  (when (and own-tx (not= own-tx (journal-of jid)))
                    (refuse! "a change record sits in the journal of the transaction that made its change"))))
            prior (memoize (fn [id] (if-let [r (get fresh id)] (record-of r) (stored id))))
            replaced (into {} (for [[jid c] records]
                                (let [id (get c "tripleId")]
                                  (if (= "assert" (get c "op"))
                                    (do (check-assert! c (get fresh id)) [jid c])
                                    (let [p (prior id)]
                                      (check-retract! c (get retired id) p)
                                      (when (and (nil? p) (or (false? (get input "assignRecordTime")) (not lean)))
                                        (throw (ex-info "TRIPLEX_CONFLICT a retired row this peer does not see yet" {})))
                                      ;; unchanged when it already carries the row's own (every SDK-built record), so
                                      ;; its text is stored as sent
                                      [jid (if (or (nil? p) (every? #(and (= (contains? c %) (contains? p %)) (same? (get c %) (get p %))) row-keys))
                                             c
                                             (merge (apply dissoc c row-keys) p))])))))
            named (frequencies (map (fn [c] [(get c "op") (get c "tripleId")]) (vals records)))
            ;; [fourth pass, RT2R3-N1] a retired row's entity as stored when this peer has the row, else as sent
            retired-entity (fn [[id r]] (or (get (prior id) "entityId") (:entity_id r)))
            ;; [third pass] the entities this save writes: its new rows' and its retired rows'
            written (delay (into #{} (remove nil?) (concat (map :entity_id (vals fresh)) (map retired-entity retired))))]
        ;; [third pass] A row with no record is stored (the SDK's maintenance and SPI writes take a position without a
        ;; journal, beside journaled ones); a change recorded twice is not (the feed would count it twice).
        (when-not (= (count named) (count records))
          (refuse! "one change record for each change (a record is repeated)"))
        ;; [third pass] One physical save may carry several journals (each Triples.transact inside one withTransaction
        ;; writes its own, with its own entity `_tx/<id>`), and two journals may name the same entity. Judged per journal:
        ;; its changed-entity rows are distinct, include every entity its own records name, and name only entities this
        ;; save writes.
        (doseq [[tx js] (group-by :entity_id journal-rows)]
          (let [entities (map :value_string (filter #(= ":_tx/changed-entity" (:attribute %)) js))
                own (set (keep #(some-> (get records (:id %)) (get "entityId")) js))
                ;; [fourth pass, RT2 review 3 RT2R3-1] the entities this journal's own transaction writes: its new rows
                ;; (`tx_id`) and the rows it retires (`retract_tx_id`). Each journal is its own transaction at its own
                ;; position, so a changed-entity row beyond the journal's records must name one of these, not an entity
                ;; only another journal of the same save changed.
                mine (delay (into #{} (remove nil?)
                                  (concat (keep (fn [r] (when (= tx (:tx_id r)) (:entity_id r))) (vals fresh))
                                          (keep (fn [[_ r :as e]] (when (= tx (:retract_tx_id r)) (retired-entity e))) retired))))]
            (when-not (= (count entities) (count (set entities)))
              (refuse! "one changed-entity row for each entity in a journal (a row is repeated)"))
            (when-not (every? (set entities) own)
              (refuse! "a changed-entity row for each entity the journal's records name"))
            (when-not (every? @written entities)
              (refuse! "a changed-entity row names an entity this save writes"))
            (when-not (every? #(or (own %) (@mine %)) entities)
              (refuse! "a changed-entity row names an entity its own transaction writes"))))
        (let [rows' (mapv (fn [r] (if-let [c (get replaced (:id r))]
                                    (if (identical? c (get records (:id r))) r (assoc r :value_json (json/write-str c)))
                                    r))
                          rows)
              texts (reduce (fn [m [before after]] (if (identical? before after) m (assoc m (:id after) (privacy/encode after))))
                            (get input "rowTexts") (map vector rows rows'))]
          {:input (if (identical? texts (get input "rowTexts")) input (assoc input "rowTexts" texts)) :rows rows'})))))
