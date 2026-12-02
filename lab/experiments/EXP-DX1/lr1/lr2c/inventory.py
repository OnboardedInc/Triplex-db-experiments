"""[DX-LR2C] The static half of review F1's standing check, on the host (python3 -I inventory.py REPO OUT_DIR):

1. Listener sites. Every web server start (run-jetty, a Jetty Server constructed directly, ServerSocket,
   HttpServer/create, run-server) in the repository's Clojure, TypeScript, JavaScript, shell and Python files, counted
   per file, must equal MANIFEST below. Each file there says how its gateway listener is covered: a case of
   entry-points.clj (run on every gate), through serve! (which calls the hook), or why it is not a gateway entry point.
   A listener added later anywhere in those files changes a count and fails this check until someone classifies it
   here and, when it serves gateway code, adds a case to entry-points.clj (and the hook to the entry point). Two trees
   are left out: lab/verify/ (frozen copies of an old main.clj, data for the DF01 verification rounds, never launched)
   and lr1/ (the reviews' and this check's own test harnesses). Clojure files are read as code: comments (from `;`)
   and string literals are dropped, nothing else, so `#(run-jetty …)` on a line of its own counts (review 2, F5).
   Other files: lines beginning with a comment marker are skipped.
2. Lazy lookups, in the gateway's non-test sources, read as code. Every requiring-resolve, anywhere (not only in call
   position): a literal `(requiring-resolve '<symbol>)` must be in the review's list (review1/common.clj lazy-syms), which
   inventory.clj and served.clj check at run time, or at the file sites classified in STARTUP_REPORT below. Any other
   use must be in INDIRECT (today: account-claims' install
   loop, whose targets review1/inventory.clj lists). And every other dynamic lookup or load (resolve, ns-resolve,
   find-var, find-ns, require outside an ns form, load, load-file, load-string) and every unload or unbind (remove-ns,
   ns-unmap, .unbindRoot, :reload), counted per file, must equal DYNAMIC: today's sites, each with its reason (review 1's
   table). A new one fails this check until it is classified there, so "nothing unbinds a var" is checked, not assumed.
3. Writes OUT_DIR/reader.clj: the dedicated reader's body exactly as lab/bin/engine.mjs writes it (its template
   literal, which must hold no substitution or escape), for entry-points.clj's reader case.
Files: git's tracked and untracked, not ignored. Prints LR2C_INVENTORY lines; exit 1 on any difference. REPO may also be
a directory holding an exported tree with a file list in REPO/.files (one path per line). plants.py calls check() with
planted text added to files, and requires each plant to fail.
"""
import os, re, subprocess, sys
from pathlib import Path

MANIFEST = {
    "packages/datomic/gateway/src/triplex/gateway/main.clj": (1, "serve!: case main (and observer, which calls main/-main)"),
    "packages/datomic/gateway/src/triplex/gateway/ha_observer.clj": (1, "case fleet (HA1_FLEET_HTTP=1, failover option B)"),
    "packages/datomic/gateway/src/triplex/gateway/ha_shared.clj": (1, "case shared"),
    "lab/bin/engine.mjs": (1, "case reader (the dedicated reader's body)"),
    "lab/experiments/EXP-DX1/cat1/sdk-differential.sh": (2, "loopback host override around the fixture's call to main/-main, which runs the startup hook"),
    "lab/experiments/EXP-DX1/erase1/erase1.clj": (1, "case erase1 (its arm without DX_ERASE2_SCOPE; the other is serve!)"),
    "lab/experiments/EXP-DX1/w1/group/seed-smoke.clj": (1, "case seed-smoke"),
    "lab/experiments/EXP-DX1/thin1/slot.ts": (2, "through serve!: rebinds run-jetty's port, then calls main/-main"),
    "packages/datomic/test/fixtures/pending-delay.clj": (2, "through serve!: the live test fixture wraps run-jetty with the same options and only intercepts the declaration test path, then calls gateway/-main and its startup check"),
    "lab/experiments/EXP-DX1/n1-keys/replies2.clj": (1, "not an entry point: a test server for injected failures (N1R)"),
    "lab/experiments/EXP-DX1/n1r/replies2.clj": (1, "not an entry point: the review copy of n1-keys/replies2.clj"),
}
GW = "packages/datomic/gateway/src/triplex/gateway/"
# [DX-MRG5, ruling (g)] Why: a startup report that reads settings and writes nothing.
# Rejected: adding it to the answer-path preload (the report runs only when the startup flag is set).
STARTUP_REPORT = {
    "triplex.gateway.release-profile/print-settings!": ("ha_observer.clj", "main.clj"),
    "triplex.gateway.removal-commit/worker-complete-ms": ("release_profile.clj",),
    "triplex.gateway.removal-commit/worker-database-wide": ("release_profile.clj",),
}
INDIRECT = {GW + "account_claims.clj": (1, "(alter-var-root (requiring-resolve sym)) over install-sites, at its own load")}
DYNAMIC = {  # (file, form) -> (count, reason): every site today (review 1, Q1)
    (GW + "main.clj", "require"): (1, "the hook's own require, under REQUIRE_LOCK"),
    (GW + "commit.clj", "find-ns"): (1, "stored code's trace hook: jfr is loaded by trace"),
    (GW + "commit.clj", "ns-resolve"): (1, "the same, start-transaction!"),
    (GW + "group_prepare.clj", "ns-resolve"): (1, "quoted code naming a lab namespace (prep1)"),
    (GW + "feed_live.clj", "ns-resolve"): (1, "datomic.api/sync-excise, Datomic's own namespace"),
    (GW + "native_settings.clj", "find-ns"): (1, "datomic.config, Datomic's own, looked up, never loaded"),
    (GW + "native_settings.clj", "ns-resolve"): (1, "datomic.config/property, the same"),
    (GW + "native_counters.clj", "find-ns"): (1, "datomic.update, Datomic's own, looked up, never loaded"),
    (GW + "native_counters.clj", "ns-resolve"): (1, "datomic.update/process-new-index, the same"),
}
SKIP = ("lab/verify/", "lab/experiments/EXP-DX1/lr1/")
LISTENER = re.compile(r"\brun-jetty\b|\bServerSocket\b|\bHttpServer/create\b|\brun-server\b"
                      r"|jetty\.server\.Server\.|(?<![\w\-/.])Server\.(?=[\s)])")
COMMENT = ("//", "#", "*", "/*")
LITERAL = re.compile(r"\(requiring-resolve\s+'([^\s()]+)\s*\)")
WORD = r"(?<![\w\-/:.>*!?']){}(?![\w\-!?*>'/])"
FORMS = {f: re.compile(WORD.format(re.escape(f))) for f in
         ["resolve", "ns-resolve", "find-var", "find-ns", "require", "load", "load-file", "load-string",
          "remove-ns", "ns-unmap"]}
FORMS[".unbindRoot"] = re.compile(r"\.unbindRoot\b")
FORMS[":reload"] = re.compile(r":reload(-all)?\b")
REQUIRING = re.compile(WORD.format("requiring-resolve"))


def code(text):
    """Clojure source with comments and string literals (also regex literals) dropped; characters kept."""
    out, i, n = [], 0, len(text)
    while i < n:
        c = text[i]
        if c == "\\" and i + 1 < n:  # a character literal such as \; or \"
            out.append(" "); i += 2
        elif c == ";":
            while i < n and text[i] != "\n": i += 1
        elif c == '"':
            i += 1
            while i < n and text[i] != '"':
                i += 2 if text[i] == "\\" else 1
            i += 1; out.append('""')
        else:
            out.append(c); i += 1
    return "".join(out)


def without_ns_form(src):
    """Drop the leading (ns …) form, whose :require is not a load at run time."""
    m = re.search(r"\(ns\s", src)
    if not m: return src
    depth, i = 0, m.start()
    while i < len(src):
        depth += src[i] == "("; depth -= src[i] == ")"
        if depth == 0: return src[:m.start()] + src[i + 1:]
        i += 1
    return src


def check(repo, out, extra=None, quiet=False):
    """Run the inventory on REPO; EXTRA maps a path to text appended to it (a path not in the tree is a new file)."""
    extra = extra or {}
    lines = []
    say = lines.append
    ok = True
    listed = (repo / ".files").read_text().split("\n") if (repo / ".files").exists() else subprocess.check_output(
        ["git", "-C", str(repo), "ls-files", "--cached", "--others", "--exclude-standard"], text=True).split("\n")
    listed = sorted(set(f for f in listed if f) | set(extra))
    files = [f for f in listed if re.search(r"\.(clj|cljc|ts|mjs|js|sh|py)$", f) and not f.startswith(SKIP)]

    def read(f):
        try:
            text = (repo / f).read_text(errors="replace")
        except (FileNotFoundError, IsADirectoryError):
            text = "" if f in extra else None
        return None if text is None else text + ("\n" + extra[f] + "\n" if f in extra else "")

    found = {}
    for f in files:
        text = read(f)
        if text is None: continue
        if f.endswith((".clj", ".cljc")):
            n = len(LISTENER.findall(code(text)))
        else:
            n = sum(len(LISTENER.findall(l)) for l in text.splitlines() if not l.lstrip().startswith(COMMENT))
        if n: found[f] = n
    for f in sorted(set(found) | set(MANIFEST)):
        want = MANIFEST.get(f, (0, "NOT CLASSIFIED"))
        if found.get(f, 0) != want[0]:
            ok = False
            say(f"LR2C_INVENTORY listener DIFFERS {f}: found {found.get(f, 0)}, manifest {want[0]} ({want[1]})")
    say(f"LR2C_INVENTORY listeners: {len(found)} files, {sum(found.values())} sites")

    common = read("lab/experiments/EXP-DX1/lr1/review1/common.clj")
    listed_syms = set(re.findall(r"[a-z.\-]+/[A-Za-z!?*\-]+", common.split("(def lazy-syms", 1)[1].split("])", 1)[0]))
    sites, indirect, dynamic = {}, {}, {}
    for f in files:
        if not (f.startswith(GW) and f.endswith(".clj") and not f.endswith("_test.clj")): continue
        src = code(read(f) or "")
        literal = LITERAL.findall(src)
        for s in literal: sites.setdefault(s, []).append(os.path.basename(f))
        other = len(REQUIRING.findall(src)) - len(literal)
        if other: indirect[f] = other
        body = without_ns_form(src)
        for form, rx in FORMS.items():
            k = len(rx.findall(body))
            if k: dynamic[(f, form)] = k
    startup_report = set()
    for symbol, expected in STARTUP_REPORT.items():
        observed = tuple(sorted(sites.get(symbol, ())))
        if observed == expected:
            startup_report.add(symbol)
        else:
            ok = False
            say(f"LR2C_INVENTORY startup report DIFFERS {symbol}: found {observed}, manifest {expected}")
    new = sorted(set(sites) - listed_syms - startup_report)
    gone = sorted(listed_syms - set(sites))
    for f in sorted(set(indirect) | set(INDIRECT)):
        if indirect.get(f, 0) != INDIRECT.get(f, (0,))[0]:
            ok = False
            say(f"LR2C_INVENTORY indirect requiring-resolve DIFFERS {f}: found {indirect.get(f, 0)}, allowed {INDIRECT.get(f, (0,))[0]}")
    for k in sorted(set(dynamic) | set(DYNAMIC)):
        if dynamic.get(k, 0) != DYNAMIC.get(k, (0,))[0]:
            ok = False
            say(f"LR2C_INVENTORY dynamic lookup DIFFERS {k[0]} ({k[1]}): found {dynamic.get(k, 0)}, allowed {DYNAMIC.get(k, (0, 'NOT CLASSIFIED'))[0]}")
    if new: ok = False
    say(f"LR2C_INVENTORY lazy lookups: {sum(map(len, sites.values()))} sites, {len(sites)} symbols; review's list "
        f"{len(listed_syms)}; new {new}; no longer resolved {gone}; indirect {sum(indirect.values())}; "
        f"other dynamic lookups {sum(dynamic.values())} at {len(dynamic)} file-form pairs")

    engine = read("lab/bin/engine.mjs") or ""
    body = re.search(r"const body = `(.*?)`;", engine, re.S)
    if not body or "${" in body.group(1) or "\\" in body.group(1):
        ok = False
        say("LR2C_INVENTORY reader body NOT FOUND or not literal")
    else:
        out.mkdir(parents=True, exist_ok=True)
        (out / "reader.clj").write_text(body.group(1))
        say(f"LR2C_INVENTORY reader body: {len(body.group(1))} characters, hook {'present' if 'load-answer-path!' in body.group(1) else 'ABSENT'}")
    say("LR2C_INVENTORY " + ("OK" if ok else "FAILED"))
    if not quiet: print("\n".join(lines))
    return ok, lines


if __name__ == "__main__":
    ok, _ = check(Path(sys.argv[1]), Path(sys.argv[2]))
    sys.exit(0 if ok else 1)
