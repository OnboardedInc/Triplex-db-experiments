;; [DX-ERA3 ninth review, part A questions 2 and 3] One gateway served over HTTP (in-memory Datomic, the file removal
;; authority, the options the container's environment gives), with every request's calls counted: every function of
;; datomic.api, and every function of the gateway namespaces that read the removal authority, the removal rule, the
;; protection policy or the key store. A call is counted only on the thread serving a request (and what it conveys),
;; so the key-shred thread and the sampler are not. One JSON line per request in /out/counts.jsonl:
;;   {"i" n "method" .. "uri" .. "status" .. "counts" {"ns/fn" calls ..}}
;; Started by era3/sdkdiff.sh; GET /era3-count-reset clears nothing and only marks a boundary line in the file.
(ns era3-gwcount
  (:require [clojure.data.json :as json]))

(require 'triplex.gateway.main)

(def ^:dynamic *acc* nil)

(def counted-namespaces
  '[datomic.api triplex.gateway.privacy triplex.gateway.erase triplex.gateway.envelope triplex.gateway.scope
    triplex.gateway.removal-scope triplex.gateway.removal-commit triplex.gateway.removal-repair
    triplex.gateway.removal-ack triplex.gateway.removal-drops triplex.gateway.subject-create
    triplex.gateway.account-claims])

(defn- wrap! [ns-sym]
  (when (find-ns ns-sym)
    (doseq [[s v] (ns-interns ns-sym)
            :let [f @v m (meta v)]
            ;; a function with primitive arguments or result is called through its primitive interface (invokePrim):
            ;; a wrapper would not implement it, so such functions are not counted (none reads the database)
            :when (and (fn? f) (not (:macro m)) (not (:dynamic m)) (not (instance? clojure.lang.MultiFn f))
                       (not (some #(.startsWith (.getName ^Class %) "clojure.lang.IFn$") (supers (class f)))))]
      (let [k (str ns-sym "/" s)]
        (alter-var-root v (fn [g] (fn [& args] (when-let [a *acc*] (swap! a update k (fnil inc 0))) (apply g args))))))))

;; the namespaces the gateway resolves lazily, loaded now so their functions are counted from the first request (each
;; only where the source has it)
(doseq [n '[triplex.gateway.account-claims triplex.gateway.removal-commit triplex.gateway.removal-repair triplex.gateway.removal-ack]]
  (try (require n) (catch java.io.FileNotFoundException _ nil)))
(doseq [n counted-namespaces] (wrap! n))
;; the first 8 failures the gateway notes (failures/note!) printed whole on stderr, for the review's own diagnosis
(def noted (atom 0))
(when (try (require 'triplex.gateway.failures) true (catch Exception _ false))
  (alter-var-root (resolve 'triplex.gateway.failures/note!)
    (fn [g] (fn [where name e]
              (when (<= (swap! noted inc) 8)
                (binding [*out* *err*] (println "ERA3_NOTE" where name) (when (instance? Throwable e) (.printStackTrace ^Throwable e))))
              (g where name e)))))
(println "ERA3_GWCOUNT wrapped" (vec (filter find-ns counted-namespaces)))

(def out (java.io.FileWriter. "/out/counts.jsonl" true))
(def seq-no (atom 0))

(alter-var-root #'triplex.gateway.main/handler
  (fn [h]
    (fn [request]
      (if (= "/era3-count-mark" (:uri request))
        (do (locking out (.write out (str (json/write-str {"mark" (:query-string request)}) "\n")) (.flush out))
            {:status 200 :headers {"Content-Type" "text/plain"} :body "ok"})
        (let [a (atom {})
              response (binding [*acc* a] (h request))]
          (locking out
            (.write out (str (json/write-str {"i" (swap! seq-no inc) "method" (name (:request-method request)) "uri" (:uri request)
                                              "status" (:status response) "counts" (into (sorted-map) @a)}) "\n"))
            (.flush out))
          response)))))

(println "ERA3_GWCOUNT serving")
(triplex.gateway.main/-main "8080")
