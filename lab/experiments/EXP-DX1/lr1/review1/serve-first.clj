;; [DX-LR2] Why: run the paired workload after a real serve! warmup on both builds.
;; Rejected: calling the loader directly (the production startup order would go untested).
(load-file "/review/common.clj")
(require '[triplex.gateway.main :as gateway])
(future (gateway/serve! gateway/handler 18080))
(assert (lr1r-common/wait-port 18080 90000) "serve! never opened its listener")
(let [r (lr1r-common/http "GET" 18080 "/health" nil)]
  (assert (and (= 200 (:status r)) (map? (:json r))) "serve! did not answer health"))
(println "LR1R_SERVED_FIRST" (pr-str {:not-bound (count (lr1r-common/unbound-at-accept))}))
