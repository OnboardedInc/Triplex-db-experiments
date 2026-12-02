(ns triplex.gateway.ha-observer
  (:require [datomic.api :as d] [triplex.gateway.main :as main] [triplex.gateway.storage :as storage]
            [clojure.string :as str] [ring.adapter.jetty :as jetty]))

;; [DX-HA1] Why: observe the live peer's own index and native receipts at one immutable cut. Rejected: opening a second peer and reporting its cache or log as the serving peer's.
(defn observation [req db-name op]
  (let [conn (main/connection (main/db-uri db-name)) db (d/db conn)
        body (when (= :post (:request-method req)) (main/request-json (:body req)))]
    (case op
      "state" (main/response 200 {:database db-name :basis (str (d/basis-t db))
                    :indexBasis (some-> (:indexBasisT db) str)
                    :position (str (storage/head-position db-name db))})
      "sync" (let [v (deref (d/sync conn) 250 ::timeout)]
               (main/response (if (= v ::timeout) 503 200) (if (= v ::timeout)
                 {:code "SyncTimeout"} {:database db-name :basis (str (d/basis-t v))})))
      ;; [DX-LR2, review F6] Why: a malformed request is refused with a typed 400. Rejected: assert (an Error, which
      ;; left every catch and reached Jetty's page with its text).
      "operations" (let [ids (get body "ids")]
                     (if-not (and (vector? ids) (<= 1 (count ids) 512) (every? string? ids))
                       (main/response 400 {:code "InvalidValue" :message "ids must be a list of 1 to 512 strings"})
                       (main/response 200 {:database db-name :operations (mapv #(storage/operation db %) ids)}))))))
(defn -main [& _]
  ;; [DX-LR2] Why: with HA1_FLEET_HTTP=1 (failover option B: every write, read and standby gateway) this starts Jetty
  ;; without serve!, so the answer path loads here, before the first accept; serve! calling it again is a no-op.
  ;; Rejected: relying on serve! (fleet mode never calls it).
  (main/load-answer-path!)
  (let [base main/handler fleet? (= "1" (System/getenv "HA1_FLEET_HTTP"))]
    ;; [DX-LR2, review F6] Why: Jetty is given this wrapper, so its own routes (/health, /ha1) are outside main/handler's
    ;; last guard: any Throwable from them (an Error, reply/hidden or failures/note! throwing) answers main's fixed text.
    ;; Rejected: catch Exception only (an Error, or a failing catch, reached Jetty's page with its class and message).
    (with-redefs [main/handler (fn [req]
     (try
      (if (and fleet? (= :get (:request-method req)) (= "/health" (:uri req)))
        (main/response 200 {:datomicVersion "1.0.7745" :gatewaySourceHash (System/getenv "GATEWAY_SOURCE_SHA256")})
        (if-let [[_ name op] (re-matches #"/ha1/(s2-[A-Za-z0-9_-]+)/(state|sync|operations)" (:uri req))]
          (try (observation req name op)
               (catch Exception e (main/response 503 {:code "ObservationUnavailable" :message ((requiring-resolve 'triplex.gateway.reply/hidden) "ha1-observation" name e)})))
          (base req)))
      (catch Throwable t (main/last-answer "ha1-observer" t))))]
      ;; [DX-HASYNC1] Why: fleet URIs each have their own SQL account, and each cell proves data readiness separately.
      ;; Rejected: creating a health database and listing every database through one nonexistent SQL account.
      ;; [DX-ERA7, the ninth review's V5] a fleet gateway starts the removal's background work itself (serve! does it
      ;; for every other entry): without it a removed value's key was never deleted on option B's gateways
      (if fleet?
        (do (main/start-fleet-removal-work!)
            (when (System/getenv "TX2_RELEASE_PROFILE") ((requiring-resolve 'triplex.gateway.release-profile/print-settings!)))
            (jetty/run-jetty main/handler {:port 8080 :host "0.0.0.0" :join? true :min-threads 8 :max-threads 512}))
        (main/-main)))))
