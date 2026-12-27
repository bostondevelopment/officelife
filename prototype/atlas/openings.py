"""Count open jobs on each organization's own job board. Run from the prototype folder:

  uv run atlas/openings.py CITY [--out atlas/drafts/CITY-jobs/openings.json] [--all]

Finds the board linked from the organization's own site and asks its public listing for a count: Greenhouse, Lever,
Ashby, SmartRecruiters and Workday. Where the board gives locations, jobs in the city's towns are counted too.
atlas/orgs is never written: read the printed list (is each board this organization's, not a parent's?), then give
import_round.py the batch. Organizations on other systems are listed so their own careers page can be read by hand.
"""
import datetime, json, pathlib, re, sys, concurrent.futures as pool, urllib.parse, urllib.request

ROOT = pathlib.Path(__file__).resolve().parent; TODAY = datetime.date.today()
AGENT = "research-client/1.0"; ASOF = f"{TODAY.day} {TODAY:%B %Y}"

def get(url, data=None):
    req = urllib.request.Request(url, json.dumps(data).encode() if data is not None else None, {"User-Agent": AGENT, "Content-Type": "application/json", "Accept": "*/*"})
    try:
        with urllib.request.urlopen(req, timeout=20) as r: return r.geturl(), r.read(3_000_000).decode("utf-8", "replace")
    except Exception: return None, ""

BOARDS = [  # (name, pattern in a page or address)
    ("greenhouse", r"(?:boards|job-boards)(?:-api)?\.greenhouse\.io/(?:v1/boards/|embed/job_board(?:/js)?\?for=)?([A-Za-z0-9_]+)"),
    ("lever", r"jobs\.lever\.co/([A-Za-z0-9_-]+)"),
    ("ashby", r"jobs\.ashbyhq\.com/([A-Za-z0-9_.%-]+)"),
    ("smartrecruiters", r"(?:jobs|careers)\.smartrecruiters\.com/([A-Za-z0-9_-]+)"),
    ("workday", r"https://([a-z0-9_-]+)\.(wd\d+)\.myworkdayjobs\.com/(?:wday/cxs/[a-z0-9_-]+/)?(?:[a-z]{2}-[A-Z]{2}/)?([A-Za-z0-9_-]+)"),
    ("other", r"https://[A-Za-z0-9.-]*(?:icims\.com|paylocity\.com|ultipro\.com|ukg\.net|workforcenow\.adp\.com|paycomonline\.net|taleo\.net|oraclecloud\.com|successfactors\.com|applytojob\.com|bamboohr\.com|breezy\.hr|jobvite\.com|avature\.net|phenompeople\.com|schoolspring\.com|governmentjobs\.com)[^\s\"'<>]*"),
]

def find(domain):
    """The first board linked from the site's front page, its usual careers addresses, or a careers link on them."""
    base = f"https://{domain}" if "//" not in domain else domain
    queue = [base, base + "/careers", base + "/jobs", base + "/about/careers", base + "/company/careers", base + "/careers/"]
    seen, other = set(), None
    for url in queue:
        if url in seen or len(seen) > 10: continue
        seen.add(url); final, page = get(url)
        if not final: continue
        text = final + " " + page.replace("\\/", "/")
        for name, pattern in BOARDS:
            m = re.search(pattern, text)
            if not m: continue
            if name == "other": other = other or m.group(0)
            elif m.group(1) not in ("embed", "v1", "wday"): return name, m.groups()
        for href in re.findall(r"href=[\"']([^\"'#]+)", page):
            if re.search(r"career|job|employment|join-us|work-with", href, re.I) and len(queue) < 14: queue.append(urllib.parse.urljoin(final, href))
    return ("other", (other,)) if other else (None, ())

def count(name, g, towns):
    """(all open jobs, those in our towns or None, the address asked)"""
    here = lambda places: sum(any(t in str(p).lower() for t in towns) for p in places)
    if name == "workday":
        tenant, host, site = g; url = f"https://{tenant}.{host}.myworkdayjobs.com/wday/cxs/{tenant}/{site}/jobs"
        d = json.loads(get(url, {"appliedFacets": {}, "limit": 20, "offset": 0, "searchText": ""})[1]); return d["total"], None, url
    slug = g[0]
    url = {"greenhouse": f"https://boards-api.greenhouse.io/v1/boards/{slug}/jobs", "lever": f"https://api.lever.co/v0/postings/{slug}?mode=json",
           "ashby": f"https://api.ashbyhq.com/posting-api/job-board/{slug}", "smartrecruiters": f"https://api.smartrecruiters.com/v1/companies/{slug}/postings?limit=100"}[name]
    d = json.loads(get(url)[1])
    if name == "greenhouse": return len(d["jobs"]), here(j["location"]["name"] for j in d["jobs"]), url
    if name == "lever": return len(d), here(j.get("categories", {}).get("location") for j in d), url
    if name == "ashby": return len(d["jobs"]), here(j.get("location") for j in d["jobs"]), url
    return d["totalFound"], here(j.get("location", {}).get("city") for j in d["content"]) if d["totalFound"] <= 100 else None, url

def main():
    a = sys.argv[1:]; city = a[0]
    out = pathlib.Path(a[a.index("--out") + 1]) if "--out" in a else ROOT / "drafts" / f"{city}-jobs" / "openings.json"
    shown = json.loads((ROOT.parent / "public/atlas" / city / "orgs.json").read_text()); shown = shown.get("orgs", shown) if isinstance(shown, dict) else shown
    ids = [o["id"] for o in (shown.values() if isinstance(shown, dict) else shown)]
    sites = [json.loads(f.read_text()) for f in (ROOT / "territories" / city / "sites").glob("*.json")]
    towns = {city.lower()} | {m.group(1).lower() for s in sites if (m := re.search(r",\s*([A-Z][A-Za-z ]+?)(?:,|\s+MA\b|$)", s.get("address", "")))}
    orgs = {i: json.loads((ROOT / "orgs" / f"{i}.json").read_text()) for i in ids}
    todo = [i for i in ids if "--all" in a or not any(f["metric"] == "openings" for f in orgs[i].get("facts", []))]
    def one(i):
        o = orgs[i]
        if not o.get("domain"): return i, None, "no website on record"
        name, g = find(o["domain"])
        if name in (None, "other"): return i, None, g[0] if g else "no job board found"
        try: n, local, url = count(name, g, towns)
        except Exception as e: return i, None, f"{name} board would not answer ({type(e).__name__})"
        fact = lambda v, scope, level: {"metric": "openings", "value": v, "scope": scope, "scopeLevel": level, "asOf": ASOF, "source": url, "checked": str(TODAY), "status": "confirmed"}
        facts = [fact(n, "all locations", "world")] + ([fact(local, "in " + city.title() + " and next door", "territory")] if local else [])
        return i, facts, url
    with pool.ThreadPoolExecutor(8) as p: got = list(p.map(one, todo))
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps({"orgs": [{"id": i, "facts": f} for i, f, _ in got if f]}, indent=1) + "\n")
    print(f"{len(todo)} without a count; {sum(1 for _, f, _ in got if f)} counted -> {out}; towns matched: {sorted(towns)}")
    for i, f, note in got: print(f"  {i:24} {' / '.join(str(x['value']) for x in f) if f else '-':>10}  {note}")

if __name__ == "__main__": main()
