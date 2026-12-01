;; [DX-ERA10, the lock design review's finding 5] A per-account policy addition against a save planned before it and
;; committed after it. Loaded after wfix1/regression.clj and b2-keys/paired.clj; runs on any gateway source (the
;; regression helpers only), in one JVM whose writer and group-commit settings era10/addition.sh chooses, always with
;; TX2_REMOVAL_PER_ACCOUNT=1 and the shared (PostgreSQL) key store, so a sealed database's plain saves take the unlocked
;; path. For each save shape (a plain save, a derived write whose ticket names its account, an import replay, a
;; delivery naming its own database) on a fresh sealed database moved per account:
;;   CONTROL  the shape alone, writing an attribute nobody adds: it must be stored (the shape is valid);
;;   RACE     the shape's transaction held after it was planned (storage/submit!), the shape's attribute added to the
;;            policy meanwhile (POST v2/protection with one more attribute), then the transaction submitted. A shape that
;;            holds the database's lock today keeps it until its request gives up (the 5 s wait), as a late transaction
;;            does. Printed: the request's answer, the addition's, whether the late transaction committed, and whether
;;            the attribute's value is now stored in clear. Stored in clear is the fault (ERA10_VIOLATION).
;;   TYPE     the plain shape with a number, raced the same way, then a string save of the attribute by another account:
;;            the addition's string-only check overtaken.
;; Prints ERA10_ADD, ERA10_VIOLATION and ERA10_ADD_SUMMARY.
(ns era10-addition
  (:require [clojure.data.json :as json] [clojure.string :as str] [datomic.api :as d]
            [triplex.gateway.main :as main] [triplex.gateway.storage :as storage] [triplex.gateway.selftest :as selftest]
            [triplex.gateway.lean :as lean] [triplex.gateway.subject-save :as subject] [triplex.gateway.group :as group]
            [wfix1-regression :as offers])
  (:import [java.util UUID]))

(def setting (or (System/getenv "ERA10_SETTING") "unnamed"))
(def violations (atom 0))
(defn violation! [m] (swap! violations inc) (println "ERA10_VIOLATION" (json/write-str m)))
(defn outcome [r] [(:status r) (get-in r [:body "code"])])

(defn- row* [id e attr type val tx & [etype]]
  (cond-> {:id id :entity_id e :entity_type etype :attribute attr :value_type type
           :value_string (when (= type "string") val)
           :valid_from 0.0 :recorded_at 1000.0 :recorded_position 1 :schema_version 1 :tx_id tx}
    (= type "number") (assoc :value_number val)))
(defn frame
  "One commit of one save (b2-keys/paired.clj's save-frame, with the value's type): `attr` of `owner` set to `value`."
  [command owner attr type value position]
  (let [tx (str "_tx/" command)
        fact (row* command owner attr type value tx)
        j (fn [suffix a] (row* (str command "/" suffix) tx a "string" nil tx "_Transaction"))
        change (json/write-str {"op" "assert" "tripleId" command "entityId" owner "attribute" attr
                                "value" {"type" type "value" value} "validFrom" 0.0 "recordedAt" 1000.0 "assertionTxId" tx})
        journal [(assoc (j "p" ":_tx/position") :value_type "number" :value_number 1.0)
                 (assoc (j "t" ":_tx/instant") :value_type "datetime" :value_datetime 1000.0)
                 (assoc (j "owner" ":_tx/changed-entity") :value_string owner)
                 (assoc (j "cmd" ":_tx/command-id") :value_string command)
                 (assoc (j "assert" ":_tx/change") :value_type "json" :value_json change)]
        fresh (conj journal fact)]
    (selftest/row-input
      (cond-> {"span" 1 "position" 1 "scopeWide" false "entities" [owner] "operationId" command
               "rows" (mapv storage/wire-row fresh) "newIds" (mapv :id fresh) "live" []
               "claims" [{"commandId" command "txId" tx "timestamp" 1000.0}]}
        position (assoc "sourceK" position)))))

(defn head [conn] (storage/head-position (d/db conn)))
(defn ticket [name] (get-in (offers/route name "v2" "erasure-frontier" nil) [:body "seq"]))
(defn shape-input [shape name conn op attr type value]
  (let [base (fn [owner] (frame op owner attr type value (head conn)))]
    (case shape
      :plain (base (str "acct/a/" op))
      :derived (assoc (frame op (str "notice:v1:" op) attr type value nil) "erasureSeq" (ticket name) "erasureAccounts" ["a"])
      :replay (assoc (frame op (str "acct/a/" op) attr type value nil) "erasureReplay" true "erasureSeq" (ticket name))
      :delivery (assoc (frame op (str "acct/a/" op) attr type value nil) "erasureSourceDatabase" name "erasureSeq" (ticket name)))))

(defn stored-value
  "What the database holds for assertion `id`: absent, sealed (a token) or the clear value."
  [conn id]
  (if-let [datom (lean/by-id (d/db conn) id)]
    (let [v (lean/decode (:v datom))
          s (or (:value_string v) (some-> (:value_number v) str))]
      (if (and (string? s) (str/starts-with? s "triplex-sealed-v1/")) "sealed" (str "clear:" s)))
    "absent"))

(defn in-scope [f]
  (offers/in-scope
    (fn [name conn]
      (let [d (offers/route name "v2" "protection" {"attributes" [":v"] "sealed" true})
            m (offers/route name "v2" "removal-per-account" {})]
        (when-not (and (= 200 (:status d)) (= 200 (:status m)) (get-in m [:body "perAccount"]))
          (throw (ex-info "setup failed" {:declare (outcome d) :move (outcome m)})))
        (offers/send name (frame "seed" "acct/a/seed" ":v" "string" "seed-value" nil))
        (f name conn)))))

(defn race
  "The shape's save planned, its transaction held, `attr` added meanwhile, then the transaction submitted."
  [name conn shape op attr type value]
  (let [submit storage/submit! entered (promise) release (promise) landed (promise)
        input (shape-input shape name conn op attr type value)]
    (with-redefs [storage/submit! (fn [& args]
                                    (if (= op (get (nth args 2) "operationId"))
                                      (do (deliver entered true)
                                          (future (deref release 30000 nil)
                                                  (try (let [r @(apply submit args)] (deliver landed "committed") r)
                                                       (catch Throwable e (deliver landed (str (.getMessage e) " " (some-> e .getCause .getMessage)))
                                                         (throw e)))))
                                      (apply submit args)))]
      (let [request (future (offers/send name input))
            held (deref entered 10000 false)
            have (get-in (offers/route name "v2" "erasure-frontier" nil) [:body "protected"])
            addition (future (offers/route name "v2" "protection" {"attributes" [":v" attr] "sealed" true}))
            added (deref addition 30000 {:status 0})
            _ (deliver release true)
            answer (deref request 30000 {:status 0})
            late (deref landed 30000 "never submitted")]
        {:held held :answer (outcome answer) :addition (outcome added)
         :late (if (= late "committed") late (or (re-find #"TRIPLEX_[A-Z_]+[ a-z-]*|cas-failed|Compare failed" late) late))
         :stored (stored-value conn op) :protectedBefore have}))))

(defn one-shape [shape]
  (in-scope
    (fn [name conn]
      (let [ctl-op (str "ctl-" (clojure.core/name shape)) op (str "race-" (clojure.core/name shape))
            control (outcome (offers/send name (shape-input shape name conn ctl-op ":c" "string" "control")))
            r (race name conn shape op (str ":w-" (clojure.core/name shape)) "string" (str "clear-" (clojure.core/name shape)))
            obs (merge {:setting setting :shape shape :control control} r)]
        (println "ERA10_ADD" (json/write-str obs))
        (when (str/starts-with? (:stored r) "clear:")
          (violation! (assoc obs :rule "an added attribute's value is never stored in clear by a save planned before the addition")))))))

(defn type-case []
  (in-scope
    (fn [name conn]
      (let [r (race name conn :plain "race-number" ":wn" "number" 7.0)
            later-a (outcome (offers/send name (frame "later-a" "acct/a/later" ":wn" "string" "later" (head conn))))
            later-b (outcome (offers/send name (frame "later-b" "acct/b/later" ":wn" "string" "later" (head conn))))
            obs (merge {:setting setting :shape "type"} r {:laterA later-a :laterB later-b})]
        (println "ERA10_ADD" (json/write-str obs))
        (when (str/starts-with? (:stored r) "clear:")
          (violation! (assoc obs :rule "a number is never stored in an added attribute by a save planned before the addition")))))))

(defn main []
  (println "ERA10_SETTINGS" (json/write-str {:setting setting :subjectSave subject/enabled :groupCommit group/enabled}))
  (doseq [shape [:plain :derived :replay :delivery]]
    (try (one-shape shape)
         (catch Throwable t (violation! {:setting setting :shape shape :rule "the case ran" :thrown (str t)}))))
  (try (type-case) (catch Throwable t (violation! {:setting setting :shape "type" :rule "the case ran" :thrown (str t)})))
  (println "ERA10_ADD_SUMMARY" (json/write-str {:setting setting :violations @violations}))
  (shutdown-agents)
  (System/exit 0))

(main)
