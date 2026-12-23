# Iglesia San Francisco (Salta) for GTA Salta, built with code: numpy only.
# Metres, +Y up. The facade stands on z = 0 and looks to -Z; the nave runs to +Z. Seen from the street
# +X is on the left, so the bell tower is at -X.
# Run:  python san_francisco.py san-francisco-sin-comprimir.glb ; see assets/monumentos/CREDITS.md
import json, math, struct, sys
import numpy as np

lin = lambda r, g, b: np.array([r, g, b]) ** 2.2
RED, DEEP = lin(0.6, 0.2, 0.15), lin(0.48, 0.16, 0.13)
GOLD, PALE = lin(0.87, 0.64, 0.29), lin(0.93, 0.76, 0.46)
WHITE, STONE = lin(0.88, 0.86, 0.82), lin(0.66, 0.5, 0.41)
DARK, IRON, BRONZE = lin(0.13, 0.1, 0.1), lin(0.12, 0.12, 0.13), lin(0.33, 0.42, 0.38)
LIT = lin(1, 0.8, 0.45)
TAU = math.tau


class Model:
    def __init__(self):
        self.parts = {"frente": [], "nave": [], "luz": []}
        self.part = "frente"
        self.m = np.eye(4)

    # draw `fn` moved and turned (quarter turns for the four faces of the tower)
    def at(self, x, y, z, turn, fn):
        old = self.m
        c, s = math.cos(turn), math.sin(turn)
        self.m = old @ np.array([[c, 0, s, x], [0, 1, 0, y], [-s, 0, c, z], [0, 0, 0, 1.0]])
        fn()
        self.m = old

    def tris(self, p, n, color, part=None):
        part = part or self.part
        p, n = np.asarray(p, float).reshape(-1, 3), np.asarray(n, float).reshape(-1, 3)
        self.parts[part].append((p @ self.m[:3, :3].T + self.m[:3, 3], n @ self.m[:3, :3].T, np.tile(color, (len(p), 1))))

    # flat polygon (convex, any order of turn), facing n
    def face(self, pts, n, color, part=None):
        pts = [np.array(q, float) for q in pts]
        n = np.array(n, float)
        out = []
        for i in range(1, len(pts) - 1):
            t = [pts[0], pts[i], pts[i + 1]]
            if np.cross(t[1] - t[0], t[2] - t[0]) @ n < 0:
                t = [t[0], t[2], t[1]]
            out += t
        self.tris(out, [n] * len(out), color, part)

    def box(self, x0, x1, y0, y1, z0, z1, color, skip=""):
        X, Y, Z = (x0, x1), (y0, y1), (z0, z1)
        if "-x" not in skip: self.face([(x0, y, z) for y, z in ((y0, z0), (y1, z0), (y1, z1), (y0, z1))], (-1, 0, 0), color)
        if "+x" not in skip: self.face([(x1, y, z) for y, z in ((y0, z0), (y1, z0), (y1, z1), (y0, z1))], (1, 0, 0), color)
        if "-y" not in skip: self.face([(x, y0, z) for x, z in ((x0, z0), (x1, z0), (x1, z1), (x0, z1))], (0, -1, 0), color)
        if "+y" not in skip: self.face([(x, y1, z) for x, z in ((x0, z0), (x1, z0), (x1, z1), (x0, z1))], (0, 1, 0), color)
        if "-z" not in skip: self.face([(x, y, z0) for x, y in ((x0, y0), (x1, y0), (x1, y1), (x0, y1))], (0, 0, -1), color)
        if "+z" not in skip: self.face([(x, y, z1) for x, y in ((x0, y0), (x1, y0), (x1, y1), (x0, y1))], (0, 0, 1), color)

    # turned shape: profile [(radius, y)...]; `flat` gives facets (octagons)
    def lathe(self, x, z, prof, color, n=10, flat=False, phase=0.0, part=None):
        a = np.arange(n + 1) / n * TAU + phase
        P, N = [], []
        for (r0, y0), (r1, y1) in zip(prof, prof[1:]):
            dr, dy = r1 - r0, y1 - y0
            l = math.hypot(dr, dy)
            if l < 1e-6:
                continue
            ny, nr = -dr / l, dy / l
            for i in range(n):
                q = [(x + math.cos(t) * r, y, z + math.sin(t) * r) for t, r, y in ((a[i], r0, y0), (a[i], r1, y1), (a[i + 1], r1, y1), (a[i + 1], r0, y0))]
                am = (a[i] + a[i + 1]) / 2
                m = [(math.cos(t) * nr, ny, math.sin(t) * nr) for t in ((am,) * 4 if flat else (a[i], a[i], a[i + 1], a[i + 1]))]
                for t in ((0, 1, 2), (0, 2, 3)):
                    if len({q[k] for k in t}) < 3:
                        continue
                    P += [q[k] for k in t]
                    N += [m[k] for k in t]
        self.tris(P, N, color, part)

    # outline in x-y pushed from z0 (front) to z1
    def prism(self, pts, z0, z1, color, fan=True):
        c = np.mean(pts, axis=0)
        n = len(pts)
        for i in range(n):
            (ax, ay), (bx, by) = pts[i], pts[(i + 1) % n]
            nn = np.array([by - ay, ax - bx, 0.0])
            l = np.linalg.norm(nn)
            if l < 1e-6:
                continue
            nn /= l
            if nn[0] * ((ax + bx) / 2 - c[0]) + nn[1] * ((ay + by) / 2 - c[1]) < 0:
                nn = -nn
            self.face([(ax, ay, z0), (bx, by, z0), (bx, by, z1), (ax, ay, z1)], nn, color)
            if fan:
                self.face([(c[0], c[1], z0), (ax, ay, z0), (bx, by, z0)], (0, 0, -1), color)

    # band that follows a line in x-y (mouldings of arches, scrolls)
    def band(self, line, wide, z0, z1, color):
        line = np.array(line, float)
        d = np.gradient(line, axis=0)
        d /= np.linalg.norm(d, axis=1, keepdims=True) + 1e-9
        off = np.stack([-d[:, 1], d[:, 0]], 1) * wide / 2
        a, b = line + off, line - off
        for i in range(len(line) - 1):
            self.face([(*a[i], z0), (*a[i + 1], z0), (*b[i + 1], z0), (*b[i], z0)], (0, 0, -1), color)
            for e, sg in ((a, 1), (b, -1)):
                self.face([(*e[i], z0), (*e[i + 1], z0), (*e[i + 1], z1), (*e[i], z1)], (*(off[i] * sg / (wide / 2)), 0), color)

    # ---------- orders ----------
    def column(self, x, z, y0, y1, r, rich=True):
        h = y1 - y0
        self.box(x - r * 1.4, x + r * 1.4, y0, y0 + r * 0.5, z - r * 1.4, z + r * 1.4, WHITE, "-y")
        self.lathe(x, z, [(r * 1.35, y0 + r * 0.5), (r * 1.3, y0 + r * 0.8), (r, y0 + r), (r * 1.02, y0 + h * 0.4), (r * 0.86, y1 - r * (2.4 if rich else 0.9))], WHITE, 12)
        if rich:  # leafy capital
            y = y1 - r * 2.4
            self.lathe(x, z, [(r * 1.0, y), (r * 1.25, y + r * 0.6), (r * 0.98, y + r * 0.75), (r * 1.4, y + r * 1.5), (r * 1.05, y + r * 1.6), (r * 1.55, y + r * 2.1)], WHITE, 12)
            self.box(x - r * 1.4, x + r * 1.4, y1 - r * 0.32, y1, z - r * 1.4, z + r * 1.4, WHITE)
        else:
            self.lathe(x, z, [(r * 0.86, y1 - r * 0.9), (r * 1.25, y1 - r * 0.5), (r * 1.25, y1 - r * 0.35)], WHITE, 12)
            self.box(x - r * 1.35, x + r * 1.35, y1 - r * 0.35, y1, z - r * 1.35, z + r * 1.35, WHITE)

    # entablature around a box: architrave, frieze, stepped cornice. sides says where it sticks out
    def entablature(self, x0, x1, y0, y1, z0, z1, frieze=RED, out=0.55, ornament=True, back=False):
        h = y1 - y0
        for a, b, o, col in ((0, 0.24, 0.08, GOLD), (0.24, 0.3, 0.16, PALE), (0.3, 0.62, 0.04, frieze), (0.62, 0.72, 0.18, PALE), (0.72, 0.84, 0.6, GOLD), (0.84, 0.94, 0.82, PALE), (0.94, 1.0, 1.0, GOLD)):
            e = out * o
            self.box(x0 - e, x1 + e, y0 + h * a, y0 + h * b, z0 - e, z1 + (e if back else 0), col)
        # dentils under the cornice, and the white scrolls of the frieze
        n = max(2, int((x1 - x0) / 0.42))
        for i in range(n):
            x = x0 + (i + 0.5) * (x1 - x0) / n
            self.box(x - 0.1, x + 0.1, y0 + h * 0.63, y0 + h * 0.72, z0 - out * 0.5, z0, PALE, "+z+y")
        if ornament:
            n = max(1, int((x1 - x0) / 0.62))
            for i in range(n):
                x = x0 + (i + 0.5) * (x1 - x0) / n
                r = h * 0.105
                line = [(x + math.cos(t) * r * (1 - t / 9) * (1 if i % 2 else -1), y0 + h * 0.46 + math.sin(t) * r * (1 - t / 9)) for t in np.linspace(0, 5.2, 8)]
                self.band(line, 0.09, z0 - 0.1, z0, WHITE)

    def balustrade(self, x0, x1, y, z, h=0.95, posts=(), urns=True):
        self.box(x0, x1, y, y + h * 0.16, z - 0.17, z + 0.17, GOLD)
        self.box(x0, x1, y + h * 0.84, y + h, z - 0.2, z + 0.2, GOLD)
        for p in posts:
            self.box(p - 0.24, p + 0.24, y, y + h * 1.04, z - 0.23, z + 0.23, RED)
            self.box(p - 0.13, p + 0.13, y + h * 0.22, y + h * 0.78, z - 0.26, z, WHITE, "+z")
        n = max(1, int((x1 - x0) / 0.36))
        for i in range(n):
            x = x0 + (i + 0.5) * (x1 - x0) / n
            if any(abs(x - p) < 0.34 for p in posts):
                continue
            self.lathe(x, z, [(0.05, y + h * 0.16), (0.11, y + h * 0.36), (0.045, y + h * 0.62), (0.08, y + h * 0.84)], GOLD, 6)

    def urn(self, x, y, z, s=1.0, color=WHITE):
        self.lathe(x, z, [(0.2 * s, y), (0.2 * s, y + 0.15 * s), (0.09 * s, y + 0.3 * s), (0.24 * s, y + 0.6 * s), (0.2 * s, y + 0.78 * s), (0.08 * s, y + 0.86 * s), (0.15 * s, y + 1.05 * s), (0.05 * s, y + 1.2 * s), (0.08 * s, y + 1.35 * s), (0, y + 1.55 * s)], color, 8)

    # wall with an arched opening that can be seen through
    def arched_wall(self, x0, x1, y0, y1, z0, z1, cx, w, spring, color, trim=GOLD, seg=12):
        r = w / 2
        self.box(x0, cx - r, y0, y1, z0, z1, color, "-y")
        self.box(cx + r, x1, y0, y1, z0, z1, color, "-y")
        a = np.linspace(math.pi, 0, seg + 1)
        pt = [(cx + math.cos(t) * r, spring + math.sin(t) * r) for t in a]
        for (ax, ay), (bx, by) in zip(pt, pt[1:]):
            for z, nz in ((z0, -1), (z1, 1)):
                self.face([(ax, ay, z), (bx, by, z), (bx, y1, z), (ax, y1, z)], (0, 0, nz), color)
            m = np.array([cx - (ax + bx) / 2, spring - (ay + by) / 2, 0])
            self.face([(ax, ay, z0), (bx, by, z0), (bx, by, z1), (ax, ay, z1)], m / np.linalg.norm(m), trim)
        self.face([(cx - r, y1, z0), (cx + r, y1, z0), (cx + r, y1, z1), (cx - r, y1, z1)], (0, 1, 0), color)
        # moulding of the arch, its key stone and its two small pilasters
        ring = [(cx + math.cos(t) * (r + 0.17), spring + math.sin(t) * (r + 0.17)) for t in a]
        self.band(ring, 0.34, z0 - 0.16, z0, trim)
        for s in (-1, 1):
            c = cx + s * (r + 0.17)
            self.box(c - 0.17, c + 0.17, y0, spring, z0 - 0.12, z0, trim, "+z")
            self.box(c - 0.24, c + 0.24, spring - 0.2, spring + 0.04, z0 - 0.22, z0, PALE, "+z")
        self.prism([(cx - 0.16, spring + r - 0.02), (cx + 0.16, spring + r - 0.02), (cx + 0.24, spring + r + 0.5), (cx - 0.24, spring + r + 0.5)], z0 - 0.26, z0, PALE)

    def garland(self, x0, x1, y, sag, z):
        t = np.linspace(0, 1, 9)
        self.band([(x0 + (x1 - x0) * a, y - math.sin(a * math.pi) * sag) for a in t], 0.17, z - 0.12, z, WHITE)
        for x in (x0, x1):
            self.lathe_front(x, y, z, 0.17, WHITE)

    # small boss on a wall
    def lathe_front(self, x, y, z, r, color, deep=0.14, n=10):
        a = np.linspace(0, TAU, n + 1)
        for i in range(n):
            p = [(x + math.cos(t) * r, y + math.sin(t) * r, z) for t in a[i:i + 2]]
            m = a[i] + math.pi / n
            self.face([(x, y, z - deep), *p], np.array([math.cos(m) * 0.6, math.sin(m) * 0.6, -0.8]), color)

    def cross(self, x, y, z, h):
        self.lathe(x, z, [(0.05, y), (0.05, y + h)], IRON, 6)
        self.box(x - h * 0.27, x + h * 0.27, y + h * 0.62, y + h * 0.62 + 0.1, z - 0.05, z + 0.05, IRON)
        for px, py in ((-h * 0.27, h * 0.65), (h * 0.27, h * 0.65), (0, h)):
            self.lathe(x + px, z, [(0, y + py - 0.14), (0.13, y + py), (0, y + py + 0.14)], IRON, 6)


M = Model()


# ------------------------------------------------------------------ facade
W = 9.75  # half width
def facade():
    m = M
    # steps and stone base
    for i in range(4):
        m.box(-W - 0.2, W + 0.2, -0.6, 1.0 - i * 0.25, -2.7 - i * 0.42, 0, STONE, "+z")
    Y0, Y1, Y2 = 1.0, 9.6, 11.7     # ground floor: floor, top of the columns, top of the entablature
    V0, V1, V2 = 12.7, 19.6, 21.4   # upper floor
    arches = ((0, 3.3, 6.0), (-6.0, 2.3, 4.9), (6.0, 2.3, 4.9))
    # porch: three open arches, a dark hall behind with its doors
    for (cx, w, sp), (x0, x1) in zip(arches, ((-3.6, 3.6), (-W, -3.6), (3.6, W))):
        m.arched_wall(x0, x1, Y0, Y1, -0.75, 0.0, cx, w, sp, RED)
        # drapes under the arch, as the real plaster ones
        for s in (-1, 1):
            m.band([(cx + s * w * (0.02 + 0.46 * t), sp + w * 0.42 - 0.1 - t * t * w * 0.55 - t * 0.5) for t in np.linspace(0, 1, 7)], w * 0.13, -0.45, -0.3, WHITE)
        m.box(cx - w * 0.36, cx + w * 0.36, Y0, sp - 0.9, 1.6, 1.8, lin(0.3, 0.17, 0.1), "+z-y")
        m.garland(cx - w * 0.42, cx, Y1 - 0.7 + (0.25 if cx else 0), 0.45, -0.75)
        m.garland(cx, cx + w * 0.42, Y1 - 0.7 + (0.25 if cx else 0), 0.45, -0.75)
    m.box(-W, W, Y0, Y1, 1.8, 2.2, DARK)
    for s in (-1, 1):
        m.box(*sorted((s * (W - 0.4), s * (W + 0.02))), -0.6, V2, -0.5, 2.4, RED)
    m.box(-W, W, Y1 - 0.3, Y1, 0, 2.2, DARK)
    # columns in pairs on stone pedestals; the middle bay steps forward
    front = [(-4.2, -2.0), (-3.0, -2.0), (3.0, -2.0), (4.2, -2.0), (-W + 0.55, -1.35), (-W + 1.75, -1.35), (W - 0.55, -1.35), (W - 1.75, -1.35)]
    for x, z in front:
        m.box(x - 0.6, x + 0.6, 0.6, 2.1, z - 0.6, 0, STONE)
        m.column(x, z, 2.1, Y1, 0.42)
    m.entablature(-W, W, Y1, Y2, -1.55, 0, GOLD, 0.6, ornament=False)
    m.entablature(-4.7, 4.7, Y1, Y2, -2.3, -1.0, GOLD, 0.6, ornament=False)
    # pediment
    ped = [(-5.3, Y2), (5.3, Y2), (0, Y2 + 2.5)]
    m.prism([(-4.5, Y2), (4.5, Y2), (0, Y2 + 2.1)], -2.35, -0.9, RED)
    for s in (-1, 1):
        m.band([(s * 5.4, Y2 + 0.12), (s * 2.7, Y2 + 1.36), (0, Y2 + 2.6)], 0.42, -2.95, -0.9, GOLD)
    m.lathe_front(0, Y2 + 0.95, -2.35, 0.55, GOLD, 0.2)
    for s in (-1, 1):
        for k, r in ((1.15, 0.36), (1.95, 0.26), (2.6, 0.18)):
            m.band([(s * k + math.cos(t) * r * (1 - t / 8), Y2 + 0.55 + math.sin(t) * r * (1 - t / 8)) for t in np.linspace(0, 5.5, 9)], 0.1, -2.45, -2.35, WHITE)
    # upper floor
    m.box(-W, W, Y2, V0, -1.0, 0, RED)
    for (cx, w, sp), (x0, x1) in zip(((0, 3.2, 16.3), (-6.0, 2.3, 15.9), (6.0, 2.3, 15.9)), ((-3.6, 3.6), (-W, -3.6), (3.6, W))):
        m.arched_wall(x0, x1, V0, V1, -0.55, 0.3, cx, w, sp, RED)
        r = w / 2
        pts = [(cx - r, V0)] + [(cx + math.cos(t) * r, sp + math.sin(t) * r) for t in np.linspace(math.pi, 0, 13)] + [(cx + r, V0)]
        for a, b in zip(pts, pts[1:]):  # lit glass, wooden bars
            m.face([(cx, sp, 0.25), (*a, 0.25), (*b, 0.25)], (0, 0, -1), LIT, "luz")
        m.face([(cx - r, V0, 0.25), (cx + r, V0, 0.25), (cx, sp, 0.25)], (0, 0, -1), LIT, "luz")
        for k in (-0.5, 0, 0.5):
            m.box(cx + k * w * 0.62 - 0.05, cx + k * w * 0.62 + 0.05, V0, sp + r * (0.75 if k else 0.97), 0.12, 0.2, IRON)
        for y in (V0 + 1.6, sp - 0.3):
            m.box(cx - r, cx + r, y, y + 0.1, 0.12, 0.2, IRON)
        m.garland(cx - r * 0.95, cx + r * 0.95, V1 - 0.45, 0.4, -0.55)
    for s in (-1, 1):
        m.balustrade(s * 6.0 - 1.35, s * 6.0 + 1.35, V0 - 0.85, -1.15, 0.95)
    for x, z in [(-4.0, -1.1), (-3.0, -1.1), (3.0, -1.1), (4.0, -1.1), (-W + 0.5, -0.8), (W - 0.5, -0.8)]:
        m.box(x - 0.52, x + 0.52, Y2, V0, z - 0.52, 0, RED)
        m.column(x, z, V0, V1, 0.36)
    m.entablature(-W, W, V1, V2, -1.0, 0.3, RED, 0.6)
    m.entablature(-4.5, 4.5, V1, V2, -1.5, -0.6, RED, 0.6)
    # attic: emblem between two pairs of columns, curved top, scrolls and urns
    A0, A1 = V2 + 0.55, V2 + 4.7
    m.box(-W, W, V2, A0, -0.6, 0.6, RED)
    m.box(-W - 0.1, W + 0.1, A0, A0 + 0.2, -0.75, 0.75, GOLD)
    m.box(-3.4, 3.4, A0, A1, -0.6, 0.8, RED)
    for x in (-3.0, -2.25, 2.25, 3.0):
        m.column(x, -0.95, A0 + 0.2, A1, 0.27)
    m.entablature(-3.4, 3.4, A1, A1 + 0.95, -1.05, 0.8, RED, 0.45, ornament=False, back=True)
    top = A1 + 0.95
    m.prism([(math.cos(t) * 3.4, top + math.sin(t) * 1.5) for t in np.linspace(0, math.pi, 13)], -1.0, 0.8, RED)
    m.band([(math.cos(t) * 3.65, top + 0.08 + math.sin(t) * 1.65) for t in np.linspace(0, math.pi, 15)], 0.38, -1.5, 1.0, GOLD)
    m.lathe(0, -0.2, [(0.6, top + 1.7), (0.35, top + 2.1), (0.62, top + 2.6), (0.3, top + 3.0), (0.36, top + 3.3), (0.1, top + 3.6)], PALE, 12)
    m.cross(0, top + 3.5, -0.2, 2.7)
    # the Franciscan arms: a cross and two crossed arms
    cy = (A0 + A1) / 2 + 0.1
    for r, wd, col in ((1.62, 0.2, WHITE), (1.36, 0.26, GOLD)):
        m.band([(math.cos(t) * r, cy + math.sin(t) * r) for t in np.linspace(0, TAU, 25)], wd, -0.85, -0.6, col)
    m.box(-0.1, 0.1, cy - 0.5, cy + 1.05, -0.86, -0.6, GOLD)
    m.box(-0.45, 0.45, cy + 0.45, cy + 0.63, -0.86, -0.6, GOLD)
    for s in (-1, 1):
        m.band([(-s * 0.95, cy - 0.75), (0, cy - 0.15), (s * 0.7, cy + 0.32)], 0.34, -0.82 - 0.07 * s, -0.6, GOLD)
        m.lathe_front(s * 0.82, cy + 0.4, -0.75, 0.22, GOLD, 0.2)
        # big side scrolls
        c = s * 5.15
        m.band([(s * (3.5 + 3.0 * t), A0 + 0.35 + 2.5 * (1 - t) ** 2.2) for t in np.linspace(0, 1, 10)], 0.5, -0.45, 0.45, GOLD)
        m.prism([(s * 3.4, A0 + 0.2), (s * 6.3, A0 + 0.2), (s * 5.0, A0 + 0.75), (s * 4.1, A0 + 1.6), (s * 3.4, A0 + 2.7)], -0.3, 0.3, RED)
        m.band([(s * 6.5 + math.cos(t) * 0.55 * (1 - t / 9), A0 + 0.75 + math.sin(t) * 0.55 * (1 - t / 9)) for t in np.linspace(0, 6.6, 14)], 0.2, -0.5, 0.45, GOLD)
        for x in (W - 0.5, W - 1.7):
            m.urn(s * x, A0 + 0.2, -0.3, 1.9 if x > W - 1 else 1.0)
        m.urn(s * 4.0, A0 + 0.2, -0.95, 1.0)


# ------------------------------------------------------------------ bell tower
def tower():
    m = M
    quarter = lambda fn: [m.at(0, 0, 0, k * math.pi / 2, fn) for k in range(4)]
    m.box(-4.75, 4.75, -1, 1.9, -4.75, 4.75, STONE)
    m.box(-4.85, 4.85, 1.75, 1.95, -4.85, 4.85, STONE)
    # y0 floor, y1 top of columns, y2 top of cornice, half width, column radius
    levels = [(1.95, 11.9, 14.2, 3.85, 0.46), (15.3, 23.3, 25.4, 3.3, 0.38), (26.4, 32.7, 34.5, 2.85, 0.31), (35.4, 40.6, 42.2, 2.42, 0.26)]
    for i, (y0, y1, y2, h, r) in enumerate(levels):
        out = r * 1.15
        if i < 2:
            m.box(-h, h, y0 - 1.2, y1, -h, h, RED)
        else:
            for sx in (-1, 1):
                for sz in (-1, 1):
                    m.box(*sorted((sx * h * 0.62, sx * h)), y0 - 1.2, y1, *sorted((sz * h * 0.62, sz * h)), RED)
            m.box(-h, h, y0 - 1.2, y0 + 0.05, -h, h, RED)
            # the bell and its beam, with a warm light inside at night
            m.lathe(0, 0, [(0.75, y0 + 1.5), (0.6, y0 + 1.9), (0.42, y0 + 2.6), (0.3, y0 + 2.9), (0, y0 + 3.0)], BRONZE, 12)
            m.box(-h * 0.8, h * 0.8, y0 + 3.0, y0 + 3.25, -0.13, 0.13, DARK)
            m.face([(-h * 0.9, y1 - 0.05, -h * 0.9), (h * 0.9, y1 - 0.05, -h * 0.9), (h * 0.9, y1 - 0.05, h * 0.9), (-h * 0.9, y1 - 0.05, h * 0.9)], (0, -1, 0), LIT, "luz")

        def side():
            z = -h
            for x in (-h * 0.94, -h * 0.55, h * 0.55, h * 0.94):
                m.column(x, z - r * 0.75, y0, y1, r, rich=i > 0)
            if i == 0:
                m.box(-h * 0.4, h * 0.4, y0 + 0.9, y1 - 1.0, z - 0.06, z, DEEP, "+z")
                # shield with flags over the dedication plaque
                m.box(-1.15, 1.15, y0 + 1.3, y0 + 2.5, z - 0.2, z, GOLD, "+z")
                m.box(-0.95, 0.95, y0 + 1.48, y0 + 2.32, z - 0.25, z, WHITE, "+z")
                m.box(-1.3, 1.3, y0 + 2.75, y0 + 2.95, z - 0.25, z, GOLD, "+z")
                m.prism([(-0.55, y0 + 4.3), (0.55, y0 + 4.3), (0.5, y0 + 3.5), (0, y0 + 3.05), (-0.5, y0 + 3.5)], z - 0.25, z, GOLD)
                m.lathe_front(0, y0 + 4.65, z - 0.05, 0.33, GOLD, 0.2, 12)
                for s in (-1, 1):
                    for q in (0.6, 0.95, 1.3):
                        m.band([(s * 0.25, y0 + 3.2), (s * (0.4 + q * 0.75), y0 + 4.75 - q * 0.75)], 0.13, z - 0.2, z, GOLD)
            elif i == 1:
                m.box(-h * 0.42, h * 0.42, y0 + 0.5, y0 + 2.7, z - 0.05, z, DEEP, "+z")
                m.box(-h * 0.46, h * 0.46, y0 + 2.9, y0 + 3.12, z - 0.12, z, GOLD, "+z")
                cy = y0 + 5.4
                m.prism([(math.cos(t) * 0.92, cy + math.sin(t) * 1.25) for t in np.linspace(0, TAU, 17)[:-1]], z - 0.1, z, DEEP)
                m.band([(math.cos(t) * 1.02, cy + math.sin(t) * 1.35) for t in np.linspace(0, TAU, 21)], 0.26, z - 0.22, z, GOLD)
                for t in np.linspace(0, TAU, 9)[:-1]:
                    m.lathe_front(math.cos(t) * 1.25, cy + math.sin(t) * 1.6, z - 0.02, 0.24, GOLD, 0.2, 7)
            else:
                m.arched_wall(-h * 0.63, h * 0.63, y0, y1, z, z + h * 0.36, 0, h * 0.74, y0 + (y1 - y0) * 0.58, RED, GOLD, 10)
                m.balustrade(-h * 0.36, h * 0.36, y0, z + 0.15, 0.85)
            o = r * 1.5
            m.entablature(-h - o, h + o, y1, y2, -h - o, 0, GOLD if i == 0 else RED, 0.62 - i * 0.07, ornament=i > 0)
            if i == 0:
                for x in np.linspace(-h, h, 9):
                    m.box(x - 0.24, x + 0.24, y1 + 0.74, y1 + 1.36, -h - o - 0.12, -h, PALE, "+z")
                    m.lathe_front(x, y1 + 1.05, -h - o - 0.12, 0.15, WHITE, 0.08, 6)
            if i < 3:
                e = h + o * 0.75
                m.balustrade(-e, e, y2, -e, 1.0, posts=(-e, -h * 0.55, h * 0.55, e))
                m.urn(-e, y2 + 1.04, -e, 1.0 - i * 0.12)
                for x in (-h * 0.55, h * 0.55):
                    m.urn(x, y2 + 1.04, -e, 0.8 - i * 0.1)
            else:
                m.urn(-h - o * 0.6, y2, -h - o * 0.6, 0.95)

        quarter(side)
        m.box(-h, h, y1, y2, -h, h, RED)
    # octagonal crown
    p = TAU / 16
    y = 42.2
    m.lathe(0, 0, [(2.55, y), (2.55, y + 0.35)], GOLD, 8, True, p)
    m.lathe(0, 0, [(2.55, y + 0.35), (2.25, y + 0.5), (2.05, y + 2.7)], RED, 8, True, p)
    m.lathe(0, 0, [(2.05, y + 2.7), (2.45, y + 2.95), (2.45, y + 3.2), (1.7, y + 3.6)], GOLD, 8, True, p)
    for k in range(8):
        def eye():
            m.lathe_front(0, y + 1.65, -2.02, 0.36, DARK, 0.02, 12)
            m.band([(math.cos(t) * 0.45, y + 1.65 + math.sin(t) * 0.45) for t in np.linspace(0, TAU, 13)], 0.18, -2.16, -1.95, GOLD)
        m.at(0, 0, 0, k * TAU / 8, eye)
    m.lathe(0, 0, [(1.7, y + 3.6), (1.45, y + 3.8), (1.35, y + 5.3)], RED, 8, True, p)
    m.lathe(0, 0, [(1.35, y + 5.3), (1.75, y + 5.5), (1.75, y + 5.7), (1.2, y + 5.9)], GOLD, 8, True, p)
    m.lathe(0, 0, [(1.2, y + 5.9), (0.95, y + 6.7), (0.45, y + 7.2), (0.2, y + 7.4), (0.32, y + 7.8), (0, y + 8.1)], RED, 8, False, p)
    m.cross(0, y + 7.9, 0, 3.6)


# ------------------------------------------------------------------ nave, dome
def nave():
    m = M
    L = 70.0
    AH, NH = 11.6, 18.0  # aisles, nave
    aw = lambda z: 9.6 - 0.9 * z / L
    m.box(-9.4, 9.4, -1, AH, 2.2, L, RED, "-z-y")
    m.box(-9.6, 9.6, -1, 1.2, 2.2, L + 0.15, STONE, "-z-y")
    m.box(-5.8, 5.8, AH, NH, 0.3, L - 4, RED, "-y")
    for s in (-1, 1):
        # lean-to roofs of the aisles and the gable of the nave
        m.face([(s * 9.8, AH, 0.3), (s * 9.8, AH, L), (s * 5.8, AH + 1.5, L), (s * 5.8, AH + 1.5, 0.3)], (s * 0.35, 0.94, 0), DEEP)
        m.face([(s * 6.1, NH, 0.3), (s * 6.1, NH, L - 4), (0, NH + 1.7, L - 4), (0, NH + 1.7, 0.3)], (s * 0.27, 0.96, 0), DEEP)
        m.box(*sorted((s * 9.4, s * 9.85)), AH - 0.55, AH, 0.3, L, GOLD)
        m.box(*sorted((s * 5.8, s * 6.15)), NH - 0.45, NH, 0.3, L - 4, GOLD)
        for i, z in enumerate(np.arange(6, L - 2, 7.0)):
            m.box(*sorted((s * 9.4, s * 9.75)), 1.2, AH - 0.55, z - 0.5, z + 0.5, DEEP)
            m.box(*sorted((s * 5.8, s * 6.05)), AH + 1.4, NH - 0.45, z - 0.4, z + 0.4, DEEP)
            if z + 3.5 < L - 5:
                def win():
                    a = np.linspace(math.pi, 0, 9)
                    m.box(-0.6, 0.6, 5.2, 7.6, -9.46, -9.4, DARK, "+z")
                    m.prism([(math.cos(t) * 0.6, 7.6 + math.sin(t) * 0.6) for t in a], -9.46, -9.4, DARK)
                    m.band([(-0.72, 5.2), (-0.72, 7.6)] + [(math.cos(t) * 0.72, 7.6 + math.sin(t) * 0.72) for t in a[1:-1]] + [(0.72, 7.6), (0.72, 5.2)], 0.24, -9.6, -9.4, GOLD)
                    m.box(-0.95, 0.95, 5.0, 5.2, -9.68, -9.4, GOLD, "+z")
                    m.box(-0.75, 0.75, 14.6, 16.2, -5.9, -5.8, DARK, "+z")
                # turned to the side wall: local -z looks to +x or -x
                m.at(0, 0, z + 3.5, -s * math.pi / 2, win)
    # gables
    for z, nz in ((L - 4, 1),):
        m.face([(-5.8, NH, z), (5.8, NH, z), (0, NH + 1.7, z)], (0, 0, nz), RED)
    # dome over the crossing
    cz = 50.0
    m.box(-6.3, 6.3, AH, NH + 0.9, cz - 6.3, cz + 6.3, RED, "-y")
    m.box(-6.6, 6.6, NH + 0.9, NH + 1.3, cz - 6.6, cz + 6.6, GOLD)
    p = TAU / 16
    y = NH + 1.3
    m.lathe(0, cz, [(5.0, y), (5.0, y + 2.6)], RED, 8, True, p)
    m.lathe(0, cz, [(5.0, y + 2.6), (5.4, y + 2.8), (5.4, y + 3.1), (4.8, y + 3.3)], GOLD, 8, True, p)
    m.lathe(0, cz, [(4.8 * math.cos(t), y + 3.3 + 4.0 * math.sin(t)) for t in np.linspace(0, 1.4, 8)], RED, 24)
    t = y + 7.2
    m.lathe(0, cz, [(0.95, t - 0.1), (0.95, t + 1.5)], RED, 8, True, p)
    m.lathe(0, cz, [(0.95, t + 1.5), (1.2, t + 1.65), (1.0, t + 1.9), (0.5, t + 2.6), (0, t + 3.0)], GOLD, 8)
    m.cross(0, t + 2.8, cz, 1.6)
    for k in range(8):
        def eye():
            m.box(-0.45, 0.45, y + 0.6, y + 1.9, -4.68, -4.6, DARK, "+z")
            m.box(-0.6, 0.6, y + 1.9, y + 2.1, -4.75, -4.6, GOLD, "+z")
        m.at(0, 0, cz, k * TAU / 8, eye)
    for sx in (-1, 1):
        for sz in (-1, 1):
            m.lathe(sx * 5.5, cz + sz * 5.5, [(0.55, y), (0.55, y + 1.6), (0.72, y + 1.7), (0.45, y + 2.0), (0.2, y + 2.6), (0, y + 2.9)], WHITE, 8)


# ------------------------------------------------------------------ San Francisco, in the square
def saint():
    m = M
    m.box(-1.25, 1.25, -0.5, 0.35, -1.25, 1.25, STONE)
    m.box(-0.75, 0.75, 0.35, 2.3, -0.75, 0.75, lin(0.5, 0.46, 0.42))
    m.box(-0.9, 0.9, 2.3, 2.5, -0.9, 0.9, lin(0.55, 0.51, 0.46))
    m.lathe(0, 0, [(0.62, 2.5), (0.52, 3.2), (0.43, 4.1), (0.5, 4.75), (0.42, 5.1), (0.17, 5.25), (0.15, 5.35)], BRONZE, 14)
    m.lathe(0, -0.03, [(0, 5.3), (0.17, 5.38), (0.2, 5.55), (0.15, 5.72), (0, 5.78)], BRONZE, 12)
    m.lathe(0, 0.16, [(0.3, 5.05), (0.27, 5.3), (0.1, 5.42)], BRONZE, 10)
    for s in (-1, 1):  # arms folded over the chest
        m.band([(s * 0.5, 4.85), (s * 0.52, 4.45), (-s * 0.2, 4.4)], 0.22, -0.58 - 0.05 * s, -0.2, BRONZE)
    m.band([(-0.12, 4.05), (-0.1, 2.9)], 0.05, -0.62, -0.4, BRONZE)


def write(path, model=None):
    blob, views, acc, ms, nodes = b"", [], [], [], []

    def put(a, target, typ, comp):
        nonlocal blob
        blob += b"\0" * (-len(blob) % 4)
        views.append({"buffer": 0, "byteOffset": len(blob), "byteLength": a.nbytes, "target": target})
        e = {"bufferView": len(views) - 1, "componentType": comp, "count": a.size if typ == "SCALAR" else len(a), "type": typ}
        if typ == "VEC3":
            e["min"], e["max"] = a.min(0).tolist(), a.max(0).tolist()
        acc.append(e)
        blob += a.tobytes()
        return len(acc) - 1

    for k, (name, parts) in enumerate((model or M).parts.items()):
        p, n, c = (np.concatenate([q[i] for q in parts]).astype("<f4") for i in range(3))
        # winding must agree with the normals
        t = p.reshape(-1, 3, 3)
        flip = (np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0]) * n.reshape(-1, 3, 3).mean(1)).sum(1) < 0
        idx = np.arange(len(p), dtype="<u4").reshape(-1, 3)
        idx[flip] = idx[flip][:, ::-1]
        at = {"POSITION": put(p, 34962, "VEC3", 5126), "NORMAL": put(n, 34962, "VEC3", 5126), "COLOR_0": put(c, 34962, "VEC3", 5126)}
        ms.append({"name": name, "primitives": [{"attributes": at, "indices": put(idx.ravel(), 34963, "SCALAR", 5125), "material": int(name == "luz")}]})
        nodes.append({"name": name, "mesh": k})
        print(name, len(idx), "triangulos", p.min(0).round(1), p.max(0).round(1))
    j = {"asset": {"version": "2.0", "generator": "san_francisco.py"}, "scene": 0, "scenes": [{"nodes": list(range(len(nodes)))}], "nodes": nodes, "meshes": ms, "accessors": acc, "bufferViews": views, "buffers": [{"byteLength": len(blob)}],
         "materials": [{"name": "cuerpo", "pbrMetallicRoughness": {"metallicFactor": 0, "roughnessFactor": 0.85}}, {"name": "luz", "emissiveFactor": [1, 1, 1], "pbrMetallicRoughness": {"metallicFactor": 0}}]}
    js = json.dumps(j).encode()
    js += b" " * (-len(js) % 4)
    blob += b"\0" * (-len(blob) % 4)
    with open(path, "wb") as o:
        o.write(struct.pack("<III", 0x46546C67, 2, 28 + len(js) + len(blob)) + struct.pack("<II", len(js), 0x4E4F534A) + js + struct.pack("<II", len(blob), 0x004E4942) + blob)


if __name__ == "__main__":
    facade()
    M.at(-14.4, 0, -4.4, 0, tower)
    M.part = "nave"
    nave()
    M.part = "frente"
    M.at(-6.6, 0, -9.2, 0, saint)
    write(sys.argv[1] if len(sys.argv) > 1 else "san-francisco.glb")
