;; [DX-LR2] Why: exercise all 300 first-use rounds through the failover entry point and real HTTP.
;; Rejected: unloading namespaces while a listener is live as a model of startup. The original
;; post-start unload remains available as a diagnostic with LR1R_LIVE_UNLOAD=1.
(load-file "/review/common.clj")
(require '[triplex.gateway.ha-observer :as observer] '[ring.adapter.jetty :as jetty])
(import '[java.util.concurrent CyclicBarrier TimeUnit])

(assert (= "1" (System/getenv "HA1_FLEET_HTTP")))
(def http lr1r-common/http)
(def threads (Long/parseLong (or (System/getenv "LR1R_THREADS") "16")))
(def rounds (Long/parseLong (or (System/getenv "LR1R_ROUNDS") "300")))
(def live-unload? (= "1" (System/getenv "LR1R_LIVE_UNLOAD")))
(def unbound (atom []))

(defn- start-fleet! []
  (let [start jetty/run-jetty]
    (with-redefs [jetty/run-jetty
                  (fn [handler opts]
                    (start handler (assoc opts :join? false
                                          :configurator (fn [_] (swap! unbound conj (lr1r-common/unbound-at-accept))))))]
      (observer/-main))))

(defn- setup! []
  (let [r (http "POST" 8080 "/v1/db/create" {"scope" (lr1r-common/scope-wire "fleet") "layout" "lean"})
        db (get-in r [:json "db"])]
    (assert (and (= 200 (:status r)) (string? db)) (pr-str r))
    (assert (= 200 (:status (http "POST" 8080 (str "/v2/db/" db "/protection") {"attributes" [":v"] "sealed" false}))))
    (lr1r-common/refusal-cases db)))

(defn- cold-answer-path! []
  (doseq [n '[triplex.gateway.reply triplex.gateway.outcome triplex.gateway.failures]
          :when (find-ns n)]
    (lr1r-common/unload! n)))

(defn- request-round [k kinds]
  (let [barrier (CyclicBarrier. (int threads))
        clients (mapv (fn [i]
                        (let [[kind m path input] (nth kinds (mod i (count kinds)))]
                          (future
                            (.await barrier 10 TimeUnit/SECONDS)
                            [k kind (lr1r-common/answer (http m 8080 path input))])))
                      (range threads))]
    (mapv #(deref % 35000 :timeout) clients)))

(assert (and (pos? rounds) (>= threads 4) (zero? (mod threads 4))))
(let [first-server (start-fleet!)
      kinds (try
              (setup!)
              (catch Throwable t (.stop first-server) (throw t)))
      results (try
                (let [first-round (request-round 0 kinds)]
                  (when-not live-unload? (.stop first-server))
                  (into first-round
                        (mapcat (fn [k]
                                  (cold-answer-path!)
                                  (if live-unload?
                                    (request-round k kinds)
                                    (let [server (start-fleet!)]
                                      (try (request-round k kinds) (finally (.stop server)))))))
                        (range 1 rounds)))
                (finally (when live-unload? (.stop first-server))))
      wrong (remove (fn [row] (and (vector? row) (= (lr1r-common/refusal-answers (nth row 1)) (nth row 2)))) results)
      cold-starts (count @unbound)
      bad-starts (count (remove empty? @unbound))
      ok (and (not live-unload?) (= rounds cold-starts) (= 0 bad-starts)
              (= (* rounds threads) (count results)) (empty? wrong))]
  (lr1r-common/summary "LR1R_FLEET_SUMMARY"
    {:mode (if live-unload? :live-unload-diagnostic :before-start)
     :rounds rounds :threads threads :requests (count results) :wrong (count wrong)
     :launcher-starts cold-starts :starts-with-unloaded-vars bad-starts
     :first-wrong (vec (take 5 wrong))} ok)
  (shutdown-agents)
  (System/exit (if (or ok live-unload?) 0 1)))
