;; [DX-LR2C] The review's race loop on the failover gateway (review1/fleet.clj: the same four failing requests, the same
;; LR1R_THREADS client threads at a barrier, LR1R_ROUNDS rounds, the same answer classes), with one change for a build
;; whose fix runs at start: each round starts the entry point again, as a fresh process does, instead of unloading
;; namespaces under a gateway that is already running.
;; Why: review1/fleet.clj unloads reply, outcome and failures after the gateway started (its "fresh process's state").
;; A start-time hook cannot act on a namespace unloaded after the start, so that loop measures the lazy lookup itself
;; and would show wrong answers on any build whose fix is a load at start (the first-accept check is what it says about
;; the fix). Here, each round k > 0: stop the gateway, unload the same three namespaces (and nothing else, as the
;; review does), then call `-m triplex.gateway.ha-observer`'s -main with HA1_FLEET_HTTP=1 again, as hasync1/pair.ts and
;; hasync1/v2/fleet.ts start it, its run-jetty made non-joining so the loop can go on; then the round. Round 0 is the
;; process's genuine first start. The scope is created and declared once, through HTTP, after the first start.
;; Expected answers are taken after the rounds with everything loaded (as the review does) and must also be the typed
;; refusals the review lists (409 ProtectionPolicyMismatch, 400 GatewayError, 400 InvalidValue, 400
;; TransactionRejected), so a broken build cannot set its own expectation.
;; ok (LR2C_EXPECT=fixed, default): every round's start found nothing unbound at run-jetty and 0 answers wrong.
;; ok (LR2C_EXPECT=broken): at least one answer wrong (a build without the hook on this entry point).
(load-file "/review/common.clj")
(require 'triplex.gateway.main 'triplex.gateway.ha-observer 'ring.adapter.jetty)
(import '[java.util.concurrent CyclicBarrier TimeUnit])
(assert (= "1" (System/getenv "HA1_FLEET_HTTP")))
(def http lr1r-common/http)
(def exception "triplex.gateway.layout-replay/run!")
(def starts (atom []))
(def server (atom nil))
(let [orig @#'ring.adapter.jetty/run-jetty]
  (alter-var-root #'ring.adapter.jetty/run-jetty
                  (constantly (fn [handler opts]
                                (swap! starts conj (dissoc (lr1r-common/not-bound) exception))
                                (reset! server (orig handler (assoc opts :join? false)))))))
(defn- start! []
  ((resolve 'triplex.gateway.ha-observer/-main) "8080")
  (assert (lr1r-common/wait-port 8080 60000)))
(defn- stop! [] (when-let [^org.eclipse.jetty.server.Server s @server] (.stop s) (.join s) (reset! server nil)))
(start!)
(def db (let [r (http "POST" 8080 "/v1/db/create" {"scope" (lr1r-common/scope-wire "fleet") "layout" "lean"})]
          (assert (= 200 (:status r)) (pr-str r)) (get-in r [:json "db"])))
(let [r (http "POST" 8080 (str "/v2/db/" db "/protection") {"attributes" [":v"] "sealed" false})] (assert (= 200 (:status r)) (pr-str r)))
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
  (when (pos? k)
    (stop!)
    (doseq [n '[triplex.gateway.reply triplex.gateway.outcome triplex.gateway.failures]]
      (when (find-ns n) (lr1r-common/unload! n)))
    (start!))
  (let [barrier (CyclicBarrier. (int threads))
        fs (doall (for [i (range threads)]
                    (let [[kind m path input] (nth kinds (mod i (count kinds)))]
                      (future (.await barrier 10 TimeUnit/SECONDS)
                              (let [r (http m 8080 path input)] [kind (answer r) r])))))]
    (doseq [f fs] (let [[kind a r] @f] (swap! results conj [k kind a])
                    (when (and (< (count @samples) 6) (or (:body r) (some #{:exception-text} a))) (swap! samples conj [k kind r]))))))
(def expected (into {} (for [[kind m path input] kinds] [kind (answer (http m 8080 path input))])))
(def typed {:protection [409 "ProtectionPolicyMismatch" nil nil] :read [400 "GatewayError" nil nil]
            :fence [400 "InvalidValue" nil nil] :transact [400 "TransactionRejected" nil nil]})
(def wrong (vec (remove (fn [[_ kind a]] (= a (expected kind))) @results)))
(def unbound-starts (count (remove empty? @starts)))
(println "LR2C_FLEET_EXPECTED" (pr-str expected))
(println "LR2C_FLEET_ANSWERS" (pr-str (frequencies (map (fn [[_ kind a]] [kind a]) @results))))
(println "LR2C_FLEET_SAMPLES" (pr-str @samples))
(println "LR2C_FLEET_ROUND0" (pr-str (frequencies (map (fn [[_ kind a]] [kind a]) (filter #(zero? (first %)) @results)))))
(def broken? (= "broken" (System/getenv "LR2C_EXPECT")))
(lr1r-common/summary "LR2C_FLEET_SUMMARY"
  {:rounds rounds :threads threads :requests (count @results) :wrong (count wrong) :starts (count @starts)
   :starts-with-unbound unbound-starts :first-start-unbound (count (first @starts))
   :expected-typed (= expected typed) :wrong-by-kind (frequencies (map second wrong)) :first-wrong (vec (take 5 wrong))
   :expect (if broken? :broken :fixed)}
  (and (= expected typed) (= (* rounds threads) (count @results)) (= rounds (count @starts))
       (if broken? (seq wrong) (and (empty? wrong) (zero? unbound-starts)))))
(stop!)
(shutdown-agents)
(System/exit 0)
