(ns era3-review9
  "[DX-ERA3, ninth review] Part B on the merged head (a690a86db), in process. Loaded after wfix1/regression.clj,
  era2/gate.clj, era3/attack.clj to attack6.clj and rd7/audit.clj; era3/run.sh runs it with ERA3_MAIN=r9 (mode off:
  every removal option off; mode on: the database guarded per account). Each case prints ERA3_R9 lines.
    W2     two workers racing on one pending removal: the removal left pending at each step (its gateway stopped after
           its intent, after its declaration, after its native commit), then two completions and the client's resend at
           once (two gateways' workers and the client: erase/erase! with the intent's command and selectors, as
           removal-commit/complete-pending! sends it); one outcome, one log entry, the value gone
    LK1    what a removal left pending in account a costs account b: a read, a save on the subject writer, a save on the
           general writer, a derived write naming account b; then whether the pending removal was completed by that
           contact. And the protected-transport rule on the unlocked path (a sealed database, a shared key store and a
           required protected transport: a plain save through the subject writer and through the general writer)
    SRV4   protection declared over an attribute that already holds clear values (sealed and unsealed): the
           declaration's answer, then reads, a save and a removal of a subject holding a clear value
    AUDIT  rd7/audit.clj over every in-memory database this process wrote (read only)"
  (:require [clojure.data.json :as json] [clojure.string :as str] [datomic.api :as d]
            [triplex.gateway.erase :as erase] [triplex.gateway.privacy :as privacy]
            [triplex.gateway.removal-commit :as rc] [triplex.gateway.removal-scope :as rs]
            [triplex.gateway.envelope :as envelope] [triplex.gateway.write-wire :as write-wire]
            [triplex.gateway.subject-save :as subject] [triplex.gateway.main :as main]
            [wfix1-regression :as offers] [era2-gate :as g] [era3-attack :as a] [era3-attack5 :as f]))

(def mode a/mode)
(def violations (atom 0))
(def oracles (atom 0))
(defn oracle! [case ok message & [detail]]
  (swap! oracles inc)
  (when-not ok (swap! violations inc) (println "ERA3_VIOLATION" (pr-str {:case case :message message :detail detail}))))
(defn line [tag m] (println "ERA3_R9" tag (json/write-str m)))
;; the writers' audit (rd7/audit.clj), run on each database inside its scope (offers/in-scope deletes it afterwards)
(def audited (atom []))
(defn audit! [label conn]
  (let [a ((requiring-resolve 'rd7-audit/audit) conn) f ((requiring-resolve 'rd7-audit/failures) a)]
    (swap! audited conj {:label label :failures f :transactions (:transactions a) :removals (:removalTransactions a)})))
(defn outcome [r] [(:status r) (get-in r [:body "code"])])

;; ---- W2 ------------------------------------------------------------------------------------------------------------
(defn w2-one [sealed? stop k]
  (g/fresh-scope sealed?
    (fn [name conn]
      (let [label (str "W2/" mode "/" (if sealed? "sealed" "unsealed") "/" (clojure.core/name stop) "/" k)
            seeds (g/seed! name ["acct/a/one" "acct/b/one"])
            v (get-in seeds ["acct/a/one" :value])
            cmd (str "w2-rm-" k)
            stopped (f/safe #(f/stop-removal! name cmd "acct/a/one" stop))
            pending (privacy/pending name)
            input {"commandId" cmd "selectors" (get pending "selectors" [{"entityId" "acct/a/one" "attribute" ":v"}])}
            go (promise)
            racer (fn [] (future @go (f/safe #(do (erase/erase! name conn input) {:status 200 :body {"code" nil}}))))
            w1 (racer) w2 (racer)
            client (future @go (f/safe #(a/remove-attr! name cmd "acct/a/one")))
            _ (deliver go true)
            answers [(outcome @w1) (outcome @w2) (outcome @client)]
            ;; a resend after the race settles it if every racer was refused
            after (outcome (f/safe #(a/remove-attr! name cmd "acct/a/one")))
            cut (privacy/cut name (d/db conn) true)
            entries (count (filter #(= cmd (get % "commandId")) (vals (:commands cut))))
            text (a/read-text name "acct/a/one" {"history" true})
            obs {:label label :stopped (outcome stopped) :pending-before (some? pending) :answers answers :after after
                 :pending-after (some? (privacy/pending name)) :log-seq (:seq cut) :entries-for-command entries
                 :value-answered (str/includes? text v)}]
        (line "W2" obs)
        (oracle! label (= 1 entries) "one log entry for the removal" obs)
        (oracle! label (not (:pending-after obs)) "nothing left pending" obs)
        (oracle! label (not (:value-answered obs)) "the removed value is not answered" obs)
        (oracle! label (= [200 nil] after) "the client's resend after the race answers the receipt" obs)
        (audit! label conn)))))

(defn w2 []
  (doseq [sealed? [false true] stop [:after-intent :after-declare :after-native] k (range 5)]
    (w2-one sealed? stop k)))

;; ---- LK1 -----------------------------------------------------------------------------------------------------------
(defn lk1-cost []
  (doseq [stop [:after-intent :after-native]]
    (g/fresh-scope false
      (fn [name conn]
        (let [label (str "LK1-cost/" mode "/" (clojure.core/name stop))
              seeds (g/seed! name ["acct/a/one" "acct/b/one" "acct/b/two"])
              stopped (f/safe #(f/stop-removal! name "lk1-rm" "acct/a/one" stop))
              pending0 (some? (privacy/pending name))
              read-b (outcome (f/safe #(offers/route name "v1" "read" {"entityIds" ["acct/b/one"]})))
              pending1 (some? (privacy/pending name))
              save-b (outcome (f/safe #(offers/send name (g/frame "lk1-save-b" "acct/b/one" (g/secret "acct/b/one" "s") nil (g/head conn)))))
              pending2 (some? (privacy/pending name))
              general-b (outcome (f/safe #(with-redefs [subject/plan (fn [& _] nil)]
                                            (offers/send name (g/frame "lk1-general-b" "acct/b/two" (g/secret "acct/b/two" "s") nil (g/head conn))))))
              derived-b (outcome (f/safe #(offers/send name (assoc (g/frame "lk1-derived-b" "acct/b/two" (g/secret "acct/b/two" "d") nil nil)
                                                                   "erasureSeq" (or (:seq (privacy/cut name (d/db conn) true)) 0)
                                                                   "erasureAccounts" ["b"]))))
              pending3 (some? (privacy/pending name))
              obs {:label label :stopped (outcome stopped) :pending [pending0 pending1 pending2 pending3]
                   :read-b read-b :save-b save-b :general-b general-b :derived-b derived-b}]
          (line "LK1" obs)
          (audit! label conn))))))

(defn lk1-transport []
  (doseq [path [:subject :general]]
    (g/fresh-scope true
      (fn [name conn]
        (let [label (str "LK1-transport/" mode "/" (clojure.core/name path))
              r (with-redefs [envelope/shared? (constantly true) write-wire/required? (constantly true)
                              subject/enabled (= path :subject)]
                  (f/safe #(offers/send name (g/frame "lk1-plain" "acct/a/one" (g/secret "acct/a/one" "plain") nil nil))))
              stored (some? (d/entid (d/db conn) [:triplex.tx/operation-id "lk1-plain"]))]
          (line "LK1" {:label label :answer (outcome r) :message (get-in r [:body "message"]) :stored stored})
          (audit! label conn))))))

;; ---- SRV4 ----------------------------------------------------------------------------------------------------------
(defn srv4 []
  (doseq [sealed? [false true]]
    (offers/in-scope
      (fn [name conn]
        (let [label (str "SRV4/" mode "/" (if sealed? "sealed" "unsealed"))
              v "a clear value saved before protection"
              seed (offers/send name (g/frame "srv4-seed" "acct/a/one" v nil nil))
              declared (f/safe #(offers/route name "v2" "protection" {"attributes" [":v"] "sealed" sealed?}))
              read-a (f/safe #(offers/route name "v1" "read" {"entityIds" ["acct/a/one"]}))
              history-a (f/safe #(offers/route name "v1" "read" {"entityIds" ["acct/a/one"] "history" true}))
              read-b (f/safe #(offers/route name "v1" "read" {"entityIds" ["acct/b/one"]}))
              save-a (f/safe #(offers/send name (g/frame "srv4-save" "acct/a/one" "a new value" nil (g/head conn))))
              read-a2 (f/safe #(offers/route name "v1" "read" {"entityIds" ["acct/a/one"]}))
              removal (f/safe #(a/remove-attr! name "srv4-rm" "acct/a/one"))
              read-a3 (f/safe #(offers/route name "v1" "read" {"entityIds" ["acct/a/one"] "history" true}))
              native-clear (count (g/raw-occurrences conn v))]
          (line "SRV4" {:label label :seed (outcome seed) :declared (outcome declared) :declared-body (:body declared)
                        :read-a (outcome read-a) :history-a (outcome history-a) :read-b (outcome read-b)
                        :save-a (outcome save-a) :read-a-after-save (outcome read-a2) :removal (outcome removal)
                        :read-a-after-removal (outcome read-a3)
                        :clear-answered-after-removal (str/includes? (g/text (:body read-a3)) v)
                        :native-clear-copies-after native-clear})
          (audit! label conn))))))

;; ---- AUDIT ---------------------------------------------------------------------------------------------------------
(defn audit-all []
  (let [results @audited failing (filter #(seq (:failures %)) results)]
    (line "AUDIT" {:label (str "AUDIT/" mode) :databases (count results) :transactions (reduce + (map #(or (:transactions %) 0) results))
                   :removal-transactions (reduce + (map #(or (:removals %) 0) results)) :failing (count failing)
                   :first-failures (vec (take 3 failing))})
    (oracle! (str "AUDIT/" mode) (empty? failing) "the writers' audit passes on every database" (vec (take 3 failing)))))

(defn main []
  ((requiring-resolve 'era3-attack3/install-hooks3!))
  (let [phases (set (str/split (or (System/getenv "ERA3_PHASES") "w2 lk1 srv4 audit") #"\s+"))]
    (when (phases "w2") (w2))
    (when (phases "lk1") (lk1-cost) (lk1-transport))
    (when (phases "srv4") (srv4))
    (when (phases "audit") (audit-all))
    (println "ERA3_SUMMARY" (str "r9-" mode) (pr-str {:oracles @oracles :violations @violations :builder-checks-failed 0}))
    (shutdown-agents)
    (System/exit 0)))
