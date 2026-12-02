"""OPUS-INT15: da01_swap.py with one more mask, as the coordinator's 08:39 EST ruling sets it: the m0 mask (run-to-run
names) plus the number of the single field timeoutMs (only that key's number, written plain or escaped inside a JSON
string), then the head's two writers' names a and b exchanged. Statuses compared as multisets. Any other difference,
including any other digit, stays a difference. usage: python3 -I da01_swap_timeout.py BASE HEAD"""
import collections, difflib, re, sys
sys.path.insert(0, __import__('os').path.dirname(__import__('os').path.abspath(__file__)))
sys.argv, args = sys.argv[:1] + ['/dev/null', '/dev/null'], sys.argv[1:]
import contextlib, io
with contextlib.redirect_stdout(io.StringIO()):
    import da01_swap as d  # its module body runs silenced on two empty inputs; only its functions are used here
bs = chr(92)
tmo = re.compile(r'(' + bs * 2 + r'?"timeoutMs' + bs * 2 + r'?":)\d+')
def mt(s): return tmo.sub(r'\1N', d.m0(s))
b, h = d.load(args[0]), d.load(args[1])
key = lambda r, f=lambda x: x: (r['method'], d.m0(r['path']), mt(f(r.get('req') or '')))
print('DA01_TIMEOUT requests', len(b), len(h))
sb = sorted(collections.Counter(r['status'] for r in b).items()); sh = sorted(collections.Counter(r['status'] for r in h).items())
print('DA01_TIMEOUT statuses', sb, sh, 'equal' if sb == sh else 'DIFFER')
A = collections.Counter(map(key, b)); B = collections.Counter(key(r, d.swap) for r in h)
print('DA01_TIMEOUT bodies under m0 plus the timeoutMs number, the head\'s a and b exchanged:', 'equal' if A == B else 'DIFFER')
for k, n in (A - B).items(): print('ONLY-BASE', n, k[1], k[2][:900])
for k, n in (B - A).items(): print('ONLY-HEAD-EXCHANGED', n, k[1], k[2][:900])
for x, y in zip(sorted(A - B), sorted(B - A)):
    for op, i1, i2, j1, j2 in difflib.SequenceMatcher(None, x[2], y[2], autojunk=False).get_opcodes():
        if op != 'equal': print('  DIFF', op, repr(x[2][max(0, i1 - 30):i2 + 10]), '|', repr(y[2][max(0, j1 - 30):j2 + 10]))
sys.exit(0 if A == B and sb == sh else 1)
