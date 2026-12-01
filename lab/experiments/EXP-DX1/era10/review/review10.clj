;; [DX-ERA10R] The reviewer's own cases for the two declaration fixes (d5650bdeb, baac18efe). Loaded after
;; wfix1/regression.clj, in one JVM per setting and source (era10/review/review10.sh), TX2_REMOVAL_PER_ACCOUNT=1 and the
;; PostgreSQL key store. Every case prints one ERA10R_CASE line; a broken rule prints ERA10R_VIOLATION. Cases that need
;; the fixes' functions print `n/a` on a source without them. REVIEW10_CASES picks cases (default: all).
;;   f1-unrelated  a save of an attribute nobody adds, planned before an addition of another and sent after it
;;   f1-noop       the same against a declaration that adds nothing (a service's start)
;;   f1-derived2   a derived save whose ticket names two accounts, writing the added attribute, raced the same way
;;   f1-path       the plain race, recording which writer carried the held transaction (subject plan, group)
;;   f1-counter    the policy counter across additions, a refused addition, a no-op, the restore route, the restore
;;                 route's stale-counter reset, and a ticket naming the reserved key
;;   f1-moves      an unsealed database: per account, an addition, back to the database-wide rule, per account again
;;   f2-enc-pure   column 3 read by row-attribute against slim/row-columns on generated plain, packed and compressed rows
;;   f2-enc-db     the same over a database's whole history, then a staged declaration and an addition per attribute
;;   f2-scope      while an addition's check is held: which saves are refused
;;   f2-inflight   a save of another attribute planned before the first compare-and-set, sent after it
;;   f2-crash-copy the log's copy fails once after the second compare-and-set; the next declaration
;;   f2-stale-modes a pending attribute left by a stopped addition, the database moved back and per account again
;;   f2-restore    the stored policy put back as a restore from inside the pending window would leave it; the restore route
;;   f2-nolock     two additions with the removal lock bypassed (two gateways whose lock is lost), both orders
;;   f2-bound      the history check's bound at, below and above the history's size
;;   f2-staged-two two staged declarations of different attributes at once
(ns era10r-review
  (:require [clojure.data.json :as json] [clojure.string :as str] [datomic.api :as d]
            [triplex.gateway.main :as main] [triplex.gateway.storage :as storage] [triplex.gateway.selftest :as selftest]
            [triplex.gateway.lean :as lean] [triplex.gateway.erase :as erase] [triplex.gateway.privacy :as privacy]
            [triplex.gateway.subject-save :as subject] [triplex.gateway.group :as group]
            [triplex.gateway.slim :as slim] [triplex.gateway.small-row :as small]
            [triplex.gateway.removal-scope :as removal-scope] [triplex.gateway.scope :as scope]
            [triplex.gateway.removal-commit]
            [wfix1-regression :as offers])
  (:import [java.util UUID]))

(def setting (or (System/getenv "ERA10R_SETTING") "unnamed"))
(def only (some-> (System/getenv "REVIEW10_CASES") str/trim not-empty (str/split #"\s+") set))
(def violations (atom 0))
(def cases-run (atom 0))
(defn violation! [m] (swap! violations inc) (println "ERA10R_VIOLATION" (json/write-str m)))
(defn outcome [r] [(:status r) (get-in r [:body "code"])])
(defn rc [s] (find-var (symbol "triplex.gateway.removal-commit" s)))
(def fixed? (some? (rc "holding-values")))
(defn report! [case obs & rules]
  (swap! cases-run inc)
  (println "ERA10R_CASE" (json/write-str (merge {:setting setting :case case} obs)))
  (doseq [[bad? rule] (partition 2 rules)]
    (when bad? (violation! (assoc obs :setting setting :case case :rule rule)))))
(defn na! [case] (println "ERA10R_CASE" (json/write-str {:setting setting :case case :na "this source has no fix 2 functions"})))

;; ---- saves (era10/declaration.clj's frames) -------------------------------------------------------------------------
(defn- row* [id e attr type val tx & [etype]]
  (cond-> {:id id :entity_id e :entity_type etype :attribute attr :value_type type
           :value_string (when (= type "string") val)
           :valid_from 0.0 :recorded_at 1000.0 :recorded_position 1 :schema_version 1 :tx_id tx}
    (= type "number") (assoc :value_number val)))
(defn- journal [command owner changes]
  (let [tx (str "_tx/" command)
        j (fn [suffix a] (row* (str command "/" suffix) tx a "string" nil tx "_Transaction"))]
    (into [(assoc (j "p" ":_tx/position") :value_type "number" :value_number 1.0)
           (assoc (j "t" ":_tx/instant") :value_type "datetime" :value_datetime 1000.0)
           (assoc (j "owner" ":_tx/changed-entity") :value_string owner)
           (assoc (j "cmd" ":_tx/command-id") :value_string command)]
          (map-indexed (fn [i c] (assoc (j (str "c" i) ":_tx/change") :value_type "json" :value_json (json/write-str c))) changes))))
(defn- input* [command owner fresh retired position]
  (selftest/row-input
    (cond-> {"span" 1 "position" 1 "scopeWide" false "entities" [owner] "operationId" command
             "rows" (mapv storage/wire-row (concat fresh retired)) "newIds" (mapv :id fresh) "live" []
             "claims" [{"commandId" command "txId" (str "_tx/" command) "timestamp" 1000.0}]}
      position (assoc "sourceK" position))))
(defn frame [command owner attr value position]
  (let [tx (str "_tx/" command)
        fact (row* command owner attr "string" value tx)
        change {"op" "assert" "tripleId" command "entityId" owner "attribute" attr "value" {"type" "string" "value" value}
                "validFrom" 0.0 "recordedAt" 1000.0 "assertionTxId" tx}]
    (input* command owner (conj (journal command owner [change]) fact) nil position)))
(defn frame-at
  "A save as the SDK frames it on a regular scope: source `k`, position k+1, one span (the per-subject writer's shape)."
  [command owner attr value k]
  (let [p (inc k) tx (str "_tx/" command)
        at (fn [row] (assoc row :recorded_position p))
        fact (at (row* command owner attr "string" value tx))
        change {"op" "assert" "tripleId" command "entityId" owner "attribute" attr "value" {"type" "string" "value" value}
                "validFrom" 0.0 "recordedAt" 1000.0 "assertionTxId" tx}
        rows (mapv at (conj (journal command owner [change]) fact))
        rows (mapv (fn [r] (if (= ":_tx/position" (:attribute r)) (assoc r :value_number (double p)) r)) rows)]
    (assoc (input* command owner rows nil k) "position" p)))
(defn fresh-texts
  "The same save in the SDK's fresh-texts form (rowMode texts, freshTexts; every row new)."
  [input]
  (let [ids (get input "newIds")]
    (-> input (dissoc "rows" "newIds" "rowTexts")
        (assoc "rowMode" "texts" "freshTexts" (mapv #(get-in input ["rowTexts" %]) ids)))))
(defn wire-texts
  "The same save in the SDK's save-wire form (assertions-first-v1: rowTexts in order, rows the retired ones)."
  [input]
  (let [ids (get input "newIds")]
    (-> input (dissoc "newIds" "rowTexts")
        (assoc "rowMode" "texts" "rowOrder" "assertions-first-v1" "rowTexts" (mapv #(get-in input ["rowTexts" %]) ids) "rows" []))))
(defn retire-frame [conn command owner id position]
  (let [tx (str "_tx/" command)
        stored (lean/decode (:v (lean/by-id (d/db conn) id)))
        retired (assoc stored :retracted_at 1000.0 :retracted_position position :retract_tx_id tx)
        change {"op" "retract" "tripleId" id "entityId" owner "attribute" (:attribute stored)
                "value" {"type" (:value_type stored) "value" (:value_string stored)} "validFrom" 0.0 "recordedAt" 1000.0
                "assertionTxId" (:tx_id stored) "retractedAt" 1000.0 "retractionTxId" tx}]
    (input* command owner (journal command owner [change]) [retired] position)))
(defn head [conn] (storage/head-position (d/db conn)))
(defn ticket [name] (get-in (offers/route name "v2" "erasure-frontier" nil) [:body "seq"]))
(defn save [name conn op owner attr value] (outcome (offers/send name (frame op owner attr value (head conn)))))
(defn send-full [name input]
  (let [{:keys [status body headers]} (main/route-handler
                                        {:request-method :post :uri (str "/v1/db/" name "/transact")
                                         :body (java.io.ByteArrayInputStream. (.getBytes ^String (json/write-str input) "UTF-8"))})
        b (json/read-str (if (string? body) body (String. ^bytes body "UTF-8")))]
    [status (get b "code") (get headers "Retry-After")]))
(defn stored-value [conn id]
  (if-let [datom (lean/by-id (d/db conn) id)]
    (let [v (lean/decode (:v datom)) s (or (:value_string v) (some-> (:value_number v) str))]
      (if (and (string? s) (str/starts-with? s "triplex-sealed-v1/")) "sealed" (str "clear:" s)))
    "absent"))
(defn read-outcome [name owner history?]
  (let [r (offers/route name "v1" "read" (cond-> {"entityIds" [owner]} history? (assoc "history" true)))]
    [(:status r) (get-in r [:body "code"]) (count (get-in r [:body "rows"]))]))
(defn policy [conn] (when-let [f (rc "stored-policy")] (select-keys (@f (d/db conn)) ["attributes" "pending" "added"])))
(defn copy-attrs [name] (some-> (privacy/record-text name "head.json") json/read-str (get "attributes")))
(defn counter [conn] (removal-scope/native-account-seq (d/db conn) "_triplex/policy"))
(defn declare-route [name attrs & [sealed]]
  (let [r (offers/route name "v2" "protection" {"attributes" attrs "sealed" (if (nil? sealed) true sealed)})]
    [(:status r) (get-in r [:body "code"]) (get-in r [:body "added"])]))
(defn staged [name conn attrs]
  (try (erase/declare! name conn (erase/sync! conn) {"attributes" attrs "sealed" true} (head conn)) [200 nil]
       (catch clojure.lang.ExceptionInfo e [(:status (ex-data e)) (:code (ex-data e))])
       (catch Throwable t [0 (str t)])))
(defn per-account
  ([f] (per-account true f))
  ([sealed f]
   (offers/in-scope
     (fn [name conn]
       (let [dcl (offers/route name "v2" "protection" {"attributes" [":v"] "sealed" sealed})
             m (offers/route name "v2" "removal-per-account" {})]
         (when-not (and (= 200 (:status dcl)) (= 200 (:status m)) (get-in m [:body "perAccount"]))
           (throw (ex-info "setup failed" {:declare (outcome dcl) :move (outcome m)})))
         (offers/send name (frame "seed" "acct/a/seed" ":v" "seed-value" nil))
         (f name conn))))))
(defn wide [f]
  (offers/in-scope
    (fn [name conn]
      (let [s (save name conn "seed" "acct/a/seed" ":o" "seed-value")]
        (when-not (= 200 (first s)) (throw (ex-info "setup failed" {:seed s})))
        (f name conn)))))
(defn clear-values
  "Every assertion of `attr` in the database's history whose stored value is not a sealed token."
  [conn attr]
  (let [db (d/db conn)]
    (vec (for [x (d/datoms (d/history db) :aevt :triplex.entity/row) :when (:added x)
               :let [row (try (lean/decode (:v x)) (catch Throwable _ nil))]
               :when (and row (= attr (:attribute row)))
               :let [s (or (:value_string row) (some-> (:value_number row) str))]
               :when (not (and (string? s) (str/starts-with? s "triplex-sealed-v1/")))]
           (:id row)))))

;; ---- holding a transaction after it is planned ---------------------------------------------------------------------
(defn race
  "The save `input` planned, its transaction held (storage/submit!), (during) run meanwhile, then submitted."
  [name input during]
  (let [submit storage/submit! entered (promise) release (promise) landed (promise) path (atom nil)
        op (get input "operationId")]
    (with-redefs [storage/submit! (fn [& args]
                                    (if (= op (get (nth args 2) "operationId"))
                                      (do (reset! path {:subjectPlan (some? (nth args 4 nil)) :groupScheduling (boolean (group/scheduling?))})
                                          (deliver entered true)
                                          (future (deref release 30000 nil)
                                                  ;; deref with a wait: the one-owner writer's submit! answers a
                                                  ;; reify that takes only the timed deref the request uses
                                                  (try (let [r (deref (apply submit args) 30000 ::late-timeout)]
                                                         (deliver landed (if (= ::late-timeout r) "timed out" "committed")) r)
                                                       (catch Throwable e (deliver landed (str (.getMessage e) " " (some-> e .getCause .getMessage)))
                                                         (throw e)))))
                                      (apply submit args)))]
      (let [request (future (send-full name input))
            held (deref entered 10000 false)
            during-answer (during)
            _ (deliver release true)
            answer (deref request 30000 [0])
            late (deref landed 30000 "never submitted")]
        {:held held :path @path :answer answer :during during-answer
         :late (if (= late "committed") late (or (re-find #"TRIPLEX_[A-Z_]+[ a-z-]*|cas-failed|Compare failed" late) late))}))))

;; ---- fix 1 ----------------------------------------------------------------------------------------------------------
(defn f1-unrelated []
  (per-account
    (fn [name conn]
      (let [c0 (counter conn)
            r (race name (frame "c-late" "acct/a/s1" ":c" "unrelated" (head conn)) #(declare-route name [":v" ":w"]))
            again (send-full name (frame "c-again" "acct/a/s1" ":c" "unrelated" (head conn)))
            obs (assoc r :counterBefore c0 :counterAfter (counter conn) :stored (stored-value conn "c-late") :resent again
                       :policy (policy conn))]
        (report! "f1-unrelated" obs
                 (not (:held r)) "the case's setup (the save held after it was planned)"
                 (not= [200 nil nil] again) "the same save sent again after the addition is stored")))))

(defn f1-noop []
  (per-account
    (fn [name conn]
      (let [c0 (counter conn)
            r (race name (frame "c-noop" "acct/a/s1" ":c" "unrelated" (head conn)) #(declare-route name [":v"]))
            obs (assoc r :counterBefore c0 :counterAfter (counter conn) :stored (stored-value conn "c-noop"))]
        (report! "f1-noop" obs
                 (not (:held r)) "the case's setup (the save held after it was planned)"
                 (not= 200 (first (:answer r))) "a declaration that adds nothing refuses no save in flight"
                 (not= c0 (:counterAfter obs)) "a declaration that adds nothing leaves the counter")))))

(defn f1-derived2 []
  (per-account
    (fn [name conn]
      (let [input (assoc (frame "w2-late" "notice:v1:w2-late" ":w2" "clear-w2" nil) "erasureSeq" (ticket name) "erasureAccounts" ["a" "b"])
            r (race name input #(declare-route name [":v" ":w2"]))
            obs (assoc r :stored (stored-value conn "w2-late") :policy (policy conn) :clear (clear-values conn ":w2"))]
        (report! "f1-derived2" obs
                 (not (:held r)) "the case's setup (the save held after it was planned)"
                 (and (some #{":w2"} (get-in obs [:policy "attributes"])) (seq (:clear obs)))
                 "an added attribute's value is never stored in clear by a save planned before the addition")))))

(defn f1-path []
  (per-account
    (fn [name conn]
      (let [r (race name (frame "w-late" "acct/a/s1" ":w" "clear-w" (head conn)) #(declare-route name [":v" ":w"]))
            obs (assoc r :stored (stored-value conn "w-late") :policy (policy conn) :clear (clear-values conn ":w"))]
        (report! "f1-path" obs
                 (not (:held r)) "the case's setup (the save held after it was planned)"
                 (and (some #{":w"} (get-in obs [:policy "attributes"])) (seq (:clear obs)))
                 "an added attribute's value is never stored in clear by a save planned before the addition")))))

(defn f1-subject
  "The race on a save the per-subject writer takes (a regular frame): the path it took, and the late transaction."
  []
  (per-account
    (fn [name conn]
      ;; the one-owner writer takes a first write only with TX2_SUBJECT_WIDE=1 and only on a subject that exists (a
      ;; replacement needs a stored value of the attribute, which fix 2 refuses to add): two subjects are seeded first
      (let [_ (send-full name (frame-at "seed-s0" "acct/a/s0" ":c" "seed" (head conn)))
            _ (send-full name (frame-at "seed-s1" "acct/a/s1" ":c" "seed" (head conn)))
            ctl (race name (frame-at "ctl-s" "acct/a/s0" ":c2" "control" (head conn)) (constantly nil))
            r (race name (frame-at "ws-late" "acct/a/s1" ":ws" "clear-ws" (head conn)) #(declare-route name [":v" ":ws"]))
            obs (assoc r :control (select-keys ctl [:path :answer]) :stored (stored-value conn "ws-late") :policy (policy conn)
                       :clear (clear-values conn ":ws"))]
        (report! "f1-subject" obs
                 (not (:held r)) "the case's setup (the save held after it was planned)"
                 (and subject/wide? (not (get-in ctl [:path :subjectPlan]))) "the case's setup (the one-owner writer takes this shape)"
                 (and subject/wide? (not (get-in r [:path :subjectPlan]))) "the case's setup (the one-owner writer took the raced save)"
                 (and (some #{":ws"} (get-in obs [:policy "attributes"])) (seq (:clear obs)))
                 "an added attribute's value is never stored in clear by a save planned before the addition")))))

(defn f1-wire
  "The race with the save in each compact form the SDK sends (save-wire, fresh texts)."
  []
  (doseq [[form f] [["save-wire" wire-texts] ["fresh-texts" fresh-texts]]]
    (per-account
      (fn [name conn]
        (let [a (str ":wf-" form) op (str "wf-" form)
              r (race name (f (frame-at op "acct/a/s1" a "clear-wf" (head conn))) #(declare-route name [":v" a]))
              obs (assoc r :form form :stored (stored-value conn op) :policy (policy conn) :clear (clear-values conn a))]
          (report! "f1-wire" obs
                   (not (:held r)) "the case's setup (the save held after it was planned)"
                   (and (some #{a} (get-in obs [:policy "attributes"])) (seq (:clear obs)))
                   "an added attribute's value is never stored in clear by a save planned before the addition"))))))

(defn f1-counter []
  (per-account
    (fn [name conn]
      (let [c0 (counter conn)
            a1 (declare-route name [":v" ":w"]) c1 (counter conn)
            _ (save name conn "x1" "acct/a/s1" ":x" "clear-x")
            a2 (declare-route name [":v" ":w" ":x"]) c2 (counter conn)
            a3 (declare-route name [":v" ":w"]) c3 (counter conn)
            restore (outcome (offers/route name "v1" "restore-erasure" {})) c4 (counter conn)
            db (d/db conn) state (privacy/cut name db true)
            stale (when-let [f (rc "stale-counter-ops")] (@f db state))
            stale-names (vec (keep (fn [op] (when (map? op) (get op :triplex.removal/account))) stale))
            reserved (send-full name (assoc (frame "rsv" "notice:v1:rsv" ":c" "v" nil) "erasureSeq" (ticket name)
                                            "erasureAccounts" ["_triplex/policy"]))
            bucket (removal-scope/bucket "acct/_triplex/policy/x")
            obs {:counters [c0 c1 c2 c3 c4] :answers [a1 a2 a3] :restore restore :staleOps (count stale)
                 :staleAccounts stale-names :reservedTicket reserved :bucketOf "acct/_triplex/policy/x" :bucket bucket}]
        (report! "f1-counter" obs
                 (not= (sort [c0 c1 c2 c3 c4]) [c0 c1 c2 c3 c4]) "the policy counter never goes back"
                 (and fixed? (not (< c0 c1))) "an addition moves the counter"
                 (some #{"_triplex/policy"} stale-names) "the restore route's reset leaves the policy counter"
                 (and fixed? (not= 400 (first reserved))) "a ticket cannot name the reserved key"
                 (= bucket "_triplex/policy") "no entity's account is the reserved key")))))

(defn f1-moves []
  (per-account false
    (fn [name conn]
      (let [c0 (counter conn)
            a1 (declare-route name [":v" ":w"] false) c1 (counter conn)
            back (outcome (offers/route name "v2" "removal-per-account" {"back" true})) c2 (counter conn)
            fwd (outcome (offers/route name "v2" "removal-per-account" {})) c3 (counter conn)
            a2 (declare-route name [":v" ":w" ":u"] false) c4 (counter conn)
            obs {:counters [c0 c1 c2 c3 c4] :addition a1 :back back :forward fwd :second a2 :policy (policy conn)}]
        (report! "f1-moves" obs
                 (not= (sort [c0 c1 c2 c3 c4]) [c0 c1 c2 c3 c4]) "the policy counter never goes back across moves")))))

;; ---- fix 2: the column-3 read ---------------------------------------------------------------------------------------
(def tricky-attrs
  [":plain" ":quote\"x" ":back\\slash" ":é-accent" ":line sep" ":emoji😀" ":comma\",\"x" ":bang!1x" "::double"
   ":slash/x" ":ctl\u0001x" ":tab\tx" ":nul\u0000x" (str ":long" (apply str (repeat 300 "y"))) ":uni\\u0022x"
   ":esc\\\"x" ":bracket[x]" ":brace{x}"])
(def tricky-values
  ["v" "q\"q" "b\\b" "!1abcd[" "\",\"" "😀😀" (apply str (repeat 2000 "zzzz")) "" "\u0000" "[\"x\"]"])
(defn rand-text [^java.util.Random r n]
  (let [pool (vec (concat (map char (range 32 127)) [\" \\ \/ \, \[ \] \! \1 \u0001 \u001f (char 0x2028) (char 0xe9) (char 0xffff)]))]
    (apply str (for [_ (range n)]
                 (if (zero? (.nextInt r 25)) "😀" (str (pool (.nextInt r (count pool)))))))))
(defn row-of [id attr value]
  {:id id :entity_id "acct/a/s" :entity_type nil :attribute attr :value_type "string" :value_string value
   :valid_from 0.0 :valid_to nil :recorded_at 1000.0 :recorded_position 7 :schema_version 1 :tx_id "_tx/t"})
(defn packed-text
  "The row's text as the packed writer stores it (age1/native.clj stored-text), or nil when it does not qualify."
  [row]
  (let [text (selftest/row-text row) offset (+ 44 (count (:id row)))
        plan (small/prepare text offset (:recorded_position row) #{(:id row)})]
    (when (and (seq plan) (every? string? plan))
      (str (subs text 0 offset) (format "%016d" (:recorded_position row))
           (apply str (interpose (Double/toString (double (:recorded_at row))) plan))))))
(defn f2-enc-pure []
  (if-not fixed? (na! "f2-enc-pure")
    (let [row-attribute @(rc "row-attribute") r (java.util.Random. 20261201)
          pairs (concat (for [a tricky-attrs v tricky-values] [a v])
                        (for [i (range 6000)] [(str ":" (rand-text r (inc (.nextInt r 40)))) (rand-text r (.nextInt r 60))]))
          tally (atom {})
          bad (atom [])]
      (doseq [[i [a v]] (map-indexed vector pairs)
              :let [row (row-of (str "id-" i) a v) plain (selftest/row-text row)
                    offset (+ 44 (count (:id row)))
                    forms {"plain" plain "packed" (packed-text row)
                           "compressed" (let [z (slim/encode plain offset)] (when (not= z plain) z))}]
              [kind text] forms :when text]
        (let [fast (try (row-attribute text) (catch Throwable t (str "THROWN " t)))
              whole (try (nth (slim/row-columns text) 3 nil) (catch Throwable t (str "THROWN " t)))
              ok (and (= fast whole) (= fast a))]
          (swap! tally update-in [kind (if ok :agree :disagree)] (fnil inc 0))
          (when (and (not ok) (< (count @bad) 5)) (swap! bad conj {:kind kind :attr a :fast fast :whole whole}))))
      (report! "f2-enc-pure" {:tally @tally :examples @bad}
               (seq @bad) "row-attribute reads every row's attribute exactly as slim/row-columns, for every encoding"))))

(defn history-agreement [conn]
  (let [row-attribute @(rc "row-attribute") db (d/db conn)
        kinds (atom {}) bad (atom [])]
    (doseq [x (d/datoms (d/history db) :aevt :triplex.entity/row) :when (:added x)]
      (let [t ^String (:v x)
            b (let [start (+ 5 (Integer/parseInt t 1 5 16)) size (Integer/parseInt t (int (+ start 32)) (int (+ start 36)) 16)]
                (+ start 36 size 1))
            kind (cond (.startsWith t "!1" (int (+ b 19))) "packed" (.startsWith t "Z1" (int b)) "compressed" :else "plain")
            fast (try (row-attribute t) (catch Throwable e (str "THROWN " e)))
            whole (try (nth (slim/row-columns t) 3 nil) (catch Throwable e (str "THROWN " e)))]
        (swap! kinds update kind (fnil inc 0))
        (when (and (not= fast whole) (< (count @bad) 5)) (swap! bad conj {:fast fast :whole whole}))))
    {:kinds @kinds :disagree @bad}))
(defn f2-enc-db []
  (if-not fixed? (na! "f2-enc-db")
    (do
      (wide
        (fn [name conn]
          (let [saved (vec (for [[i a] (map-indexed vector tricky-attrs)
                                 :let [s (save name conn (str "t" i) (str "acct/a/e" i) a (tricky-values (mod i (count tricky-values))))]]
                             [a s]))
                held (map first (filter #(= 200 (first (second %))) saved))
                agree (history-agreement conn)
                found (:holding (@(rc "holding-values") (d/db conn) (vec held) 100000000))
                each (vec (for [a held] [a (try (@(rc "staged-check!") name (d/db conn) [a]) [200 nil]
                                               (catch clojure.lang.ExceptionInfo e [(:status (ex-data e)) (:code (ex-data e))]))]))
                dcl (staged name conn (vec held))
                obs {:route "staged" :saved saved :history agree :found (count found) :held (count held)
                     :checks each :declare dcl :enabled (privacy/enabled? (d/db conn))}]
            (report! "f2-enc-db" obs
                     (seq (:disagree agree)) "the check reads every stored row's attribute as the reads do"
                     (not= (set found) (set held)) "the history check finds every attribute that holds a value"
                     (some #(not= [409 "ProtectedAttributeHoldsValues"] (second %)) each) "each held attribute is refused alone"
                     (not= dcl [409 "ProtectedAttributeHoldsValues"]) "a staged declaration over them is refused"))))
      (per-account
        (fn [name conn]
          (let [saved (vec (for [[i a] (map-indexed vector tricky-attrs)
                                 :let [s (save name conn (str "t" i) (str "acct/b/e" i) a (tricky-values (mod i (count tricky-values))))]]
                             [a s]))
                held (vec (map first (filter #(= 200 (first (second %))) saved)))
                each (vec (for [a held] [a (declare-route name [":v" a])]))
                obs {:route "addition" :held (count held) :answers each :policy (policy conn)}]
            (report! "f2-enc-db" obs
                     (some #(not= [409 "ProtectedAttributeHoldsValues"] (subvec (second %) 0 2)) each) "each held attribute's addition is refused"
                     (some (set held) (get-in obs [:policy "attributes"])) "no held attribute is listed")))))))

;; ---- fix 2: the per-account protocol ------------------------------------------------------------------------------
(defn hold-check [f]
  (let [original @(rc "holding-values") entered (promise) release (promise) first-call (atom true)]
    (with-redefs-fn {(rc "holding-values")
                     (fn [db attrs limit]
                       (when (compare-and-set! first-call true false) (deliver entered true) (deref release 30000 nil))
                       (original db attrs limit))}
      #(f entered release))))

(defn f2-scope []
  (if-not fixed? (na! "f2-scope")
    (per-account
      (fn [name conn]
        (let [_ (save name conn "c0" "acct/a/s1" ":c" "to-retire")]
          (hold-check
            (fn [entered release]
              (let [dcl (future (declare-route name [":v" ":y"]))
                    held (deref entered 10000 false)
                    answers {:sameSubjectOther (send-full name (frame "s-other" "acct/a/s1" ":c" "x" (head conn)))
                             :valueNamesIt (send-full name (frame "s-value" "acct/a/s2" ":c" ":y" (head conn)))
                             :prefixName (send-full name (frame "s-prefix" "acct/a/s3" ":y2" "x" (head conn)))
                             :retraction (send-full name (retire-frame conn "s-retire" "acct/a/s1" "c0" (head conn)))
                             :otherAccount (send-full name (frame "s-acct-b" "acct/b/s4" ":y" "x" (head conn)))
                             :unscoped (send-full name (frame "s-unscoped" "global/s5" ":y" "x" (head conn)))
                             :subjectShape (send-full name (frame-at "s-subj" "acct/b/s6" ":y" "x" (head conn)))
                             :saveWire (send-full name (wire-texts (frame-at "s-wire" "acct/b/s7" ":y" "x" (head conn))))
                             :freshTexts (send-full name (fresh-texts (frame-at "s-fresh" "acct/b/s8" ":y" "x" (head conn))))
                             :saveWireOther (send-full name (wire-texts (frame-at "s-wire-c" "acct/b/s9" ":c" "x" (head conn))))
                             :freshTextsOther (send-full name (fresh-texts (frame-at "s-fresh-c" "acct/b/s10" ":c" "x" (head conn))))}
                    read (read-outcome name "acct/a/s1" false)
                    _ (deliver release true)
                    answer (deref dcl 30000 [0])
                    obs {:held held :answers answers :read read :declare answer :policy (policy conn) :clear (clear-values conn ":y")}]
                (report! "f2-scope" obs
                         (not held) "the case's setup"
                         (some #(not= 200 (first (get answers %))) [:sameSubjectOther :valueNamesIt :prefixName :retraction :saveWireOther :freshTextsOther])
                         "a save that writes no pending attribute is served"
                         (some #(not= [409 "ProtectedAttributePending" "1"] (get answers %)) [:otherAccount :unscoped :subjectShape :saveWire :freshTexts])
                         "a save of the pending attribute is refused in every account"
                         (not= 200 (first read)) "reads are served"
                         (seq (:clear obs)) "no clear value of the added attribute")))))))))

(defn f2-inflight []
  (if-not fixed? (na! "f2-inflight")
    (per-account
      (fn [name conn]
        (let [r (race name (frame "c-inflight" "acct/a/s1" ":c" "x" (head conn)) #(declare-route name [":v" ":y"]))
              obs (assoc r :stored (stored-value conn "c-inflight") :policy (policy conn))]
          (report! "f2-inflight" obs (not (:held r)) "the case's setup"))))))

(defn f2-crash-copy []
  (if-not fixed? (na! "f2-crash-copy")
    (per-account
      (fn [name conn]
        (let [original @(rc "copy-follows!") fired (atom false)
              a1 (with-redefs-fn {(rc "copy-follows!") (fn [n db] (if (compare-and-set! fired false true)
                                                                    (throw (ex-info "stopped (review)" {}))
                                                                    (original n db)))}
                   #(try (declare-route name [":v" ":k"]) (catch Throwable t [0 (str t)])))
              after1 {:policy (policy conn) :copy (copy-attrs name)}
              s1 (send-full name (frame "k1" "acct/a/s1" ":k" "secret-k" (head conn)))
              a2 (declare-route name [":v"])
              after2 {:policy (policy conn) :copy (copy-attrs name)}
              obs {:first a1 :afterFirst after1 :saveK s1 :storedK (stored-value conn "k1") :next a2 :afterNext after2
                   :read (read-outcome name "acct/a/s1" false)}]
          (report! "f2-crash-copy" obs
                   (not @fired) "the case's setup (the copy step stopped)"
                   (str/starts-with? (:storedK obs) "clear:") "no clear value of a listed attribute"
                   (not (some #{":k"} (:copy after2))) "the next declaration brings the log's copy up to the stored policy"
                   (= 503 (first (:read obs))) "no read answers 503"))))))

(defn f2-stale-modes []
  (if-not fixed? (na! "f2-stale-modes")
    (per-account
      (fn [name conn]
        (let [original @(rc "holding-values") fired (atom false)
              a1 (with-redefs-fn {(rc "holding-values") (fn [db attrs limit] (if (compare-and-set! fired false true)
                                                                                (throw (ex-info "stopped (review)" {}))
                                                                                (original db attrs limit)))}
                   #(try (declare-route name [":v" ":k"]) (catch Throwable t [0 (str t)])))
              p1 (policy conn)
              back (outcome (offers/route name "v2" "removal-per-account" {"back" true}))
              s-wide (send-full name (frame "k-wide" "acct/a/s1" ":k" "clear-k" (head conn)))
              stored-wide (stored-value conn "k-wide")
              fwd (outcome (offers/route name "v2" "removal-per-account" {}))
              s-again (send-full name (frame "k-again" "acct/a/s2" ":k" "again-k" (head conn)))
              a2 (declare-route name [":v"])
              p2 (policy conn)
              s-last (send-full name (frame "k-last" "acct/a/s3" ":k" "last-k" (head conn)))
              obs {:stopped a1 :policyAfterStop p1 :back back :saveWide s-wide :storedWide stored-wide :forward fwd
                   :saveAgain s-again :next a2 :policy p2 :saveLast s-last :storedLast (stored-value conn "k-last")
                   :reads (mapv #(read-outcome name % true) ["acct/a/s1" "acct/a/s2" "acct/a/s3"])}]
          (report! "f2-stale-modes" obs
                   (not @fired) "the case's setup (the check stopped)"
                   (and (some #{":k"} (get p2 "attributes")) (seq (clear-values conn ":k"))) "no listed attribute holds a clear value"
                   (seq (get p2 "pending")) "the next declaration finishes every pending attribute"
                   (some #(= 503 (first %)) (:reads obs)) "no read answers 503"))))))

(defn f2-restore []
  (if-not fixed? (na! "f2-restore")
    (per-account
      (fn [name conn]
        (let [a1 (declare-route name [":v" ":x"])
              db (d/db conn)
              text (@(rc "stored-text") db)
              p (json/read-str text)
              back (json/write-str (assoc p "attributes" [":v"] "added" [] "pending" [":x"]))
              _ @(d/transact conn [[:db/cas (scope/entity db) :triplex.scope/protection-policy text back]])
              _ (swap! privacy/cache dissoc name)
              p1 (policy conn) copy1 (copy-attrs name)
              s1 (send-full name (frame "x1" "acct/a/s1" ":x" "secret-x" (head conn)))
              restore (outcome (offers/route name "v1" "restore-erasure" {}))
              p2 (policy conn)
              s2 (send-full name (frame "x2" "acct/a/s2" ":x" "secret-x" (head conn)))
              a2 (declare-route name [":v"])
              p3 (policy conn)
              s3 (send-full name (frame "x3" "acct/a/s3" ":x" "secret-x" (head conn)))
              obs {:addition a1 :putBack p1 :copy copy1 :saveBehind s1 :restore restore :afterRestore p2 :saveAfterRestore s2
                   :next a2 :final p3 :saveLast s3 :stored (into {} (for [id ["x1" "x2" "x3"]] [id (stored-value conn id)]))
                   :reads (mapv #(read-outcome name % true) ["acct/a/s1" "acct/a/s2" "acct/a/s3"])}]
          (report! "f2-restore" obs
                   (some #(str/starts-with? % "clear:") (vals (:stored obs))) "no clear value of :x"
                   (seq (get p3 "pending")) "the next declaration finishes the pending attribute"
                   (not (some #{":x"} (get p3 "attributes"))) ":x stays protected"
                   (some #(= 503 (first %)) (:reads obs)) "no read answers 503"))))))

(defn f2-nolock []
  (if-not fixed? (na! "f2-nolock")
    (doseq [order [:a-first :b-first]]
      (per-account
        (fn [name conn]
          (let [original @(rc "holding-values") gates {":p" [(promise) (promise)] ":q" [(promise) (promise)]}]
            (with-redefs-fn {#'privacy/guard (fn [_ work] (work))
                             (rc "holding-values")
                             (fn [db attrs limit]
                               (when-let [[entered release] (some gates attrs)]
                                 (deliver entered true) (deref release 30000 nil))
                               (original db attrs limit))}
              (fn []
                (let [[ea ra] (gates ":p") [eb rb] (gates ":q")
                      fa (future (try (declare-route name [":v" ":p"]) (catch Throwable t [0 (str t)])))
                      _ (deref ea 10000 nil)
                      fb (future (try (declare-route name [":v" ":q"]) (catch Throwable t [0 (str t)])))
                      _ (deref eb 10000 nil)
                      during (policy conn)
                      _ (if (= order :a-first) (do (deliver ra true) (deref fa 30000 nil) (deliver rb true))
                            (do (deliver rb true) (deref fb 30000 nil) (deliver ra true)))
                      a (deref fa 30000 [0]) b (deref fb 30000 [0])
                      final (policy conn)
                      next (declare-route name [":v"])
                      obs {:order order :during during :a a :b b :final final :next next :afterNext (policy conn)
                           :copy (copy-attrs name)}]
                  (report! "f2-nolock" obs
                           (seq (get-in obs [:afterNext "pending"])) "the next declaration leaves nothing pending"
                           (some #(and (some #{%} (get-in obs [:afterNext "attributes"])) (seq (clear-values conn %))) [":p" ":q"])
                           "no listed attribute holds a clear value"))))))))))

(defn f2-bound []
  (if-not fixed? (na! "f2-bound")
    (wide
      (fn [name conn]
        (doseq [i (range 5)] (save name conn (str "b" i) (str "acct/a/b" i) ":b" (str "v" i)))
        (let [hv @(rc "holding-values") db (d/db conn)
              n (count (seq (d/datoms (d/history db) :aevt :triplex.entity/row)))
              at (fn [lim attrs] (select-keys (hv db attrs lim) [:rows :holding :tooLarge]))
              obs {:rowDatoms n :absentAtN (at n [":none"]) :absentBelow (at (dec n) [":none"]) :absentAbove (at (inc n) [":none"])
                   :presentAt1 (at 1 [":b"]) :mixedBelow (at (dec n) [":b" ":none"])}]
          (report! "f2-bound" obs
                   (:tooLarge (:absentAtN obs)) "reading exactly the bound with nothing left is not too large"
                   (not (:tooLarge (:absentBelow obs))) "one row datom past the bound is too large"
                   (:tooLarge (:absentAbove obs)) "under the bound is not too large"))))))

(defn f2-row-size
  "Diagnostic for question 6: the stored row texts' lengths (characters) for ordinary saves (36-character IDs, a
  20-character attribute, a 24-character value), as the check reads them."
  []
  (wide
    (fn [name conn]
      (doseq [i (range 40)]
        (let [id (str (UUID/randomUUID))]
          (offers/send name (frame-at id (str "acct/a/" (UUID/randomUUID)) ":person/email-address" (format "someone-%015d" i) (head conn)))))
      (let [db (d/db conn)
            lens (mapv #(count (:v %)) (filter :added (d/datoms (d/history db) :aevt :triplex.entity/row)))
            biz (mapv #(count (:v %)) (filter #(and (:added %) (str/includes? (:v %) ":person/email-address") (not (str/includes? (:v %) ":_tx/")))
                                             (d/datoms (d/history db) :aevt :triplex.entity/row)))]
        (report! "f2-row-size" {:rows (count lens) :meanChars (when (seq lens) (double (/ (reduce + lens) (count lens))))
                                :businessRows (count biz) :businessMeanChars (when (seq biz) (double (/ (reduce + biz) (count biz))))
                                :smallRows small/enabled :slimRows main/slim-rows?})))))

(defn f2-staged-two []
  (if-not fixed? (na! "f2-staged-two")
    (wide
      (fn [name conn]
        (hold-check
          (fn [entered release]
            (let [fa (future (staged name conn [":g1"]))
                  _ (deref entered 10000 nil)
                  b (staged name conn [":g2"])
                  _ (deliver release true)
                  a (deref fa 30000 [0])
                  s (save name conn "g1v" "acct/a/s1" ":g1" "secret-g1")
                  s2 (save name conn "g2v" "acct/a/s2" ":g2" "secret-g2")
                  obs {:first a :second b :enabled (privacy/enabled? (d/db conn)) :log (copy-attrs name)
                       :saves [s s2] :stored [(stored-value conn "g1v") (stored-value conn "g2v")]
                       :reads (mapv #(read-outcome name % false) ["acct/a/s1" "acct/a/s2"])}]
              (report! "f2-staged-two" obs
                       (some #(= 503 (first %)) (:reads obs)) "no read answers 503"))))))))

(def all-cases
  [["f1-unrelated" f1-unrelated] ["f1-noop" f1-noop] ["f1-derived2" f1-derived2] ["f1-path" f1-path]
   ["f1-subject" f1-subject] ["f1-wire" f1-wire] ["f1-counter" f1-counter] ["f1-moves" f1-moves] ["f2-enc-pure" f2-enc-pure] ["f2-enc-db" f2-enc-db]
   ["f2-scope" f2-scope] ["f2-inflight" f2-inflight] ["f2-crash-copy" f2-crash-copy] ["f2-stale-modes" f2-stale-modes]
   ["f2-restore" f2-restore] ["f2-nolock" f2-nolock] ["f2-bound" f2-bound] ["f2-staged-two" f2-staged-two] ["f2-row-size" f2-row-size]])

(defn main []
  (println "ERA10R_SETTINGS" (json/write-str {:setting setting :fixed fixed? :subjectSave subject/enabled :wide subject/wide? :groupCommit group/enabled
                                               :smallRows small/enabled :slimRows main/slim-rows?}))
  (doseq [[n f] all-cases :when (or (nil? only) (only n))]
    (try (f) (catch Throwable t (violation! {:setting setting :case n :rule "the case ran" :thrown (str t)
                                             :data (pr-str (ex-data t))}))))
  (println "ERA10R_SUMMARY" (json/write-str {:setting setting :fixed fixed? :cases @cases-run :violations @violations}))
  (shutdown-agents)
  (System/exit 0))

(main)
