(ns lr1r-common
  "[DX-LR1R] Helpers for the review's cases: real HTTP to a gateway on 127.0.0.1, waiting for a port, unloading a
  namespace (as a fresh process has it), and the state of every lazily resolved symbol."
  (:require [clojure.data.json :as json] [clojure.edn :as edn] [clojure.java.io :as io]))

(defn- lazy-lookup-sites [file]
  (for [[_ arg] (re-seq #"\(requiring-resolve\s+([^\s)]+)" (slurp file))]
    (cond
      (re-matches #"'[^/\s]+/[^\s()]+" arg) (symbol (subs arg 1))
      ;; The one indirect lookup is inside account-claims' install loop.
      (and (= "account_claims.clj" (.getName file)) (= "sym" arg)) nil
      :else (throw (ex-info "Declare the targets of the new requiring-resolve form" {:file (.getName file) :arg arg})))))

(def lazy-syms
  ;; [DX-LR2] Why: a newly introduced lazy call must be checked at accept. Rejected: a fixed list that misses new vars.
  (let [source (io/file "/opt/gateway/src/triplex/gateway")
        files (filter #(re-find #"(?<!_test)\.clj$" (.getName %)) (file-seq source))
        sites (into (sorted-set) (comp (mapcat lazy-lookup-sites) (remove nil?)) files)
        claims (slurp (io/file source "account_claims.clj"))
        install-sites (some-> (re-find #"(?s)\(def install-sites\s+\"[^\"]*\"\s+'(\[[^\]]+\])" claims)
                              second edn/read-string)]
    (assert (seq sites) "No lazy lookup sites found in the gateway source")
    (assert (and (seq install-sites) (every? qualified-symbol? install-sites)) "Missing account install targets")
    ;; Layout replay's only caller is its one lab-only worker.
    (disj (into sites install-sites) 'triplex.gateway.layout-replay/run!)))

(defn sym-state [s]
  (let [n (symbol (namespace s))]
    (cond (not (contains? (loaded-libs) n)) (if (find-ns n) :mid-load :not-loaded)
          :else (if-let [v (resolve s)] (if (.isBound ^clojure.lang.Var v) :bound :UNBOUND) :MISSING))))

(defn unbound-at-accept []
  (into (sorted-map)
        (keep (fn [s] (let [x (sym-state s)] (when (not= x :bound) [(str s) x]))))
        lazy-syms))

(def not-bound unbound-at-accept)

(def refusal-answers
  {:protection [409 "ProtectionPolicyMismatch" nil nil]
   :read [400 "GatewayError" nil nil]
   :fence [400 "InvalidValue" nil nil]
   :transact [400 "TransactionRejected" nil nil]})

(defn refusal-cases [db]
  [[:protection "POST" (str "/v2/db/" db "/protection") {"attributes" [":w"] "sealed" false}]
   [:read "POST" (str "/v1/db/" db "/read") {"entityIds" 7}]
   [:fence "POST" (str "/v1/db/" db "/fence") {"operationId" "acct-id/v1/1/a/x"}]
   [:transact "POST" (str "/v1/db/" db "/transact") {}]])

(defn answer [r]
  (if (:error r)
    [:error (:error r)]
    [(:status r) (:code r)
     (when-not (and (map? (:json r)) (some-> (:type r) (.startsWith "application/json"))) :non-json)
     (when (re-find #"(?i)unbound|Exception" (str (:message r) (:body r))) :exception-text)]))

(defn unload! [n]
  (remove-ns n)
  (dosync (commute @#'clojure.core/*loaded-libs* disj n)))

(defn http
  "One request; {:status :type :code :body} or {:error class}. :body is the first 400 characters when not JSON."
  [method port path input]
  (try
    (let [c ^java.net.HttpURLConnection (.openConnection (java.net.URL. (str "http://127.0.0.1:" port path)))]
      (.setRequestMethod c method) (.setConnectTimeout c 2000) (.setReadTimeout c 30000)
      (when input
        (.setDoOutput c true) (.setRequestProperty c "Content-Type" "application/json")
        (with-open [o (.getOutputStream c)] (.write o (.getBytes (if (string? input) ^String input (json/write-str input)) "UTF-8"))))
      (let [status (.getResponseCode c)
            text (slurp (or (.getErrorStream c) (.getInputStream c)))
            parsed (try (json/read-str text) (catch Exception _ nil))]
        {:status status :type (.getContentType c) :code (when (map? parsed) (get parsed "code"))
         :message (when (map? parsed) (get parsed "message")) :json (when (map? parsed) parsed)
         :body (when-not (map? parsed) (subs text 0 (min 400 (count text))))}))
    (catch java.net.ConnectException _ {:error :refused})
    (catch Throwable t {:error (str (class t))})))

(defn wait-port [port ms]
  (let [end (+ (System/currentTimeMillis) ms)]
    (loop []
      (cond (try (with-open [_ (java.net.Socket. "127.0.0.1" (int port))] true) (catch Exception _ false)) true
            (> (System/currentTimeMillis) end) false
            :else (do (Thread/sleep 50) (recur))))))

(defn scope-wire [tag] (json/write-str ["triplex-scope-v1" "test" "lr1r" (str tag "-" (java.util.UUID/randomUUID)) 0]))

(defn summary [k m ok]
  (println k (pr-str (assoc m :ok (boolean ok))))
  (flush))
