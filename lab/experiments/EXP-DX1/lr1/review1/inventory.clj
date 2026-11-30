(ns lr1r-inventory
  "[DX-LR1R] Q1 and Q3 in one fresh JVM: every symbol the gateway resolves lazily (the 34 distinct symbols of the 62
  requiring-resolve sites, from grep on the pinned source, and account-claims' 9 install sites), whether its namespace
  is loaded after (require 'triplex.gateway.main) and after main/load-answer-path!, and whether the var then exists and
  is bound; what the hook loads besides the six; the threads the hook starts; whether it wraps datomic.api/transact;
  and how Clojure's require and requiring-resolve lock (the image's Clojure)."
  (:require [clojure.string :as str] [clojure.repl :as repl]))

(def syms
  '[datomic.config/prefetch-enabled? triplex.gateway.account-claims/account-for triplex.gateway.account-claims/apply-ids
    triplex.gateway.account-claims/check-ids! triplex.gateway.account-claims/find-claim triplex.gateway.account-claims/installing
    triplex.gateway.account-claims/on? triplex.gateway.account-claims/plain triplex.gateway.account-claims/route-data
    triplex.gateway.account-claims/route-plan triplex.gateway.account-claims/setting-t triplex.gateway.account-claims/stored-command
    triplex.gateway.account-claims/stored-ids triplex.gateway.account-claims/turn-on! triplex.gateway.at-least/await!
    triplex.gateway.failures/note! triplex.gateway.group/persisted-account triplex.gateway.import-bound/bound!
    triplex.gateway.import-bound/read-set! triplex.gateway.import-bound/removal-families triplex.gateway.key-pool/provision!
    triplex.gateway.key-pool/take-key-refilled! triplex.gateway.layout-replay/run! triplex.gateway.outcome/decided?
    triplex.gateway.outcome/fence! triplex.gateway.outcome/kind triplex.gateway.outcome/route-status triplex.gateway.outcome/unknown
    triplex.gateway.reply/commit-message triplex.gateway.reply/hidden triplex.gateway.reply/message
    triplex.gateway.subject-create/family-removed-at triplex.gateway.subject-create/record-families?
    triplex.gateway.subject-create/removed-creation?
    ;; account_claims.clj install-sites (alter-var-root (requiring-resolve sym)) at its load
    triplex.gateway.commit/install-base! triplex.gateway.commit/install! triplex.gateway.group/install!
    triplex.gateway.subject-save/install! triplex.gateway.owner-layout/install! triplex.gateway.general-prefetch/install!
    triplex.gateway.subject-hints/install! triplex.gateway.subject-owners/install! triplex.gateway.subject-create/install!])

(defn- libs [] (set (loaded-libs)))
(defn- threads [] (set (map #(.getName ^Thread %) (keys (Thread/getAllStackTraces)))))
(defn- state [s]
  (let [n (symbol (namespace s))]
    (cond (not (contains? (libs) n)) (if (find-ns n) :ns-exists-not-in-loaded-libs :not-loaded)
          :else (if-let [v (resolve s)] (if (.isBound ^clojure.lang.Var v) :bound :UNBOUND) :MISSING))))

(println "LR1R_CLOJURE" (clojure-version))
(println "LR1R_REQUIRE_LOCK" (try (some? (.get (.getField clojure.lang.RT "REQUIRE_LOCK") nil)) (catch Throwable t (str "absent " (class t)))))
(println "LR1R_SRC_REQUIRING_RESOLVE" (pr-str (repl/source-fn 'clojure.core/requiring-resolve)))
(println "LR1R_SRC_SERIALIZED_REQUIRE" (pr-str (repl/source-fn 'clojure.core/serialized-require)))
(println "LR1R_SRC_LOAD_ONE" (pr-str (repl/source-fn 'clojure.core/load-one)))
(println "LR1R_SRC_LOAD_LIB_HAS_LOCK" (boolean (re-find #"locking|REQUIRE_LOCK" (or (repl/source-fn 'clojure.core/load-lib) ""))))

(def t0 (threads))
(def tx0 (.getRawRoot #'clojure.core/load))
(require 'triplex.gateway.main)
(def l1 (libs)) (def t1 (threads))
(def transact-1 (.getRawRoot ^clojure.lang.Var (resolve 'datomic.api/transact)))
(def after-main (into (sorted-map) (for [s syms] [(str s) (state s)])))
(def hook (resolve 'triplex.gateway.main/load-answer-path!))
(when hook (@hook))
(def l2 (libs)) (def t2 (threads))
(def transact-2 (.getRawRoot ^clojure.lang.Var (resolve 'datomic.api/transact)))
(def after-hook (into (sorted-map) (for [s syms] [(str s) (state s)])))
(println "LR1R_HOOK" (some? hook))
(println "LR1R_GATEWAY_NS_AFTER_MAIN" (count (filter #(str/starts-with? (str %) "triplex.gateway") l1)))
(println "LR1R_NOT_LOADED_AFTER_MAIN" (pr-str (sort (distinct (keep (fn [[k v]] (when (not= v :bound) (namespace (symbol k)))) after-main)))))
(println "LR1R_NOT_BOUND_AFTER_HOOK" (pr-str (into (sorted-map) (remove (fn [[_ v]] (= v :bound)) after-hook))))
(println "LR1R_HOOK_LOADED" (pr-str (sort (map str (remove l1 l2)))))
(println "LR1R_THREADS_BY_MAIN" (pr-str (sort (remove t0 t1))))
(println "LR1R_THREADS_BY_HOOK" (pr-str (sort (remove t1 t2))))
(println "LR1R_TRANSACT_WRAPPED_BY_HOOK" (not (identical? transact-1 transact-2)))
(println "LR1R_SUMMARY" (pr-str {:hook (some? hook) :not-bound-after-hook (count (remove (fn [[_ v]] (= v :bound)) after-hook))}))
(shutdown-agents)
(System/exit 0)
