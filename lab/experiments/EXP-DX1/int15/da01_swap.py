"""OPUS-INT15: the da01 test's requests of two recordings as multisets of (method, path, body) under the review's m0
mask (run-to-run names), first as recorded, then with the head's two writers' row ids a and b exchanged in every body
(the other order of the same race). Statuses compared as multisets too. usage: python3 -I da01_swap.py BASE HEAD"""
import base64, collections, json, re, sys
sys.path.insert(0, __import__('os').path.dirname(__import__('os').path.abspath(__file__)))
pats = [(re.compile(r's2-[A-Za-z0-9_-]{8,}'), 'DB'),
        (re.compile(r'[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'), 'UUID'),
        (re.compile(r'\b[0-9a-f]{64}\b'), 'H64'), (re.compile(r'\b[0-9a-f]{40}\b'), 'H40'), (re.compile(r'\b[0-9a-f]{32}\b'), 'H32'),
        (re.compile(r'\b[0-9A-HJKMNP-TV-Z]{26}\b'), 'ULID'),
        (re.compile(r'\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z'), 'INSTANT'), (re.compile(r'\b1[5-9]\d{11}(\.\d+)?\b'), 'CLOCK'),
        (re.compile(r'\b1\.[5-9]\d{11}E12\b'), 'CLOCK')]
def m0(s):
    s = s or ''
    for p, r in pats: s = p.sub(r, s)
    return s
def test(p):
    m = re.search(r'/db/(s2-[A-Za-z0-9_-]+)', p)
    if not m: return None
    s = m.group(1)[3:]; s += '=' * (-len(s) % 4)
    try: return base64.urlsafe_b64decode(s).decode()
    except Exception: return None
def load(f):
    return [json.loads(l) for l in open(f) if '"da01-' in (test(json.loads(l)['path']) or '')]
def swap(s):
    # the two writers' names everywhere they appear: row ids, newIds, rowTexts keys, and the id inside each row text
    bs = chr(92)
    pairs = [('"a"', '"b"'), ('20001a', '20001b'), (bs + '"a' + bs + '"', bs + '"b' + bs + '"')]
    for i, (x, y) in enumerate(pairs):
        t = '\0%d' % i
        s = s.replace(x, t).replace(y, x).replace(t, y)
    return s
b, h = load(sys.argv[1]), load(sys.argv[2])
key = lambda r, f=lambda x: x: (r['method'], m0(r['path']), m0(f(r.get('req') or '')))
print('da01 requests', len(b), len(h))
print('statuses', sorted(collections.Counter(r['status'] for r in b).items()), sorted(collections.Counter(r['status'] for r in h).items()))
eq = collections.Counter(map(key, b)) == collections.Counter(map(key, h))
sw = collections.Counter(map(key, b)) == collections.Counter(key(r, swap) for r in h)
print('bodies equal under m0 as recorded:', eq, '| with the head\'s a and b exchanged:', sw)
A = collections.Counter(map(key, b)); B = collections.Counter(key(r, swap) for r in h)
for k, n in (A - B).items(): print('ONLY-BASE', n, k[1], k[2][:900])
for k, n in (B - A).items(): print('ONLY-HEAD-EXCHANGED', n, k[1], k[2][:900])
import difflib
for x, y in zip(sorted(A - B), sorted(B - A)):
    for op, i1, i2, j1, j2 in difflib.SequenceMatcher(None, x[2], y[2], autojunk=False).get_opcodes():
        if op != 'equal': print('  DIFF', op, repr(x[2][max(0, i1 - 30):i2 + 10]), '|', repr(y[2][max(0, j1 - 30):j2 + 10]))
