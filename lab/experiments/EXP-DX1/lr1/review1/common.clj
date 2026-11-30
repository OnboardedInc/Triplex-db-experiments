(ns lr1r-common
  "[DX-LR1R] Helpers for the review's cases: real HTTP to a gateway on 127.0.0.1, waiting for a port, unloading a
  namespace (as a fresh process has it), and the state of every lazily resolved symbol."
  (:require [clojure.data.json :as json] [clojure.java.io :as io]))

(defn- lazy-lookup-sites [file]
  (for [[_ arg] (re-seq #"\(requiring-resolve\s+([^\s)]+)" (slurp file))]
    (cond
      (re-matches #"'[^/\s]+/[^\s()]+" arg) (symbol (subs arg 1))
      ;; The one indirect lookup is inside account-claims' install loop. Its targets are read below.
      (and (= "account_claims.clj" (.getName file)) (= "sym" arg)) nil
      :else (throw (ex-info "Declare the targets of the new requiring-resolve form" {:file (.getName file) :arg arg})))))

(def lazy-syms
  ;; [DX-LR2] Why: a newly introduced lazy call must be checked at accept. Rejected: a fixed list that misses new vars.
  (let [source (io/file "/opt/gateway/src/triplex/gateway")
        files (filter #(re-find #"(?<!_test)\.clj$" (.getName %)) (file-seq source))
        sites (into (sorted-set) (comp (mapcat lazy-lookup-sites) (remove nil?)) files)]
    (assert (seq sites) "No lazy lookup sites found in the gateway source")
    sites))

(defn sym-state [s]
  (let [n (symbol (namespace s))]
    (cond (not (contains? (loaded-libs) n)) (if (find-ns n) :mid-load :not-loaded)
          :else (if-let [v (resolve s)] (if (.isBound ^clojure.lang.Var v) :bound :UNBOUND) :MISSING))))

(defn not-bound []
  (let [install-sites (when-let [v (resolve 'triplex.gateway.account-claims/install-sites)]
                        (when (.isBound ^clojure.lang.Var v) @v))]
    (into (sorted-map) (keep (fn [s] (let [x (sym-state s)] (when (not= x :bound) [(str s) x])))
          (concat lazy-syms install-sites))))

(defn unbound-at-accept []
  ;; Layout replay is loaded by one lab-only thread, which owns its only call site.
  (dissoc (not-bound) "triplex.gateway.layout-replay/run!"))

(def refusal-answers
  {:protection [409 "ProtectionPolicyMismatch" nil nil]
   :read [400 "GatewayError" nil nil]
   :fence [400 "InvalidValue" nil nil]
   :transact [400 "TransactionRejected" nil nil]})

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
