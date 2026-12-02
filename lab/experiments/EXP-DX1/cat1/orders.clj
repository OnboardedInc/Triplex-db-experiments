(ns catalogue-orders
  (:require [catalogue-admission :as http]
            [catalogue-writers :as writers]
            [clojure.data.json :as json]
            [clojure.edn :as edn]
            [clojure.java.io :as io]
            [clojure.string :as str]
            [datomic.api :as d]
            [triplex.gateway.attribute-catalogue :as catalogue]
            [triplex.gateway.envelope :as envelope]
            [triplex.gateway.erase :as erase]
            [triplex.gateway.lean :as lean]
            [triplex.gateway.main :as main]
            [triplex.gateway.privacy :as privacy]
            [triplex.gateway.removal-commit :as removal]
            [triplex.gateway.removal-scope :as removal-scope]
            [triplex.gateway.scope :as scope]
            [triplex.gateway.selftest :as frame]
            [triplex.gateway.storage :as storage]
            [wfix1-regression :as fixture])
  (:import [java.io ByteArrayInputStream]
           [java.nio.charset StandardCharsets]))

(def phase (System/getenv "DX_CAT2_ORDERS_PHASE"))
(def owner "acct/a/person")
(def initial [":sealed"])
(def held (io/file "/run" (str "catalogue-orders-" phase ".edn")))

(defn- get-within [f label]
  (let [deadline (+ (System/nanoTime) (* 25 1000000000))]
    (loop []
      (if-let [result (f)] result
        (do (assert (< (System/nanoTime) deadline) (str "Timed out: " label))
            (Thread/sleep 40)
            (recur))))))

(defn- finished [future label]
  (let [result (deref future 30000 ::timeout)]
    (assert (not= ::timeout result) (str "Timed out: " label))
    result))

(defn- declaration [attrs] {"attributes" attrs "sealed" true})

(defn- new-scope! [label admitted?]
  (let [scope (http/scope (str "orders-" label))
        name (if admitted?
               (get (http/ok "open new scope" (http/post 8080 "/v1/db/create" {"scope" scope "layout" "lean"})) "db")
               (:db (with-redefs [privacy/catalogue-enabled? false] (main/create-scope! nil scope "lean"))))
        conn (http/connect name)]
    (if admitted?
      (do (http/ok "initial declaration" (http/post 8080 (http/route name "protection") (declaration initial)))
          (http/ok "move per account" (http/post 8080 (http/route name "removal-per-account") {})))
      (with-redefs [privacy/catalogue-enabled? false]
        (erase/declare! name conn (erase/sync! conn) (declaration initial))
        (removal-scope/per-account! name conn {})
        (removal/adopt-policy! name conn (erase/sync! conn))))
    (let [db (erase/sync! conn)]
      (http/expect "native initial policy" initial (get (removal/stored-policy db) "attributes"))
      (http/expect "independent lifetime" admitted? (boolean (catalogue/ready name db))))
    [name conn]))

(defn- declare-on [port name attrs]
  (http/post port (http/route name "protection") (declaration attrs)))

(defn- local-declare [name attrs]
  (let [bytes (.getBytes (json/write-str (declaration attrs)) StandardCharsets/UTF_8)
        answer (main/handler {:uri (http/route name "protection") :request-method :post
                              :headers {} :body (ByteArrayInputStream. bytes)})]
    [(:status answer) (json/read-str (:body answer))]))

(defn- numeric-save [id attr]
  (let [input (writers/write-one id owner attr)
        row (storage/decode-row (peek (get input "rows")))
        numeric (-> row (dissoc :value_string) (assoc :value_type "number" :value_number 42.0))]
    (frame/row-input (assoc (dissoc input "rowTexts") "rows" (conj (pop (get input "rows")) (storage/wire-row numeric))))))

(defn- policy-history [db]
  (let [history (d/history db)]
    (mapv (fn [datom] [(:tx datom) (json/read-str (:v datom))])
          (sort-by :tx (filter :added (d/datoms history :eavt (scope/entity db) :triplex.scope/protection-policy))))))

(defn- stored-copy [name]
  (some-> (privacy/record-text name "head.json") json/read-str))

(defn- terminal! [name conn before attributes]
  (let [state (http/state conn)
        policy (:policy state)
        authority (stored-copy name)
        prior (:policy before)
        newly-added (remove (set (get prior "attributes")) attributes)
        expected (cond-> prior
                   (seq newly-added) (assoc "attributes" attributes "added" (into (vec (get prior "added")) newly-added)))]
    (http/expect "every row byte and logical head preserved" (dissoc before :policy) (dissoc state :policy))
    (http/expect "all-and-only requested fields added and pending cleared" expected policy)
    (http/expect "authority copy attributes" attributes (get authority "attributes"))
    (http/expect "authority copy seal" [name true] ((juxt #(get % "database") #(get % "sealed")) authority))))

(defn- pending! [name db attrs]
  (let [policy (removal/stored-policy db)
        batch (get policy "pendingBatch")]
    (http/expect "pending flat fields" attrs (get policy "pending"))
    (http/expect "pending batch belongs to this generation and request"
                 [(str (:generation (catalogue/ready name db))) attrs]
                 [(get batch "generation") (get batch "fields")])
    (assert (seq (get batch "id")))
    batch))

(defn- clear-first! []
  (let [[name conn] (new-scope! "clear-first" true)
        _ (writers/accepted! 8080 name (writers/write-one "clear-first" owner ":before"))
        before (http/state conn)
        clear (lean/by-id (erase/sync! conn) "clear-first")
        count-before (count (policy-history (erase/sync! conn)))]
    (http/expect "earlier stored value is ordinary" "value" (:value_string (lean/decode (:v clear))))
    (http/expect "earlier clear value refuses the whole declaration" [409 "ProtectedAttributeHoldsValues"]
                 (http/outcome (declare-on 8082 name [":empty" ":before"])))
    (let [[[t first-policy] [finish-t _] :as decisions] (subvec (policy-history (erase/sync! conn)) count-before)]
      (http/expect "begin and finish only" 2 (count decisions))
      (assert (< (:tx clear) t finish-t))
      (http/expect "whole mixed batch frozen" [":empty" ":before"] (get-in first-policy ["pendingBatch" "fields"])))
    (terminal! name conn before initial)
    (writers/accepted! 8082 name (numeric-save "number-first" ":number"))
    (let [before (http/state conn)]
      (http/expect "earlier non-string gets the same refusal" [409 "ProtectedAttributeHoldsValues"]
                   (http/outcome (declare-on 8080 name [":number"])))
      (terminal! name conn before initial))
    (let [retirement (fixture/save "retire-earlier" owner nil "clear-first")]
      (writers/accepted! 8080 name retirement)
      (let [before (http/state conn)]
        (http/expect "retired field still refuses" [409 "ProtectedAttributeHoldsValues"]
                     (http/outcome (declare-on 8082 name [":before"])))
        (terminal! name conn before initial)))
    (println "DX-CAT2 orders: clear-first, mixed, non-string and retired refusals matched")))

(defn- pending-first! []
  (let [[name conn] (new-scope! "pending-first" true)
        input (writers/write-one "held-old-plan" owner ":pending-first")
        before (http/state conn)
        counter (removal-scope/native-account-seq (erase/sync! conn) removal-scope/policy-account)
        saver (future (writers/send! 8082 name input))
        _ (get-within (fn [] (when (.isFile held) (edn/read-string (slurp held)))) "held save")
        began (promise)
        resume (promise)
        original @#'removal/pending-add!
        declaring (future
                    (with-redefs-fn {#'removal/pending-add! (fn [& args]
                                                             (let [db (apply original args)]
                                                               (deliver began db)
                                                               (assert (deref resume 24000 false) "Finish not released")
                                                               db))
                                     #'removal/non-string-value (fn [& _] (throw (ex-info "Enabled route performed a type scan" {})))
                                     #'removal/non-string-value-since (fn [& _] (throw (ex-info "Enabled route performed a second type scan" {})))}
                      (fn [] (local-declare name [":pending-first"]))))]
    (try
      (let [db (get-within (fn []
                             (or (deref began 0 nil)
                                 (when (realized? declaring)
                                   (throw (ex-info "Declaration returned before making a pending batch"
                                                   {:outcome (http/outcome @declaring)}))))) "pending cut")]
        (pending! name db [":pending-first"])
        (http/expect "native policy counter advanced" (inc counter) (removal-scope/native-account-seq db removal-scope/policy-account))
        (assert (< (:t (edn/read-string (slurp held))) (d/basis-t db)))
        (spit (str held ".release") "release")
        (http/expect "the old plan failed its native fence" [409 "CasConflict"] (http/outcome (finished saver "old save")))
        (let [answer (http/post-response 8082 (http/route name "transact") input)]
          (http/expect "the retry waited while pending" [409 "ProtectedAttributePending"]
                       (http/outcome [(.statusCode answer) (json/read-str (.body answer))]))
          (http/expect "the retry carried the existing delay" "1" (.orElse (.firstValue (.headers answer) "Retry-After") nil)))
        (http/expect "neither save stored a row" (:history before) (:history (http/state conn))))
      (finally (deliver resume true)))
    (http/expect "clean declaration completed" [":pending-first"]
                 (get (http/ok "finish" (finished declaring "declaration")) "added"))
    (terminal! name conn before (conj initial ":pending-first"))
    (http/expect "unsupported new protected value" [400 "ProtectedTypeUnsupported"]
                 (http/outcome (writers/send! 8082 name (numeric-save "protect-number" ":pending-first"))))
    (writers/accepted! 8082 name (writers/write-one "sealed-after" owner ":pending-first"))
    (let [db (erase/sync! conn)
          raw (:v (lean/by-id db "sealed-after"))]
      (http/expect "fresh save was sealed" "triplex-sealed-v1/sealed-after" (:value_string (lean/decode raw)))
      (assert (not (str/includes? raw "\"value\""))))
    (println "DX-CAT2 orders: pending-first fence, delayed refusal and sealed fresh save matched")))

(defn- abort-peer! []
  (let [pid (parse-long (str/trim (slurp "/run/catalogue-second.pid")))
        peer (.orElse (java.lang.ProcessHandle/of pid) nil)
        line (when peer (.orElse (.commandLine (.info peer)) ""))]
    (assert (and (> pid 1) peer (.isAlive peer) (str/includes? line "/run/catalogue-orders-peer.clj")
                 (str/ends-with? line "8082") (.destroyForcibly peer)))
    (get-within (fn [] (when-not (.isAlive peer) true)) "stopped peer")))

(defn- recovery! []
  (let [[name conn] (new-scope! phase true)
        attrs [(str ":" phase) ":second-member"]
        _ (writers/accepted! 8080 name (writers/write-one "preserved" owner ":unchanged"))
        _ (when (= phase "stop-mixed") (writers/accepted! 8080 name (writers/write-one "stored-mixed" owner ":second-member")))
        before (http/state conn)
        before-policies (count (policy-history (erase/sync! conn)))
        pending? (not= phase "stop-copy")
        wanted (if (= phase "stop-mixed") initial (into initial attrs))
        requester (future (try (declare-on 8082 name attrs) (catch java.io.IOException _ ::lost-reply)))
        witness (get-within (fn [] (when (.isFile held) (edn/read-string (slurp held)))) "stopped declaration boundary")
        cut (erase/sync! conn)]
    (http/expect "observer saw the producer's exact durable policy" (removal/stored-policy cut)
                 (removal/stored-policy (d/as-of cut (:t witness))))
    (if pending?
      (http/expect "peer is still between the two commits" (:batch witness) (pending! name cut attrs))
      (http/expect "peer has finished natively" (assoc (:policy witness) "attributes" wanted) (removal/stored-policy cut)))
    (http/expect "authority before recovery" initial (get (stored-copy name) "attributes"))
    (abort-peer!)
    ;; [DX-CAT2] Why: poll native data and the authority only after stopping the caller's gateway.
    ;; Rejected: another declaration driving recovery and hiding a stopped worker.
    (get-within (fn []
                  (let [policy (removal/stored-policy (d/db conn))]
                    (when (and (= wanted (get policy "attributes") (get (stored-copy name) "attributes"))
                               (not (contains? policy "pending")) (not (contains? policy "pendingBatch")))
                      true))) "worker recovery without a later request")
    (http/expect "caller did not receive a reply" ::lost-reply (finished requester "lost declaration reply"))
    (terminal! name conn before wanted)
    (http/expect "recovery never reapplies a completed policy" (+ before-policies 2) (count (policy-history (erase/sync! conn))))
    (println "DX-CAT2 orders: worker recovered" phase "with unchanged row bytes")))

(defn- startup! []
  (let [name (:db (main/create-scope! nil (http/scope "orders-startup") "lean"))
        conn (http/connect name)
        attrs [":startup-one" ":startup-two"]]
    (erase/declare! name conn (erase/sync! conn) (declaration initial))
    (removal-scope/per-account! name conn {})
    (removal/adopt-policy! name conn (erase/sync! conn))
    (let [before (http/state conn)
          original @#'removal/pending-add!
          result (try
                   (with-redefs-fn {#'removal/pending-add! (fn [& args]
                                                            (apply original args)
                                                            (throw (ex-info "Stop after the first comparison" {:test-stop true})))}
                     (fn [] (removal/protect! name conn (declaration attrs))))
                   (catch clojure.lang.ExceptionInfo e (:test-stop (ex-data e))))]
      (http/expect "producer did stop at the fixture boundary" true result)
      (pending! name (erase/sync! conn) attrs)
      (http/expect "startup case has no maintenance worker" false (realized? envelope/shred-worker))
      (main/removal-start-check! (fn [] [name]))
      (terminal! name conn before (into initial attrs))
      (println "DX-CAT2 orders: startup recovered the batch without a worker or later request"))))

(main/load-answer-path!)
(when (= "postgres" (System/getenv "DX_CAT2_ORDERS_AUTHORITY"))
  (http/expect "real PostgreSQL authority configured" true (envelope/shared?))
  (println "DX-CAT2 orders: PostgreSQL authority enabled in the native observer"))
(case phase
  "orders" (do (clear-first!)
      (pending-first!)
      (let [[name conn] (new-scope! "unenrolled" false)
            before (http/state conn)
            history (policy-history (erase/sync! conn))]
        (http/expect "unenrolled declaration" http/not-ready (http/outcome (declare-on 8080 name [":new"])))
        (http/expect "unenrolled policy and rows" before (http/state conn))
        (http/expect "unenrolled scope never marked pending" history (policy-history (erase/sync! conn))))
      (println "DX-CAT2 orders: no pending policy on an unadmitted scope"))
  ("stop-clean" "stop-mixed" "stop-copy") (recovery!)
  "startup" (startup!)
  (throw (ex-info "Unknown orders phase" {})))
(shutdown-agents)
(System/exit 0)
