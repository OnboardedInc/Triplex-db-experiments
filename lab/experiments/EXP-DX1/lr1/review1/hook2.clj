;; [DX-LR2] Why: count real namespace file loads from the two startup callers in each round.
;; Rejected: checking only the resulting vars (two loads can still leave all of them bound).
(load-file "/review/common.clj")
(require '[triplex.gateway.main :as main] '[clojure.string :as str])
(import '[java.util.concurrent CyclicBarrier TimeUnit])

(def targets main/answer-path-namespaces)
(def expected (set (map #(str "/" (-> (str %) (str/replace "." "/") (str/replace "-" "_"))) targets)))

(defn- load-at-barrier [barrier]
  (.await barrier 10 TimeUnit/SECONDS)
  (let [out (java.io.StringWriter.)]
    (binding [*out* out clojure.core/*loading-verbosely* true] (main/load-answer-path!))
    (filterv expected (re-seq #"/triplex/gateway/[a-z_]+" (str out)))))

(defn- round []
  (doseq [n targets :when (find-ns n)] (lr1r-common/unload! n))
  (let [barrier (CyclicBarrier. 2)
        a (future (load-at-barrier barrier))
        b (future (load-at-barrier barrier))]
    (frequencies (concat @a @b))))

(let [rounds (Long/parseLong (or (System/getenv "LR1R_ROUNDS") "60"))
      results (vec (repeatedly rounds round))
      doubled (count (filter #(some (fn [n] (> n 1)) (vals %)) results))
      incomplete (count (remove #(= (zipmap expected (repeat 1)) %) results))
      ok (and (pos? rounds) (= 0 doubled incomplete))]
  (lr1r-common/summary "LR1R_HOOK2" {:rounds rounds :double doubled :not-exactly-once incomplete
                                    :first-mismatch (first (remove #(= (zipmap expected (repeat 1)) %) results))} ok)
  (shutdown-agents)
  (System/exit (if ok 0 1)))
