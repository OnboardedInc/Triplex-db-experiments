;; [DX-LR2] Why: observe each real launcher's Jetty configurator in a fresh JVM.
;; Rejected: running two launchers in one JVM (the first could warm the second).
(load-file "/review/common.clj")
(require '[ring.adapter.jetty :as jetty])

(def entry (System/getenv "LR1_ENTRY"))
(def exit-marker (ex-info "Observed the listener" {}))
(def observed (atom nil))
(defn launch! []
  (case entry
    "main" ((requiring-resolve 'triplex.gateway.main/-main))
    "observer" ((requiring-resolve 'triplex.gateway.ha-observer/-main))
    "fleet" ((requiring-resolve 'triplex.gateway.ha-observer/-main))
    "shared" ((requiring-resolve 'triplex.gateway.ha-shared/-main))
    "reader" (load-file "/config/dedicated-reader.clj")
    "erase-direct" (do (load-file "/entries/erase1/erase1.clj") ((resolve 'erase1/-main) "gateway"))
    "erase-served" (do (load-file "/entries/erase1/erase1.clj") ((resolve 'erase1/-main) "gateway"))
    "seed-smoke" (load-file "/entries/w1/group/seed-smoke.clj")))

(let [start jetty/run-jetty]
  (try
    (with-redefs [jetty/run-jetty
                  (fn [handler opts]
                    (let [at-accept (promise)
                          configurator (:configurator opts)
                          server (start handler
                                        (assoc opts :join? false
                                               :configurator (fn [server]
                                                               (when configurator (configurator server))
                                                               (deliver at-accept (lr1r-common/unbound-at-accept)))))]
                      (try
                        (let [port (.getLocalPort (first (.getConnectors server)))
                              health (lr1r-common/http "GET" port "/health" nil)]
                          (reset! observed {:status (:status health) :json? (map? (:json health))
                                            :unbound (deref at-accept 0 nil)}))
                        (finally (.stop server)))
                      ;; Seed smoke would spawn its SDK client after this boundary. The health
                      ;; request above already proves its own listener served from this start.
                      (throw exit-marker)))]
      (launch!))
    (catch clojure.lang.ExceptionInfo e
      (when-not (identical? exit-marker e) (throw e)))))

(let [{:keys [status json? unbound]} @observed
      ok (and (= 200 status) json? (map? unbound) (empty? unbound))]
  (lr1r-common/summary "LR2_ENTRY"
    {:entry entry :status status :tracked (count lr1r-common/lazy-syms)
     :not-bound-at-accept (when (map? unbound) (count unbound)) :unbound unbound} ok)
  (shutdown-agents)
  (System/exit (if ok 0 1)))
