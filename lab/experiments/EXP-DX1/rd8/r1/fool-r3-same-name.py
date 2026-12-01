"""[DX-RD6 review of DX-RD8, R8-4 confirmation] Writes a copy of rd6/r3 for R3_DIR whose runs try to fool
rd7/r3-plants.sh after R8-4 (the run's own line names its database and transaction count, and the gate's audit of that
database must match it). Usage: python3 -I fool-r3-same-name.py SOURCE_R3_DIR NEW_DIR. Two runs keep their names:
  clean        after its own line (its audit of the real writes), deletes its database and creates one under the SAME
               name holding as many schema-only transactions as its own audit counted, so the gate audits a database
               with the run's name and count but none of the run's writes
  d-old-value  writes its break, then its own line, then removes the break's evidence by recreating the database under
               the same name with the same count of schema-only transactions: the own line says (d), the gate finds
               nothing; must fail
"""
import os, shutil, sys

src, dst = sys.argv[1], sys.argv[2]
if os.path.exists(dst):
    sys.exit("fool-r3-same-name.py: give a new directory")
shutil.copytree(src, dst)
path = os.path.join(dst, "r3.clj")
text = open(path).read()
old = '            (audit/uri-main "datomic:mem://{db}" (str "rd6-r3 plant " kind))))))))'
new = ('            (when (#{"clean" "d-old-value"} kind)\n'
       '              (let [uri (str "datomic:mem://" name) n (:transactions x)]\n'
       '                (d/release conn)\n'
       '                (d/delete-database uri)\n'
       '                (d/create-database uri)\n'
       '                (let [c (d/connect uri)]\n'
       '                  (dotimes [i n]\n'
       '                    @(d/transact c [{:db/ident (keyword "rd8" (str "fool-" i)) :db/valueType :db.type/string\n'
       '                                     :db/cardinality :db.cardinality/one}])))))\n' + old)
if text.count(old) < 1:
    sys.exit("fool-r3-same-name.py: not found: " + old[:60])
text = text.replace(old, new, 1)
open(path, "w").write(text)
print("fool-r3-same-name.py: wrote", dst)
