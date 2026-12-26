"""Turn checked research into src/connections/data.json. Usage: python3 build_links.py research1.json check1.json [research2.json check2.json ...]
Only links that an independent check confirmed or corrected are kept."""
import json, re, sys, pathlib, collections
here = pathlib.Path(__file__).parent; atlas = here / '../orgs'; orgs = {p.stem for p in atlas.glob('*.json')}
hubs, links, dropped = {}, [], []
sour = re.compile('|'.join(json.load(open(here / '../tone.json'))['never']), re.I)  # bad news never goes on the map
args = sys.argv[1:]
for research, check in zip(args[::2], args[1::2]):
    r = json.load(open(research)); hubs |= {h['id']: h for h in r['hubs']}; checks = {c['i']: c for c in json.load(open(check))}
    for i, l in enumerate(r['links']):
        c = checks.get(i)
        if not c or (c['from'], c['to']) != (l['from'], l['to']) or c['verdict'] == 'unsupported': dropped.append((l['from'], l['to'], l['type'], c and c['verdict'])); continue
        l |= c.get('new') or {}; l['source'] = c.get('source') or l['source']; l['how'] = c.get('how') or l.get('how'); l['checked'] = r.get('checked', '2026-12-25'); links.append(l)
hubs = {i: h for i, h in hubs.items() if i not in orgs}  # an investor with its own building on the map no longer needs to float
family = {frozenset((l['from'], l['to'])) for l in links if l['type'] == 'family'}
seen, out = set(), []
for l in links:
    key = (l['type'], *sorted((l['from'], l['to']))) if l['type'] != 'people' else (l['type'], *sorted((l['from'], l['to'])), l.get('label'))
    if l['type'] == 'partner' and frozenset((l['from'], l['to'])) in family: dropped.append((l['from'], l['to'], 'partner', 'already in the family tree')); continue
    if sour.search(f"{l.get('label') or ''} {l['detail']}"): dropped.append((l['from'], l['to'], l['type'], f"bad news: {l['detail']}")); continue
    bad = [x for x in (l['from'], l['to']) if x not in orgs and x not in hubs]
    if bad or key in seen: dropped.append((l['from'], l['to'], l['type'], f'unknown {bad}' if bad else 'duplicate')); continue
    seen.add(key); out.append(l)
threads = json.load(open(here / 'threads.json'))
json.dump({'hubs': list(hubs.values()), 'threads': threads, 'links': out}, open(here / '../../src/connections/data.json', 'w'), indent=1, ensure_ascii=False)
print(collections.Counter(l['type'] for l in out), collections.Counter(l['how'] for l in out), 'ended', sum(l.get('current') is False for l in out)); print('left out:', *dropped, sep='\n  ')
