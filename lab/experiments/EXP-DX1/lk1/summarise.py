#!/usr/bin/env python3
"""[DX-LK1] Summarise lk1/run.sh logs (DX-LK1_TABLE, DX-LK1_COST, DX-LK1_RACE lines) into Markdown tables.
Usage: python3 -I lab/experiments/EXP-DX1/lk1/summarise.py LABEL=RUN_DIR [LABEL=RUN_DIR ...] > out.md
Each RUN_DIR holds <setting>.log files written by run.sh. Prints the raw facts only; the page interprets them."""
import json, os, sys
from collections import OrderedDict

def lines(run_dir):
    for f in sorted(os.listdir(run_dir)):
        if not f.endswith('.log') or f == 'runs.log':
            continue
        setting = f[:-4]
        with open(os.path.join(run_dir, f), errors='replace') as h:
            for line in h:
                for tag in ('DX-LK1_TABLE', 'DX-LK1_COST', 'DX-LK1_RACE', 'DX-LK1_DONE', 'DX-LK1_PART_FAILED'):
                    if line.startswith(tag + ' '):
                        try:
                            yield tag, setting, json.loads(line[len(tag) + 1:])
                        except ValueError:
                            yield 'BAD', setting, {'line': line[:300]}

def lockstr(locks):
    if not locks:
        return '0'
    counts = OrderedDict()
    for l in locks:
        counts[l] = counts.get(l, 0) + 1
    return ' + '.join(('%d %s' % (n, k)) if n > 1 else k for k, n in counts.items())

def cell(row):
    st = row.get('status')
    code = row.get('code')
    out = lockstr(row.get('locks'))
    res = str(st) + ('' if code in (None, '') else ' ' + code)
    w = row.get('writer')
    return '%s; %s%s' % (out, res, ('; ' + w) if w and w not in ('read',) else '')

def main(args):
    tables, costs, races, other = [], [], [], []
    for a in args:
        label, run_dir = a.split('=', 1)
        for tag, setting, obj in lines(run_dir):
            obj['_run'] = label
            obj['_setting'] = setting
            {'DX-LK1_TABLE': tables, 'DX-LK1_COST': costs, 'DX-LK1_RACE': races}.get(tag, other).append(obj)
    if tables:
        cols = []
        cases = OrderedDict()
        for t in tables:
            col = '%s %s %s' % (t['_run'], t['_setting'], t['kind'])
            cols.append(col)
            for r in (t.get('declared') or []) + (t.get('moved') or []) + t['rows']:
                cases.setdefault(r['case'], {})[col] = cell(r)
        print('### Lock acquisitions per request (locks taken; status; writer)\n')
        for col in cols:
            pass
        print('| Request | ' + ' | '.join(cols) + ' |')
        print('| --- |' + ' --- |' * len(cols))
        for case, by in cases.items():
            print('| ' + case + ' | ' + ' | '.join(by.get(c, '') for c in cols) + ' |')
        print()
    if costs:
        print('### Saves a second through the lock (diagnostic)\n')
        keys = ['savesPerSecond', 'saves', 'latencyP50Ms', 'latencyP99Ms', 'lockAcquisitions', 'holdP50Ms', 'holdP99Ms',
                'waitP50Ms', 'waitP99Ms', 'heldAtOncePeak', 'lockedShare', 'pgSessionsPeak', 'pgAdvisoryWaitersPeak']
        print('| Run | Setting | Kind | Savers | ' + ' | '.join(keys) + ' | Writers | Errors |')
        print('| --- | --- | --- | ---: |' + ' ---: |' * len(keys) + ' --- | --- |')
        for c in costs:
            print('| %s | %s | %s | %s | ' % (c['_run'], c['_setting'], c['kind'], c['savers'])
                  + ' | '.join(str(c.get(k)) for k in keys)
                  + ' | %s | %s |' % (json.dumps(c.get('writers')), json.dumps(c.get('errors'))))
        print()
    if races:
        print('### Races (lock as today, and removed for saves)\n')
        print('| Run | Setting | Race | Kind | Lock removed | Outcome | ok |')
        print('| --- | --- | --- | --- | --- | --- | --- |')
        for r in races:
            if 'error' in r and 'race' not in r:
                print('| %s | %s | (error) | | | %s | |' % (r['_run'], r['_setting'], r['error'][:200]))
                continue
            skip = {'race', 'kind', 'lockRemoved', 'settings', 'authority', '_run', '_setting', 'ok'}
            detail = {k: v for k, v in r.items() if k not in skip}
            check = detail.pop('check', None)
            ok = r.get('ok', check.get('ok') if isinstance(check, dict) else None)
            if isinstance(check, dict):
                detail['check'] = {k: check[k] for k in ('readStatus', 'rows', 'erased', 'readableRemoved', 'nativeSeq',
                                                         'publishedSeq') if k in check}
            print('| %s | %s | %s | %s | %s | `%s` | %s |' % (r['_run'], r['_setting'], r['race'], r['kind'],
                                                       r['lockRemoved'], json.dumps(detail), ok))
        print()
    if other:
        print('### Other lines\n')
        for o in other:
            print('- %s %s: `%s`' % (o['_run'], o['_setting'], json.dumps({k: v for k, v in o.items() if not k.startswith('_')})[:400]))

if __name__ == '__main__':
    main(sys.argv[1:])
