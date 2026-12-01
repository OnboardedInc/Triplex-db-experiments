;; [DX-LR1R] Q5: start the gateway as -main does (serve! on a private port, in its own thread) before a workload runs, so
;; the pinned build's hook has run (and the base's serve! has done what it does) when the workload's first request
;; arrives. b2-keys/gate.sh's paired phase loads paired.clj without serve!, so its pinned run never ran the hook.
(load-file "/review/common.clj")
(require 'triplex.gateway.main)
(future (try ((resolve 'triplex.gateway.main/serve!) @(resolve 'triplex.gateway.main/handler) 18080)
             (catch Throwable t (println "LR1R_SERVE_FAILED" (class t) (.getMessage t)))))
(assert (lr1r-common/wait-port 18080 90000))
(println "LR1R_SERVED_FIRST" (pr-str {:hook (some? (resolve 'triplex.gateway.main/load-answer-path!))
                                      :not-loaded (sort (distinct (map #(namespace (symbol %)) (keys (lr1r-common/not-bound)))))}))
