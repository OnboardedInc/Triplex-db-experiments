(ns review-profile
  (:require [clojure.data.json :as json]
            [datomic.api :as d]
            [triplex.gateway.catalogue-write :as seen]
            [triplex.gateway.group :as group]
            [triplex.gateway.group-prepare :as prepared]
            [triplex.gateway.main :as main]
            [triplex.gateway.privacy :as privacy]
            [triplex.gateway.scope :as scope]
            [triplex.gateway.selftest :as rows]
            [triplex.gateway.storage :as storage])
  (:import [java.io ByteArrayInputStream]
           [java.nio.charset StandardCharsets]
           [java.util UUID]))

(defn check! [label expected observed]
  (when-not (= expected observed)
    (throw (ex-info label {:expected expected :observed observed}))))

(defn frame [position id attribute]
  (let [row (storage/wire-row {:id id :entity_id "acct/example/one" :attribute attribute
                               :value_type "string" :value_string "value" :valid_from 0.0
                               :recorded_at (double position) :recorded_position position
                               :schema_version 1 :tx_id id})]
    (rows/row-input {"operationId" id "sourceK" (dec position) "position" position
                     "rows" [row] "newIds" [id] "claims" []})))

(defn request! [method uri input]
  (let [wire (.getBytes ^String (json/write-str input) StandardCharsets/UTF_8)
        reply (main/handler {:request-method method :uri uri
                             :body (ByteArrayInputStream. wire)})
        body (:body reply)]
    [(:status reply) (json/read-str (if (string? body) body (String. ^bytes body StandardCharsets/UTF_8)))]))

(defn submit! [name input]
  (request! :post (str "/v1/db/" name "/transact") input))

(defn accepted-tx! [name input]
  (let [[status payload] (submit! name input)]
    (check! (str "Save status: " (get payload "code")) 200 status)
    (check! "Reply names the operation submitted" (get input "operationId") (get payload "operationId"))
    (d/t->tx (parse-long (get-in payload ["t" "v"])))))

(defn save! [name position id attribute]
  (accepted-tx! name (frame position id attribute)))

(defn membership-tx [db attribute]
  (some-> (first (d/datoms db :eavt (d/entid db :triplex.catalog/ready)
                          :triplex.catalog/seen attribute)) :tx))

;; [DX-CAT2R] Why: read the physical log at each reply's exact transaction, including the disabled peer's save.
;; Rejected: comparing membership only after another save has had a chance to fill it in.
(defn check-row! [conn db tx id]
  (let [entry (first (d/tx-range (d/log conn) (d/tx->t tx) (inc (d/tx->t tx))))
        attr (d/entid db :triplex.entity/row)
        row-ids (for [datom (:data entry) :when (and (:added datom) (= attr (:a datom)))]
                  (:id ((requiring-resolve 'triplex.gateway.lean/decode) (:v datom))))]
    (check! "One row in the save's physical transaction" [id] (vec row-ids))))

(defn with-scope [kind work]
  (let [scope (json/write-str ["triplex-scope-v1" "review" kind (str (UUID/randomUUID)) 0])
        name (:db (main/create-scope! nil scope "lean" true true))
        uri (main/db-uri name)
        conn (main/connection uri)]
    (try (work name conn uri)
         (finally (main/delete-scope! nil scope)))))

(defn profile-transition! [name conn uri]
  (let [ready (requiring-resolve 'triplex.gateway.attribute-catalogue/ready)
        route (str "/v1/db/" name "/")]
    (check! "Admitted at birth" true (boolean (ready name (main/sync-db uri))))
    (let [control (save! name 1 "control" ":review/control")
          db (main/sync-db uri)]
      (check-row! conn db control "control")
      (check! "Control membership shares the row's transaction" control (membership-tx db ":review/control")))
    (let [before (main/sync-db uri)
          profile (requiring-resolve 'triplex.gateway.removal-commit/catalogue-writer-profile)
          read-profile @profile
          lookups (atom 0)]
      (with-redefs-fn {#'privacy/catalogue-enabled? false
                       #'main/connections (atom {})
                       profile (fn [db] (swap! lookups inc) (read-profile db))}
        (fn []
          (check! "Off peer still reads" 200 (first (request! :get (str route "basis") nil)))
          (doseq [[status body] [(submit! name (frame 2 "first-use" ":review/profile"))
                                 (request! :post (str route "fence") {"operationId" "first-use"})
                                 (request! :post (str route "protection") {"attributes" [":review/profile"]})]]
            (check! "Off writer refused" [409 "CatalogueWriterRequired"] [status (get body "code")]))
          (check! "Only the first connect checks the marked scope" 1 @lookups)))
      (let [db (main/sync-db uri)]
        (check! "Disabled peer did not advance the native cut" (d/basis-t before) (d/basis-t db))
        (check! "Disabled peer left no row, claim or membership" [nil nil nil]
                [(d/entid db [:triplex.tx/operation-id "first-use"])
                 ((requiring-resolve 'triplex.gateway.lean/by-id) db "first-use")
                 (membership-tx db ":review/profile")])
        (check! "The recorded profile stays admitted" true (boolean (ready name db))))
      (let [tx (save! name 2 "first-covered" ":review/profile") db (main/sync-db uri)]
        (check-row! conn db tx "first-covered")
        (check! "First successful save carries membership" tx (membership-tx db ":review/profile")))
      (println "DX-CAT2RA: off peer read and refused writes at one lookup without moving the native cut"))))

(defn compact-first! [name conn uri]
  ;; [DX-CAT2RA] Why: prove a frame the scheduler could group is sent solo with its first-name operation.
  ;; Rejected: checking group size for an otherwise ineligible frame (it would already go solo).
  (let [original group/submit!
        calls (atom [])
        id "compact-first"
        field ":review/compact"
        frame (frame 1 id field)
        compact (-> frame (dissoc "rows" "rowTexts" "newIds")
                    (assoc "rowMode" "texts" "freshTexts" [(get-in frame ["rowTexts" id])]))
        tx (with-redefs [group/submit! (fn [conn {:keys [params eligible] :as entry}]
                                        (swap! calls conj [(boolean (group/eligible? (d/db conn) params))
                                                           eligible (:catalogue-additions params)])
                                        (original conn entry))]
             (accepted-tx! name compact))
        db (main/sync-db uri)]
    (check! "First use overrides otherwise eligible group entry" [[true false true]] @calls)
    (check-row! conn db tx id)
    (check! "Compact first membership shares the row transaction" tx (membership-tx db field))
    (println "DX-CAT2RA: compact first-use frame selected solo and row and name share its physical transaction")))

(defn speculative-and-refused! [name conn uri]
  ;; [DX-CAT2RA] Why: compare a real trial report and a definite native refusal against a later successful write.
  ;; Rejected: proving absence only before the candidate was planned.
  (let [id "speculative-row" field ":review/speculative"
        first (frame 1 id field)
        db (main/sync-db uri)
        context (seen/context name conn db)
        planned (storage/tx-data db first (scope/entity db) context)
        trial (:db-after (d/with db planned))]
    (check! "Trial contains membership" (d/t->tx (d/basis-t trial)) (membership-tx trial field))
    (let [trial-context (seen/context name conn trial)
          candidate [{:id id :attribute field}]]
      (check! "Trial cannot satisfy a later lookup" 1 (count (seen/additions trial-context candidate #{id} #{}))))
    (check! "Durable cut lacks trial membership" nil (membership-tx (main/sync-db uri) field))
    (let [seed (save! name 1 "seed" ":review/seed")
          refused (assoc (frame 2 "refused" field) "sourceK" 0 "span" 1)
          [status payload] (submit! name refused)
          before (main/sync-db uri)]
      (check! "Native refusal status" 409 status)
      (check! "Native refusal code" "CasConflict" (get payload "code"))
      (check! "Refusal did not advance the durable cut" seed (d/t->tx (d/basis-t before)))
      (check! "Refused operation was not committed" nil (d/entid before [:triplex.tx/operation-id "refused"]))
      (check! "Refusal left no membership" nil (membership-tx before field))
      (let [tx (accepted-tx! name (frame 2 id field))
            after (main/sync-db uri)]
        (check-row! conn after tx id)
        (check! "Later first use still records membership" tx (membership-tx after field))))
    (println "DX-CAT2RA: trial and native refusal could not suppress the first durable membership")))

(defn lost-reply! [name conn uri]
  ;; [DX-CAT2RA] Why: exercise the gateway timeout branch after a real native commit, before it can learn from the report.
  ;; Rejected: losing only the HTTP response (the cache would already have consumed the native report).
  (let [field ":review/ack-gap"
        id "lost-peer-reply"
        submit storage/submit!
        initial (seen/stats)
        [status payload] (with-redefs [storage/submit!
                                       (fn [& args]
                                         (let [pending (apply submit args)]
                                           (reify clojure.lang.IBlockingDeref
                                             (deref [_ _ timeout]
                                               @pending
                                               timeout))))]
                           (submit! name (frame 1 id field)))
        db (main/sync-db uri)
        tx (d/entid db [:triplex.tx/operation-id id])
        before (seen/stats)]
    (check! "Unknown-outcome reply" [503 "OutcomeUnknown"] [status (get payload "code")])
    (check-row! conn db tx id)
    (check! "The unknown outcome persisted row and membership" tx (membership-tx db field))
    (check! "Timeout never observed the native report" (:facts initial) (:facts before))
    (let [second-tx (save! name 2 "second-after-ack-gap" field)
          after (main/sync-db uri)
          stats (seen/stats)]
      (check-row! conn after second-tx "second-after-ack-gap")
      (check! "The subsequent save learned by one exact lookup" (inc (:lookups before)) (:lookups stats))
      (check! "The subsequent save emitted no additional membership" (:ops before) (:ops stats))
      (check! "Original membership coordinate was preserved" tx (membership-tx after field)))
    (println "DX-CAT2RA: a lost native reply was resolved by a durable name lookup")))

(with-redefs [group/enabled true prepared/enabled true]
  (with-scope "prepared-compact" compact-first!)
  (with-scope "transient-results" speculative-and-refused!))
(with-scope "lost-reply" lost-reply!)
(with-scope "writer-profile" profile-transition!)

(System/exit 0)
