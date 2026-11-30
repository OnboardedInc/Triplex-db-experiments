(ns rt1-audit
  "[DX-RT1] The read-only audit of stored row texts (S5 sixth review, \"A cheap read-only audit exists\").

  One peer pass over the current `:triplex.entity/row` datoms (d/datoms :aevt; nothing is written: the tool calls no
  transact, and its report carries the database's basis t before and after). Each stored text gets every rule a
  text-mode save gets, decoded as the gateway decodes it (lean/decode, which expands the gateway's own compressed and
  packed forms):
    decodes       the text decodes to a row (17 columns) at all;
    prefix-id     the prefix's ID equals the body's `id`;
    entity        the body's `entity_id` equals the `:triplex.entity/id` of the datom's entity (its owner's, for a
                  version entity of the covering owner head);
    reference     for a reference row the prefix's reference region equals `value_string`; for any other row it is empty;
    valid-times   the prefix's 32 valid-time characters equal `valid_from` and `valid_to` (16 dashes when it has none);
    position      after the header and its marker, the body starts `[\"` + the row's position as 16 digits + `\"`;
    sealed        under a sealed protection declaration, a protected attribute's row holds its envelope token (or a
                  removed marker), never a plain value; a journal change record naming such an attribute, or naming
                  by its tripleId a row of such an attribute, carries the token too;
    account       a `:subject/account` value equals the account its entity's ID names, when the ID names one
                  (`acct/<a>/...`, `lazy/account/<kind>/<a>`, `notice:v2:<n>/<a>/...`).
  What it cannot do: recover what a request's rows said (only the stored text exists).
  The report names rules, counts and row IDs (at most five per rule); it never prints a stored value.

  Use (in a peer with the gateway's sources on the classpath):
    (rt1-audit/audit db {:protected #{\":p/secret\"} :sealed true})           ; or {:name <database>} to read the
    (rt1-audit/audit db {:name name :attributes #{\":e/subject\"}})           ; declaration through privacy/cut
  `:attributes` limits the pass to rows of those attributes (column 3, read before the full decode)."
  (:require [clojure.data.json :as json] [datomic.api :as d]
            [triplex.gateway.lean :as lean] [triplex.gateway.slim :as slim]))

(def ^:private zeros "0000000000000000")
(defn- hex4 [^long n] (let [s (Long/toHexString n)] (if (< (.length s) 4) (str (subs "0000" (.length s)) s) s)))
(defn- bits16 [x] (let [s (Long/toHexString (Double/doubleToRawLongBits (double x)))] (str (subs zeros (.length s)) s)))
(defn token [id] (str "triplex-sealed-v1/" id))

(defn account-named
  "The account an entity ID names in clear (account_claims.clj account-of-id, without its stored fallback)."
  [^String id]
  (or (second (re-matches #"acct/([A-Za-z0-9_.-]{1,64})/.+" id))
      (second (re-matches #"lazy/account/(?:releases|origin|clock|erasure|dispatcher|mask|cursor)/([A-Za-z0-9_.-]{1,64})" id))
      (when-let [[_ n rest] (re-matches #"notice:v2:([0-9]{1,2})/(.+)" id)]
        (let [n (Long/parseLong n)]
          (when (and (<= 1 n 64) (< n (count rest)) (= \/ (.charAt ^String rest n)))
            (let [a (subs rest 0 n)] (when (re-matches #"[A-Za-z0-9_.-]{1,64}" a) a)))))))

(defn- owner-id [db e]
  (let [f (try (requiring-resolve 'triplex.gateway.owner-root/owner-of) (catch Exception _ nil))]
    (lean/value db (if f (f db e) e) :triplex.entity/id)))

(defn check-text
  "The rules a stored text breaks (a set of keywords), given its datom's entity ID and the protection declaration."
  [^String text entity-id {:keys [protected sealed attribute-of]}]
  (let [row (try (lean/decode text) (catch Exception _ nil))
        logical (try (slim/row-text text) (catch Exception _ nil))]
    (if-not (and row logical (string? (:id row)))
      #{:decodes}
      (let [id-len (Integer/parseInt text 1 5 16) start (+ 5 id-len)
            ref-size (Integer/parseInt text (int (+ start 32)) (int (+ start 36)) 16)
            region (subs text (+ start 36) (+ start 36 ref-size))
            want-ref (if (= "ref" (:value_type row)) (:value_string row) "")
            from (:valid_from row) to (:valid_to row)
            times (when (and (number? from) (or (nil? to) (number? to)))
                    (str (bits16 from) (if (nil? to) "----------------" (bits16 to))))
            header (str "2" (hex4 id-len) (subs text 5 start) (subs text start (+ start 32)) (hex4 ref-size) region)
            n (.length header) p (:recorded_position row)
            digits (when (integer? p) (let [s (str p)] (when (<= (.length s) 16) (str (subs zeros (.length s)) s))))
            attr (:attribute row)
            change (when (and sealed (= ":_tx/change" attr) (string? (:value_json row)))
                     (try (json/read-str (:value_json row)) (catch Exception _ ::bad)))]
        (cond-> #{}
          (not (and (= \2 (.charAt text 0)) (= (subs text 5 start) (:id row)))) (conj :prefix-id)
          (not= entity-id (:entity_id row)) (conj :entity)
          (not (and (string? want-ref) (= region want-ref))) (conj :reference)
          (not= times (subs text start (+ start 32))) (conj :valid-times)
          (not (and digits (>= (.length ^String logical) (+ n 20)) (.startsWith ^String logical "[\"" (int (inc n)))
                    (.startsWith ^String logical ^String digits (int (+ n 3))) (= \" (.charAt ^String logical (int (+ n 19))))))
          (conj :position)
          (and sealed (contains? protected attr) (not= "erased" (:value_type row)) (not= (token (:id row)) (:value_string row)))
          (conj :sealed)
          (and change (or (= ::bad change)
                          (and (map? change) (contains? change "value")
                               (or (contains? protected (get change "attribute"))
                                   (contains? protected (when attribute-of (attribute-of (get change "tripleId")))))
                               (= "string" (get-in change ["value" "type"]))
                               (not= (token (get change "tripleId")) (get-in change ["value" "value"])))))
          (conj :sealed)
          (and (= ":subject/account" attr) (string? entity-id) (account-named entity-id)
               (not= (account-named entity-id) (:value_string row)))
          (conj :account))))))

(defn audit
  "One read-only pass; returns the report map."
  [db {:keys [name attributes protected sealed] :as options}]
  (let [declared (cond (some? protected) {:protected (set protected) :sealed (boolean sealed)}
                       name (let [cut (try ((requiring-resolve 'triplex.gateway.privacy/cut) name db) (catch Exception _ nil))]
                              {:protected (set (:attrs cut)) :sealed (boolean (:sealed cut))})
                       :else {:protected #{} :sealed false})
        ;; A change record is judged by the row its tripleId names too, not only by the attribute it states.
        declared (assoc declared :attribute-of
                        (fn [id] (when (string? id)
                                   (when-let [x (lean/by-id db id)] (try (nth (slim/row-columns (:v x)) 3 nil) (catch Exception _ nil))))))
        t0 (d/basis-t db) started (System/nanoTime)
        result (reduce
                 (fn [acc datom]
                   (let [^String text (:v datom)
                         wanted? (or (nil? attributes)
                                     (contains? attributes (try (nth (slim/row-columns text) 3 nil) (catch Exception _ nil))))]
                     (if-not wanted?
                       (update acc :skipped inc)
                       (let [broken (check-text text (owner-id db (:e datom)) declared)
                             id (try (subs text 5 (+ 5 (Integer/parseInt text 1 5 16))) (catch Exception _ "?"))]
                         (cond-> (update acc :rows inc)
                           (seq broken) (update :disagreeing inc)
                           (seq broken) (update :byRule #(merge-with + % (zipmap (map clojure.core/name broken) (repeat 1))))
                           (seq broken) (update :examples (fn [m] (reduce (fn [m r] (update m (clojure.core/name r) #(if (< (count %) 5) (conj (or % []) id) %))) m broken))))))))
                 {:rows 0 :skipped 0 :disagreeing 0 :byRule {} :examples {}}
                 (if (d/entid db :triplex.entity/row) (d/datoms db :aevt :triplex.entity/row) []))]
    (assoc result :basisT t0 :basisTAfter (d/basis-t db) :protectedAttributes (count (:protected declared))
                  :sealed (:sealed declared) :attributes (some-> attributes sort vec)
                  :millis (/ (- (System/nanoTime) started) 1e6))))

(defn print-report [label report]
  (println "DX-RT1_AUDIT" (json/write-str (assoc report :label label)))
  report)

(defn audit-all
  "Every database behind a URI template (`{db}` in place of the name, as DATOMIC_URI_TEMPLATE): one line each and a
  total line; returns the number of disagreeing rows."
  [template]
  (let [names (sort (d/get-database-names (.replace ^String template "{db}" "*")))
        reports (doall (for [n names :when (not= n "tx2-health")]
                         (let [conn (d/connect (.replace ^String template "{db}" n))]
                           (print-report n (audit (d/db conn) {:name n})))))
        total {:databases (count reports) :rows (reduce + (map :rows reports))
               :disagreeing (reduce + (map :disagreeing reports))
               :byRule (apply merge-with + {} (map :byRule reports))}]
    (println "DX-RT1_AUDIT_TOTAL" (json/write-str total))
    (:disagreeing total)))

(defn -main
  "clojure.main -m rt1-audit <datomic URI> [name] [attribute ...]: audit one database, print one line, exit 1 when a row
  disagrees."
  [uri & [name & attributes]]
  (let [conn (d/connect uri)
        report (print-report uri (audit (d/db conn) (cond-> {:name name} (seq attributes) (assoc :attributes (set attributes)))))]
    (shutdown-agents)
    (System/exit (if (zero? (:disagreeing report)) 0 1))))
