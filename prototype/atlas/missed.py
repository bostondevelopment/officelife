# /// script
# requires-python = ">=3.11"
# dependencies = ["duckdb", "shapely>=2.1", "numpy", "scipy", "jsonschema"]
# ///
"""Catch the names a city should have and does not. Run from the prototype folder with: uv run atlas/missed.py COMMAND

  offices TERRITORY [--all]    well-known employers from anywhere that have a workplace listed here and are not on the map
  audit                        organizations we researched that never reached the map, and names left out only for weak proof
  settle TERRITORY NAME --why "reason" [--recheck 2027-06]     record why a name stays off, so it is not asked again

`offices` joins two public lists: the places in Overture Maps and the employers in Wikidata that have staff numbers or shares.
They are leads, never proof: listings outlive the office. `rollout.py known` covers organizations based in the state; this covers the rest.
"""
import collections, datetime, glob, json, re, subprocess, sys, urllib.parse
from concurrent.futures import ThreadPoolExecutor
from atlas import ROOT, die, read, write

TODAY = datetime.date.today().isoformat(); SETTLED = ROOT / "settled.json"; DRAFTS = ROOT / "drafts"
SPARQL = "SELECT ?l ?s WHERE { ?i wdt:%s ?e ; wdt:P856 ?s ; wikibase:sitelinks ?l . FILTER(?l >= 3) }"
# Counters, shops, clinics and public buildings: never the kind of office this list is for.
COUNTER = re.compile(r"store|shop|dealer|restaurant|eatery|fuel|air_transport|airport|bank_or_credit|atm|hotel|lodging|food|cafe|coffee|beverage|\bbar\b|gym|fitness|wellness|rental|parking|recreation|museum|historic|beauty|station|insurance_agency|pharmacy|medical|health|clinic|dental|college|embass|school|library|playground|worship|theat|storage|wholesal|automotive|shipping|senior|government|ticket|travel|pool|music|dance|park$|home_service")
# One adviser, agent or lender's desk, not the company's office.
DESK = re.compile(r"advis|agent|mortgage|private (wealth|bank)|financial (se|ad)|insurance ?:|wealth man|\bteam\b|boutique|\batm\b|\blounge\b|\bclub$|kiosk|rental at", re.I)
WEAK = re.compile(r"proof|proven|prove|undated|not confirmed|no .{0,40}(source|address|page)|unconfirmed|conflict|only (an? )?(old|undated|directory)|refused|not researched|not checked|left out for count|capped", re.I)
due = lambda v: bool(v.get("recheck")) and v["recheck"] <= TODAY[:len(v["recheck"])]
plain = lambda t: re.sub(r"[^a-z0-9]", "", (t or "").lower())
def host(u):
    try: return re.sub(r"^www\d?\.", "", urllib.parse.urlparse(u if "//" in u else "//" + u).hostname or "")
    except ValueError: return ""

def employers():
    """Website and fame (number of Wikipedia languages) of about 20,000 employers. Kept for 90 days."""
    f = ROOT / "cache/employers.json"
    if f.exists() and (datetime.date.today() - datetime.date.fromisoformat(read(f)["on"])).days <= 90: return read(f)["fame"]
    def ask(p): return json.loads(subprocess.run(["curl", "-sfG", "-m", "120", "--retry", "2", "-A", "research-client/1.0", "-H", "Accept: application/sparql-results+json", "https://query.wikidata.org/sparql", "--data-urlencode", "query=" + SPARQL % p], capture_output=True, check=True).stdout)["results"]["bindings"]
    fame = {}
    with ThreadPoolExecutor(2) as ex:
        for rows in ex.map(ask, ("P1128", "P414")):
            for r in rows:
                if h := host(r["s"]["value"]): fame[h] = max(fame.get(h, 0), int(r["l"]["value"]))
    f.parent.mkdir(exist_ok=True); write(f, {"on": TODAY, "fame": fame}); return fame

def places(tid):
    """Every listed place in a city, downloaded once for each building-data release."""
    import duckdb
    T = read(ROOT / f"territories/{tid}/territory.json"); w, s, e, n = T["bbox"]; rel = T["buildings"]["release"]; f = ROOT / f"territories/{tid}/cache/places-{rel}-{w}-{s}-{e}-{n}.parquet"; c = duckdb.connect()
    if not f.exists():
        f.parent.mkdir(exist_ok=True)
        c.execute("install httpfs; load httpfs; install spatial; load spatial; set s3_region='us-west-2'; set enable_progress_bar=false")
        c.execute(f"copy (select names.primary n, websites[1] site, addresses[1].freeform addr, basic_category cat, operating_status st, confidence ok, ST_X(geometry) lng, ST_Y(geometry) lat from read_parquet('s3://overturemaps-us-west-2/release/{rel}/theme=places/type=place/*') where bbox.xmin between {w} and {e} and bbox.ymin between {s} and {n} and websites is not null) to '{f}'")
    return c.execute(f"select n,site,addr,cat,st,ok,lng,lat from '{f}'").fetchall()

def alike(name, h):
    """Is the listing the company itself, and not someone who only links to it? 'Schneider Electric' and se.com are."""
    stem, words = plain(h.rsplit(".", 2)[-2] if h.count(".") else h), [w for w in re.findall(r"[a-z0-9]+", (name or "").lower()) if w not in ("the", "and", "of", "inc", "llc")]
    return bool(words) and (stem in plain(name) or (len(words[0]) > 3 and words[0] in stem) or (len(stem) > 1 and "".join(w[0] for w in words).startswith(stem)))

def offices(tid, *more):
    fame, orgs = employers(), [read(f) for f in (ROOT / "orgs").glob("*.json")]; doms = {host(o["domain"]) for o in orgs if o.get("domain")}; names = {plain(n) for o in orgs for n in (o["name"], o.get("legalName")) if n}
    done = {plain(n): v for n, v in (read(SETTLED).get(tid, {}) if SETTLED.exists() else {}).items()}; by = collections.defaultdict(list)
    for r in places(tid):
        h = host(r[1])
        if h in fame and r[4] != "permanently_closed" and (r[5] or 0) >= .5 and alike(r[0], h): by[h].append(r)
    found, chains, single, asked = [], [], [], 0
    for h, rows in by.items():
        rows = [r for r in rows if not DESK.search(r[0])]; work = [r for r in rows if not COUNTER.search(r[3] or "")]
        if not rows: continue
        if h in doms or any(plain(r[0]) in names for r in rows): continue
        old = next((done[k] for k in {plain(r[0]) for r in rows} | {plain(h.split(".")[0])} if k in done), None)
        if old and not due(old): asked += 1; continue
        if len(rows) > 5: chains.append((fame[h], h, rows))
        elif work: found.append((fame[h], h, max(work, key=lambda r: r[5])))
        # A retailer's or a restaurant brand's office is filed as a shop: Chewy's Boston office is a "pet store". One listing in town is worth a look.
        elif len(rows) == 1 and re.search(r"store|shop|dealer|eatery|restaurant|food|beverage", rows[0][3] or ""): single.append((fame[h], h, rows[0]))
    found.sort(key=lambda x: (-x[0], x[1])); chains.sort(key=lambda x: (-x[0], x[1])); top = len(found) if "--all" in more else 60
    print(f"{len(found)} well-known employers have a workplace listed in {tid} and are not on the map ({asked} settled before). Best known first; prove each one.\n")
    for f, h, r in found[:top]: print(f"  {f:3}  {r[0][:38]:38}  {(r[2] or '')[:34]:34}  {h}")
    if len(found) > top: print(f"  and {len(found) - top} more (--all)")
    print(f"\n{len(single)} brands filed as a shop, with one listing here. Is it really their office? " + "; ".join(f"{r[0][:26]}, {(r[2] or '')[:22]}" for f, h, r in sorted(single, key=lambda x: (-x[0], x[1]))))
    print("\nMany branches here. Is there a corporate office among them? " + ", ".join(h for f, h, r in chains if any(re.search("financ|corporate|professional|technical|bank", x[3] or "") for x in r))[:900])

def audit():
    """Two leaks: a researched organization that is neither on the map nor explained, and a name dropped only because its proof was weak."""
    orgs = [read(f) for f in (ROOT / "orgs").glob("*.json")]; ids = {o["id"] for o in orgs}; names = {plain(o["name"]) for o in orgs}; doms = {host(o["domain"]) for o in orgs if o.get("domain")}
    settled = {plain(n) for t in (read(SETTLED).values() if SETTLED.exists() else []) for n, v in t.items() if not due(v)}; lost, weak = {}, {}
    on = lambda i, n, d="": i in ids or plain(n) in names or (host(d) in doms if d else False) or plain(n) in settled
    for f in sorted(DRAFTS.glob("**/*.json")):
        if f.name.endswith(".check.json") or "logos" in f.parts: continue
        try: d = read(f)
        except ValueError: continue
        if not isinstance(d, dict): continue
        c = f.with_suffix("").with_name(f.stem + ".check.json"); C = read(c) if c.exists() else {}; C = {x.get("id"): x for x in C.get("orgs", [])} if isinstance(C, dict) else {}
        drop = read(f.parent / "decisions.json").get("drop_orgs", {}) if (f.parent / "decisions.json").exists() else {}
        for o in d.get("orgs") or []:
            if not isinstance(o, dict) or not o.get("place") or on(o["id"], o["name"], o.get("domain") or ""): continue
            v = ((C.get(o["id"]) or {}).get("address") or {}); v = v.get("verdict") if isinstance(v, dict) else v; why = drop.get(o["id"]) if isinstance(drop, dict) else None
            if why and not WEAK.search(why): continue
            (weak if why else lost)[plain(o["name"])] = (o["name"], f"{f.parent.name}/{f.name}", why or f"checker said {v}; no reason recorded")
        for x in d.get("skipped") or []:
            if isinstance(x, dict) and x.get("name") and WEAK.search(x.get("why") or "") and not on(None, x["name"]): weak.setdefault(plain(x["name"]), (x["name"], f"{f.parent.name}/{f.name}", x["why"]))
    print(f"{len(lost)} researched and lost, with no reason on record. Import each one, or settle it:"); [print(f"  {a[:36]:36}  {b:28}  {w[:110]}") for a, b, w in lost.values()]
    print(f"\n{len(weak)} left out only for weak proof. Look again with better sources when a round touches that city:"); [print(f"  {a[:36]:36}  {b:28}  {w[:110]}") for a, b, w in weak.values()]
    return bool(lost)

def settle(tid, name, *more):
    if "--why" not in more: die('settle needs --why "reason"')
    if not (ROOT / f"territories/{tid}").exists(): die(f"no territory {tid}")
    S = read(SETTLED) if SETTLED.exists() else {}; x = {"why": more[more.index("--why") + 1], "on": TODAY}
    if "--recheck" in more: x["recheck"] = more[more.index("--recheck") + 1]
    S.setdefault(tid, {})[name] = x; write(SETTLED, {k: dict(sorted(v.items())) for k, v in sorted(S.items())}); print(f"settled {name} in {tid}")

if __name__ == "__main__":
    a = sys.argv[1:]
    if len(a) >= 2 and a[0] == "offices": offices(*a[1:])
    elif a == ["audit"]: sys.exit(audit())
    elif len(a) >= 3 and a[0] == "settle": settle(*a[1:])
    else: die(__doc__)
