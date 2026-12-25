# /// script
# requires-python = ">=3.11"
# ///
"""What the atlas has learned, and which cities still owe work because of it. Run from the prototype folder:

  uv run atlas/learn.py owed [TERRITORY]            lessons a city has not been searched with yet, and leads waiting there
  uv run atlas/learn.py rules                       standing rules to hand to every research and checking agent
  uv run atlas/learn.py review TERRITORY ROUND      what a finished round teaches: error rates, missing fields, new leads
                                                    add --save to keep the figures and leads
  uv run atlas/learn.py add ID KIND "what to do" --why "evidence" --from ROUND
                                                    KIND: field, places, source (these go back to older cities) or rule (applies from now on)
  uv run atlas/learn.py done TERRITORY ID [ID...] --note "what was found"      also for a lead: "lead:Name"
  uv run atlas/learn.py retire ID --why "reason"    drop a lesson that did not help

Everything is kept in playbook.json. A new industry in taxonomy/industries.json counts as a lesson by itself,
so every city owes a search for it until it is marked done. A new city owes everything.
"""
import collections, datetime, json, pathlib, sys

ROOT = pathlib.Path(__file__).resolve().parent; BOOK = ROOT / "playbook.json"
read = lambda p: json.loads(pathlib.Path(p).read_text())
save = lambda b: BOOK.write_text(json.dumps(b, indent=1, ensure_ascii=False) + "\n")
die = lambda m: sys.exit(f"learn: {m}")
KINDS = ("field", "places", "source", "rule"); TODAY = datetime.date.today().isoformat()

def book():
    b = read(BOOK); known = {l["id"] for l in b["lessons"]}
    for i in read(ROOT / "taxonomy/industries.json"):
        if f"industry:{i['id']}" not in known: b["lessons"].append({"id": f"industry:{i['id']}", "kind": "field", "what": f"Search for {i['name']} organizations, and refile any already on the map that belong there.", "auto": True})
    return b
def cities(): return sorted(p.parent.name for p in (ROOT / "territories").glob("*/territory.json"))
def city(t): return t if t in cities() else die(f"unknown territory {t}; there are: {', '.join(cities())}")
def store(b): b["lessons"] = [l for l in b["lessons"] if not l.get("auto")]; save(b)
def debts(b, t): had = b["covered"].get(t, {}); return [l for l in b["lessons"] if l["kind"] != "rule" and not l.get("retired") and l["id"] not in had]

def owed(*t):
    b = book()
    for c in [city(t[0])] if t else cities():
        d, leads = debts(b, c), b["leads"].get(c, []); print(f"\n== {c}: {len(d)} lessons to apply, {len(leads)} leads waiting")
        for l in d: print(f"  {l['id']:26} {l['what']}" + (f"  [{l['why']}]" if l.get("why") else ""))
        for x in leads: print(f"  lead:{x['name']}  ({x['from']}) {x.get('why', '')}")

def rules():
    for l in book()["lessons"]:
        if l["kind"] == "rule" and not l.get("retired"): print(f"- {l['what']}")

def rows(t, rnd):
    """Verdicts by kind of item, and what the researchers wrote down besides their records."""
    D = ROOT / f"drafts/{rnd}"; tally = collections.defaultdict(collections.Counter); gaps, tips, leads, also, n = collections.defaultdict(set), [], [], [], 0
    if not D.exists(): die(f"no folder drafts/{rnd}")
    for f in sorted(D.glob("*.json")):
        try: x = read(f)
        except ValueError: die(f"{f.name} does not parse")
        if not isinstance(x, dict): continue
        if f.name.endswith(".check.json"):
            for o in x.get("orgs", []):
                if o.get("address"): tally["addresses"][o["address"].get("verdict")] += 1
                for k in o.get("checks", []): tally[k["path"].split("[")[0]][k["verdict"]] += 1
            for part in ("buildings", "extra", "links", "changes"):
                for k in x.get(part, []): tally[part][k.get("verdict")] += 1
        elif f.with_name(f.stem + ".check.json").exists():
            n += sum("place" in o for o in x.get("orgs", [])); leads += x.get("leads_left", [])
            for g in x.get("gaps", []): gaps[g["field"].strip().lower()] |= set(g.get("examples", []))
            for o in x.get("orgs", []):
                if o.get("better_field"): gaps[o["better_field"].strip().lower()].add(o["name"])
                also += [(c, o["name"]) for c in o.get("also_in", []) if c in cities() and c != t]
            tips += [(f.stem, s) for s in x.get("lessons", [])]
    return tally, gaps, tips, leads, also, n

def review(t, rnd, *more):
    city(t); b = book(); tally, gaps, tips, leads, also, n = rows(t, rnd); total = collections.Counter(); part = {}
    if not tally: die("no checked files in that round")
    print(f"{rnd}: {n} organizations researched\n\nShare the checker had to correct or reject")
    before = [r for r in b["rounds"] if r["round"] != rnd]
    for k, c in sorted(tally.items(), key=lambda x: -(1 - x[1]["confirmed"] / max(1, sum(x[1].values())))):
        a = sum(c.values()); bad = round(100 * (a - c["confirmed"]) / a); part[k] = [bad, a]; total.update(c)
        was = next((r["wrong"][k][0] for r in reversed(before) if k in r["wrong"]), None)
        print(f"  {k:12}{bad:4}% of {a:<5}" + (f" was {was}%" if was is not None else "") + ("   <- worth a new rule" if a >= 10 and bad >= 25 else ""))
    print("\nFields our list lacks" + ("" if gaps else ": none reported"))
    for g, who in sorted(gaps.items(), key=lambda x: -len(x[1])): print(f"  {g}: {len(who)} ({', '.join(sorted(who)[:8])})" + ("   <- add it to the taxonomy" if len(who) >= 3 else ""))
    print("\nResearchers' own suggestions (weigh them, they are not decisions)" if tips else "\nNo suggestions from researchers"); [print(f"  {w}: {s}") for w, s in tips]
    print(f"\n{len(leads)} leads left here; {len(also)} organizations also have offices in cities we cover" + "".join(f"\n  {c}: {o}" for c, o in also))
    if "--save" in more:
        b["rounds"] = before + [{"round": rnd, "territory": t, "on": TODAY, "organizations": n, "wrong": part}]
        for c, name, why in [(t, x, "left over from research") if isinstance(x, str) else (t, x["name"], x.get("why", "")) for x in leads] + [(c, o, "also has an office here") for c, o in also]:
            have = b["leads"].setdefault(c, [])
            if name.lower() not in {x["name"].lower() for x in have}: have.append({"name": name, "from": rnd, "why": why})
        store(b); print("\nsaved to playbook.json")

def opt(a, k): return a[a.index(k) + 1] if k in a and a.index(k) + 1 < len(a) else None
def add(i, kind, what, *more):
    b = book(); why, src = opt(more, "--why"), opt(more, "--from")
    if kind not in KINDS: die(f"kind must be one of {', '.join(KINDS)}")
    if not why or not src: die("a lesson needs --why (the evidence) and --from (the round)")
    if any(l["id"] == i for l in b["lessons"]): die(f"{i} already exists; retire it or choose another id")
    b["lessons"].append({"id": i, "kind": kind, "what": what, "why": why, "from": src, "learned": TODAY}); store(b)
    print(f"added {i}." + ("" if kind == "rule" else f" Owed by: {', '.join(cities())}"))
def done(t, *more):
    city(t); note = opt(more, "--note") or die("say what was found with --note, even if nothing"); ids = more[:more.index("--note")]; b = book(); known = {l["id"] for l in b["lessons"]}
    for i in ids:
        if i.startswith("lead:"):
            left = [x for x in b["leads"].get(t, []) if x["name"].lower() != i[5:].lower()]
            if len(left) == len(b["leads"].get(t, [])): die(f"no lead {i[5:]!r} in {t}")
            b["leads"][t] = left
        elif i in known: b["covered"].setdefault(t, {})[i] = {"on": TODAY, "note": note}
        else: die(f"no lesson {i}")
    store(b); print(f"{t}: {len(ids)} done, {len(debts(book(), t))} lessons still owed")
def retire(i, *more):
    b = book(); l = next((l for l in b["lessons"] if l["id"] == i and not l.get("auto")), None) or die(f"no lesson {i}"); l["retired"] = opt(more, "--why") or die("give --why"); store(b); print(f"retired {i}")

if __name__ == "__main__":
    a = sys.argv[1:]; f = {"owed": owed, "rules": rules, "review": review, "add": add, "done": done, "retire": retire}.get(a[0] if a else "")
    if not f: die(__doc__)
    try: f(*a[1:])
    except TypeError as e:
        if "argument" in str(e): die(__doc__)
        raise
