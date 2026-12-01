;; [DX-LR1R2] Q4 (F4) on the pinned head, through the failover gateway (ha-observer/-main, HA1_FLEET_HTTP=1, real
;; Jetty on 8080): no answer may carry an exception's class or message, and the last guard's text must be the
;; product's error shape. In ha-observer's -main the outermost handler is its own wrapper (with-redefs of main/handler;
;; serve! receives the same wrapper in the mode without HA1_FLEET_HTTP), so its /ha1 routes are outside main's last guard.
;;   G1 the last guard: trace/handler throws (a marker) on a base route; its body and content type must equal
;;      (main/response 500 {:code "GatewayError" :message reply/fixed}) byte for byte
;;   G2 the same with failures/note! throwing too (the guard's own log)
;;   R1 failures/note! throws under an untyped route failure (a read); R2 reply/message throws on a typed refusal
;;   R5 a typed refusal whose getMessage throws (an ExceptionInfo subclass), from a read
;;   O1 the observer's own route /ha1/<db>/operations with "ids" not a list (its assert: an Error)
;;   O2 /ha1/<db>/state on a database that does not exist, with failures/note! throwing (its catch calls reply/hidden)
;;   O3 /ha1/<db>/operations where the storage lookup throws an Error (StackOverflowError)
(load-file "/review/common.clj")
(require 'triplex.gateway.main 'triplex.gateway.ha-observer '[clojure.data.json :as json])
(assert (= "1" (System/getenv "HA1_FLEET_HTTP")))
(def port 8080)
(future (try ((resolve 'triplex.gateway.ha-observer/-main) "8080") (catch Throwable t (println "LR1R2_MAIN_FAILED" (class t)))))
(assert (lr1r-common/wait-port port 60000))
(defn raw [method path input]
  (let [c ^java.net.HttpURLConnection (.openConnection (java.net.URL. (str "http://127.0.0.1:" port path)))]
    (.setRequestMethod c method) (.setReadTimeout c 30000)
    (when input (.setDoOutput c true) (.setRequestProperty c "Content-Type" "application/json")
          (with-open [o (.getOutputStream c)] (.write o (.getBytes (json/write-str input) "UTF-8"))))
    (let [status (.getResponseCode c)]
      {:status status :type (.getContentType c) :body (slurp (or (.getErrorStream c) (.getInputStream c)))})))
(def db (get (json/read-str (:body (raw "POST" "/v1/db/create" {"scope" (lr1r-common/scope-wire "obs") "layout" "lean"}))) "db"))
(assert (= 200 (:status (raw "POST" (str "/v2/db/" db "/protection") {"attributes" [":v"] "sealed" false}))))
(def product (let [r ((resolve 'triplex.gateway.main/response) 500 {:code "GatewayError" :message @(resolve 'triplex.gateway.reply/fixed)})]
               {:body (:body r) :type (get-in r [:headers "Content-Type"])}))
(defn- show [case r]
  (let [parsed (try (json/read-str (:body r)) (catch Exception _ nil))
        x {:status (:status r) :type (:type r) :json (map? parsed) :code (get parsed "code")
           :marker (boolean (re-find #"MARKER" (:body r)))
           :exception-text (boolean (re-find #"Exception|Error:|java\.lang\.|clojure\.lang\.|Assert failed" (:body r)))
           :text (subs (:body r) 0 (min 200 (count (:body r))))}]
    (println "LR1R2_THROWS" case (pr-str x)) x))
(defn- with-root [sym f body]
  (let [v (resolve sym) orig (.getRawRoot ^clojure.lang.Var v)]
    (alter-var-root v (constantly f))
    (try (body) (finally (alter-var-root v (constantly orig))))))
(def note-throws (fn [& _] (throw (IllegalStateException. "note failed MARKER-NOTE"))))
(def read-path (str "/v1/db/" db "/read"))
(def results
  [(let [r (with-root 'triplex.gateway.trace/handler (fn [& _] (throw (IllegalStateException. "trace failed MARKER-G1")))
             #(raw "POST" read-path {"entityIds" ["acct/a/one"]}))]
     (println "LR1R2_G1_PRODUCT_SHAPE" (pr-str {:body-equal (= (:body r) (:body product)) :type-equal (= (:type r) (:type product))
                                               :product (:body product)}))
     (assoc (show "G1-last-guard" r) :product-shape (and (= (:body r) (:body product)))))
   (show "G2-last-guard-note-throws"
         (with-root 'triplex.gateway.trace/handler (fn [& _] (throw (IllegalStateException. "trace failed MARKER-G2")))
           #(with-root 'triplex.gateway.failures/note! note-throws (fn [] (raw "POST" read-path {"entityIds" ["acct/a/one"]})))))
   (show "R1-note-throws"
         (with-root 'triplex.gateway.storage/read-rows (fn [& _] (throw (RuntimeException. "row value MARKER-R1")))
           #(with-root 'triplex.gateway.failures/note! note-throws (fn [] (raw "POST" read-path {"entityIds" ["acct/a/one"]})))))
   (show "R2-reply-message-throws"
         (with-root 'triplex.gateway.reply/message (fn [& _] (throw (IllegalStateException. "reply failed MARKER-R2")))
           #(raw "POST" (str "/v2/db/" db "/protection") {"attributes" [":w"] "sealed" false})))
   (show "R5-getMessage-throws"
         (with-root 'triplex.gateway.storage/read-rows
           (fn [& _] (throw (proxy [clojure.lang.ExceptionInfo] ["typed" {:status 409 :code "X"}]
                              (getMessage [] (throw (RuntimeException. "getMessage failed MARKER-R5"))))))
           #(raw "POST" read-path {"entityIds" ["acct/a/one"]})))
   (show "O1-observer-assert" (raw "POST" (str "/ha1/" db "/operations") {"ids" "x"}))
   (show "O2-observer-note-throws"
         (with-root 'triplex.gateway.failures/note! note-throws #(raw "GET" "/ha1/s2-lr1r2-none/state" nil)))
   (show "O3-observer-error"
         (with-root 'triplex.gateway.storage/operation (fn [& _] (throw (StackOverflowError. "MARKER-O3")))
           #(raw "POST" (str "/ha1/" db "/operations") {"ids" ["x"]})))])
(def leaking (vec (keep (fn [[k r]] (when (or (not (:json r)) (:marker r) (:exception-text r)) k))
                        (map vector ["G1" "G2" "R1" "R2" "R5" "O1" "O2" "O3"] results))))
(lr1r-common/summary "LR1R2_THROWS_SUMMARY"
  {:product-shape (:product-shape (first results)) :json (count (filter :json results)) :leaking leaking}
  (and (:product-shape (first results)) (empty? leaking)))
(shutdown-agents)
(System/exit 0)
