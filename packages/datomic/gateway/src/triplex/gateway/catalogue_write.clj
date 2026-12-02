(ns triplex.gateway.catalogue-write
  (:require [datomic.api :as d]
            [triplex.gateway.attribute-catalogue :as catalogue]
            [triplex.gateway.removal-commit :as removal]
            [triplex.gateway.stats :as gateway-stats])
  (:import [datomic Database Datom]
           [java.nio.charset StandardCharsets]
           [java.util IdentityHashMap LinkedHashMap Map$Entry]
           [java.util.concurrent.atomic LongAdder]))

(def max-entries 4096)
(def max-name-bytes (* 1024 1024))
(def max-new-names 256)
(def ^:private sessions (IdentityHashMap.))
(def ^:private entries (LinkedHashMap. 16 0.75 true))
(def ^:private retained-bytes (volatile! 0))
(def ^:private counters
  (zipmap [:hits :misses :evictions :lookups :ops :facts :general] (repeatedly 7 (fn [] (LongAdder.)))))

(defn- count! [kind n] (.add ^LongAdder (counters kind) n))
(defn stats []
  (locking sessions
    (into {:entries (.size entries) :nameBytes @retained-bytes
           :firstUseTurnsByAccount (get @gateway-stats/counts :catalogue-first-use-turns {})}
          (map (fn [[k ^LongAdder v]] [k (.sum v)])) counters)))

(defn- discard! [iterator value]
  (.remove ^java.util.Iterator iterator)
  (vswap! retained-bytes - (:bytes value))
  (count! :evictions 1))

(defn open! [conn]
  (locking sessions (.put sessions conn (volatile! nil))))

(defn- current-session [conn]
  (when-let [slot (.get sessions conn)] @slot))

(defn close! [conn]
  (locking sessions
    (when-let [session (current-session conn)]
      (let [it (.iterator (.entrySet entries))]
        (while (.hasNext it)
          (let [^Map$Entry entry (.next it)]
            (when (identical? session (first (.getKey entry)))
              (let [value (.getValue entry)] (discard! it value)))))))
    (.remove sessions conn)))

(defn- active? [db eid]
  (and eid (= eid (d/entid db :triplex.catalog/ready)) (= :triplex.catalog/ready (d/ident db eid))))

(defn context [name conn db]
  ;; [DX-CAT2] Why: the lookup source is independently obtained from the connection and bounded by the planning cut.
  ;; Rejected: treating the planning argument's basis as proof it came from the transactor (d/with can advance it).
  (when-let [eid (d/entid db :triplex.catalog/ready)]
    (let [durable (d/db conn)
          durable-t (d/basis-t durable)
          cut (min durable-t (d/basis-t db))
          db-id (.id ^Database durable)]
      (when (and (active? db eid) (active? durable eid) (= db-id (.id ^Database db)))
        (let [session (locking sessions
                        (when-let [slot (.get sessions conn)]
                          (or @slot
                              ;; [DX-CAT2] Why: a physical peer cut can lag the authority's declaration checkpoint.
                              ;; Rejected: disabling membership writes while declaration readiness is unproven.
                              (when-let [covered (catalogue/native-ready name durable)]
                                (vreset! slot covered)))))]
          (when (and session (= db-id (:database-id session)) (= eid (:eid session)))
            {:conn conn :session session :cut cut
             :db (if (= cut durable-t) durable (d/as-of durable cut))}))))))

(defn- known? [{:keys [conn session cut]} name]
  (locking sessions
    (when (identical? session (current-session conn))
      (when-let [entry (.get entries [session name])]
        (<= (:basis entry) cut)))))

(defn- evict-over-limit! []
  (let [it (.iterator (.entrySet entries))]
    (while (or (> (.size entries) max-entries) (> @retained-bytes max-name-bytes))
      (let [^Map$Entry oldest (.next it)]
        (discard! it (.getValue oldest))))))

(defn- remember! [{:keys [conn session]} ^String name basis]
  (let [bytes (alength (.getBytes name StandardCharsets/UTF_8))
        k [session name]]
    (when (and (pos? max-entries) (<= bytes max-name-bytes))
      (locking sessions
        (when (identical? session (current-session conn))
          (if-let [old (.get entries k)]
            (.put entries k (assoc old :basis (min (:basis old) basis)))
            (do
              (.put entries k {:basis basis :bytes bytes})
              (vswap! retained-bytes + bytes)
              (evict-over-limit!))))))))

(defn- seen? [{:keys [db session cut] :as context} name]
  (if (known? context name)
    (do (count! :hits 1) true)
    (do
      (count! :misses 1)
      (count! :lookups 1)
      (when (first (d/datoms db :eavt (:eid session) :triplex.catalog/seen name))
        (remember! context name cut)
        true))))

(defn additions [context rows new-ids declared]
  ;; [DX-CAT2] Why: normalized fresh assertions include rows born and retired in one frame. Rejected: live rows only.
  (let [eid (get-in context [:session :eid])
        names (into #{} (keep (fn [row]
                                (let [name (:attribute row)]
                                  (when (and (contains? new-ids (:id row))
                                             (removal/valid-attribute? name)
                                             (not (contains? declared name)))
                                    name)))) rows)
        ;; [DX-CAT2] Why: bound a single writer turn by genuinely unseen names, with room above the 160-name tape.
        ;; Rejected: capping all fields (a repeat or cold-peer durable hit needs no catalogue operation).
        ops (into [] (comp (remove (fn [name] (seen? context name)))
                           (take (inc max-new-names))
                           (map (fn [name] [:db/add eid :triplex.catalog/seen name]))) (sort names))]
    (when (> (count ops) max-new-names)
      (throw (ex-info (str "One save can introduce at most " max-new-names " new attribute names.")
                      {:status 400 :code "CatalogueTooManyNewNames" :maximum max-new-names :write-policy true})))
    (count! :ops (count ops))
    ops))

(defn routed! [account]
  (count! :general 1)
  (gateway-stats/bump! [:catalogue-first-use-turns (if (keyword? account) (str "(" (name account) ")") account)] 1))

(defn observe! [{:keys [session] :as context} {:keys [db-after tx-data]}]
  ;; [DX-CAT2] Why: learn only membership actually asserted by this physical report. Rejected: planned ops or an ACK alone.
  (let [eid (:eid session) db-id (:database-id session)]
    (when (and (= db-id (.id ^Database db-after)) (active? db-after eid))
      (let [attr (d/entid db-after :triplex.catalog/seen)
            basis (d/basis-t db-after)
            tx (d/t->tx basis)]
        (doseq [^Datom x tx-data :when (and (.added x) (= eid (.e x)) (= attr (.a x)) (= tx (.tx x)))]
          (count! :facts 1)
          (remember! context (.v x) basis))))))
