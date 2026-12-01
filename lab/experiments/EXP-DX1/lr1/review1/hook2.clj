;; [DX-LR1R] Q2: is main/load-answer-path! safe when two threads call it at once (two serve! in one JVM, as test
;; harnesses do), and does it serialise with a lazy lookup that runs beside it? Each round unloads the six namespaces
;; (a fresh process's state), then three threads start together at a barrier: A and B run the hook, C runs the answer
;; path's own lookup and call, ((requiring-resolve 'triplex.gateway.reply/message) typed-refusal nil). Loads are counted
;; per file from Clojure's own *loading-verbosely* lines (thread-bound). Reported per arm:
;; - double: rounds in which some namespace file was loaded twice (both hooks loaded it);
;; - claims-double: rounds in which account_claims.clj was loaded twice, so its defonce wrapped datomic.api/transact
;;   and the nine install functions twice (checked once by counting repair! calls in one wrapped transact);
;; - c-lost: rounds in which C called reply/message unbound (IllegalStateException).
;; Arms: "hook" = main/load-answer-path! as pinned; "locked" = the same requires under clojure.lang.RT/REQUIRE_LOCK (the
;; lock requiring-resolve's serialized-require takes), the smallest change this review would accept.
(load-file "/review/common.clj")
(require 'triplex.gateway.main '[datomic.api :as d])
(import '[java.util.concurrent CyclicBarrier TimeUnit])
(def six '[triplex.gateway.reply triplex.gateway.outcome triplex.gateway.failures triplex.gateway.account-claims
           triplex.gateway.key-pool triplex.gateway.import-bound])
(def hook (or (resolve 'triplex.gateway.main/load-answer-path!) (throw (ex-info "no hook on this build" {}))))
(defn locked-hook [] (locking clojure.lang.RT/REQUIRE_LOCK (doseq [n six] (require n))))
(defn- run-verbose [f]
  (let [w (java.io.StringWriter.)]
    (binding [*out* w clojure.core/*loading-verbosely* true] (f))
    (vec (re-seq #"/triplex/gateway/[a-z_]+" (str w)))))
(defn- round [arm]
  (doseq [n six] (when (find-ns n) (lr1r-common/unload! n)))
  (let [barrier (CyclicBarrier. 3)
        go (fn [f] (future (.await barrier 10 TimeUnit/SECONDS) (f)))
        h (if (= arm "locked") locked-hook @hook)
        a (go #(run-verbose h)) b (go #(run-verbose h))
        c (go #(try ((requiring-resolve 'triplex.gateway.reply/message) (ex-info "typed" {:status 409 :code "X"}) nil)
                    (catch Throwable t (str (class t) ": " (.getMessage t)))))
        loads (frequencies (concat @a @b))]
    {:double (some #(> % 1) (vals loads)) :claims (get loads "/triplex/gateway/account_claims" 0)
     :c (if (= "typed" @c) :typed @c)}))
(defn- repair-layers
  "How many wrappers of datomic.api/transact from the current account-claims load run in one install transaction."
  []
  (let [n (atom 0) ac 'triplex.gateway.account-claims
        repair (resolve (symbol (str ac) "repair!")) installing (resolve (symbol (str ac) "*installing*"))
        uri (str "datomic:mem://lr1r-layers-" (System/nanoTime))]
    (d/create-database uri)
    (let [conn (d/connect uri) orig @repair]
      (with-redefs-fn {repair (fn [c db] (swap! n inc) (orig c db))}
        #(with-bindings {installing true} @(d/transact conn [])))
      @n)))
(def rounds (Long/parseLong (or (System/getenv "LR1R_ROUNDS") "60")))
(doseq [arm ["hook" "locked"]]
  (let [rs (vec (for [_ (range rounds)] (round arm)))
        layers (do (doseq [n six] (when (find-ns n) (lr1r-common/unload! n)))
                   (let [barrier (CyclicBarrier. 2) h (if (= arm "locked") locked-hook @hook)
                         fs [(future (.await barrier) (h)) (future (.await barrier) (h))]]
                     (run! deref fs))
                   (repair-layers))]
    (lr1r-common/summary "LR1R_HOOK2"
      {:arm arm :rounds rounds :double (count (filter :double rs)) :claims-double (count (filter #(> (:claims %) 1) rs))
       :c-lost (count (remove #(= :typed (:c %)) rs)) :c-first-lost (first (remove #(= :typed %) (map :c rs)))
       :repair-layers-after-one-concurrent-pair layers}
      true)))
(shutdown-agents)
(System/exit 0)
