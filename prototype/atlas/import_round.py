# /// script
# requires-python = ">=3.11"
# dependencies = ["duckdb", "shapely>=2.1"]
# ///
"""Import one checked research round into a territory. Run from the prototype folder:

  uv run atlas/import_round.py TERRITORY ROUND             dry run on a temporary copy, changes nothing
  uv run atlas/import_round.py TERRITORY ROUND --write     the same run, then save the result (safe to repeat)

ROUND is a folder under atlas/drafts/. It holds:
  NAME.json + NAME.check.json   a research batch (its orgs have "place", or it has "buildings") or an
                                enrichment batch (more about organizations already on the map), in the formats of
                                .claude/skills/expand-atlas (rules.md, check-brief.md)
  logos/logos.json, logos/out/  optional plates from atlas/logos.py
  homes.json                    optional: plain.json records from tax data (homes, garages)
  decisions.json                optional hand decisions, one key each:
    "place":          {"acme": "aaaa1111"}                 the building, where research gave none ("campus" = see "campus")
    "founded":        {"acme": 1977}                       use this founding year
    "no_founders":    ["acme"]                             publish no founders
    "drop_orgs":      {"acme": "has not moved in"}         leave this organization out
    "drop_tenants":   ["Acme"]                             never list this name as a building tenant
    "banned_domains": ["hacked.example"]                   never publish a link to this domain
    "domain":         {"acme": "acme.example"}             use this website domain
    "no_logo":        ["acme"]                             keep the name plate
    "joined":         {"one-square": {"name": "1 Square", "type": "office", "address": "1 Square", "buildings": ["aaaa1111", "bbbb2222"], "orgs": ["acme"]}}
    "why":            {"aaaa1111": "A brick warehouse."}   replace a building's sentence
    "scope":          {"acme.employees": "lawyers only"}   replace a fact's scope (or {"label": .., "scope": ..})
    "skip_facts":     {"acme.employees": "undated"}        leave this figure out
    "skip_extra":     ["acme:aaaa1111"]                    leave this extra building out
    "site":           {"acme:aaaa1111": {"type": "university"}}   id, name or type of a new site
    "role":           {"acme:aaaa1111": "Headquarters"}    what an extra building is used for
    "no_leader":      ["acme"]                             publish no leader
    "no_founded":     ["acme"]                             publish no founding year
    "keep_plain":     ["aaaa1111"]                         leave this plain.json entry as it is
    "campus":         {"acme": {"address": "1 Main Street", "role": "Main campus", "type": "university", "outlines": ["cccc3333"], "landmark": "aaaa1111", "covers": ["bbbb2222"]}}
    "link_labels":    {"acme:beta": "is landlord to"}      label for a link that has none
    "drop_links":     [["acme", "beta"]]                   treat this link (from, to) as unsupported
    "patch_links":    {"acme:beta": {"detail": "As of 2024."}}    overwrite fields of a link
    "add_extra":      [{"org": "acme", "building": "aaaa1111", "role": "Labs", "address": "2 Main Street", "source": "https://.."}]
    "patch_people":   {"acme": [{"match": "Smith", "title": "Chair (until 2027)"}]}   retitle a leader
    "add_stories":    {"acme": [{"kind": "news", "text": "..", "date": "2026-09", "source": "https://..", "replace": "Smith"}]}
    "drop_stories":   {"acme": ["owns Beta"]}              leave out stories containing this text
    "local_towns":    ["Charlestown"]                      neighbourhoods to cut from addresses, like the territory name
    "order":          ["b_north", "b_south"]               batch order, where it matters (default: by name)
    "tax_source":     "https://.."                         page to cite for tax records (needed outside MassGIS)

The log is written to ROUND/import.log (a dry run puts it in the temporary folder and prints where).
"""
import collections, copy, datetime, hashlib, json, math, pathlib, re, shutil, subprocess, sys, tempfile, warnings
from atlas import sour, storefront
warnings.filterwarnings("ignore", category=DeprecationWarning)

HERE = pathlib.Path(__file__).resolve().parent.parent
COPIED = ("atlas", "src/connections", "public/atlas", "public/logos")
EST = "Height is an estimate from the number of floors; the open data is too low."
MASSGIS = "https://www.mass.gov/info-details/massgis-data-property-tax-parcels"
UNKNOWN = "We could not find a reliable current source for this building."
REASON = dict(occupied="multi", multi="multi", homes="homes", hotel="hotel", empty="empty", construction="changing", planned="changing", garage="garage", public="public", shops="shops", industrial="industrial", unknown="unknown")
CHECKED = {"occupied", "multi", "empty", "construction", "planned", "hotel", "public"}
TYPE_LABEL = {"client": "supplies", "partner": "works with", "money": "invested in", "family": "is the parent of", "people": "shares a leader with"}
FACT_KEYS = {"metric", "value", "approx", "scope", "scopeLevel", "asOf", "source", "currency", "label", "status"}
LOCAL = ("region", "territory", "site")
GONE = re.compile(r"announc|sublease|sublet|will (move|open|occupy)|not yet|has not moved|yet to move|vacat|leaving|will leave|moving out|relocat", re.I)
KIND = [(r"rink|arena|practice facility|theat|convention", "hall"), (r"dental school|university|student|college", "university"), (r"school|academy", "school"), (r"hospital", "hospital"), (r"\blabs?\b|research|r&d", "lab"),
        (r"museum", "museum"), (r"hotel", "hotel"), (r"library", "library"), (r"manufactur|factory", "factory"), (r"store|shop|market", "shop"), (r"maintenance|workshop|yard|garage", "workshop"), (r"clinic|medical practice|health cent|primary care", "hospital")]
KEYS = dict(founded={}, drop_orgs={}, drop_tenants=[], banned_domains=[], domain={}, no_logo=[], joined={}, why={}, scope={}, skip_facts={}, skip_extra=[], site={}, role={}, no_leader=[], no_founded=[], no_founders=[], keep_plain=[], campus={},
            link_labels={}, drop_links=[], patch_links={}, add_extra=[], patch_people={}, add_stories={}, drop_stories={}, local_towns=[], order=[], tax_source=None, page=None, place={})
J = lambda p: json.loads(pathlib.Path(p).read_text())

def W(p, o, indent=2):
    p = pathlib.Path(p); p.parent.mkdir(parents=True, exist_ok=True)
    if not p.exists() or J(p) != o: p.write_text(json.dumps(o, indent=indent, ensure_ascii=False) + "\n")

def snapshot(root):
    return {str(f.relative_to(root)): hashlib.sha1(f.read_bytes()).hexdigest() for d in COPIED for f in (root / d).rglob("*") if f.is_file() and "__pycache__" not in f.parts}

def tidy(o):  # checkers sometimes write a remark after a link
    if isinstance(o, dict): return {k: (v.split()[0] if k == "source" and isinstance(v, str) and v.startswith("http") else tidy(v)) for k, v in o.items()}
    return [tidy(v) for v in o] if isinstance(o, list) else o

def text(s): return s.replace(" — ", ", ").replace("—", ", ").replace(" – ", ", ")
MONTHS = "January February March April May June July August September October November December".split()
def when(s):
    m = re.fullmatch(r"(\d{4})-(\d\d)(?:-(\d\d))?", str(s))
    return str(s) if not m or int(m[2]) > 12 else (f"{int(m[3])} " if m[3] else "") + f"{MONTHS[int(m[2])-1]} {m[1]}"

def shorten(s):
    if len(s) <= 165: return s
    cut = s[:165]; n = max(cut.rfind(". "), cut.rfind("; "), cut.rfind(", "))
    return cut[:n].rstrip(",;.") + "."

def short_address(a, towns):
    """Cut a trailing "City, ST 01234" after a comma; other towns than our own stay."""
    if "," not in a: return a
    a = re.sub(r",\s*(?!(?:NE|NW|SE|SW)\b)[A-Z]{2}\.?(\s+\d{5}(-\d{4})?)?\s*$|,?\s+\d{5}(-\d{4})?\s*$", "", a)
    return re.sub(rf",\s*(?:{'|'.join(map(re.escape, towns))})\s*$", "", a, flags=re.I)

ok = lambda k: k and k.get("verdict") in ("confirmed", "corrected")

def run(P, tid, round_name):
    """Do the import inside P (a copy of the prototype folder). Returns (report, log lines)."""
    A = P / "atlas"; T = A / "territories" / tid; R = A / "drafts" / round_name; TODAY = datetime.date.today().isoformat()
    notes = []; left = collections.Counter(); say = lambda *a: notes.append(" ".join(str(x) for x in a))
    def out(why, *msg): left[why] += 1; say(*msg)
    def atlas(*a):
        r = subprocess.run(["uv", "run", "-q", "atlas/atlas.py", *a], cwd=P, stdin=subprocess.DEVNULL, capture_output=True, text=True)
        if r.returncode: print("\n".join(notes[-40:]), r.stdout[-3000:], r.stderr[-4000:], sep="\n"); sys.exit(f"FAILED: atlas {' '.join(a)} (the project was not changed)")
        return r.stdout

    if not (T / "territory.json").exists(): sys.exit(f"no territory {tid}: run atlas.py new-territory first")
    if not (T / "cache/building.parquet").exists(): sys.exit(f"run atlas.py fetch {tid} first")
    (T / "sites").mkdir(exist_ok=True); record = J(T / "territory.json")
    D = J(R / "decisions.json") if (R / "decisions.json").exists() else {}
    wrong = [k for k in D if k not in KEYS and not k.startswith("_")]
    if wrong: sys.exit(f"decisions.json: unknown keys {', '.join(wrong)}")
    D = {**copy.deepcopy(KEYS), **D}
    ban = [d.lower() for d in D["banned_domains"]]; banned = lambda s: any(d in str(s).lower() for d in ban)
    dropped_tenant = re.compile("|".join(map(re.escape, D["drop_tenants"])) or r"(?!)", re.I)
    towns = [record["name"], *D["local_towns"]]
    tax_source = D["tax_source"] or D["page"] or (record.get("parcels") or {}).get("page") or (MASSGIS if (record.get("parcels") or {}).get("credit") == "MassGIS" else None)

    # ---------- buildings in the downloaded area, in metres
    import duckdb
    from shapely import wkb
    from shapely.ops import transform
    k = 111320 * math.cos(math.radians(record["origin"][1]))
    XY = lambda g, k=k: transform(lambda x, y, z=None: (x * k, y * 110990), g)
    BLD = {i[:8]: (h, f, XY(wkb.loads(bytes(g)))) for i, h, f, g in duckdb.connect().execute(f"select id,h,f,g from '{T}/cache/building.parquet'").fetchall()}
    def low(b):
        h, f, _ = BLD[b]; return bool(h and f and f >= 6 and h < f * 2.6)
    sites = lambda: {p.stem: J(p) for p in sorted((T / "sites").glob("*.json"))}
    owners = lambda S: {b[:8]: s for s, r in S.items() for b in [*r["geometry"].get("heights", {}), *r["geometry"].get("buildings", [])]}
    orgfile = lambda i: A / f"orgs/{i}.json"
    here = lambda r: [p["site"].split(":")[1] for p in r["presences"] if p["site"].startswith(tid + ":")]
    TYPES = {t["id"] for t in J(A / "taxonomy/site-types.json")}; METRICS = {m["id"] for m in J(A / "taxonomy/metrics.json")}

    def counts():
        orgs = [J(p) for p in (A / "orgs").glob("*.json")]; data = P / "src/connections/data.json"; shells = P / f"public/atlas/{tid}/plain.json"
        return {f"organizations in {tid}": sum(bool(here(o)) for o in orgs), "organizations in all": len(orgs), "sites": len(sites()), "connections": len(J(data)["links"]) if data.exists() else 0,
                "no-company buildings": len(J(shells)) if shells.exists() else 0}
    before = counts()

    # ---------- the round's files
    batches = {}
    for f in sorted(R.glob("*.json")):
        n = f.name[:-5]
        if n.endswith(".check") or n.startswith("beat_") or f.name in ("rank.json", "decisions.json", "draft.orgs.json", "homes.json"): continue
        c = R / f"{n}.check.json"
        if not c.exists(): say(f"{f.name}: no check file, not imported"); continue
        d, c = tidy(J(f)), tidy(J(c))
        if not isinstance(d, dict) or not {"orgs", "buildings", "extra"} & set(d): say(f"{f.name}: not a batch, not imported"); continue
        d.setdefault("orgs", []); batches[n] = (d, c)
    rank = {n: i for i, n in enumerate(D["order"])}
    batches = dict(sorted(batches.items(), key=lambda x: (rank.get(x[0], len(rank)), x[0])))
    research = {n: v for n, v in batches.items() if {"buildings", "extra"} & set(v[0]) or any("place" in o for o in v[0]["orgs"])}
    enrich = {n: v for n, v in batches.items() if n not in research}
    say(f"research batches: {', '.join(research) or 'none'}; enrichment batches: {', '.join(enrich) or 'none'}")
    for n, (d, c) in batches.items():
        for x in d.get("changes", []): say(f"{n}: proposed change not applied (add it to decisions.json if wanted): {json.dumps(x, ensure_ascii=False)[:160]}")

    logos = J(R / "logos/logos.json") if (R / "logos/logos.json").exists() else {}
    logos = {i: {a: b for a, b in v.items() if a in ("file", "aspect", "source", "quality") and not (a == "source" and (not b or banned(b)))} for i, v in logos.items() if i not in D["no_logo"]}
    def put_logo(i, logo):
        src = R / "logos/out" / logo["file"]
        if not src.exists(): say(f"{i}: logo plate missing {logo['file']}"); return False
        (P / "public/logos").mkdir(parents=True, exist_ok=True); shutil.copy(src, P / "public/logos" / logo["file"]); return True

    # ---------- 1. organizations found by the research
    def clean_fact(x):
        x = {k: v for k, v in x.items() if k in FACT_KEYS and v not in (None, "")}
        x["asOf"] = when(x["asOf"]); x["scope"] = text(x.get("scope", ""))
        if x.get("scopeLevel") not in ("world", "country", *LOCAL, "system"): x["scopeLevel"] = "world"
        return x
    good_fact = lambda x: x.get("metric") in METRICS and isinstance(x.get("value"), (int, float)) and str(x.get("source", "")).startswith("http") and x.get("asOf") and not banned(x["source"])
    def decided(i, x):
        """Apply "skip_facts" and "scope" to one figure; None means leave it out."""
        key = f"{i}.{x.get('metric')}"
        if key in D["skip_facts"]: out("fact left out by decision", f"{key} left out: {D['skip_facts'][key]}"); return None
        s = D["scope"].get(key)
        return {**x, **(s if isinstance(s, dict) else {"scope": s})} if s else x
    def clean_story(s):
        o = {k: v for k, v in s.items() if k in ("kind", "text", "date", "source") and v}; o["text"] = text(o["text"])
        if "date" in o and not re.fullmatch(r"\d{4}(-\d\d(-\d\d)?)?", str(o["date"])): del o["date"]
        return o

    def apply_checks(i, o, c):
        """Keep only items the check saw and did not reject."""
        verdicts = {k["path"]: k for k in c.get("checks", [])}; res = {}
        for name in ("facts", "people", "stories"):
            res[name] = []
            for n, x in enumerate(o.get(name) or []):
                k = verdicts.get(f"{name}[{n}]")
                if not ok(k): v = k["verdict"] if k else "not checked"; out(f"{name}: {v}", f"{i}: {name}[{n}] dropped, {v}", json.dumps(x, ensure_ascii=False)[:90]); continue
                x = {**x, **{a: b for a, b in (k.get("new") or {}).items() if b is not None}}
                if k["verdict"] == "corrected" and k.get("source") and "source" not in (k.get("new") or {}): x["source"] = k["source"]
                if banned(x.get("source")): out("banned source", f"{i}: {name}[{n}] dropped, banned source"); continue
                bad = sour(x.get("text") if name == "stories" else x.get("scope") if name == "facts" else None)
                if bad: out("bad news", f"{i}: {name}[{n}] dropped, bad news ({bad!r}): {(x.get('text') or x.get('scope'))[:120]}"); continue
                if name == "stories" and not x.get("source"): out("story without a source", f"{i}: stories[{n}] dropped, no source"); continue
                if name == "facts": x["status"] = k["verdict"]
                res[name].append(x)
        k = verdicts.get("founded"); f = o.get("founded"); f = f if isinstance(f, dict) else ({"value": f} if f else None)
        res["founded"] = None
        if f or k:
            if ok(k):
                new = k.get("new") or {}; v = new.get("value", new.get("founded", (f or {}).get("value")))
                res["founded"] = int(str(v)[:4]) if v else None; res["founded_verdict"] = k["verdict"]
            else: out("founding year not confirmed", f"{i}: founded dropped,", k["verdict"] if k else "not checked")
        k = verdicts.get("founders"); f = o.get("founders")
        res["founders"] = None
        if f or k:
            if ok(k):
                x = {**(f if isinstance(f, dict) else {}), **{a: b for a, b in (k.get("new") or {}).items() if b}}
                if k.get("source") and k["verdict"] == "corrected": x["source"] = k["source"]
                who = x.get("names") or x.get("value") or x.get("founders")
                if who and str(x.get("source", "")).startswith("http") and not banned(x["source"]): res["founders"] = {"names": who, "source": x["source"]}
            else: out("founders not confirmed", f"{i}: founders dropped,", k["verdict"] if k else "not checked")
        return res

    CAMPUS = D["campus"]; JOINED = D["joined"]
    joined_of = {o: s for s, j in JOINED.items() for o in j["orgs"]}
    for s, j in JOINED.items():
        for b in j["buildings"]:
            gap = min((BLD[b][2].distance(BLD[a][2]) for a in j["buildings"] if a != b), default=0)
            if gap > 15: sys.exit(f"STOP: {s} buildings are {gap:.0f} m apart; ask before making one site")

    needs, asked = [], {}  # research that named no building: list what stands at the address, a person picks
    def need(i, number, street, lng=0, lat=0):
        out("needs a building", f"LEFT OUT {i}: needs a building (decisions.json \"place\")")
        needs.append((i, f"{number or ''} {street or ''}".strip())); asked[needs[-1][1]] = (lng or 0, lat or 0)

    new_orgs, known, seen, missed = [], [], set(), set()
    for f, (d, c) in research.items():
        ck = {x["id"]: x for x in c.get("orgs", [])}
        for o in d["orgs"]:
            i = o["id"]; k = ck.get(i); o = copy.deepcopy(o)
            exists = orgfile(i).exists()
            def leave(why, msg): missed.add(i); out(why, f"LEFT OUT {i}: {msg}")
            if i in seen: say(f"{i}: listed again in {f}, first one used"); continue
            if i in D["drop_orgs"]: leave("organization dropped by decision", D["drop_orgs"][i]); continue
            if not k: leave("organization not checked", "not checked"); continue
            a = k.get("address", {})
            if not ok(a): leave("address not confirmed", f"address {a.get('verdict')} {k.get('note', '')}"); continue
            pl = o.get("place") or {}
            if storefront(pl.get("role")): leave("shop or restaurant", f"{pl.get('role')} is a storefront, not a workplace for the map"); continue
            if banned(a.get("source") or pl.get("source")): leave("only proof is a banned site", "the only proof of its address is a banned domain"); continue
            joined = joined_of.get(i); chosen = D["place"].get(i)
            if chosen == "campus" and i not in CAMPUS: sys.exit(f"decisions.json: \"place\" says campus for {i}, but \"campus\" has no entry")
            if not (chosen or joined or i in CAMPUS):
                if not o.get("building"): missed.add(i); need(i, pl.get("number"), pl.get("street") or pl.get("address"), pl.get("lng"), pl.get("lat")); continue
                if k.get("building") != "right": leave("building not confirmed", f"building {k.get('building')}. {k.get('note', '')}"); continue
            b = (chosen if chosen and chosen != "campus" else o.get("building") or CAMPUS.get(i, {}).get("landmark") or "")[:8]
            if b not in BLD: leave("building outside the downloaded area", f"building {b!r} is not in the downloaded area"); continue
            seen.add(i); n = a.get("new")
            if n: pl.update({x: v for x, v in (n if isinstance(n, dict) else {"address": n}).items() if v is not None})
            if a.get("source"): pl["source"] = a["source"]
            pl["address"] = short_address(pl["address"], towns)
            v = apply_checks(i, {**o, "founded": None}, k)
            facts = [{**x, "status": "confirmed"} for x in k.get("add") or []]
            facts = [clean_fact(y) for x in v["facts"] + facts if (y := decided(i, x)) and good_fact(y)]
            if exists:  # already on the map: another presence here, and only figures about this place
                known.append({"org": i, "building": b, "role": pl.get("role") or "Office", "address": pl["address"], "source": pl.get("source"), "_type": pl.get("siteType"), "_site": joined or (i if i in CAMPUS else None),
                              "_facts": [x for x in facts if x["scopeLevel"] in LOCAL]})
                continue
            fk = next((x for x in k.get("checks", []) if x["path"] == "founded"), None)
            founded = k.get("founded")
            if fk:
                new = fk.get("new") or {}; founded = (new.get("value") or new.get("founded") or founded or o.get("founded")) if ok(fk) else None
            founded = D["founded"].get(i) or founded
            people = v["people"] + [p for p in k.get("people_add") or [] if p["name"] not in {q["name"] for q in v["people"]} and not banned(p.get("source"))]
            rec = {"id": i, **{x: o[x] for x in ("name", "legalName", "industries", "activity", "parent", "domain") if o.get(x)}}
            for x in k.get("checks", []):  # a corrected name or website counts too
                if x["path"] in ("name", "legalName", "domain") and x["verdict"] == "corrected" and (x.get("new") or {}).get(x["path"]): rec[x["path"]] = x["new"][x["path"]]
            if not isinstance(rec.get("parent"), str) or not orgfile(rec["parent"]).exists(): rec.pop("parent", None)      # an owner that is not on the map belongs in a story
            if i in D["domain"]: rec["domain"] = D["domain"][i]
            if banned(rec.get("domain", "")): del rec["domain"]
            if founded: rec["founded"] = int(str(founded)[:4])
            if i in D["no_leader"]: people = [p for p in people if p.get("group") not in (None, "leader")]
            if i in D["no_founded"]: rec.pop("founded", None)
            if v["founders"] and i not in D["no_founders"]: rec["founders"] = v["founders"]
            rec["facts"] = facts
            rec["people"] = [{**{x: p[x] for x in ("name", "title", "source") if p.get(x)}, "group": p.get("group") if p.get("group") in ("leader", "executive", "board") else "leader"} for p in people]
            rec["stories"] = [clean_story(s) for s in v["stories"]]
            rec["logo"] = logos.get(i); rec["rank"] = 60
            rec["place"] = {**pl, "buildings": JOINED[joined]["buildings"] if joined else [b]}
            if joined: rec["place"]["site"] = joined
            if i in CAMPUS: rec["place"].update(address=CAMPUS[i]["address"], role=CAMPUS[i]["role"], site=i)
            new_orgs.append(rec)

    # ---------- 2. why a building shows no company (prepared now, the names are used for new sites)
    plain_path = T / "plain.json"; old_plain = J(plain_path) if plain_path.exists() else []
    plain = {p["building"][:8]: p for p in old_plain}; touched = collections.Counter(added=0, replaced=0)
    skip_plain = {b for j in JOINED.values() for b in j["buildings"]} | {b for j in CAMPUS.values() for b in j.get("covers", [])} | set(D["keep_plain"])
    def put_plain(i, rec):
        was = plain.get(i)
        if was and {**was, "checked": 0} == {**rec, "checked": 0}: return  # nothing new: keep the old date
        touched["replaced" if was else "added"] += 1; plain[i] = rec
    for f, (d, c) in research.items():
        ck = {x["id"][:8]: x for x in c.get("buildings", [])}
        for b in d.get("buildings", []):
            b = copy.deepcopy(b); i = b["id"][:8]; k = ck.get(i)
            if i in skip_plain: continue
            if i not in BLD: out("building outside the downloaded area", f"{f}: building {i} not in the downloaded area"); continue
            if not k and b["status"] in CHECKED: out("building not checked", f"{f}: building {i} ({b['status']}) not checked"); continue
            k = k or {}
            if k.get("verdict") == "corrected": b.update(k.get("new") or {})
            if k.get("verdict") == "unsupported": b.update(status="unknown", why=UNKNOWN, tenants=[], source="tax-record")
            if k.get("verdict") == "corrected" and k.get("source") and "source" not in (k.get("new") or {}): b["source"] = k["source"]
            s = str(b.get("source") or "")
            if banned(s): say(f"{i}: banned source, set unknown"); s = ""; b.update(status="unknown", why=UNKNOWN)
            tax = not s.startswith("http") or "openstreetmap" in s
            if tax and b["status"] in ("empty", "construction", "planned"): say(f"{i}: no source for {b['status']}, set unknown"); b.update(status="unknown", why=UNKNOWN)
            b["tenants"] = [] if b["status"] == "unknown" else [t for t in b.get("tenants") or [] if not dropped_tenant.search(t) and not banned(t)]
            was = plain.get(i)
            if b["status"] == "unknown":
                if not was: out("building still unknown", f"{i}: unknown, not added"); continue
                if was["reason"] != "unknown": say(f"{i}: new answer is unknown, kept old '{was['reason']}': {was['why']}"); continue
            why = D["why"].get(i) or text(b["why"])
            if sour(why): out("bad news", f"{i}: building note is bad news ({sour(why)!r}), reword it under \"why\" in decisions: {why}")
            if dropped_tenant.search(why): say(f"{i}: why names a dropped tenant: {why}")
            if len(why) > 165: say(f"{i}: why cut from {len(why)}: {why!r} -> {shorten(why)!r}"); why = shorten(why)
            y = b.get("built"); y = y if isinstance(y, int) and 1650 < y < int(TODAY[:4]) + 4 and y not in (1899, 1900) else None  # 1899/1900 are placeholders
            y = y or (was or {}).get("built")
            if tax and not tax_source: sys.exit("tax records need a page to cite: set \"tax_source\" in decisions.json")
            rec = {"building": i, "name": b.get("name") or (was or {}).get("name"), "address": b.get("address") or (was or {}).get("address"), "reason": REASON[b["status"]], "why": why, "built": y,
                   "tenants": b.get("tenants") or [], "source": tax_source if tax else s, "basis": "tax-record" if tax else "researched", "asOf": b.get("asOf"), "checked": TODAY, "height": (was or {}).get("height")}
            put_plain(i, {a: v for a, v in rec.items() if v not in (None, [], "")})

    # ---------- write new organizations through `draft`
    for sid, j in JOINED.items():
        if not (T / f"sites/{sid}.json").exists() and any(joined_of.get(o["id"]) == sid for o in new_orgs):
            s = {"$schema": "../../../schema/site.schema.json", "id": sid, "name": j["name"], "type": j["type"], "address": j["address"], "geometry": {"source": "buildings", "buildings": j["buildings"]}}
            h = {b: round(BLD[b][1] * 3.6, 1) for b in j["buildings"] if low(b)}
            if h: s["geometry"]["heights"] = h; s["notes"] = EST
            W(T / f"sites/{sid}.json", s)
    def campus_site(i, name):
        j = CAMPUS[i]
        if not (T / f"sites/{i}.json").exists():
            W(T / f"sites/{i}.json", {"$schema": "../../../schema/site.schema.json", "id": i, "name": name, "type": j.get("type", "university"), "address": j["address"], "geometry": {"source": "campus", "outlines": j["outlines"], "landmark": j["landmark"]}})
    for o in new_orgs:
        if o["id"] in CAMPUS: campus_site(o["id"], o["name"])
    for x in known:
        if x["org"] in CAMPUS: campus_site(x["org"], J(orgfile(x["org"]))["name"])
    S = sites(); own = owners(S)
    for o in new_orgs:
        pl = o["place"]; b = pl["buildings"][0]
        if b not in own:
            pl["building"] = plain.get(b, {}).get("name") or pl["address"]
            if o["id"] in S: pl["siteId"] = o["id"] + "-" + b[:4]
            if pl.get("siteType") not in TYPES: say(f"{o['id']}: site type {pl.get('siteType')!r} -> office"); pl["siteType"] = "office"
            if low(b): pl["heights"] = {b: round(BLD[b][1] * 3.6, 1)}; pl["notes"] = EST
            own[b] = pl.get("siteId") or o["id"]
        else: pl.pop("building", None)
        if o["logo"] and not put_logo(o["id"], o["logo"]): o["logo"] = None
    if new_orgs:
        tmp = R / "draft.orgs.json"; W(tmp, {"orgs": new_orgs}, 1); say(atlas("draft", tid, str(tmp), "--write").strip())

    # ---------- 3. extra buildings, and organizations already on the map that are also here
    extras = list(known)
    for f, (d, c) in research.items():
        ck = {x.get("i"): x for x in c.get("extra", [])}
        for n, x in enumerate(d.get("extra", [])):
            k = ck.get(n); x = {**x, **((k or {}).get("new") or {})}; x["building"] = (x.get("building") or D["place"].get(x["org"]) or "")[:8]; x.setdefault("role", "Office")
            if not ok(k): v = k["verdict"] if k else "not checked"; out(f"extra building: {v}", f"extra {x['org']} {x['building']}: {v}, left out"); continue
            if not x["building"]: number, _, street = str(x.get("address", "")).split(",")[0].partition(" "); need(x["org"], number, street); continue
            x["source"] = k.get("source") or x.get("source"); x["_note"] = k.get("note", ""); extras.append(x)
    extras += [{**x, "_decided": True} for x in D["add_extra"]]
    attached = []
    def rule(x, o, b, role):
        if storefront(role): out("shop or restaurant", f"extra {o} {b}: {role} is a storefront"); return False
        if f"{o}:{b}" in D["skip_extra"]: out("extra building skipped by decision", f"extra {o} {b}: skipped by hand"); return False
        if not x.get("_decided") and GONE.search(role + " " + x.get("_note", "")): out("not moved in or leaving", f"extra {o} {b}: not moved in or leaving: {role} | {x.get('_note', '')}"); return False
        if not orgfile(o).exists():
            if o not in missed: out("extra building of an unknown organization", f"extra {o} {b}: no such organization")
            return False
        if b not in BLD: out("building outside the downloaded area", f"extra {o} {b}: building not in area"); return False
        return True
    for x in extras:
        o, b = x["org"], x["building"][:8]; key = f"{o}:{b}"; role = D["role"].get(key, x["role"])
        if not rule(x, o, b, role): continue
        r = J(orgfile(o)); S = sites(); own = owners(S); mine = here(r)
        src = next((s for s in (x.get("source"), plain.get(b, {}).get("source")) if str(s).startswith("http") and not banned(s)), None)
        if not src: out("extra building with no source", f"extra {o} {b}: no source, left out"); continue
        site = x.get("_site") or own.get(b)
        if not site:
            near = min(((BLD[b][2].distance(BLD[q[:8]][2]), s) for s in mine if S[s]["geometry"]["source"] == "buildings" for q in S[s]["geometry"]["buildings"] if q[:8] in BLD), default=None)
            if near and near[0] <= 60:
                site = near[1]; s = S[site]; s["geometry"]["buildings"].append(b)
                if low(b): s["geometry"].setdefault("heights", {})[b] = round(BLD[b][1] * 3.6, 1); s["notes"] = s.get("notes") or EST
                W(T / f"sites/{site}.json", s); say(f"extra {o} {b}: added to site {site} ({near[0]:.0f} m)")
            else:
                h = D["site"].get(key, {}); addr = x.get("address") or plain.get(b, {}).get("address")
                if not addr: out("extra building with no address", f"extra {o} {b}: no address, left out"); continue
                name = h.get("name") or plain.get(b, {}).get("name") or addr.split(",")[0]
                ty = h.get("type") or (x.get("_type") if x.get("_type") in TYPES else None) or next((t for rx, t in KIND if re.search(rx, role, re.I)), "office")
                site = h.get("id") or re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
                if site in S: site += "-" + b[:4]
                s = {"$schema": "../../../schema/site.schema.json", "id": site, "name": name, "type": ty, "address": addr, "geometry": {"source": "buildings", "buildings": [b]}}
                if low(b): s["geometry"]["heights"] = {b: round(BLD[b][1] * 3.6, 1)}; s["notes"] = EST
                W(T / f"sites/{site}.json", s); say(f"extra {o} {b}: new site {site} '{name}' [{ty}] ({role})")
        elif site not in mine: say(f"extra {o} {b}: joins existing site {site} ({role})")
        if site in mine: continue
        r["presences"].append({"site": f"{tid}:{site}", "role": role, "status": "open", "rank": 70 + len(r["presences"]) if mine else 60, "source": src}); W(orgfile(o), r); attached.append(f"{o}->{site}")

    found = {}
    if needs and (T / "cache/address.parquet").exists():
        sys.path.insert(0, str(A)); from atlas import locate
        found = locate(tid, list(asked), hints=asked)
    def nearby(at):  # many countries have no open address points, so fall back on the position research gave
        if not at or not at[0]: return []
        from shapely.geometry import Point
        p = XY(Point(*at)); near = sorted((g.distance(p), b) for b, (h, f, g) in BLD.items() if g.area > 60 and g.distance(p) < 80)[:4]
        return [f"      {b}  {BLD[b][0] or '?'} m, {BLD[b][1] or '?'} floors, {BLD[b][2].area:.0f} m2, {d:.0f} m from the given position" for d, b in near]
    candidates = []
    for i, q in needs:
        candidates.append(f"  {i}: {q or 'no street address'}")
        candidates += [f"      {b}  {n or ''}  {h or '?'} m, {f or '?'} floors, {m2} m2, {d} m away" for b, n, h, f, m2, d, *_ in found.get(q, [])] or nearby(asked.get(q)) or ["      nothing at that address; try atlas.py find or near"]

    # ---------- 4. new figures, people and stories
    tally = dict(founded=0, founders=0, facts=0, people=0, stories=0)
    local = lambda q: q.get("scopeLevel") in LOCAL
    def add_fact(r, x):
        """One local and one overall figure per metric is all the app shows; local ones count per territory."""
        i = r["id"]
        same = [q for q in r["facts"] if q["metric"] == x["metric"] and local(q) == local(x) and (not local(x) or q.get("place", tid).split(":")[0] == tid)]
        if same:
            if not any(q["value"] == x["value"] for q in same): out("a figure is already there", f"{i}: already has {x['metric']}, new {x['value']} not added")
            return
        if local(x): first = next(iter(here(r)), None); x["place"] = f"{tid}:{first}" if x["scopeLevel"] == "site" and first else tid
        x["checked"] = TODAY; r["facts"].append(x); tally["facts"] += 1
    for x in known:  # figures about this place, for organizations that were already on the map
        if not orgfile(x["org"]).exists(): continue
        r = J(orgfile(x["org"]))
        if not here(r): continue
        was = copy.deepcopy(r)
        for f in x["_facts"]: add_fact(r, dict(f))
        if r != was: W(orgfile(x["org"]), r)

    def order(r, field="founded"):  # put "founded" and "founders" where the other records have it
        keys = ["$schema", "id", "name", "legalName", "industries", "activity", "parent", "domain", "founded", "founders", "identifiers", "logo", "presences", "facts", "people", "stories"]
        old = [k for k in r if k != field]; at = next((n for n, k in enumerate(old) if k in keys and keys.index(k) > keys.index(field)), len(old))
        old.insert(at, field); return {k: r[k] for k in old}
    for f, (d, c) in enrich.items():
        ck = {x["id"]: x for x in c.get("orgs", [])}
        for o in d["orgs"]:
            i = o["id"]
            if not orgfile(i).exists(): out("enrichment of an unknown organization", f"enrich {i}: no such organization"); continue
            if i not in ck: out("organization not checked", f"enrich {i}: not checked"); continue
            r = J(orgfile(i)); was = copy.deepcopy(r); v = apply_checks(i, o, ck[i])
            y = None if i in D["no_founded"] else D["founded"].get(i) or v["founded"]
            if y and r.get("founded") != y:
                if "founded" not in r: r["founded"] = y; r = order(r); tally["founded"] += 1
                elif v.get("founded_verdict") == "corrected" or i in D["founded"]: r["founded"] = y; tally["founded"] += 1
                else: say(f"{i}: founded {y} differs from existing {r['founded']}, kept existing")
            if v["founders"] and "founders" not in r and i not in D["no_founders"]:
                r["founders"] = v["founders"]; r = order(r, "founders"); tally["founders"] += 1
            for x in v["facts"]:
                x = decided(i, x)
                if not x: continue
                if not good_fact(x): out("figure not usable", f"{i}: fact not usable {x.get('metric')} asOf={x.get('asOf')!r}"); continue
                add_fact(r, clean_fact(x))
            for p in v["people"]:
                g = p.get("group") if p.get("group") in ("leader", "executive", "board") else "leader"
                if any(q["name"] == p["name"] for q in r["people"]): continue
                if g == "leader" and (i in D["no_leader"] or any(q["group"] == "leader" for q in r["people"])): out("leader already there", f"{i}: LEADER CONFLICT, {p['name']} not added"); continue
                r["people"].append({"name": p["name"], "title": p["title"], "group": g, **({"source": p["source"]} if p.get("source") else {}), "checked": TODAY}); tally["people"] += 1
            for s in v["stories"]:
                s = clean_story(s)
                if any(t in s["text"] for t in D["drop_stories"].get(i, [])): out("story dropped by decision", f"{i}: story left out: {s['text'][:80]}"); continue
                have = r.setdefault("stories", [])
                if any(q["text"] == s["text"] for q in have): continue
                if any(s.get("source") and q.get("source") == s["source"] and q["kind"] == s["kind"] for q in have): out("story from a source already used", f"{i}: has a {s['kind']} from the same source, not added: {s['text'][:80]}"); continue
                have.append(s); tally["stories"] += 1
            if r != was: W(orgfile(i), r)

    for i in sorted({*D["patch_people"], *D["add_stories"]}):
        if not orgfile(i).exists(): say(f"decisions: no organization {i}"); continue
        r = J(orgfile(i)); was = copy.deepcopy(r)
        for patch in D["patch_people"].get(i, []):
            for p in r["people"]:
                if p["group"] == "leader" and patch["match"] in p["name"]: p.update({k: v for k, v in patch.items() if k != "match"})
        for new in D["add_stories"].get(i, []):
            s = clean_story(new); have = r.setdefault("stories", [])
            at = next((n for n, q in enumerate(have) if q["text"] == s["text"] or new.get("replace") and q["kind"] == s["kind"] and new["replace"] in q["text"]), None)
            if at is None: have.append(s)
            else: have[at] = s
        if r != was: W(orgfile(i), r)

    # ---------- 5. logos on organizations already on the map
    logo_set = 0
    for i, logo in logos.items():
        if not orgfile(i).exists() or i in D["drop_orgs"]: continue
        r = J(orgfile(i)); cur = r.get("logo")
        if cur and cur.get("quality") != "placeholder": continue
        if logo.get("quality") == "placeholder" or not put_logo(i, logo): continue
        keys = list(r)
        if "logo" not in r: keys.insert(keys.index("presences"), "logo")
        r["logo"] = logo; W(orgfile(i), {k: r[k] for k in keys}); logo_set += 1

    # ---------- plain.json, plus homes known from tax records
    if (R / "homes.json").exists():
        own = owners(sites())
        for h in tidy(J(R / "homes.json")):
            i = h["building"][:8]
            if i in plain or i in own or i in skip_plain: continue
            if i not in BLD or banned(h.get("source")): out("home record not usable", f"homes: {i} not in the area or from a banned source"); continue
            touched["added"] += 1; plain[i] = h
    merged = list(plain.values())
    if merged != old_plain or not plain_path.exists():
        lines = plain_path.read_text().split("\n") if plain_path.exists() else []
        W(plain_path, merged, len(lines[1]) - len(lines[1].lstrip()) if len(lines) > 1 else 1)

    # ---------- 6. connections
    CONN = A / "connections"; prefix = f"{tid}-{round_name}-"
    def key(l): return (l["type"], *sorted((l["from"], l["to"])), *([l.get("label")] if l["type"] == "people" else []))
    on_map = set()  # links that other rounds already carry; the older one stays
    for cf in CONN.glob("*.check.json"):
        rf = CONN / (cf.name[:-11] + ".json")
        if cf.name.startswith(prefix) or not rf.exists(): continue
        checks = {c["i"]: c for c in J(cf)}
        for n, l in enumerate(J(rf)["links"]):
            c = checks.get(n)
            if c and c["verdict"] != "unsupported": on_map.add(key({**l, **(c.get("new") or {})}))
    nlinks = 0
    for name, (d, c) in [*research.items(), *enrich.items()]:
        links = copy.deepcopy(d.get("links", [])); checks = copy.deepcopy([x for x in c.get("links", []) if x.get("i") is not None])
        for x in c.get("links_add") or []:
            x = {a: b for a, b in x.items() if a != "i"}
            checks.append({"i": len(links), "from": x["from"], "to": x["to"], "verdict": "confirmed", "source": x.get("source"), "how": x.get("how")}); links.append(x)
        if not links: continue
        target = CONN / f"{prefix}{name}.json"; ctarget = CONN / f"{prefix}{name}.check.json"
        old = J(target) if target.exists() else {}
        ours = {key({**l, **(c2.get("new") or {})}) for l, c2 in zip(old.get("links", []), J(ctarget) if ctarget.exists() else [])}
        keep_l, keep_c = [], []; by = {x["i"]: x for x in checks}
        for n, l in enumerate(links):
            k = by.get(n)
            if not k: out("connection not checked", f"link not checked: {l['from']}->{l['to']}"); continue
            if (k["from"], k["to"]) == (l["to"], l["from"]) and k["verdict"] == "corrected":
                k["new"] = {**(k.get("new") or {}), "from": k["from"], "to": k["to"]}; k["from"], k["to"] = l["from"], l["to"]
            new = k.get("new") or {}; k["new"] = new; m = {**l, **new}
            if banned(f"{l.get('source')} {k.get('source')} {m.get('source')}") or any(e in D["drop_orgs"] or e in missed for e in (m["from"], m["to"]) if not orgfile(e).exists()):
                out("connection to a dropped organization or banned source", f"link dropped: {m['from']}->{m['to']}"); continue
            if [l["from"], l["to"]] in D["drop_links"]: out("connection dropped by decision", f"link dropped by hand: {l['from']}->{l['to']}"); k["verdict"] = "unsupported"
            if k["verdict"] != "unsupported":
                pair = f"{l['from']}:{l['to']}"
                if "year" in l: y = l.pop("year"); l["since"] = str(y) if y else None
                if not m.get("label"): l["label"] = D["link_labels"].get(pair) or TYPE_LABEL.get(l["type"], l["type"])
                l.setdefault("since", None); l.setdefault("until", None); l.setdefault("current", True)
                new.update(D["patch_links"].get(pair, {}))
                if k["verdict"] == "ended" or m.get("until"):
                    new["current"] = False
                    if not m.get("until"): say(f"ended link without a year: {l['from']}->{l['to']}")
                detail = new.get("detail", l["detail"])
                if text(detail) != detail: new["detail"] = text(detail)
                mine = key({**l, **new})
                if mine in on_map and mine not in ours: out("connection already on the map", f"link already on the map: {l['from']}->{l['to']} ({l['type']})"); continue
            else: out("connection unsupported", f"link unsupported: {l['from']}->{l['to']}")
            l["detail"] = text(l["detail"]); k["i"] = len(keep_l); keep_l.append(l); keep_c.append(k)
        if not keep_l and not d.get("hubs") and not old: continue
        body = {"checked": TODAY, "hubs": d.get("hubs", []), "links": keep_l}
        if old and {**old, "checked": 0} == {**body, "checked": 0}: body["checked"] = old.get("checked", TODAY)
        W(target, body, 1); W(ctarget, keep_c, 1)
        nlinks += sum(k["verdict"] != "unsupported" for k in keep_c)

    # ---------- check, rebuild what the app loads, and make sure nothing banned got in
    for step in (("check",), ("shapes", tid), ("compile",)): say(f"--- {step[0]}:", "\n".join(atlas(*step).strip().split("\n")[-3:]))
    r = subprocess.run(["sh", "atlas/connections/rebuild.sh"], cwd=P, stdin=subprocess.DEVNULL, capture_output=True, text=True)
    if r.returncode: sys.exit("FAILED rebuild.sh (the project was not changed)\n" + r.stderr[-3000:])
    say("--- rebuild:", r.stdout.strip()); say("--- coverage:\n" + atlas("coverage", tid)[-3000:])
    looked = [A / "orgs", CONN, T / "sites", T / "plain.json", P / "src/connections", P / "public/atlas"]
    bad = [str(p.relative_to(P)) for d in looked for p in ([d] if d.is_file() else d.rglob("*.json")) if banned(p.read_text())]
    if bad: sys.exit(f"FAILED (the project was not changed): banned domain found in {bad}")

    after = counts()
    report = [f"{tid} / {round_name}", *[f"  {k:24} {before[k]:5} -> {after[k]}" for k in before],
              f"new organizations {len(new_orgs)}, already on the map and found here {len(known)}, extra buildings attached {len(attached)}, connections kept {nlinks}",
              f"added to records: {tally}, logos on older records {logo_set}, plain buildings {dict(touched)}",
              "left out, by reason:", *[f"  {n:4}  {why}" for why, n in left.most_common()],
              *(["needs a building (add to \"place\" in decisions.json):", *candidates] if needs else [])]
    return "\n".join(report), notes

def main():
    args = [a for a in sys.argv[1:] if a != "--write"]; write = "--write" in sys.argv[1:]
    if len(args) != 2 or any(a.startswith("-") for a in args): sys.exit(__doc__)
    tid, name = args[0], pathlib.Path(args[1]).name
    if not (HERE / "atlas/drafts" / name).is_dir(): sys.exit(f"no folder atlas/drafts/{name}")
    with tempfile.TemporaryDirectory() as tmp:
        P = pathlib.Path(tmp).resolve() / "prototype"
        for d in COPIED:
            if (HERE / d).exists(): shutil.copytree(HERE / d, P / d, ignore=shutil.ignore_patterns("__pycache__", "node_modules"))
        start = snapshot(P)
        report, notes = run(P, tid, name)
        log = "\n".join([report, "", *notes]) + "\n"
        if write:  # copy back only what the run changed
            end = snapshot(P)
            for f, h in end.items():
                if start.get(f) != h: (HERE / f).parent.mkdir(parents=True, exist_ok=True); shutil.copy(P / f, HERE / f)
            for f in start.keys() - end.keys(): (HERE / f).unlink(missing_ok=True)
            where = HERE / "atlas/drafts" / name / "import.log"
        else: where = pathlib.Path(tempfile.gettempdir()) / f"import-{tid}-{name}.log"
        where.write_text(log)
    print(report); print(f"{'saved' if write else 'DRY RUN, nothing changed (add --write to save)'}; log: {where}")
    if write: print(f"next: uv run atlas/learn.py review {tid} {name}")

if __name__ == "__main__": main()
