;; [DX-LR2C] Review F1's standing check: one gateway entry point per fresh JVM, started as its launcher starts it, and
;; the state of every lazily resolved symbol (the review's list, lr1r-common/lazy-syms) at the moment it starts its web
;; server. LR2C_ENTRY names the entry point (lr2c/inventory.py's manifest lists every run-jetty site and which case
;; covers it):
;;   main      -m triplex.gateway.main (serve!)                every stack's gw-w and gw-r, the question reader
;;   observer  -m triplex.gateway.ha-observer                  ha1/stack.ts (main/-main, so serve!)
;;   fleet     -m triplex.gateway.ha-observer, HA1_FLEET_HTTP=1 failover option B: hasync1/pair.ts, hasync1/v2/fleet.ts
;;   shared    -m triplex.gateway.ha-shared                    the HA lab's shared mode (ha1/stack.ts)
;;   reader    /entries/reader.clj: the body lab/bin/engine.mjs writes for the dedicated reader (inventory.py extracts it)
;;   erase1    erase1/erase1.clj -main "gateway" without DX_ERASE2_SCOPE (its own run-jetty; with it, serve!)
;;   seed-smoke w1/group/seed-smoke.clj (stopped at its run-jetty, before it starts its SDK client)
;; How: ring.adapter.jetty/run-jetty and triplex.gateway.envelope/start! (the key-shred worker, the one gateway thread
;; started before the first request) are wrapped by alter-var-root after triplex.gateway.main loads (every entry point
;; loads main first). At the first run-jetty call, nothing has accepted yet and nothing in the gateway unloads a
;; namespace, so a symbol bound there stays bound for every request; the state there is the state at the first accept.
;; The wrapper records it and ends the case without serving. Control: the same state after main loads and before the
;; entry point runs must show the answer path unloaded (else the check would pass vacuously).
;; ok: the entry point reached run-jetty, the control saw unbound symbols, and none is unbound at run-jetty or at the
;; worker's start, except layout-replay/run! (the review's named exception: one replay-capture thread, lab tooling).
;; LR2C_EXPECT=broken inverts it (a build without the hook on that entry point must show at least one unbound).
(load-file "/review/common.clj")
(require 'triplex.gateway.main 'triplex.gateway.envelope 'ring.adapter.jetty)
(def entry (or (System/getenv "LR2C_ENTRY") (throw (ex-info "LR2C_ENTRY unset" {}))))
(def exception "triplex.gateway.layout-replay/run!")
(defn- unbound [] (dissoc (lr1r-common/not-bound) exception))
(def control (unbound))
(def at-worker (atom nil))
(def at-jetty (promise))
(def stop-marker (ex-info "LR2C stop at run-jetty" {::stop true}))
(let [v #'triplex.gateway.envelope/start! orig @v]
  (alter-var-root v (constantly (fn [& args] (compare-and-set! at-worker nil (unbound)) (apply orig args)))))
(alter-var-root #'ring.adapter.jetty/run-jetty
                (constantly (fn [_handler opts] (deliver at-jetty {:port (:port opts) :unbound (unbound)}) (throw stop-marker))))
(defn- launch! []
  (case entry
    "main" ((resolve 'triplex.gateway.main/-main))
    ("observer" "fleet") (do (require 'triplex.gateway.ha-observer) ((resolve 'triplex.gateway.ha-observer/-main) "8080"))
    "shared" (do (require 'triplex.gateway.ha-shared) ((resolve 'triplex.gateway.ha-shared/-main)))
    "reader" (load-file "/entries/reader.clj")
    "erase1" (do (load-file "/entries/erase1.clj") ((resolve 'erase1/-main) "gateway"))
    "seed-smoke" (load-file "/entries/seed-smoke.clj")))
(def outcome (try (launch!) :returned
                  (catch Throwable t (if (= t stop-marker) :stopped-at-run-jetty
                                         (if (some #(= stop-marker %) (take-while some? (iterate #(.getCause ^Throwable %) t)))
                                           :stopped-at-run-jetty
                                           (str "failed " (class t) " " (.getMessage t)))))))
(def jetty (deref at-jetty 0 nil))
(def broken? (= "broken" (System/getenv "LR2C_EXPECT")))
(def held (and jetty (empty? (:unbound jetty)) (or (nil? @at-worker) (empty? @at-worker))))
(lr1r-common/summary "LR2C_ENTRY"
  {:entry entry :outcome outcome :tracked (count lr1r-common/lazy-syms) :control-not-bound (count control)
   :at-run-jetty (some-> jetty :unbound count) :port (:port jetty)
   :worker-started (some? @at-worker) :at-worker-start (some-> @at-worker count)
   :first-unbound (vec (take 6 (keys (merge (:unbound jetty) @at-worker)))) :expect (if broken? :broken :fixed)}
  (and (= :stopped-at-run-jetty outcome) (seq control) (if broken? (and jetty (not held)) held)))
(shutdown-agents)
(System/exit 0)
