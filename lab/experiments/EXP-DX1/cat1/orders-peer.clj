(ns catalogue-orders-peer
  (:require [clojure.java.io :as io]
            [datomic.api :as d]
            [triplex.gateway.envelope :as envelope]
            [triplex.gateway.main]
            [triplex.gateway.removal-commit :as removal]
            [triplex.gateway.storage :as storage]))

(def phase (System/getenv "DX_CAT2_ORDERS_PHASE"))

(defn- hold! [data]
  ;; [DX-CAT2] Why: observe the production transaction boundary before releasing or stopping this peer.
  ;; Rejected: a sleep in the caller, which cannot prove the request reached the boundary.
  (let [marker (io/file "/run" (str "catalogue-orders-" phase ".edn"))
        temporary (io/file (str marker ".next"))
        release (io/file (str marker ".release"))]
    (spit temporary (pr-str data))
    (assert (.renameTo temporary marker))
    (loop [remaining 3000]
      (when-not (.isFile release)
        (assert (pos? remaining) "Controller did not release the peer")
        (Thread/sleep 10)
        (recur (dec remaining))))))

(case phase
  "orders" (do
             ;; [DX-CAT2] Why: use the existing optimistic sealed writer in this controlled peer.
             ;; Rejected: holding the file-backed route's scope lock across the staged order (the declaration cannot begin).
             ;; The fixture still uses the real file authority, writer and native fence.
             (when-not (envelope/shared?)
               (alter-var-root #'envelope/shared? (fn [_] (constantly true))))
             (alter-var-root #'storage/submit!
               (fn [original]
                 (fn [conn data input timeline & plans]
                   (when (= "held-old-plan" (get input "operationId"))
                     (hold! {:operation (get input "operationId") :t (d/basis-t (d/db conn))}))
                   (apply original conn data input timeline plans)))))
  ("stop-clean" "stop-mixed")
  (alter-var-root #'removal/pending-add!
    (fn [original]
      (fn [conn db policy fields & batches]
        (let [after (apply original conn db policy fields batches)]
          (when (some #{(str ":" phase)} fields)
            (hold! {:t (d/basis-t after) :batch (get (removal/stored-policy after) "pendingBatch")}))
          after))))
  "stop-copy"
  (alter-var-root #'removal/copy-follows!
    (fn [original]
      (fn [name db]
        (let [policy (removal/stored-policy db)]
          (when (some #{":stop-copy"} (get policy "added"))
            (hold! {:t (d/basis-t db) :policy policy})))
        (original name db))))
  (throw (ex-info "Unknown orders phase" {})))
