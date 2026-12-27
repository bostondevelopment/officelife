"""Find missing leaders, executives and board members on each organization's own website. Run from the prototype folder:

  uv run atlas/leaders.py [--out atlas/drafts/boston-9b/people.json] [--only id,id] [--fresh]

Only groups a record lacks are filled, nothing is replaced, and atlas/orgs is never written: the batch goes to the
fact-check and then atlas/import_round.py. Only a name standing next to a recognised title on a leadership, team or
board page counts. A site that refuses is left alone. Pages are cached in atlas/cache/leaders (--fresh asks again).
"""
import collections, concurrent.futures as pool, hashlib, html.parser, json, pathlib, re, sys, urllib.error, urllib.parse, urllib.request

ROOT = pathlib.Path(__file__).resolve().parent; CACHE = ROOT / "cache/leaders"
AGENT = "research-client/1.0"; FRESH = "--fresh" in sys.argv
LIMIT = {"leader": 1, "executive": 6, "board": 10}
SKIP_DOMAINS = {"boston.gov", "mass.gov", "cambridgema.gov", "newtonma.gov", "waltham.ma.us", "somervillema.gov", "brooklinema.gov"}
# seen in review: the domain is a parent's or a wider group's, so its page would name the wrong people
PARENT_PAGE = {"fresenius", "mandarinoriental", "shrinersboston", "qinetiqus", "bbn", "wbztv", "tobinvassall", "constellation", "epa", "lasellvillage", "siemensevr", "sappi", "sobi", "kpmg", "underscore", "bc", "schechter"}
# seen in review: a day job, a portfolio company, a committee or a repeat
NOT_THEM = {"agenus": ["Jennifer Buell"], "advisor360": ["Bob Davis"], "berklee": ["David Gross", "Thomas M. Hagerty", "Peter Labbat", "Jim Pallotta", "Jeff Patterson", "Tarik Ward"], "bostonballet": ["Helen Buki"], "emmanuel": ["Thomas J. Hynes"],
            "elevatebio": ["Vikas Sinha"], "scholarrock": ["Srini Akkaraju", "Richard Brudnick", "Joshua Reed"], "upstreambio": ["Edd Fleming", "Marcella K. Ruddy"], "williamjames": ["Stuart Koman", "Andrew R. Freedman"], "rcc": ["Anthony Samuels", "Miriam Ortiz"],
            "cardurion": ["Evan Rachlin"], "cic": ["Dougan Sherwood"], "veralto": ["Walter “Duke” G. Lohr", "John T. Schwieters", "Thomas L. Williams"], "bxp": ["Richardson Julie"], "glasswing": ["Mullins Camburn"], "slalom": ["Brian Turner", "Denis Gassmann"]}

WANT = [(r"leadership|executive[- ]team|management[- ]team|senior[- ](staff|team|leadership)|officers", 6),
        (r"board|trustees|governance|directors", 5),
        (r"our[- ]team|/team\b|\bteam\b|management|administration|head of school", 4),
        (r"our[- ]people|\bstaff\b|\bpeople\b", 2), (r"about|who[- ]we[- ]are|our[- ]story", 1)]
AVOID = r"news|press|blog|stor(y|ies)/|event|career|job|donat|login|sign[- ]?in|alumni|advisor|emerit|\.(pdf|jpe?g|png|zip)$|faculty|student|recipe|product"

class Page(html.parser.HTMLParser):
    """The page as short text lines (each with its heading) and its links."""
    BREAK = {"p", "div", "li", "br", "h1", "h2", "h3", "h4", "h5", "h6", "tr", "td", "th", "section", "article", "figcaption", "span", "a", "dt", "dd", "header", "footer", "ul", "ol"}
    SOFT = {"span", "a"}
    def __init__(self):
        super().__init__(); self.lines, self.links, self.buf = [], [], []; self.skip = 0; self.head = ""; self.level = None; self.href = None; self.text = []; self.title = ""; self.in_title = False
    def flush(self):
        t = re.sub(r"\s+", " ", "".join(self.buf)).strip(" \u200b|·•"); self.buf = []
        if not t: return
        if self.level: self.head = t
        self.lines.append((t, self.head, bool(self.level)))
    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style", "noscript", "svg", "select"): self.skip += 1
        if tag == "title": self.in_title = True
        if tag in self.BREAK:
            if tag in self.SOFT: self.buf.append("\x00") if False else None
            self.flush()
        if tag in ("h1", "h2", "h3", "h4"): self.level = tag
        if tag == "a": self.href = dict(attrs).get("href"); self.text = []
    def handle_endtag(self, tag):
        if tag in ("script", "style", "noscript", "svg", "select"): self.skip = max(0, self.skip - 1)
        if tag == "title": self.in_title = False
        if tag == "a" and self.href: self.links.append((self.href, " ".join("".join(self.text).split()))); self.href = None
        if tag in self.BREAK: self.flush()
        if tag == self.level: self.level = None
    def handle_data(self, d):
        if self.in_title: self.title += d; return
        if self.skip: return
        self.buf.append(d)
        if self.href: self.text.append(d)

class Refused(Exception): pass

def fetch(url):
    """(final url, html) or None. A refusal raises."""
    f = CACHE / (hashlib.sha1(url.encode()).hexdigest() + ".json")
    if f.exists() and not FRESH: d = json.loads(f.read_text())
    else:
        d = {}
        try:
            req = urllib.request.Request(urllib.parse.quote(url, safe=":/?=&%#-._~+,;@!$'()*"), headers={"User-Agent": AGENT, "Accept": "text/html"})
            with urllib.request.urlopen(req, timeout=15) as r:
                if "html" in r.headers.get("Content-Type", "html"):
                    d = {"url": r.geturl(), "html": r.read(2_500_000).decode(r.headers.get_content_charset() or "utf-8", "replace")}
        except urllib.error.HTTPError as e: d = {"refused": e.code} if e.code in (401, 403, 429) else {}
        except Exception: pass
        f.write_text(json.dumps(d))
    if "refused" in d: raise Refused(d["refused"])
    return (d["url"], d["html"]) if d else None

def parse(text):
    p = Page()
    try: p.feed(text); p.flush()
    except Exception: pass
    return p

def same_site(url, domain):
    h = (urllib.parse.urlparse(url).hostname or "").lower()
    return h == domain or h.endswith("." + domain)

def wanted(page, base, domain):
    found = {}
    for href, text in page.links:
        u = urllib.parse.urljoin(base, href.strip()).split("#")[0]
        if not u.startswith("http") or not same_site(u, domain): continue
        s = f"{urllib.parse.urlparse(u).path} {text}".lower()
        if re.search(AVOID, s): continue
        score = max((w for pat, w in WANT if re.search(pat, s)), default=0)
        if score: found[u] = max(score, found.get(u, 0))
    return sorted(found, key=lambda u: (-found[u], len(u)))

# ---------- names and titles
NOT_NAME = set("""the our your and of for in on at to a an with by from team board leadership management about contact us more read view meet all see new news home
university college school institute center centre museum hospital health foundation company inc llc group partners capital services solutions officer director directors president
chief executive chair trustee trustees overseers staff people senior vice global technology science sciences research medical marketing finance operations legal human resources
story mission vision values careers events programs program donate give support learn menu search close next previous bio profile email linkedin download policy privacy terms
north south east west boston cambridge massachusetts england america american international national department office committee council member members emeritus emerita
products product platform data cloud software business customer client community education history library art arts music theatre theater academy association society
annual report public relations investor investors governance corporate social impact how what why who where when life work join apply now today
administration admissions athletics campus student students faculty alumni parents strategy innovation development digital engineering design sales
advisory honorary founder founders co general counsel secretary treasurer clerk managing principal partner head master dean provost superintendent
sector expert financial plan strategic associate assistant professor lifestyle committee
hall house street avenue road park square place building floor suite page site main content skip open information overview welcome explore discover""".split())
CRED = r"(,?\s+(Ph\.?\s?D\.?|M\.?D\.?|M\.?B\.?A\.?|J\.?D\.?|Ed\.?D\.?|Esq\.?|CPA|CFA|MPH|M\.P\.H\.|MS|MSc|D\.?Phil\.?|Sc\.?D\.?|RN|DVM|FACHE|MPA|ScD|MBBS|Jr\.?|Sr\.?|II|III|IV))+$"
WORD = r"(?:[A-Z\u00C0-\u00DE]\.|[A-Z\u00C0-\u00DE][a-z\u00DF-\u00FF]*(?:['’\-][A-Z]?[a-z\u00DF-\u00FF]+)*|[A-Z][’'][A-Z][a-z]+|(?:Mc|Mac|De|Di|Le|La|Van)[A-Z][a-z]+)"

def person(line):
    t = re.sub(r"^(Dr|Mr|Mrs|Ms|Prof|Rev)\.?\s+", "", line.strip().rstrip(",;:"))
    t = re.sub(CRED, "", t).strip(" ,")
    if len(t) > 40: return None
    t2 = re.sub(r"[\"“(][A-Za-z]+[\"”)]\s*", "", t)
    w = t2.split()
    if not 2 <= len(w) <= 4: return None
    for i, x in enumerate(w):
        if x in ("de", "van", "von", "der", "da", "del", "la", "le") and 0 < i < len(w) - 1: continue
        if not re.fullmatch(WORD, x) or x.lower().strip(".") in NOT_NAME: return None
    if len(w[-1].strip(".")) < 2: return None
    return t

C = r"Chief [A-Z][A-Za-z]+(?:(?: and | & |, | )[A-Z][A-Za-z]+){0,3} Officer"
CORE = (rf"(?:{C}|C[EFOTMIP]O\b|Chief Executive\b|(?:Executive |Senior Executive )?(?<!Vice )(?<!Vice-)President\b|Executive Vice President\b|Executive Director\b|Head of (?:the )?School\b|"
        r"Headmaster\b|Head of School\b|Superintendent\b|General Counsel\b|(?:Vice[- ])?Chair(?:man|woman|person)?\b|Trustee\b|Treasurer\b|Provost\b|(?:Independent |Lead Independent )?Director$|Managing Partner\b|Artistic Director\b|Music Director\b)")
TITLE = re.compile(rf"^(?:(?:Interim|Acting|Co-|Board|Lead|Independent|Founding|Deputy)[ -]?)?(?:(?:Founder|Co-[Ff]ounder|Owner)\s*(?:,|&|and|/)\s*)?{CORE}")
BAD = re.compile(r"\b(former|formerly|emerit\w*|retired|advis[oe]r\w*|advisory|in memoriam|late|past|previous|incoming|elect|assistant to|to the (president|ceo|chief)|office of|department|division|fellow|professor of the practice|class of|parent of|student)\b|\(\d{4}\s*[-–]", re.I)
ORGWORD = re.compile(r"\b(Inc|LLC|LLP|Corp\w*|Capital|Partners|Ventures|Group|Bank|Company|Co\.|University|College|Foundation|Institute|Hospital|Associates|Holdings|Management|Technologies|Therapeutics|Trust|Fund|Investments?|Advisors|Consulting|Laboratories|Labs)\b")

def words(s): return {w for w in re.findall(r"[a-z]+", s.lower()) if len(w) > 2} - {"the", "inc", "llc", "company", "corporation", "group", "and", "for", "university", "college", "school", "center", "institute", "museum", "boston"}

def title_of(line, org):
    """The line as a title, or None."""
    t = line.strip(" ,;:–—-|")
    if not 2 <= len(t) <= 90 or BAD.search(t) or not TITLE.match(t): return None
    if re.search(r"[.!?\"“”]$|\b(said|says|who|she|he|his|her|we|our team|since)\b", t) and not re.search(r"(Jr|Inc|Co)\.$", t): return None
    if re.search(r"\b(of the|and|the|of|for)$|^Deputy Director|Managing Director", t) or re.search(r"(?<!Finance )Committee", t): return None
    tail = TITLE.sub("", t, count=1)
    # a title that names another employer belongs to someone's day job, not to this organization
    m = re.search(r"(?:\bat\b|,|\bof\b|@|\||[-–—])\s*(.+)$", tail)
    if m and (ORGWORD.search(m.group(1)) or re.search(r"\bat\b|@", tail)) and not words(m.group(1)) & words(org): return None
    return t

def group_of(title, boardish):
    t = title.lower()
    if re.search(r"trustee|\bchair|board|overseer|treasurer|clerk|secretary|director$", t) and not re.search(r"chief|executive director|ceo|managing director|artistic|music director|president (and|&)", t):
        return "board" if boardish or re.search(r"trustee|board", t) else None
    if re.search(r"\bchief executive\b|\bceo\b|executive director|head of (the )?school|headmaster|superintendent", t): return "leader"
    if re.search(r"(?<!vice )(?<!vice-)\bpresident\b", t): return "board" if re.search(r"board", t) else "leader"
    return "executive"

def rank(title):
    t = title.lower()
    for n, pat in enumerate((r"chief executive|\bceo\b", r"executive director|head of (the )?school|headmaster|superintendent", r"president")):
        if re.search(pat, t): return n
    return 9

def extract(page, url, org):
    """[(name, title, group, url)] from one page."""
    L = page.lines; path = urllib.parse.urlparse(url).path.lower()
    pageboard = bool(re.search(r"board|trustee|governance|directors|overseer", path + " " + page.title.lower()))
    fwd, bwd, one = [], [], []
    for i, (t, head, _) in enumerate(L):
        n = person(t)
        if n:
            if i + 1 < len(L) and (x := title_of(L[i + 1][0], org)): fwd.append((i, n, x))
            if i > 0 and (x := title_of(L[i - 1][0], org)): bwd.append((i, n, x))
            continue
        m = re.match(r"^(.{5,45}?)(?:\s*,\s+|\s+[-–—|]\s+)(.+)$", t)
        if m and (n := person(m.group(1))) and (x := title_of(m.group(2), org)): one.append((i, n, x))
    found = one + (fwd if len(fwd) >= len(bwd) else [])  # a title-above-name layout is skipped, not guessed
    out = []
    for i, n, x in found:
        head = L[i][1]
        context = " ".join(l[0] for l in L[max(0, i - 2):i])
        if re.search(r"\(Parent|Residence|^Trustee,", x): x = re.split(r"\s*(?:\(Parent|[,.]\s*Residence)|(?<=^Trustee),", x)[0]
        if BAD.search(head) and not person(head): continue
        if re.search(r"testimonial|what .* say|stories|news|alumni|portfolio|speakers|honorees|award", head, re.I) or re.search(r"[“”]", context): continue
        g = group_of(x, pageboard or bool(re.search(r"board|trustees|directors|overseers", head, re.I)))
        if g == "leader" and re.search(r"board of|trustees", head, re.I) and rank(x) == 2: g = "board"
        if g: out.append((n, x, g, url))
    return out

def research(o):
    domain = re.sub(r"^https?://|/.*$", "", o["domain"].lower()).removeprefix("www.")
    try:
        home = fetch(f"https://{domain}/") or fetch(f"https://www.{domain}/")
        if not home: return o["id"], [], "unreachable"
        final = (urllib.parse.urlparse(home[0]).hostname or "").removeprefix("www.")
        if not same_site(home[0], domain): return o["id"], [], "redirects elsewhere"  # bought or renamed: not guessed
        queue = wanted(parse(home[1]), home[0], domain)[:6]
    except Refused: return o["id"], [], "refused"
    seen, found, second = {home[0]}, [], []
    def read(u, deeper):
        try: r = fetch(u)
        except Refused: return
        if not r or r[0] in seen or not same_site(r[0], domain): return
        seen.add(r[0]); p = parse(r[1]); found.extend(extract(p, r[0], o["name"] + " " + domain.split(".")[0]))
        if deeper: second.extend(wanted(p, r[0], domain)[:6])
    for u in queue: read(u, True)
    for u in [u for u in dict.fromkeys(second) if u not in seen and u not in queue and re.search(r"leader|board|trustee|team|management|governance|director|officer|administration", u, re.I)][:5]: read(u, False)
    return o["id"], found, "" if found else "nothing"

def choose(o, found):
    have = {p["group"] for p in o.get("people", [])}
    names = {p["name"].split()[-1].lower() + p["name"][0].lower() for p in o.get("people", [])}
    best = {}
    for n, t, g, u in found:
        k = n.split()[-1].lower() + n[0].lower()
        if k in names or n in NOT_THEM.get(o["id"], []): continue
        order = (["leader", "executive", "board"].index(g), rank(t))
        if k not in best or order < best[k][0]: best[k] = (order, {"name": n, "title": t, "group": g, "source": u, "how": "opened page"})
    rows = sorted((v for v in best.values()), key=lambda v: v[0])
    res, count = [], collections.Counter()
    for _, p in rows:
        g = p["group"]
        if g in have: continue
        if g == "leader":
            if count["leader"]: continue  # further presidents are not guessed at
        if count[g] >= LIMIT[g]: continue
        count[g] += 1; res.append(p)
    return res

def main():
    arg = lambda k, d: sys.argv[sys.argv.index(k) + 1] if k in sys.argv else d
    out = pathlib.Path(arg("--out", str(ROOT / "drafts/boston-9b/people.json")))
    orgs = [json.loads(f.read_text()) for f in sorted((ROOT / "orgs").glob("*.json"))]
    domains = collections.Counter(o.get("domain") for o in orgs)
    todo = [o for o in orgs if {p["group"] for p in o.get("people", [])} < set(LIMIT) and o.get("domain") and domains[o["domain"]] == 1 and o["domain"] not in SKIP_DOMAINS and o["id"] not in PARENT_PAGE]
    if "--only" in sys.argv: todo = [o for o in todo if o["id"] in arg("--only", "").split(",")]
    CACHE.mkdir(parents=True, exist_ok=True)
    byid = {o["id"]: o for o in todo}; batch, why = [], collections.Counter()
    with pool.ThreadPoolExecutor(40) as ex:
        for i, found, reason in ex.map(research, todo):
            people = choose(byid[i], found)
            why[reason or ("filled" if people else "nothing new")] += 1
            if people: batch.append({"id": i, "facts": [], "people": people, "stories": []})
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps({"orgs": batch}, indent=1, ensure_ascii=False) + "\n")
    print(f"tried {len(todo)}", dict(why), dict(collections.Counter(p["group"] for b in batch for p in b["people"])))

if __name__ == "__main__": main()
