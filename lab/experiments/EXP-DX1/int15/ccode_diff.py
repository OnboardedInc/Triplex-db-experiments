"""OPUS-INT15: the c-code form of two probe outputs (INT15_CCODE_FORM lines of ccode-probe.clj), compared as printed and
then with only reader-generated names masked (the 13:5x EST ruling): p<n>__<N># (the #() reader's parameters) and
<name>__<N>__auto__ (syntax-quote's auto-gensyms). Prints the first difference as printed, the generated names on each
side, and the masked verdict; exits 0 only when the masked forms are byte-equal. usage: python3 -I ccode_diff.py A B"""
import difflib, re, sys
def form(f):
    for l in open(f, encoding='utf-8'):
        if l.startswith('INT15_CCODE_FORM '): return l[len('INT15_CCODE_FORM '):].rstrip('\n')
    sys.exit('no INT15_CCODE_FORM line in ' + f)
gen = re.compile(r'p\d+__\d+#|[A-Za-z0-9*+!?<>=_.-]+?__\d+__auto__')
def mask(s): return gen.sub(lambda m: re.sub(r'__\d+', '__N', m.group(0)), s)
a, b = form(sys.argv[1]), form(sys.argv[2])
print('CCODE_DIFF lengths', len(a), len(b), '| as printed:', 'equal' if a == b else 'DIFFER')
for op, i1, i2, j1, j2 in difflib.SequenceMatcher(None, a, b, autojunk=False).get_opcodes()[:12]:
    if op != 'equal': print('  DIFF', op, repr(a[max(0, i1 - 25):i2 + 5]), '|', repr(b[max(0, j1 - 25):j2 + 5]))
print('CCODE_DIFF generated names', sorted(set(gen.findall(a))), '|', sorted(set(gen.findall(b))))
ma, mb = mask(a), mask(b)
print('CCODE_DIFF with only reader-generated names masked:', 'equal' if ma == mb else 'DIFFER')
for op, i1, i2, j1, j2 in difflib.SequenceMatcher(None, ma, mb, autojunk=False).get_opcodes()[:12]:
    if op != 'equal': print('  MASKED-DIFF', op, repr(ma[max(0, i1 - 25):i2 + 5]), '|', repr(mb[max(0, j1 - 25):j2 + 5]))
sys.exit(0 if ma == mb else 1)
