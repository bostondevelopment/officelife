"""Fill missing founding years, founders, revenue and employees from bulk public sources. Run from the prototype folder:

  uv run atlas/figures.py [--out atlas/drafts/boston-9/figures.json] [--fresh]

Only gaps are filled, nothing confirmed is replaced, and atlas/orgs is never written: the batch goes to the fact-check
and then atlas/import_round.py. Answers are cached in atlas/cache/figures (--fresh asks again).
  Wikidata (matched by website AND name): founding year, founders, CIK, EIN. Never money or headcount.
  data.sec.gov (CIK from Wikidata, or an exact Massachusetts filer name in XBRL frames): latest annual revenue.
  ProPublica Nonprofit Explorer (EIN, or one exact name match in Massachusetts): Form 990 total revenue.
Employee counts are not here: 10-K text lives on www.sec.gov, which refuses a client with no contact address,
and the Form 990 API has no employee field.
"""
import collections, datetime, glob, hashlib, json, pathlib, re, sys, time, urllib.error, urllib.parse, urllib.request

ROOT = pathlib.Path(__file__).resolve().parent; CACHE = ROOT / "cache/figures"
AGENT = "research-client/1.0"; TODAY = datetime.date.today(); FRESH = "--fresh" in sys.argv
REFUSED = collections.Counter()
PARTIAL = {"mgb"}  # their own Form 990 covers the parent company only, not the system

def get(url, data=None, pause=0.15):
    """JSON from a public API, cached. A refusal is counted and left alone."""
    f = CACHE / (hashlib.sha1((url + (data or "")).encode()).hexdigest() + ".json")
    if f.exists() and not FRESH: return json.loads(f.read_text())
    host = urllib.parse.urlparse(url).hostname
    if REFUSED[host] >= 3: return None
    time.sleep(pause)
    req = urllib.request.Request(url, data.encode() if data else None, {"User-Agent": AGENT, "Accept": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=90) as r: d = json.load(r)
    except urllib.error.HTTPError as e:
        if e.code in (403, 429): REFUSED[host] += 1; print(f"refused {e.code}: {url[:90]}"); return None
        if e.code != 404: print(f"failed {e.code}: {url[:90]}"); return None
        d = {}
    except Exception as e: print(f"failed: {url[:90]} {e}"); return None
    f.write_text(json.dumps(d)); return d

SUFFIX = {"inc", "incorporated", "corp", "corporation", "co", "company", "llc", "ltd", "limited", "plc", "lp", "llp", "the", "holdings", "group", "pbc", "sa", "ag", "nv", "se"}
def key(name):
    """A name without punctuation, state tags and legal endings, for exact matching."""
    words = re.sub(r"/[a-z]{2,3}/?$", "", (name or "").lower().strip()).replace("&", " and ").replace("'", "")
    return "".join(w for w in re.findall(r"[a-z0-9]+", words) if w not in SUFFIX)
names = lambda o: {k for k in (key(o["name"]), key(o.get("legalName"))) if k}
host = lambda u: re.sub(r"^www\d?\.", "", (urllib.parse.urlparse(u if "//" in u else "//" + u).hostname or "").lower())

# ---------- Wikidata
def sparql(q):
    d = get("https://query.wikidata.org/sparql", urllib.parse.urlencode({"query": q, "format": "json"}), 1.5)
    return d["results"]["bindings"] if d else []

def wikidata(orgs):
    """{org id: item} where exactly one item has both this website and this name."""
    domains = sorted({host(o["domain"]) for o in orgs if o.get("domain")}); site = collections.defaultdict(set)
    for n in range(0, len(domains), 80):
        urls = " ".join(f"<{s}://{w}{d}{end}>" for d in domains[n:n + 80] for s in ("https", "http") for w in ("www.", "") for end in ("/", ""))
        for r in sparql(f"SELECT ?i ?u WHERE {{ VALUES ?u {{ {urls} }} ?i wdt:P856 ?u }}"): site[host(r["u"]["value"])].add(r["i"]["value"].rsplit("/", 1)[1])
    qids = sorted({q for s in site.values() for q in s}); items = {q: collections.defaultdict(set) for q in qids}
    for n in range(0, len(qids), 150):
        values = " ".join("wd:" + q for q in qids[n:n + 150])
        for r in sparql(f"""SELECT ?i ?k ?v WHERE {{ VALUES ?i {{ {values} }}
          {{ ?i rdfs:label|skos:altLabel ?v . FILTER(lang(?v) = "en" || lang(?v) = "mul") BIND("name" AS ?k) }}
          UNION {{ ?i p:P571 ?s . ?s a wikibase:BestRank ; psv:P571 [ wikibase:timeValue ?t ; wikibase:timePrecision ?p ] . FILTER(?p >= 9) BIND(STR(YEAR(?t)) AS ?v) BIND("year" AS ?k) }}
          UNION {{ ?i wdt:P112 ?f . ?f rdfs:label ?v . FILTER(lang(?v) = "en" || lang(?v) = "mul") BIND("founder" AS ?k) }}
          UNION {{ ?i wdt:P5531 ?v BIND("cik" AS ?k) }} UNION {{ ?i wdt:P1297 ?v BIND("ein" AS ?k) }} }}"""):
            items[r["i"]["value"].rsplit("/", 1)[1]][r["k"]["value"]].add(r["v"]["value"])
    out = {}
    for o in orgs:
        hits = [q for q in site.get(host(o.get("domain") or ""), ()) if names(o) & {key(x) for x in items[q]["name"]}]
        if len(hits) == 1: out[o["id"]] = {"qid": hits[0], **items[hits[0]]}
    return out

# ---------- SEC
REVENUE = ("Revenues", "RevenueFromContractWithCustomerExcludingAssessedTax", "RevenueFromContractWithCustomerIncludingAssessedTax", "RevenuesNetOfInterestExpense")
def filers():
    """{name key: CIK} for Massachusetts companies that reported revenue lately (XBRL frames)."""
    out = collections.defaultdict(set)
    for tag in REVENUE[:2]:
        for year in (TODAY.year - 1, TODAY.year - 2):
            for x in (get(f"https://data.sec.gov/api/xbrl/frames/us-gaap/{tag}/USD/CY{year}.json") or {}).get("data", []):
                if x.get("loc") == "US-MA": out[key(x["entityName"])].add(int(x["cik"]))
    return {k: next(iter(v)) for k, v in out.items() if len(v) == 1}

def sec_revenue(o, cik):
    who = get(f"https://data.sec.gov/submissions/CIK{cik:010}.json")
    if not who or not names(o) & {key(who.get("name")), *(key(x["name"]) for x in who.get("formerNames", []))}: return None  # the filer is a parent or another company
    gaap = (get(f"https://data.sec.gov/api/xbrl/companyfacts/CIK{cik:010}.json") or {}).get("facts", {}).get("us-gaap", {})
    days = lambda x: (datetime.date.fromisoformat(x["end"]) - datetime.date.fromisoformat(x["start"])).days
    rows = [x for t in REVENUE for x in gaap.get(t, {}).get("units", {}).get("USD", []) if x.get("form") in ("10-K", "10-K/A") and "start" in x and 350 <= days(x) <= 380]
    if not rows: return None
    end = max(x["end"] for x in rows); x = max((x for x in rows if x["end"] == end), key=lambda x: x["val"])
    if end < f"{TODAY.year - 2}" or x["val"] < 1e6: return None
    acc = x["accn"]
    return money(x["val"], f"whole company, year ended {end}", end, f"https://www.sec.gov/Archives/edgar/data/{cik}/{acc.replace('-', '')}/{acc}-index.htm")

money = lambda value, scope, end, source: {"metric": "revenue", "value": value, "approx": False, "scope": scope, "scopeLevel": "world", "asOf": end[:7], "source": source, "how": "structured data"}

# ---------- Form 990
API = "https://projects.propublica.org/nonprofits/api/v2"
def nonprofit_revenue(o, ein):
    if not ein:
        found = {}
        for n in [x for x in (o.get("legalName"), o["name"]) if x]:
            d = get(f"{API}/search.json?" + urllib.parse.urlencode({"q": n, "state[id]": "MA"}), pause=0.4) or {}
            found |= {x["ein"]: x for x in d.get("organizations", []) if x.get("state") == "MA" and key(x.get("name")) in names(o)}
        if len(found) != 1: return None
        ein = next(iter(found))
    d = get(f"{API}/organizations/{int(ein)}.json", pause=0.4) or {}
    if (d.get("organization") or {}).get("state") != "MA": return None
    rows = [x for x in d.get("filings_with_data", []) if x.get("totrevenue") and x["tax_prd_yr"] >= TODAY.year - 3]
    if not rows: return None
    x = max(rows, key=lambda x: x["tax_prd"]); end = f"{str(x['tax_prd'])[:4]}-{str(x['tax_prd'])[4:6]}"
    if x["totrevenue"] < 1e6: return None
    return money(x["totrevenue"], "whole organization, from its tax return", end, f"https://projects.propublica.org/nonprofits/organizations/{int(ein)}")

def main():
    CACHE.mkdir(parents=True, exist_ok=True)
    out = pathlib.Path(sys.argv[sys.argv.index("--out") + 1]) if "--out" in sys.argv else ROOT / "drafts/boston-9/figures.json"
    orgs = [json.loads(pathlib.Path(f).read_text()) for f in sorted(glob.glob(str(ROOT / "orgs/*.json")))]
    wd = wikidata(orgs); print(f"Wikidata matched {len(wd)} of {len(orgs)}")

    both = [(o["id"], o["founded"], {int(y) for y in wd[o["id"]]["year"]}) for o in orgs if o.get("founded") and wd.get(o["id"], {}).get("year")]
    same = sum(y in w for _, y, w in both); near = sum(any(abs(y - v) <= 1 for v in w) for _, y, w in both)
    print(f"founding year agreement: {same} of {len(both)} exact ({same / max(1, len(both)):.0%}), {near / max(1, len(both)):.0%} within a year")

    mass = filers(); batch = []; tally = collections.Counter()
    for o in orgs:
        w = wd.get(o["id"], {}); item = {"id": o["id"]}; have = {f["metric"] for f in o["facts"]}
        cite = {"source": f"https://www.wikidata.org/wiki/{w.get('qid')}", "how": "structured data"}
        years = {int(y) for y in w.get("year", ())}
        if not o.get("founded") and len(years) == 1 and 1600 < min(years) <= TODAY.year: item["founded"] = {"value": min(years), **cite}; tally["founded"] += 1
        people = sorted(x for x in w.get("founder", ()) if not re.fullmatch(r"Q\d+", x))
        if not o.get("founders") and 0 < len(people) <= 8: item["founders"] = {"value": people, **cite}; tally["founders"] += 1
        if not have & {"revenue", "operating-revenue"}:
            ids = o.get("identifiers", {}); fact = None
            ciks = {int(x) for x in [ids.get("cik"), *w.get("cik", ())] if x} or {mass[k] for k in names(o) if k in mass}
            if len(ciks) == 1 and not o.get("parent"): fact = sec_revenue(o, ciks.pop())
            if fact: tally["revenue from SEC"] += 1
            else:
                ein = ids.get("ein") or next(iter(w.get("ein", ())), None)
                likely = set(o["industries"]) & {"education", "health", "venue", "hub", "media"} or str(o.get("domain", "")).endswith((".org", ".edu"))
                if o["id"] not in PARTIAL and (ein or likely):
                    fact = nonprofit_revenue(o, str(ein).replace("-", "") if ein else None)
                    if fact: tally["revenue from Form 990"] += 1
            if fact: item["facts"] = [fact]
        if len(item) > 1: batch.append(item)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps({"orgs": batch, "links": [], "hubs": [], "changes": []}, ensure_ascii=False, indent=1) + "\n")
    print(f"{len(batch)} organizations in {out}: {dict(tally)}; refused: {dict(REFUSED)}")

if __name__ == "__main__": main()
