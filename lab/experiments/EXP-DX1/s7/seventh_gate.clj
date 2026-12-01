(ns s7-seventh
  "[DX-S7] The save line's seventh pass: the sixth review's R6-2 (one command committing twice, the third order),
  R6-4 (a body that is JSON but not an object on transact, fence and settings) and R6-5 (the gateway-wide lock held
  while a first connect waits). One DX-S7_GATE line per case; DX-S7_ANSWER lines are the full answer table that
  s7/answers.py compares between two trees. Run by s7/clj-tree.sh (mode seventh) after s5/fuzz.clj, s5/attack3_gate.clj
  to s5/attack6_gate.clj (whose helpers it uses). S7_ONLY narrows it: orders, fleet, bodies, connect."
  (:require [clojure.data.json :as json] [clojure.string :as str] [clojure.test :refer [deftest is]]
            [datomic.api :as d] [triplex.gateway.storage :as storage] [triplex.gateway.main :as main]
            [triplex.gateway.feed :as feed] [triplex.gateway.account-claims :as ac]
            [s5-fuzz :as fz] [s5-attack3 :as a3] [wfix1-regression :as reference])
  (:import [java.io ByteArrayInputStream] [java.nio.charset StandardCharsets] [java.util.concurrent CountDownLatch]))

(def only (some-> (System/getenv "S7_ONLY") (str/split #",") set))
(defn- run? [k] (or (nil? only) (contains? only k)))
(def counter @#'a3/counter)
(def save @#'a3/save)
(def seed! @#'a3/seed!)
(def at-submit @#'a3/at-submit)
(defn- line [m] (println "DX-S7_GATE" (json/write-str m)))
(defn- with-account [input account] (cond-> input account (assoc "account" account)))
(defn- op [] (str "op7-" (swap! counter inc)))
(defn- turn-on! [conn] (with-redefs [ac/permitted? true] (ac/turn-on! conn)))
(def pred-on? (or (not= "0" (System/getenv "TX2_PREDECESSOR_LOOKUP")) (= "1" (System/getenv "TX2_ACCOUNT_IDS_NOPRED_FOR_TESTS"))))
(def claims-setting? (= "1" (System/getenv "TX2_ACCOUNT_CLAIMS")))
(defn- claims [conn a C]
  (let [db (d/db conn)]
    {:plain (some? (d/entid db [:triplex.claim/command-id C])) :scoped (some? (d/entid db [:triplex.claim/command-id (ac/encode a C)]))}))
(defn- fact [owner value] {:owner owner :field ":a/f0" :type :string :value value :pred nil})
(defn- named [conn a C owner] (with-account (save conn {:command C :operation (op) :facts [(fact owner "named")]}) a))
(defn- unnamed [conn C owner] (save conn {:command C :operation (op) :facts [(fact owner "unnamed")]}))
(defn- lookup [name body] (:body (reference/route name "v1" "claim" body)))

;; ---------------------------------------------------------------- 1. R6-2: every order of the two forms of one command

(deftest one-command-in-every-order
  ;; The account's client names account a; a request naming none writes a's entities under the same command C (a
  ;; client of the account without claimAccount, the system, an older build's planner). Five orders: the two the fifth
  ;; and sixth passes closed (one committed before the other was planned), the third (both planned before either
  ;; commits: the second runs inside the first's plan-to-submit gap, each way), and both at once on two threads.
  (when (and (run? "orders") claims-setting? pred-on?)
    (doseq [order ["named committed, then unnamed" "unnamed committed, then named"
                   "named planned first, unnamed inside its gap" "unnamed planned first, named inside its gap"]]
      (reference/in-scope
        (fn [name conn]
          (let [a (str "o" (swap! counter inc)) _ (seed! name conn a) _ (turn-on! conn)
                C (str "cmd7-" (swap! counter inc))
                n (named conn a C (str "acct/" a "/subject/c1")) u (unnamed conn C (str "acct/" a "/subject/c2"))
                [r1 r2] (case order
                          "named committed, then unnamed" [(reference/send name n) (reference/send name u)]
                          "unnamed committed, then named" [(reference/send name u) (reference/send name n)]
                          "named planned first, unnamed inside its gap" (let [inner (atom nil) outer (at-submit name n #(reset! inner (reference/send name u)))] [@inner outer])
                          "unnamed planned first, named inside its gap" (let [inner (atom nil) outer (at-submit name u #(reset! inner (reference/send name n)))] [@inner outer]))
                c (claims conn a C)
                r {:case "one command, a named and an unnamed request" :order order :first (reference/outcome r1) :second (reference/outcome r2)
                   :plainClaim (:plain c) :scopedClaim (:scoped c) :committedTwice (and (:plain c) (:scoped c))}]
            (line r)
            (is (not (:committedTwice r)) [order "one command is committed at most once"])
            (is (= [200 nil] (:first r)) [order "the first to commit is stored"])
            (is (= [409 "CommandConflict"] (:second r)) [order "the other is refused CommandConflict"])))))
    (reference/in-scope
      (fn [name conn]
        (let [a (str "o" (swap! counter inc)) _ (seed! name conn a) _ (turn-on! conn)
              pairs (Integer/parseInt (or (System/getenv "S6_PAIRS") "10"))
              results (vec (for [_ (range pairs)]
                             (let [C (str "cmd7c-" (swap! counter inc))
                                   n (named conn a C (str "acct/" a "/subject/c1")) u (unnamed conn C (str "acct/" a "/subject/c2"))
                                   latch (CountDownLatch. 1)
                                   f1 (future (.await latch) (reference/outcome (reference/send name n)))
                                   f2 (future (.await latch) (reference/outcome (reference/send name u)))]
                               (.countDown latch)
                               (let [x [@f1 @f2] c (claims conn a C)] {:answers x :twice (and (:plain c) (:scoped c)) :stored (count (filter #{[200 nil]} x))}))))
              r {:case "one command, a named and an unnamed request at once on two threads" :pairs pairs
                 :committedTwice (count (filter :twice results)) :storedOnce (count (filter #(= 1 (:stored %)) results))
                 :answers (frequencies (map #(pr-str (:answers %)) results))}]
          (line r)
          (is (zero? (:committedTwice r)) "one command is committed at most once")
          (is (= pairs (:storedOnce r)) "exactly one of each pair is stored"))))))

(deftest forms-present-at-planning-keep-their-rules
  ;; The guard checks only the forms absent when the save was planned: a plain claim of no one account's entities (the
  ;; system's) committed after the setting is still ignored by the account (R4-5), and the account's save of that
  ;; command is still stored.
  (when (and (run? "orders") claims-setting? pred-on?)
    (reference/in-scope
      (fn [name conn]
        (let [a (str "o" (swap! counter inc)) _ (seed! name conn a) _ (turn-on! conn)
              C (str "cmd7s-" (swap! counter inc))
              sys (reference/send name (unnamed conn C (str "x/sys7-" (swap! counter inc))))
              acct (reference/send name (named conn a C (str "acct/" a "/subject/c1")))
              c (claims conn a C)
              r {:case "a system save, then the account's save of the same command ID" :system (reference/outcome sys)
                 :account (reference/outcome acct) :plainClaim (:plain c) :scopedClaim (:scoped c)}]
          (line r)
          (is (= [200 nil] (:system r)))
          (is (= [200 nil] (:account r)) "a plain claim of no one account's entities does not refuse the account's save"))))))

;; ---------------------------------------------------------------- 2. what a mixed fleet sees during rollout

(deftest a-client-without-claim-account
  ;; A client of account a that does not set claimAccount sends requests naming no account for a's entities, and
  ;; looks its commands up by the entities it wrote (account-for). Its view, alone and beside the account's client.
  (when (and (run? "fleet") claims-setting? pred-on?)
    (reference/in-scope
      (fn [name conn]
        (let [a (str "f" (swap! counter inc)) _ (seed! name conn a) _ (turn-on! conn)
              S (str "acct/" a "/subject/c2")
              ;; alone: stored plain; its lookup by entities finds it; the same request again answers as today
              C1 (str "cmd7f-" (swap! counter inc)) u1 (unnamed conn C1 S)
              alone (reference/send name u1)
              again (reference/send name (assoc u1 "operationId" (op)))
              look1 (lookup name {"commandId" C1 "entities" [S]})
              ;; beside the account's client, which committed the command first
              C2 (str "cmd7f-" (swap! counter inc))
              first-named (reference/send name (named conn a C2 (str "acct/" a "/subject/c1")))
              then-unnamed (reference/send name (unnamed conn C2 S))
              look2 (lookup name {"commandId" C2 "entities" [S]})
              look2-plain (lookup name {"commandId" C2})
              r {:case "a client of the account without claimAccount"
                 :alone (reference/outcome alone) :sameCommandAgain (reference/outcome again) :lookupByEntities (some? (get look1 "txId"))
                 :afterTheAccountsClient (reference/outcome then-unnamed) :itsLookupByEntities (some? (get look2 "txId"))
                 :itsLookupWithoutEntities (get look2-plain "txId") :claims (claims conn a C2)}]
          (line r)
          (is (= [200 nil] (:alone r)))
          (is (= [409 "CommandConflict"] (:afterTheAccountsClient r)) "the command is not stored again")
          (is (:itsLookupByEntities r) "its lookup by its entities finds the command the account's client stored"))))))

;; ---------------------------------------------------------------- 3. R6-4: the full answer table of bodies x routes

(def bodies [["not JSON" "this is not json"] ["empty" ""] ["truncated" "{\"rows\": ["] ["an array" "[1,2]"] ["an empty array" "[]"]
             ["a number" "42"] ["a negative decimal" "-1.5"] ["null" "null"] ["a string" "\"text\""] ["an empty string" "\"\""]
             ["true" "true"] ["false" "false"] ["a map of the wrong shape" "{\"rows\": 5}"] ["an empty map" "{}"]])
(def routes [["v1" "transact"] ["v1" "fence"] ["v1" "settings"] ["v1" "protection"] ["v1" "claim"] ["v1" "read"]
             ["v1" "snapshot"] ["v1" "q"] ["v1" "release"] ["v1" "erase"] ["v1" "restore-erasure"] ["v2" "reach"]
             ["v2" "transactions"] ["v2" "journal"] ["v2" "command"]])
(defn- raw [name [version action] ^String body]
  (let [{:keys [status body]} (try (main/route-handler {:request-method :post :uri (str "/" version "/db/" name "/" action)
                                                        :body (ByteArrayInputStream. (.getBytes body StandardCharsets/UTF_8))})
                                   (catch Throwable e {:status "threw" :body (str (class e))}))
        text (cond (nil? body) "" (string? body) body :else (String. ^bytes body StandardCharsets/UTF_8))]
    [status (second (re-find #"\"code\":\"([A-Za-z]+)\"" text))]))

(deftest bodies-that-are-json-but-not-an-object
  (when (run? "bodies")
    (doseq [setting-on (if claims-setting? [false true] [false])]
      (reference/in-scope
        (fn [name conn]
          (when setting-on (turn-on! conn))
          (doseq [route routes [label body] bodies]
            (let [answer (with-redefs [ac/permitted? setting-on] (raw name route body))]
              (println "DX-S7_ANSWER" (json/write-str {:settingOn setting-on :route (str/join "/" route) :body label :answer answer}))
              (when (and (#{"transact" "fence" "settings"} (second route)) (#{"a number" "a negative decimal" "a string" "an empty string" "true" "false"} label))
                (is (= [400 "InvalidValue"] answer) [setting-on route label "nothing was submitted: 400"])))))))))

;; ---------------------------------------------------------------- 4. R6-5: a slow first connect holds no other database

(deftest a-slow-first-connect-holds-only-its-own-database
  ;; d/connect of database A waits 3 s (as after a transactor restart); a first open of database B starts 0.5 s later.
  ;; Before: B waits behind A's connect under the gateway-wide lock. Then 8 threads open one new database at once:
  ;; one connect and one feed subscription, every thread the same view. Then a first open that fails: the waiting
  ;; threads open it themselves, as before.
  (when (run? "connect")
    (let [mk (fn [] (let [u (str "datomic:mem://s7-conn-" (swap! counter inc))] (d/create-database u) u))
          ua (mk) ub (mk) uc (mk) ud (mk)
          connect d/connect subscribe feed/subscribe!
          connects (atom {}) subscribes (atom {}) failing (atom #{ud})]
      (with-redefs [d/connect (fn [u] (swap! connects update u (fnil inc 0))
                                (when (= u ua) (Thread/sleep 3000))
                                (when (= u uc) (Thread/sleep 300))
                                (when (and (= u ud) (@failing u)) (swap! failing disj u) (Thread/sleep 300) (throw (ex-info "transactor unavailable (test)" {})))
                                (connect u))
                    feed/subscribe! (fn [conn & more] (swap! subscribes update conn (fnil inc 0)) (apply subscribe conn more))]
        (let [t0 (System/nanoTime) ms #(quot (- (System/nanoTime) t0) 1000000)
              fa (future (main/connection-view ua) (ms))
              _ (Thread/sleep 500)
              fb (future (main/connection-view ub) (ms))
              [a-ms b-ms] [@fa @fb]
              latch (CountDownLatch. 1)
              views (doall (for [_ (range 8)] (future (.await latch) (main/connection-view uc))))
              _ (.countDown latch)
              vs (mapv deref views)
              latch2 (CountDownLatch. 1)
              opened (doall (for [_ (range 4)] (future (.await latch2) (try (main/connection-view ud) :opened (catch Exception e (str "threw: " (.getMessage e)))))))
              _ (.countDown latch2)
              ds (frequencies (map deref opened))
              r {:case "first opens: a slow connect, eight at once, a failing first open"
                 :slowOpenMs a-ms :otherDatabaseOpenedAtMs b-ms :otherWaitedForTheSlowOne (> b-ms 2500)
                 :eightAtOnceConnects (get @connects uc)
                 :eightAtOnceOneView (= 1 (count (distinct (map :generation vs))))
                 :failingFirstOpen ds :failingConnects (get @connects ud)}
              subs-c (reduce + (for [[conn k] @subscribes :when (= conn (:conn (first vs)))] k))
              r (assoc r :eightAtOnceSubscriptions subs-c)]
          (line r)
          (is (not (:otherWaitedForTheSlowOne r)) "a first open of another database does not wait behind a slow connect")
          (is (= 1 (:eightAtOnceConnects r)) "one database opened at once by eight threads is connected once")
          (is (= 1 subs-c) "and subscribed once")
          (is (:eightAtOnceOneView r) "every thread gets the same view")
          (is (= {:opened 3} (dissoc ds "threw: transactor unavailable (test)")) "the threads waiting on a failed first open open it themselves"))))))

(defn main []
  (let [res (clojure.test/run-tests 's7-seventh)]
    (println "DX-S7_RESULT" (json/write-str {:test (:test res) :pass (:pass res) :fail (:fail res) :error (:error res)
                                            :settings (into (sorted-map) (filter (fn [[k]] (str/starts-with? k "TX2_")) (System/getenv)))}))
    (shutdown-agents)
    (System/exit (if (zero? (+ (:fail res) (:error res))) 0 1))))
