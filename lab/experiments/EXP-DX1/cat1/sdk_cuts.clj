(ns catalogue-sdk-cuts
  (:require [catalogue-oracle :as oracle]
            [clojure.data.json :as json]
            [datomic.api :as d]
            [triplex.gateway.erase :as erase]
            [triplex.gateway.main :as main]
            [triplex.gateway.storage :as store]))

;; [DX-CAT2] Why: bind each application phase to its recorded native cut. Rejected: comparing only the last state.
(defn compare-cuts! [path]
  (let [cuts (json/read-str (slurp path))
        labels ["SDK import clock" "plain SDK" "previous assertion retired" "nested SDK" "SPI beside journaled command"
                "claim only" "SDK aborted stage" "nested name bound open" "nested name bound accepted"
                "nested name bound refused" "ticketed derived write" "installed account" "Publish"
                "settlement values open" "settlement notices open" "settlement values frame" "settlement notices frame"]
        starts {"settlement values frame" "settlement values open" "settlement notices frame" "settlement notices open"}
        by-label (into {} (map (fn [cut] [(get cut "label") cut])) cuts)]
    (oracle/same! "SDK phases" labels (mapv (fn [cut] (get cut "label")) cuts))
    (doseq [{:strs [label db t position expected]} cuts]
      (let [conn (main/connection (main/db-uri db))
            latest (erase/sync! conn)
            cut (d/as-of latest t)
            declared (if (= label "ticketed derived write") #{":fixture/protected"} #{})]
        (oracle/same! "exact SDK position" position (store/head-position cut))
        (oracle/compare-cut! label cut declared (when expected (set expected)))
        (when (= label "nested name bound accepted")
          ;; [DX-CAT2] Why: prove both nested saves reached one physical frame. Rejected: comparing membership alone.
          (let [rows (filter :added (d/datoms (d/history cut) :aevt :triplex.entity/row))
                attributes (group-by (comp oracle/field :v) rows)]
            (oracle/same! "256 accepted attribute rows" 256 (count expected))
            (doseq [name expected]
              (oracle/same! "one physical frame for each accepted name" [(d/t->tx t)] (mapv :tx (get attributes name))))))
        (when (= label "nested name bound refused")
          (let [accepted (by-label "nested name bound accepted")]
            (oracle/same! "refused frame left the same native cut" [db t position]
                          (mapv accepted ["db" "t" "position"]))))
        ;; [DX-CAT2] Why: settlement can emit several physical frames. Rejected: comparing the terminal cursor alone.
        (when-let [start (by-label (starts label))]
          (oracle/same! "settlement destination" db (get start "db"))
          (when-not (< (get start "t") t) (throw (ex-info "Settlement did not advance its destination" {})))
          (doseq [frame (d/tx-range (d/log conn) (inc (get start "t")) t)]
            (oracle/compare-cut! "intermediate settlement frame" (d/as-of latest (:t frame)) #{} nil)))))
    (println "DX-CAT2 SDK writer cuts matched")))

(when-let [path (System/getenv "DX_CAT2_SDK_CUTS")]
  (compare-cuts! path)
  (shutdown-agents)
  (System/exit 0))
