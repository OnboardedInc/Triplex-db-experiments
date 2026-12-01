(ns triplex.gateway.attribute-catalogue
  (:require [datomic.api :as d]
            [clojure.data.json :as json]
            [triplex.gateway.authority-sql :as sql]
            [triplex.gateway.privacy :as privacy]
            [triplex.gateway.removal-commit :as removal])
  (:import [datomic Database]
           [java.nio.file Files]
           [java.nio.file.attribute FileAttribute]
           [java.util UUID]))

;; [DX-CAT2] Why: native restore can retain the database ID, so birth also binds the external storage incarnation.
;; Rejected: a database-local READY flag (a backup carries it). Operators change the incarnation before opening a
;; copy, restoring in place, or allowing any writers outside this profile. All writers share the setting and guard.
(def ^:private incarnation (not-empty (System/getenv "TX2_ATTRIBUTE_CATALOGUE_INCARNATION")))
(def ^:private format-version "atomic-membership-v1")

(def schema
  [{:db/ident :triplex.catalog/binding :db/valueType :db.type/string :db/cardinality :db.cardinality/one}
   {:db/ident :triplex.catalog/generation :db/valueType :db.type/uuid :db/cardinality :db.cardinality/one}
   {:db/ident :triplex.catalog/seen :db/valueType :db.type/string :db/cardinality :db.cardinality/many}])

(defn- binding-for [name ^Database db]
  (when incarnation
    (privacy/sha256 (pr-str [format-version incarnation name (.id db)]))))

(defn create-guard [name layout work]
  (if (and (= layout "lean") incarnation (or sql/url privacy/root))
    ;; [DX-CAT2] Why: a follower must see the completed bootstrap before it can initialize or return from open.
    ;; Rejected: separate marker installation after returning from open (the first save can win that interval).
    (do (when-not sql/url
          (Files/createDirectories (.getParent (privacy/path name "writer.lock")) (make-array FileAttribute 0)))
        (privacy/guard name (fn [] (work true))))
    (work false)))

(defn birth [name db]
  {:db/ident :triplex.catalog/ready
   :triplex.catalog/binding (binding-for name db)
   :triplex.catalog/generation (UUID/randomUUID)})

(defn ready [name db]
  (when-let [eid (d/entid db :triplex.catalog/ready)]
    (when (= :triplex.catalog/ready (d/ident db eid))
      (let [expected (binding-for name db)
            entity (d/entity db eid)]
        (when (and expected (= expected (:triplex.catalog/binding entity)))
          (when-let [generation (:triplex.catalog/generation entity)]
            {:eid eid :generation generation :database-id (.id ^Database db) :basis (d/basis-t db)}))))))

(defn invalidation [db]
  (when-let [eid (d/entid db :triplex.catalog/ready)]
    (when (= :triplex.catalog/ready (d/ident db eid))
      [:db/add eid :db/ident :triplex.catalog/retired])))

(defn- not-ready! []
  (privacy/failure! 409 "ProtectionCatalogueNotReady" "New protection requires a catalogue created with this database"))

(defn require-ready! [name db]
  (when-not (ready name db)
    (not-ready!)))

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
