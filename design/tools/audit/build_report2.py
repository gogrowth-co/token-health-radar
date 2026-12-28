import json, os, subprocess, html, collections
F = os.path.expanduser('~/.local/bin/ffmpeg')
OUT = 'report2'; os.makedirs(OUT, exist_ok=True)
B = [r for r in json.load(open('before/metrics.json')) if not r.get('error')]
A = [r for r in json.load(open('after6/metrics.json')) if not r.get('error')]
ERR = [r for d in ('before', 'after6') for r in json.load(open(f'{d}/metrics.json')) if r.get('error')]
S = json.load(open('stats.json'))
SIZES = [360, 390, 768, 1024, 1280, 1440, 1920]
NAMES = {'home': 'Home', 'pricing': 'Pricing', 'auth': 'Sign in', 'reset-password': 'Reset password', 'confirm': 'Confirm token', 'scan-loading': 'Scan in progress',
         'scan-result': 'Scan result', 'token-directory': 'Token reports list', 'token-report': 'Token report', 'copilot': 'Copilot', 'dashboard': 'Dashboard (signed out)',
         'ai-agents': 'AI agent tokens', 'agent-payments': 'Agent payments', 'agent-scan': 'Agent scan', 'agent-scan-search': 'Agent search results', 'agent-directory': 'Agent directory',
         'agent-scan-result': 'Agent result', 'publications': 'Publications', 'publication-article': 'Article', 'token-scan-guide': 'Token scan guide', 'comparison': 'Token Sniffer comparison',
         'solana-launchpads': 'Solana launchpads', 'ethereum-launchpads': 'Ethereum launchpads', 'privacy': 'Privacy', 'terms': 'Terms', 'unsubscribe': 'Unsubscribe', 'not-found': 'Page not found'}
ORDER = list(NAMES)

def ff(args):
    subprocess.run([F, '-v', 'error', '-y'] + args, check=True)

def hstack(files, heights, out, gap=16, bg='0x0A0C10'):
    ins = []; filt = ''; n = len(files)
    for i, (f, h) in enumerate(zip(files, heights)):
        ins += ['-i', f]; filt += f'[{i}]scale=-2:{h},pad=iw+{gap if i < n - 1 else 0}:ih:0:0:color={bg}[v{i}];'
    filt += ''.join(f'[v{i}]' for i in range(n)) + f'hstack=inputs={n}'
    ff(ins + ['-filter_complex', filt, '-q:v', '4', out])

def pick(d, slug, w, theme, kind='fold'):
    p = f'{d}/{slug}.{w}.{theme}.{kind}.jpg'
    return p if os.path.exists(p) else None

# 1. the lead picture and the per-screen pairs (before light = what visitors got by default, after dark = the new default)
for slug in ORDER:
    b3, a3, b14, a14 = pick('before', slug, 390, 'light'), pick('after6', slug, 390, 'dark'), pick('before', slug, 1440, 'light'), pick('after6', slug, 1440, 'dark')
    if b3 and a3: hstack([b3, a3], [640, 640], f'{OUT}/p-{slug}.jpg')
    if b14 and a14: hstack([b14, a14], [420, 420], f'{OUT}/d-{slug}.jpg')
# 2. one screen at every size, new look
for slug in ['scan-result', 'home']:
    fs = [pick('after6', slug, w, 'dark') for w in SIZES]
    if all(fs): hstack(fs, [360] * 7, f'{OUT}/sizes-{slug}.jpg', gap=12)
# 3. daylight version
fs = [pick('after6', s, w, 'light') for s, w in [('scan-result', 390), ('home', 390), ('scan-result', 1440)]]
if all(fs): hstack(fs, [520] * 3, f'{OUT}/light.jpg')
# 4. the full result page, phone, before and after (tall)
b, a = None, None
if b and a:
    ff(['-i', b, '-i', a, '-filter_complex', '[0]crop=390:2400:0:0,pad=406:2400:0:0:color=0x0A0C10[x];[1]crop=390:2400:0:0[y];[x][y]hstack', '-q:v', '5', f'{OUT}/full-scan-result.jpg'])
st = ['scan-result-healthy', 'scan-result-partial', 'scan-result-limited', 'scan-result-labelled', 'scan-result-nodata']
fs = [pick('after6', x, 390, 'dark') for x in st]
if all(fs): hstack(fs, [640] * 5, f'{OUT}/states-phone.jpg')
fs = [pick('after6', x, 1440, 'dark') for x in st[:3]]
if all(fs): hstack(fs, [420] * 3, f'{OUT}/states-desktop.jpg')
subprocess.run(['cp', '../reel/sheet.jpg', f'{OUT}/reel.jpg'])
ff(['-i', '../reel/sheet.jpg', '-vf', 'scale=1200:-1', '-q:v', '5', f'{OUT}/reel.jpg'])

idx = lambda rows, theme: {(r['slug'], r['w']): r for r in rows if r['theme'] == theme}
bi, ai = idx(B, 'light'), idx(A, 'dark')
def cell(r):
    if not r: return None
    phone = r['w'] < 700
    return {'f': r['fontSizeCount'], 't': r['tapSmall'] if phone else None, 'h': r['hscroll'], 's': r['smallTextShare'] > 0, 'o': round(100 * r['spacing']['off4'] / max(1, r['spacing']['n']))}
rows = []
for slug in ORDER:
    rows.append({'slug': slug, 'name': NAMES[slug], 'cells': [{'w': w, 'b': cell(bi.get((slug, w))), 'a': cell(ai.get((slug, w)))} for w in SIZES]})
big = lambda r: (r['biggest'] or [{}])[0]
lead = {'b': big(bi[('scan-result', 390)]), 'a': big(ai[('scan-result', 390)])}
# the score numeral itself: before it was the SVG text inside the ring (the size is in the capture's font list), after it is the largest text
bsizes = [float(s) for s, c in bi[('scan-result', 390)]['fontSizes']]
lead['bScore'] = 14.4 if 14.4 in bsizes else None
lead['aScore'] = round(max(x['fs'] for x in ai[('scan-result', 390)]['biggest']))
assert lead['bScore'], bsizes
gridnote = ('Every capture succeeded.' if not ERR else 'Captures that failed: ' + ', '.join(sorted(set(f"{NAMES.get(r['slug'], r['slug'])} at {r['w']}" for r in ERR))) + '.')
data = {'gridnote': gridnote, 'stats': S, 'rows': rows, 'lead': lead, 'sizes': SIZES, 'screens': [{'slug': s, 'name': NAMES[s], 'p': os.path.exists(f'{OUT}/p-{s}.jpg'), 'd': os.path.exists(f'{OUT}/d-{s}.jpg')} for s in ORDER]}
json.dump(data, open(f'{OUT}/data.json', 'w'))
print('images', len(os.listdir(OUT)), 'lead', lead)
print(sum(os.path.getsize(f'{OUT}/{f}') for f in os.listdir(OUT)) // 1024, 'KB')
