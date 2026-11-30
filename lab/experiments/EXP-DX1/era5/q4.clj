(ns era5-q4
  "[DX-ERA5, fourth review, question 4] Instruments gate (e)'s schedules (era4/races.clj, unchanged) to find where the
  series' 409 OperationDuplicate comes from: every transact request the gateway decodes (write-wire/open) and every
  storage/commit! call is counted per operation ID; a second request, or a second commit of one request, prints a
  Q4_ line with the thread, the counts and the stack. A re-plan after the database moved to the commit boundary
  (removal-commit/boundary-moved? answering true) prints too. Loaded after races.clj (era5/q4.sh)."
  (:require [triplex.gateway.storage :as storage] [triplex.gateway.write-wire :as write-wire]
            [triplex.gateway.removal-commit :as rc]))

(def requests (atom {}))
(def commits (atom {}))
(defn- frames [^Throwable t]
  (->> (.getStackTrace t) (map str) (filter #(re-find #"triplex|era[0-9]|wfix1|act9" %)) (take 18) vec))
(defn- op-of [input] (when (map? input) (get input "operationId")))
(defn install! []
  (let [open write-wire/open commit storage/commit! moved? rc/boundary-moved?]
    (alter-var-root #'write-wire/open
      (fn [_] (fn [name input]
                (when-let [op (op-of input)]
                  (let [n (get (swap! requests update op (fnil inc 0)) op)]
                    (when (> n 1)
                      (println "Q4_SECOND_REQUEST" (pr-str {:op op :requests n :thread (.getName (Thread/currentThread))
                                                            :stack (frames (Throwable.))})))))
                (open name input))))
    (alter-var-root #'storage/commit!
      (fn [_] (fn [name conn db input]
                (when-let [op (op-of input)]
                  (let [n (get (swap! commits update op (fnil inc 0)) op)]
                    (when (> n 1)
                      (println "Q4_SECOND_COMMIT" (pr-str {:op op :commits n :requests (get @requests op)
                                                           :thread (.getName (Thread/currentThread)) :stack (frames (Throwable.))})))))
                (commit name conn db input))))
    (alter-var-root #'rc/boundary-moved?
      (fn [_] (fn [conn state answer]
                (let [r (moved? conn state answer)]
                  (when r (println "Q4_BOUNDARY_MOVED" (pr-str {:status (:status answer) :thread (.getName (Thread/currentThread))})))
                  r))))
    (println "Q4_INSTALLED")))
(install!)
