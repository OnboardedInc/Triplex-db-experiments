;; [DX-LR1R2] Q6: ha-shared serving real requests (the builder ran it only to its run-jetty). -main as ha1/stack.ts starts
;; it (HA1_SHARED_SCOPE, HA1_ADMIN_TOKEN; it binds 0.0.0.0:8080), in a fresh JVM. Records every lazily resolved symbol
;; not bound before -main and at the first accept, then: /health; a state read; a typed refusal (init without the admin
;; token, 409 AdminRequired); and LR1R_THREADS requests at once that fail untyped (fence with a non-numeric limit, admin
;; token given: 409 SharedTransactionError, whose message is reply/hidden's fixed text), the process's first failures.
;; Then the same with failures/note! throwing (its catch calls reply/hidden): what the caller gets.
(load-file "/review/common.clj")
(require 'triplex.gateway.main '[clojure.data.json :as json])
(import '[java.util.concurrent CyclicBarrier TimeUnit])
(def port 8080)
(def scope (System/getenv "HA1_SHARED_SCOPE"))
(def token (System/getenv "HA1_ADMIN_TOKEN"))
(def before (lr1r-common/not-bound))
(require 'triplex.gateway.ha-shared)
(future (try ((resolve 'triplex.gateway.ha-shared/-main)) (catch Throwable t (println "LR1R2_SHARED_FAILED" (class t) (.getMessage t)))))
(assert (lr1r-common/wait-port port 90000))
(def at-accept (dissoc (lr1r-common/not-bound) "triplex.gateway.layout-replay/run!"))
(def db-name ((resolve 'triplex.gateway.main/scope-name) scope))
(defn raw [path input & [admin]]
  (let [c ^java.net.HttpURLConnection (.openConnection (java.net.URL. (str "http://127.0.0.1:" port path)))]
    (.setRequestMethod c (if input "POST" "GET")) (.setReadTimeout c 30000)
    (when admin (.setRequestProperty c "x-ha1-admin" token))
    (when input (.setDoOutput c true) (.setRequestProperty c "Content-Type" "application/json")
          (with-open [o (.getOutputStream c)] (.write o (.getBytes (json/write-str input) "UTF-8"))))
    (let [status (.getResponseCode c) body (slurp (or (.getErrorStream c) (.getInputStream c)))
          parsed (try (json/read-str body) (catch Exception _ nil))]
      {:status status :type (.getContentType c) :code (get parsed "code") :json (map? parsed)
       :leak (boolean (re-find #"Exception|java\.lang\.|clojure\.lang\.|MARKER" body)) :text (subs body 0 (min 160 (count body)))})))
(defn- input [op & kvs] (into {"haDatabase" db-name "haAccount" "acct-a" "haGeneration" 1} (apply hash-map kvs)))
(def health (raw "/health" nil))
(def state (raw "/ha1/shared/state" (input "state")))
(def typed (raw "/ha1/shared/init" (input "init" "mode" "serving" "source" db-name)))
(def threads (Long/parseLong (or (System/getenv "LR1R_THREADS") "16")))
(def burst (let [b (CyclicBarrier. (int threads))
                 fs (doall (for [_ (range threads)]
                             (future (.await b 10 TimeUnit/SECONDS)
                                     (raw "/ha1/shared/fence" (input "fence" "limit" "x" "verified" 0 "digest" "d" "dest" "x") true))))]
             (mapv deref fs)))
(def note-throws
  (let [v (resolve 'triplex.gateway.failures/note!) orig (.getRawRoot ^clojure.lang.Var v)]
    (alter-var-root v (constantly (fn [& _] (throw (IllegalStateException. "note failed MARKER-SHARED")))))
    (try (raw "/ha1/shared/fence" (input "fence" "limit" "x" "verified" 0 "digest" "d" "dest" "x") true)
         (finally (alter-var-root v (constantly orig))))))
(println "LR1R2_SHARED" (pr-str {:before (count before) :at-accept at-accept :health (select-keys health [:status :json])
                                 :state (select-keys state [:status :code :json :text]) :typed (select-keys typed [:status :code :json])}))
(println "LR1R2_SHARED_BURST" (pr-str (frequencies (map #(select-keys % [:status :code :json :leak :text]) burst))))
(println "LR1R2_SHARED_NOTE_THROWS" (pr-str note-throws))
(lr1r-common/summary "LR1R2_SHARED_SUMMARY"
  {:not-bound-before (count before) :not-bound-at-accept (count at-accept) :health (:status health) :state (:status state)
   :typed [(:status typed) (:code typed)] :burst-typed (count (filter #(and (= 409 (:status %)) (= "SharedTransactionError" (:code %)) (not (:leak %))) burst))
   :burst threads :note-throws [(:status note-throws) (:json note-throws) (:leak note-throws)]}
  (and (empty? at-accept) (= 200 (:status health)) (every? #(and (= 409 (:status %)) (not (:leak %))) burst)))
(shutdown-agents)
(System/exit 0)
