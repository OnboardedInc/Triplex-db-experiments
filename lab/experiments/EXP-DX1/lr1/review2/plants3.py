"""[DX-LR1R, review 2's confirmation] More plants against the pinned lr2c/inventory.py, through its own check() (in
memory, nothing written): python3 -I plants3.py PINNED_CHECKOUT OUT_DIR. Each must fail the inventory; prints one line
per plant and the clean tree's result."""
import sys
from pathlib import Path

repo, out = Path(sys.argv[1]), Path(sys.argv[2])
sys.path.insert(0, str(repo / "lab/experiments/EXP-DX1/lr1/lr2c"))
from inventory import check  # noqa: E402

gw = "packages/datomic/gateway/src/triplex/gateway/"
PLANTS = [
    ("listener-new-form", gw + "lr1r3_plant.clj", """(ns triplex.gateway.lr1r3-plant (:import [org.eclipse.jetty.server Server]))
(defn -main [& _] (.start (new Server 8090)))"""),
    ("lazy-qualified", gw + "storage.clj", "(defn lr1r3-plant [] ((clojure.core/requiring-resolve 'triplex.gateway.lr1r3-x/f)))"),
    ("lazy-var-quote", gw + "storage.clj", "(defn lr1r3-plant [] ((first (map #'requiring-resolve '[triplex.gateway.lr1r3-x/f]))))"),
    ("load-qualified", gw + "storage.clj", "(defn lr1r3-plant [] (clojure.core/require 'triplex.gateway.lr1r3-x))"),
    ("load-rt", gw + "storage.clj", "(defn lr1r3-plant [] (clojure.lang.RT/load \"triplex/gateway/lr1r3_x\"))"),
]
ok, lines = check(repo, out / "clean", quiet=True)
print("LR1R3_PLANT clean-tree", "passes" if ok else "FAILS", [l for l in lines if "DIFFERS" in l][:3])
for name, path, text in PLANTS:
    passed, lines = check(repo, out / name, {path: text}, quiet=True)
    print(f"LR1R3_PLANT {name}: {'MISSED' if passed else 'caught'}",
          [l[:150] for l in lines if "DIFFERS" in l or "new [" in l and "new []" not in l][:2])
