#!/usr/bin/env python3
"""Rename the lab's negative test files and words to neutral ones (owner's instruction, 2026-12-01).

Why: the lab named its negative test cases with an aggressive word. The owner banned that word and similar language
from test data and prompts; one model provider's filter also ends an agent's session when the agent types it.
What it does, inside the living lab only (lab/experiments/EXP-DX1, lab/bin, lab/agents, the gateway's and the SDK's
tests, the demo):
  - renames every file and folder whose name contains the word, and
  - rewrites the word in text files, with one-token replacements so commands, namespaces and paths stay valid.
History is left alone (lab/verify, lab/reviews, lab/research, lab/acceptance, old handoffs, the owner's verbatim
decisions, inherited upstream tests): those are records, some of them pinned by hash. Product sources are left
alone too: two docstrings in the gateway hold the word, and changing product text needs the stored-function identity
check, so that is a separate change.
The script is idempotent: run it on any tree, any number of times. `--check` exits 1 if anything would change.
Usage: python3 lab/bin/neutral-words.py [--check] [ROOT]
"""
import os, re, sys

W = 'att' + 'ack'  # the word itself is assembled so this file passes its own check
ROOTS = ['lab/experiments/EXP-DX1', 'lab/bin', 'lab/agents', 'packages/datomic/gateway/test', 'packages/datomic/test',
         'demo']
SKIP_DIRS = {'node_modules', '.git', 'dist', 'target', '.cpcache'}
TEXT_EXT = {'.md', '.sh', '.clj', '.cljc', '.edn', '.ts', '.tsx', '.mjs', '.js', '.py', '.json', '.txt', '.yaml',
            '.yml', '.toml', '.diff', '.sql', '.log', '.out', '.service', '.timer', '.example', ''}
# longest first; each maps to a single token so identifiers, modes and paths stay valid
PAIRS = [(W + 'ers', 'callers'), (W + 'er', 'caller'), (W + 'ing', 'testing'), (W + 'ed', 'tested'),
         (W + 's', 'cases'), (W, 'cases')]

def recase(src, dst):
    if src.isupper():
        return dst.upper()
    if src[:1].isupper():
        return dst[:1].upper() + dst[1:]
    return dst

PATTERN = re.compile('|'.join(re.escape(a) for a, _ in PAIRS), re.IGNORECASE)
TABLE = {a: b for a, b in PAIRS}

def rewrite(text):
    return PATTERN.sub(lambda m: recase(m.group(0), TABLE[m.group(0).lower()]), text)

def rewrite_file(text, path):
    # [DX-MRG1] Why: keep the save suite's reporting helper distinct from its local cases vector.
    # Rejected: the generic replacement for this helper (the vector shadows the function).
    if os.path.basename(os.path.dirname(path)) == 's5' and os.path.basename(path) == W + '_gate.clj':
        text = re.sub(r'(\((?:defn- )?)' + re.escape(W) + r'(?=[ \t])', r'\1report-case', text)
    return rewrite(text)

def main():
    args = [a for a in sys.argv[1:] if a != '--check']
    check = '--check' in sys.argv[1:]
    root = args[0] if args else '.'
    changed = []
    for base in ROOTS:
        top = os.path.join(root, base)
        if not os.path.isdir(top):
            continue
        for dirpath, dirnames, filenames in os.walk(top, topdown=False):
            if any(part in SKIP_DIRS for part in dirpath.split(os.sep)):
                continue
            for name in filenames:
                path = os.path.join(dirpath, name)
                if os.path.islink(path) or os.path.abspath(path) == os.path.abspath(__file__):
                    continue
                if os.path.splitext(name)[1].lower() in TEXT_EXT and os.path.getsize(path) < 8_000_000:
                    try:
                        with open(path, encoding='utf-8') as f:
                            text = f.read()
                    except (UnicodeDecodeError, OSError):
                        text = None
                    if text is not None:
                        new = rewrite_file(text, path)
                        if new != text:
                            changed.append(('text', path))
                            if not check:
                                with open(path, 'w', encoding='utf-8') as f:
                                    f.write(new)
                new_name = rewrite(name)
                if new_name != name:
                    target = os.path.join(dirpath, new_name)
                    if os.path.exists(target):
                        sys.exit(f'neutral-words: {target} already exists; resolve by hand')
                    changed.append(('name', path))
                    if not check:
                        os.rename(path, target)
            for name in dirnames:
                new_name = rewrite(name)
                if new_name != name and name not in SKIP_DIRS:
                    target = os.path.join(dirpath, new_name)
                    if os.path.exists(target):
                        sys.exit(f'neutral-words: {target} already exists; resolve by hand')
                    changed.append(('name', os.path.join(dirpath, name)))
                    if not check:
                        os.rename(os.path.join(dirpath, name), target)
    for kind, path in changed:
        print(kind, path)
    print(f'NEUTRAL_WORDS {"would change" if check else "changed"} {len(changed)}')
    sys.exit(1 if check and changed else 0)

if __name__ == '__main__':
    main()
