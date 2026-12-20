"""Google Open Buildings (footprints + 2023 heights) -> data/edificios_google.bin

usage: python build.py salta.csv h.npz salta_world.json out.bin
Drops what overlaps the OSM buildings, parks and other footprints, keeps every wall behind the
sidewalk line and marks the wall that faces the street.
Format, per building: varints  n*2+front, height (1/4 m), then n points as zigzag deltas in 1/4 m
(the first point is relative to the first point of the building before). With front=1 the first
edge (points 0-1) is the one on the street.
"""
import sys, json, math, csv, collections
import numpy as np
from PIL import Image, ImageDraw
from utm import utm
csv.field_size_limit(10**8)
src, hfile, wfile, out = sys.argv[1:5]
LAT0, LON0 = -24.79, -65.405
KZ = 111320.0
KX = KZ * math.cos(math.radians(LAT0))
wd = json.load(open(wfile, encoding="utf8"))
el = wd["elevation"]
HX, HZ = el["maxX"] - 12, el["maxZ"] - 12
OX, OZ = 3100, 3620
W, H = OX * 2, OZ * 2

z = np.load(hfile); hgt = z["a"][1]; pres = z["a"][2]; UX, UY = z["o"]
# local metres -> UTM: least squares, the area is small
g = [(x, y) for x in range(-3000, 3001, 1000) for y in range(-3500, 3501, 1000)]
A = np.array([[x, y, 1, x * y, x * x, y * y] for x, y in g], float)
B = np.array([utm(LAT0 - y / KZ, LON0 + x / KX, 20) for x, y in g])
C, *_ = np.linalg.lstsq(A, B, rcond=None)
print("utm error m", np.abs(A @ C - B).max())

def poly_area(p):
    a = 0
    for i in range(len(p)):
        x1, y1 = p[i]; x2, y2 = p[(i + 1) % len(p)]
        a += x1 * y2 - x2 * y1
    return a / 2

occ = Image.new("L", (W, H), 0); d = ImageDraw.Draw(occ)
for b in wd["buildings"]:
    d.polygon([(x + OX, y + OZ) for x, y in b["pts"]], fill=1, outline=1)
for p in wd["parks"]:
    xs = [q[0] for q in p["pts"]]; ys = [q[1] for q in p["pts"]]
    if len(xs) > 2 and max(xs) - min(xs) < 700 and max(ys) - min(ys) < 700:
        d.polygon([(x + OX, y + OZ) for x, y in p["pts"]], fill=2)
occ = np.array(occ)

segs = []; CELL = 30; grid = collections.defaultdict(list)
near = Image.new("L", (W, H), 0); d = ImageDraw.Draw(near)
AVE = {"motorway", "trunk", "primary", "secondary"}
for r in wd["roads"]:
    c = r["cls"]; ave = c in AVE
    hw = 6.5 if c in ("trunk", "primary") else 5.6 if ave else 4.4 if c == "tertiary" else 2.9 if c == "service" else 3.9
    clear = hw + (0.6 if c == "service" else 3.2 if ave else 2.6) + 0.2
    for (ax, ay), (bx, by) in zip(r["pts"], r["pts"][1:]):
        if math.hypot(bx - ax, by - ay) < 0.05: continue
        s = (ax, ay, bx, by, clear, c == "service"); k = len(segs); segs.append(s); m = clear + 6
        for i in range(int((min(ax, bx) - m) // CELL), int((max(ax, bx) + m) // CELL) + 1):
            for j in range(int((min(ay, by) - m) // CELL), int((max(ay, by) + m) // CELL) + 1): grid[i, j].append(s)
        q = m + 1
        d.line([(ax + OX, ay + OZ), (bx + OX, by + OZ)], fill=1, width=int(2 * q))
        for x, y in ((ax, ay), (bx, by)): d.ellipse([x + OX - q, y + OZ - q, x + OX + q, y + OZ + q], fill=1)
near = np.array(near)

def isnear(x, y): return near[min(H - 1, max(0, int(y + OZ))), min(W - 1, max(0, int(x + OX)))]
def closest(x, y, only_streets=False):
    """(distance minus clearance, foot x, foot y, seg) of the road that presses most on the point"""
    best = (1e9, 0, 0, None)
    for s in grid.get((int(x // CELL), int(y // CELL)), ()):
        if only_streets and s[5]: continue
        ax, ay, bx, by, cl, _ = s; dx, dy = bx - ax, by - ay
        t = max(0, min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)))
        fx, fy = ax + dx * t, ay + dy * t; v = math.hypot(x - fx, y - fy) - cl
        if v < best[0]: best = (v, fx, fy, s)
    return best

def simplify(p, tol=0.35):
    p = [q for i, q in enumerate(p) if math.dist(q, p[i - 1]) > 0.4]
    ch = True
    while ch and len(p) > 3:
        ch = False
        for i in range(len(p)):
            a, b, c = p[i - 1], p[i], p[(i + 1) % len(p)]
            L = math.dist(a, c)
            if L < 1e-6 or abs((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / L < tol:
                p.pop(i); ch = True; break
    return p

rows = []
for r in csv.reader(open(src, encoding="utf8")):
    g = r[4]
    if not g.startswith("POLYGON"): continue
    ring = g[g.index("((") + 2:].split(")")[0]
    p = []
    for t in ring.split(","):
        lo, la = t.split(); p.append(((float(lo) - LON0) * KX, -(float(la) - LAT0) * KZ))
    p.pop()
    if any(abs(x) > HX or abs(y) > HZ for x, y in p): continue
    rows.append((float(r[3]), p))
rows.sort(key=lambda r: -r[0])
st = collections.Counter(leidos=len(rows)); res = []
for conf, p in rows:
    p = simplify(p)
    a0 = abs(poly_area(p)) if len(p) > 2 else 0
    if a0 < 22: st["muy chicos"] += 1; continue
    cx = sum(q[0] for q in p) / len(p); cy = sum(q[1] for q in p) / len(p)
    if any(isnear(*q) for q in p):
        if closest(cx, cy)[0] < 0.5: st["sobre la calle"] += 1; continue
        for _ in range(3):
            moved = False
            for i, (x, y) in enumerate(p):
                v, fx, fy, s = closest(x, y)
                if v >= 0: continue
                # push to the side of the road where the middle of the building is
                ax, ay, bx, by, cl, _s = s; L = math.hypot(bx - ax, by - ay); nx, ny = -(by - ay) / L, (bx - ax) / L
                if (cx - ax) * nx + (cy - ay) * ny < 0: nx, ny = -nx, -ny
                k = cl + 0.05 - ((x - ax) * nx + (y - ay) * ny)
                if k > 0: p[i] = (x + nx * k, y + ny * k); moved = True
            if not moved: break
        p = simplify(p)
        bad = len(p) < 3 or abs(poly_area(p)) < max(22, 0.5 * a0)
        if not bad:
            for i in range(len(p)):
                a, b = p[i - 1], p[i]; n = max(1, int(math.dist(a, b)))
                if any(closest(a[0] + (b[0] - a[0]) * t / n, a[1] + (b[1] - a[1]) * t / n)[0] < -0.5 for t in range(n + 1)): bad = True; break
        if bad: st["sobre la calle"] += 1; continue
    x0 = int(min(q[0] for q in p) + OX); y0 = int(min(q[1] for q in p) + OZ)
    w = int(max(q[0] for q in p) + OX) - x0 + 1; h = int(max(q[1] for q in p) + OZ) - y0 + 1
    im = Image.new("1", (w, h), 0); ImageDraw.Draw(im).polygon([(q[0] + OX - x0, q[1] + OZ - y0) for q in p], fill=1)
    m = np.array(im); n = int(m.sum())
    if n < 8: st["muy chicos"] += 1; continue
    o = occ[y0:y0 + h, x0:x0 + w]; v = o[m]
    if (v == 1).sum() > 0.2 * n: st["ya estaban (OSM)"] += 1; continue
    if (v == 2).sum() > 0.5 * n: st["en plazas"] += 1; continue
    if (v == 3).sum() > 0.25 * n: st["encimados"] += 1; continue
    o[m] = 3
    yy, xx = np.nonzero(m); lx = xx + x0 - OX + 0.5; ly = yy + y0 - OZ + 0.5
    M = np.stack([lx, ly, np.ones(n), lx * ly, lx * lx, ly * ly], 1) @ C
    ui = np.clip((M[:, 0] - UX).astype(int), 0, hgt.shape[1] - 1); vi = np.clip((UY - M[:, 1]).astype(int), 0, hgt.shape[0] - 1)
    hh = hgt[vi, ui]; ok = pres[vi, ui] > 0.25
    ht = float(np.percentile(hh[ok], 65)) if ok.sum() > 4 else 0.0
    if ht < 2: st["sin altura"] += 1
    if poly_area(p) < 0: p = p[::-1]
    # wall on the street: longest one, parallel and close to a sidewalk line
    best = (4.5, -1)
    for i in range(len(p)):
        a, b = p[i], p[(i + 1) % len(p)]; L = math.dist(a, b)
        if L <= best[0]: continue
        mx, my = (a[0] + b[0]) / 2, (a[1] + b[1]) / 2
        if not isnear(mx, my): continue
        v, fx, fy, s = closest(mx, my, True)
        if s is None or v > 4: continue
        sl = math.hypot(s[2] - s[0], s[3] - s[1])
        if abs((b[0] - a[0]) * (s[2] - s[0]) + (b[1] - a[1]) * (s[3] - s[1])) / (L * sl) < 0.94: continue
        # outward normal (area > 0 here) has to look at the road
        if ((b[1] - a[1]) * (fx - mx) - (b[0] - a[0]) * (fy - my)) <= 0: continue
        best = (L, i)
    if best[1] >= 0: p = p[best[1]:] + p[:best[1]]; st["con frente a la calle"] += 1
    res.append((p, ht, best[1] >= 0)); st["quedan"] += 1
print(dict(st))
hs = np.array([r[1] for r in res]); print("alturas", np.percentile(hs, [1, 10, 25, 50, 75, 90, 99, 99.9]), hs.max())
print("puntos", sum(len(r[0]) for r in res) / len(res))
res.sort(key=lambda r: (int(r[0][0][0] // 100), int(r[0][0][1] // 100)))
buf = bytearray()
def vi(n):
    while n > 127: buf.append(n & 127 | 128); n >>= 7
    buf.append(n)
def zz(n): vi(n * 2 if n >= 0 else -n * 2 - 1)
fx = fy = 0; vi(len(res))
for p, ht, fr in res:
    vi(len(p) * 2 + fr); vi(round(ht * 4)); x, y = fx, fy
    for i, q in enumerate(p):
        X, Y = round(q[0] * 4), round(q[1] * 4); zz(X - x); zz(Y - y); x, y = X, Y
        if i == 0: fx, fy = X, Y
open(out, "wb").write(buf); print("bytes", len(buf))
img = np.zeros((H, W, 3), np.uint8) + 235; img[near == 1] = (215, 215, 205); img[occ == 1] = (70, 90, 170); img[occ == 2] = (130, 190, 120); img[occ == 3] = (200, 80, 50)
Image.fromarray(img).save(sys.argv[5]) if len(sys.argv) > 5 else None
