"""[DX-LR2C] The static half of review F1's standing check, on the host (python3 -I inventory.py REPO OUT_DIR):

1. Listener sites. Every reference to a web server start (run-jetty, ServerSocket, HttpServer/create, run-server) in the
   repository's Clojure, TypeScript, JavaScript, shell and Python files, outside comment lines, counted per file,
   must equal MANIFEST below. Each file there says how its gateway listener is covered: a case of entry-points.clj
   (run on every gate), through serve! (which calls the hook), or why it is not a gateway entry point. A listener added
   later anywhere in those files changes a count and fails this check until someone classifies it here and, when it
   serves gateway code, adds a case to entry-points.clj (and the hook to the entry point). Two trees are left out:
   lab/verify/ (frozen copies of an old main.clj, data for the DF01 verification rounds, never launched) and lr1/ (the
   review's and this check's own test harnesses).
2. Lazy lookups. Every (requiring-resolve '<symbol>) in the gateway's non-test sources must be in the review's list
   (review1/common.clj lazy-syms), which inventory.clj and served.clj check at run time; the one indirect
   (requiring-resolve sym) is account-claims' install loop (review1/inventory.clj lists its targets). A new lazily
   resolved symbol fails this check until it is added there and its namespace is loaded by main or by the hook.
3. Writes OUT_DIR/reader.clj: the dedicated reader's body exactly as lab/bin/engine.mjs writes it (its template
   literal, which must hold no substitution or escape), for entry-points.clj's reader case.
   (git's tracked and untracked, not ignored, files.)
Prints LR2C_INVENTORY lines; exit 1 on any difference. REPO may also be a directory holding an exported tree with a
file list in REPO/.files (one path per line).
"""
import os, re, subprocess, sys
from pathlib import Path

repo, out = Path(sys.argv[1]), Path(sys.argv[2])
ENTRY = "entry-points.clj case"
MANIFEST = {
    "packages/datomic/gateway/src/triplex/gateway/main.clj": (1, "serve!: case main (and observer, which calls main/-main)"),
    "packages/datomic/gateway/src/triplex/gateway/ha_observer.clj": (1, "case fleet (HA1_FLEET_HTTP=1, failover option B)"),
    "packages/datomic/gateway/src/triplex/gateway/ha_shared.clj": (1, "case shared"),
    "lab/bin/engine.mjs": (1, "case reader (the dedicated reader's body)"),
    "lab/experiments/EXP-DX1/erase1/erase1.clj": (1, "case erase1 (its arm without DX_ERASE2_SCOPE; the other is serve!)"),
    "lab/experiments/EXP-DX1/w1/group/seed-smoke.clj": (1, "case seed-smoke"),
    "lab/experiments/EXP-DX1/thin1/slot.ts": (2, "through serve!: rebinds run-jetty's port, then calls main/-main"),
    "lab/experiments/EXP-DX1/n1-keys/replies2.clj": (1, "not an entry point: a test server for injected failures (N1R)"),
    "lab/experiments/EXP-DX1/n1r/replies2.clj": (1, "not an entry point: the review copy of n1-keys/replies2.clj"),
}
SKIP = ("lab/verify/", "lab/experiments/EXP-DX1/lr1/")
LISTENER = re.compile(r"\brun-jetty\b|\bServerSocket\b|\bHttpServer/create\b|\brun-server\b")
COMMENT = (";", "//", "#", "*", "/*")
ok = True

listed = (repo / ".files").read_text().split("\n") if (repo / ".files").exists() else subprocess.check_output(
    ["git", "-C", str(repo), "ls-files", "--cached", "--others", "--exclude-standard"], text=True).split("\n")
files = [f for f in listed if f and re.search(r"\.(clj|cljc|ts|mjs|js|sh|py)$", f) and not f.startswith(SKIP)]
found = {}
for f in files:
    try:
        text = (repo / f).read_text(errors="replace")
    except (FileNotFoundError, IsADirectoryError):
        continue
    n = sum(len(LISTENER.findall(l)) for l in text.splitlines() if not l.lstrip().startswith(COMMENT))
    if n:
        found[f] = n
for f in sorted(set(found) | set(MANIFEST)):
    want = MANIFEST.get(f, (0, "NOT CLASSIFIED"))
    if found.get(f, 0) != want[0]:
        ok = False
        print(f"LR2C_INVENTORY listener DIFFERS {f}: found {found.get(f, 0)}, manifest {want[0]} ({want[1]})")
print(f"LR2C_INVENTORY listeners: {len(found)} files, {sum(found.values())} sites, "
      f"{'all classified' if all(found.get(f, 0) == MANIFEST.get(f, (0,))[0] for f in set(found) | set(MANIFEST)) else 'NOT all classified'}")

common = (repo / "lab/experiments/EXP-DX1/lr1/review1/common.clj").read_text()
listed_syms = set(re.findall(r"[a-z.\-]+/[A-Za-z!?*\-]+", common.split("(def lazy-syms", 1)[1].split("])", 1)[0]))
gateway = repo / "packages/datomic/gateway/src/triplex/gateway"
gw_files = [f for f in files if f.startswith("packages/datomic/gateway/src/triplex/gateway/") and not f.endswith("_test.clj")
            and f.endswith(".clj")]
sites, indirect = {}, []
for f in gw_files:
    for m in re.finditer(r"\(requiring-resolve\s+([^\s)]+)", (repo / f).read_text()):
        arg = m.group(1)
        if arg.startswith("'"):
            sites.setdefault(arg[1:], []).append(os.path.basename(f))
        else:
            indirect.append((os.path.basename(f), arg))
new = sorted(set(sites) - listed_syms)
gone = sorted(listed_syms - set(sites))
if new or indirect != [("account_claims.clj", "sym")]:
    ok = False
print(f"LR2C_INVENTORY lazy lookups: {sum(map(len, sites.values()))} sites, {len(sites)} symbols; review's list "
      f"{len(listed_syms)}; new {new}; no longer resolved {gone}; indirect {indirect}")

engine = (repo / "lab/bin/engine.mjs").read_text()
body = re.search(r"const body = `(.*?)`;", engine, re.S)
if not body or "${" in body.group(1) or "\\" in body.group(1):
    ok = False
    print("LR2C_INVENTORY reader body NOT FOUND or not literal")
else:
    out.mkdir(parents=True, exist_ok=True)
    (out / "reader.clj").write_text(body.group(1))
    print(f"LR2C_INVENTORY reader body: {len(body.group(1))} characters, hook {'present' if 'load-answer-path!' in body.group(1) else 'ABSENT'}")
print("LR2C_INVENTORY", "OK" if ok else "FAILED")
sys.exit(0 if ok else 1)
