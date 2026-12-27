# /// script
# requires-python = ">=3.11"
# dependencies = ["duckdb", "shapely>=2.1", "numpy", "scipy", "jsonschema"]
# ///
"""Find what a city is missing. Run from the prototype folder with: uv run atlas/survey.py COMMAND

  rank TERRITORY ROUND [--top 400] [--beat 50]   list the largest buildings nobody claims, look up their tax records,
                                                 and split them into research beats in atlas/drafts/ROUND/
  score TERRITORY [--like boston] [--goal N]     compare a city with one that is already well covered
"""
import collections, math, re, sys, urllib.parse
from concurrent.futures import ThreadPoolExecutor
from atlas import ROOT, OUT, Grid, curl, die, load, read, write
import datetime

LEAST = 1500   # square metres of floor space that make a building "large"
MASS = "https://www.mass.gov/info-details/massgis-data-property-tax-parcels"

def big(tid):
    """Every large building: floor space, position, and whether a site or a plain record explains it."""
    import duckdb
    from shapely import wkb
    from shapely.geometry import Polygon
    from shapely.strtree import STRtree
    base = ROOT / f"territories/{tid}"; cache = base / "cache"; T = read(base / "territory.json"); G = Grid(T["origin"])
    if not (cache / "building.parquet").exists(): die(f"run atlas.py fetch {tid} first")
    sites = read(cache / "sites.json") if (cache / "sites.json").exists() else []
    cover = [Polygon(v[2][0]).buffer(0) for s in sites for v in s["volumes"] if len(v[2][0]) > 2]; tree = STRtree(cover)
    plain = {p["building"][:8]: p["reason"] for p in (read(base / "plain.json") if (base / "plain.json").exists() else [])}
    c = duckdb.connect(); parts = {}
    for pid, h, f, g in c.execute(f"select pid,h,f,g from '{cache}/building_part.parquet'").fetchall(): parts.setdefault(pid, []).append(G.geom(wkb.loads(bytes(g))).area * (h or (f or 1) * 3.8) / 3.9)
    out = []
    for i, n, h, f, use, g in c.execute(f"select id,n,h,f,use,g from '{cache}/building.parquet'").fetchall():
        q = G.geom(wkb.loads(bytes(g))); a = q.area
        if a < 400: continue
        height = h or (f or 2) * 3.8; gross = a * max(f or 0, height / 3.9); gross = min(gross, sum(parts[i])) if i in parts else gross
        if gross < LEAST: continue
        p = q.representative_point(); lo, la = G.back(p.x, p.y); site = any(cover[k].contains(p) for k in tree.query(p))
        out.append({"id": i[:8], "name": n, "use": use, "h": round(height), "floors": f, "foot": round(a), "gross": round(gross), "lng": round(lo, 5), "lat": round(la, 5), "why": "site" if site else plain.get(i[:8])})
    return T, sorted(out, key=lambda b: -b["gross"])

# ---------------------------------------------------------------- tax records

WORDS = (("homes", r"apartment|condo|residen|dwelling|family|dormitor|housing|multi-?fam"), ("garage", r"parking|garage"), ("hotel", r"hotel|motel|\binn\b|lodging"), ("health", r"hospital|clinic|medical|nursing"),
         ("exempt", r"exempt|school|college|universit|church|worship|government|municipal|public|civic"), ("industrial", r"industr|warehouse|manufact|factory|distribution|storage"), ("shops", r"retail|store|shop|supermarket|mall|restaurant"), ("office/lab", r"office|laborator|\blab\b|bank"))
def kind(b):
    """A first guess from the Massachusetts use code, or from plain words in other tax records and map labels. Research has the last word."""
    r = (b.get("parcel") or [{}])[0]; label = b["use"] or ""; m = re.match(r"0?(\d{3})", str(r.get("USE_CODE") or "")) if b.get("massgis") else None; n = int(m[1]) if m else 0
    if label in ("dormitory", "apartments", "residential"): return "homes"
    if label in ("parking", "garage"): return "garage"
    if b.get("codes"):      # what this state's use codes mean, from its profile
        hit = next((k for rx, k in b["codes"][1] if re.search(rx, str(r.get(b["codes"][0]) or ""))), None)
        if hit: return hit
    if not n:
        text = " ".join(str(v) for k, v in r.items() if re.search(r"use|class|desc|type|style", k, re.I)) + " " + label
        return next((k for k, rx in WORDS if re.search(rx, text, re.I)), "look")
    if 101 <= n <= 125 or n == 970: return "homes"
    if 300 <= n <= 302: return "hotel"
    if 303 <= n <= 309: return "health"
    if 320 <= n <= 329: return "shops"
    if n in (336, 337, 338): return "garage"
    if 340 <= n <= 349 or n == 404: return "office/lab"
    if 310 <= n <= 319 or 400 <= n <= 469: return "industrial"
    if 900 <= n <= 999: return "exempt"
    return "mixed" if n < 100 else "other"

def tidy(a):
    a = re.sub(r"\s*#.*$", "", re.sub(r"\s+", " ", a or "")).strip().title()
    for x, y in (("Av", "Avenue"), ("Ave", "Avenue"), ("St", "Street"), ("Blvd", "Boulevard"), ("Pl", "Place"), ("Dr", "Drive"), ("Pkwy", "Parkway"), ("Rd", "Road"), ("Ln", "Lane"), ("Sq", "Square")): a = re.sub(rf"\b{x}$", y, a)
    return a if re.match(r"\d", a) else None

def split(bs, most):
    """Halve along the longer side until every beat is small enough, so one researcher stays in one part of town."""
    if len(bs) <= most: return [bs]
    wide = lambda k, s: (max(b[k] for b in bs) - min(b[k] for b in bs)) * s
    k = "lng" if wide("lng", math.cos(math.radians(bs[0]["lat"]))) > wide("lat", 1) else "lat"
    bs = sorted(bs, key=lambda b: b[k]); n = math.ceil(len(bs) / most); cut = len(bs) * (n // 2) // n
    return split(bs[:cut], most) + split(bs[cut:], most)

def rank(tid, rnd, *more):
    opt = lambda k, d: int(more[more.index(k) + 1]) if k in more else d
    T, all_ = big(tid); D = ROOT / f"drafts/{rnd}"; P = T["parcels"]; today = datetime.date.today().isoformat(); massgis = bool(P) and P["credit"] == "MassGIS"; page = P and (P.get("page") or massgis and MASS)
    prof = ROOT / f"states/{T.get('state')}/profile.json"; src = next((x for x in read(prof)["parcels"] if P and x["url"] == P["url"] and x.get("codes")), None) if prof.exists() else None
    todo = [b for b in all_ if b["why"] in (None, "unknown")][:opt("--top", 400)]
    def look(b):
        try: f = curl(P["url"], [f"geometry={b['lng']},{b['lat']}", "geometryType=esriGeometryPoint", "inSR=4326", "returnGeometry=false", "outFields=*", "f=json"]).get("features", [])
        except Exception as e: b["parcel_error"] = type(e).__name__; return
        rows = [x["attributes"] for x in f]; b["parcels"] = len(rows); b["massgis"] = massgis; b["codes"] = src and (src["fields"]["use"], src["codes"])
        # An owner is a lead for businesses and institutions only; people who own homes are never written down.
        if massgis:
            keep = ("SITE_ADDR", "CITY", "USE_CODE", "YEAR_BUILT", "BLD_AREA", "STORIES", "STYLE", "OWNER1")
            b["parcel"] = [{k: r.get(k) for k in keep if r.get(k) not in (None, "") and (k != "OWNER1" or not re.match(r"0?1", str(r.get("USE_CODE") or "1")))} for r in rows[:2]]
        else: b["parcel"] = [{k: v for k, v in r.items() if v not in (None, "", " ") and (k == P["addressField"] or re.search(r"use|class|desc|type|style|year|yr|built|stor", k, re.I) and not re.search(r"own|mail|name|user|shape", k, re.I))} for r in rows[:2]]
    if P:
        with ThreadPoolExecutor(8) as ex: list(ex.map(look, todo))
    lost = sum("parcel_error" in b for b in todo)
    for b in todo:
        b["kind"] = kind(b)
        if b.pop("why") == "unknown": b["second_look"] = True
    quiet, beats = [], []
    for b in todo:
        r = (b.get("parcel") or [{}])[0]
        # Tax records do mislabel towers as homes, so anything with a name or real size is still looked at by a person.
        b.pop("massgis", None); b.pop("codes", None)
        if page and r and not b["name"] and b["gross"] < 15000 and b["kind"] in ("homes", "garage") and "second_look" not in b:
            y = next((v for k, v in r.items() if re.search(r"ye?a?r.*b|built", k, re.I)), None); y = int(y) if str(y).isdigit() else None; y = y if y and 1650 < y < 2030 and y not in (1899, 1900) else None
            why = {"garage": "A parking garage, according to the public tax record.", "homes": "Student housing, not a workplace." if b["use"] == "dormitory" else "Homes, according to the public tax record."}[b["kind"]]
            quiet.append({k: v for k, v in {"building": b["id"], "address": tidy(r.get(P["addressField"])), "reason": b["kind"], "why": why, "built": y, "source": page, "basis": "tax-record", "checked": today}.items() if v})
        else: beats.append(b)
    write(D / "homes.json", quiet, True); names = []
    for old in D.glob("beat_*.json"): old.unlink()
    for n, bs in enumerate(split(beats, opt("--beat", 50)) if beats else []):
        bs.sort(key=lambda b: -b["gross"]); write(D / f"beat_{n + 1}.json", bs, True); names.append((n + 1, bs))
    print(f"{len(all_)} large buildings, {sum(b['why'] in (None, 'unknown') if 'why' in b else True for b in all_)} not explained yet; taking the largest {len(todo)}" + (f"; {lost} tax lookups failed, run again" if lost else ""))
    print(f"{len(quiet)} homes and garages settled by the tax record -> drafts/{rnd}/homes.json")
    for n, bs in names: print(f"beat_{n}: {len(bs)} buildings around {sum(b['lat'] for b in bs) / len(bs):.4f}, {sum(b['lng'] for b in bs) / len(bs):.4f}  ", dict(collections.Counter(b["kind"] for b in bs).most_common(5)), "| biggest:", ", ".join(b["name"] or ((b.get("parcel") or [{}])[0].get(P["addressField"]) if P else None) or b["id"] for b in bs[:4]))

# ---------------------------------------------------------------- scorecard

def measure(tid):
    tax, orgs, terr = load(); T, bs = big(tid); t = terr[tid]
    here = {i: o for i, o in orgs.items() if any(p["site"].startswith(tid + ":") and p["status"] == "open" for p in o["presences"])}
    links = [l for l in read(ROOT.parent / "src/connections/data.json")["links"] if l.get("current") is not False and l["from"] in here and l["to"] in here]; tied = {x for l in links for x in (l["from"], l["to"])}
    floor = sum(b["gross"] for b in bs) or 1; top = bs[:200]; n = max(1, len(here)); share = lambda f: round(100 * sum(map(f, here.values())) / n)
    work = sum(b["gross"] for b in bs if b["why"] != "homes" and kind(b) != "homes") or 1
    return {"orgs": len(here), "work": work, "large": len(bs), "links": len(links), "industries": collections.Counter(i for o in here.values() for i in o["industries"][:1]), "names": {i["id"]: i["name"] for i in tax["industries"]},
            "rows": {"Largest 200 buildings explained %": round(100 * sum(b["why"] not in (None, "unknown") for b in top) / max(1, len(top))), "All large floor space explained %": round(100 * sum(b["gross"] for b in bs if b["why"] not in (None, "unknown")) / floor),
                     "Connections per organization": round(len(links) / n, 2), "Organizations with a connection %": round(100 * len(tied) / n), "With a leader %": share(lambda o: any(p["group"] == "leader" for p in o["people"])),
                     "With a sourced number %": share(lambda o: bool(o["facts"])), "With open jobs %": share(lambda o: any(f["metric"] in ("openings",) for f in o["facts"])), "With a headcount %": share(lambda o: any(f["metric"] in ("employees",) for f in o["facts"])), "With a money figure %": share(lambda o: any(f["metric"] in ("revenue", "operating-revenue", "raised", "market-value") for f in o["facts"])), "With a logo %": share(lambda o: "logo" in o), "With a story %": share(lambda o: bool(o.get("stories")))}}

def score(tid, *more):
    like = more[more.index("--like") + 1] if "--like" in more else "boston"
    with ThreadPoolExecutor(2) as ex: A, B = ex.map(measure, (tid, like))
    # Scale to the place: as many organizations for each square metre of large workplaces as the finished city has. Low towns, and
    # places whose open data lacks heights, come out too small that way, so also count buildings: one organization for every five, from 25 up to 150.
    goal = max(round(B["orgs"] * A["work"] / B["work"]), min(150, max(25, A["large"] // 5)))
    if "--goal" in more: goal = int(more[more.index("--goal") + 1])
    print(f"{'':38}{tid:>12}{like:>12}\n{'Organizations':38}{A['orgs']:12}{B['orgs']:12}   target here: about {goal}, from {A['large']} large buildings\n{'Connections':38}{A['links']:12}{B['links']:12}")
    for k in B["rows"]: print(f"{k:38}{A['rows'][k]:12}{B['rows'][k]:12}" + ("   behind" if A["rows"][k] < .9 * B["rows"][k] else ""))
    from learn import book, debts
    print(f"\nLessons this place has not been searched with yet: {len(debts(book(), tid))}   (learn.py owed {tid})")
    print("\nIndustries by main field, with a fair share of the target. A city's own strengths may differ; say so if a gap is real.")
    for i, name in A["names"].items(): want = max(1, round(goal * B["industries"][i] / B["orgs"])); print(f"  {name:22}{A['industries'][i]:4} of about {want:3}" + ("   MISSING" if not A["industries"][i] else "   short" if A["industries"][i] < want * .6 else ""))

if __name__ == "__main__":
    a = sys.argv[1:]
    if len(a) >= 3 and a[0] == "rank": rank(*a[1:])
    elif len(a) >= 2 and a[0] == "score": score(*a[1:])
    else: die(__doc__)
