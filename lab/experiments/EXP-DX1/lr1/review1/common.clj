(ns lr1r-common
  "[DX-LR1R] Helpers for the review's cases: real HTTP to a gateway on 127.0.0.1, waiting for a port, unloading a
  namespace (as a fresh process has it), and the state of every lazily resolved symbol."
  (:require [clojure.data.json :as json] [clojure.string :as str]))

(def lazy-syms
  "The 34 distinct symbols of the gateway's 62 requiring-resolve sites (grep on the pinned source)."
  '[datomic.config/prefetch-enabled? triplex.gateway.account-claims/account-for triplex.gateway.account-claims/apply-ids
    triplex.gateway.account-claims/check-ids! triplex.gateway.account-claims/find-claim triplex.gateway.account-claims/installing
    triplex.gateway.account-claims/on? triplex.gateway.account-claims/plain triplex.gateway.account-claims/route-data
    triplex.gateway.account-claims/route-plan triplex.gateway.account-claims/setting-t triplex.gateway.account-claims/stored-command
    triplex.gateway.account-claims/stored-ids triplex.gateway.account-claims/turn-on! triplex.gateway.at-least/await!
    triplex.gateway.failures/note! triplex.gateway.group/persisted-account triplex.gateway.import-bound/bound!
    triplex.gateway.import-bound/read-set! triplex.gateway.import-bound/removal-families triplex.gateway.key-pool/provision!
    triplex.gateway.key-pool/take-key-refilled! triplex.gateway.layout-replay/run! triplex.gateway.outcome/decided?
    triplex.gateway.outcome/fence! triplex.gateway.outcome/kind triplex.gateway.outcome/route-status triplex.gateway.outcome/unknown
    triplex.gateway.reply/commit-message triplex.gateway.reply/hidden triplex.gateway.reply/message
    triplex.gateway.subject-create/family-removed-at triplex.gateway.subject-create/record-families?
    triplex.gateway.subject-create/removed-creation?])

(defn sym-state [s]
  (let [n (symbol (namespace s))]
    (cond (not (contains? (loaded-libs) n)) (if (find-ns n) :mid-load :not-loaded)
          :else (if-let [v (resolve s)] (if (.isBound ^clojure.lang.Var v) :bound :UNBOUND) :MISSING))))

(defn not-bound [] (into (sorted-map) (keep (fn [s] (let [x (sym-state s)] (when (not= x :bound) [(str s) x]))) lazy-syms)))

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
