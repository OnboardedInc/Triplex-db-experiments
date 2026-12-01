;; DX-ACT10 review of DX-TH1: does the repaired feed-test http-route still fail on a wrong reply? The handler is wrapped
;; so its reply is changed after the route answers; each mutant runs the test var alone and prints its counters.
(require 'clojure.test 'triplex.gateway.feed-test 'triplex.gateway.main '[clojure.data.json :as json])
(def orig @#'triplex.gateway.main/handler)
(defn- body-map [resp] (json/read-str (String. ^bytes (:body resp) "UTF-8")))
(defn- with-body [resp m] (assoc resp :body (.getBytes ^String (json/write-str m) "UTF-8")))
(def mutants
  [["unchanged" identity]
   ["nextT 103" #(with-body % (assoc (body-map %) "nextT" "103"))]
   ["nextT missing" #(with-body % (dissoc (body-map %) "nextT"))]
   ["database s2-Zh" #(with-body % (assoc (body-map %) "database" "s2-Zh"))]
   ["status 500" #(assoc % :status 500)]
   ["body as a string" #(update % :body (fn [b] (String. ^bytes b "UTF-8")))]
   ["body not JSON" #(assoc % :body (.getBytes "not json" "UTF-8"))]])
(doseq [[label f] mutants]
  (let [counters (with-redefs [triplex.gateway.main/handler (fn [req] (f (orig req)))]
                   (binding [clojure.test/*report-counters* (ref clojure.test/*initial-report-counters*)
                             clojure.test/*test-out* (java.io.StringWriter.)]
                     (clojure.test/test-vars [#'triplex.gateway.feed-test/http-route])
                     @clojure.test/*report-counters*))]
    (println "TH1R_MUTANT" (pr-str label) (pr-str (select-keys counters [:pass :fail :error])))))
(shutdown-agents)
(System/exit 0)
