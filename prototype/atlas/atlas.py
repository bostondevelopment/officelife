# /// script
# requires-python = ">=3.11"
# dependencies = ["duckdb", "shapely>=2.1", "numpy", "scipy", "jsonschema"]
# ///
"""The atlas tool. Run from the prototype folder with: uv run atlas/atlas.py COMMAND

  check                         validate every record and every link between records
  fetch TERRITORY               download building, land and transit shapes for a territory
  shapes TERRITORY              cut buildings, lots and campuses (needs fetch once)
  compile                       check, then write what the app loads to public/atlas/
  find TERRITORY "words"        look up buildings and campus outlines by name
  near TERRITORY LNG LAT [M]    look up buildings and outlines within M metres of a point
  locate TERRITORY "600 Technology Sq"   find the building at a street address
  draft TERRITORY FILE [--write]         turn a survey file into site and organization records
  coverage [TERRITORY]                   report gaps: industries, areas, facts, activities, stale records
  stories [TERRITORY] [--since DATE]     print every line about a business, to read for tone
  new-territory ID NAME LNG LAT [--like CITY | --tz ZONE] [--km W H]   start a new city

Building survey and scorecard: survey.py. Importing a research round: import_round.py. Logos: logos.py.
"""
import array, datetime, json, math, pathlib, re, subprocess, sys, warnings
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urlparse

warnings.filterwarnings("ignore", category=DeprecationWarning)
ROOT = pathlib.Path(__file__).parent
OUT = ROOT.parent / "public" / "atlas"
read = lambda p: json.loads(pathlib.Path(p).read_text())
def write(p, o, pretty=False):
    p = pathlib.Path(p); p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(o, ensure_ascii=False, **({"indent": 2} if pretty else {"separators": (",", ":")})) + "\n")
def die(msg): sys.exit(f"atlas: {msg}")

# The map shows where organizations work, not where people shop or eat. A chain's corporate office belongs; its shops and restaurants do not.
STOREFRONT = re.compile(r"(?:(?!and\b|repair\b|machine\b)[\w'-]+ ){0,2}(?:restaurant|caf[eé]|coffee shop|bar|pub|diner|store|shop|boutique|supermarket|grocery|pharmacy|shopping cent(?:er|re)|mall|food market|food hall)s?(?: and (?:restaurant|caf[eé]|bar|store|shop|market)s?)?(?: \(.*\))?", re.I)
def storefront(role): return bool(STOREFRONT.fullmatch((role or "").strip()))

# The map celebrates a place: history, firsts and local lore, never bad news. The words are in tone.json; the reasons are in README.md.
TONE = read(ROOT / "tone.json"); SOUR = re.compile("|".join(TONE["never"]), re.I)
def sour(text):
    """The words that make a line bad news, or None."""
    m = None if not text or text in TONE["fine"] else SOUR.search(text); return m and m.group(0)

# ---------------------------------------------------------------- records

def load():
    tax = {k: read(ROOT / f"taxonomy/{k}.json") for k in ("industries", "metrics", "site-types", "activities", "casts", "plain-reasons")}
    orgs = {p.stem: read(p) for p in sorted((ROOT / "orgs").glob("*.json"))}
    terr = {}
    for d in sorted((ROOT / "territories").iterdir()):
        if (d / "territory.json").exists():
            terr[d.name] = {"record": read(d / "territory.json"), "sites": {p.stem: read(p) for p in sorted((d / "sites").glob("*.json"))}, "plain": read(d / "plain.json") if (d / "plain.json").exists() else []}
    return tax, orgs, terr

def check(quiet=False):
    from jsonschema import Draft202012Validator
    tax, orgs, terr = load(); bad = []
    def valid(kind, where, rec):
        for e in schemas[kind].iter_errors(rec): bad.append(f"{where}: {'/'.join(map(str, e.absolute_path)) or 'record'}: {e.message[:160]}")
    schemas = {k: Draft202012Validator(read(ROOT / f"schema/{k}.schema.json")) for k in ("organization", "site", "territory", "industries", "metrics", "site-types", "activities", "casts", "plain")}
    for k, v in tax.items():
        if k in schemas: valid(k, f"taxonomy/{k}", v)
        if len({x["id"] for x in v}) != len(v): bad.append(f"taxonomy/{k}: repeated id")
    ids = {k: {x["id"] for x in v} for k, v in tax.items()}
    for i in tax["industries"]:
        if i.get("parent") and i["parent"] not in ids["industries"]: bad.append(f"industry {i['id']}: unknown parent {i['parent']}")
    for k in ("industries", "site-types"):
        for x in tax[k]:
            if x.get("activity") and x["activity"] not in ids["activities"]: bad.append(f"{k} {x['id']}: unknown activity {x['activity']}")
    for a in tax["activities"]:
        for c in a.get("cast", {}):
            if c not in ids["casts"]: bad.append(f"activity {a['id']}: unknown cast {c}")
    def links(where, x):
        if isinstance(x, dict):
            for k, v in x.items():
                if k in ("source", "url") and isinstance(v, str):
                    try: ok = bool(urlparse(v).hostname)
                    except ValueError: ok = False
                    if not ok: bad.append(f"{where}: broken link {v}")
                else: links(where, v)
        elif isinstance(x, list):
            for v in x: links(where, v)
    used, claimed, homes = set(), {}, {}
    if sum(bool(t["record"].get("default")) for t in terr.values()) > 1: bad.append("only one territory can be the default")
    for tid, t in terr.items():
        valid("territory", f"{tid}/territory", t["record"])
        if t["record"].get("id") != tid: bad.append(f"{tid}: id does not match its folder")
        box, inside = t["record"].get("bbox", []), lambda p: len(p) == 2 and box[0] < p[0] < box[2] and box[1] < p[1] < box[3]
        if len(box) == 4:
            if box[0] >= box[2] or box[1] >= box[3]: bad.append(f"{tid}: bbox must be west, south, east, north")
            else:
                for k, p in (("origin", t["record"].get("origin", [])), ("home.center", t["record"].get("home", {}).get("center", []))):
                    if not inside(p): bad.append(f"{tid}: {k} is outside the bbox")
        valid("plain", f"{tid}/plain", t["plain"]); names = [p.get("building", "")[:8] for p in t["plain"]]
        for p in t["plain"]:
            if p.get("reason") not in ids["plain-reasons"]: bad.append(f"{tid}/plain: {p.get('building')}: unknown reason {p.get('reason')}")
            if sour(p.get("why")): bad.append(f"{tid}/plain: {p.get('building')}: note is bad news ({sour(p['why'])!r}): {p['why']}")
        if len(set(names)) != len(names): bad.append(f"{tid}/plain: a building is listed twice")
        for sid, s in t["sites"].items():
            valid("site", f"{tid}:{sid}", s)
            # All areas share one map and one set of addresses (#site), so an id can only be used once.
            if sid in homes: bad.append(f"{tid}:{sid}: this id is already used in {homes[sid]}; add the town's name to it")
            homes.setdefault(sid, tid)
            if s.get("id") != sid: bad.append(f"{tid}:{sid}: id does not match its file")
            if s.get("type") not in ids["site-types"]: bad.append(f"{tid}:{sid}: unknown type {s.get('type')}")
            g = s.get("geometry", {})
            if not g.get("buildings") and not g.get("outlines"): bad.append(f"{tid}:{sid}: needs buildings or outlines")
            if g.get("source") == "buildings" and not g.get("buildings"): bad.append(f"{tid}:{sid}: source is buildings but none are listed")
            if s.get("activity") and s["activity"] not in ids["activities"]: bad.append(f"{tid}:{sid}: unknown activity {s['activity']}")
            for b in g.get("buildings", []):
                if (tid, b[:8]) in claimed: bad.append(f"{tid}:{sid}: building {b} already belongs to {claimed[tid, b[:8]]}")
                claimed[tid, b[:8]] = sid
        for s in t["record"].get("tour", []):
            if s not in t["sites"]: bad.append(f"{tid}: tour stop {s} is not a site")
    today = datetime.date.today().isoformat()
    for oid, o in orgs.items():
        valid("organization", f"org {oid}", o)
        if o.get("id") != oid: bad.append(f"org {oid}: id does not match its file")
        for i in o.get("industries", []):
            if i not in ids["industries"]: bad.append(f"org {oid}: unknown industry {i}")
        links(f"org {oid}", o)
        if o.get("activity") and o["activity"] not in ids["activities"]: bad.append(f"org {oid}: unknown activity {o['activity']}")
        if o.get("parent") and o["parent"] not in orgs: bad.append(f"org {oid}: unknown parent {o['parent']}")
        for p in o.get("presences", []):
            tid, _, sid = p.get("site", "").partition(":")
            if tid not in terr or sid not in terr[tid]["sites"]: bad.append(f"org {oid}: unknown site {p.get('site')}")
            elif p.get("status") == "open": used.add(p["site"])
            if storefront(p.get("role")): bad.append(f"org {oid}: {p.get('role')!r} is a storefront; only corporate offices and other workplaces go on the map")
        for f in o.get("facts", []):
            if f.get("metric") not in ids["metrics"]: bad.append(f"org {oid}: unknown metric {f.get('metric')}")
            tp, _, sp = f.get("place", "").partition(":")
            if tp and (tp not in terr or sp and sp not in terr[tp]["sites"]): bad.append(f"org {oid}: unknown place {f['place']}")
            if f.get("checked", "") > today: bad.append(f"org {oid}: {f.get('metric')} is dated in the future")
        for kind, words, src in [*(("story", s.get("text"), s.get("source")) for s in o.get("stories", [])), *(("figure", f"{f.get('label', '')} {f.get('scope', '')}", 1) for f in o.get("facts", [])), *(("role", p.get("role"), 1) for p in o.get("presences", []))]:
            if sour(words): bad.append(f"org {oid}: {kind} is bad news ({sour(words)!r}): {words}")
            if not src: bad.append(f"org {oid}: story without a source: {words}")
            if kind == "story" and len(words or "") > 200: bad.append(f"org {oid}: story is longer than 200 characters: {words}")
        if o.get("logo") and not (ROOT.parent / "public/logos" / o["logo"]["file"]).exists(): bad.append(f"org {oid}: missing logo {o['logo']['file']}")
        if sum(p.get("group") == "leader" for p in o.get("people", [])) > 2: bad.append(f"org {oid}: more than two leaders")
    for tid, t in terr.items():
        for sid in t["sites"]:
            if f"{tid}:{sid}" not in used: bad.append(f"{tid}:{sid}: no open organization is based here")
    lines = ROOT.parent / "src/connections/data.json"
    for l in read(lines)["links"] if lines.exists() else []:
        if sour(f"{l.get('label') or ''} {l['detail']}"): bad.append(f"connection {l['from']} to {l['to']}: bad news ({sour(l['detail'])!r}): {l['detail']}")
    if bad: print("\n".join(bad)); die(f"{len(bad)} problems")
    if not quiet: print(f"ok: {len(terr)} territories, {sum(len(t['sites']) for t in terr.values())} sites, {len(orgs)} organizations, {sum(len(o['facts']) for o in orgs.values())} facts, {sum(len(o['people']) for o in orgs.values())} people")
    return tax, orgs, terr

def stories(tid=None, since=""):
    """Print every line a visitor reads about a business, for a person to judge its tone. `since` keeps organizations changed on or after a date."""
    tax, orgs, terr = check(quiet=True); n = none = 0
    for oid, o in sorted(orgs.items()):
        if tid and not any(p["site"].startswith(f"{tid}:") for p in o["presences"]): continue
        if since and max((x.get("checked", "") for x in [*o["facts"], *o["people"], *o.get("stories", [])]), default="") < since: continue
        told = o.get("stories", []); none += not told
        for s in told: n += 1; print(f"{oid}: {s['text']}")
        for f in o["facts"]:
            if len(f["scope"]) > 45: print(f"{oid} ({f['metric']}): {f['scope']}")
        if not told: print(f"{oid}: (no story)")
    for t in [tid] if tid else terr:
        for p in terr[t]["plain"]:
            if p.get("basis") == "researched" and p.get("checked", "") >= since: print(f"{t} building {p['building'][:8]}: {p['why']}")
    print(f"{n} stories; {none} organizations without one")

# ---------------------------------------------------------------- downloads

def curl(url, params=()):
    a = ["curl", "-sfG", "-m", "40", "--retry", "2", "-A", "research-client/1.0", url]
    for p in params: a += ["--data-urlencode", p]
    return json.loads(subprocess.run(a, capture_output=True, check=True).stdout)

COLS = {"building": ("buildings", "id,names.primary n,height h,num_floors f,min_height mh,has_parts hp,class use"), "segment": ("transportation", "id,class"), "address": ("addresses", "number,street"), "building_part": ("buildings", "id,height h,num_floors f,min_height mh,building_id pid"), "land_use": ("base", "id,names.primary n,class")}
WHERE = {"segment": " and class in ('footway','pedestrian','path','steps','living_street')"}
def fetch(tid):
    import duckdb
    T = read(ROOT / f"territories/{tid}/territory.json"); cache = ROOT / f"territories/{tid}/cache"; cache.mkdir(exist_ok=True)
    w, s, e, n = T["bbox"]; rel = T["buildings"]["release"]
    def one(kind):
        theme, cols = COLS[kind]; c = duckdb.connect()
        c.execute("install httpfs; load httpfs; install spatial; load spatial; set s3_region='us-west-2'; set enable_progress_bar=false")
        c.execute(f"copy (select {cols},ST_AsWKB(geometry) g from read_parquet('s3://overturemaps-us-west-2/release/{rel}/theme={theme}/type={kind}/*') where bbox.xmin between {w} and {e} and bbox.ymin between {s} and {n}{WHERE.get(kind, '')}) to '{cache}/{kind}.parquet'")
        return kind, c.execute(f"select count(*) from '{cache}/{kind}.parquet'").fetchone()[0]
    with ThreadPoolExecutor(5) as ex:
        for k, c in ex.map(one, COLS): print(k, c)
    if T["transit"]:
        out = []
        for l in T["transit"]["lines"]:
            d = {x["id"]: x["attributes"]["polyline"] for x in curl(T["transit"]["url"] + "/shapes", [f"filter[route]={l['route']}"])["data"]}
            out.append({"route": l["route"], "color": l["color"], "paths": [decode(d[i]) for i in l["shapes"]]})
        write(cache / "transit.json", out); print("transit", len(out), "lines")

def decode(s):
    out, i, x, y = [], 0, 0, 0
    while i < len(s):
        for axis in range(2):
            shift = r = 0
            while True:
                b = ord(s[i]) - 63; i += 1; r |= (b & 31) << shift; shift += 5
                if b < 32: break
            d = ~(r >> 1) if r & 1 else r >> 1
            if axis == 0: y += d
            else: x += d
        out.append([round(x / 1e5, 5), round(y / 1e5, 5)])
    return out

# ---------------------------------------------------------------- shapes

class Grid:
    """Metres east and north of the territory origin, on the web map's own projection."""
    def __init__(self, origin):
        self.ox, self.oy = origin; self.u = 1 / (2 * math.pi * 6371008.8 * math.cos(math.radians(self.oy)))
        self.mx0, self.my0 = self.mx(self.ox), self.my(self.oy)
    mx = staticmethod(lambda l: (l + 180) / 360)
    my = staticmethod(lambda a: (1 - math.log(math.tan(math.pi / 4 + math.radians(a) / 2)) / math.pi) / 2)
    def to(self, x, y): return (self.mx(x) - self.mx0) / self.u, -(self.my(y) - self.my0) / self.u
    def back(self, x, y):
        X, Y = x * self.u + self.mx0, self.my0 - y * self.u
        return X * 360 - 180, math.degrees(2 * math.atan(math.exp((1 - 2 * Y) * math.pi)) - math.pi / 2)
    def geom(self, g):
        from shapely import make_valid, ops
        return make_valid(ops.transform(lambda x, y: tuple(zip(*[self.to(*p) for p in zip(x, y)])), g))

def polys(g, least=1):
    if g.geom_type == "Polygon": return [g] if g.area > least else []
    return [q for x in getattr(g, "geoms", []) for q in polys(x, least)]
def rings(p, tol=.35):
    q = p.simplify(tol); q = q if q.geom_type == "Polygon" and not q.is_empty else p
    return [[[round(a, 1), round(b, 1)] for a, b in r.coords[:-1]] for r in [q.exterior, *q.interiors]]

def shapes(tid):
    import duckdb
    from shapely import maximum_inscribed_circle, make_valid, ops, wkb
    from shapely.geometry import Point, Polygon, shape
    from shapely.strtree import STRtree
    base = ROOT / f"territories/{tid}"; T = read(base / "territory.json"); cache = base / "cache"; G = Grid(T["origin"])
    sites = {p.stem: read(p) for p in sorted((base / "sites").glob("*.json"))}
    c = duckdb.connect(); L = lambda b: G.geom(wkb.loads(bytes(b)))
    use = dict(c.execute(f"select id,use from '{cache}/building.parquet' where use in ('dormitory','apartments','residential')").fetchall())
    B = [(i, n, h, f, mh, hp, L(g)) for i, n, h, f, mh, hp, g in c.execute(f"select id,n,h,f,mh,hp,g from '{cache}/building.parquet' order by id").fetchall()]
    parts = {}
    for pid, h, f, mh, g in c.execute(f"select pid,h,f,mh,g from '{cache}/building_part.parquet' where h is not null or f is not null order by id").fetchall(): parts.setdefault(pid, []).append((h or f * 3.8, mh or 0, L(g)))
    land = {i[:8]: L(g) for i, g in c.execute(f"select id,g from '{cache}/land_use.parquet'").fetchall()}
    index = {b[0][:8]: k for k, b in enumerate(B)}; tree = STRtree([b[6] for b in B]); owner = {}
    for sid, s in sites.items():
        for b in s["geometry"].get("buildings", []):
            if b[:8] not in index: die(f"{tid}:{sid}: building {b} is not in the downloaded area")
            owner[index[b[:8]]] = sid
        mark = s["geometry"].get("landmark")
        if mark and mark[:8] not in index: die(f"{tid}:{sid}: landmark {mark} is not in the downloaded area")
    outline = {}
    for sid, s in sites.items():
        o = s["geometry"].get("outlines")
        if o:
            for i in o:
                if i[:8] not in land: die(f"{tid}:{sid}: outline {i} is not in the downloaded area")
            outline[sid] = make_valid(ops.unary_union([land[i[:8]] for i in o]))
    # The smallest campus claims a building first, so a school inside a university stays its own place.
    for sid in sorted(outline, key=lambda k: outline[k].area):
        skip = {x[:8] for x in sites[sid]["geometry"].get("exclude", [])}
        for i in tree.query(outline[sid]):
            if i not in owner and B[i][0][:8] not in skip and B[i][6].area > 20 and B[i][6].intersection(outline[sid]).area > .55 * B[i][6].area: owner[i] = sid

    tall = {p["building"][:8]: p["height"] for p in (read(base / "plain.json") if (base / "plain.json").exists() else []) if p.get("height")}
    def volumes(k, s=None):
        i, n, h, f, mh, hp, g = B[k]; geo = s["geometry"] if s else {}
        fix = next((v for k2, v in geo.get("heights", {}).items() if i.startswith(k2)), None) or (None if s else tall.get(i[:8])); H = fix or h or (f * 3.6 if f else geo.get("defaultHeight", 8))
        # Some towers carry the height of their lowest roof. Trust the floor count instead, except on wide podiums.
        if not s and not fix and h and f and 6 <= f <= 40 and h < f * 2.6 and g.area < 4000 and not (hp and i in parts): H = round(f * 3.3, 1)
        vol = [(H, mh or 0, q) for q in polys(g)]
        if hp and i in parts and not fix:
            pp = [(a, b, q) for a, b, x in parts[i] for q in polys(x)]
            if pp:
                low = [q for a, b, q in pp if b < 1]; cov = ops.unary_union(low) if low else Polygon()
                vol = pp + [(min(H, min(a for a, b, q in pp)), 0, q) for q in polys(make_valid(g.difference(cov.buffer(.3)))) if q.area > 25]
        return [v for v in vol if v[0] > v[1]]

    def parcel(sid):
        s = sites[sid]; lot = s.get("lot", {}).get("strategy", "auto")
        if s["geometry"]["source"] == "campus" or lot != "auto" or not T["parcels"] or len(s["geometry"]["buildings"]) > 1: return sid, []
        q = B[index[s["geometry"]["buildings"][0][:8]]][6].representative_point(); lo, la = G.back(q.x, q.y); P = T["parcels"]
        store = cache / "parcels.json"; key = f"{lo:.6f},{la:.6f}"
        if key in known: return sid, known[key]
        try: d = curl(P["url"], [f"geometry={key}", "geometryType=esriGeometryPoint", "inSR=4326", "outSR=4326", f"outFields={P['addressField']}", "f=geojson"]); known[key] = [[x["properties"][P["addressField"]], x["geometry"]] for x in d["features"]]
        except Exception as e: print(f"  {sid}: parcel lookup failed, using the footprint ({type(e).__name__})"); return sid, []
        return sid, known[key]
    known = read(cache / "parcels.json") if (cache / "parcels.json").exists() else {}
    with ThreadPoolExecutor(6) as ex: lots = dict(ex.map(parcel, sites))
    write(cache / "parcels.json", known)

    res, taken = [], []
    mine = {sid: [k for k, o in owner.items() if o == sid] for sid in sites}
    for sid, s in sites.items():
        for k2 in s["geometry"].get("heights", {}):
            if not any(B[k][0].startswith(k2) for k in mine[sid]): die(f"{tid}:{sid}: height given for {k2}, which is not one of its buildings")
    walks = [L(g) for g, in c.execute(f"select g from '{cache}/segment.parquet'").fetchall()]; walktree = STRtree(walks)
    from life import trace
    whole = {sid: ops.unary_union([B[k][6] for k in ks]) for sid, ks in mine.items() if ks}
    # Single buildings take their ground first, then campuses from small to large.
    for sid, s in sorted(sites.items(), key=lambda x: outline[x[0]].area if x[0] in outline else 0):
        if sid not in whole: die(f"{tid}:{sid}: no buildings found")
        W = whole[sid]; vols = [v for k in mine[sid] for v in volumes(k, s)]; how = "footprint"; pid = None
        near = [B[i][6] for i in tree.query(W.buffer(60)) if owner.get(i) != sid]
        if sid in outline: gap = s.get("lot", {}).get("margin", 0); ground = outline[sid].union(W.buffer(3, join_style=2)); ground = ground.buffer(gap, join_style=2).buffer(-gap, join_style=2) if gap else ground; how = "outline"
        else:
            cand = sorted(((G.geom(shape(g)), a) for a, g in lots[sid]), key=lambda x: x[0].area); pl, pid = cand[0] if cand else (None, None)
            inside = 0 if pl is None else sum(b.intersection(pl).area > .4 * b.area and b.area > 150 for b in near)
            if pl is None or pl.area > 2.5 * W.area or inside or pl.intersection(W).area < .6 * W.area: ground = W.buffer(s.get("lot", {}).get("margin", 9), join_style=2, mitre_limit=2)
            else: ground = pl.union(W.buffer(4, join_style=2, mitre_limit=2)); how = "parcel"
        if len(mine[sid]) > 1 and sid not in outline: ground = ground.buffer(14, join_style=2).buffer(-14, join_style=2)
        ground = make_valid(ground.difference(ops.unary_union([b.buffer(.6) for b in near if b.area > 40] + taken)).union(W.buffer(1.2, join_style=2)))
        ground = ground.buffer(1.5, join_style=2).buffer(-3, join_style=2).buffer(1.5, join_style=2)
        P = [q for q in polys(ground, 60) if q.intersects(W)] or polys(ground)
        taken.append(ops.unary_union(P).buffer(.5))
        lotrings = [[r for r in rings(Polygon(q.exterior, [h for h in q.interiors if Polygon(h).area > 120]), .8)] for q in P]
        # The sign goes on the highest roof wide enough to carry it, or on the named landmark.
        mark = s["geometry"].get("landmark"); roofs = volumes(index[mark[:8]], s) if mark else vols; best = None
        for a, b, q in roofs:
            if q.area < 30: continue
            ci = maximum_inscribed_circle(q); r = ci.length
            if r < 3.5 or any(a2 > a + 2 and q2.contains(Point(ci.coords[0])) for a2, b2, q2 in roofs): continue
            sc = a + min(r, 18) * (3 if r >= 6.5 else .4)
            if best is None or sc > best[0]: best = (sc, a, ci.coords[0], r)
        if best is None: ci = maximum_inscribed_circle(W); best = (0, max(a for a, b, q in roofs), ci.coords[0], ci.length)
        ss = cc = 0
        for q in (polys(B[index[mark[:8]]][6]) if mark else polys(W)):
            e = list(q.exterior.coords)
            for p, r in zip(e, e[1:]):
                dx, dy = r[0] - p[0], r[1] - p[1]; w = dx * dx + dy * dy; t = math.atan2(dy, dx)
                if w < 4e4: ss += w * math.sin(4 * t); cc += w * math.cos(4 * t)
        x0, y0, x1, y1 = ops.unary_union(P).bounds
        rec = {"id": sid, "top": round(max(a for a, b, q in vols), 1), "roof": [round(best[2][0], 1), round(best[2][1], 1), round(best[1], 1), round(best[3], 1)], "angle": round(math.atan2(ss, cc) / 4, 3),
               "center": [round((x0 + x1) / 2, 1), round((y0 + y1) / 2, 1)], "radius": round(math.hypot(x1 - x0, y1 - y0) / 2, 1), "lots": lotrings, "lotSource": how, "parcel": pid if how == "parcel" else None, "buildings": len(mine[sid]),
               "volumes": [[round(a, 1), round(b, 1), rings(q), *([1] if sid in outline and B[k][0] in use else [])] for k in mine[sid] for a, b, q in volumes(k, s)]}
        if "field" in s.get("features", []):
            pitch = [g for i, g in land_class(c, cache, "pitch", L) if g.representative_point().within(ops.unary_union(P).convex_hull)]
            if pitch:
                turf = max(polys(max(pitch, key=lambda g: g.area)), key=lambda q: q.area); rec["field"] = rings(turf)
                # Rows of seats: rings around the grass, cut to the stands, each a step higher than the one before.
                stand = max((q for a, b, q in vols), key=lambda q: q.area); base_z = max(a for a, b, q in vols if q is stand); rec["seats"] = []
                for i in range(10):
                    d = 4 + i * 2.6; z = base_z + .5 * i
                    for q in polys(turf.buffer(d + 2.6).difference(turf.buffer(d)).intersection(stand), 6): rec["volumes"].append([round(z + .02, 2), base_z, rings(q)])
                    row = turf.buffer(d + 1.3).exterior.intersection(stand.buffer(-.8))
                    for ln in getattr(row, "geoms", [row]):
                        if ln.length > 3: rec["seats"].append([round(z, 2), [round(v, 1) for p in ln.simplify(.3).coords for v in p]])
                rec["roof"][2] = round(base_z + 5, 1)
        if s.get("play"): rec["home"] = [round(v, 1) for v in G.to(*s["play"]["home"])]
        near_pitch = [] if "field" in rec else [g for i, g in land_class(c, cache, "pitch", L) if any(q.contains(g.representative_point()) for q in P) and not W.buffer(-2).intersects(g)]
        rec["life"] = trace(P, [(q, B[k][0] in use) for k in mine[sid] for q in polys(B[k][6], 20)], [walks[i] for i in walktree.query(ops.unary_union(P))], near_pitch, sid, [Polygon(rec["field"][0])] if "field" in rec else [])
        res.append(rec); print(f"{sid:14} top {rec['top']:6} buildings {rec['buildings']:4} {how:9} lots {len(lotrings)} radius {rec['radius']:.0f} routes {len(rec['life']['routes'])} spots {len(rec['life']['spots'])} pitches {len(rec['life']['pitches'])}")
    write(cache / "sites.json", res)
    # Large buildings with no organization get a shell just outside their walls, so the app can light and name them.
    plain = {}
    for p in read(base / "plain.json") if (base / "plain.json").exists() else []:
        k = index.get(p["building"][:8])
        if k is None: die(f"{tid}: plain building {p['building']} is not in the downloaded area")
        if k in owner: continue
        vol = [(a, b, q.buffer(.5, join_style=2)) for a, b, q in volumes(k)]; x0, y0, x1, y1 = B[k][6].bounds
        plain[p["building"]] = {"top": round(max(a for a, b, q in vol), 1), "center": [round((x0 + x1) / 2, 1), round((y0 + y1) / 2, 1)], "radius": round(math.hypot(x1 - x0, y1 - y0) / 2, 1),
                                "volumes": [[round(a + .4, 1), round(b, 1), rings(r)] for a, b, q in vol for r in polys(q)]}
    write(cache / "plain.json", plain)

    # The rest of the city as packed whole numbers: 1/6 m steps from the middle of the box, or coarser when the area is wide.
    w, so, e, n = T["bbox"]; (ax, ay), (bx, by) = G.to(w, so), G.to(e, n); mid = ((ax + bx) / 2, (ay + by) / 2)
    out = array.array("h"); num = 0; step = max(1 / 6, max(bx - ax, by - ay) / 2 / 32000 * 1.03); q6 = lambda v: max(-32767, min(32767, round(v / step)))
    for k in range(len(B)):
        if k in owner: continue
        for a, b, q in volumes(k):
            rs = rings(q, .5); out.extend([len(rs), round(a * 10), round(b * 10)]); num += 1
            for r in rs:
                out.append(len(r))
                for x, y in r: out.extend([q6(x - mid[0]), q6(y - mid[1])])
    if sys.byteorder != "little": out.byteswap()
    (cache / "city.bin").write_bytes(out.tobytes())
    write(cache / "frame.json", {"mid": [round(mid[0], 1), round(mid[1], 1)], "half": [round((bx - ax) / 2, 1), round((by - ay) / 2, 1)], "step": step, "volumes": num})
    print(f"{num} background volumes, {len(out) * 2 / 1e6:.1f} MB")

_pitch = {}
def land_class(c, cache, cls, L):
    if cls not in _pitch: _pitch[cls] = [(i, L(g)) for i, g in c.execute(f"select id,g from '{cache}/land_use.parquet' where class='{cls}'").fetchall()]
    return _pitch[cls]

# ---------------------------------------------------------------- output for the app

FIGURES = ("employees", "revenue", "operating-revenue", "market-value", "raised", "openings")
def floor_area(volumes):
    """Square feet of floor, estimated from outlines and heights. The same sum as floorArea in src/filters/state.js."""
    ring = lambda r: abs(sum(p[0] * q[1] - q[0] * p[1] for p, q in zip(r, r[1:] + r[:1]))) / 2; total = 0
    for top, base, rings, *_ in volumes:
        flat = ring(rings[0]) - sum(ring(h) for h in rings[1:]); total += flat * min(max(1, (top - base) / 3.9), 6 if flat > 20000 else math.inf)
    return round(total * 10.764)

def whole_map(orgs, live):
    """The light list of everything on the map, loaded once: enough to search, filter, count and draw connections before an area's buildings arrive."""
    sites = {}
    for tid, t in live.items():
        G = Grid(t["record"]["origin"])
        for g in read(ROOT / f"territories/{tid}/cache/sites.json"):
            if g["id"] not in t["sites"]: continue
            s = t["sites"][g["id"]]; lng, lat = G.back(g["roof"][0], g["roof"][1])
            sites[g["id"]] = {"area": tid, **({"name": s["name"]} if s.get("name") else {}), "address": s["address"], "at": [round(lng, 6), round(lat, 6)], "top": g["roof"][2], "radius": round(g["radius"]), "floor": floor_area(g["volumes"])}
    out = []
    for oid, o in orgs.items():
        stays = [{"site": p["site"].split(":")[1], "role": p["role"], "rank": p.get("rank", 99)} for p in o["presences"] if p["status"] == "open" and p["site"].split(":")[0] in live]
        if not stays: continue
        best = {}  # the whole-organization figure where there is one, and the newest of those
        for f in sorted(o["facts"], key=lambda f: (f.get("scopeLevel") not in ("region", "territory", "site"), f["checked"])):
            if f["metric"] in FIGURES: best[f["metric"]] = {k: f[k] for k in ("metric", "value", "currency", "approx", "scope", "scopeLevel", "asOf", "label") if k in f}
        out.append({"id": oid, "name": o["name"], "industries": o["industries"], **({"founded": o["founded"]} if o.get("founded") else {}), **({"logo": o["logo"]} if o.get("logo") else {}), "leaders": [p["name"] for p in o["people"] if p["group"] == "leader"], "facts": list(best.values()), "presences": stays})
    # Every town in the states we have planned, so search can answer for places that are not mapped yet. A town belongs to an area when its middle is inside it.
    towns = []; inside = lambda b, p: b[0] < p[0] < b[2] and b[1] < p[1] < b[3]
    for f in sorted((ROOT / "states").glob("*/plan.json")):
        plan = read(f)
        for x in plan["sections"]:
            for t in x["towns"]:
                if not t.get("at"): continue
                area = next((k for k, v in live.items() if inside(v["record"]["bbox"], t["at"])), None)
                towns.append({"name": t["name"], "state": plan["name"], "at": t["at"], "people": t["people"] or 0, **({"area": area} if area else {})})
    return {"sites": sites, "orgs": out, "towns": sorted(towns, key=lambda t: -t["people"])}

def compile_():
    import shutil
    tax, orgs, terr = check()
    live = {k: t for k, t in sorted(terr.items(), key=lambda x: (not x[1]["record"].get("default"), x[1]["record"]["name"])) if (ROOT / f"territories/{k}/cache/sites.json").exists()}
    held = {k: sum(any(p["site"].startswith(k + ":") and p["status"] == "open" for p in o["presences"]) for o in orgs.values()) for k in live}
    write(OUT / "index.json", {"territories": [{"id": k, "name": t["record"]["name"], "parent": t["record"].get("parent"), "origin": t["record"]["origin"], "bbox": t["record"]["bbox"], "home": t["record"]["home"], "organizations": held[k]} for k, t in live.items()], **tax})
    write(OUT / "map.json", whole_map(orgs, live))
    for tid, t in terr.items():
        cache = ROOT / f"territories/{tid}/cache"
        if not (cache / "sites.json").exists(): print(f"{tid}: run shapes first, skipped"); continue
        geo = {g["id"]: g for g in read(cache / "sites.json")}; missing = set(t["sites"]) - set(geo)
        if missing: die(f"{tid}: run shapes again, no shape for {', '.join(sorted(missing))}")
        rec = t["record"]; here = {}
        for oid, o in orgs.items():
            stays = [{**p, "site": p["site"].split(":")[1]} for p in o["presences"] if p["site"].startswith(tid + ":") and p["status"] == "open"]
            if not stays: continue
            newest = {}
            for f in sorted(o["facts"], key=lambda f: f["checked"]):
                if f.get("place") and f["place"].split(":")[0] != tid: continue
                newest.setdefault(f["metric"], []).append(f)
            facts = []
            for fs in newest.values():  # one worldwide figure and one local figure for each metric
                byscope = {("local" if f.get("scopeLevel") in ("region", "territory", "site") else "all"): f for f in fs}; facts += byscope.values()
            here[oid] = {k: v for k, v in {"stories": [], **o, "facts": facts, "presences": stays}.items() if k != "$schema"}
        write(OUT / tid / "territory.json", {k: rec[k] for k in ("id", "name", "timezone", "origin", "bbox", "home", "transit", "tour") if k in rec} | {"frame": read(cache / "frame.json"), "credits": [x["credit"] for x in (rec["parcels"], rec["transit"]) if x]})
        kinds = {x["id"]: x for x in tax["site-types"]}; trade = {x["id"]: x for x in tax["industries"]}
        def activity(sid, s):
            lead = min((o for o in here.values() if any(p["site"] == sid for p in o["presences"])), key=lambda o: min(p.get("rank", 99) for p in o["presences"] if p["site"] == sid))
            return s.get("activity") or lead.get("activity") or kinds[s["type"]].get("activity") or trade[lead["industries"][0]]["activity"]
        write(OUT / tid / "sites.json", [{**geo[s], **{k: v for k, v in rec2.items() if k in ("name", "type", "address", "features")}, "activity": activity(s, rec2), **({"toward": rec2["play"]["toward"]} if rec2.get("play") else {})} for s, rec2 in t["sites"].items()])
        write(OUT / tid / "orgs.json", list(here.values()))
        shell = read(cache / "plain.json") if (cache / "plain.json").exists() else {}
        plain = [{**{k: v for k, v in p.items() if v not in (None, [])}, **shell[p["building"]]} for p in t["plain"] if p["building"] in shell]
        write(OUT / tid / "plain.json", plain)
        shutil.copy(cache / "city.bin", OUT / tid / "city.bin")
        if (cache / "transit.json").exists(): shutil.copy(cache / "transit.json", OUT / tid / "transit.json")
        print(f"{tid}: {len(t['sites'])} sites, {len(here)} organizations -> public/atlas/{tid}")

def look(tid, where, order):
    import duckdb
    c = duckdb.connect(); c.execute("install spatial; load spatial"); cache = ROOT / f"territories/{tid}/cache"
    for kind, extra in (("building", "h,f"), ("land_use", "class,null")):
        for r in c.execute(f"with t as (select substr(id,1,8) id,n,{extra},ST_GeomFromWKB(g) g from '{cache}/{kind}.parquet') select id,n,* exclude(id,n,g),round(ST_X(ST_Centroid(g)),5),round(ST_Y(ST_Centroid(g)),5),round(ST_Area(g)*9.1e9) a from t where {where} and ST_Area(g)*9.1e9>150 order by {order} limit 40").fetchall(): print(kind, *r, sep=" | ")

SHORT = {"street": "st", "avenue": "ave", "square": "sq", "place": "pl", "boulevard": "blvd", "drive": "dr", "road": "rd", "parkway": "pkwy", "court": "ct", "wharf": "whf", "terrace": "ter", "highway": "hwy", "north": "n", "south": "s", "east": "e", "west": "w"}
plain = lambda s: " ".join(SHORT.get(w, w) for w in "".join(ch if ch.isalnum() else " " for ch in s.lower()).split())

def locate(tid, addresses, reach=30, hints={}):
    """For each "number street", the buildings nearest that address point: [(id, name, height, floors, m2, metres away, lng, lat)].
    One city can have the same address twice, so a rough {address: (lng, lat)} in `hints` puts the nearest match first."""
    import duckdb
    c = duckdb.connect(); c.execute("install spatial; load spatial"); cache = ROOT / f"territories/{tid}/cache"; out = {}
    if not (cache / "address.parquet").exists(): die(f"run fetch {tid} first, address points are missing")
    c.create_function("plain", plain, ["VARCHAR"], "VARCHAR")
    c.execute(f"create temp table a as select number,plain(street) s,any_value(ST_GeomFromWKB(g)) g from '{cache}/address.parquet' where number is not null and street is not null group by all")
    c.execute(f"create temp table b as select substr(id,1,8) id,n,h,f,ST_GeomFromWKB(g) g from '{cache}/building.parquet'")
    for q in addresses:
        num, _, street = q.partition(" "); street = plain(street)
        out[q] = c.execute("select b.id,b.n,round(b.h),b.f,round(ST_Area(b.g)*9.1e9) m2,round(ST_Distance(b.g,a.g)*95000) d,round(ST_X(a.g),4) x,round(ST_Y(a.g),4) y from a,b where a.number=? and (a.s=? or a.s like ?||' %') and ST_DWithin(b.g,a.g,?) and ST_Area(b.g)*9.1e9>60 qualify row_number() over(partition by b.id order by d)=1 order by round(ST_Distance(a.g,ST_Point(?,?))*95),d,m2 desc limit 4", [num, street, street, reach / 95000, *(hints.get(q) or (0, 0))]).fetchall()
    return out

ORG_KEYS = ("id", "name", "legalName", "industries", "activity", "parent", "domain", "founded", "founders", "identifiers")
def draft(tid, file, write_it=False):
    """Survey files list {"orgs": [...]}; each org has place.site (an existing site) or place.buildings (Overture ids)."""
    tax, orgs, terr = load(); d = read(file)["orgs"]; today = datetime.date.today().isoformat(); sites = terr[tid]["sites"]
    # A campus also owns the buildings it gives a height, such as the stands of a ballpark: a tenant there joins that site.
    owner = {b[:8]: s for s, r in sites.items() for b in [*r["geometry"].get("heights", {}), *r["geometry"].get("buildings", [])]}; made = 0
    need = [o for o in d if not o["place"].get("site") and not o["place"].get("buildings")]
    ask = {f"{o['place'].get('number') or ''} {o['place'].get('street') or ''}".strip(): (o["place"].get("lng") or 0, o["place"].get("lat") or 0) for o in need}
    found = locate(tid, ask, hints=ask) if need else {}
    w, so, ea, no = terr[tid]["record"]["bbox"]
    for o in need:
        q = f"{o['place'].get('number') or ''} {o['place'].get('street') or ''}".strip()
        lo, la = ask[q]; print(f"{o['id']}: choose place.buildings or place.site for {o['place']['address']}" + ("" if not lo or w < lo < ea and so < la < no else "  (OUTSIDE the territory)")); [print("    ", *x, sep=" | ") for x in found.get(q, [])]
    for o in d:
        p = o["place"]
        if o in need or o["id"] in orgs: 
            if o["id"] in orgs: print(f"{o['id']}: already an organization, skipped")
            continue
        sid = p.get("site") or next((owner[b[:8]] for b in p["buildings"] if b[:8] in owner), None)
        if not sid:
            sid = p.get("siteId") or o["id"]; rec = {"$schema": "../../../schema/site.schema.json", "id": sid, "name": p.get("building") or None, "type": p["siteType"], "address": p["address"], "geometry": {"source": "buildings", "buildings": [b[:8] for b in p["buildings"]]}}
            if p.get("heights"): rec["geometry"]["heights"] = p["heights"]
            if p.get("notes"): rec["notes"] = p["notes"]
            sites[sid] = rec; owner |= {b[:8]: sid for b in p["buildings"]}
            if write_it: write(ROOT / f"territories/{tid}/sites/{sid}.json", rec, True)
        facts = [{**{k: v for k, v in f.items() if v is not None}, **({"place": f.get("place") or tid} if f.get("scopeLevel") in ("region", "territory", "site") else {}), "checked": f.get("checked", today)} for f in o.get("facts", [])]
        rec = {"$schema": "../schema/organization.schema.json", **{k: o[k] for k in ORG_KEYS if o.get(k)}, **({"logo": o["logo"]} if isinstance(o.get("logo"), dict) else {}),
               "presences": [{"site": f"{tid}:{sid}", "role": p.get("role", "Office"), "status": "open", "rank": o.get("rank", 60), "source": p.get("source")}], "facts": facts,
               "people": [{**x, "checked": x.get("checked", today)} for x in o.get("people", [])], "stories": [{k: v for k, v in s.items() if v} for s in o.get("stories", [])]}
        made += 1
        if write_it: write(ROOT / f"orgs/{o['id']}.json", rec, True)
    print(f"{made} organizations {'written' if write_it else 'ready, add --write to save them'}")

def coverage(only=None):
    from collections import Counter
    tax, orgs, terr = check(True); today = datetime.date.today()
    name = {k: {x["id"]: x["name"] for x in v} for k, v in tax.items() if k != "metrics"}
    for tid, t in terr.items():
        if only and tid != only: continue
        here = {i: o for i, o in orgs.items() if any(p["site"].startswith(tid + ":") and p["status"] == "open" for p in o["presences"])}
        print(f"\n== {t['record']['name']}: {len(here)} organizations at {len(t['sites'])} sites")
        n = Counter(o["industries"][0] for o in here.values()); print("\nIndustries (fewer than 4 is thin)")
        for i in tax["industries"]: print(f"  {i['name']:22} {n[i['id']]:3} {'MISSING' if not n[i['id']] else 'thin' if n[i['id']] < 4 else ''}")
        k = Counter(s["type"] for s in t["sites"].values()); print("\nPlace types not used yet:", ", ".join(v for i, v in name["site-types"].items() if not k[i]) or "none")
        act = Counter(s["activity"] for s in read(OUT / tid / "sites.json")) if (OUT / tid / "sites.json").exists() else Counter()
        print("Activities not seen yet:", ", ".join(v for i, v in name["activities"].items() if not act[i]) or "none")
        cache = ROOT / f"territories/{tid}/cache"
        if (cache / "sites.json").exists():
            fr = read(cache / "frame.json"); G = Grid(t["record"]["origin"]); cells = Counter(); size = 1000
            for g in read(cache / "sites.json"): cells[int(g["center"][0] // size), int(g["center"][1] // size)] += 1
            import duckdb; c = duckdb.connect(); c.execute("install spatial; load spatial"); big = Counter()
            for x, y in c.execute(f"select ST_X(ST_Centroid(g)),ST_Y(ST_Centroid(g)) from (select ST_GeomFromWKB(g) g,h,f from '{cache}/building.parquet') where ST_Area(g)*9.1e9>1500 and (h>18 or f>4)").fetchall(): a, b = G.to(x, y); big[int(a // size), int(b // size)] += 1
            print("\nAreas with many large buildings and few sites (1 km squares; look around the point)")
            for (a, b), m in sorted(big.items(), key=lambda v: -v[1] / (1 + 2 * cells[v[0]]))[:8]: lo, la = G.back((a + .5) * size, (b + .5) * size); print(f"  {la:.4f}, {lo:.4f}  {m:3} large buildings, {cells[a, b]} sites")
        lack = lambda f: sorted(i for i, o in here.items() if not f(o)); has = lambda *m: lambda o: any(f["metric"] in m for f in o["facts"]); money = {m["id"] for m in tax["metrics"] if m["unit"] == "money"}
        for label, f in (("No employee count", has("employees")), ("No open-jobs count", has("openings")), ("No money figure", has(*money)), ("No leader", lambda o: any(p["group"] == "leader" for p in o["people"])), ("No logo, or a placeholder", lambda o: o.get("logo", {}).get("quality") != "placeholder" and "logo" in o), ("Board or executives missing", lambda o: any(p["group"] != "leader" for p in o["people"]))):
            v = lack(f); print(f"\n{label} ({len(v)}): {', '.join(v)}")
        links = ROOT.parent / "src/connections/data.json"
        if links.exists():
            deg = Counter(); [deg.update((l["from"], l["to"])) for l in read(links)["links"]]
            money_in = {i for i, o in here.items() if {"venture", "investing", "hub"} & set(o["industries"][:1])}
            thin = sorted((deg[i], i) for i in money_in if deg[i] < 3); print(f"\nInvestors and startup hubs with under 3 connections: look for local companies they backed that are missing here ({len(thin)}): " + ", ".join(f"{i} {n}" for n, i in thin))
            alone = sorted(i for i in here if not deg[i] and i not in money_in); print(f"\nNo connection to anyone yet ({len(alone)}): {', '.join(alone)}")
        old = sorted(i for i, o in here.items() if any((today - datetime.date.fromisoformat((f["checked"] + "-01-01")[:10])).days > 180 for f in o["facts"])); print(f"\nLast checked over 6 months ago ({len(old)}): {', '.join(old)}")

def new_territory(tid, name, lng, lat, *more):
    """--state XX takes the time zone and parcel service from that state's profile (see rollout.py). --like SIBLING copies the time zone, state and parcel service from a city in the same state. --km WIDTH HEIGHT sets the area, --tz the time zone."""
    d = ROOT / f"territories/{tid}"
    if d.exists(): die(f"{tid} already exists")
    like = read(ROOT / f"territories/{more[more.index('--like') + 1]}/territory.json") if "--like" in more else {}
    if "--state" in more:
        import rollout
        st = more[more.index("--state") + 1]; like = {**like, **rollout.here(st, lng, lat), "state": st}
    if not like and "--tz" not in more: die("give --state XX, or --like CITY for a city in the same state, or --tz, for example --tz America/Chicago")
    kw, kh = map(float, more[more.index("--km") + 1:][:2]) if "--km" in more else (10, 8)
    lng, lat = float(lng), float(lat); dx, dy = kw / 2 / (111.32 * math.cos(math.radians(lat))), kh / 2 / 110.99
    try: rel = curl("https://stac.overturemaps.org/catalog.json")["latest"]
    except Exception: rel = like.get("buildings", {}).get("release") or die("could not read the latest building release; try again, or use --like")
    (d / "sites").mkdir(parents=True)
    write(d / "territory.json", {"$schema": "../../schema/territory.schema.json", "id": tid, "name": name, **{k: like[k] for k in ("parent", "state", "country") if k in like}, "timezone": more[more.index("--tz") + 1] if "--tz" in more else like.get("timezone"), "origin": [lng, lat], "bbox": [round(lng - dx, 3), round(lat - dy, 3), round(lng + dx, 3), round(lat + dy, 3)], "home": {"center": [lng, lat], "zoom": 14, "pitch": 60, "bearing": -18}, "buildings": {"provider": "overture", "release": rel}, "parcels": like.get("parcels"), "transit": None}, True)
    write(d / "plain.json", [], True)
    print(f"Made territories/{tid}, building data {rel}. " + f"Next: fetch {tid}, then survey.py rank.")

if __name__ == "__main__":
    a = sys.argv[1:] or die(__doc__); cmd, r = a[0], a[1:]
    try:
        if cmd == "check": check()
        elif cmd == "fetch": fetch(*r)
        elif cmd == "shapes": shapes(*r)
        elif cmd == "compile": compile_()
        elif cmd == "find": q = r[1].lower().replace("'", "''"); look(r[0], f"contains(lower(n),'{q}')", "a desc")
        elif cmd == "near": m = float(r[3]) if len(r) > 3 else 60; look(r[0], f"ST_Distance(g,ST_Point({float(r[1])},{float(r[2])}))<{m / 95000}", "a desc")
        elif cmd == "locate": [print(*x, sep=" | ") for x in locate(r[0], [r[1]])[r[1]]] or print("no address point there; try near or find")
        elif cmd == "draft": draft(r[0], r[1], "--write" in r)
        elif cmd == "coverage": coverage(*r)
        elif cmd == "stories":
            since = r[r.index("--since") + 1] if "--since" in r else ""; place = next((x for x in r if x not in ("--since", since)), None)
            if place and not (ROOT / f"territories/{place}").is_dir(): die(f"no territory {place}")
            stories(place, since)
        elif cmd == "new-territory": new_territory(*r)
        else: die(__doc__)
    except TypeError as e:
        if "positional" in str(e): die(__doc__)
        raise
