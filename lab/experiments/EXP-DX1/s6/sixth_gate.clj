(ns s6-sixth
  "[DX-S6d sixth pass] The fifth review's findings (s5/REVIEW-5.md): the account check on the rows as decoded in every
  wire mode and every JSON form of the row text (R5-2), a command committed once whatever build first stored it (R5-3),
  the per-subject writers under the setting with another general writer (R5-1), the bar restored at the next save
  (R5-7), every POST closing an older build's window (R5-4), a body that is not JSON (R5-5) and the test override on
  /health (R5-6). Each case prints one DX-S6_SIXTH line. Run by s6/clj-run.sh (mode sixth) after s5/fuzz.clj and the
  third, fourth and fifth reviews' gates, whose helpers it uses (it changes none of them)."
  (:require [clojure.data.json :as json] [clojure.string :as str] [clojure.test :refer [deftest is]]
            [datomic.api :as d] [triplex.gateway.storage :as storage] [triplex.gateway.commit :as commit]
            [triplex.gateway.account-claims :as ac] [triplex.gateway.main :as main]
            [s5-fuzz :as fz] [s5-attack3 :as a3] [s5-attack4 :as a4] [s5-attack5 :as a5] [wfix1-regression :as reference])
  (:import [java.io ByteArrayInputStream] [java.nio.charset StandardCharsets]))

(def counter @#'a3/counter)
(def save @#'a3/save)
(def seed! @#'a3/seed!)
(def cur @#'a3/cur)
(def protected! @#'a3/protected!)
(def erase! @#'a3/erase!)
(def writer-of @#'fz/writer-of)
(def fn-of @#'a4/fn-of)
(def working? @#'a4/working?)
(def as-mode @#'a5/as-mode)
(def text-forms @#'a5/text-forms)
(def old-new-ident! @#'a5/old-new-ident!)
(def raw-route @#'a5/raw-route)
(defn- turn-on! [conn] (with-redefs [ac/permitted? true] (ac/turn-on! conn)))
(defn- line [m] (println "DX-S6_SIXTH" (json/write-str m)))
(defn- with-account [input account] (cond-> input account (assoc "account" account)))
(defn- op [] (str "op6s-" (swap! counter inc)))
(defn- scope-of [conn] (:e (first (d/datoms (d/db conn) :aevt :triplex.scope/key))))
(defn- scope-key [conn] (:v (first (d/datoms (d/db conn) :aevt :triplex.scope/key))))
(def per-subject? (= "1" (System/getenv "TX2_SUBJECT_SAVE")))
(def pred-on? (not= "0" (System/getenv "TX2_PREDECESSOR_LOOKUP")))
(defn- pa [conn id] ((requiring-resolve 'triplex.gateway.group/persisted-account) (d/db conn) id))

;; ---------------------------------------------------------------- R5-2: every wire mode, every JSON form

(deftest the-account-check-on-the-decoded-rows
  ;; A request naming A gives an entity whose ID carries no account the value B (refused, the entity absent) or its own
  ;; value A (stored, the entity A's), in each wire mode and each form JSON allows for the row text's body (the
  ;; compressed Z1 form is refused by the stored function, as before), setting on and off.
  (doseq [setting-on [true false]
          mode ["rows" "freshTexts" "compact" "ordered"]
          [form-label form] (sort text-forms)
          :when (and (or (not= mode "rows") (= form-label "no escape")) (not (str/includes? form-label "Z1")))
          value [:another :its-own]]
    (reference/in-scope
      (fn [name conn]
        (when setting-on (turn-on! conn))
        (let [A "a60" B "b60" kept (fn [f] (if setting-on (f) (with-redefs [ac/permitted? false] (f))))
              planted (str "x/planted6-" (swap! counter inc))
              v (if (= value :another) B A)
              input (as-mode (with-account (save conn {:operation (op) :facts [{:owner planted :field ":subject/account" :type :string :value v :pred nil}]}) A) mode form)
              reply (reference/outcome (kept #(reference/send name input)))
              r {:case "a request naming A sets an entity's :subject/account" :settingOn setting-on :mode mode :textForm form-label
                 :value (clojure.core/name value) :save reply :storedAccount (pa conn planted)}]
          (line r)
          (if (= value :another)
            (do (is (= [400 "InvalidValue"] reply) [setting-on mode form-label "refused"])
                (is (nil? (:storedAccount r)) [setting-on mode form-label "the entity is not B's"]))
            (do (is (= [200 nil] reply) [setting-on mode form-label "its own value is stored"])
                (is (= A (:storedAccount r)) [setting-on mode form-label]))))))))

(deftest the-account-check-in-import-and-settlement-frames
  (doseq [klass ["import" "activation"] setting-on [true false] [form-label form] (sort text-forms)
          :when (not (str/includes? form-label "Z1"))]
    (reference/in-scope
      (fn [name conn]
        (when setting-on (turn-on! conn))
        (let [A "a61" B "b61" kept (fn [f] (if setting-on (f) (with-redefs [ac/permitted? false] (f))))
              planted (str "x/planted61-" (swap! counter inc))
              input (-> (with-account (save conn {:operation (op) :facts [{:owner planted :field ":subject/account" :type :string :value B :pred nil}]}) A)
                        (as-mode "freshTexts" form) (assoc "writeClass" klass))
              reply (reference/outcome (kept #(fz/general (fn [] (reference/send name input)))))
              r {:case "a frame naming A gives an entity B's account" :writeClass klass :settingOn setting-on :textForm form-label
                 :save reply :storedAccount (pa conn planted)}]
          (line r)
          (is (= 400 (first reply)) [klass setting-on form-label])
          (is (not= B (:storedAccount r)) [klass setting-on form-label]))))))

;; ---------------------------------------------------------------- R5-3: a command is committed once

(deftest a-command-is-committed-once
  ;; The account's own command saved through an older build's window, then sent again through this build: refused
  ;; 409 CommandConflict, the lookup answers taken, one claim. A system request's command (no one account's entities)
  ;; after the setting does not refuse the account's own save of that ID (another caller's ID space).
  (when pred-on?
    (reference/in-scope
      (fn [name conn]
        (let [a (str "c" (swap! counter inc)) _ (seed! name conn a) _ (turn-on! conn)
              ident :triplex.write/v-older-window6
              _ (old-new-ident! conn ident)
              C (str "cmd6-" (swap! counter inc))
              old (with-redefs [ac/on? (constantly false) ac/permitted? false commit/variants (assoc commit/variants [true false] [ident nil])]
                    (fz/general #(reference/send name (save conn {:command C :operation (op) :facts [{:owner (str "acct/" a "/subject/c") :field ":a/f0" :type :string :value "older" :pred nil}]}))))
              again (reference/send name (with-account (save conn {:command C :operation (op) :facts [{:owner (str "acct/" a "/subject/c") :field ":a/f1" :type :string :value "again" :pred nil}]}) a))
              lookup (:body (reference/route name "v1" "claim" {"commandId" C "account" a}))
              db (d/db conn)
              S (str "sys6-" (swap! counter inc))
              sys (reference/send name (save conn {:command S :operation (op) :facts [{:owner "_sys/s6" :field ":n/t" :type :string :value "s" :pred nil}]}))
              mine (reference/send name (with-account (save conn {:command S :operation (op) :facts [{:owner (str "acct/" a "/subject/d") :field ":a/f0" :type :string :value "mine" :pred nil}]}) a))
              ;; The other order (found by s6/fuzz6.clj): the account's command committed scoped, then a request naming
              ;; no account that writes the account's entities (and a system entity) under the same ID: refused.
              D (str "cmd6d-" (swap! counter inc))
              scoped-first (reference/send name (with-account (save conn {:command D :operation (op) :facts [{:owner (str "acct/" a "/subject/e") :field ":a/f0" :type :string :value "scoped" :pred nil}]}) a))
              unnamed (reference/send name (save conn {:command D :operation (op) :facts [{:owner (str "acct/" a "/subject/e") :field ":a/f1" :type :string :value "unnamed" :pred nil}
                                                                                        {:owner "_sys/e6" :field ":n/t" :type :string :value "s" :pred nil}]}))
              system-only (reference/send name (save conn {:command D :operation (op) :facts [{:owner "_sys/e7" :field ":n/t" :type :string :value "s" :pred nil}]}))
              r {:case "a command committed once" :olderBuild (reference/outcome old) :thisBuild (reference/outcome again)
                 :lookup (select-keys lookup ["txId" "taken"])
                 :claims (count (filter some? [(d/entid db [:triplex.claim/command-id C]) (d/entid db [:triplex.claim/command-id (ac/encode a C)])]))
                 :systemClaim (reference/outcome sys) :accountsSaveOfTheSystemsId (reference/outcome mine)
                 :scopedFirst (reference/outcome scoped-first) :thenUnnamedOfItsEntities (reference/outcome unnamed)
                 :thenSystemOnly (reference/outcome system-only)}]
          (line r)
          (is (= [200 nil] (:olderBuild r)) "the setup: the window's save is stored")
          (is (= [409 "CommandConflict"] (:thisBuild r)))
          (is (= 1 (:claims r)) "one claim")
          (is (true? (get-in r [:lookup "taken"])))
          (is (= [200 nil] (:systemClaim r)))
          (is (= [200 nil] (:accountsSaveOfTheSystemsId r)))
          (is (= [200 nil] (:scopedFirst r)))
          (is (= [409 "CommandConflict"] (:thenUnnamedOfItsEntities r)) "the other order: not committed again in the plain form")
          (is (= [200 nil] (:thenSystemOnly r)) "a request of no one account's entities is another ID space"))))))

;; ---------------------------------------------------------------- R5-1: the per-subject writers under the setting

(defn- one-owner [name conn a & [redefs]]
  (let [S (str "acct/" a "/subject/s")
        reply (with-redefs-fn (or redefs {})
                #(reference/send name (with-account (save conn {:operation (op) :facts [{:owner S :field ":a/f0" :type :string :value (str (swap! counter inc)) :pred (cur name S ":a/f0")}]}) a)))]
    [(reference/outcome reply) (clojure.core/name (writer-of reply))]))

(deftest the-per-subject-writers-under-the-setting
  ;; (1) a later build whose general writer differs opens and saves: it keeps the per-subject writer; (2) two builds of
  ;; this pass with different general writers alternate opens: each keeps it after its own open (as with the setting
  ;; absent, the other build's general writer is then the database's); (3) a database turned on before the bar, an older
  ;; build's hash frozen there, then this build's open: this build keeps it.
  (when per-subject?
    (doseq [setting-on [true false]]
      (reference/in-scope
        (fn [name conn]
          (let [a (str "h" (swap! counter inc)) _ (seed! name conn a)
                kept (fn [f] (if setting-on (f) (with-redefs [ac/permitted? false] (f))))
                _ (when setting-on (turn-on! conn))
                later {#'commit/source-hash "a-later-build"}
                open! (fn [redefs] (with-redefs-fn redefs #(commit/install! conn (scope-key conn))))
                before (kept #(one-owner name conn a))
                _ (open! later)
                after-later (kept #(one-owner name conn a later))
                _ (open! {})
                after-this (kept #(one-owner name conn a))
                _ (open! later)
                after-later-again (kept #(one-owner name conn a later))
                r {:case "builds with different general writers alternate opens" :settingOn setting-on
                   :before before :laterAfterItsOpen after-later :thisAfterItsOpen after-this :laterAfterItsOpenAgain after-later-again
                   :barred (ac/hash-barred? (d/db conn))}]
            (line r)
            (doseq [[k v] (select-keys r [:before :laterAfterItsOpen :thisAfterItsOpen :laterAfterItsOpenAgain])]
              (is (= [[200 nil] "one-owner"] v) [setting-on k "each build keeps the per-subject writer after its own open"]))))))))

(deftest a-database-turned-on-before-the-bar-keeps-the-per-subject-writer
  ;; Copied from the fifth review's a-database-turned-on-before-the-bar (s5/attack5_gate.clj), with the second hash
  ;; attribute retracted too (a database turned on before this pass has none): the review's test leaves it in place.
  (when per-subject?
    (reference/in-scope
      (fn [name conn]
        (let [a (str "f" (swap! counter inc)) _ (seed! name conn a) S (str "acct/" a "/subject/s")
              _ (turn-on! conn)
              _ @(d/transact conn [[:db/retract :triplex.scope/commit-fn-hash :db.attr/preds ac/hash-bar]])
              h2 (:v (first (d/datoms (d/db conn) :eavt (scope-of conn) ac/hash2-attr)))
              _ (when h2 @(d/transact conn [[:db/retract (scope-of conn) ac/hash2-attr h2]]))
              old (@#'a4/other-bodies :load-profile)
              _ @(d/transact conn [{:db/ident :triplex/commit :db/fn (fn-of (:code old))} [:db/add (scope-of conn) :triplex.scope/commit-fn-hash (:hash old)]])
              _ (main/create-scope! nil (scope-key conn) "lean" true true)
              reply (reference/send name (with-account (save conn {:operation (op) :facts [{:owner S :field ":a/f0" :type :string :value "after" :pred (cur name S ":a/f0")}]}) a))
              r {:case "a database turned on before the bar, an older build's hash frozen, then this build's open"
                 :barred (ac/hash-barred? (d/db conn)) :oldIdentWorking (boolean (working? (d/db conn) :triplex/commit))
                 :thisBuildsSave [(reference/outcome reply) (clojure.core/name (writer-of reply))]}]
          (line r)
          (is (:barred r)) (is (not (:oldIdentWorking r)))
          (is (= [[200 nil] "one-owner"] (:thisBuildsSave r))))))))

;; ---------------------------------------------------------------- R5-7: the bar back at the next save

(deftest a-retracted-bar-is-restored-at-the-next-save
  (reference/in-scope
    (fn [name conn]
      (let [a (str "r" (swap! counter inc)) _ (seed! name conn a) _ (turn-on! conn)
            _ @(d/transact conn [[:db/retract :triplex.scope/commit-fn-hash :db.attr/preds ac/hash-bar]])
            unbarred (not (ac/hash-barred? (d/db conn)))
            reply (reference/outcome (reference/send name (with-account (save conn {:operation (op) :facts [{:owner (str "acct/" a "/subject/n") :field ":a/f0" :type :string :value "n" :pred nil}]}) a)))
            r {:case "a retracted bar, then one save of this build" :unbarred unbarred :save reply :barredAfter (ac/hash-barred? (d/db conn))}]
        (line r)
        (is unbarred) (is (= [200 nil] reply)) (is (:barredAfter r))))))

;; ---------------------------------------------------------------- R5-4, R5-5, R5-6

(deftest every-post-closes-the-window
  ;; The fifth review's what-passes-guard sequence, each request of this build after an older build's writer appears
  ;; under a new ident: every POST to the database now replaces it; a GET does not.
  (reference/in-scope
    (fn [name conn]
      (let [a (str "g" (swap! counter inc)) _ (protected! name) _ (seed! name conn a)
            S (str "acct/" a "/subject/s")
            _ (reference/send name (save conn {:operation (op) :facts [{:owner S :field ":p/secret" :type :string :value "secret" :pred nil}]}))
            _ (turn-on! conn)
            n (atom 0)
            step (fn [label kind send!]
                   (let [ident (keyword "triplex.write" (str "v-older6-" (swap! n inc)))
                         _ (old-new-ident! conn ident)
                         answer (try (send!) (catch Exception e (str "threw " (.getMessage e))))]
                     {:request label :kind kind :answer answer :workingAfter (boolean (working? (d/db conn) ident))}))
            get-route (fn [path] (:status (main/route-handler {:request-method :get :uri (str "/v1/db/" name "/" path)})))
            rows [(step "a claim lookup" :post #(:status (reference/route name "v1" "claim" {"commandId" "nothing" "account" a})))
                  (step "a row read" :post #(:status (reference/route name "v1" "read" {"entityIds" [S]})))
                  (step "a snapshot" :post #(:status (reference/route name "v1" "snapshot" {})))
                  (step "a fence" :post #(:status (reference/route name "v1" "fence" {"operationId" (op)})))
                  (step "a protection declaration" :post #(:status (reference/route name "v1" "protection" {"attributes" [":p/secret" ":p/other"] "sealed" false})))
                  (step "a removal on request" :post #(:status (erase! name (str "rm6-" (swap! counter inc)) [{"entityId" S "attribute" ":p/secret"}])))
                  (step "the settings route" :post #(with-redefs [ac/permitted? true] (:status (reference/route name "v1" "settings" {"accountIds" true}))))
                  (step "a transact request that is not JSON" :post #(raw-route name "transact" "this is not json"))
                  (step "the basis (GET)" :get #(get-route "basis"))]]
        (doseq [r rows] (line (assoc r :case "an older build's writer under a new ident, then one request of this build")))
        (is (every? #(not (:workingAfter %)) (filter #(= :post (:kind %)) rows)) "every POST closes the window")
        (is (= 400 (:answer (nth rows 7))) "R5-5: a body that is not JSON is refused 400, not 503")
        (is (:workingAfter (last rows)) "a GET does not (stated, not a requirement)")))))

(deftest the-test-override-is-reported
  ;; /health reads a database of its own; in process it is pointed at a test scope's connection.
  (let [{:keys [status body]} (reference/in-scope (fn [_ conn] (with-redefs [main/connection (constantly conn)]
                                                                 (main/route-handler {:request-method :get :uri "/health"}))))
        reply (json/read-str (if (string? body) body (slurp body)))
        set? (= "1" (System/getenv "TX2_ACCOUNT_IDS_NOPRED_FOR_TESTS"))]
    (line {:case "/health and the test-only override" :status status :override set? :reported (get reply "accountIdsNopredForTests")})
    (is (= 200 status))
    (is (= set? (true? (get reply "accountIdsNopredForTests"))))))

(defn main []
  (let [r (clojure.test/run-tests 's6-sixth)]
    (println "DX-S6_RESULT" (json/write-str (assoc (select-keys r [:test :pass :fail :error])
                                                   :settings (into (sorted-map) (filter (fn [[k]] (str/starts-with? k "TX2_")) (System/getenv))))))
    (shutdown-agents)
    (System/exit (if (zero? (+ (:fail r) (:error r))) 0 1))))
