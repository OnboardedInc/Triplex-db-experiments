;; [DX-LR1R] Q2 and Q6, one fresh JVM per trial (served.sh runs the trials): the first requests reach a gateway while
;; serve! is still starting, with no unloading or planting. The database exists before the process serves (as after a
;; restart): it is created and declared in process, which loads what a scope open loads and nothing of the answer
;; path. A watch on main/jetty-server (set by run-jetty's configurator, before the server starts) records every lazily
;; resolved symbol that is not bound at that moment: on the pinned build it must be empty (the worst case, every lookup
;; losing, is then impossible, not merely unobserved: every lookup target is bound before the first accept and nothing
;; unloads it). LR1R_THREADS client threads start before serve! is called and hammer the port with four failing
;; requests (as fleet.clj), retrying refused connections, until each has LR1R_PER answers. Expected answers are taken
;; after, with everything loaded.
(load-file "/review/common.clj")
(require 'triplex.gateway.main)
(def port 18080)
(def http lr1r-common/http)
(defn- direct [uri input]
  ((resolve 'triplex.gateway.main/handler)
   {:request-method :post :uri uri :headers {}
    :body (java.io.ByteArrayInputStream. (.getBytes ^String (clojure.data.json/write-str input) "UTF-8"))}))
(def db (:db ((resolve 'triplex.gateway.main/create-scope!) nil (lr1r-common/scope-wire "served") "lean" true false)))
(assert (= 200 (:status (direct (str "/v2/db/" db "/protection") {"attributes" [":v"] "sealed" false}))))
(def before-serve (lr1r-common/not-bound))
(def at-accept (promise))
(add-watch @(resolve 'triplex.gateway.main/jetty-server) ::accept
           (fn [_ _ _ server] (when server (deliver at-accept (lr1r-common/unbound-at-accept)))))
(def kinds
  [[:protection "POST" (str "/v2/db/" db "/protection") {"attributes" [":w"] "sealed" false}]
   [:read "POST" (str "/v1/db/" db "/read") {"entityIds" 7}]
   [:fence "POST" (str "/v1/db/" db "/fence") {"operationId" "acct-id/v1/1/a/x"}]
   [:transact "POST" (str "/v1/db/" db "/transact") {}]])
(defn- answer [r] (if (:error r) [:error (:error r)] [(:status r) (:code r) (when (:body r) :non-json)
                                                       (when (re-find #"(?i)unbound|Exception" (str (:message r) (:body r))) :exception-text)]))
(def threads (Long/parseLong (or (System/getenv "LR1R_THREADS") "16")))
(def per (Long/parseLong (or (System/getenv "LR1R_PER") "4")))
(def go (promise))
(def first-refusal (promise))
(def clients
  (doall (for [i (range threads)]
           (let [[kind m path input] (nth kinds (mod i (count kinds)))]
             (future @go
                     (loop [got [] refused 0]
                       (if (>= (count got) per) {:kind kind :answers got :refused refused}
                           (let [r (http m port path input)]
                             (if (= :refused (:error r)) (do (deliver first-refusal true) (Thread/sleep 2) (recur got (inc refused)))
                                 (recur (conj got [(answer r) (when (or (:body r) (re-find #"(?i)unbound" (str (:message r)))) r)]) refused))))))))))
(deliver go true)
(assert (deref first-refusal 10000 false) "No client connected before serve!")
(future (try ((resolve 'triplex.gateway.main/serve!) @(resolve 'triplex.gateway.main/handler) port)
             (catch Throwable t (println "LR1R_SERVE_FAILED" (class t) (.getMessage t)))))
(def done (mapv #(deref % 120000 :timeout) clients))
(assert (every? map? done) "A startup client timed out")
(def expected lr1r-common/refusal-answers)
(def all (for [{:keys [kind answers]} done [a _] answers] [kind a]))
(def wrong (remove (fn [[kind a]] (= a (expected kind))) all))
(println "LR1R_SERVED_BEFORE_SERVE" (pr-str (keys before-serve)))
(println "LR1R_SERVED_AT_ACCEPT" (pr-str (deref at-accept 1000 :no-accept)))
(println "LR1R_SERVED_EXPECTED" (pr-str expected))
(println "LR1R_SERVED_ANSWERS" (pr-str (frequencies all)))
(println "LR1R_SERVED_SAMPLES" (pr-str (take 3 (keep second (mapcat :answers done)))))
(def unbound-at-accept (deref at-accept 1000 {:no-accept true}))
(def ok (and (empty? unbound-at-accept) (= (* threads per) (count all)) (empty? wrong)))
(lr1r-common/summary "LR1R_SERVED_SUMMARY"
  {:hook (some? (resolve 'triplex.gateway.main/load-answer-path!)) :not-bound-at-accept (count unbound-at-accept)
   :answers (count all) :wrong (count wrong) :wrong-by-kind (frequencies (map first wrong)) :first-wrong (vec (take 4 wrong))
   :refused-before-accept (reduce + (map :refused done))}
  ok)
(shutdown-agents)
(System/exit (if ok 0 1))
