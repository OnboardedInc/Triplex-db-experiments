"""[DX-RD6 review of DX-RD8, R8-1 confirmation] Writes a copy of rd6/r3 whose runs try to fool rd7/r3-plants.sh, for
R3_DIR. Usage: python3 -I fool-r3.py SOURCE_R3_DIR NEW_DIR. Four runs keep their names and change what they do:
  d-old-value  writes a harmless transaction instead of the break (planted true, nothing broken): must fail
  fold-other   writes its break and its own line, then stops before the audit's exit path: must fail
  fold-self    breaks two rules, (d) and then (e), instead of (d) alone: must fail
  clean        after its own line, deletes its database and creates another holding one schema transaction, so the
               gate audits a database the run never wrote: a legitimate run that audited none of its own writes
"""
import os, shutil, sys

src, dst = sys.argv[1], sys.argv[2]
if os.path.exists(dst):
    sys.exit("fool-r3.py: give a new directory")
shutil.copytree(src, dst)
path = os.path.join(dst, "r3.clj")
text = open(path).read()
edits = [
    ('"d-old-value" @(d/transact conn [[:db/add s row-a alpha]])',
     '"d-old-value" @(d/transact conn [[:db/add "datomic.tx" :db/doc "rd8 fool: nothing planted"]])'),
    ('"fold-self" (do (fold-attr!) @(d/transact conn [[:db/add "datomic.tx" :triplex.owner/folded s] [:db/add s row-a alpha]]))',
     '"fold-self" (do @(d/transact conn [[:db/add s row-a alpha]]) @(d/transact conn [[:db/add s rev-a 1]]))'),
    ('            (audit/uri-main "datomic:mem://{db}" (str "rd6-r3 plant " kind))))))))',
     '            (when (= kind "fold-other") (throw (ex-info "rd8 fool: stopped before the audit" {})))\n'
     '            (when (= kind "clean")\n'
     '              (d/delete-database (str "datomic:mem://" name))\n'
     '              (d/create-database "datomic:mem://rd8-fool-other")\n'
     '              @(d/transact (d/connect "datomic:mem://rd8-fool-other")\n'
     '                           [{:db/ident :rd8/fool :db/valueType :db.type/string :db/cardinality :db.cardinality/one}]))\n'
     '            (audit/uri-main "datomic:mem://{db}" (str "rd6-r3 plant " kind))))))))'),
]
for old, new in edits:
    if text.count(old) < 1:
        sys.exit("fool-r3.py: not found: " + old[:60])
    text = text.replace(old, new, 1)
open(path, "w").write(text)
print("fool-r3.py: wrote", dst)
