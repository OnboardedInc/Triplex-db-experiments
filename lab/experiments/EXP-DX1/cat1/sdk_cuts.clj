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
      labels ["SDK import clock" "plain SDK" "previous assertion retired" "nested SDK" "SPI beside journaled command" "claim only" "SDK aborted stage"
              "installed account" "Publish" "ticketed derived write" "settlement frame"]]
  (oracle/same! "SDK phases" labels (mapv (fn [cut] (get cut "label")) cuts))
  (doseq [{:strs [label db t position expected]} cuts]
    (let [latest (erase/sync! (main/connection (main/db-uri db)))
          cut (d/as-of latest t)]
      (oracle/same! "exact SDK position" position (store/head-position cut))
      (oracle/compare-cut! label cut #{":fixture/protected"} (when expected (set expected)))))
    (println "DX-CAT2 SDK writer cuts matched")))

(when-let [path (System/getenv "DX_CAT2_SDK_CUTS")]
  (compare-cuts! path)
  (shutdown-agents)
  (System/exit 0))
