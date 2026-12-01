(ns rd8-r1-state
  "[DX-RD6 review of DX-RD8] What a JVM holds after loading the gateway, printed as one DX-RD8R1_STATE line:
  mode main loads triplex.gateway.main (as every product gateway does); mode peer loads only the read code a peer tool
  loads (storage, reach, reach-late, lean), without main.clj. Then: the two option vars, whether the guard namespace is
  loaded, which function group-cut/member-at holds (the guard's, the group-cut original the guard saved, or the class
  name), and the keys of pinned/stats (the guard adds cutLookupGuard only when it installs itself)."
  (:require [clojure.data.json :as json]))

(defn- cls [v] (some-> v class .getName))
(defn- root [t] (if-let [c (.getCause ^Throwable t)] (recur c) t))

(defn main [mode label]
  (let [err (try
              (case mode
                "main" (require 'triplex.gateway.main)
                "peer" (require 'triplex.gateway.storage 'triplex.gateway.reach 'triplex.gateway.reach-late 'triplex.gateway.lean))
              nil
              (catch Throwable t (let [r (root t)] (str (.getName (class r)) ": " (.getMessage r)))))
        guard (find-ns 'triplex.gateway.group-cut-guard)
        member (some-> (resolve 'triplex.gateway.group-cut/member-at) deref)
        stats (some-> (resolve 'triplex.gateway.pinned/stats) deref)]
    (println "DX-RD8R1_STATE"
             (json/write-str
               {:case label :mode mode :loadError err
                :shortcut (some-> (resolve 'triplex.gateway.pinned/enabled) deref)
                :cutLookup (some-> (resolve 'triplex.gateway.group-cut/current-lookup) deref)
                :guardLoaded (some? guard)
                :memberAt (cls member)
                :memberAtIsGuard (when guard (= member @(ns-resolve guard 'member-at)))
                :memberAtIsSavedOriginal (when guard (= member @(ns-resolve guard 'unguarded)))
                :statsKeys (when stats (sort (map name (keys (stats)))))}))
    (flush)
    (shutdown-agents)
    (System/exit 0)))
