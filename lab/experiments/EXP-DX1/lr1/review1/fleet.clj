;; [DX-LR1R] Q1 and Q6: the gateway entry points that start a web server without serve!, on the pinned build.
;; - failover option B's gateways: `-m triplex.gateway.ha-observer` with HA1_FLEET_HTTP=1 (hasync1/pair.ts, v2/fleet.ts)
;;   runs (jetty/run-jetty main/handler ...) on 8080;
;; - the engine's dedicated read gateway (lab/bin/engine.mjs, dedicated-reader.clj): (jetty/run-jetty read-peer ...) on
;;   8081, read-peer calling gateway/handler.
;; Both are started here exactly as those launchers start them (the reader's body copied from engine.mjs). When each
;; answers its first connection, the state of every lazily resolved symbol is recorded. Then the race, through real
;; HTTP to the failover gateway: round 0 is the process's genuine first use (nothing unloaded); each later round unloads
;; reply, outcome and failures (a fresh process's state for them) and LR1R_THREADS client threads start together at a
;; barrier, each sending one failing request of four kinds in turn:
;;   protection: a second, different protection declaration (typed 409)
;;   read:       POST /v1/db/<db>/read with entityIds 7 (a read route)
;;   fence:      POST /v1/db/<db>/fence with a reserved-prefix operation ID (a write route, no removal)
;;   transact:   POST /v1/db/<db>/transact with an empty object (the save route, no removal)
;; The expected answer of each kind is the one it gets with everything loaded (asked after the rounds). Any other
;; answer, an HTML page, or an answer carrying "unbound" is counted.
(load-file "/review/common.clj")
(require 'triplex.gateway.main 'triplex.gateway.ha-observer '[ring.adapter.jetty :as jetty] '[clojure.string :as str])
(import '[java.util.concurrent CyclicBarrier TimeUnit])
(assert (= "1" (System/getenv "HA1_FLEET_HTTP")))
(def http lr1r-common/http)
(def before-start (lr1r-common/not-bound))
(future (try ((resolve 'triplex.gateway.ha-observer/-main)) (catch Throwable t (println "LR1R_FLEET_MAIN_FAILED" (class t)))))
;; the dedicated reader, as lab/bin/engine.mjs writes it (gateway = triplex.gateway.main)
(defn read-peer [req]
  (if (some #(str/ends-with? (:uri req) %) ["/transact" "/delete" "/request-index"])
    {:status 405 :headers {"Content-Type" "application/json"} :body "{}"}
    ((resolve 'triplex.gateway.main/handler) req)))
(future (jetty/run-jetty read-peer {:port 8081 :host "0.0.0.0" :join? true :min-threads 8 :max-threads 128}))
(def fleet-up (lr1r-common/wait-port 8080 60000))
(def at-fleet-accept (lr1r-common/not-bound))
(def reader-up (lr1r-common/wait-port 8081 60000))
(def at-reader-accept (lr1r-common/not-bound))
(println "LR1R_FLEET_UP" fleet-up "LR1R_READER_UP" reader-up)
(println "LR1R_NOT_BOUND_BEFORE_START" (count before-start))
(println "LR1R_NOT_BOUND_AT_FLEET_ACCEPT" (pr-str at-fleet-accept))
(println "LR1R_NOT_BOUND_AT_READER_ACCEPT" (pr-str at-reader-accept))
(def db (let [r (http "POST" 8080 "/v1/db/create" {"scope" (lr1r-common/scope-wire "fleet") "layout" "lean"})]
          (assert (= 200 (:status r)) (pr-str r)) (get-in r [:json "db"])))
(let [r (http "POST" 8080 (str "/v2/db/" db "/protection") {"attributes" [":v"] "sealed" false})] (assert (= 200 (:status r)) (pr-str r)))
(println "LR1R_NOT_BOUND_AFTER_SETUP" (pr-str (lr1r-common/not-bound)))
(def kinds
  [[:protection "POST" (str "/v2/db/" db "/protection") {"attributes" [":w"] "sealed" false}]
   [:read "POST" (str "/v1/db/" db "/read") {"entityIds" 7}]
   [:fence "POST" (str "/v1/db/" db "/fence") {"operationId" "acct-id/v1/1/a/x"}]
   [:transact "POST" (str "/v1/db/" db "/transact") {}]])
(defn- answer [r] (if (:error r) [:error (:error r)] [(:status r) (:code r) (when (:body r) :non-json)
                                                       (when (re-find #"(?i)unbound|Exception" (str (:message r) (:body r))) :exception-text)]))
(def threads (Long/parseLong (or (System/getenv "LR1R_THREADS") "16")))
(def rounds (Long/parseLong (or (System/getenv "LR1R_ROUNDS") "300")))
(def results (atom []))
(def samples (atom []))
(dotimes [k rounds]
  (when (pos? k) (doseq [n '[triplex.gateway.reply triplex.gateway.outcome triplex.gateway.failures]]
                   (when (find-ns n) (lr1r-common/unload! n))))
  (let [barrier (CyclicBarrier. (int threads))
        fs (doall (for [i (range threads)]
                    (let [[kind m path input] (nth kinds (mod i (count kinds)))]
                      (future (.await barrier 10 TimeUnit/SECONDS)
                              (let [r (http m 8080 path input)] [kind (answer r) r])))))]
    (doseq [f fs] (let [[kind a r] @f] (swap! results conj [k kind a])
                    (when (and (< (count @samples) 6) (or (:body r) (some #{:exception-text} a))) (swap! samples conj [k kind r]))))))
(def expected (into {} (for [[kind m path input] kinds] [kind (answer (http m 8080 path input))])))
(def wrong (vec (remove (fn [[_ kind a]] (= a (expected kind))) @results)))
(println "LR1R_FLEET_EXPECTED" (pr-str expected))
(println "LR1R_FLEET_ANSWERS" (pr-str (frequencies (map (fn [[_ kind a]] [kind a]) @results))))
(println "LR1R_FLEET_SAMPLES" (pr-str @samples))
(println "LR1R_FLEET_ROUND0" (pr-str (frequencies (map (fn [[_ kind a]] [kind a]) (filter #(zero? (first %)) @results)))))
(lr1r-common/summary "LR1R_FLEET_SUMMARY"
  {:fleet-accept-not-bound (count at-fleet-accept) :reader-accept-not-bound (count at-reader-accept)
   :rounds rounds :threads threads :requests (count @results) :wrong (count wrong)
   :wrong-by-kind (frequencies (map second wrong)) :first-wrong (vec (take 5 wrong))}
  ;; ok = the review's claim holds: the failover gateway and the dedicated reader accept with the answer path unloaded
  (and fleet-up reader-up (seq at-fleet-accept) (seq at-reader-accept)))
(shutdown-agents)
(System/exit 0)
