(require '[triplex.gateway.main :as gateway] '[ring.adapter.jetty :as jetty] '[clojure.string :as str])
;; [DX-LR2] Why: this peer starts Jetty directly. Rejected: loading on its first read failure.
(gateway/load-answer-path!)
(defn read-peer [req]
  (if (some #(str/ends-with? (:uri req) %) ["/transact" "/delete" "/request-index"])
    {:status 405 :headers {"Content-Type" "application/json"} :body "{}"}
    (gateway/handler req)))
(jetty/run-jetty read-peer {:port 8081 :host "0.0.0.0" :join? true :min-threads 8 :max-threads 128})
