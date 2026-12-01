;; [DX-ERA6, the load hook's second commit; lr1/REVIEW-1.md Q8 point 3] removal-commit's stored function loaded at start
;; (the hook, after main) against loaded at the first removal (after every other namespace a running gateway loads
;; lazily: the hook's six, then the removal line's others). ORDER=start or ORDER=first-removal. Prints the SHA-256 of
;; the function's text as Datomic stores it (lang, params, requires, code), and of the code form.
(require 'triplex.gateway.main '[datomic.api :as d])
(import '[java.security MessageDigest])
(defn- sha [^String s] (apply str (map #(format "%02x" %) (.digest (MessageDigest/getInstance "SHA-256") (.getBytes s "UTF-8")))))
(case (System/getenv "ORDER")
  "start" ((resolve 'triplex.gateway.main/load-answer-path!))
  "first-removal" (do (doseq [n '[triplex.gateway.reply triplex.gateway.outcome triplex.gateway.failures
                                  triplex.gateway.account-claims triplex.gateway.key-pool triplex.gateway.import-bound
                                  triplex.gateway.removal-ack triplex.gateway.removal-repair]]
                        (require n))
                      (require 'triplex.gateway.removal-commit)))
(let [code @(resolve 'triplex.gateway.removal-commit/commit-code)
      f (d/function {:lang :clojure :params '[db scope payload] :requires '[[datomic.api :as d] [clojure.data.json :as json]]
                     :code code})]
  (println "ERA6_COMMIT_FN" (System/getenv "ORDER") (pr-str {:fn (sha (pr-str [(:lang f) (:params f) (:requires f) (:imports f) (str (:code f))]))
                                                             :code (sha (pr-str code))
                                                             :ident (str @(resolve 'triplex.gateway.removal-commit/commit-ident))})))
(shutdown-agents)
(System/exit 0)
