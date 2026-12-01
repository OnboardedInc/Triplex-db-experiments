;; [DX-ACT12R] The checkout's gateway on an in-memory Datomic for act12/review1-routes.ts (REVIEW-1.md section 4), with
;; nothing else loaded (the builder's serve.clj also dumps datoms; the review's driver reads only through the routes).
;; /out/stop ends it.
(require '[triplex.gateway.main :as main])
(future (main/serve! main/handler 8080))
(loop []
  (if (.exists (java.io.File. "/out/stop"))
    (System/exit 0)
    (do (Thread/sleep 200) (recur))))
