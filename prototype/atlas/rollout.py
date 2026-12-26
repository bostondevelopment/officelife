# /// script
# requires-python = ">=3.11"
# ///
"""Plan how a whole state gets covered, and keep the plan up to date. Run from the prototype folder with: uv run atlas/rollout.py COMMAND

  enter STATE "Name" ZONE       open a state (ma, vt, ia ...): make states/STATE/profile.json and download the public figures
  sources STATE                 search for parcel services to choose from
  parcels STATE URL --credit "Who" [--page URL] [--covers FIPS,FIPS]     read a service's fields, test it, and record it
  probe STATE                   test every source in the profile again
  plan STATE                    divide the state, score and order the sections, write plan.json and PLAN.md
  next STATE [N]                the next areas to map, with the exact commands
  find STATE "Town"             which section a town is in, and its place in the order
  known STATE [--fresh]         the famous organizations based here: on our map, missing from it, or waiting in a section
  check STATE                   prove that nothing is missing or counted twice

What can be calculated is calculated: the same data always gives the same plan. Judgment goes in states/STATE/adjust.json,
always with a reason: {"score": {"section-id": {"points": 8, "why": "..."}}, "move": {"town id": {"to": "section-id", "why": "..."}},
"names": {"section-id": "Better name"},
"centers": {"Town": "why it deserves a section of its own"}, "known": {"Q123": "why this famous name does not belong on the map"}}. Points are limited to 15 either way.

Each state has its own profile, because states differ: which unit divides them (towns, or cities plus the land between), which parcel
service covers which county, what its use codes mean, and which registers and papers prove a fact there.
Outside the US, set "units": {"kind": "table"} and give states/STATE/units.csv: id,name,lat,lng,population,jobs[,sector columns].
"""
import collections, csv, datetime, gzip, io, json, math, pathlib, re, subprocess, sys, urllib.parse
from concurrent.futures import ThreadPoolExecutor

ROOT = pathlib.Path(__file__).resolve().parent; TODAY = datetime.date.today().isoformat()
read = lambda p: json.loads(pathlib.Path(p).read_text())
def write(p, o): p = pathlib.Path(p); p.parent.mkdir(parents=True, exist_ok=True); p.write_text(json.dumps(o, indent=1, ensure_ascii=False) + "\n")
def die(m): sys.exit(f"rollout: {m}")
def get(url, params=(), binary=False):
    a = ["curl", "-sfGL", "-m", "90", "--retry", "2", "-A", "research-client/1.0", url]
    for p in params: a += ["--data-urlencode", p]
    b = subprocess.run(a, capture_output=True, check=True).stdout
    return b if binary else json.loads(b)
def opt(a, k, d=None): return a[a.index(k) + 1] if k in a and a.index(k) + 1 < len(a) else d
home = lambda s: ROOT / "states" / s
def profile(s): return read(home(s) / "profile.json") if (home(s) / "profile.json").exists() else die(f"{s} has not been entered yet: rollout.py enter {s} \"Name\" Zone")

LODES = "https://lehd.ces.census.gov/data/lodes/LODES8"
TIGER = "https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/tigerWMS_Census2020/MapServer"
# States whose towns cover all the land and run their own affairs. Elsewhere cities are islands with county land between them.
TOWNS = {"ct", "me", "ma", "mi", "mn", "nh", "nj", "ny", "pa", "ri", "vt", "wi"}
TAGS = r"\s+(charter township|consolidated government|metropolitan government|unified government|city and borough|census subarea|town city|town|city|village|borough|cdp|ccd|township|municipality|plantation|ut|unorganized)$"
SECTORS = ("farming, forestry and fishing", "mining, oil and gas", "utilities", "construction", "manufacturing", "wholesale", "retail", "transport and warehousing", "information and media", "finance and insurance", "real estate", "professional and technical services", "company head offices", "business support", "education", "health care", "arts and recreation", "hotels and restaurants", "other services", "government")
# Which of our industries a sector feeds. None means the map has nowhere to file it yet.
FILED = (None, None, "energy", None, "manufacturing", None, "brand", None, "media", "bank", None, "services", None, None, "education", "health", "venue", "travel", None, "government")

# ---------------------------------------------------------------- entering a state

def enter(s, name, zone):
    if (home(s) / "profile.json").exists(): die(f"{s} is already open; edit its profile or run plan")
    if not re.fullmatch(r"[a-z]{2}", s): die("use the two-letter code; outside the US, copy a profile by hand (see the help)")
    page = get(f"{LODES}/{s}/wac/", binary=True).decode(); years = sorted(set(re.findall(rf"{s}_wac_S000_JT00_(\d{{4}})", page))) or die("no job figures for that state")
    P = {"id": s, "name": name, "country": "US", "timezone": zone, "timezones": {}, "units": {"kind": "town" if s in TOWNS else "city", "why": "Towns cover all the land here." if s in TOWNS else "Cities, plus the county land between them."},
         "sources": {"jobs": {"provider": "lodes", "year": int(years[-1]), "url": f"{LODES}/{s}/", "credit": "US Census Bureau, LEHD"}, "places": {"provider": "tigerweb", "year": 2020, "url": TIGER, "credit": "US Census Bureau"}},
         "parcels": [], "proof": {k: None for k in ("business register", "largest employers", "business news", "planning and permits", "schools and colleges", "hospitals", "transit")}, "rules": [], "quirks": []}
    if int(years[-1]) < datetime.date.today().year - 4: P["quirks"].append(f"The newest job figures are from {years[-1]}. Check large employers by hand before trusting the order.")
    write(home(s) / "profile.json", P); download(s, P); print(f"Opened {name}: job figures for {years[-1]}, divided by {P['units']['kind']}. Next: rollout.py sources {s}, then plan {s}. Fill in \"proof\" before research.")

def download(s, P):
    c = home(s) / "cache"; c.mkdir(parents=True, exist_ok=True); y = P["sources"]["jobs"]["year"]
    def file(u, n):
        if not (c / n).exists(): (c / n).write_bytes(get(u, binary=True))
    def layer(n, i, st):
        if (c / n).exists(): return
        out, at = [], 0
        while True:
            r = get(f"{TIGER}/{i}/query", [f"where=STATE='{st}'", "outFields=GEOID,NAME,BASENAME,POP100,AREALAND,CENTLAT,CENTLON", "returnGeometry=false", f"resultOffset={at}", "resultRecordCount=1000", "orderByFields=GEOID", "f=json"])
            if "features" not in r: die(f"the Census map service refused layer {i}: {r.get('error')}")
            out += [x["attributes"] for x in r["features"]]; at += 1000
            if len(r["features"]) < 1000: break
        write(c / n, out)
    with ThreadPoolExecutor(3) as ex: list(ex.map(lambda a: file(*a), ((f"{LODES}/{s}/{s}_xwalk.csv.gz", "blocks.csv.gz"), (f"{LODES}/{s}/wac/{s}_wac_S000_JT00_{y}.csv.gz", "jobs.csv.gz"), (f"{LODES}/{s}/rac/{s}_rac_S000_JT00_{y}.csv.gz", "homes.csv.gz"))))
    st = next(csv.DictReader(io.TextIOWrapper(gzip.open(c / "blocks.csv.gz"))))["st"].zfill(2)
    with ThreadPoolExecutor(4) as ex: list(ex.map(lambda a: layer(*a, st), (("towns.json", 20), ("cities.json", 26), ("villages.json", 28), ("counties.json", 82))))

# ---------------------------------------------------------------- figures for every town

def blocks(s, P):
    """Every block with jobs or homes: (unit id, lng, lat, jobs, sectors, working residents, county), and the units themselves."""
    if P["units"]["kind"] == "table":
        U, B = {}, []
        for r in csv.DictReader(open(home(s) / "units.csv")):
            sec = [int(float(r.get(x) or 0)) for x in SECTORS]; U[r["id"]] = {"id": r["id"], "name": r["name"], "county": r.get("county", ""), "people": int(r["population"])}
            B.append((r["id"], float(r["lng"]), float(r["lat"]), int(r["jobs"]), sec, 0, r.get("county", "")))
        return U, B
    c = home(s) / "cache"
    if not (c / "jobs.csv.gz").exists(): download(s, P)
    rows = lambda n: csv.DictReader(io.TextIOWrapper(gzip.open(c / n)))
    J = {r["w_geocode"]: (int(r["C000"]), [int(r[f"CNS{i:02}"]) for i in range(1, 21)]) for r in rows("jobs.csv.gz")}; H = {r["h_geocode"]: int(r["C000"]) for r in rows("homes.csv.gz")}
    U, B, town = {}, [], P["units"]["kind"] == "town"; bare = lambda t: re.sub(TAGS, "", re.sub(r"\s*\(.*$|,\s*[A-Z]{2}$", "", t), flags=re.I).strip()      # once only: "Iowa City city" is Iowa City
    exact, digits, named = {}, collections.defaultdict(list), collections.defaultdict(list)
    for n in ("towns.json", "cities.json", "villages.json"):
        for x in read(c / n): exact[x["GEOID"]] = x; digits[n == "towns.json", x["GEOID"][-5:]].append(x); named[n == "towns.json", bare(x["NAME"]).lower()].append(x)
    def people(u, name, sub):
        """The official count. Counties and towns do get renumbered between releases, so fall back to the town's own digits, then its name, if only one fits."""
        if u in exact: return exact[u]["POP100"]
        return next((hit[0]["POP100"] for hit in (digits[sub, u[-5:]], named[sub, name.lower()]) if len(hit) == 1), None)
    for r in rows("blocks.csv.gz"):
        g = r["tabblk2020"]; j, sec = J.get(g, (0, None)); h = H.get(g, 0)
        if town or r["stplc"].strip("9") == "": u, name = r["ctycsub"], r["ctycsubname"]
        else: u, name = r["stplc"], r["stplcname"]
        if u not in U:
            clean = bare(name); rest = not town and u == r["ctycsub"]
            U[u] = {"id": u, "name": f"{clean} (outside the cities)" if rest else clean, "county": r["cty"], "countyName": r["ctyname"].split(",")[0], "people": None if rest else people(u, clean, u == r["ctycsub"]), "rest": rest}
        if j or h: B.append((u, float(r["blklondd"]), float(r["blklatdd"]), j, sec or [0] * 20, h, r["cty"]))
    # County land between cities has no official count of its own, so share out what the county has left by where working residents live.
    lost = [u for u in U.values() if u["people"] is None or u["rest"]]
    if lost:
        res = collections.Counter(); [res.update({b[0]: b[5]}) for b in B]; known = [u for u in U.values() if u not in lost]
        rate = sum(u["people"] for u in known) / max(1, sum(res[u["id"]] for u in known))
        official = sum(x["POP100"] for x in read(c / "counties.json")); share = max(0, official - sum(u["people"] for u in known)) / max(1, sum(res[u["id"]] for u in lost)) if known else rate
        for u in lost: u["people"] = round(res[u["id"]] * share); u["estimated"] = True
    return {i: u for i, u in U.items() if i.strip("9") or i in {b[0] for b in B}}, B      # water with no town, no homes and no jobs is left out

def km(a, b): return math.hypot((a[0] - b[0]) * 111.32 * math.cos(math.radians((a[1] + b[1]) / 2)), (a[1] - b[1]) * 110.99)

def covered(s):
    """The map areas we already have in this state."""
    out = {}
    for f in sorted((ROOT / "territories").glob("*/territory.json")):
        t = read(f)
        if t.get("state") == s: out[t["id"]] = t["bbox"]
    return out
inside = lambda b, x, y: b[0] < x < b[2] and b[1] < y < b[3]

# ---------------------------------------------------------------- the names everyone expects

KNOWN = """SELECT ?i ?iLabel ?iDescription ?links ?at ?own ?site ?end ?sameLabel WHERE {
  { SELECT DISTINCT ?i ?hq ?links WHERE { ?st wdt:P300 "%s" . ?hq wdt:P131* ?st . ?i wdt:P159 ?hq ; wikibase:sitelinks ?links . FILTER(?links >= 4) } }
  OPTIONAL { ?hq wdt:P625 ?at } OPTIONAL { ?i p:P159/pq:P625 ?own } OPTIONAL { ?i wdt:P856 ?site } OPTIONAL { ?i wdt:P576 ?end } OPTIONAL { ?i wdt:P1366 ?same }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en" } }"""
plain = lambda t: re.sub(r"\b(the|inc|llc|corp|corporation|company|co|ltd|limited|group|holdings|technologies|of|and)\b|[^a-z0-9]", "", t.lower())
host = lambda u: re.sub(r"^www\.", "", urllib.parse.urlparse(u if "//" in u else "//" + u).hostname or "")
def famous(s, P, U, B, own, fresh=False):
    """Organizations with a headquarters in this state and articles in at least four languages, from Wikidata. Fame is the number of languages.
    These are leads: a headquarters there can be out of date, so research still has to prove each one."""
    f = home(s) / "cache/known.json"; iso = P.get("iso") or (f"US-{s.upper()}" if P["country"] == "US" else None)
    if not iso: return []
    if fresh or not f.exists() or (datetime.date.today() - datetime.date.fromisoformat(read(f)["on"])).days > 90:
        r = json.loads(subprocess.run(["curl", "-sfG", "-m", "90", "--retry", "1", "-A", "research-client/1.0", "-H", "Accept: application/sparql-results+json", "https://query.wikidata.org/sparql", "--data-urlencode", "query=" + KNOWN % iso], capture_output=True, check=True).stdout)
        write(f, {"on": TODAY, "rows": [{k: v["value"] for k, v in x.items()} for x in r["results"]["bindings"]]})
    by = {}
    for r in read(f)["rows"]:
        x = by.setdefault(r["i"].rsplit("/", 1)[1], {"id": r["i"].rsplit("/", 1)[1], "name": r["iLabel"], "what": r.get("iDescription", ""), "fame": int(r["links"]), "spots": set(), "exact": set(), "sites": set(), "gone": False})
        for k, to in (("at", "spots"), ("own", "exact")):
            if m := re.match(r"Point\((\S+) (\S+)\)", r.get(k, "")): x[to].add((float(m[1]), float(m[2])))
        if r.get("site"): x["sites"].add(host(r["site"]))
        if r.get("end", "9999")[:10] <= TODAY: x["gone"] = True
    O = [read(q) for q in (ROOT / "orgs").glob("*.json")]; doms = {host(o["domain"]): o["id"] for o in O if o.get("domain")}; names = {plain(n): o["id"] for o in O for n in (o["name"], o.get("legalName")) if n}; words = lambda t: set(re.findall(r"[a-z0-9]+", t.lower())) - {"the", "of", "and", "inc", "company", "corporation", "technologies", "group"}; short = [(words(o["name"]), o["id"]) for o in O if len(plain(o["name"])) > 3]; skip = read(home(s) / "adjust.json").get("known", {}) if (home(s) / "adjust.json").exists() else {}
    grid = collections.defaultdict(list); [grid[round(b[1], 1), round(b[2], 1)].append(b) for b in B]; out = []
    for x in by.values():
        if x["gone"] or re.fullmatch(r"Q\d+", x["name"]): continue
        at = min(x["exact"] or x["spots"], default=None)
        if not at: continue
        close = [b for dx in (-.1, 0, .1) for dy in (-.1, 0, .1) for b in grid[round(round(at[0], 1) + dx, 1), round(round(at[1], 1) + dy, 1)]]
        if not close: continue
        u = U[min(close, key=lambda b: km((b[1], b[2]), at))[0]]; org = next((doms[d] for d in sorted(x["sites"]) if d in doms), None) or names.get(plain(x["name"])); mine = words(x["name"]); like = None if org else next((i for w, i in short if len(w) > 1 and w <= mine or len(mine) > 1 and mine <= w), None) or next((i for w, i in short if len(w) == 1 and w <= mine), None)
        out.append({"id": x["id"], "name": x["name"], "what": x["what"], "fame": x["fame"], "town": u["name"], "unit": u["id"], "org": org or like, "status": "on the map" if org else "part of one on the map" if like else "left out" if x["id"] in skip else "missing" if any(inside(t, *at) for t in own.values()) else "waiting", **({"why": skip[x["id"]]} if x["id"] in skip and not org else {})})
    return sorted(out, key=lambda x: (-x["fame"], x["name"]))

def known(s, *more):
    P = profile(s); U, B = blocks(s, P); K = famous(s, P, U, B, covered(s), "--fresh" in more); R = read(home(s) / "plan.json") if (home(s) / "plan.json").exists() else {"sections": []}; sec = {t["id"]: x for x in R["sections"] for t in x["towns"]}
    write(home(s) / "known.json", K); n = collections.Counter(x["status"] for x in K); print(f"{len(K)} famous organizations based in {P['name']}: " + ", ".join(f"{v} {k}" for k, v in n.most_common()) + "\n\nMISSING from areas we have already mapped (add each one, or give a reason under \"known\" in adjust.json):")
    for x in K:
        if x["status"] == "missing": print(f"  {x['fame']:3}  {x['name']}, {x['town']}: {x['what'][:80]}  {x['id']}")
    print("\nWAITING, by section:"); w = collections.defaultdict(list); [w[sec[x["unit"]]["order"] if x["unit"] in sec else 999].append(x) for x in K if x["status"] == "waiting"]
    for o in sorted(w): print(f"  {o}. " + ", ".join(f"{x['name']} ({x['town']}, {x['fame']})" for x in w[o][:14]) + (f" and {len(w[o]) - 14} more" if len(w[o]) > 14 else ""))

# ---------------------------------------------------------------- dividing, scoring and ordering

WIDE, HIGH = 10.5, 8.5          # kilometres: one map area
def windows(bl, taken, names, share=.9, most=8):
    """Place map areas over the most jobs, one after another, until most of the section's jobs are inside one."""
    if not bl: return []
    lat0 = sum(b[2] for b in bl) / len(bl); kx, ky = 111.32 * math.cos(math.radians(lat0)), 110.99; total = sum(b[3] for b in bl); left = [b for b in bl if not any(inside(t, b[1], b[2]) for t in taken)]; out = []; boxes = list(taken)
    done = total - sum(b[3] for b in left)
    while left and len(out) < most and done < share * total:
        cell = collections.Counter(); [cell.update({(int(b[1] * kx), int(b[2] * ky)): b[3]}) for b in left]; W, H = int(WIDE), int(HIGH); best = None
        near = collections.Counter()
        for (x, y), j in cell.items():
            for dx in range(W):
                for dy in range(H): near[x - dx, y - dy] += j
        for (x, y), j in sorted(near.items(), key=lambda v: (-v[1], v[0])):
            box = [x / kx, y / ky, (x + WIDE) / kx, (y + HIGH) / ky]
            over = max((max(0, min(box[2], t[2]) - max(box[0], t[0])) * max(0, min(box[3], t[3]) - max(box[1], t[1])) / ((box[2] - box[0]) * (box[3] - box[1])) for t in boxes), default=0)
            if over < .2: best = (box, j); break
        if not best: break
        box = best[0]; got = [b for b in left if inside(box, b[1], b[2])]; j = sum(b[3] for b in got)
        if not got or ((out or done > .5 * total) and j < max(1500, min(15000, .05 * total))): break
        # Slide the area so the jobs sit in the middle of it.
        cx, cy = sum(b[1] * b[3] for b in got) / max(1, j), sum(b[2] * b[3] for b in got) / max(1, j); mid = [cx - WIDE / 2 / kx, cy - HIGH / 2 / ky, cx + WIDE / 2 / kx, cy + HIGH / 2 / ky]
        if not any(max(0, min(mid[2], t[2]) - max(mid[0], t[0])) * max(0, min(mid[3], t[3]) - max(mid[1], t[1])) > .2 * (mid[2] - mid[0]) * (mid[3] - mid[1]) for t in boxes):
            again = [b for b in left if inside(mid, b[1], b[2])]
            if sum(b[3] for b in again) >= .97 * j: box, got = mid, again; j = sum(b[3] for b in got)
        by = collections.Counter(); [by.update({b[0]: b[3]}) for b in got]
        out.append({"name": next((names[i] for i, _ in by.most_common() if names[i] not in [a["name"] for a in out]), names[by.most_common(1)[0][0]]), "towns": [names[i] for i, n in by.most_common(6) if n > .02 * j], "center": [round((box[0] + box[2]) / 2, 4), round((box[1] + box[3]) / 2, 4)], "jobs": j, "hot": [[round(b[1], 4), round(b[2], 4), b[3]] for b in sorted(got, key=lambda b: -b[3])[:5]]})
        boxes.append(box); done += j; ids = {id(b) for b in got}; left = [b for b in left if id(b) not in ids]
    return out

def slug(t): return re.sub(r"[^a-z0-9]+", "-", t.lower()).strip("-")
def build(s):
    P = profile(s); U, B = blocks(s, P); A = read(home(s) / "adjust.json") if (home(s) / "adjust.json").exists() else {}; own = covered(s); of = collections.defaultdict(list)
    for b in B: of[b[0]].append(b)
    for i, u in U.items():
        bl = of[i]; u["jobs"] = sum(b[3] for b in bl); w = [(b, b[3] + b[5] * .2 + .01) for b in bl]; t = sum(x for _, x in w)
        u["at"] = [sum(b[1] * x for b, x in w) / t, sum(b[2] * x for b, x in w) / t] if t else None
    live = [u for u in U.values() if u["at"]]; state = sum(u["jobs"] for u in live) or 1; gone = [u for u in U.values() if not u["at"]]
    # Centers: the biggest job towns, kept apart, closer together where a state is crowded. Then one for any corner left too far from all of them.
    big = sorted(live, key=lambda u: (-u["jobs"], u["id"])); floor = max(2500, state * .0015); centers = []
    for u in big:
        if u["jobs"] < floor: break
        gap = 15 if u["jobs"] >= 25000 else 20 if u["jobs"] >= 10000 else 30 if u["jobs"] >= 6000 else 40        # small towns need more room to earn a section
        if all(km(u["at"], c["at"]) > gap for c in centers): centers.append(u)
    for k, why in A.get("centers", {}).items():
        u = next((u for u in live if k in (u["id"], u["name"])), None) or die(f"adjust.json centers a section on an unknown town {k}")
        if not why: die(f"a section centered on {k} needs a reason")
        if u not in centers: centers.append(u)
    centers = centers or big[:1]; small = max(1500, state * .0005); weak = set()
    while True:     # a far corner earns its own section only if enough people work around it; empty country joins the nearest one
        far = next((u for u in big if u["id"] not in weak and min(km(u["at"], c["at"]) for c in centers) > 45), None)
        if not far: break
        if sum(v["jobs"] for v in live if km(far["at"], v["at"]) < 25) >= small: centers.append(far)
        else: weak.add(far["id"])
    pull = lambda u, c: km(u["at"], c["at"]) / max(1, c["jobs"] / 10000) ** .12
    group = collections.defaultdict(list)
    for u in live: group[min(centers, key=lambda c: (pull(u, c), c["id"]))["id"]].append(u)
    # A section is named after its biggest job towns, whichever one it grew from.
    S, plainname = {}, lambda u: u["name"].replace(" (outside the cities)", ""); lead = {k: sorted(us, key=lambda u: (-u["jobs"], u["id"])) for k, us in group.items()}; heads = collections.Counter(slug(plainname(us[0])) for us in lead.values())
    for us in lead.values():
        i = slug(plainname(us[0])); i += "-" + slug(us[0].get("countyName") or us[0]["id"]).replace("-county", "") if heads[i] > 1 else ""
        S[i] = {"id": i, "center": " and ".join(dict.fromkeys(plainname(u) for u in us[:2] if u["jobs"] >= .55 * us[0]["jobs"])), "units": us}
    for k, m in A.get("move", {}).items():
        u = next((u for u in live if k in (u["id"], u["name"])), None) or die(f"adjust.json moves an unknown town {k}")
        if not m.get("why"): die(f"moving {k} needs a reason")
        for x in S.values(): x["units"] = [v for v in x["units"] if v is not u]
        (S.get(m["to"]) or die(f"adjust.json moves {k} to an unknown section {m['to']}"))["units"].append(u)
    # Places where nobody lives or works still belong somewhere: with a neighbour in the same county.
    for u in gone:
        same = [k for k, x in S.items() if any(v["county"] == u["county"] for v in x["units"])]; S[sorted(same)[0] if same else sorted(S)[0]]["units"].append(u)
    f = ROOT / "states/benchmark.json"; base = read(f) if f.exists() else {"organizations": 0}; boxes = list(own.values()); count = {}
    for k, t in own.items():        # the fullest map so far sets what "full" means everywhere
        o = ROOT.parent / f"public/atlas/{k}/orgs.json"; n = len(read(o)) if o.exists() else 0
        count[k] = n
        if n and n >= base["organizations"]: base = {"organizations": n, "jobs": sum(b[3] for b in B if inside(t, b[1], b[2])), "from": k}; write(f, base)
    if not base["organizations"]: die("no finished map to measure against")
    # An area counts as captured once it holds at least 60% of the organizations its jobs call for. Until then it is only started.
    want = {k: max(10, base["organizations"] * math.sqrt(sum(b[3] for b in B if inside(t, b[1], b[2])) / base["jobs"])) for k, t in own.items()}
    full = [t for k, t in own.items() if count[k] >= .6 * want[k]]; begun = {k: t for k, t in own.items() if count[k] < .6 * want[k]}
    mix = [sum(b[4][k] for b in B) for k in range(20)]; out = []; names = {i: u["name"].replace(" (outside the cities)", " outskirts") for i, u in U.items()}
    def near(sec): return min((km(sec, [(t[0] + t[2]) / 2, (t[1] + t[3]) / 2]) for t in boxes), default=None)
    for x in S.values():
        if not x["units"]: continue
        bl = [b for u in x["units"] for b in of[u["id"]]]; jobs = sum(b[3] for b in bl); mapped = sum(b[3] for b in bl if any(inside(t, b[1], b[2]) for t in full)); held = sum(b[3] for b in bl if any(inside(t, b[1], b[2]) for t in boxes)); sec = [sum(b[4][k] for b in bl) for k in range(20)]
        w = sum(b[3] + .01 for b in bl); at = [sum(b[1] * (b[3] + .01) for b in bl) / w, sum(b[2] * (b[3] + .01) for b in bl) / w]
        known = sorted((k for k in range(20) if sec[k] >= .04 * max(1, jobs) and sec[k] / max(1, jobs) >= 1.4 * mix[k] / state), key=lambda k: -(sec[k] / max(1, jobs)) / (mix[k] / state))
        ent = -sum(v / jobs * math.log(v / jobs) for v in sec if v) / math.log(20) if jobs and sum(sec) else 0
        towns = sorted(x["units"], key=lambda u: (-u["jobs"], u["id"])); areas = windows(bl, boxes, names); cell = collections.Counter(); [cell.update({(int(b[1] * 111.32 * math.cos(math.radians(at[1]))), int(b[2] * 110.99)): b[3]}) for b in bl if not any(inside(t, b[1], b[2]) for t in full)]
        out.append({"id": x["id"], "name": A.get("names", {}).get(x["id"]) or f"{x['center']} area", "at": [round(v, 4) for v in at], "people": sum(u["people"] or 0 for u in x["units"]), "jobs": jobs, "mapped": round(mapped / max(1, jobs), 3), "variety": round(ent, 3),
                    "knownFor": [SECTORS[k] for k in known[:4]], "noIndustry": [SECTORS[k] for k in known[:4] if FILED[k] is None], "distance": near(at), "busiest": max(cell.values(), default=0), "after": round((held + sum(a["jobs"] for a in areas)) / max(1, jobs), 3), "areas": areas, "territories": [k for k, t in own.items() if any(inside(t, b[1], b[2]) for b in bl if b[3] > 200)], "started": [{"id": k, "organizations": count[k], "target": round(want[k])} for k, t in begun.items() if sum(b[3] for b in bl if inside(t, b[1], b[2])) > .5 * sum(b[3] for b in B if inside(t, b[1], b[2]))], "held": held,
                    "towns": [{"id": u["id"], "name": u["name"], "at": [round(v, 4) for v in u["at"]] if u.get("at") else None, "people": u["people"], "jobs": u["jobs"], "mapped": round(sum(b[3] for b in of[u["id"]] if any(inside(t, b[1], b[2]) for t in full)) / max(1, u["jobs"]), 2), **({"estimated": True} if u.get("estimated") else {})} for u in towns]})
    K = famous(s, P, U, B, own); fame = lambda x: sum(k["fame"] for k in K if k["status"] in ("missing", "waiting") and k["unit"] in {u["id"] for u in x["towns"]})
    for x in out: x["famous"] = [k["name"] for k in K if k["status"] in ("missing", "waiting") and k["unit"] in {u["id"] for u in x["towns"]}]
    top = lambda f: max(map(f, out)) or 1; lift = lambda v, m: math.log1p(v / 1000) / math.log1p(m / 1000) if m else 0; rest = lambda x: x["jobs"] * (1 - x["mapped"])
    first = lambda x: x["areas"][0]["jobs"] if x["areas"] else 0; m1, m2, m3 = top(rest), top(first), top(lambda x: x["people"]); m5 = top(lambda x: x["busiest"]); mf = top(fame); m4 = max((x["distance"] or 0 for x in out), default=0) or 1
    for x in out:
        parts = {"jobs not on the map yet": round(35 * lift(rest(x), m1), 1), "jobs in its best map area": round(20 * lift(first(x), m2), 1), "a busy center": round(10 * lift(x["busiest"], m5), 1), "people": round(15 * lift(x["people"], m3), 1), "famous names not on the map": round(10 * math.sqrt(fame(x) / mf), 1), "close to what we have": round(10 * (1 - x["distance"] / m4), 1) if x["distance"] is not None else 0}
        adj = A.get("score", {}).get(x["id"]); pts = max(-15, min(15, adj["points"])) if adj else 0
        if adj and not adj.get("why"): die(f"the adjustment for {x['id']} needs a reason")
        x.update(parts=parts, adjusted={"points": pts, "why": adj["why"]} if adj else None, score=round(sum(parts.values()) + pts, 1))
        # Measured against our fullest map. Smaller places need more for each job to feel full, so the target grows with the square root.
        x["target"] = max(10, round(base["organizations"] * math.sqrt(x["jobs"] / base["jobs"]) / 5) * 5)
        x["status"] = "in progress" if x["started"] else "mapped" if x["mapped"] >= .5 and not x["areas"] else "partly mapped" if x["mapped"] >= .05 else "to do"
        x["depth"] = "full" if x["jobs"] >= 40000 else "medium" if x["jobs"] >= 10000 else "light"
    out.sort(key=lambda x: (x["status"] == "mapped", -x["score"], x["id"])); run = start = sum(x["jobs"] * x["mapped"] for x in out); step = lambda x: x.pop("held") - x["jobs"] * x["mapped"] + sum(a["jobs"] for a in x["areas"]); gain = {x["id"]: max(0, step(x)) for x in out}; goal = start + sum(gain.values())
    for n, x in enumerate(out, 1):
        before = (run - start) / max(1, goal - start); run += gain[x["id"]]; x["order"] = n; x["wave"] = 0 if x["status"] == "mapped" else 1 if before < .6 else 2 if before < .85 else 3; x["reach"] = round(run / state, 3); x["distance"] = None if x["distance"] is None else round(x["distance"])
    for k in {*A.get("score", {}), *A.get("names", {})} - {x["id"] for x in out}: die(f"adjust.json mentions an unknown section {k}; the sections are {', '.join(sorted(x['id'] for x in out))}")
    return P, B, own, {"state": s, "name": P["name"], "made": TODAY, "jobsYear": P["sources"].get("jobs", {}).get("year"), "jobs": state, "people": sum(u["people"] or 0 for u in U.values()), "towns": len(U), "sections": out}

def plan(s):
    old = {x["id"]: x["order"] for x in read(home(s) / "plan.json")["sections"]} if (home(s) / "plan.json").exists() else {}; P, B, own, R = build(s); picture(s, P, B, own, R); write(home(s) / "plan.json", R); S = R["sections"]; f = lambda n: f"{n:,}"
    done = sum(x["jobs"] * x["mapped"] for x in S) / R["jobs"]
    L = [f"# {R['name']} rollout plan", "", f"Made {R['made']} by `rollout.py plan {s}` from {R['jobsYear'] or 'local'} job figures. Do not edit: put judgment in `adjust.json` and run it again.", "",
         f"**{f(R['towns'])} towns or areas, {f(R['people'])} people, {f(R['jobs'])} jobs, in {len(S)} sections. {done:.0%} of the state's jobs are inside a finished map area today.**", "", "![The plan as a map](map.svg)", "",
         "| Order | Section | Wave | Jobs | People | On the map | Map areas to add | Would reach | Target | Score | Known for |", "|---|---|---|---|---|---|---|---|---|---|---|"]
    L += [f"| {x['order']} | {x['name']} | {x['wave'] or 'done'} | {f(x['jobs'])} | {f(x['people'])} | {x['mapped']:.0%} | {len(x['areas'])} | {x['after']:.0%} | {x['target']} | {x['score']}{' *' if x['adjusted'] else ''} | {', '.join(x['knownFor']) or 'a typical mix'} |" for x in S]
    L += ["", "\n".join(f"- **Wave {w}:** {sum(x['wave'] == w for x in S)} sections, {sum(len(x['areas']) for x in S if x['wave'] == w)} map areas. After it, {max(x['reach'] for x in S if x['wave'] == w):.0%} of the state's jobs are inside a map area." for w in (1, 2, 3) if any(x["wave"] == w for x in S)),
          "", "\"Would reach\" is the share of the section's jobs inside a map area once its areas are built. The rest is spread too thinly for an area; those towns' main employers and landmarks are handled as single places. Target is the number of organizations for the whole section. A star marks a score changed by judgment.",
          "", "Job figures leave out the self-employed and the military, and some employers report every worker at one address. Check any surprising number before relying on it.", ""]
    if any(x["adjusted"] for x in S): L += ["## Changed by judgment", ""] + [f"- **{x['name']}** {x['adjusted']['points']:+}: {x['adjusted']['why']}" for x in S if x["adjusted"]] + [""]
    miss = collections.Counter(k for x in S for k in x["noIndustry"])
    if miss: L += ["## Kinds of work our industries do not cover", "", "Decide on these before the sections that depend on them: " + ", ".join(f"{k} ({n} section{'s' * (n > 1)})" for k, n in miss.most_common()) + ".", ""]
    L += ["## Famous names still to add", ""] + [f"{x['order']}. **{x['name']}:** " + ", ".join(x["famous"][:15]) for x in S if x["famous"]] + ["", "## Map areas, in order", ""] + [f"{x['order']}. **{x['name']}:** " + "; ".join(f"{a['name']} ({f(a['jobs'])} jobs)" for a in x["areas"]) for x in S if x["areas"]] + ["", "## Where each score comes from", "", "| Section | " + " | ".join(S[0]["parts"]) + " | Judgment |", "|---" * (len(S[0]["parts"]) + 2) + "|"] + [f"| {x['name']} | " + " | ".join(str(v) for v in x["parts"].values()) + f" | {x['adjusted']['points'] if x['adjusted'] else 0} |" for x in S]
    L += ["", "## Towns in each section", ""] + [f"**{x['order']}. {x['name']}** ({len(x['towns'])}): " + ", ".join(t["name"] + (" (mapped)" if t["mapped"] >= .8 else f" ({t['mapped']:.0%} mapped)" if t["mapped"] >= .05 else "") for t in x["towns"]) + "\n" for x in S]
    (home(s) / "PLAN.md").write_text("\n".join(L) + "\n"); check(s, R)
    print(f"{R['name']}: {len(S)} sections, {done:.0%} of jobs on the map -> states/{s}/PLAN.md"); [print(f"{x['order']:3}. {x['name']:28} wave {x['wave']}  score {x['score']:5}  {x['jobs']:9,} jobs  {x['mapped']:4.0%} mapped  {len(x['areas'])} areas  target {x['target']:3}" + (f"  was {old[x['id']]}" if old.get(x["id"], x["order"]) != x["order"] else "")) for x in S[:12]]

WAVE = {0: "#6fe3a1", 1: "#ffb454", 2: "#5b9dff", 3: "#7d74c9"}
def picture(s, P, B, own, R):
    """map.svg: where the jobs are, colored by wave, with the areas we have and the ones to add."""
    sec = {t["id"]: x for x in R["sections"] for t in x["towns"]}; lat0 = sum(b[2] for b in B) / len(B); k = math.cos(math.radians(lat0)); xs = [b[1] - 360 * (b[1] > 0 and P["country"] == "US") for b in B]; x0, x1, y0, y1 = min(xs), max(xs), min(b[2] for b in B), max(b[2] for b in B)
    W = 1400; z = (W - 80) / ((x1 - x0) * k); H = round((y1 - y0) * z + 150); px = lambda lng: 40 + (lng - 360 * (lng > 0 and P["country"] == "US") - x0) * k * z; py = lambda lat: 100 + (y1 - lat) * z; cell = collections.defaultdict(collections.Counter)
    for b in B: cell[round(px(b[1]) / 5), round(py(b[2]) / 5)][sec[b[0]]["wave"], any(inside(t, b[1], b[2]) for t in own.values())] += b[3] + b[5] * .1 + .1
    o = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" font-family="system-ui, sans-serif"><rect width="100%" height="100%" fill="#0b1017"/><text x="40" y="46" fill="#fff" font-size="26" font-weight="700">{P["name"]} rollout plan</text>']
    for n, (w, t) in enumerate(((0, "on the map now"), (1, "wave 1"), (2, "wave 2"), (3, "wave 3"))): o.append(f'<circle cx="{48 + n * 150}" cy="72" r="6" fill="{WAVE[w]}"/><text x="{60 + n * 150}" y="77" fill="#c3cddb" font-size="15">{t}</text>')
    for (x, y), c in sorted(cell.items()): (w, have), _ = c.most_common(1)[0]; o.append(f'<circle cx="{x * 5}" cy="{y * 5}" r="{min(3.4, .8 + math.log10(1 + sum(c.values())) * .55):.1f}" fill="{WAVE[0 if have else w]}" opacity=".8"/>')
    box = lambda b, c, d: o.append(f'<rect x="{px(b[0]):.0f}" y="{py(b[3]):.0f}" width="{(b[2] - b[0]) * k * z:.0f}" height="{(b[3] - b[1]) * z:.0f}" fill="none" stroke="{c}" stroke-width="1.6" {d}/>')
    for t in own.values(): box(t, "#6fe3a1", "")
    for x in R["sections"]:
        for a in x["areas"]: dx, dy = WIDE / 2 / 111.32 / k, HIGH / 2 / 110.99; g, l = a["center"]; box([g - dx, l - dy, g + dx, l + dy], WAVE[x["wave"]], 'stroke-dasharray="4 3" opacity=".7"')
    placed = []     # labels in order of priority; a later one moves down or up until it is clear of the others
    for x in R["sections"][:40]:
        c = x["areas"][0]["center"] if x["areas"] else x["at"]; t = f'{x["order"]}. ' + re.sub(r"\s*\(.*?\)| area$", "", x["name"]); half = len(t) * 4.3; X = min(W - half - 8, max(half + 8, px(c[0]))); Y0 = py(c[1]) + 5
        Y = next((Y0 + d for d in (0, 18, -18, 36, -36, 54, -54, 72, -72) if all(abs(X - u) > half + h or abs(Y0 + d - v) >= 17 for u, v, h in placed)), None)
        if Y is None: continue
        placed.append((X, Y, half)); o.append(f'<text x="{X:.0f}" y="{Y:.0f}" text-anchor="middle" fill="#fff" stroke="#0b1017" stroke-width="4" paint-order="stroke" font-size="15" font-weight="600">{t.replace("&", "&amp;")}</text>')
    (home(s) / "map.svg").write_text("\n".join(o) + "\n</svg>\n")

def check(s, R=None):
    P = profile(s); R = R or read(home(s) / "plan.json"); U, B = blocks(s, P); seen = collections.Counter(t["id"] for x in R["sections"] for t in x["towns"]); bad = []
    if set(seen) != set(U): bad.append(f"{len(set(U) - set(seen))} towns are in no section: {[U[i]['name'] for i in list(set(U) - set(seen))[:5]]}")
    if any(n > 1 for n in seen.values()): bad.append("a town is in two sections")
    if sum(x["jobs"] for x in R["sections"]) != sum(b[3] for b in B): bad.append("the jobs do not add up to the state total")
    if P["units"]["kind"] != "table":
        off = sum(x["POP100"] for x in read(home(s) / "cache/counties.json")); ours = sum(u["people"] for u in U.values())
        if abs(ours - off) > .003 * off: bad.append(f"the people add up to {ours:,}, but the official count is {off:,}")
    if len({x["id"] for x in R["sections"]}) != len(R["sections"]): bad.append("two sections share an id")
    if bad: die("; ".join(bad))
    print(f"ok: all {len(U)} towns are in exactly one section, and all {sum(b[3] for b in B):,} jobs are counted once" + ("; people match the official count" if P["units"]["kind"] != "table" else ""))

def here(s, lng, lat):
    """What a map area at this point needs from its state: time zone, parcel service and use codes."""
    P = profile(s); lng, lat = float(lng), float(lat); U, B = blocks(s, P); b = min(B, key=lambda b: km((b[1], b[2]), (lng, lat)))
    if km((b[1], b[2]), (lng, lat)) > 25: die(f"{lat}, {lng} is not in {P['name']}")
    x = parcel_for(P, b[6]); return {"parent": P["name"], "country": P["country"], "timezone": zone(P, b[6]), "parcels": {"provider": x["provider"], "url": x["url"], "addressField": x["fields"]["address"], "credit": x["credit"], **({"page": x["page"]} if x.get("page") else {})} if x else None}
def zone(P, county): return P.get("timezones", {}).get(county) or P["timezone"]
def parcel_for(P, county): return next((x for x in P["parcels"] if x.get("works") and (x["covers"] == "all" or county in x["covers"])), None)
def nxt(s, n=3):
    P = profile(s); R = read(home(s) / "plan.json"); print(f"Next in {R['name']}" + ("" if any(P["proof"].values()) else '   (fill in "proof" in the profile first)'))
    for x in sorted((x for x in R["sections"] if x["status"] != "mapped"), key=lambda x: (not x["started"], x["order"]))[:int(n)]:
        print(f"\n{x['order']}. {x['name']}, {x['status']}  target {x['target']} organizations, {x['depth']} depth. Known for: {', '.join(x['knownFor']) or 'a typical mix'}" + (f". No industry yet for: {', '.join(x['noIndustry'])}" if x["noIndustry"] else ""))
        for y in x["started"]: print(f"   STARTED, finish this first: {y['id']} has {y['organizations']} of about {y['target']} organizations (survey.py score {y['id']})")
        if x["famous"]: print(f"   names people will look for: {', '.join(x['famous'][:20])}")
        used = {f.name for f in (ROOT / "territories").iterdir()}
        for k, a in enumerate(x["areas"], 1):
            taken = slug(a["name"]) in used; i = slug(a["name"]); i = i if i not in used else f"{i}-{s}" if f"{i}-{s}" not in used else f"{i}-{s}-{k}"; used.add(i)
            print(f"   area {k}, {a['jobs']:,} jobs in {', '.join(a['towns'])}\n      uv run atlas/atlas.py new-territory {i} \"{a['name']}\" {a['center'][0]} {a['center'][1]} --state {s} --km {WIDE} {HIGH}\n      " + ("that name is taken: give it a clearer one, such as the district\n      " if taken else "") + "busiest blocks, worth identifying: " + "; ".join(f"{h[1]},{h[0]} ({h[2]:,})" for h in a["hot"]))
        if not x["areas"]: print("   too spread out for a map area of its own; pick its main town by hand")

def find(s, town):
    R = read(home(s) / "plan.json"); hits = [(x, t) for x in R["sections"] for t in x["towns"] if town.lower() in t["name"].lower()]; hits.sort(key=lambda h: (h[1]["name"].lower() != town.lower(), -h[1]["jobs"]))
    if not hits: die(f"no town like {town!r} in the plan")
    for x, t in hits[:6]: print(f"{t['name']}: {t['jobs']:,} jobs, {t['mapped']:.0%} mapped. In section {x['order']}, {x['name']} ({x['id']}), wave {x['wave']}, {x['status']}")

# ---------------------------------------------------------------- sources that differ from state to state

FIELD = {"address": r"^(site_?addr\w*|full_?addr\w*|loc_?addr\w*|prop\w*addr\w*|e911addr|location|situs\w*|address|addr\w*)$", "use": r"^(use_?code|state_?use\w*|land_?use\w*|luc|class_?code|prop_?class\w*|property_?class\w*|cat|use_?cd|usecode|class|parcel_?cla\w*)$", "useText": r"(use|class|cat|luc)\w*(desc|name|text|type)|^descprop$|^resicat$|^prop_?type$|^propclass$",
         "year": r"y(ea)?r_?(blt|built)|year_?b|ayb|yearblt", "city": r"^(city|town|town_?name|municipality|muni\w*|loc_?city|site_?city|tname)$", "floors": r"stor(ies|y)", "owner": r"^own(er)?_?(1|name)?\w*$"}
def guess(fields): return {k: hit for k, rx in FIELD.items() if (hit := next((f for f in fields if re.search(rx, f, re.I)), None))}
def test(s, P, src, U, B, most=24):
    """Ask the service about busy blocks spread over the area it should cover, and see how much of the answer we can use."""
    by = collections.defaultdict(list)
    for b in sorted(B, key=lambda b: -b[3])[:4000]:
        if src["covers"] == "all" or b[6] in src["covers"]: by[b[6]].append(b)
    pick = [b for k in range(most) for c in sorted(by) for b in by[c][k:k + 1]][:most]; F = src["fields"]
    def ask(b):
        d = .0012; q = [f"geometry={b[1] - d},{b[2] - d},{b[1] + d},{b[2] + d}", "geometryType=esriGeometryEnvelope", "inSR=4326", "outSR=4326", "returnGeometry=false", "outFields=*", "resultRecordCount=8", "f=json"]
        try: return [x["attributes"] for x in get(src["url"], q)["features"]]
        except Exception: return None
    with ThreadPoolExecutor(6) as ex: got = list(ex.map(ask, pick))
    rows = [r for g in got if g for r in g]; n = max(1, len(rows)); has = lambda k: round(100 * sum(r.get(F.get(k)) not in (None, "", " ", 0, "0") for r in rows) / n) if F.get(k) else 0
    if F.get("use") and not F.get("useText") and sum(bool(re.search("[A-Za-z]{4}", str(r.get(F["use"])))) for r in rows) > .7 * n: F["useText"] = F["use"]      # some places write the use in plain words
    codes = collections.Counter(str(r.get(F.get("use"))) for r in rows if F.get("use")); unread = [c for c, _ in codes.most_common() if src.get("codes") and not any(re.search(rx, c) for rx, _ in src["codes"])]
    src["test"] = {"on": TODAY, "asked": len(pick), "answered": sum(bool(g) for g in got), "errors": sum(g is None for g in got), **{k + "Filled": has(k) for k in ("address", "use", "useText", "year")}, "codesNotUnderstood": unread[:12]}
    src["works"] = bool(rows) and src["test"]["answered"] >= .7 * len(pick) and src["test"]["addressFilled"] >= 60; src["sortsHomes"] = src["works"] and bool(src.get("page")) and max(src["test"]["useFilled"] if src.get("codes") else 0, src["test"]["useTextFilled"]) >= 70
    return codes

def sources(s):
    P = profile(s); seen = set()
    for q in (f'parcels {P["name"]} statewide', f'{P["name"]} tax parcels', f'{P["name"]} cadastral parcels GIS'):
        for r in get("https://www.arcgis.com/sharing/rest/search", [f'q={q} type:"Feature Service" access:public', "num=12", "sortField=numviews", "sortOrder=desc", "f=json"])["results"]:
            if r["url"] and r["url"] not in seen and re.search(r"parcel|cadast|cama", r["title"], re.I): seen.add(r["url"]); print(f"{r['numViews']:>10,} views  {r['title'][:60]:60} by {r['owner'][:26]:26} {r['url']}")
    print("\nChoose one published by the state itself, a county or a city, not a private copy. Then: rollout.py parcels", s, "URL/LAYER --credit \"Publisher\" --page \"public page\"")

def parcels(s, url, *more):
    P = profile(s); url = re.sub(r"/query$", "", url.rstrip("/")); info = get(url, ["f=json"])
    if "fields" not in info: die("that is a service, not a layer. Its layers: " + "; ".join(f"{url}/{l['id']} {l['name']}" for l in info.get("layers", [])) if info.get("layers") else f"no readable layer there: {info.get('error')}")
    cov = opt(more, "--covers"); src = {"provider": "arcgis", "url": url + "/query", "covers": cov.split(",") if cov else "all", "credit": opt(more, "--credit") or die("say who publishes it with --credit"), "page": opt(more, "--page"), "fields": guess([f["name"] for f in info["fields"]]), "codes": []}
    kept = next((x for x in P["parcels"] if x["url"] == src["url"]), None)
    if kept: src["codes"] = kept["codes"]; src["fields"] = {**src["fields"], **kept["fields"]}
    U, B = blocks(s, P); codes = test(s, P, src, U, B); P["parcels"] = [x for x in P["parcels"] if x["url"] != src["url"]] + [src]; write(home(s) / "profile.json", P); report(src)
    print("\nAll fields:", ", ".join(f["name"] for f in info["fields"])[:900]); print("Use codes seen:", dict(codes.most_common(15)))
    if not src["sortsHomes"]: print("\nHomes will not be sorted automatically yet. Look up what the codes mean and add \"codes\": [[\"^1\", \"homes\"], ...] (homes, hotel, health, shops, garage, office/lab, industrial, exempt, mixed), or correct \"fields\", then probe again.")
def report(x):
    t = x["test"]; print(f"{'works' if x['works'] else 'DOES NOT WORK'}, {'sorts homes' if x['sortsHomes'] else 'cannot sort homes'}: {x['credit']} for {'the whole state' if x['covers'] == 'all' else str(len(x['covers'])) + ' counties'}. Answered at {t['answered']} of {t['asked']} busy places; address {t['addressFilled']}%, use code {t['useFilled']}%, use in words {t['useTextFilled']}%, year {t['yearFilled']}% filled" + (f"; codes not understood: {', '.join(t['codesNotUnderstood'])}" if t["codesNotUnderstood"] else "")); print("  fields:", x["fields"])
def probe(s):
    P = profile(s); U, B = blocks(s, P)
    for x in P["parcels"]: test(s, P, x, U, B); report(x)
    if not P["parcels"]: print("no parcel service yet; lots will follow the buildings and homes are sorted by research")
    names = {b[6] for b in B if b[6]}; miss = sorted(c for c in names if not parcel_for(P, c)); print(f"counties without a working parcel service: {len(miss)} of {len(names)}")
    y = P["sources"].get("jobs", {}).get("year"); print(f"job figures: {y}" + ("  OLD, check large employers by hand" if y and y < datetime.date.today().year - 4 else ""))
    def alive(k, v):
        try: get(v["url"], binary=True); return "opens"
        except Exception: return "did not open for a script; check it by hand"
    for k, v in P["proof"].items(): print(f"  {k:24}" + ("; ".join(f"{x['name']}: {alive(k, x)}" for x in v) if v else "NOT CHOSEN YET"))
    write(home(s) / "profile.json", P)

if __name__ == "__main__":
    a = sys.argv[1:]; f = {"enter": enter, "sources": sources, "parcels": parcels, "probe": probe, "plan": plan, "next": nxt, "find": find, "known": known, "check": check}.get(a[0] if a else "")
    if not f or len(a) < 2: die(__doc__)
    try: f(*a[1:])
    except TypeError as e:
        if "argument" in str(e): die(__doc__)
        raise
    except subprocess.CalledProcessError as e: die(f"a public service did not answer ({e.cmd[8]}); try again")
