(ns s5-attack6
  "[DX-S5 sixth review] Attacks on the save line's answer to the fifth review (head d4b1c19cc, gateway ebe28aff2): a
  third order of committing one command twice (a request naming the account and one naming none, at once), R5-2's
  check against rows mode (the row checked, its text stored), which requests close an older build's window (R5-4),
  answers to bodies that are not a JSON map (R5-5), the bar's return (R5-7) and /health (R5-6). Reviewer's tests; they
  change no gateway code. Each case prints one DX-S5R6_ATTACK line. Run by s5/clj-run3.sh (mode attack6) after
  s5/fuzz.clj and s5/attack3_gate.clj to s5/attack5_gate.clj (whose helpers it uses)."
  (:require [clojure.data.json :as json] [clojure.string :as str] [clojure.test :refer [deftest is]]
            [datomic.api :as d] [triplex.gateway.storage :as storage] [triplex.gateway.commit :as commit]
            [triplex.gateway.account-claims :as ac] [triplex.gateway.main :as main]
            [s5-fuzz :as fz] [s5-attack3 :as a3] [s5-attack4 :as a4] [s5-attack5 :as a5] [wfix1-regression :as reference])
  (:import [java.io ByteArrayInputStream] [java.nio.charset StandardCharsets] [java.util.concurrent CountDownLatch]))

(def only (some-> (System/getenv "S5_ONLY") (str/split #",") set))
(defn- run? [k] (or (nil? only) (contains? only k)))
(def counter @#'a3/counter)
(def save @#'a3/save)
(def seed! @#'a3/seed!)
(def at-submit @#'a3/at-submit)
(def protected! @#'a3/protected!)
(def erase! @#'a3/erase!)
(def fn-of @#'a4/fn-of)
(def working? @#'a4/working?)
(def old-new-ident! @#'a5/old-new-ident!)
(defn- turn-on! [conn] (with-redefs [ac/permitted? true] (ac/turn-on! conn)))
(defn- line [m] (println "DX-S5R6_ATTACK" (json/write-str m)))
(defn- with-account [input account] (cond-> input account (assoc "account" account)))
(defn- op [] (str "op6-" (swap! counter inc)))
(defn- scope-key [conn] (:v (first (d/datoms (d/db conn) :aevt :triplex.scope/key))))
(def pred-on? (or (not= "0" (System/getenv "TX2_PREDECESSOR_LOOKUP")) (= "1" (System/getenv "TX2_ACCOUNT_IDS_NOPRED_FOR_TESTS"))))
(defn- claims [conn a C]
  (let [db (d/db conn)]
    {:plain (some? (d/entid db [:triplex.claim/command-id C])) :scoped (some? (d/entid db [:triplex.claim/command-id (ac/encode a C)]))}))
(defn- raw [method name action ^String body]
  (let [{:keys [status body]} (main/route-handler {:request-method method :uri (str "/" (if (#{"reach" "write-options"} action) "v2" "v1") "/db/" name "/" action)
                                                   :body (when body (ByteArrayInputStream. (.getBytes body StandardCharsets/UTF_8)))})
        text (cond (nil? body) "" (string? body) body :else (String. ^bytes body StandardCharsets/UTF_8))]
    [status (second (re-find #"\"code\":\"([A-Za-z]+)\"" text))]))

;; ---------------------------------------------------------------- 1. R5-3: a named and an unnamed request for one command, at once

(defn- pair [conn a C]
  [(with-account (save conn {:command C :operation (op) :facts [{:owner (str "acct/" a "/subject/c1") :field ":a/f0" :type :string :value "named" :pred nil}]}) a)
   (save conn {:command C :operation (op) :facts [{:owner (str "acct/" a "/subject/c2") :field ":a/f0" :type :string :value "unnamed" :pred nil}]})])

(deftest r5-3-the-two-forms-at-once
  ;; The account's client (naming the account) and a request naming none (the system, a tool, or a planner of an
  ;; older build) send one command C for the account's entities. Each request's check reads the database it planned
  ;; on: stored-ids looks for the plain claim, unnamed-check! for the scoped one. Deterministic order: the second
  ;; request runs to its end after the first was planned and before the first is submitted (s5-attack3 at-submit).
  (when (and (run? "race") pred-on?)
    (doseq [order ["named planned first" "unnamed planned first"]]
      (reference/in-scope
        (fn [name conn]
          (let [a (str "r" (swap! counter inc)) _ (seed! name conn a) _ (turn-on! conn)
                C (str "cmd6-" (swap! counter inc))
                [named unnamed] (pair conn a C)
                [first-in second-in] (if (= order "named planned first") [named unnamed] [unnamed named])
                inner (atom nil)
                outer (at-submit name first-in #(reset! inner (reference/send name second-in)))
                c (claims conn a C)
                r {:case "a named and an unnamed request for one command, the second inside the first's plan-to-submit gap"
                   :order order :competingRan (some? @inner) :first (reference/outcome outer) :second (some-> @inner reference/outcome)
                   :plainClaim (:plain c) :scopedClaim (:scoped c) :committedTwice (and (:plain c) (:scoped c))}]
            (line r)
            (is (:competingRan r) "the setup: the second request ran inside the gap")
            (is (not (:committedTwice r)) [order "a command must not be committed twice"]))))))
  ;; The same two requests started at once on two threads, S6_PAIRS times (default 10), each pair its own command.
  (when (and (run? "race") pred-on?)
    (reference/in-scope
      (fn [name conn]
        (let [a (str "r" (swap! counter inc)) _ (seed! name conn a) _ (turn-on! conn)
              n (Integer/parseInt (or (System/getenv "S6_PAIRS") "10"))
              results (vec (for [_ (range n)]
                             (let [C (str "cmd6c-" (swap! counter inc)) [named unnamed] (pair conn a C)
                                   latch (CountDownLatch. 1)
                                   f1 (future (.await latch) (reference/outcome (reference/send name named)))
                                   f2 (future (.await latch) (reference/outcome (reference/send name unnamed)))]
                               (.countDown latch)
                               (let [x [@f1 @f2] c (claims conn a C)] {:named (first x) :unnamed (second x) :twice (and (:plain c) (:scoped c))}))))
              r {:case "a named and an unnamed request for one command, started at once on two threads" :pairs n
                 :committedTwice (count (filter :twice results))
                 :answers (frequencies (map (fn [x] (pr-str [(:named x) (:unnamed x)])) results))}]
          (line r)
          (is (zero? (:committedTwice r)) "a command must not be committed twice"))))))

;; ---------------------------------------------------------------- 2. R5-2 in rows mode: the row is checked, its text is stored

(def retext @#'a5/retext)
(defn- columns [^String text] (json/read-str (subs text (@#'a5/json-start text))))
(defn- business-id [input owner field]
  (some (fn [id] (let [c (columns (get-in input ["rowTexts" id]))] (when (and (= owner (nth c 2)) (= field (nth c 3))) id)))
        (get input "newIds")))

(deftest r5-2-rows-mode-with-a-text-that-differs
  ;; A request naming A sends a row :a/f0 (what check-row-accounts! sees) whose text, the stored row, asserts
  ;; :subject/account B. Rows mode is the SDK's default wire (rows, newIds and rowTexts).
  (when (run? "rowtext")
    (doseq [setting-on [true false] escape-slash [false true]]
      (reference/in-scope
        (fn [name conn]
          (when setting-on (turn-on! conn))
          (let [A "a60" B "b60" kept (fn [f] (if setting-on (f) (with-redefs [ac/permitted? false] (f))))
                planted (str "x/planted6-" (swap! counter inc))
                input (with-account (save conn {:operation (op) :facts [{:owner planted :field ":a/f0" :type :string :value "harmless" :pred nil}]}) A)
                id (business-id input planted ":a/f0")
                input (update-in input ["rowTexts" id] retext #(json/write-str (assoc % 3 ":subject/account" 5 B) :escape-slash escape-slash))
                reply (kept #(reference/send name input))
                pa (requiring-resolve 'triplex.gateway.group/persisted-account)
                account (pa (d/db conn) planted)
                b-writes (kept #(reference/send name (with-account (save conn {:operation (op) :facts [{:owner planted :field ":a/f1" :type :string :value "by b" :pred nil}]}) B)))
                r {:case "rows mode, a request naming A: the row is :a/f0, its text gives the new entity B's account" :settingOn setting-on
                   :slashEscaped escape-slash :save (reference/outcome reply) :storedAccount account :thenBWritesIt (reference/outcome b-writes)}]
            (line r)
            (is (not= B account) [setting-on escape-slash "a request naming A must not make an entity B's"])))))))

;; ---------------------------------------------------------------- 3. R5-4: which requests close an older build's window

(deftest r5-4-what-closes-the-window
  ;; As s5-attack5 what-passes-guard, with the sixth pass's close-window! on every POST: one request of each kind after
  ;; an older build's working writer appears under a new ident. GET requests are listed too.
  (when (run? "posts")
    (reference/in-scope
      (fn [name conn]
        (let [a (str "g" (swap! counter inc)) _ (protected! name) _ (seed! name conn a)
              S (str "acct/" a "/subject/s")
              _ (reference/send name (save conn {:operation (op) :facts [{:owner S :field ":p/secret" :type :string :value "secret" :pred nil}]}))
              _ (turn-on! conn)
              n (atom 0)
              step (fn [label send!]
                     (let [ident (keyword "triplex.write" (str "v-older6-" (swap! n inc)))
                           _ (old-new-ident! conn ident)
                           before (boolean (working? (d/db conn) ident))
                           answer (try (send!) (catch Exception e (str "threw " (.getMessage e))))]
                       {:request label :answer answer :workingBefore before :workingAfter (boolean (working? (d/db conn) ident))}))
              rows [(step "GET write-options" #(raw :get name "write-options" nil))
                    (step "GET operation lookup" #(raw :get name (str "operation/" (op)) nil))
                    (step "POST claim lookup" #(:status (reference/route name "v1" "claim" {"commandId" "nothing" "account" a})))
                    (step "POST row read" #(:status (reference/route name "v1" "read" {"entityIds" [S]})))
                    (step "POST reach" #(raw :post name "reach" (json/write-str {"root" S "basis" {"validAt" 5.0}})))
                    (step "POST snapshot" #(:status (reference/route name "v1" "snapshot" {})))
                    (step "POST fence" #(:status (reference/route name "v1" "fence" {"operationId" (op)})))
                    (step "POST protection declaration" #(:status (reference/route name "v1" "protection" {"attributes" [":p/secret" ":p/other"] "sealed" false})))
                    (step "POST removal on request" #(:status (erase! name (str "rm6-" (swap! counter inc)) [{"entityId" S "attribute" ":p/secret"}])))
                    (step "POST settings" #(with-redefs [ac/permitted? true] (:status (reference/route name "v1" "settings" {"accountIds" true}))))
                    (step "POST transact, not JSON" #(raw :post name "transact" "this is not json"))
                    (step "POST a save refused by the account check" #(reference/outcome (reference/send name (with-account (save conn {:operation (op) :facts [{:owner "acct/zz/subject/x" :field ":a/f0" :type :string :value "x" :pred nil}]}) a))))
                    (step "POST a save" #(reference/outcome (reference/send name (with-account (save conn {:operation (op) :facts [{:owner (str "acct/" a "/subject/n") :field ":a/f0" :type :string :value "n" :pred nil}]}) a))))]]
          (doseq [r rows] (line (assoc r :case "an older build's writer under a new ident, then one request of this build")))
          (doseq [r rows :when (str/starts-with? (:request r) "POST")]
            (is (not (:workingAfter r)) [(:request r) "a POST of this build closes the window"])))))))

;; ---------------------------------------------------------------- 4. R5-5: bodies that are not a JSON map

(deftest r5-5-bodies-that-are-not-a-json-map
  (when (run? "nonjson")
    (doseq [setting-on [false true]]
      (reference/in-scope
        (fn [name conn]
          (when setting-on (turn-on! conn))
          (let [bodies [["not JSON" "this is not json"] ["empty" ""] ["truncated" "{\"rows\": ["] ["an array" "[1,2]"]
                        ["a number" "42"] ["null" "null"] ["a string" "\"text\""] ["a map of the wrong shape" "{\"rows\": 5}"]]
                r (vec (for [action ["transact" "fence" "settings" "protection" "claim" "read"] [label body] bodies]
                         {:route action :body label :answer (with-redefs [ac/permitted? setting-on] (try (raw :post name action body) (catch Exception e [:threw (.getMessage e)])))}))]
            (doseq [x r] (line (assoc x :case "a body that is not a JSON map" :settingOn setting-on)))
            (doseq [x r :when (= "transact" (:route x))]
              (is (= 400 (first (:answer x))) [setting-on (:body x) "nothing was submitted: a decided 400"]))))))))

;; ---------------------------------------------------------------- 5. R5-7: the bar's return

(deftest r5-7-the-bar-comes-back
  (when (and (run? "bar") pred-on?)
    (doseq [then ["a GET" "a POST read" "a save"]]
      (reference/in-scope
        (fn [name conn]
          (let [a (str "h" (swap! counter inc)) _ (seed! name conn a) _ (turn-on! conn)
                _ @(d/transact conn [[:db/retract :triplex.scope/commit-fn-hash :db.attr/preds ac/hash-bar]])
                unbarred (not (ac/hash-barred? (d/db conn)))
                answer (case then
                         "a GET" (raw :get name "write-options" nil)
                         "a POST read" (:status (reference/route name "v1" "read" {"entityIds" [(str "acct/" a "/subject/s")]}))
                         "a save" (reference/outcome (reference/send name (with-account (save conn {:operation (op) :facts [{:owner (str "acct/" a "/subject/z") :field ":a/f0" :type :string :value "z" :pred nil}]}) a))))
                r {:case "the bar retracted by another process, then one request of this build" :then then :unbarred unbarred
                   :answer answer :barredAfter (ac/hash-barred? (d/db conn))}]
            (line r)
            (when (not= then "a GET") (is (:barredAfter r) [then "the bar is back"]))))))))

;; ---------------------------------------------------------------- 6. R5-6: /health

(deftest r5-6-health
  (when (run? "health")
    (let [{:keys [status body]} (with-redefs [main/uri-template "datomic:mem://{db}"]
                                  (d/create-database "datomic:mem://tx2-health") ; as serve! does at start
                                  (main/route-handler {:request-method :get :uri "/health"}))
          text (if (string? body) body (String. ^bytes body StandardCharsets/UTF_8))
          r {:case "/health" :status status :override (System/getenv "TX2_ACCOUNT_IDS_NOPRED_FOR_TESTS")
             :reported (boolean (re-find #"accountIdsNopredForTests" text)) :body (subs text 0 (min 300 (count text)))}]
      (line r)
      (is (= (= "1" (:override r)) (:reported r)) "the override is reported exactly when it is set"))))

(defn main []
  (let [res (clojure.test/run-tests 's5-attack6)]
    (println "DX-S5R6_RESULT" (json/write-str {:test (:test res) :pass (:pass res) :fail (:fail res) :error (:error res)
                                              :settings (into (sorted-map) (filter (fn [[k]] (str/starts-with? k "TX2_")) (System/getenv)))}))
    (shutdown-agents)
    (System/exit (if (zero? (+ (:fail res) (:error res))) 0 1))))
