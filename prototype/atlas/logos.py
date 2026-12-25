# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow", "resvg-py"]
# ///
"""Logo plates for a research round. Run from the prototype folder, in this order:

  uv run atlas/logos.py fetch ROUND [ID...] [--missing TERRITORY]
        download candidates into drafts/ROUND/logos/dl, for organizations in the round's research
        (and, with --missing, for organizations in that territory that have no logo). Stops after about
        90 seconds: run it again until nothing is left. Naming ids fetches just those, again.
  uv run atlas/logos.py sheet ROUND      contact sheets of the numbered candidates (logos/c0.png, c1.png, ..)
  uv run atlas/logos.py plates ROUND     turn logos/picks.json into logos/out, logos/logos.json and logos/sheet.png

A person or an agent looks at the sheets and writes picks.json, one entry per organization:
  {"acme": {"use": "img0.svg", "bg": "#ffffff", "pad": 14, "full": false, "white": false}}
"use" names the file dl/acme.img0.svg. "bg" is the plate color, "pad" the margin in pixels of a 256 px plate,
"full" fills the whole square with the picture, "white" paints a one-color logo white for a dark plate.
Only "use" is needed. Leave an organization out to keep its name plate.
"""
import io, json, pathlib, re, sys, time, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from PIL import Image, ImageChops, ImageDraw
import resvg_py

ROOT = pathlib.Path(__file__).resolve().parent
H = 256
read = lambda p: json.loads(pathlib.Path(p).read_text())
save = lambda p, o: pathlib.Path(p).write_text(json.dumps(o, indent=1, ensure_ascii=False) + "\n")
safe = lambda i: bool(re.fullmatch(r"[A-Za-z0-9_-]+", i))  # ids become file names

# ---------------------------------------------------------------- fetch

def get(url, most=3_000_000):
    if urllib.parse.urlsplit(url).scheme not in ("http", "https"): raise ValueError("not a web link")
    r = urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (compatible; research-client/1.0)"}), timeout=12)
    return r.read(most), r.geturl()

def kind(b):
    head = b[:1000].lower()
    return "svg" if b"<svg" in head and b"<html" not in head else "png" if b[:4] == b"\x89PNG" else "webp" if b[8:12] == b"WEBP" else "jpg" if b[:2] == b"\xff\xd8" else "gif" if b[:3] == b"GIF" else "ico" if b[:4] == b"\x00\x00\x01\x00" else None

def wanted(folder, territory):
    """{id: (domain, logo link given by the research)}"""
    have = {p.stem: read(p) for p in (ROOT / "orgs").glob("*.json")}
    done = lambda i: (have.get(i, {}).get("logo") or {}).get("quality", "good") != "placeholder" and "logo" in have.get(i, {})
    want = {}
    for f in sorted(folder.glob("*.json")):
        if f.name.endswith(".check.json") or f.name == "draft.orgs.json": continue
        d = read(f)
        for o in d.get("orgs", []) if isinstance(d, dict) else []:
            if "place" in o and not done(o["id"]):
                url = o.get("logo") if isinstance(o.get("logo"), str) else None
                want[o["id"]] = (o.get("domain") or have.get(o["id"], {}).get("domain"), url)
    if territory:
        for i, o in have.items():
            if not done(i) and any(p["site"].startswith(territory + ":") for p in o["presences"]): want.setdefault(i, (o.get("domain"), None))
    return {i: v for i, v in want.items() if safe(i)}

def candidates(i, domain, given, dl):
    """Download what might be the logo. Returns (files saved as {name: link}, what went wrong)."""
    stop = time.time() + 30; files, trouble, html = {}, [], ""
    for old in dl.glob(f"{i}.*"): old.unlink()
    def keep(tag, n, url):
        if time.time() > stop: return
        try:
            b, final = get(url.replace(" ", "%20")); e = kind(b)
            if e: (dl / f"{i}.{tag}{n}.{e}").write_bytes(b); files[f"{tag}{n}.{e}"] = final
        except Exception as x:
            if tag not in ("fav", "touch"): trouble.append(f"{tag}{n}: {getattr(x, 'code', type(x).__name__)}")
    if given and "wikimedia" not in given: keep("given", 0, given)
    if not domain: return files, trouble + ["no domain"]
    base = domain if domain.startswith("http") else f"https://{domain}/"
    try: b, base = get(base, 1_500_000); html = b.decode("utf8", "ignore")
    except Exception as x: return files, trouble + [f"home page: {getattr(x, 'code', None) or getattr(x, 'reason', None) or type(x).__name__}"]  # a refusal is final
    icons, images = [], []
    for m in re.finditer(r"<link[^>]+>", html):
        u = re.search(r'href=["\']([^"\']+)', m[0])
        if u and re.search(r'rel=["\'](?:shortcut )?(apple-touch-icon|icon|mask-icon)', m[0]): icons.append(u[1])
    for m in re.finditer(r"<img[^>]+>", html):
        u = re.search(r'\s(?:data-src|data-lazy-src|src)=["\'](?!data:)([^"\']+)', m[0])
        if u and "logo" in m[0].lower() and u[1] not in images: images.append(u[1])
    start = max(html.lower().find("<header"), 0); n = 0
    for s in re.finditer(r"<svg\b.*?</svg>", html[start:start + 120000], re.S):  # logos drawn inside the page
        if n < 3 and len(s[0]) > 700 and "<path" in s[0]:
            t = s[0] if "xmlns=" in s[0][:400] else s[0].replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"', 1)
            (dl / f"{i}.inline{n}.svg").write_text(t); files[f"inline{n}.svg"] = base; n += 1
    links = [("img", u) for u in images[:6]] + [("icon", u) for u in icons[:4]] + [("fav", "/favicon.svg"), ("touch", "/apple-touch-icon.png")]
    for n, (tag, u) in enumerate(links): keep(tag, n, urllib.parse.urljoin(base, u.replace("&amp;", "&")))
    return files, trouble

def fetch(folder, ids, territory):
    out = folder / "logos"; dl = out / "dl"; dl.mkdir(parents=True, exist_ok=True)
    want = wanted(folder, territory); log = read(out / "fetch.json") if (out / "fetch.json").exists() else {}
    wrong = [i for i in ids if i not in want]
    if wrong: print("not wanted (unknown, or already has a logo):", " ".join(wrong))
    todo = [i for i in ids if i in want] if ids else [i for i in want if i not in log]
    start = time.time()
    def one(i): return (i, None) if time.time() - start > 80 else (i, candidates(i, *want[i], dl))
    with ThreadPoolExecutor(10) as ex:
        for f in as_completed([ex.submit(one, i) for i in todo]):
            i, res = f.result()
            if not res: continue
            log[i] = {"files": res[0], "trouble": res[1]}; save(out / "fetch.json", log)
            print(f"{i}: {len(res[0])} candidates" + (f"  ({'; '.join(res[1][:4])})" if res[1] else ""), flush=True)
    rest = [i for i in want if i not in log]
    print(f"{len(want) - len(rest)} of {len(want)} fetched" + (f"; {len(rest)} left, run again" if rest else ""))

# ---------------------------------------------------------------- pictures

def open_image(path):
    if path.suffix == ".svg":
        text = path.read_text(errors="ignore")
        png = bytes(resvg_py.svg_to_bytes(svg_string=text, width=900))
        im = Image.open(io.BytesIO(png))
        if im.height > 600: im.thumbnail((900, 600))
    else: im = Image.open(path)
    return im.convert("RGBA")

def sheet(folder):
    out = folder / "logos"; dl = out / "dl"; log = read(out / "fetch.json") if (out / "fetch.json").exists() else {}
    rows = []
    for i in sorted({f.name.split(".")[0] for f in dl.glob("*.*")} | set(log)):
        cells, seen = [], set()
        for f in sorted(dl.glob(f"{i}.*")):
            if f.suffix[1:] not in ("svg", "png", "jpg", "webp", "gif", "ico"): continue
            try: im = open_image(f)
            except BaseException as x: print(f"cannot read {f.name}: {type(x).__name__}"); continue
            k = (im.size, hash(im.tobytes()))
            if k not in seen: seen.add(k); cells.append((f.name[len(i) + 1:], im))
        rows.append((i, cells[:8]))
    for old in out.glob("c*.png"): old.unlink()
    for p in range(0, len(rows), 20):
        part = rows[p:p + 20]; page = Image.new("RGB", (1830, len(part) * 92), "#7d8790"); d = ImageDraw.Draw(page)
        for y, (i, cells) in enumerate(part):
            top = y * 92; d.line((0, top, 1830, top), fill="black"); d.text((4, top + 36), f"{p + y + 1}. {i[:18]}", fill="black")
            for n, (name, im) in enumerate(cells):
                t = im.copy(); t.thumbnail((200, 70)); x = 130 + n * 212; page.paste(t, (x, top + 4), t)
                d.text((x, top + 78), f"{name[:22]} {im.width}x{im.height}", fill="black")
        page.save(out / f"c{p // 20}.png"); print(out / f"c{p // 20}.png")
    empty = [i for i, cells in rows if not cells]
    if empty: print("nothing to pick from:", " ".join(empty))

def trim(im, bg):
    box = im.getchannel("A").point(lambda v: 255 if v > 20 else 0).getbbox()
    if box: im = im.crop(box)
    flat = Image.new("RGBA", im.size, bg); flat.alpha_composite(im)
    box = ImageChops.difference(flat.convert("RGB"), Image.new("RGB", im.size, bg)).convert("L").point(lambda v: 255 if v > 14 else 0).getbbox()
    return im.crop(box) if box else im

def plate(im, bg="#ffffff", pad=30, full=False, white=False):
    if white: im = Image.merge("RGBA", (*Image.new("RGB", im.size, "white").split(), im.getchannel("A")))
    if full:
        base = Image.new("RGBA", im.size, bg); base.alpha_composite(im); return base.resize((H, H), Image.LANCZOS)
    im = trim(im, bg); h = H - 2 * pad; w = max(H, min(int(h * im.width / im.height + 2 * pad), H * 3))  # at most three times as wide as high
    s = min((w - 2 * pad) / im.width, h / im.height); im = im.resize((max(1, round(im.width * s)), max(1, round(im.height * s))), Image.LANCZOS)
    res = Image.new("RGBA", (w, H), bg); res.alpha_composite(im, ((w - im.width) // 2, (H - im.height) // 2)); return res

def plates(folder):
    out = folder / "logos"; (out / "out").mkdir(parents=True, exist_ok=True)
    picks = read(out / "picks.json"); log = read(out / "fetch.json") if (out / "fetch.json").exists() else {}; made = {}
    for i, p in picks.items():
        try:
            if not safe(i): raise ValueError("bad id")
            f = out / "dl" / f"{i}.{pathlib.Path(p['use']).name}"; svg = f.suffix == ".svg"; im = open_image(f); height = im.height
            if height < 48 and not svg: print("TOO SMALL", i, im.size); continue
            plate(im, **{k: p[k] for k in ("bg", "pad", "full", "white") if k in p}).convert("RGB").save(out / "out" / f"{i}.png", optimize=True)
        except BaseException as x: print(f"FAILED {i}: {type(x).__name__} {str(x)[:100]}"); continue
        source = log.get(i, {}).get("files", {}).get(p["use"])
        with Image.open(out / "out" / f"{i}.png") as res: aspect = round(res.width / H, 2)
        made[i] = {"file": f"{i}.png", "aspect": aspect, **({"source": source} if source else {}), **({"quality": "soft"} if height < 110 and not svg else {})}
    save(out / "logos.json", made)
    canvas = Image.new("RGB", (1500, 160 * (len(made) + 1)), "#0b1219"); d = ImageDraw.Draw(canvas); x = y = 0
    for i in sorted(made):
        im = Image.open(out / "out" / made[i]["file"]); im = im.resize((round(im.width / 2), H // 2)); w = max(im.width, 100)
        if x + w > 1490: x, y = 0, y + 152
        canvas.paste(im, (x + 6, y + 6)); d.text((x + 6, y + 138), i + (" (soft)" if "quality" in made[i] else ""), fill="#ffffff"); x += w + 12
    canvas.crop((0, 0, 1500, y + 158)).save(out / "sheet.png")
    print(f"{len(made)} of {len(picks)} plates -> {out / 'out'}; look at {out / 'sheet.png'}")

def main():
    a = sys.argv[1:]; territory = None
    if "--missing" in a:
        n = a.index("--missing")
        if n + 1 >= len(a): sys.exit(__doc__)
        territory = a[n + 1]; del a[n:n + 2]
    if len(a) < 2 or a[0] not in ("fetch", "sheet", "plates") or a[0] != "fetch" and len(a) > 2: sys.exit(__doc__)
    folder = ROOT / "drafts" / pathlib.Path(a[1]).name
    if not folder.is_dir(): sys.exit(f"no folder atlas/drafts/{a[1]}")
    if a[0] == "fetch": fetch(folder, a[2:], territory)
    else: {"sheet": sheet, "plates": plates}[a[0]](folder)

if __name__ == "__main__": main()
