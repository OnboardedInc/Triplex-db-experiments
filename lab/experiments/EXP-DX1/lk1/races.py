#!/usr/bin/env python3
"""[DX-LK1] Condense DX-LK1_RACE lines into one row per race and arm: how many runs (setting x kind x authority x head)
ended how, and every violation. Usage: python3 -I races.py LABEL=RUN_DIR ... > out.md"""
import json, os, sys
from collections import OrderedDict, Counter

def races(run_dir, label):
    for f in sorted(os.listdir(run_dir)):
        if not f.endswith('.log') or f == 'runs.log':
            continue
        for line in open(os.path.join(run_dir, f), errors='replace'):
            if line.startswith('DX-LK1_RACE '):
                o = json.loads(line[len('DX-LK1_RACE '):])
                o['_where'] = '%s/%s/%s' % (label, f[:-4], o.get('kind'))
                yield o

def short(o):
    keys = [k for k in ('save', 'removal', 'declaration') if k in o]
    parts = []
    for k in keys:
        v = o[k]
        parts.append('%s %s' % (k, '%s %s' % (v[0], v[1] or '') if isinstance(v, list) else v))
    for k in ('removalFinishedFirst', 'saveFinishedFirst', 'removalSelectedBeforeSaveCommitted', 'declarationFirst'):
        if k in o:
            parts.append('%s=%s' % (k, o[k]))
    if 'saveMs' in o:
        parts.append('save waited %s ms' % o['saveMs'])
    if 'nativeAttempts' in o:
        parts.append('%s native attempts, %s ms, saver refusals %s' % (o['nativeAttempts'], o.get('removalMs'), json.dumps(o.get('saverRefusals'))))
    c = o.get('check')
    if isinstance(c, dict):
        parts.append('rows %s erased %s readable-removed %d' % (c.get('rows'), c.get('erased'), len(c.get('readableRemoved') or [])))
    return '; '.join(p.strip() for p in parts)

def main(args):
    rows = OrderedDict()
    errors = []
    for a in args:
        label, d = a.split('=', 1)
        for o in races(d, label):
            if 'race' not in o:
                errors.append((o['_where'], o.get('error', '')[:160]))
                continue
            ok = o.get('ok', (o.get('check') or {}).get('ok'))
            key = (o['race'], 'removed' if o['lockRemoved'] else 'held')
            rows.setdefault(key, []).append((o['_where'], ok, short(o)))
    print('| Race | Lock | Runs | Violations | Outcomes (count) |')
    print('| --- | --- | ---: | --- | --- |')
    for (race, arm), xs in rows.items():
        bad = [w for w, ok, _ in xs if ok is False]
        outcomes = Counter(s for _, _, s in xs)
        text = '<br>'.join('%d x %s' % (n, s) for s, n in outcomes.most_common())
        print('| %s | %s | %d | %s | %s |' % (race, arm, len(xs), ('%d: ' % len(bad) + ', '.join(bad)) if bad else '0', text))
    if errors:
        print('\nErrors:')
        for w, e in errors:
            print('- %s: %s' % (w, e))

if __name__ == '__main__':
    main(sys.argv[1:])
