"""Final audit. For EVERY image the database references:
  1. the key exists in the manifest (it was copied),
  2. fetching it from the PUBLIC address (exactly what a browser does) returns 200, image/png, the right length,
     and a SHA-256 identical to the one recorded when it was downloaded from Cloudinary,
  3. a random sample (default 1500) is also re-downloaded from Cloudinary right now and compared again,
     so a file that changed at the source after the copy would show.
Prints a verdict; writes audit-failures.json if anything differs. Read-only."""
import json, hashlib, random, sys, urllib.request, concurrent.futures as cf, collections
SAMPLE = int(sys.argv[1]) if len(sys.argv) > 1 else 1500
refs = json.load(open('refs.json'))
man = {}
for l in open('manifest.jsonl'):
    m = json.loads(l); man[m['key']] = m
keys = {f"{r['cloud']}/v{r['version']}/{r['public_id']}.{r['format']}": r for r in refs}
missing = [k for k in keys if k not in man]
print(f'database references {len(keys)} distinct figures; manifest has {len(man)}; not copied: {len(missing)}')
fails = collections.defaultdict(list)
def get(url):
    req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0 (quizspace-audit)'})
    with urllib.request.urlopen(req, timeout=60) as r: return r.status, r.headers, r.read()
def check(k):
    try:
        st, h, data = get('https://img.unknowniitians.com/' + k)
        m = man[k]
        if st != 200: fails['status'].append((k, st)); return
        if not h.get('content-type', '').startswith('image/png'): fails['type'].append((k, h.get('content-type')))
        if len(data) != m['bytes']: fails['length'].append((k, len(data), m['bytes']))
        if hashlib.sha256(data).hexdigest() != m['sha256']: fails['hash'].append(k)
        if not h.get('cache-control', '').startswith('public'): fails['cache-control'].append((k, h.get('cache-control')))
    except Exception as e: fails['error'].append((k, str(e)))
todo = [k for k in keys if k in man]
with cf.ThreadPoolExecutor(16) as ex:
    for i, _ in enumerate(ex.map(check, todo), 1):
        if i % 2000 == 0: print(f'  public check {i}/{len(todo)}', flush=True)
random.seed(7); sample = random.sample(todo, min(SAMPLE, len(todo)))
def recheck(k):
    try:
        r = keys[k]; st, h, data = get(f"https://res.cloudinary.com/{r['cloud']}/image/upload/v{r['version']}/{r['public_id']}.{r['format']}")
        if hashlib.sha256(data).hexdigest() != man[k]['sha256']: fails['source-changed'].append(k)
    except Exception as e: fails['source-error'].append((k, str(e)))
with cf.ThreadPoolExecutor(8) as ex: list(ex.map(recheck, sample))
bad = sum(len(v) for v in fails.values()) + len(missing)
json.dump({'missing': missing, **fails}, open('audit-failures.json', 'w'), indent=1)
print(f'checked from the public address: {len(todo)} | re-checked against Cloudinary now: {len(sample)}')
print('RESULT:', 'ALL IDENTICAL - safe to switch' if bad == 0 else f'{bad} PROBLEM(S): ' + str({k: len(v) for k, v in fails.items()} | {'missing': len(missing)}))
sys.exit(0 if bad == 0 else 1)
