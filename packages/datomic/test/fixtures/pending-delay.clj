(require '[ring.adapter.jetty :as jetty]
         '[triplex.gateway.main :as gateway]
         '[triplex.gateway.scope :as scope])

;; [DX-SDK7] Why: release the real declaration only after the SDK sees its refusal.
;; Rejected: timing the history scan (a fast scan can finish before the test sends).
(let [checks (atom {})
      holding (requiring-resolve 'triplex.gateway.removal-commit/holding-values)
      policy (requiring-resolve 'triplex.gateway.removal-commit/stored-policy)
      scan @holding
      serve jetty/run-jetty
      attribute ":fixture/sdk7-pending"]
  (with-redefs-fn
    {holding (fn [db attrs limit]
               (when (some #{attribute} attrs)
                 (let [name (scope/name-for (gateway/stored-scope db))
                       resume (promise)]
                   (assert (= [attribute] (get (@policy db) "pending")))
                   (swap! checks assoc name resume)
                   (try
                     (when-not (= name (deref resume 25000 nil))
                       (throw (ex-info "Pending declaration fixture timed out" {:database name})))
                     (finally (swap! checks dissoc name)))))
               (scan db attrs limit))
     #'jetty/run-jetty
     (fn [handler options]
       (serve (fn [{:keys [uri request-method] :as request}]
                (if-let [[_ name] (re-matches #"/test/sdk7/declaration/(s2-[A-Za-z0-9_-]+)" uri)]
                  (if-let [resume (get @checks name)]
                    (case request-method
                      :get {:status 200 :body name}
                      :post (do (deliver resume name) {:status 204})
                      {:status 405})
                    {:status 404})
                  (handler request)))
              options))}
    gateway/-main))
