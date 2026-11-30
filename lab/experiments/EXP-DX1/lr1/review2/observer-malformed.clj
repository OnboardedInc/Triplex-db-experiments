;; [DX-LR1R, review 2's confirmation] Malformed requests of my own on each of ha-observer's /ha1 routes, no injection,
;; through the failover gateway's real Jetty (ha-observer/-main, HA1_FLEET_HTTP=1). Each answer must be JSON and carry
;; no exception class or message:
;;   M1 state       POST with a body that is not JSON
;;   M2 state       POST with an array nested 200,000 deep (the JSON reader recurses: a StackOverflowError, an Error)
;;   M3 sync        GET on a database that does not exist
;;   M4 sync        POST with an empty body
;;   M5 operations  POST with "ids" a list of numbers
;;   M6 operations  POST with 513 IDs
;;   M7 operations  POST with the 200,000-deep array as "ids"
;;   M8 operations  POST with no body at all
(load-file "/review/common.clj")
(require 'triplex.gateway.main 'triplex.gateway.ha-observer '[clojure.data.json :as json])
(assert (= "1" (System/getenv "HA1_FLEET_HTTP")))
(def port 8080)
(future (try ((resolve 'triplex.gateway.ha-observer/-main) "8080") (catch Throwable t (println "LR1R3_MAIN_FAILED" (class t)))))
(assert (lr1r-common/wait-port port 60000))
(defn raw [method path ^String body]
  (let [c ^java.net.HttpURLConnection (.openConnection (java.net.URL. (str "http://127.0.0.1:" port path)))]
    (.setRequestMethod c method) (.setReadTimeout c 60000)
    (when body (.setDoOutput c true) (.setRequestProperty c "Content-Type" "application/json")
          (with-open [o (.getOutputStream c)] (.write o (.getBytes body "UTF-8"))))
    (let [status (.getResponseCode c)]
      {:status status :type (.getContentType c) :body (slurp (or (.getErrorStream c) (.getInputStream c)))})))
(def db (get (json/read-str (:body (raw "POST" "/v1/db/create" (json/write-str {"scope" (lr1r-common/scope-wire "obs3") "layout" "lean"})))) "db"))
(def deep (str (apply str (repeat 200000 "[")) (apply str (repeat 200000 "]"))))
(def cases
  [["M1-state-not-json" "POST" (str "/ha1/" db "/state") "{not json"]
   ["M2-state-deep" "POST" (str "/ha1/" db "/state") deep]
   ["M3-sync-missing-db" "GET" "/ha1/s2-lr1r3-none/sync" nil]
   ["M4-sync-empty-body" "POST" (str "/ha1/" db "/sync") ""]
   ["M5-operations-numbers" "POST" (str "/ha1/" db "/operations") "{\"ids\":[1,2]}"]
   ["M6-operations-513" "POST" (str "/ha1/" db "/operations") (json/write-str {"ids" (mapv str (range 513))})]
   ["M7-operations-deep" "POST" (str "/ha1/" db "/operations") (str "{\"ids\":" deep "}")]
   ["M8-operations-no-body" "POST" (str "/ha1/" db "/operations") nil]])
(def results
  (vec (for [[k m path body] cases]
         (let [r (raw m path body)
               parsed (try (json/read-str (:body r)) (catch Exception _ nil))
               x {:status (:status r) :type (:type r) :json (map? parsed) :code (get parsed "code")
                  :leak (boolean (re-find #"Exception|Error:|java\.lang\.|clojure\.lang\.|Assert failed" (:body r)))
                  :text (subs (:body r) 0 (min 140 (count (:body r))))}]
           (println "LR1R3_MALFORMED" k (pr-str x))
           [k x]))))
(def bad (vec (keep (fn [[k x]] (when (or (not (:json x)) (:leak x)) k)) results)))
(lr1r-common/summary "LR1R3_MALFORMED_SUMMARY" {:cases (count results) :json (count (filter (comp :json second) results)) :bad bad}
                     (empty? bad))
(shutdown-agents)
(System/exit 0)
