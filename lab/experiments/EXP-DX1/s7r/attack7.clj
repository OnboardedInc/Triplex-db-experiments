(ns s7r-attack7
  "[DX-S7R] The save line's reviewer, seventh pass (head 749785476): the orders of one command's two stored forms that
  the builder's gate (s7/seventh_gate.clj) does not build, what a client without an account sees for its own command
  (the page's section 7), and the first-open change (R6-5). Reviewer's tests; they change no gateway code. One
  DX-S7R_ATTACK line per case. Run by s7r/clj7r.sh after s5/fuzz.clj and s5/attack3_gate.clj (whose helpers it uses).
  S7R_ONLY narrows it: replan, held, lost, tradeoff, import, lookups, connect."
  (:require [clojure.data.json :as json] [clojure.string :as str] [clojure.test :refer [deftest is]]
            [datomic.api :as d] [triplex.gateway.storage :as storage] [triplex.gateway.main :as main]
            [triplex.gateway.feed :as feed] [triplex.gateway.account-claims :as ac] [triplex.gateway.selftest :as rows]
            [s5-fuzz :as fz] [s5-attack3 :as a3] [wfix1-regression :as reference])
  (:import [java.util.concurrent CountDownLatch]))

(def only (some-> (System/getenv "S7R_ONLY") (str/split #",") set))
(defn- run? [k] (or (nil? only) (contains? only k)))
(def counter @#'a3/counter)
(def save @#'a3/save)
(def seed! @#'a3/seed!)
(def at-submit @#'a3/at-submit)
(def holding @#'a3/holding)
(def late! @#'a3/late!)
(def cur @#'a3/cur)
(defn- line [m] (println "DX-S7R_ATTACK" (json/write-str m)))
(defn- k [] (swap! counter inc))
(defn- op [] (str "op7r-" (k)))
(defn- turn-on! [conn] (with-redefs [ac/permitted? true] (ac/turn-on! conn)))
(def pred-on? (or (not= "0" (System/getenv "TX2_PREDECESSOR_LOOKUP")) (= "1" (System/getenv "TX2_ACCOUNT_IDS_NOPRED_FOR_TESTS"))))
(def claims-setting? (= "1" (System/getenv "TX2_ACCOUNT_CLAIMS")))
(def import? (= "1" (System/getenv "TX2_IMPORT_PIPELINE")))
(defn- claims [conn a C]
  (let [db (d/db conn)]
    {:plain (some? (d/entid db [:triplex.claim/command-id C])) :scoped (some? (d/entid db [:triplex.claim/command-id (ac/encode a C)]))}))
(defn- stored-op? [conn id] (some? (d/entid (d/db conn) [:triplex.tx/operation-id id])))
(defn- flags [conn]
  (let [db (d/db conn) s (:e (first (d/datoms db :aevt :triplex.scope/key)))
        v (fn [a] (when (d/entid db a) (:v (first (d/datoms db :eavt s a)))))]
    {:positionRegular (v :triplex.scope/position-regular) :irregular (v :triplex.scope/irregular) :feedIrregular (v :triplex.scope/feed-irregular)}))
(defn- outcome [reply] (when reply [(:status reply) (get-in reply [:body "code"])]))
(defn- path-of [reply] (when reply (select-keys (:body reply) ["subjectReplan" "subjectSave" "subjectDeclined"])))
(defn- fact [owner field value pred] {:owner owner :field field :type :string :value value :pred pred})
(declare save-with-orphan)
(defn- input [conn C facts & [account klass orphan?]]
  (cond-> ((if orphan? save-with-orphan save) conn {:command C :operation (op) :facts facts})
    account (assoc "account" account)
    klass (assoc "writeClass" klass)))

(def block @#'a3/block)
(defn- head [conn] (storage/head-position (d/db conn)))
(defn- save-with-orphan
  "A save as a3/save builds it, plus one more journal row: `:_tx/command-id` naming a command the save does not claim.
  The gateway stores such a save and marks the scope's feed irregular (storage.clj 340-367: a journal whose command
  rows are not all claimed gets :triplex.scope/feed-irregular instead of its journal marker). That flag is one of the
  per-subject writers' mutable flags (subject_save.clj 30): a per-subject transaction planned before it flips refuses
  itself with TRIPLEX_SUBJECT_REPLAN, and the gateway retries it from a fresh database through the general writer
  (storage.clj submit!, the replan branch, 607-625)."
  [conn spec]
  (let [b (block)
        input (second (fz/input-of {:seed 0 :counter counter} (merge {:block b :source (head conn) :retires []} spec)))
        tx (:tx b) oid ((:id b) 200)
        orphan {:id oid :entity_id tx :entity_type "_Transaction" :attribute ":_tx/command-id" :value_type "string"
                :value_string (str "orphan-" (k)) :valid_from 0.0 :recorded_at 1000.0 :recorded_position 1 :schema_version 1 :tx_id tx}]
    (rows/row-input (-> input (update "rows" conj (storage/wire-row orphan)) (update "newIds" conj oid)))))

;; The writers: two saves of one command C for account a's entities, one naming a (n) and one naming none (u), each
;; writing its own entities so that neither refuses the other by a revision or a row identity.
(def writers
  {"creation" (fn [conn name a]
                [(fn [C & [o]] (input conn C [(fact (str "acct/" a "/subject/n" (k)) ":a/f0" "named" nil)] a nil o))
                 (fn [C & [o]] (input conn C [(fact (str "acct/" a "/subject/u" (k)) ":a/f0" "unnamed" nil)] nil nil o))])
   "one owner" (fn [conn name a]
                 [(fn [C & [o]] (input conn C [(fact (str "acct/" a "/subject/s") ":a/f1" "named" (cur name (str "acct/" a "/subject/s") ":a/f1"))] a nil o))
                  (fn [C & [o]] (input conn C [(fact (str "acct/" a "/profile/s") ":a/f1" "unnamed" (cur name (str "acct/" a "/profile/s") ":a/f1"))] nil nil o))])
   "two subjects" (fn [conn name a]
                    [(fn [C & [o]] (input conn C [(fact (str "acct/" a "/subject/s") ":a/f2" "named" (cur name (str "acct/" a "/subject/s") ":a/f2"))
                                                  (fact (str "acct/" a "/profile/s") ":a/f2" "named" (cur name (str "acct/" a "/profile/s") ":a/f2"))] a nil o))
                     (fn [C & [o]] (input conn C [(fact (str "acct/" a "/subject/u" (k)) ":a/f0" "unnamed" nil)
                                                  (fact (str "acct/" a "/profile/u" (k)) ":a/f0" "unnamed" nil)] nil nil o))])})

;; ---------------------------------------------------------------- 1. R6-2 through the per-subject writers' replan retry

(deftest r6-2-a-replanned-save-keeps-its-guard
  ;; The second request runs inside the first's plan-to-submit gap (a3/at-submit), and in the same gap the scope's
  ;; mutable flags change: either the competing request itself carries a journal row naming a command it does not
  ;; claim ("the competing request marks the feed irregular"), or a third save with no command does ("a third save
  ;; marks it"), or nothing does (the builder's order, the control). The guard's forms are chosen by route-data from
  ;; the database it is given; the replan retry calls route-data again on the fresh database, where the competing
  ;; claim is now present.
  (when (and (run? "replan") claims-setting? pred-on?)
    (doseq [[wlabel writer] (sort writers)
            order ["named planned first" "unnamed planned first"]
            flip ["none (the builder's order)" "the competing request marks the feed irregular" "a third save marks it"]]
      (reference/in-scope
        (fn [name conn]
          (let [a (str "p" (k)) _ (seed! name conn a) _ (turn-on! conn)
                C (str "cmd7r-" (k))
                [named unnamed] (writer conn name a)
                competing-marks? (= flip "the competing request marks the feed irregular")
                [first-in second-in] (if (= order "named planned first")
                                       [(named C) (unnamed C competing-marks?)]
                                       [(unnamed C) (named C competing-marks?)])
                w (when (= flip "a third save marks it")
                    (save-with-orphan conn {:no-command true :operation (op) :facts [(fact (str "x/w" (k)) ":a/f0" "w" nil)]}))
                before (flags conn)
                inner (atom nil) third (atom nil)
                outer (at-submit name first-in #(do (reset! inner (reference/send name second-in))
                                                   (when w (reset! third (reference/send name w)))))
                c (claims conn a C)
                r {:case "one command, a named and an unnamed request, the second inside the first's gap" :writer wlabel
                   :order order :flagChange flip :flagsBefore before :flagsAfter (flags conn)
                   :first (outcome outer) :firstPath (path-of outer) :second (outcome @inner) :third (outcome @third)
                   :plainClaim (:plain c) :scopedClaim (:scoped c) :committedTwice (and (:plain c) (:scoped c))}]
            (line r)
            (is (= [200 nil] (:second r)) [wlabel order flip "the setup: the competing request is stored"])
            (when w (is (= [200 nil] (:third r)) [wlabel order flip "the setup: the third save is stored"]))
            (is (not (:committedTwice r)) [wlabel order flip "one command is committed at most once"])
            (is (= [409 "CommandConflict"] (:first r)) [wlabel order flip "the save planned first is refused CommandConflict"])))))))

;; ---------------------------------------------------------------- 2. the guard is in the transaction (a gateway gone between plan and commit)

(deftest r6-2-a-transaction-the-gateway-no-longer-waits-for
  ;; The first request's transaction is handed to Datomic and held (a3/holding): the request answers 503
  ;; OutcomeUnknown, as when its gateway stops or restarts after submitting. The other request is then stored, and the
  ;; held transaction is let through afterwards: the guard inside it must refuse it, whatever gateway planned it.
  (when (and (run? "held") claims-setting? pred-on?)
    (doseq [[wlabel writer] (sort writers) order ["named held" "unnamed held"]]
      (reference/in-scope
        (fn [name conn]
          (let [a (str "h" (k)) _ (seed! name conn a) _ (turn-on! conn)
                C (str "cmd7h-" (k))
                [named unnamed] (writer conn name a)
                n (named C) u (unnamed C)
                [first-in second-in] (if (= order "named held") [n u] [u n])
                [outer held] (holding 1 #(reference/send name first-in))
                inner (reference/send name second-in)
                late (late! held)
                c (claims conn a C)
                r {:case "the first request's transaction held past its answer, the other stored, then the held one let through"
                   :writer wlabel :order order :first (outcome outer) :second (outcome inner) :late late
                   :plainClaim (:plain c) :scopedClaim (:scoped c) :committedTwice (and (:plain c) (:scoped c))}]
            (line r)
            (is (= [503 "OutcomeUnknown"] (:first r)) [wlabel order "the setup: the first request's outcome is unknown"])
            (is (= [200 nil] (:second r)) [wlabel order "the other request is stored"])
            (is (= "refused" (:late late)) [wlabel order "the held transaction is refused at commit"])
            (is (not (:committedTwice r)) [wlabel order "one command is committed at most once"])))))))

;; ---------------------------------------------------------------- 3. a replay after a lost reply, each form

(deftest r6-2-replays-after-a-lost-reply
  ;; The first request is stored and its reply is lost: the client sends it again (the same operation ID), or sends the
  ;; command again under a new operation ID, and the other client sends its own form. Nothing is stored twice; the
  ;; lookups each client makes answer the one stored transaction.
  (when (and (run? "lost") claims-setting? pred-on?)
    (doseq [first-form ["named" "unnamed"]]
      (reference/in-scope
        (fn [name conn]
          (let [a (str "l" (k)) _ (seed! name conn a) _ (turn-on! conn)
                C (str "cmd7l-" (k)) [named unnamed] ((writers "creation") conn name a)
                n (named C) u (unnamed C)
                [f s] (if (= first-form "named") [n u] [u n])
                r1 (reference/send name f)
                same (reference/send name f)
                fresh (reference/send name (assoc f "operationId" (op)))
                other (reference/send name s)
                c (claims conn a C)
                ents (fn [input] (vec (remove #(str/starts-with? % "_") (get input "entities"))))
                look-named (:body (reference/route name "v1" "claim" {"commandId" C "account" a}))
                look-unnamed (:body (reference/route name "v1" "claim" {"commandId" C "entities" (ents u)}))
                r {:case "the first form stored, its reply lost; the same request again, the command under a new operation, the other form"
                   :firstForm first-form :stored (outcome r1) :sameAgain (outcome same) :newOperation (outcome fresh) :otherForm (outcome other)
                   :plainClaim (:plain c) :scopedClaim (:scoped c) :committedTwice (and (:plain c) (:scoped c))
                   :namedLookup look-named :unnamedLookupByEntities look-unnamed}]
            (line r)
            (is (= [200 nil] (:stored r)))
            (is (= [409 "OperationDuplicate"] (:sameAgain r)))
            (is (= 409 (first (:newOperation r))))
            (is (= [409 "CommandConflict"] (:otherForm r)))
            (is (not (:committedTwice r)))))))))

;; ---------------------------------------------------------------- 4. the stated trade-off, and whether it can starve an account

(deftest r6-2-another-party-inside-the-gap
  ;; The page's trade-off (1.2): a request naming none for entities of no account (the system) or of another account
  ;; takes the account's command ID inside the account's plan-to-commit gap; the account's save is refused 409. Is the
  ;; refusal exact (nothing stored under the refused operation), and what does the account's retry get? The SDK's
  ;; adapter answers 409 CommandConflict with DatomicSerializationConflict, so core runs the transaction again; its
  ;; claimCommand asks the claim route (naming the account), and sends the save again when no claim is found.
  (when (and (run? "tradeoff") claims-setting? pred-on?)
    (doseq [party ["the system (entities of no account)" "another account's client"]]
      (reference/in-scope
        (fn [name conn]
          (let [a (str "t" (k)) b (str "tb" (k)) _ (seed! name conn a) _ (seed! name conn b) _ (turn-on! conn)
                C (str "cmd7t-" (k))
                n (input conn C [(fact (str "acct/" a "/subject/n" (k)) ":a/f0" "named" nil)] a)
                other (input conn C [(fact (if (str/starts-with? party "the system") (str "x/sys" (k)) (str "acct/" b "/subject/o" (k))) ":a/f0" "other" nil)])
                inner (atom nil)
                outer (at-submit name n #(reset! inner (reference/send name other)))
                refused-stored (stored-op? conn (get n "operationId"))
                look (:body (reference/route name "v1" "claim" {"commandId" C "account" a}))
                begin (:body (reference/route name "v2" "begin" {"commandId" C "account" a "ids" []}))
                retry (reference/send name (assoc n "operationId" (op)))
                again (reference/send name (assoc n "operationId" (op)))
                c (claims conn a C)
                r {:case "another party takes the account's command ID inside the account's gap" :party party
                   :account (outcome outer) :other (outcome @inner) :refusedOperationStored refused-stored
                   :claimLookupNamingTheAccount look :beginNamingTheAccount (select-keys begin ["claim" "claimTaken"])
                   :theAccountsSaveSentAgain (outcome retry) :andOnceMore (outcome again)
                   :plainClaim (:plain c) :scopedClaim (:scoped c)}]
            (line r)
            (is (= [200 nil] (:other r)))
            (is (= [409 "CommandConflict"] (:account r)) "the stated trade-off")
            (is (not refused-stored) "the refused save stored nothing")))))))

;; ---------------------------------------------------------------- 5. import frames and their replay

(deftest r6-2-import-frames
  ;; TX2_IMPORT_PIPELINE=1 (setting accounts-on-import): import frames ("writeClass" "import") of one command, a named and
  ;; an unnamed one, in each gap order, then the stored frame sent again.
  (when (and (run? "import") claims-setting? pred-on? import?)
    (doseq [order ["named planned first" "unnamed planned first"]]
      (reference/in-scope
        (fn [name conn]
          (let [a (str "i" (k)) _ (seed! name conn a) _ (turn-on! conn)
                C (str "load7r/" (k) "/frame")
                n (input conn C [(fact (str "acct/" a "/subject/in" (k)) ":a/f0" "named" nil)] a "import")
                u (input conn C [(fact (str "acct/" a "/subject/iu" (k)) ":a/f0" "unnamed" nil)] nil "import")
                [first-in second-in] (if (= order "named planned first") [n u] [u n])
                inner (atom nil)
                outer (at-submit name first-in #(reset! inner (reference/send name second-in)))
                stored-one (if (= [200 nil] (outcome outer)) first-in second-in)
                replay (reference/send name stored-one)
                replay-new (reference/send name (assoc stored-one "operationId" (op)))
                c (claims conn a C)
                r {:case "two import frames of one command, the second inside the first's gap, then the stored one again" :order order
                   :first (outcome outer) :second (outcome @inner) :replaySame (outcome replay) :replayNewOperation (outcome replay-new)
                   :plainClaim (:plain c) :scopedClaim (:scoped c) :committedTwice (and (:plain c) (:scoped c))}]
            (line r)
            (is (not (:committedTwice r)))
            (is (= 409 (first (:replaySame r))))
            (is (= 409 (first (:replayNewOperation r))))))))))

;; ---------------------------------------------------------------- 6. the page's section 7: a client without claimAccount

(deftest a-client-without-an-account-looks-up-its-own-command
  ;; Under the setting, a client of account a without claimAccount saves command C (stored plain: its entities are all
  ;; a's) and then looks C up as the SDK does: DatomicClient.claim and transactCommand send the save's entities, never
  ;; an account (DatomicClient.ts 1866-1876, 1944-1949; DatomicStorageAdapter.ts 1536 passes state.entities). Every
  ;; lookup route is asked: claim, begin (claimTaken), command (txId). Then the same for a plain claim of another
  ;; account and of the system, and the same lookups naming the account.
  (when (and (run? "lookups") claims-setting? pred-on?)
    (reference/in-scope
      (fn [name conn]
        (let [a (str "k" (k)) b (str "kb" (k)) _ (seed! name conn a) _ (seed! name conn b) _ (turn-on! conn)
              own-subject (str "acct/" a "/subject/own" (k))
              C-own (str "cmd7k-" (k)) C-b (str "cmd7k-" (k)) C-sys (str "cmd7k-" (k))
              stored-own (reference/send name (input conn C-own [(fact own-subject ":a/f0" "mine" nil)]))
              stored-b (reference/send name (input conn C-b [(fact (str "acct/" b "/subject/x" (k)) ":a/f0" "b's" nil)]))
              stored-sys (reference/send name (input conn C-sys [(fact (str "x/sys" (k)) ":a/f0" "system" nil)]))
              ask (fn [C body]
                    (let [cl (:body (reference/route name "v1" "claim" (merge {"commandId" C "receipt" true} body)))
                          bg (:body (reference/route name "v2" "begin" (merge {"commandId" C "ids" []} body)))
                          cm (:body (reference/route name "v2" "command" (merge {"commandId" C} body)))]
                      {:claim (cond-> (select-keys cl ["txId" "taken"]) (get cl "receipt") (assoc "receipt" (get-in cl ["receipt" "status"])))
                       :begin (select-keys bg ["claim" "claimTaken"]) :command (select-keys cm ["txId"])}))
              by-entities {"entities" [own-subject]}
              r {:case "what each lookup route answers for plain claims committed after the setting"
                 :stored [(outcome stored-own) (outcome stored-b) (outcome stored-sys)]
                 :ownByEntities (ask C-own by-entities) :ownWithoutEntities (ask C-own {}) :ownNamingTheAccount (ask C-own {"account" a})
                 :otherAccountsByEntities (ask C-b by-entities) :systemsByEntities (ask C-sys by-entities)}]
          (line r)
          (is (= [[200 nil] [200 nil] [200 nil]] (:stored r)))
          ;; The contract: a save that was stored is never answered refused. Its own client's lookup must find it.
          (is (some? (get-in r [:ownByEntities :claim "txId"])) "the client's own stored command is found by its claim lookup")
          (is (not (get-in r [:ownByEntities :claim "taken"])) "and is not answered taken")
          (is (not (get-in r [:ownByEntities :begin "claimTaken"])) "begin does not answer it taken")
          (is (some? (get-in r [:ownByEntities :command "txId"])) "the command route finds it")
          ;; R2-4 kept: another account's plain claim is never returned to a's client.
          (is (nil? (get-in r [:otherAccountsByEntities :claim "txId"])) "another account's claim is not returned"))))))

;; ---------------------------------------------------------------- 7. R6-5: first opens

(deftest first-opens
  ;; d/connect redefined to wait or fail per database (as the builder's case does), on datomic:mem databases:
  ;; (a) a failed first open is not kept: neither the view cache nor the opener table holds the database afterwards,
  ;;     and the next call opens it; (b) a subscription that fails after a successful connect is not kept either;
  ;; (c) the first open of B while A's slow first open fails, and while A's open is waited on by four other threads;
  ;; (d) a delete of A while A's first open is in flight (main/delete-scope!'s order: it waits on the open through
  ;;     sync-db, then removes the view): no view of a deleted database is left in the cache.
  (when (run? "connect")
    (let [mk (fn [] (let [u (str "datomic:mem://s7r-conn-" (k))] (d/create-database u) u))
          ;; the opener table exists on the head only (the base keeps the gateway-wide lock)
          opening (fn [] (if-let [v (ns-resolve 'triplex.gateway.main 'opening)] @@v {}))
          connect d/connect subscribe feed/subscribe!
          plan (atom {}) connects (atom {})]
      (with-redefs [d/connect (fn [u] (swap! connects update u (fnil inc 0))
                                (let [{:keys [sleep fail]} (get @plan u)]
                                  (when sleep (Thread/sleep sleep))
                                  (when (and fail (pos? @fail)) (swap! fail dec) (throw (ex-info "transactor unavailable (test)" {}))))
                                (connect u))
                    feed/subscribe! (fn [conn & more]
                                      (if-let [f (some (fn [[u {:keys [sub-fail]}]] (when (and sub-fail (pos? @sub-fail) (= conn (connect u))) sub-fail)) @plan)]
                                        (do (swap! f dec) (throw (ex-info "subscription failed (test)" {})))
                                        (apply subscribe conn more)))]
        (let [ua (mk) ub (mk) uc (mk) ud (mk)
              _ (swap! plan assoc ua {:fail (atom 1) :sleep 200})
              a1 (try (main/connection-view ua) :opened (catch Exception e (.getMessage e)))
              cached-after-failure (contains? @main/connections ua)
              opener-after-failure (contains? (opening) ua)
              a2 (try (main/connection-view ua) :opened (catch Exception e (.getMessage e)))
              _ (swap! plan assoc ub {:sub-fail (atom 1)})
              b1 (try (main/connection-view ub) :opened (catch Exception e (.getMessage e)))
              b-cached (contains? @main/connections ub)
              b2 (try (main/connection-view ub) :opened (catch Exception e (.getMessage e)))
              ;; (c) C fails after 2 s with four waiters; D's first open starts 0.3 s in
              _ (swap! plan assoc uc {:fail (atom 1) :sleep 2000})
              t0 (System/nanoTime) ms #(quot (- (System/nanoTime) t0) 1000000)
              waiters (doall (for [_ (range 5)] (future (try (main/connection-view uc) [:opened (ms)] (catch Exception e [:threw (ms)])))))
              _ (Thread/sleep 300)
              d-open (future (main/connection-view ud) (ms))
              d-ms @d-open
              cs (mapv deref waiters)
              ;; (d) main/delete-scope! of a scope while this gateway's first open of it (1 s) is in flight: the scope is
              ;; created, its view dropped from the cache (as for a database another gateway created), then opened slowly
              e-cached-after (with-redefs [main/uri-template "datomic:mem://{db}"]
                               (let [scope (json/write-str ["triplex-scope-v1" "test" "s7r-delete" (str (java.util.UUID/randomUUID)) 0])
                                     dbname (:db (main/create-scope! nil scope "lean" true true))
                                     uri (main/db-uri dbname)
                                     _ (swap! main/connections dissoc uri)
                                     _ (swap! plan assoc uri {:sleep 1000})
                                     e-open (future (main/connection-view uri))
                                     _ (Thread/sleep 200)
                                     _ (main/delete-scope! nil scope)
                                     _ (deref e-open 5000 nil)]
                                 (contains? @main/connections uri)))
              r {:case "first opens: failures not kept, other databases not held, a delete during an open"
                 :failedOpen a1 :cachedAfterFailure cached-after-failure :openerAfterFailure opener-after-failure :thenOpened a2
                 :subscriptionFailed b1 :cachedAfterSubscriptionFailure b-cached :thenOpenedAgain b2
                 :waitersOnAFailingOpen (frequencies (map first cs)) :waitersDoneMs (mapv second cs) :otherDatabaseOpenedMs d-ms
                 :deleteDuringOpenLeavesAView e-cached-after :openerTableEmpty (empty? (opening))}]
          (line r)
          (is (not cached-after-failure) "a failed first open is not cached")
          (is (not opener-after-failure) "nor left in the opener table")
          (is (= :opened a2) "the next call opens it")
          (is (not b-cached) "a failed subscription is not cached")
          (is (= :opened b2))
          (is (< d-ms 1500) "another database's first open does not wait for a failing one")
          (is (= {:opened 4 :threw 1} (frequencies (map first cs))) "the opener's failure is its own; the waiters open again")
          (is (not e-cached-after) "a delete during a first open leaves no view of the deleted database")
          (is (:openerTableEmpty r)))))))

(defn main []
  (let [res (clojure.test/run-tests 's7r-attack7)]
    (println "DX-S7R_RESULT" (json/write-str {:test (:test res) :pass (:pass res) :fail (:fail res) :error (:error res)
                                             :settings (into (sorted-map) (filter (fn [[k]] (str/starts-with? k "TX2_")) (System/getenv)))}))
    (shutdown-agents)
    (System/exit (if (zero? (+ (:fail res) (:error res))) 0 1))))
