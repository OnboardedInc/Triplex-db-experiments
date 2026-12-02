(ns review-catalogue-b
  (:require [clojure.test :as t :refer [deftest is]]
            [clojure.data.json :as json]
            [datomic.api :as d]
            [triplex.gateway.group :as group]
            [triplex.gateway.lean :as lean]
            [triplex.gateway.main :as main]
            [triplex.gateway.privacy :as privacy]
            [triplex.gateway.removal-scope :as removal-scope]
            [triplex.gateway.selftest :as rows]
            [triplex.gateway.storage :as storage]
            [wfix1-regression :as fixture]))

(defn frame [id owner attribute]
  (let [row (storage/wire-row {:id id :entity_id owner :attribute attribute :value_type "string"
                               :value_string "value" :valid_from 0.0 :recorded_at 1000.0
                               :recorded_position 1 :schema_version 1 :tx_id (str "_tx/" id)})]
    (rows/row-input (-> (fixture/save id owner nil nil)
                        (update "rows" conj row)
                        (update "newIds" conj id)))))

(defn save! [database input]
  (fixture/outcome (fixture/send database input)))

(defn catalogue-loaded []
  (mapv find-ns '[triplex.gateway.attribute-catalogue triplex.gateway.catalogue-write]))

(defn member [db attribute]
  (first (d/datoms db :eavt :triplex.catalog/ready :triplex.catalog/seen attribute)))

(defn on-ready [name db]
  ((requiring-resolve 'triplex.gateway.attribute-catalogue/ready) name db))

(deftest cold-off
  ;; [DX-CAT2RB] Why: exercise actual startup, open, save and policy routes in a fresh off process.
  ;; Rejected: inspecting namespace visibility after requiring the optional helpers from the test.
  (is (false? privacy/catalogue-enabled?))
  (main/load-answer-path!)
  (fixture/in-scope
    (fn [name conn]
      (is (= [200 nil] (fixture/outcome (fixture/route name "v1" "protection"
                                                       {"attributes" [":review/protected"] "sealed" false}))))
      (is (= [200 nil] (save! name (frame "off-save" "acct/alpha/subject" ":review/off"))))
      (let [db @(d/sync conn)]
        (is (= [nil nil nil nil]
               (mapv #(d/entid db %) [:triplex.catalog/binding :triplex.catalog/generation
                                     :triplex.catalog/seen :triplex.catalog/ready]))))
      (let [profile (requiring-resolve 'triplex.gateway.removal-commit/catalogue-writer-profile)
            original @profile
            calls (atom 0)]
        (with-redefs-fn {#'main/connections (atom {})
                         profile (fn [db] (swap! calls inc) (original db))}
          (fn []
            (doseq [id ["off-reopen-one" "off-reopen-two"]]
              (is (= [200 nil] (save! name (frame id "acct/alpha/subject" ":review/off")))))
            (is (= 1 @calls)))))))
  (is (= [nil nil] (catalogue-loaded))))

(deftest writer-profile-transition
  ;; [DX-CAT2RB] Why: observe the same native database before and after a normal save with the writer switch off.
  ;; Rejected: constructing readiness metadata by hand or treating an older basis as a physical restore.
  (is (true? privacy/catalogue-enabled?))
  (fixture/in-scope
    (fn [name conn]
      (let [initial @(d/sync conn)
            birth (on-ready name initial)]
        (is (some? (:generation birth)))
        (is (nil? (on-ready (str name "-copy") initial)))
        (is (= [200 nil] (save! name (frame "covered" "acct/alpha/covered" ":review/covered"))))
        (is (some? (member @(d/sync conn) ":review/covered")))
        (let [before @(d/sync conn)]
          (with-redefs [privacy/catalogue-enabled? false main/connections (atom {})]
            (is (= [409 "CatalogueWriterRequired"] (save! name (frame "uncovered" "acct/beta/uncovered" ":review/uncovered")))))
          (let [db @(d/sync conn)]
            (is (= (d/basis-t before) (d/basis-t db)))
            (is (nil? (lean/by-id db "uncovered")))
            (is (nil? (member db ":review/uncovered")))
            (is (< (:basis birth) (d/basis-t db)))
            (is (= (dissoc birth :basis) (dissoc (on-ready name db) :basis)))))))))

(deftest retirement-and-checkpoint
  ;; [DX-CAT2] Why: compare an earlier native cut of the same lifetime against newer separately stored evidence.
  ;; Rejected: calling an arbitrary copied marker proof of rollback on a matching native database ID.
  (with-redefs [removal-scope/enabled true]
    (fixture/in-scope
      (fn [name conn]
        (let [declare (fn [fields] (fixture/outcome (fixture/route name "v1" "protection"
                                                                  {"attributes" fields "sealed" false})))
              ready #(on-ready name %)]
          (is (= [200 nil] (declare [":review/initial"])))
          (is (= [200 nil] (fixture/outcome (fixture/route name "v1" "removal-per-account" {}))))
          (let [early @(d/sync conn)]
            (is (some? (ready early)))
            (is (= [200 nil] (save! name (frame "checkpoint-row" "acct/alpha/covered" ":review/seen"))))
            (is (= [200 nil] (declare [":review/initial" ":review/add"])))
            (let [late @(d/sync conn)]
              (is (some? (ready late)))
              (is (nil? (ready (d/as-of late (d/basis-t early)))))
              (let [context (requiring-resolve 'triplex.gateway.catalogue-write/context)
                    additions (requiring-resolve 'triplex.gateway.catalogue-write/additions)
                    native-db @#'d/db
                    rows [{:id "lagged" :attribute ":review/lagged"}]]
                ((requiring-resolve 'triplex.gateway.catalogue-write/close!) conn)
                ((requiring-resolve 'triplex.gateway.catalogue-write/open!) conn)
                (with-redefs [d/db (fn [peer] (if (identical? peer conn) early (native-db peer)))]
                  (is (= [[:db/add (d/entid early :triplex.catalog/ready) :triplex.catalog/seen ":review/lagged"]]
                         (additions (context name conn early) rows #{"lagged"} #{})))))
              (is (= [200 nil] (fixture/outcome (fixture/route name "v1" "catalogue-retire" {}))))
              (let [retired @(d/sync conn)]
                ;; Datomic keeps historical identifier aliases resolvable. The current ident is the mark.
                (is (= :triplex.catalog/retired (d/ident retired (d/entid late :triplex.catalog/ready))))
                (is (nil? (ready late)))
                (is (= [409 "ProtectionCatalogueNotReady"] (declare [":review/new"])))
                (with-redefs [privacy/catalogue-enabled? false main/connections (atom {})]
                  (is (= [200 nil] (save! name (frame "after-retire" "acct/beta/after" ":review/ordinary")))))))))))))

(deftest off-born-reopen
  ;; [DX-CAT2RB] Why: verify the first-open guard on a database actually created through the off path.
  ;; Rejected: equating an absent marker in an uninitialized native database with an older gateway scope.
  (let [scope (json/write-str ["triplex-scope-v1" "test" "review" "old" 0])
        created (with-redefs [privacy/catalogue-enabled? false]
                  (main/create-scope! nil scope "lean" true true))
        name (:db created)]
    (try
      (is (true? (:created created)))
      (is (false? (:created (main/create-scope! nil scope "lean" true true))))
      (let [conn (main/connection (main/db-uri name))
            before @(d/sync conn)]
        (is (nil? (on-ready name before)))
        (is (nil? (d/entid before :triplex.catalog/binding)))
        (is (= [409 "ProtectionCatalogueNotReady"]
               (fixture/outcome (fixture/route name "v1" "protection"
                                               {"attributes" [":review/new-policy"] "sealed" false}))))
        (is (= (d/basis-t before) (d/basis-t @(d/sync conn)))))
      (finally (main/delete-scope! nil scope)))))

(deftest two-account-turns
  ;; [DX-CAT2RB] Why: hold the first native submission and observe ordinary work queued behind it.
  ;; Rejected: timing sleeps on a shared Mac or hand-assigning scheduler eligibility.
  (with-redefs [group/enabled true]
    (fixture/in-scope
      (fn [name conn]
        (let [anchor (frame "anchor" "acct/beta/anchor" ":review/ordinary")
              first-use (frame "first-use" "acct/alpha/first" ":review/new-name")
              ordinary (frame "ordinary" "acct/beta/ordinary" ":review/ordinary")
              held (promise) release (promise) queued (promise)
              grants (atom [])
              alone group/alone! submit group/submit!]
          (is (= [200 nil] (save! name anchor)))
          (with-redefs [group/alone! (fn [entry]
                                       (swap! grants conj [(:id entry) (:account entry) (boolean (:eligible entry))])
                                       (when (= (:id entry) (get first-use "operationId"))
                                         (deliver held true)
                                         (deref release 3000 ::timeout))
                                       (alone entry))
                        group/submit! (fn [conn entry]
                                        (let [result (submit conn entry)]
                                          (when (= (:id entry) (get ordinary "operationId"))
                                            (deliver queued entry))
                                          result))]
            (let [first-result (future (save! name first-use))]
              (try
                (is (= true (deref held 3000 ::timeout)))
                (let [second-result (future (save! name ordinary))]
                  (let [entry (deref queued 3000 ::timeout)]
                    (is (= ["beta" true] [(:account entry) (boolean (:eligible entry))])))
                  (is (= [[(get first-use "operationId") "alpha" false]] @grants))
                  (is (false? (realized? second-result)))
                  (deliver release true)
                  (is (= [200 nil] (deref first-result 5000 ::timeout)))
                  (is (= [200 nil] (deref second-result 5000 ::timeout)))
                  (is (= [[(get first-use "operationId") "alpha" false]
                          [(get ordinary "operationId") "beta" true]] @grants))
                  (is (some? (member @(d/sync conn) ":review/new-name"))))
                (finally (deliver release true))))))))))

(let [cases (if (= "off" (System/getenv "DX_CAT2RB_MODE"))
              [#'cold-off] [#'writer-profile-transition #'off-born-reopen #'retirement-and-checkpoint #'two-account-turns])
      counters (binding [t/*report-counters* (ref t/*initial-report-counters*)]
                 (t/test-vars cases)
                 @t/*report-counters*)]
  (prn :review-catalogue-b (System/getenv "DX_CAT2RB_MODE") counters)
  (shutdown-agents)
  (System/exit (if (and (= (count cases) (:test counters)) (zero? (+ (:fail counters) (:error counters)))) 0 1)))
