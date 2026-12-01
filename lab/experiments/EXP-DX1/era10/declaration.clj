;; [DX-ERA10, fix 2] A declaration (or a per-account addition) over an attribute that already holds values. Loaded after
;; wfix1/regression.clj; runs on any gateway source, in one JVM whose writer and group-commit settings
;; era10/declaration.sh chooses, always with TX2_REMOVAL_PER_ACCOUNT=1 and the shared (PostgreSQL) key store. The trusted
;; staging route is called as the lab route calls it (erase/declare! with the copy's head as the staged position).
;; Cases on every source (the reproduction on the one branch):
;;   staged-holds      a database-wide copy whose :f holds a clear value, declared over :f: refused, or every read 503?
;;   staged-history    the same with :h's only value retracted (history only)
;;   staged-clean      declared over :g, which no row holds: accepted; a save of :g is then sealed
;;   staged-race-after a save of :g planned before the declaration and submitted after it: refused at the serial point
;;   addition-holds    per account, :x holds a clear string, added to the policy: refused, or left in clear?
;;   addition-history  the same with :xh's only value retracted
;;   addition-number   :xn holds a number: the existing type refusal (ProtectedTypeUnsupported) answers first
;; Cases on a source with the fix (the protocol's states; `n/a` on the one branch):
;;   staged-bound      the staged check's bound lowered to 3 row datoms: 409 ProtectionCheckTooLarge, nothing declared
;;   staged-race-during a save of :g lands while the staged check reads: 409 ProtectedScopeNeedsMigration at the serial
;;                     point, nothing declared, the value readable
;;   pending           the addition of :y held inside its check: saves of :y (plain, derived) answer 409
;;                     ProtectedAttributePending; replay and delivery (which take the database's lock) wait and are then
;;                     sealed; other saves and reads are served; then :y is added and sealed
;;   race-before       a save of :z lands just before the first compare-and-set: the check sees it, 409, :z never added
;;   crash             the addition of :k stops after the first compare-and-set: :k pending, its saves 409; the next
;;                     declaration (without :k) adds it; crash-holds: the same with :k2 holding a value, dropped
;;   concurrent        two declarations of :w at once: one adds it, the other finds it added; concurrent-holds: both 409
;;   addition-bound    the addition's bound lowered to 3: 409 ProtectionCheckTooLarge, nothing pending
;;   measure           rows read per second by the history check over a bulk-loaded database
;; Prints ERA10_DECL, ERA10_VIOLATION, ERA10_MEASURE and ERA10_DECL_SUMMARY.
(ns era10-declaration
  (:require [clojure.data.json :as json] [clojure.string :as str] [datomic.api :as d]
            [triplex.gateway.main :as main] [triplex.gateway.storage :as storage] [triplex.gateway.selftest :as selftest]
            [triplex.gateway.lean :as lean] [triplex.gateway.erase :as erase] [triplex.gateway.privacy :as privacy]
            [triplex.gateway.subject-save :as subject] [triplex.gateway.group :as group]
            [triplex.gateway.removal-commit]
            [wfix1-regression :as offers])
  (:import [java.util UUID]))

(def setting (or (System/getenv "ERA10_SETTING") "unnamed"))
(def measure? (= "1" (System/getenv "ERA10_MEASURE")))
(def violations (atom 0))
(defn violation! [m] (swap! violations inc) (println "ERA10_VIOLATION" (json/write-str m)))
(defn outcome [r] [(:status r) (get-in r [:body "code"])])
(defn rc [s] (find-var (symbol "triplex.gateway.removal-commit" s)))
(def fixed? (some? (rc "holding-values")))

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
(defn frame
  "One save: `attr` of `owner` set to `value` (era10/addition.clj's frame)."
  [command owner attr type value position]
  (let [tx (str "_tx/" command)
        fact (row* command owner attr type value tx)
        change {"op" "assert" "tripleId" command "entityId" owner "attribute" attr "value" {"type" type "value" value}
                "validFrom" 0.0 "recordedAt" 1000.0 "assertionTxId" tx}]
    (input* command owner (conj (journal command owner [change]) fact) nil position)))
(defn retire-frame
  "One save that retracts the stored assertion `id` of `owner` (no new value)."
  [conn command owner id position]
  (let [tx (str "_tx/" command)
        stored (lean/decode (:v (lean/by-id (d/db conn) id)))
        retired (assoc stored :retracted_at 1000.0 :retracted_position position :retract_tx_id tx)
        change {"op" "retract" "tripleId" id "entityId" owner "attribute" (:attribute stored)
                "value" {"type" (:value_type stored) "value" (:value_string stored)} "validFrom" 0.0 "recordedAt" 1000.0
                "assertionTxId" (:tx_id stored) "retractedAt" 1000.0 "retractionTxId" tx}]
    (input* command owner (journal command owner [change]) [retired] position)))
(defn bulk-frame
  "One save of `facts` ([attr value] strings) on `owner`."
  [command owner facts]
  (let [tx (str "_tx/" command)
        rows (map-indexed (fn [i [a v]] (row* (str command "/f" i) owner a "string" v tx)) facts)
        changes (map (fn [r] {"op" "assert" "tripleId" (:id r) "entityId" owner "attribute" (:attribute r)
                              "value" {"type" "string" "value" (:value_string r)} "validFrom" 0.0 "recordedAt" 1000.0
                              "assertionTxId" tx}) rows)]
    (input* command owner (into (journal command owner changes) rows) nil nil)))

(defn head [conn] (storage/head-position (d/db conn)))
(defn ticket [name] (get-in (offers/route name "v2" "erasure-frontier" nil) [:body "seq"]))
(defn save [name conn op owner attr value] (outcome (offers/send name (frame op owner attr "string" value (head conn)))))
(defn shape-input [shape name conn op attr value]
  (case shape
    :plain (frame op (str "acct/a/" op) attr "string" value (head conn))
    :derived (assoc (frame op (str "notice:v1:" op) attr "string" value nil) "erasureSeq" (ticket name) "erasureAccounts" ["a"])
    :replay (assoc (frame op (str "acct/a/" op) attr "string" value nil) "erasureReplay" true "erasureSeq" (ticket name))
    :delivery (assoc (frame op (str "acct/a/" op) attr "string" value nil) "erasureSourceDatabase" name "erasureSeq" (ticket name))))
(defn send-full
  "A save through the gateway's route: [status code Retry-After header]."
  [name input]
  (let [{:keys [status body headers]} (main/route-handler
                                        {:request-method :post :uri (str "/v1/db/" name "/transact")
                                         :body (java.io.ByteArrayInputStream. (.getBytes ^String (json/write-str input) "UTF-8"))})
        b (json/read-str (if (string? body) body (String. ^bytes body "UTF-8")))]
    [status (get b "code") (get headers "Retry-After")]))

(defn stored-value
  "What the database holds for assertion `id`: absent, sealed (a token) or the clear value."
  [conn id]
  (if-let [datom (lean/by-id (d/db conn) id)]
    (let [v (lean/decode (:v datom)) s (or (:value_string v) (some-> (:value_number v) str))]
      (if (and (string? s) (str/starts-with? s "triplex-sealed-v1/")) "sealed" (str "clear:" s)))
    "absent"))
(defn read-outcome [name owner history?]
  (let [r (offers/route name "v1" "read" (cond-> {"entityIds" [owner]} history? (assoc "history" true)))]
    [(:status r) (get-in r [:body "code"]) (count (get-in r [:body "rows"]))]))
(defn policy [conn]
  (when-let [f (rc "stored-policy")] (select-keys (@f (d/db conn)) ["attributes" "pending"])))
(defn enabled? [conn] (privacy/enabled? (d/db conn)))

(defn staged [name conn attrs]
  (try (erase/declare! name conn (erase/sync! conn) {"attributes" attrs "sealed" true} (head conn)) [200 nil]
       (catch clojure.lang.ExceptionInfo e [(:status (ex-data e)) (:code (ex-data e))])
       (catch Throwable t [0 (str t)])))
(defn declare-route [name attrs]
  (let [r (offers/route name "v2" "protection" {"attributes" attrs "sealed" true})]
    [(:status r) (get-in r [:body "code"]) (get-in r [:body "added"])]))

(defn wide [f]
  (offers/in-scope
    (fn [name conn]
      (let [s (save name conn "seed" "acct/a/seed" ":o" "seed-value")]
        (when-not (= 200 (first s)) (throw (ex-info "setup failed" {:seed s})))
        (f name conn)))))
(defn per-account [f]
  (offers/in-scope
    (fn [name conn]
      (let [dcl (offers/route name "v2" "protection" {"attributes" [":v"] "sealed" true})
            m (offers/route name "v2" "removal-per-account" {})]
        (when-not (and (= 200 (:status dcl)) (= 200 (:status m)) (get-in m [:body "perAccount"]))
          (throw (ex-info "setup failed" {:declare (outcome dcl) :move (outcome m)})))
        (offers/send name (frame "seed" "acct/a/seed" ":v" "string" "seed-value" nil))
        (f name conn)))))

(defn report! [case obs & rules]
  (println "ERA10_DECL" (json/write-str (merge {:setting setting :case case} obs)))
  (doseq [[bad? rule] (partition 2 rules)]
    (when bad? (violation! (assoc obs :setting setting :case case :rule rule)))))
(def holds-rule "a declaration over an attribute that holds values is refused (409 ProtectedAttributeHoldsValues)")
(def read-rule "no read answers 503 after a declaration")

;; ---- every source -------------------------------------------------------------------------------------------------
(defn staged-holds []
  (wide (fn [name conn]
          (let [s (save name conn "f1" "acct/a/s1" ":f" "clear-f")
                dcl (staged name conn [":f"])
                obs {:setup s :declare dcl :enabled (enabled? conn) :read (read-outcome name "acct/a/s1" false)
                     :history (read-outcome name "acct/a/s1" true) :stored (stored-value conn "f1")}]
            (report! "staged-holds" obs
                     (not= dcl [409 "ProtectedAttributeHoldsValues"]) holds-rule
                     (some #(= 503 (first %)) [(:read obs) (:history obs)]) read-rule)))))

(defn staged-history []
  (wide (fn [name conn]
          (let [s (save name conn "h1" "acct/a/s1" ":h" "clear-h")
                r (outcome (offers/send name (retire-frame conn "h1-retire" "acct/a/s1" "h1" (head conn))))
                live? (boolean (some #(= ":h" (:attribute (lean/decode (:v %))))
                                     (lean/live-texts (d/db conn) (d/entid (d/db conn) [:triplex.entity/id "acct/a/s1"]))))
                dcl (staged name conn [":h"])
                obs {:setup s :retire r :liveAfterRetire live? :declare dcl :enabled (enabled? conn)
                     :history (read-outcome name "acct/a/s1" true)}]
            (report! "staged-history" obs
                     (or (not= r [200 nil]) live?) "the case's setup (a value retracted, none live)"
                     (not= dcl [409 "ProtectedAttributeHoldsValues"]) holds-rule
                     (= 503 (first (:history obs))) read-rule)))))

(defn staged-clean []
  (wide (fn [name conn]
          (let [dcl (staged name conn [":g"])
                s (save name conn "g1" "acct/a/s1" ":g" "secret-g")
                obs {:declare dcl :enabled (enabled? conn) :save s :stored (stored-value conn "g1")
                     :read (read-outcome name "acct/a/s1" false)}]
            (report! "staged-clean" obs
                     (not= dcl [200 nil]) "a declaration over an attribute no row holds is accepted"
                     (not= "sealed" (:stored obs)) "a protected value is stored sealed"
                     (= 503 (first (:read obs))) read-rule)))))

(defn staged-race-after []
  (wide (fn [name conn]
          (let [submit storage/submit! entered (promise) release (promise) landed (promise)
                input (frame "g-late" "acct/a/s1" ":g" "string" "late-g" (head conn))]
            (with-redefs [storage/submit! (fn [& args]
                                            (if (= "g-late" (get (nth args 2) "operationId"))
                                              (do (deliver entered true)
                                                  (future (deref release 30000 nil)
                                                          (try (let [r @(apply submit args)] (deliver landed "committed") r)
                                                               (catch Throwable e (deliver landed (str (.getMessage e) " " (some-> e .getCause .getMessage)))
                                                                 (throw e)))))
                                              (apply submit args)))]
              (let [request (future (offers/send name input))
                    held (deref entered 10000 false)
                    dcl (staged name conn [":g"])
                    _ (deliver release true)
                    answer (deref request 30000 {:status 0})
                    late (deref landed 30000 "never submitted")
                    obs {:held held :declare dcl :answer (outcome answer)
                         :late (if (= late "committed") late (or (re-find #"TRIPLEX_[A-Z_]+|cas-failed" late) late))
                         :enabled (enabled? conn) :stored (stored-value conn "g-late") :read (read-outcome name "acct/a/s1" false)}]
                (report! "staged-race-after" obs
                         (not held) "the case's setup (the save held after it was planned)"
                         (and (:enabled obs) (str/starts-with? (:stored obs) "clear:")) "a declared attribute's value is never stored in clear"
                         (= 503 (first (:read obs))) read-rule)))))))

(defn addition-holds []
  (per-account (fn [name conn]
                 (let [s (save name conn "x1" "acct/a/s1" ":x" "clear-x")
                       dcl (declare-route name [":v" ":x"])
                       later (save name conn "x2" "acct/b/s2" ":x" "later-x")
                       obs {:setup s :declare dcl :policy (policy conn) :stored (stored-value conn "x1")
                            :later later :laterStored (stored-value conn "x2") :read (read-outcome name "acct/a/s1" false)}]
                   (report! "addition-holds" obs
                            (not= (subvec dcl 0 2) [409 "ProtectedAttributeHoldsValues"]) holds-rule
                            (= 503 (first (:read obs))) read-rule)))))

(defn addition-history []
  (per-account (fn [name conn]
                 (let [s (save name conn "xh1" "acct/a/s1" ":xh" "clear-xh")
                       r (outcome (offers/send name (retire-frame conn "xh1-retire" "acct/a/s1" "xh1" (head conn))))
                       dcl (declare-route name [":v" ":xh"])
                       obs {:setup s :retire r :declare dcl :policy (policy conn)}]
                   (report! "addition-history" obs
                            (not= r [200 nil]) "the case's setup (a value retracted)"
                            (not= (subvec dcl 0 2) [409 "ProtectedAttributeHoldsValues"]) holds-rule)))))

(defn addition-number []
  (per-account (fn [name conn]
                 (let [s (outcome (offers/send name (frame "xn1" "acct/a/s1" ":xn" "number" 7.0 (head conn))))
                       dcl (declare-route name [":v" ":xn"])
                       obs {:setup s :declare dcl :policy (policy conn)}]
                   (report! "addition-number" obs
                            (not= (subvec dcl 0 2) [409 "ProtectedTypeUnsupported"]) "a number is refused by the type check first")))))

(defn replay-control
  "Not a rule of fix 2: what each shape stores for an attribute already protected (`:y`, added before) and for an
  ordinary one, with no declaration in flight. The `pending` case's replay and delivery are compared with this."
  []
  (per-account (fn [name conn]
                 (let [_ (declare-route name [":v" ":y"])
                       shapes [:plain :derived :replay :delivery]
                       answers (into {} (for [sh shapes a [":y" ":o"]
                                              :let [op (str "rc-" (clojure.core/name sh) (if (= a ":y") "-y" "-o"))]]
                                          [op [(send-full name (shape-input sh name conn op a (str "value-" op))) (stored-value conn op)]]))
                       obs {:policy (policy conn) :shapes answers}]
                   (report! "replay-control" obs)))))

;; ---- a source with the fix ----------------------------------------------------------------------------------------
(defn staged-bound []
  (wide (fn [name conn]
          (let [low (with-redefs-fn {(rc "check-rows-staged") 3} #(staged name conn [":g"]))
                en (enabled? conn)
                full (staged name conn [":g"])
                obs {:lowered low :enabledAfterLowered en :default full :enabled (enabled? conn)}]
            (report! "staged-bound" obs
                     (or (not= low [409 "ProtectionCheckTooLarge"]) en) "past the bound: 409 ProtectionCheckTooLarge, nothing declared"
                     (not= full [200 nil]) "within the bound: declared")))))

(defn staged-race-during []
  (wide (fn [name conn]
          (let [original @(rc "holding-values") saved (atom nil)
                dcl (with-redefs-fn {(rc "holding-values")
                                     (fn [db attrs limit]
                                       (reset! saved (save name conn "g-during" "acct/a/s1" ":g" "during-g"))
                                       (original db attrs limit))}
                      #(staged name conn [":g"]))
                obs {:save @saved :declare dcl :enabled (enabled? conn) :stored (stored-value conn "g-during")
                     :read (read-outcome name "acct/a/s1" false)}]
            (report! "staged-race-during" obs
                     (not= (:save obs) [200 nil]) "the case's setup (the save lands)"
                     (not= dcl [409 "ProtectedScopeNeedsMigration"]) "a save landing during the check refuses the declaration"
                     (:enabled obs) "nothing declared"
                     (not= 200 (first (:read obs))) "the value stays readable")))))

(defn hold-check
  "Runs (f name conn entered release) with the history check held at its start until `release` (30 s at most)."
  [name conn f]
  (let [original @(rc "holding-values") entered (promise) release (promise) first-call (atom true)]
    (with-redefs-fn {(rc "holding-values")
                     (fn [db attrs limit]
                       (when (compare-and-set! first-call true false) (deliver entered true) (deref release 30000 nil))
                       (original db attrs limit))}
      #(f entered release))))

(defn pending []
  (per-account (fn [name conn]
                 (hold-check name conn
                   (fn [entered release]
                     (let [dcl (future (declare-route name [":v" ":y"]))
                           held (deref entered 10000 false)
                           during-policy (policy conn)
                           plain (send-full name (shape-input :plain name conn "y-plain" ":y" "plain-y"))
                           derived (send-full name (shape-input :derived name conn "y-derived" ":y" "derived-y"))
                           replay (future (send-full name (shape-input :replay name conn "y-replay" ":y" "replay-y")))
                           delivery (future (send-full name (shape-input :delivery name conn "y-delivery" ":y" "delivery-y")))
                           other (save name conn "c1" "acct/a/c1" ":c" "other")
                           read (read-outcome name "acct/a/seed" false)
                           _ (Thread/sleep 500)
                           waiting {:replay (not (realized? replay)) :delivery (not (realized? delivery))}
                           _ (deliver release true)
                           answer (deref dcl 30000 [0])
                           after (save name conn "y-after" "acct/a/s9" ":y" "after-y")
                           ;; both answers before anything is read back (a map literal of more than eight entries is
                           ;; evaluated in hash order, so a deref inside it may come after the reads)
                           replayed (deref replay 30000 [0]) delivered (deref delivery 30000 [0])
                           obs {:held held :policyDuring during-policy :plain plain :derived derived :other other :read read
                                :waitingWhileHeld waiting :replay replayed :delivery delivered
                                :declare answer :policy (policy conn) :after after
                                :stored (into {} (for [id ["y-plain" "y-derived" "y-replay" "y-delivery" "y-after"]] [id (stored-value conn id)]))}]
                       (report! "pending" obs
                                (not= (get-in obs [:policyDuring "pending"]) [":y"]) "the attribute is pending while checked"
                                (not= (subvec plain 0 2) [409 "ProtectedAttributePending"]) "a plain save of a pending attribute: 409 ProtectedAttributePending"
                                (not= "1" (get plain 2)) "the refusal carries Retry-After"
                                (not= (subvec derived 0 2) [409 "ProtectedAttributePending"]) "a derived save of a pending attribute: 409 ProtectedAttributePending"
                                (not= other [200 nil]) "a save of another attribute is served"
                                (not= 200 (first read)) "reads are served"
                                (not= answer [200 nil [":y"]]) "the declaration adds the attribute"
                                (some #(str/starts-with? % "clear:") (vals (:stored obs))) "no value of the attribute is stored in clear"
                                (not (and (:replay waiting) (:delivery waiting))) "the import replay and the delivery wait for the database's lock"
                                (not (and (= [200 nil nil] replayed) (= [200 nil nil] delivered)
                                          (= "sealed" (get-in obs [:stored "y-replay"])) (= "sealed" (get-in obs [:stored "y-delivery"]))))
                                "then they are stored, sealed"
                                (not= "sealed" (get-in obs [:stored "y-after"])) "after the addition its saves are sealed")))))))

(defn race-before []
  (per-account (fn [name conn]
                 (let [v (rc "pending-add!") original @v saved (atom nil)
                       dcl (with-redefs-fn {v (fn [c db p attrs]
                                                (reset! saved @(future (save name conn "z1" "acct/a/s1" ":z" "early-z")))
                                                (original c db p attrs))}
                             #(declare-route name [":v" ":z"]))
                       obs {:save @saved :declare dcl :policy (policy conn) :stored (stored-value conn "z1")
                            :read (read-outcome name "acct/a/s1" false)}]
                   (report! "race-before" obs
                            (not= @saved [200 nil]) "the case's setup (the save lands before the first compare-and-set)"
                            (not= (subvec dcl 0 2) [409 "ProtectedAttributeHoldsValues"]) "the check sees the value: refused"
                            (some #{":z"} (get-in obs [:policy "attributes"])) "the attribute is not added"
                            (seq (get-in obs [:policy "pending"])) "nothing is left pending")))))

(defn crash [attr holds?]
  (per-account (fn [name conn]
                 (let [setup (when holds? (save name conn (str attr "-0") "acct/a/s0" attr "clear-k"))
                       original @(rc "holding-values") first-call (atom true)
                       stop (with-redefs-fn {(rc "holding-values")
                                             (fn [db attrs limit]
                                               (if (compare-and-set! first-call true false)
                                                 (throw (RuntimeException. "the gateway stops here (test)"))
                                                 (original db attrs limit)))}
                              #(declare-route name [":v" attr]))
                       left (policy conn)
                       during (send-full name (shape-input :plain name conn (str attr "-1") attr "while-pending"))
                       other (save name conn "c1" "acct/a/c1" ":c" "other")
                       next-decl (declare-route name [":v"])
                       after-policy (policy conn)
                       after (save name conn (str attr "-2") "acct/a/s2" attr "after")
                       obs {:setup setup :stopped stop :policyLeft left :during during :other other :next next-decl
                            :policy after-policy :after after :stored (stored-value conn (str attr "-2"))}
                       case (if holds? "crash-holds" "crash")]
                   (report! case obs
                            (not= (get left "pending") [attr]) "a stop after the first compare-and-set leaves the attribute pending"
                            (not= (subvec during 0 2) [409 "ProtectedAttributePending"]) "its saves wait (409) while pending"
                            (not= other [200 nil]) "other saves are served"
                            (not= (subvec next-decl 0 2) [200 nil]) "the next declaration is served"
                            (seq (get after-policy "pending")) "the next declaration finishes the pending attribute"
                            (if holds?
                              (some #{attr} (get after-policy "attributes"))
                              (not (some #{attr} (get after-policy "attributes"))))
                            (if holds? "an attribute holding a value is dropped, never added" "a clean pending attribute is added")
                            (not= (:stored obs) (if holds? "clear:after" "sealed"))
                            (if holds? "the dropped attribute is unprotected" "the added attribute's saves are sealed"))))))

(defn concurrent [attr holds?]
  (per-account (fn [name conn]
                 (let [setup (when holds? (save name conn (str attr "-0") "acct/a/s0" attr "clear-w"))]
                   (hold-check name conn
                     (fn [entered release]
                       (let [a (future (declare-route name [":v" attr]))
                             held (deref entered 10000 false)
                             b (future (declare-route name [":v" attr]))
                             _ (Thread/sleep 1000)
                             b-waited (not (realized? b))
                             _ (deliver release true)
                             ra (deref a 30000 [0]) rb (deref b 30000 [0])
                             p (policy conn)
                             obs {:setup setup :held held :secondWaited b-waited :first ra :second rb :policy p}
                             case (if holds? "concurrent-holds" "concurrent")]
                         (report! case obs
                                  (not b-waited) "the second declaration waits for the first (the removal lock)"
                                  (if holds?
                                    (not (and (= (subvec ra 0 2) [409 "ProtectedAttributeHoldsValues"]) (= (subvec rb 0 2) [409 "ProtectedAttributeHoldsValues"])))
                                    (not (= #{[200 nil [attr]] [200 nil []]} #{ra rb})))
                                  (if holds? "both are refused" "one adds the attribute, the other finds it added")
                                  (not= (count (filter #{attr} (get p "attributes"))) (if holds? 0 1)) "the attribute is listed once, or not at all"
                                  (seq (get p "pending")) "nothing is left pending"))))))))

(defn addition-bound []
  (per-account (fn [name conn]
                 (let [dcl (with-redefs-fn {(rc "check-rows") 3} #(declare-route name [":v" ":b"]))
                       p (policy conn)
                       later (save name conn "b1" "acct/a/s1" ":b" "later-b")
                       obs {:declare dcl :policy p :later later :stored (stored-value conn "b1")}]
                   (report! "addition-bound" obs
                            (not= (subvec dcl 0 2) [409 "ProtectionCheckTooLarge"]) "past the bound: 409 ProtectionCheckTooLarge"
                            (some #{":b"} (get p "attributes")) "nothing added"
                            (seq (get p "pending")) "nothing is left pending"
                            (not= later [200 nil]) "its saves are served afterwards (unprotected)")))))

(defn decode-costs
  "Over every row datom of `db`'s history: the time to walk them, to decode every assertion fully (`slim/row-columns`),
  and to read column 3 as the check does (`removal-commit/row-attribute`); and whether the two agree on every
  assertion."
  [db]
  (let [attr-of @(rc "row-attribute")
        walk (fn [f] (let [t0 (System/nanoTime)
                           r (reduce (fn [acc x] (if (:added x) (f acc (:v x)) acc)) [0 0]
                                     (d/datoms (d/history db) :aevt :triplex.entity/row))]
                       [r (/ (- (System/nanoTime) t0) 1.0e6)]))
        [[n] walk-ms] (walk (fn [[n m] _] [(inc n) m]))
        [_ full-ms] (walk (fn [[n m] v] [(inc n) (+ m (count (str (nth (triplex.gateway.slim/row-columns v) 3 nil))))]))
        [_ check-ms] (walk (fn [[n m] v] [(inc n) (+ m (count (str (attr-of v))))]))
        disagree (count (filter (fn [x] (and (:added x) (not= (attr-of (:v x)) (nth (triplex.gateway.slim/row-columns (:v x)) 3 nil))))
                                (d/datoms (d/history db) :aevt :triplex.entity/row)))]
    {:assertions n :walkMs walk-ms :fullDecodeMs full-ms :rowAttributeMs check-ms :disagree disagree}))

(defn measure []
  (wide (fn [name conn]
          (let [subjects (or (some-> (System/getenv "ERA10_SUBJECTS") Long/parseLong) 2000)
                facts (or (some-> (System/getenv "ERA10_FACTS") Long/parseLong) 40)
                started (System/nanoTime)
                outcomes (frequencies
                           (for [s (range subjects)]
                             (let [owner (format "acct/m%02d/subject-%06d" (mod s 50) s)
                                   fs (cond-> (vec (for [k (range facts)] [(str ":form/field-" k) (str "value " s "-" k " " (UUID/randomUUID))]))
                                        ;; an attribute whose text needs JSON escapes, for the reader's exactness check
                                        (zero? s) (conj [":form/odd \"quoted\" \u00e9\\" "odd"]))]
                               (outcome (offers/send name (bulk-frame (format "m%06d" s) owner fs))))))
                load-ms (/ (- (System/nanoTime) started) 1.0e6)
                db (d/db conn)
                f @(rc "holding-values")
                runs (vec (for [_ (range 5)] (select-keys (f db [":never"] Long/MAX_VALUE) [:rows :ms])))
                ;; the save-time catalog's per-save cost (the page's B'): one catalog lookup per distinct attribute of a
                ;; save, 160 attributes, 1,000 saves, on the peer
                lookups (when (d/entid db :triplex.attr/key)
                          (let [attrs (mapv #(str ":form/field-" %) (range 160))
                                t0 (System/nanoTime)
                                found (reduce (fn [n _] (+ n (count (keep #(d/entid db [:triplex.attr/key %]) attrs)))) 0 (range 1000))]
                            {:lookups 160000 :found found :ms (/ (- (System/nanoTime) t0) 1.0e6)}))]
            (println "ERA10_MEASURE" (json/write-str {:setting setting :subjects subjects :facts facts :saves outcomes
                                                      :loadMs load-ms :runs runs :catalogLookups lookups
                                                      :decodeCosts (vec (for [_ (range 3)] (decode-costs db)))
                                                      :rowsPerSecond (mapv #(/ (:rows %) (/ (:ms %) 1000.0)) runs)}))
            (when-not (= {[200 nil] subjects} outcomes) (violation! {:setting setting :case "measure" :rule "the bulk load" :saves outcomes}))))))

(defn run-case [k f]
  (try (f) (catch Throwable t (violation! {:setting setting :case k :rule "the case ran" :thrown (str t)}))))

(defn main []
  (println "ERA10_SETTINGS" (json/write-str {:setting setting :subjectSave subject/enabled :groupCommit group/enabled :fixed fixed?}))
  (doseq [[k f] [["staged-holds" staged-holds] ["staged-history" staged-history] ["staged-clean" staged-clean]
                 ["staged-race-after" staged-race-after] ["addition-holds" addition-holds]
                 ["addition-history" addition-history] ["addition-number" addition-number] ["replay-control" replay-control]]]
    (run-case k f))
  (if fixed?
    (do (doseq [[k f] [["staged-bound" staged-bound] ["staged-race-during" staged-race-during] ["pending" pending]
                       ["race-before" race-before] ["crash" #(crash ":k" false)] ["crash-holds" #(crash ":k2" true)]
                       ["concurrent" #(concurrent ":w" false)] ["concurrent-holds" #(concurrent ":w2" true)]
                       ["addition-bound" addition-bound]]]
          (run-case k f))
        (when measure? (run-case "measure" measure)))
    (println "ERA10_DECL" (json/write-str {:setting setting :case "protocol" :na "this source has no check"})))
  (println "ERA10_DECL_SUMMARY" (json/write-str {:setting setting :fixed fixed? :violations @violations}))
  (shutdown-agents)
  (System/exit 0))

(main)
