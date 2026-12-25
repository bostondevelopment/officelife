"""Where people can walk, gather and play at a site: routes around the buildings, open spots, pitches, footpaths and trees."""
import math, random
import numpy as np
from scipy import ndimage, sparse
from scipy.sparse.csgraph import dijkstra
from shapely import contains_xy, get_coordinates, prepare
from shapely.geometry import LineString, Point, Polygon
from shapely.ops import unary_union

CLEAR = 1.3          # metres kept between a walker and a wall
MOST = 400           # routes per site
r1 = lambda v: round(float(v), 1)

def trace(ground, buildings, paths, pitches, seed, keep_off=()):
    """ground: polygons; buildings: [(polygon, is_home)]; paths: footway lines; pitches: polygons."""
    rnd = random.Random(seed); routes, spots, trees = [], [], []; whole = unary_union(ground); lanes = []
    for lot in ground:
        r, s, w = lot_life(lot, [b for b in buildings if b[0].intersects(lot)], [p for p in paths if p.intersects(lot)], rnd)
        routes += r; spots += s; trees += w
    if len(routes) > MOST:
        rnd.shuffle(routes); keep = [r for r in routes if r["home"]][:MOST // 3]; routes = keep + [r for r in routes if not r["home"]][:MOST - len(keep)]
    games = []
    for p in pitches:
        c = list(p.minimum_rotated_rectangle.exterior.coords); a, b = math.dist(c[0], c[1]), math.dist(c[1], c[2]); i = 0 if a >= b else 1
        if min(a, b) < 14 or p.area < .6 * a * b: continue
        m = p.centroid; games.append([r1(m.x), r1(m.y), round(math.atan2(c[i + 1][1] - c[i][1], c[i + 1][0] - c[i][0]), 3), r1(max(a, b)), r1(min(a, b))])
    turf = unary_union([p.buffer(3) for p in [*pitches, *keep_off]]) if pitches or keep_off else None
    if turf is not None: spots = [s for s in spots if not turf.contains(Point(s[0], s[1]))]
    if turf is not None: trees = [s for s in trees if not turf.contains(Point(s[0], s[1]))]
    rnd.shuffle(trees); spots.sort(key=lambda s: -s[2])
    if paths:
        inside = unary_union(paths).intersection(whole.buffer(-1).difference(unary_union([b.buffer(.6) for b, _ in buildings])))
        lanes = sorted((l for l in getattr(inside, "geoms", [inside]) if l.geom_type == "LineString" and l.length > 5), key=lambda l: -l.length)[:900]
    return {"routes": [[r["kind"], r["home"], *r["pts"]] for r in routes], "spots": spots[:70], "pitches": games[:14], "paths": [[r1(v) for p in l.simplify(.6).coords for v in p] for l in lanes], "trees": trees[:260]}

def lot_life(lot, buildings, paths, rnd):
    solid = unary_union([b.buffer(CLEAR) for b, _ in buildings]); open_ = lot.buffer(-.4).difference(solid)
    if open_.is_empty or not buildings: return [], [], []
    x0, y0, x1, y1 = lot.bounds; cell = 1.5 if max(x1 - x0, y1 - y0) < 260 else 2.5 if lot.area < 5e5 else 3.5
    nx, ny = int((x1 - x0) / cell) + 1, int((y1 - y0) / cell) + 1
    X, Y = np.meshgrid(x0 + (np.arange(nx) + .5) * cell, y0 + (np.arange(ny) + .5) * cell); prepare(open_)
    free = contains_xy(open_, X.ravel(), Y.ravel()).reshape(ny, nx)
    if free.sum() < 6: return [], [], []
    # Real footpaths cost less than half as much, so walkers follow them where they exist.
    cost = np.ones((ny, nx))
    if paths:
        way = unary_union([p.buffer(max(1.2, cell * .6)) for p in paths]); prepare(way); cost[contains_xy(way, X.ravel(), Y.ravel()).reshape(ny, nx)] = .42
    num = np.arange(nx * ny).reshape(ny, nx); rows, cols, val = [], [], []
    for dy, dx in ((0, 1), (1, 0), (1, 1), (1, -1)):
        a = (slice(0, ny - dy), slice(max(0, -dx), nx - max(0, dx))); b = (slice(dy, ny), slice(max(0, dx), nx + min(0, dx)))
        ok = free[a] & free[b]
        if dx and dy: ok &= free[a[0], b[1]] & free[b[0], a[1]]
        rows.append(num[a][ok]); cols.append(num[b][ok]); val.append(((cost[a] + cost[b]) / 2 * math.hypot(dx, dy) * cell)[ok])
    G = sparse.coo_matrix((np.concatenate(val), (np.concatenate(rows), np.concatenate(cols))), shape=(nx * ny,) * 2).tocsr()
    at = lambda i: (float(X.flat[i]), float(Y.flat[i]))
    def cell_near(x, y, reach):
        i, j, k = int((x - x0) / cell), int((y - y0) / cell), int(reach / cell) + 1; best = None
        for jj in range(max(0, j - k), min(ny, j + k + 1)):
            for ii in range(max(0, i - k), min(nx, i + k + 1)):
                if free[jj, ii]:
                    d = math.hypot(X[jj, ii] - x, Y[jj, ii] - y) + 2 * cost[jj, ii]
                    if best is None or d < best[0]: best = (d, num[jj, ii])
        return best
    # Doors sit where a wall meets open ground, nearest a footpath, spread around the building.
    doors = []
    for b, home in buildings:
        if b.area < 60: continue
        L, cand = b.exterior.length, []
        for k in range(max(4, int(L / 7))):
            p = b.exterior.interpolate((k + .5) * 7 if (k + .5) * 7 < L else L * rnd.random()); c = cell_near(p.x, p.y, CLEAR + cell * 1.5)
            if c: cand.append((c[0] + rnd.random() * 1.5, p.x, p.y, int(c[1])))
        mine = []
        for c in sorted(cand):
            if len(mine) < min(4, 1 + int(b.area / 1300)) and all(math.hypot(c[1] - m[1], c[2] - m[2]) > 22 for m in mine): mine.append(c)
        doors += [(m[1], m[2], m[3], home) for m in mine]
    # Ways in from the street, along the edge of the lot.
    gates, L = [], lot.exterior.length
    for k in range(max(5, min(60, int(L / 24)))):
        p = lot.exterior.interpolate((k + rnd.random()) / max(5, min(60, int(L / 24))), normalized=True); c = cell_near(p.x, p.y, 3 + cell)
        if c: gates.append((p.x, p.y, int(c[1]), 0))
    ends = doors + gates
    if not doors or len(ends) < 2: return [], [], []
    nodes = np.array([e[2] for e in ends]); order = list(range(len(doors))); rnd.shuffle(order); order = order[:110]; routes = []
    line = lambda pts: LineString(pts).simplify(cell * .55)
    solid2 = unary_union([b.buffer(.35) for b, _ in buildings]); prepare(solid2)
    for lo in range(0, len(order), 12):
        chunk = order[lo:lo + 12]; D, P = dijkstra(G, directed=False, indices=nodes[chunk], limit=230, return_predecessors=True)
        for row, a in enumerate(chunk):
            d = D[row, nodes]; near = [j for j in np.argsort(d) if np.isfinite(d[j]) and d[j] > 5 and j != a]
            to = [j for j in near if j < len(doors)]; out = [j for j in near if j >= len(doors)]
            pick = (rnd.sample(to[:14], min(2, len(to[:14]))) if to else []) + (rnd.sample(out[:8], min(2, len(out[:8]))) if out else [])
            for j in pick:
                trail, n = [], int(nodes[j])
                while n >= 0: trail.append(at(n)); n = int(P[row, n])
                if len(trail) < 2: continue
                s = line(trail); s = s if not solid2.intersects(s) else LineString(trail)
                pts = [(ends[j][0], ends[j][1]), *s.coords, (ends[a][0], ends[a][1])]
                routes.append({"kind": 0 if j < len(doors) else 1, "home": int(bool(ends[a][3] or ends[j][3])), "pts": [r1(v) for p in pts for v in p]})
    # Open spots, roomiest first, away from walls and main paths.
    room = ndimage.distance_transform_edt(np.pad(free, 1))[1:-1, 1:-1] * cell; score = np.where(cost < 1, room * .5, room); spots = []
    homes = [b for b, h in buildings if h]
    for _ in range(60):
        i = int(score.argmax()); x, y = at(i); r = float(room.flat[i])
        if score.flat[i] < 4.2: break
        home = any(b.distance(Polygon([(x, y), (x + .1, y), (x, y + .1)])) < 45 for b in homes)
        spots.append([r1(x), r1(y), r1(min(r, 25)), int(home)]); score[np.hypot(X - x, Y - y) < max(16, min(r, 24) * 1.25)] = 0
    # Trees stand clear of walls, paths, gathering spots and each other.
    ok = np.flatnonzero((room.ravel() > 3.2) & (cost.ravel() == 1)); trees = []
    for i in rnd.sample(list(ok), min(len(ok), 1500)):
        x, y = at(int(i))
        if len(trees) >= 60 + lot.area / 2500: break
        if all(math.hypot(x - s[0], y - s[1]) > min(9, s[2] * .7) for s in spots) and all(math.hypot(x - q[0], y - q[1]) > 7 for q in trees): trees.append([r1(x), r1(y)])
    return routes, spots, trees
