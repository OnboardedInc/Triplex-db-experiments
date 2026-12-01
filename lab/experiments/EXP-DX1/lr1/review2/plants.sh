#!/usr/bin/env bash
# [DX-LR1R2] Q1: plant web server starts and lazy lookups in an exported copy of the pinned tree and run the pinned
# lr2c/inventory.py on it; each plant is undone before the next.
#   bash lab/experiments/EXP-DX1/lr1/review2/plants.sh EXPORT_DIR INVENTORY_PY OUT_DIR
# EXPORT_DIR holds the files inventory.py reads, with their list in EXPORT_DIR/.files.
set -u
tree=${1:?export}; inv=${2:?inventory.py}; out=${3:?out}
gw=packages/datomic/gateway/src/triplex/gateway
plant() { # NAME FILE TEXT: append TEXT to FILE (a new file is added to .files), run, undo
  local name=$1 file=$2 text=$3 new=0
  if [[ -e $tree/$file ]]; then cp "$tree/$file" "$out/saved"; else new=1; echo "$file" >> "$tree/.files"; fi
  printf '\n%s\n' "$text" >> "$tree/$file"
  python3 -I "$inv" "$tree" "$out/plant-$name" > "$out/plant-$name.txt" 2>&1
  local code=$?
  echo "LR1R2_PLANT $name exit=$code $(grep -h 'DIFFERS\|new \[' "$out/plant-$name.txt" | grep -v "new \[\]" | head -2 | tr '\n' ' ' | cut -c1-230)"
  if [[ $new == 1 ]]; then rm "$tree/$file"; sed -i '' '$d' "$tree/.files"; else cp "$out/saved" "$tree/$file"; fi
}
plant listener-new-file "$gw/lr1r2_plant.clj" "(ns triplex.gateway.lr1r2-plant (:require [ring.adapter.jetty :as jetty]))
(defn -main [& _] (jetty/run-jetty (fn [_] {:status 200}) {:port 8090 :join? true}))"
plant listener-hash-line "$gw/ha_shared.clj" "(def lr1r2-start
  #(jetty/run-jetty (partial handler \"x\" nil nil) {:port 8090 :join? false}))"
plant listener-jetty-server "$gw/lr1r2_plant.clj" "(ns triplex.gateway.lr1r2-plant)
(defn -main [& _] (doto (org.eclipse.jetty.server.Server. 8090) (.start)))"
plant lazy-new-symbol "$gw/storage.clj" "(defn lr1r2-plant [] ((requiring-resolve 'triplex.gateway.reply/lr1r2-new) 1))"
plant lazy-map "$gw/storage.clj" "(defn lr1r2-plant [] ((first (map requiring-resolve '[triplex.gateway.lr1r2-x/f]))))"
plant lazy-resolve "$gw/storage.clj" "(defn lr1r2-plant [] (require 'triplex.gateway.lr1r2-x) ((resolve 'triplex.gateway.lr1r2-x/f)))"
python3 -I "$inv" "$tree" "$out/plant-after" > "$out/plant-after.txt" 2>&1; echo "LR1R2_PLANT after-all-undone exit=$?"
