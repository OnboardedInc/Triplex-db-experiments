(ns catalogue-admission
  (:require [clojure.data.json :as json]
            [datomic.api :as d]
            [triplex.gateway.attribute-catalogue :as catalogue]
            [triplex.gateway.erase :as erase]
            [triplex.gateway.lean :as lean]
            [triplex.gateway.main :as main]
            [triplex.gateway.privacy :as privacy]
            [triplex.gateway.removal-commit :as removal]
            [triplex.gateway.removal-scope :as removal-scope]
            [triplex.gateway.scope :as native-scope]
            [triplex.gateway.storage :as storage])
  (:import [java.net URI]
           [java.net.http HttpClient HttpRequest HttpRequest$BodyPublishers HttpResponse$BodyHandlers]
           [java.time Duration]))

(def client (HttpClient/newHttpClient))
(defn post-response [port route body]
  (let [request (-> (HttpRequest/newBuilder (URI/create (str "http://localhost:" port route)))
                    (.timeout (Duration/ofSeconds 45))
                    (.POST (HttpRequest$BodyPublishers/ofString (json/write-str body)))
                    (.build))]
    (.send client request (HttpResponse$BodyHandlers/ofString))))

(defn post [port route body]
  (let [response (post-response port route body)]
    [(.statusCode response) (json/read-str (.body response))]))

(defn get-route [port route]
  (let [request (-> (HttpRequest/newBuilder (URI/create (str "http://localhost:" port route)))
                    (.timeout (Duration/ofSeconds 45))
                    (.GET)
                    (.build))
        response (.send client request (HttpResponse$BodyHandlers/ofString))]
    [(.statusCode response) (json/read-str (.body response))]))

(defn expect [label expected actual]
  (when-not (= expected actual)
    (println "DX-CAT2 mismatch" label "expected" (pr-str expected) "observed" (pr-str actual))
    (throw (ex-info (str label " differed") {:expected expected :actual actual}))))

(defn outcome [[status body]] [status (get body "code")])
(defn ok [label [status body]]
  (expect label [200 nil] (outcome [status body]))
  body)

(def not-ready [409 "ProtectionCatalogueNotReady"])
(defn protection [attrs] {"attributes" attrs "sealed" false})
(defn route [name action]
  (str (if (#{"transact" "read" "log"} action) "/v1/db/" "/v2/db/") name "/" action))
(defn scope [part] (json/write-str ["triplex-scope-v1" "catalogue" "admission" part 0]))
(defn connect [name] (main/connection (main/db-uri name)))
(defn ready-facts [db]
  (let [entity (d/entity db :triplex.catalog/ready)]
    {:triplex.catalog/binding (:triplex.catalog/binding entity)
     :triplex.catalog/generation (:triplex.catalog/generation entity)}))

;; [DX-CAT2] Why: compare raw history and stored policy before and after each refusal.
;; Rejected: accepting the reply alone (the route can have changed data first).
(defn state [conn]
  (let [db (erase/sync! conn) history (d/history db)]
    {:policy (removal/stored-policy db)
     :position (storage/head-position db)
     :history (into #{} (map (juxt :e :a :v :tx :added)) (d/datoms history :aevt :triplex.entity/row))}))

(defn refused [label conn f]
  (let [before (state conn)]
    (expect label not-ready (f))
    (expect (str label " policy and row history") before (state conn))))

(defn direct-outcome [f]
  (try (f) [200 nil]
       (catch clojure.lang.ExceptionInfo e ((juxt :status :code) (ex-data e)))))

(defn race-open-save []
  (let [scope-text (scope "race") name (main/scope-name scope-text) start (promise)
        run (fn [port id owner]
              @start
              (let [opened (ok (str id " open") (post port "/v1/db/create" {"scope" scope-text "layout" "lean"}))]
                (expect id name (get opened "db"))
                (ok (str id " save") (post port (route name "transact") (wfix1-regression/save id owner id nil)))
                (get opened "created")))
        a (future (run 8080 "first-a" "acct/a/person"))
        b (future (run 8082 "first-b" "acct/b/person"))]
    (deliver start true)
    (expect "one creator" [false true] (sort [@a @b]))
    (let [conn (connect name) db (erase/sync! conn) birth (ready-facts db)]
      (expect "one generation" 1 (count (seq (d/datoms db :aevt :triplex.catalog/generation))))
      (expect "two saves" 2 (:position (state conn)))
      (doseq [id ["first-a" "first-b"]]
        (expect "durable save" "committed" (:status (storage/operation db id)))
        (let [datom (lean/by-id db id)]
          (expect "saved field and assertion" [id ":v" id]
                  ((juxt :id :attribute :value_string) (lean/decode (:v datom))))))
      (expect "born binding recognized" (:triplex.catalog/generation birth) (:generation (catalogue/ready name db)))
      (expect "no implicit protection" nil (removal/stored-policy db))
      (println "DX-CAT2 first-open/save: one birth and two durable saves")
      (spit "/run/catalogue-birth.edn" (pr-str birth)))))

(defn old-and-copied []
  (let [scope-text (scope "old")
        name (:db (with-redefs [privacy/catalogue-enabled? false] (main/create-scope! nil scope-text "lean")))
        conn (connect name) attrs [":protected"]]
    (with-redefs [privacy/catalogue-enabled? false]
      (erase/declare! name conn (erase/sync! conn) (protection attrs))
      (removal-scope/per-account! name conn {})
      (removal/adopt-policy! name conn (erase/sync! conn)))
    (ok "old ordinary save" (post 8080 (route name "transact") (wfix1-regression/save "old-save" "acct/c/person" "old-row" nil)))
    (expect "old private schema absent" nil (d/entid (erase/sync! conn) :triplex.catalog/seen))
    (doseq [version ["v1" "v2"]]
      (let [path (str "/" version "/db/" name "/protection")]
        (refused version conn (fn [] (outcome (post 8080 path (protection [":v"])))))
        (expect "repeat remains idempotent" attrs (get (ok version (post 8080 path (protection attrs))) "attributes"))))
    (let [head (privacy/record-text name "head.json")]
      (try
        (@#'privacy/save-record! name "head.json" (json/write-str (assoc (json/read-str head) "attributes" [":protected" ":v"])))
        (swap! privacy/cache dissoc name)
        (refused "restore route" conn (fn [] (outcome (post 8080 (route name "restore-erasure") {}))))
        (finally (@#'privacy/save-record! name "head.json" head) (swap! privacy/cache dissoc name))))
    (let [original (read-string (slurp "/run/catalogue-birth.edn"))]
      @(d/transact conn catalogue/schema)
      @(d/transact conn [(assoc original :db/ident :triplex.catalog/ready)])
      (let [db (erase/sync! conn)]
        (expect "identical copied marker bytes" original (ready-facts db))
        (expect "copy unadmitted" nil (catalogue/ready name db))
        (refused "copied mark" conn (fn [] (outcome (post 8080 (route name "protection") (protection [":v"])))))
        (refused "staged declaration" conn
                 (fn [] (direct-outcome (fn [] (erase/declare! name conn db (protection [":unused"]) (:position (state conn))))))))))
  (let [scope-text (scope "old-wide")
        name (:db (with-redefs [privacy/catalogue-enabled? false] (main/create-scope! nil scope-text "lean")))
        conn (connect name)]
    (refused "database-wide declaration" conn (fn [] (outcome (post 8080 (route name "protection") (protection [":first"])))))
    (with-redefs [privacy/catalogue-enabled? false] (erase/declare! name conn (erase/sync! conn) (protection [":first"])))
    (expect "database-wide idempotence" [":first"] (get (ok "repeat" (post 8080 (route name "protection") (protection [":first"]))) "attributes"))
    (refused "adoption route" conn (fn [] (outcome (post 8080 (route name "removal-per-account") {}))))
    (refused "direct policy adoption" conn (fn [] (direct-outcome (fn [] (removal/adopt-policy! name conn (erase/sync! conn)))))))
  (println "DX-CAT2 older/copied: refusals preserve stored policy and history"))

(defn restore-lineage []
  ;; [DX-CAT2] Why: exercise both authority heads with the same native history, against the routed restore.
  ;; Rejected: a foreign logical name alone (the existing seal verifier already refuses it).
  (let [send (fn [name action body] (wfix1-regression/route name "v2" action body))
        result (fn [reply] (wfix1-regression/outcome reply))]
    (wfix1-regression/in-scope
     (fn [name conn]
       (wfix1-regression/in-scope
        (fn [foreign _]
          (expect "target initial policy" [200 nil] (result (send name "protection" (protection [":initial"]))))
          (expect "target per-account policy" [200 nil] (result (send name "removal-per-account" {})))
          (let [db (erase/sync! conn)
                before (removal/stored-policy db)
                generation (:generation (catalogue/ready name db))]
            (expect "own addition" [200 nil] (result (send name "protection" (protection [":added"]))))
            (expect "foreign policy" [200 nil] (result (send foreign "protection" (protection [":initial" ":added"]))))
            (let [own (privacy/record-text name "head.json")
                  other (assoc (json/read-str (privacy/record-text foreign "head.json")) "database" name)]
              (expect "own head has native binding" (str (.id ^datomic.Database db)) (get (json/read-str own) "databaseId"))
              (expect "foreign and target native IDs differ" false (= (get other "databaseId") (get (json/read-str own) "databaseId")))
              @(d/transact conn [[:db/add (native-scope/entity db) :triplex.scope/protection-policy (json/write-str before)]])
              (@#'privacy/save-record! name "head.json" (json/write-str other))
              (swap! privacy/cache dissoc name)
              (refused "foreign native head" conn #(result (send name "restore-erasure" {})))
              (expect "foreign head refusal keeps the same generation" generation
                      (:generation (catalogue/ready name (erase/sync! conn))))
              (@#'privacy/save-record! name "head.json" own)
              (swap! privacy/cache dissoc name)
              (expect "own native head restores the policy" [200 nil] (result (send name "restore-erasure" {})))
              (let [after (erase/sync! conn)]
                (expect "own policy reinstated" #{":initial" ":added"} (set (get (removal/stored-policy after) "attributes")))
                (expect "restore retired the catalogue" nil (catalogue/ready name after))
                (expect "new declaration stays closed" not-ready (result (send name "protection" (protection [":later"]))))
                (expect "ordinary save after retirement" [200 nil]
                        (result (wfix1-regression/send name (wfix1-regression/save "restored-save" "ordinary-after-restore" nil))))
                (expect "ordinary row after retirement" "ordinary-after-restore"
                        (:id (lean/decode (:v (lean/by-id (erase/sync! conn) "ordinary-after-restore")))))
                (expect "retired catalogue membership preserved"
                        (set (map :v (d/datoms db :aevt :triplex.catalog/seen)))
                        (set (map :v (d/datoms (erase/sync! conn) :aevt :triplex.catalog/seen))))))))))))
  (println "DX-CAT2 restore lineage: own policy reinstated, foreign head refused before retirement"))

(defn restore-wide-lineage []
  (wfix1-regression/in-scope
   (fn [name conn]
     (let [send (fn [action body]
                  (wfix1-regression/outcome (wfix1-regression/route name "v2" action body)))]
       (expect "initial wide policy" [200 nil] (send "protection" (protection [":initial"])))
       (let [own (privacy/record-text name "head.json")
             db (erase/sync! conn)
             generation (:generation (catalogue/ready name db))]
         (expect "wide policy is in the authority only" nil (removal/stored-policy db))
         (@#'privacy/save-record! name "head.json"
           (json/write-str (-> (json/read-str own)
                               (dissoc "databaseId")
                               (assoc "attributes" [":initial" ":foreign"]))))
         (swap! privacy/cache dissoc name)
         (refused "unbound wide result" conn #(send "restore-erasure" {}))
         (expect "wide refusal keeps admission" generation (:generation (catalogue/ready name (erase/sync! conn))))
         (@#'privacy/save-record! name "head.json" own)
         (swap! privacy/cache dissoc name)
         (expect "own wide head restores" [200 nil] (send "restore-erasure" {}))
         (expect "wide restore retires admission" nil (catalogue/ready name (erase/sync! conn)))
         (expect "wide restore keeps the authority policy" own (privacy/record-text name "head.json"))))))
  (println "DX-CAT2 wide restore lineage: bound authority accepted, unbound authority refused"))

(defn moved-back []
  (let [scope-text (scope "moved-back")
        name (get (ok "fresh open" (post 8080 "/v1/db/create" {"scope" scope-text "layout" "lean"})) "db")
        conn (connect name) attrs [":protected"]]
    (ok "initial sealed declaration" (post 8080 (route name "protection") {"attributes" attrs "sealed" true}))
    (expect "per-account move" true (get (ok "move" (post 8080 (route name "removal-per-account") {})) "perAccount"))
    (expect "move back" false (get (ok "move back" (post 8080 (route name "removal-per-account") {"back" true})) "perAccount"))
    (expect "move back invalidates" nil (catalogue/ready name (erase/sync! conn)))
    (refused "moved back declaration" conn
             (fn [] (outcome (post 8080 (route name "protection") {"attributes" [":fresh"] "sealed" true}))))
    (println "DX-CAT2 move back: readiness invalidated")))

(defn restart []
  (let [scope-text (scope "race") name (main/scope-name scope-text) conn (connect name)
        original (read-string (slurp "/run/catalogue-birth.edn"))
        reopened (ok "restart open" (post 8082 "/v1/db/create" {"scope" scope-text "layout" "lean"}))]
    (expect "restart does not create" false (get reopened "created"))
    (expect "restart same birth" original (ready-facts (erase/sync! conn)))
    (expect "restart same history" 2 (:position (state conn)))
    (expect "restart recognized" (:triplex.catalog/generation original) (:generation (catalogue/ready name (erase/sync! conn))))
    (println "DX-CAT2 restart: generation and first writes retained")))

(defn off-writer []
  ;; [DX-CAT2] Why: start a real off JVM after this database's marker and first saves are durable.
  ;; Rejected: checking only a process that already saw the scope with the recording profile.
  (let [scope-text (scope "race") name (main/scope-name scope-text) conn (connect name)
        before (erase/sync! conn)
        state-before (state conn)
        refusal [409 "CatalogueWriterRequired"]]
    (expect "observer sees the admitted generation" true (boolean (catalogue/ready name before)))
    (ok "disabled peer reads the database" (get-route 8082 (str "/v1/db/" name "/basis")))
    (expect "disabled peer refuses to append" refusal
            (outcome (post 8082 (route name "transact")
                           (wfix1-regression/save "uncovered" "acct/a/other" "uncovered" nil))))
    (expect "disabled peer refuses to open for writing" refusal
            (outcome (post 8082 "/v1/db/create" {"scope" scope-text "layout" "lean"})))
    (expect "disabled peer refuses to delete" refusal
            (outcome (post 8082 "/v1/db/delete" {"scope" scope-text})))
    (expect "disabled peer leaves the native basis unchanged" (d/basis-t before) (d/basis-t (erase/sync! conn)))
    (expect "disabled peer leaves rows and policy unchanged" state-before (state conn))
    (println "DX-CAT2 startup: option-off gateway read and refused writes on the admitted database")))

(case (System/getenv "DX_CAT2_ADMISSION_PHASE")
  nil nil
  "first" (do (race-open-save) (old-and-copied) (restore-lineage) (restore-wide-lineage) (moved-back))
  "restart" (restart)
  "off-writer" (off-writer)
  (throw (ex-info "Unknown admission phase" {})))
(when (System/getenv "DX_CAT2_ADMISSION_PHASE")
  (shutdown-agents)
  (System/exit 0))
