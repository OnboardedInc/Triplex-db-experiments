(ns triplex.gateway.attribute-catalogue
  (:require [datomic.api :as d]
            [clojure.data.json :as json]
            [triplex.gateway.authority-sql :as sql]
            [triplex.gateway.erase :as erase]
            [triplex.gateway.main :as main]
            [triplex.gateway.privacy :as privacy]
            [triplex.gateway.removal-commit :as removal]
            [triplex.gateway.schema :as schema]
            [triplex.gateway.scope :as scope]
            [triplex.gateway.trace :as trace])
  (:import [datomic Database]
           [java.nio.file Files]
           [java.nio.file.attribute FileAttribute]
           [java.util UUID]))

;; [DX-CAT2] Why: native restore can retain the database ID, so birth also binds the external storage incarnation.
;; Rejected: a database-local READY flag (a backup carries it). Operators change the incarnation before opening a
;; copy, restoring in place, or allowing any writers outside this profile. All writers share the setting and guard.
(def ^:private incarnation (not-empty (System/getenv "TX2_ATTRIBUTE_CATALOGUE_INCARNATION")))
(def ^:private format-version "atomic-membership-v1")
(def ^:private admission-record "catalogue-admission.json")

(def schema
  [{:db/ident :triplex.catalog/binding :db/valueType :db.type/string :db/cardinality :db.cardinality/one}
   {:db/ident :triplex.catalog/generation :db/valueType :db.type/uuid :db/cardinality :db.cardinality/one}
   {:db/ident :triplex.catalog/seen :db/valueType :db.type/string :db/cardinality :db.cardinality/many}])

(defn- binding-for [name ^Database db]
  (when incarnation
    (privacy/sha256 (pr-str [format-version incarnation name (.id db)]))))

(defn- create-guard [name layout work]
  (if (and (= layout "lean") incarnation (or sql/url privacy/root))
    ;; [DX-CAT2] Why: a follower must see the completed bootstrap before it can initialize or return from open.
    ;; Rejected: separate marker installation after returning from open (the first save can win that interval).
    (do (when-not sql/url
          (Files/createDirectories (.getParent (privacy/path name "writer.lock")) (make-array FileAttribute 0)))
        (privacy/guard name (fn [] (work true))))
    (work false)))

(defn- birth [name db]
  {:db/ident :triplex.catalog/ready
   :triplex.catalog/binding (binding-for name db)
   :triplex.catalog/generation (UUID/randomUUID)})

(defn open-scope! [name uri scope layout head-v2 strict-clocks]
  (create-guard name layout
    (fn [enroll?]
      (let [created (d/create-database uri)
            conn (main/connection uri)
            initial (main/sync-db uri)
            _ (main/assert-scope initial scope)
            existing (some? (main/stored-scope initial))
            db (if existing
                 initial
                 (let [marker (when (and enroll? created) (birth name initial))
                       ops (if marker (into schema/schema schema) schema/schema)
                       after-schema (:db-after (trace/span "d/transact" "peer-wait" @(d/transact conn ops)))]
                   (main/assert-scope after-schema scope)
                   (if (main/stored-scope after-schema)
                     after-schema
                     (main/initialize-scope! uri scope layout head-v2 strict-clocks marker))))]
        {:conn conn :created created :existing existing :db db}))))

(defn- ready-entity [db]
  (when-let [eid (d/entid db :triplex.catalog/ready)]
    (when (= :triplex.catalog/ready (d/ident db eid))
      (d/entity db eid))))

(defn native-ready [name db]
  (when-let [entity (ready-entity db)]
    (let [expected (binding-for name db)]
      (when (and expected (= expected (:triplex.catalog/binding entity)))
        (when-let [generation (:triplex.catalog/generation entity)]
          {:eid (:db/id entity) :generation generation :database-id (.id ^Database db) :basis (d/basis-t db)})))))

(defn- record-for [name db generation]
  (when-let [record
             (some-> (privacy/record-text name admission-record) json/read-str)]
    (when (= [(str (.id ^Database db)) (str generation)]
             [(get record "databaseId") (get record "generation")])
      record)))

(defn ready [name db]
  (when-let [{:keys [generation basis] :as native} (native-ready name db)]
    (let [record (record-for name db generation)
          tx (get record "tx")]
      (when (and (not (get record "retired"))
                 (<= (get record "basis" 0) basis)
                 (or (nil? tx)
                     (= (get record "operation") (scope/value db tx :triplex.tx/operation-id))))
        native))))

(defn- not-ready! []
  (privacy/failure! 409 "ProtectionCatalogueNotReady" "New protection requires a catalogue created with this database"))

(defn require-ready! [name db]
  (or (ready name db) (not-ready!)))

(defn checkpoint! [name db]
  ;; [DX-CAT2] Why: keep a witnessed native cut outside backup data when a declaration takes the policy guard.
  ;; Rejected: updating a second store on the ordinary save path.
  (let [{:keys [generation basis database-id]} (require-ready! name db)
        tx (scope/newest-commit db)
        operation (when tx (scope/value db tx :triplex.tx/operation-id))]
    (@#'privacy/save-record! name admission-record
     (json/write-str (cond-> {"databaseId" (str database-id) "generation" (str generation) "basis" basis}
                       operation (assoc "tx" tx "operation" operation))))))

(defn- native-retirement-ops [db eid]
  (let [raw (@#'removal/stored-text db)
        policy (when raw (json/read-str raw))]
    (cond-> [[:db/add eid :db/ident :triplex.catalog/retired]]
      (or (contains? policy "pending") (contains? policy "pendingBatch"))
      (conj [:db/cas (scope/entity db) :triplex.scope/protection-policy raw
             (json/write-str (dissoc policy "pending" "pendingBatch"))]))))

(defn retirement-ops! [name db]
  ;; [DX-CAT2] Why: persist retirement before clearing the native mark, so restoring the mark cannot re-admit it.
  ;; Rejected: a database-only retirement (the original READY returns with an older backup).
  (when-let [entity (ready-entity db)]
    (@#'privacy/save-record! name admission-record
     (json/write-str {"databaseId" (str (.id ^Database db))
                      "generation" (str (:triplex.catalog/generation entity)) "retired" true}))
    (native-retirement-ops db (:db/id entity))))

(defn pending-retirement [name db]
  (when-let [entity (ready-entity db)]
    (when-let [generation (:triplex.catalog/generation entity)]
      (when (and (or sql/url privacy/root)
                 (true? (get (record-for name db generation) "retired")))
        (:db/id entity)))))

(defn resume-retirement-locked! [name conn db]
  ;; [DX-CAT2] Why: recheck the durable intent against the synchronized database under the scope guard.
  ;; Rejected: using readiness to find interrupted retirements (the durable intent already disables admission).
  (when-let [eid (pending-retirement name db)]
    (:db-after (removal/transact! conn (native-retirement-ops db eid)))))

(defn retire-locked! [name conn db]
  (if-let [ops (seq (retirement-ops! name db))]
    (:db-after @(d/transact conn (vec ops)))
    db))

(defn retire! [name conn input]
  (when-not (= {} input)
    (privacy/failure! 400 "InvalidValue" "Expected an empty object to retire catalogue admission"))
  (privacy/guard name
    (fn []
      (let [db (erase/sync! conn)
            after (retire-locked! name conn db)]
        {:database name :retired (not= db after)}))))

(defn check-restore-policy! [db state policy]
  (when (= :triplex.catalog/ready (some->> (d/entid db :triplex.catalog/ready) (d/ident db)))
    (privacy/failure! 409 "ProtectionCatalogueNotReady" "Retire catalogue admission before rebuilding this database"))
  (let [head (some-> (:wire state) json/read-str)
        have (set (get policy "attributes"))]
    (when (some (fn [a] (and (removal/valid-attribute? a) (not (have a)))) (get head "attributes"))
      (not-ready!))))

(defn check-declaration! [name db attrs sealed? staged?]
  ;; [DX-CAT2] Why: native enrollment plus the immutable authority head permits exact repeats on unadmitted data.
  ;; Rejected: treating a detached log's policy as already applied to a database that has no native enrollment.
  (when (and (vector? attrs) (seq attrs) (every? removal/valid-attribute? attrs)
             (= (count attrs) (count (set attrs))))
    (when (or staged? (not (ready name db)))
      (let [prior (when (and (privacy/enabled? db) (or sql/url privacy/root))
                    (some-> (privacy/record-text name "head.json") json/read-str))]
        (when-not (and (= attrs (get prior "attributes")) (= sealed? (get prior "sealed")))
          (not-ready!))))))
