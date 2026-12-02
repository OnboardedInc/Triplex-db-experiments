(ns catalogue-post-routes
  (:require [clojure.data.json :as json]
            [clojure.edn :as edn]
            [clojure.java.io :as io]
            [clojure.string :as str]
            [datomic.api :as d]
            [triplex.gateway.attribute-catalogue :as catalogue]
            [triplex.gateway.main :as gateway]
            [triplex.gateway.privacy :as privacy])
  (:import [java.io ByteArrayInputStream PushbackReader]
           [java.nio.charset StandardCharsets]
           [java.util UUID]
           [java.util.regex Pattern]))

(defn- equal! [label expected actual]
  (when-not (= expected actual)
    (throw (ex-info label {:expected expected :actual actual}))))

(defn- forms [path]
  (with-open [reader (PushbackReader. (io/reader path))]
    (binding [*read-eval* false]
      (doall (take-while #(not= ::end %) (repeatedly #(read {:eof ::end} reader)))))))

(defn- nodes [form] (tree-seq coll? seq form))
(defn- call? [head form] (and (seq? form) (= head (first form))))

(defn- dispatch [source name]
  (let [handler (first (filter #(and (call? 'defn %) (= name (second %))) source))
        table (first (filter #(call? 'cond %) (nodes handler)))]
    (equal! (str name " dispatch table exists") true (boolean table))
    (map first (partition 2 (rest table)))))

(defn- literal [form subject]
  (when (and (call? '= form) (= 3 (count form)))
    (let [[_ a b] form]
      (cond (and (= a subject) (string? b)) b
            (and (= b subject) (string? a)) a))))

(defn- regex-routes [[_ pattern subject]]
  (equal! "Regex dispatch uses the request path" [true 'uri] [(instance? Pattern pattern) subject])
  (let [[root version db scope suffix] (str/split (str pattern) #"/" 5)]
    (equal! "Recognized database path pattern" true
            (and (= "" root) (#{"v1" "v2"} version) (= "db" db)
                 (= "(?:s-[0-9a-f]{32}|s2-[A-Za-z0-9_-]+)" scope) (seq suffix) true))
    (map (fn [route]
           (equal! "Recognized route name or operation pattern" true
                   (or (= "operation/[^/]+" route) (boolean (re-matches #"[a-z][a-z-]*" route))))
           (str "/" version "/db/{db}/" (if (= "operation/[^/]+" route) "operation/{id}" route)))
         (str/split (if (str/starts-with? suffix "(") (subs suffix 1 (dec (count suffix))) suffix) #"\|"))))

(defn- conjuncts [form]
  (if (or (call? 'and form) (and (call? 'when form) (= 3 (count form))))
    (mapcat conjuncts (rest form))
    [form]))

(def ^:private get-method '#{(= :get request-method) (= request-method :get)})
(def ^:private other-qualifiers
  '#{(= :post request-method) (= request-method :post)
     ids/enabled batch/enabled sweep/enabled privacy/catalogue-enabled? removal-scope/enabled
     (clojure.core/deref (requiring-resolve 'triplex.gateway.removal-commit/replay-rule))
     (clojure.core/deref (requiring-resolve 'triplex.gateway.removal-commit/stamp-required-permitted))})

(defn- post-routes [source handler subject prefix]
  ;; [DX-CAT2] Why: treat GET as exclusive only when it is a mandatory conjunct, and reject unknown selectors.
  ;; Rejected: searching inside arbitrary predicates (a GET-or-POST arm can look GET-only).
  (into #{}
        (mapcat (fn [condition]
                  (when-not (= :else condition)
                    (let [terms (conjuncts condition)
                          paths (vec (keep (fn [term]
                                             (if-let [path (literal term subject)]
                                               [(str prefix path)]
                                               (cond
                                                 (call? 're-matches term) (regex-routes term)
                                                 (or (get-method term) (other-qualifiers term)) nil
                                                 :else (throw (ex-info "Unrecognized dispatch predicate" {:handler handler :term term})))))
                                           terms))]
                      (equal! (str handler " dispatch arm has one route selector") 1 (count paths))
                      (when-not (some get-method terms) (first paths))))))
        (dispatch source handler)))

(defn- early-writes [source]
  (let [bindings (filter vector? (mapcat nodes (filter #(and (call? 'defn %) (= 'route-handler-routed (second %))) source)))
        writes (for [binding bindings [key value] (partition 2 binding)
                     :when (and (= 'writes? key) (seq? value))] (first value))]
    (equal! "One early write check exists" 1 (count writes))
    (first writes)))

(defn- request [path payload]
  (let [body (.getBytes ^String (json/write-str payload) StandardCharsets/UTF_8)
        reply (gateway/handler {:request-method :post :uri path :body (ByteArrayInputStream. body)})]
    [(:status reply) (get (json/read-str (:body reply)) "code")]))

(let [[main-path routes-path] *command-line-args*
      source (forms main-path)
      inventory (into (sorted-map) (edn/read-string (slurp routes-path)))
      from-dispatch (into (post-routes source 'route-handler-base 'uri "")
                          (post-routes source 'route-handler-routed 'action "/v[12]/db/{db}/"))
      writes (keep (fn [[route [effect reason]]]
                     (equal! (str route " has a disposition and reason") true
                             (and (contains? #{:refused :read-only} effect) (seq reason) true))
                     (when (= :refused effect) route)) inventory)]
  (equal! "Every POST dispatch is classified" (set (keys inventory)) from-dispatch)
  (equal! "Every database-scoped write is fenced and no read is fenced"
          (into #{} (comp (filter #(str/includes? % "{db}")) (map #(last (str/split % #"/")))) writes)
          (early-writes source))
  (gateway/load-answer-path!)
  (let [scope (json/write-str ["triplex-scope-v1" "review" "post-routes" (str (UUID/randomUUID)) 0])
        name (:db (gateway/create-scope! nil scope "lean" true true))
        uri (gateway/db-uri name)
        before (gateway/sync-db uri)]
    (try
      (equal! "The fresh scope is admitted" true (boolean (catalogue/ready name before)))
      (with-redefs [privacy/catalogue-enabled? false gateway/connections (atom {})]
        (doseq [route writes
                path (if (str/starts-with? route "/v[12]")
                       [(str/replace route "/v[12]" "/v1") (str/replace route "/v[12]" "/v2")]
                       [route])]
          (equal! path [409 "CatalogueWriterRequired"]
                  (request (str/replace path "{db}" name) {"scope" scope "layout" "lean"}))))
      (equal! "None of the refused writes advanced the durable cut" (d/basis-t before) (d/basis-t (gateway/sync-db uri)))
      (finally (gateway/delete-scope! nil scope))))
  (println "DX-CAT2 POST inventory" (count from-dispatch) "classified routes and" (count writes) "write patterns refused")
  (shutdown-agents)
  (System/exit 0))
