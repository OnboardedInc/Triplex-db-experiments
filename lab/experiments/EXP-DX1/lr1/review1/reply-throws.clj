;; [DX-LR1R] Q7: with the hook in force, can an answer still carry an exception's class or message? A served gateway
;; (serve! on a private port, real Jetty), a lean scope with a protection declaration, then one request per case:
;;   R0 control: a read whose storage call throws an untyped exception carrying a marker (answered with the fixed text);
;;   R1 the reply path's own failure: failures/note! throws (it is what reply/hidden calls for every untyped failure);
;;   R2 reply/message itself throws, on a typed refusal (the second, different protection declaration, 409);
;;   R3 a route's exception that note! cannot write: ex-info whose :code is neither a string nor JSON-writable, so
;;      typed? is false and note!'s own JSON line fails (no injection in the reply path: the failure is note!'s own).
;; Each prints the status, the content type, and whether the body holds a marker, "Exception", or a Java class name.
(load-file "/review/common.clj")
(require 'triplex.gateway.main)
(def port 18080)
(def http lr1r-common/http)
(future (try ((resolve 'triplex.gateway.main/serve!) @(resolve 'triplex.gateway.main/handler) port)
             (catch Throwable t (println "LR1R_SERVE_FAILED" (class t) (.getMessage t)))))
(assert (lr1r-common/wait-port port 90000))
(def db (get-in (http "POST" port "/v1/db/create" {"scope" (lr1r-common/scope-wire "throws") "layout" "lean"}) [:json "db"]))
(assert (= 200 (:status (http "POST" port (str "/v2/db/" db "/protection") {"attributes" [":v"] "sealed" false}))))
(defn- show [case r]
  (let [text (str (:message r) (:body r))]
    (println "LR1R_THROWS" case
             (pr-str {:status (:status r) :type (:type r) :code (:code r)
                      :marker (boolean (re-find #"MARKER" text)) :exception-text (boolean (re-find #"Exception|java\.lang\.|clojure\.lang\." text))
                      :text (subs text 0 (min 240 (count text)))}))
    r))
(defn- with-root [sym f body]
  (let [v (resolve sym) orig (.getRawRoot ^clojure.lang.Var v)]
    (alter-var-root v (constantly f))
    (try (body) (finally (alter-var-root v (constantly orig))))))
(def read-route (str "/v1/db/" db "/read"))
(def read-input {"entityIds" ["acct/a/one"]})
(def r0 (with-root 'triplex.gateway.storage/read-rows (fn [& _] (throw (RuntimeException. "row value MARKER-R0")))
          #(show "R0-untyped-route-exception" (http "POST" port read-route read-input))))
(def r1 (with-root 'triplex.gateway.storage/read-rows (fn [& _] (throw (RuntimeException. "row value MARKER-R1-ROUTE")))
          #(with-root 'triplex.gateway.failures/note! (fn [& _] (throw (IllegalStateException. "note failed MARKER-R1-NOTE")))
             (fn [] (show "R1-note-throws" (http "POST" port read-route read-input))))))
(def r2 (with-root 'triplex.gateway.reply/message (fn [& _] (throw (IllegalStateException. "reply failed MARKER-R2")))
          #(show "R2-reply-message-throws" (http "POST" port (str "/v2/db/" db "/protection") {"attributes" [":w"] "sealed" false}))))
(def r3 (with-root 'triplex.gateway.storage/read-rows (fn [& _] (throw (ex-info "row value MARKER-R3-ROUTE" {:code (Object.)})))
          #(show "R3-unwritable-code" (http "POST" port read-route read-input))))
(defn- fixed-reply? [status r]
  (and (= status (:status r))
       (some-> (:type r) (.startsWith "application/json"))
       (= {"code" "GatewayError" "message" "The gateway could not complete the request"} (:json r))))
(def ok (and (fixed-reply? 400 r0) (fixed-reply? 500 r1) (fixed-reply? 500 r2) (fixed-reply? 400 r3)))
(lr1r-common/summary "LR1R_THROWS_SUMMARY"
  {:fixed-text-control (fixed-reply? 400 r0)
   :r1-fixed (fixed-reply? 500 r1) :r2-fixed (fixed-reply? 500 r2) :r3-fixed (fixed-reply? 400 r3)}
  ok)
(shutdown-agents)
(System/exit (if ok 0 1))
