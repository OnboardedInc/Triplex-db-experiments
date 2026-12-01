"""[DX-LR2C] inventory.py's own test (python3 -I plants.py REPO OUT_DIR): each plant is text added to one file (or a new
file) in memory, nothing is written to REPO, and the inventory must fail on every plant and pass without them. The
first six are review 2's plants (review2/plants.sh), texts unchanged; the four it found missed are listener-hash-line,
listener-jetty-server, lazy-map and lazy-resolve (F5). The last three are added here: a Jetty Server constructed after an
import, and an unload and an unbind in the gateway sources. Prints LR2C_PLANT lines; exit 1 if any plant passes."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from inventory import check  # noqa: E402

repo, out = Path(sys.argv[1]), Path(sys.argv[2])
gw = "packages/datomic/gateway/src/triplex/gateway/"
PLANTS = [
    ("listener-new-file", gw + "lr1r2_plant.clj", """(ns triplex.gateway.lr1r2-plant (:require [ring.adapter.jetty :as jetty]))
(defn -main [& _] (jetty/run-jetty (fn [_] {:status 200}) {:port 8090 :join? true}))""", "listener DIFFERS"),
    ("listener-hash-line", gw + "ha_shared.clj", """(def lr1r2-start
  #(jetty/run-jetty (partial handler "x" nil nil) {:port 8090 :join? false}))""", "listener DIFFERS"),
    ("listener-jetty-server", gw + "lr1r2_plant.clj", """(ns triplex.gateway.lr1r2-plant)
(defn -main [& _] (doto (org.eclipse.jetty.server.Server. 8090) (.start)))""", "listener DIFFERS"),
    ("lazy-new-symbol", gw + "storage.clj", "(defn lr1r2-plant [] ((requiring-resolve 'triplex.gateway.reply/lr1r2-new) 1))",
     "new ['triplex.gateway.reply/lr1r2-new']"),
    ("lazy-map", gw + "storage.clj", "(defn lr1r2-plant [] ((first (map requiring-resolve '[triplex.gateway.lr1r2-x/f]))))",
     "indirect requiring-resolve DIFFERS"),
    ("lazy-resolve", gw + "storage.clj", "(defn lr1r2-plant [] (require 'triplex.gateway.lr1r2-x) ((resolve 'triplex.gateway.lr1r2-x/f)))",
     "dynamic lookup DIFFERS"),
    ("listener-imported-server", gw + "lr1r2_plant.clj", """(ns triplex.gateway.lr1r2-plant (:import [org.eclipse.jetty.server Server]))
(defn -main [& _] (.start (Server. 8090)))""", "listener DIFFERS"),
    ("unload-remove-ns", gw + "storage.clj", "(defn lr1r2-plant [] (remove-ns 'triplex.gateway.reply))", "dynamic lookup DIFFERS"),
    ("unbind-root", gw + "storage.clj", "(defn lr1r2-plant [] (.unbindRoot #'triplex.gateway.reply/message))", "dynamic lookup DIFFERS"),
]
ok = True
base_ok, _ = check(repo, out / "plant-baseline", quiet=True)
print("LR2C_PLANT baseline", "passes" if base_ok else "FAILS")
ok = ok and base_ok
for name, path, text, reason in PLANTS:
    passed, lines = check(repo, out / f"plant-{name}", {path: text}, quiet=True)
    caught = (not passed) and any(reason in l for l in lines)
    print(f"LR2C_PLANT {name}: {'caught' if caught else 'MISSED'} ({reason})")
    ok = ok and caught
print("LR2C_PLANT", "OK" if ok else "FAILED")
sys.exit(0 if ok else 1)
