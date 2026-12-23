# Catedral Basilica and Cabildo of Salta (Plaza 9 de Julio) for GTA Salta, built with code: numpy only.
# Metres, +Y up. Each facade stands on z = 0 and looks to -Z; seen from the plaza +X is on the left.
# Run:  python plaza.py catedral catedral-sin-comprimir.glb   (or cabildo); see assets/monumentos/CREDITS.md
import math, sys
import numpy as np
import san_francisco as sf
from san_francisco import Model, lin, TAU, LIT

PINK, ROSE = lin(0.9, 0.69, 0.655), lin(0.83, 0.6, 0.575)
CREAM, SHADE = lin(0.95, 0.89, 0.72), lin(0.8, 0.73, 0.57)
MARBLE, SKY = lin(0.74, 0.73, 0.7), lin(0.62, 0.7, 0.78)
LIME, LIME2 = lin(0.96, 0.91, 0.8), lin(0.82, 0.77, 0.66)
OCHRE = lin(0.86, 0.68, 0.46)
WOOD, WOOD2 = lin(0.36, 0.21, 0.13), lin(0.26, 0.15, 0.1)
IRON, DARK, BRONZE = lin(0.12, 0.12, 0.13), lin(0.13, 0.1, 0.1), lin(0.33, 0.42, 0.38)
TILE, TILE2 = lin(0.55, 0.33, 0.24), lin(0.45, 0.26, 0.19)
BRICK = lin(0.6, 0.42, 0.33)
# the shared pieces (columns, cornices, balustrades, urns) take these colours
sf.WHITE = sf.GOLD = sf.PALE = CREAM
sf.RED = PINK


class Plaza(Model):
    def __init__(self):
        super().__init__()
        # porche: painted inside of the galleries, lit from within at night
        self.parts = {"frente": [], "porche": [], "nave": [], "luz": []}

    def inside(self, fn):
        old, self.part = self.part, "porche"
        fn()
        self.part = old

    # wall with one plain arch; the thickness of the arch belongs to the lit inside
    def opening(self, x0, x1, y0, y1, z0, z1, cx, w, spring, color, soffit, seg=12):
        r = w / 2
        for a, b in ((x0, cx - r), (cx + r, x1)):
            for z, nz in ((z0, -1), (z1, 1)):
                self.face([(a, y0, z), (b, y0, z), (b, y1, z), (a, y1, z)], (0, 0, nz), color, None if nz < 0 else "porche")
        a = np.linspace(math.pi, 0, seg + 1)
        pt = [(cx - r, y0)] + [(cx + math.cos(t) * r, spring + math.sin(t) * r) for t in a] + [(cx + r, y0)]
        for (ax, ay), (bx, by) in zip(pt, pt[1:]):
            if bx - ax > 1e-6:
                for z, nz in ((z0, -1), (z1, 1)):
                    self.face([(ax, ay, z), (bx, by, z), (bx, y1, z), (ax, y1, z)], (0, 0, nz), color, None if nz < 0 else "porche")
            m = np.array([by - ay, ax - bx, 0.0])
            self.face([(ax, ay, z0), (bx, by, z0), (bx, by, z1), (ax, ay, z1)], m / np.linalg.norm(m), soffit, "porche")

    # fluted Corinthian column
    def fluted(self, x, z, y0, y1, r):
        sf.Model.column(self, x, z, y0, y1, r)
        for i in range(8):  # leaves of the capital
            a = i * TAU / 8
            for dy, k, q in ((-1.75, 1.12, 0.3), (-0.95, 1.38, 0.24)):
                c = a + (0.39 if dy > -1 else 0)
                m = (x + math.cos(c) * r * k, y1 + r * dy, z + math.sin(c) * r * k)
                self.lathe(m[0], m[2], [(0, m[1] - r * 0.45), (r * q, m[1]), (r * q * 0.7, m[1] + r * 0.3), (0, m[1] + r * 0.4)], CREAM, 6)
        yb, yt, n = y0 + r * 1.1, y1 - r * 2.45, 14
        for i in range(n):
            a, b = i / n * TAU, (i + 0.42) / n * TAU
            P = [(x + math.cos(t) * k, y, z + math.sin(t) * k) for t, k, y in ((a, r * 1.02, yb), (b, r * 1.02, yb), (b, r * 0.9, yt), (a, r * 0.9, yt))]
            m = (a + b) / 2
            self.face(P, (math.cos(m), 0, math.sin(m)), SHADE)

    def pilaster(self, x, z, y0, y1, w=1.0, deep=0.22, grooves=4):
        h = w / 2
        self.box(x - h * 1.2, x + h * 1.2, y0, y0 + w * 0.55, z - deep * 1.5, z, CREAM, "+z-y")
        self.box(x - h, x + h, y0 + w * 0.55, y1 - w * 1.05, z - deep, z, CREAM, "+z")
        for i in range(grooves):
            g = x - h + w * (i + 1) / (grooves + 1)
            self.face([(g - w * 0.05, y0 + w * 0.8, z - deep - 0.02), (g + w * 0.05, y0 + w * 0.8, z - deep - 0.02), (g + w * 0.05, y1 - w * 1.25, z - deep - 0.02), (g - w * 0.05, y1 - w * 1.25, z - deep - 0.02)], (0, 0, -1), SHADE)
        # leafy capital
        yy = y1 - w * 1.05
        for k, (o, t0, t1) in enumerate(((0.06, 0, 0.12), (-0.02, 0.12, 0.5), (0.1, 0.5, 0.8), (0.2, 0.8, 1))):
            self.box(x - h - o * w, x + h + o * w, yy + w * 1.05 * t0, yy + w * 1.05 * t1, z - deep - o * w - 0.03, z, CREAM, "+z")
        for q in (-0.3, 0, 0.3):
            self.lathe_front(x + q * w, yy + w * 0.42, z - deep, w * 0.17, SHADE if q == 0 else CREAM, w * 0.17, 7)
        for s in (-1, 1):
            self.lathe_front(x + s * h * 0.95, yy + w * 0.72, z - deep - 0.06, w * 0.17, CREAM, w * 0.14, 8)

    def ring(self, cx, cy, rx, ry, wide, z0, z1, color, n=24):
        self.band([(cx + math.cos(t) * rx, cy + math.sin(t) * ry) for t in np.linspace(0, TAU, n + 1)], wide, z0, z1, color)

    # one curled leaf: a spiral with small lobes on its back
    def curl(self, x, y, r, z, turn=0.0, way=1, wide=0.42, lobes=4):
        t = np.linspace(0, 5.4, 12)
        q = [(x + way * math.cos(turn + a) * r * (1 - a / 7.2), y + math.sin(turn + a) * r * (1 - a / 7.2)) for a in t]
        self.band(q, r * wide, z - r * 0.3, z, CREAM)
        for i in range(lobes):
            a = turn + 0.25 + i * 0.75
            k = r * 1.12 * (1 - (a - turn) / 9)
            self.lathe_front(x + way * math.cos(a) * k, y + math.sin(a) * k, z, r * 0.27, CREAM, r * 0.3, 7)

    # running scrolls on a frieze
    def vine(self, x0, x1, y, r, z):
        n = max(1, int((x1 - x0) / (r * 3.2)))
        for i in range(n):
            x = x0 + (i + 0.5) * (x1 - x0) / n
            s = 1 if i % 2 else -1
            self.band([(x + math.cos(t) * r * (1 - t / 8) * s, y + s * math.sin(t) * r * (1 - t / 8)) for t in np.linspace(0, 5, 7)], r * 0.42, z - 0.07, z, CREAM)

    def clock(self, x, y, z, r):
        self.ring(x, y, r * 1.08, r * 1.08, r * 0.2, z - 0.14, z, CREAM)
        p = [(x + math.cos(t) * r, y + math.sin(t) * r, z - 0.05) for t in np.linspace(0, TAU, 21)]
        for a, b in zip(p, p[1:]):
            self.face([(x, y, z - 0.05), a, b], (0, 0, -1), lin(0.2, 0.23, 0.24))
        for k in range(12):
            a = k * TAU / 12
            self.band([(x + math.cos(a) * r * 0.76, y + math.sin(a) * r * 0.76), (x + math.cos(a) * r * 0.93, y + math.sin(a) * r * 0.93)], r * 0.09, z - 0.08, z, CREAM)
        for a, l in ((-0.35, 0.72), (-2.2, 0.5)):  # hands; seen from the front +x is on the left
            self.band([(x, y), (x - math.cos(a) * r * l, y + math.sin(a) * r * l)], r * 0.1, z - 0.1, z, CREAM)


M = Plaza()


# ==================================================================== Catedral
HW = 20.95                       # half of the real 41.9 m front
Y0, Y1, Y2 = 1.05, 11.7, 14.0    # floor, top of the columns, top of the cornice
YB = 15.6                        # top of the balustrade


def cat_front():
    m = M
    m.box(-HW, HW, -1.5, Y0, -0.25, 0, ROSE, "+z")
    for i in range(6):  # marble steps
        o = (5 - i) * 0.36
        m.box(-13.6 - o, 13.6 + o, -1.5, Y0 - (5 - i) * 0.175, -2.6 - o, 0, MARBLE, "+z-y")
    # ground floor wall with the three open arches
    bays = [(-13.0, -6.2, -9.7, 4.0, 7.2), (-6.2, 6.2, 0, 4.4, 7.6), (6.2, 13.0, 9.7, 4.0, 7.2)]
    for x0, x1, cx, w, sp in bays:
        m.opening(x0, x1, Y0, Y1, -0.35, 0.9, cx, w, sp, PINK, CREAM, 16)
        r = w / 2
        a = np.linspace(math.pi, 0, 17)
        m.band([(cx + math.cos(t) * (r + 0.28), sp + math.sin(t) * (r + 0.28)) for t in a], 0.56, -0.55, -0.35, CREAM)
        m.band([(cx + math.cos(t) * (r + 0.6), sp + math.sin(t) * (r + 0.6)) for t in a], 0.14, -0.66, -0.35, CREAM)
        for s in (-1, 1):
            c = cx + s * (r + 0.28)
            m.box(c - 0.28, c + 0.28, Y0, sp - 0.3, -0.5, -0.35, CREAM, "+z-y")
            m.box(c - 0.42, c + 0.42, sp - 0.35, sp + 0.05, -0.68, 0, CREAM)
        m.prism([(cx - 0.25, sp + r - 0.05), (cx + 0.25, sp + r - 0.05), (cx + 0.42, sp + r + 0.95), (cx - 0.42, sp + r + 0.95)], -0.85, -0.35, CREAM)
        # iron gate, open in the middle
        for i in range(11):
            x = cx - r + (i + 0.5) * w / 11
            if abs(x - cx) > w * 0.2:
                m.box(x - 0.03, x + 0.03, Y0, Y0 + 2.5, 0.1, 0.16, IRON, "-y")
        for s in (-1, 1):
            for y in (Y0 + 0.4, Y0 + 2.2):
                m.box(*sorted((cx + s * r, cx + s * w * 0.2)), y, y + 0.07, 0.1, 0.16, IRON)

    def porch():
        z1, top = 5.0, 11.0
        m.face([(-13, Y0, 0.9), (13, Y0, 0.9), (13, Y0, z1), (-13, Y0, z1)], (0, 1, 0), lin(0.55, 0.45, 0.38))
        m.face([(-13, Y0 - 0.01, -0.4), (13, Y0 - 0.01, -0.4), (13, Y0 - 0.01, 0.9), (-13, Y0 - 0.01, 0.9)], (0, 1, 0), MARBLE)
        m.face([(-13, top, 0.9), (13, top, 0.9), (13, top, z1), (-13, top, z1)], (0, -1, 0), SKY)
        m.face([(-13, Y0, z1), (13, Y0, z1), (13, top, z1), (-13, top, z1)], (0, 0, -1), CREAM)
        for s in (-1, 1):
            m.face([(s * 13, Y0, 0.9), (s * 13, top, 0.9), (s * 13, top, z1), (s * 13, Y0, z1)], (-s, 0, 0), CREAM)
        for _, _, cx, w, sp in bays:
            # carved wooden doors
            dw, dh = w * 0.4, Y0 + 5.2
            m.box(cx - dw - 0.3, cx + dw + 0.3, Y0, dh + 0.5, z1 - 0.2, z1, CREAM, "+z-y")
            m.box(cx - dw, cx + dw, Y0, dh, z1 - 0.3, z1, WOOD, "+z-y")
            m.box(cx - 0.03, cx + 0.03, Y0, dh, z1 - 0.34, z1, WOOD2, "+z-y")
            for s in (-1, 1):
                for y in (0.35, 1.7, 3.6):
                    h = 1.0 if y < 3 else 1.2
                    m.box(*sorted((cx + s * dw * 0.18, cx + s * dw * 0.84)), Y0 + y, Y0 + y + h, z1 - 0.36, z1 - 0.3, WOOD2, "+z")
            m.lathe_front(cx, dh - 1.7, z1 - 0.36, 0.55, CREAM, 0.1, 14)
            # hanging lantern
            m.box(cx - 0.02, cx + 0.02, sp + 0.6, top, 2.7, 2.74, IRON)
            m.lathe(cx, 2.72, [(0.05, sp - 0.4), (0.24, sp - 0.2), (0.3, sp + 0.35), (0.06, sp + 0.65)], LIT, 6, True)
    m.inside(porch)
    # solid sides under the towers: pilasters, garlands and medallions
    for s in (-1, 1):
        m.box(*sorted((s * 13, s * HW)), Y0, Y1, -0.35, 5, PINK, "+z-y")
        for x in (13.35, 15.35, 20.25):
            m.box(s * x - 0.62, s * x + 0.62, -1.5, Y0 + 0.9, -0.8, 0, ROSE, "+z")
            m.pilaster(s * x, -0.35, Y0 + 0.9, Y1, 1.0)
        c = s * 17.8
        m.box(c - 1.65, c + 1.65, 6.5, 6.75, -0.5, -0.35, CREAM, "+z")
        for x in (c - 1.55, c + 1.55):
            m.box(x - 0.06, x + 0.06, 6.75, 11.0, -0.42, -0.35, CREAM, "+z")
        m.ring(c, 8.75, 1.0, 0.8, 0.2, -0.5, -0.35, CREAM, 18)
        m.ring(c, 8.75, 0.6, 0.45, 0.1, -0.43, -0.35, CREAM, 14)
        for q in (-1, 1):
            m.curl(c + q * 0.75, 10.1, 0.42, -0.36, 0.6, q)
            m.curl(c + q * 0.75, 7.45, 0.34, -0.36, 3.6, q)
        m.box(c - 1.6, c + 1.6, 2.4, 5.9, -0.4, -0.35, ROSE, "+z")
    # four fluted columns of the porch
    for x in (-5.95, -3.35, 3.35, 5.95):
        m.box(x - 0.82, x + 0.82, -1.5, 2.0, -2.35, -0.35, MARBLE, "+z-y")
        m.fluted(x, -1.55, 2.0, Y1, 0.56)
        m.pilaster(x, -0.35, 2.0, Y1, 0.9, 0.18, 0)
    # great cornice: it steps out over the columns
    m.entablature(-HW, HW, Y1, Y2, -0.6, 0.6, PINK, 0.85, ornament=False)
    for x0, x1 in ((-HW + 0.2, -7), (7, HW - 0.2)):
        m.vine(x0, x1, Y1 + 1.06, 0.26, -0.66)
    for s in (-1, 1):
        m.entablature(*sorted((s * 2.65, s * 6.65)), Y1, Y2, -2.15, -0.5, PINK, 0.8, ornament=False)
        m.vine(*sorted((s * 2.75, s * 6.55)), Y1 + 1.06, 0.26, -2.2)
    m.entablature(-2.7, 2.7, Y1, Y2, -1.35, -0.5, PINK, 0.5, ornament=False)
    m.vine(-2.5, 2.5, Y1 + 1.06, 0.26, -1.4)
    # pediment, set back in the middle
    rise = lambda x: Y2 + 2.75 * (1 - abs(x) / 7.7)
    m.prism([(-7.0, Y2), (7.0, Y2), (0, rise(0) - 0.25)], -1.5, -0.3, PINK)
    for s in (-1, 1):
        m.band([(s * 7.7, rise(7.7) + 0.1), (s * 5, rise(5) + 0.1), (s * 2.5, rise(2.5) + 0.1)], 0.42, -3.05, -0.3, CREAM)
        m.band([(s * 7.6, rise(7.7) + 0.36), (s * 5, rise(5) + 0.36), (s * 2.5, rise(2.5) + 0.36)], 0.2, -3.25, -0.3, CREAM)
        m.prism([(s * 2.6, Y2), (s * 7.0, Y2), (s * 2.6, rise(2.6))], -2.3, -0.3, PINK)
        m.band([(s * 2.9, rise(2.9) + 0.1), (s * 1.4, rise(1.4) + 0.1), (0, rise(0) + 0.1)], 0.42, -2.2, -0.3, CREAM)
        m.band([(s * 2.9, rise(2.9) + 0.36), (s * 1.4, rise(1.4) + 0.36), (0, rise(0) + 0.36)], 0.2, -2.4, -0.3, CREAM)
        m.curl(s * 1.7, Y2 + 0.75, 0.42, -1.5, 0.5, s)
    m.lathe_front(0, Y2 + 1.1, -1.5, 0.6, CREAM, 0.2, 14)
    # three flags on leaning poles
    for x, cols in ((2.6, (lin(0.5, 0.72, 0.9), lin(0.93, 0.93, 0.93), lin(0.5, 0.72, 0.9))), (-2.6, (lin(0.95, 0.8, 0.2), lin(0.93, 0.93, 0.93))), (-7.0, (lin(0.55, 0.1, 0.14), lin(0.15, 0.13, 0.13), lin(0.55, 0.1, 0.14)))):
        a, b = np.array([x, 3.9, -2.35 if x > -7 else -0.9]), np.array([x, 7.9, -4.3 if x > -7 else -2.9])
        m.face([a + (-.03, 0, 0), a + (.03, 0, 0), b + (.03, 0, 0), b + (-.03, 0, 0)], (0, 0, -1), WOOD2)
        m.face([a + (-.03, 0, 0), a + (.03, 0, 0), b + (.03, 0, 0), b + (-.03, 0, 0)], (0, 0, 1), WOOD2)
        for i, col in enumerate(cols):
            k0, k1 = i / len(cols), (i + 1) / len(cols)
            for nz in (-1, 1):
                q = lambda k, d: b + (a - b) * 0.42 * k + np.array([-0.55 * d, -1.0 * d, 0.12 * math.sin(d * 5)])
                for d in (0, 0.5):
                    m.face([q(k0, d), q(k1, d), q(k1, d + 0.5), q(k0, d + 0.5)], (0.3, 0, nz), col)
    cat_attic()


def cat_attic():
    m = M
    # balustrade over the cornice
    m.box(-HW + 0.4, HW - 0.4, Y2, Y2 + 0.45, -0.75, 0.6, PINK)
    for s in (-1, 1):
        m.balustrade(*sorted((s * 7.6, s * 13.2)), Y2 + 0.45, -0.45, YB - Y2 - 0.45, posts=(s * 13.0, s * 10.4))
        m.urn(s * 13.2, YB, -0.45, 1.25)
        m.box(*sorted((s * 13.4, s * (HW - 0.3))), Y2 + 0.45, YB, -0.6, 0.6, PINK, "-y")
        m.box(*sorted((s * 13.3, s * (HW - 0.2))), YB - 0.16, YB, -0.72, 0.6, CREAM)
        for q in range(7):  # lozenges of the parapet
            c = s * (14.3 + q * 0.95)
            m.band([(c - 0.42, 15.0), (c, 15.24), (c + 0.42, 15.0), (c, 14.76), (c - 0.42, 15.0)], 0.08, -0.68, -0.6, CREAM)
    # central body with paired pilasters and the clover window
    B0, B1, B2, bw = Y2 + 0.45, 22.0, 23.5, 6.35
    z = 0.1
    cy, r = 19.55, 1.0
    lobes = [(r * 0.95 * math.cos(k * TAU / 4), r * 0.95 * math.sin(k * TAU / 4)) for k in range(4)]
    m.box(-bw, bw, B0, B1, z, 5.5, PINK, "-y")
    out = []
    for k in range(4):
        a0 = k * TAU / 4
        out += [(lobes[k][0] * 1.25 + math.cos(t) * r * 0.95, cy + lobes[k][1] * 0.95 + math.sin(t) * r * 0.85) for t in np.linspace(a0 - 1.75, a0 + 1.75, 9)]
    out.append(out[0])
    for a, b in zip(out, out[1:]):
        m.face([(0, cy, z - 0.04), (*a, z - 0.04), (*b, z - 0.04)], (0, 0, -1), LIT, "luz")
    m.band(out, 0.3, z - 0.28, z, CREAM)
    for d in (-0.75, 0, 0.75):
        e = 1.75 if d else 2.1
        m.box(d - 0.04, d + 0.04, cy - (0.85 if d else 1.7), cy + (0.85 if d else 1.7), z - 0.1, z - 0.05, IRON)
        m.box(-e if d == 0 else -0.95, e if d == 0 else 0.95, cy + d - 0.04, cy + d + 0.04, z - 0.1, z - 0.05, IRON)
    for s in (-1, 1):
        for q in (-1, 1):
            m.curl(s * 2.0, cy + q * 1.65, 0.36, z, 0.8 * q, s)
        for x in (3.15, 5.85):
            m.pilaster(s * x, z, B0 + 0.7, B1, 0.72, 0.22, 3)
        m.pilaster(s * 5.1, z, B0 + 0.7, B1, 0.5, 0.14, 0)
        for y in (17.3, 18.6, 19.9):  # reliefs between the pilasters
            m.curl(s * 4.15, y, 0.38, z, 0.4, s)
            m.curl(s * 4.15, y + 0.6, 0.3, z, 3.4, -s)
    m.box(-bw - 0.1, bw + 0.1, B0, B0 + 0.7, z - 0.35, z, PINK, "+z")
    m.entablature(-bw, bw, B1, B2, z - 0.25, 5.5, PINK, 0.7, ornament=False)
    m.vine(-bw + 0.2, bw - 0.2, B1 + 0.7, 0.19, z - 0.28)
    m.face([(-bw, B2, z), (bw, B2, z), (bw, B2, 5.5), (-bw, B2, 5.5)], (0, 1, 0), CREAM)
    for s in (-1, 1):
        m.box(*sorted((s * 5.4, s * 6.4)), B2, B2 + 0.4, z - 0.6, z + 0.4, CREAM)
        m.urn(s * 5.9, B2 + 0.4, z - 0.1, 1.35)
        # foliage that comes down to the balustrade
        path = lambda t: (s * (6.5 + 6.2 * t), B0 + 0.9 + 4.4 * (1 - t) ** 1.9)
        q = [path(t) for t in np.linspace(0, 1, 8)]
        for (ax, ay), (bx, by) in zip(q, q[1:]):
            m.prism([(ax, B0), (bx, B0), (bx, by - 0.25), (ax, ay - 0.25)], 0.0, 0.5, PINK)
        for i, t in enumerate(np.linspace(0.03, 0.97, 8)):
            x, y = path(t)
            m.curl(x, y - 0.15, 0.78 - 0.34 * t, 0.0, 0.9 if i % 2 else 2.2, s, 0.48, 5)
            if y - B0 > 2.2:
                m.curl(x, y - 1.5, 0.55, 0.0, 3.8, -s)
        m.band(q, 0.24, -0.25, 0.55, CREAM)
    # the great crest: foliage, medallion "Pater et panis" and two angels
    c0 = B2
    shape = [(-4.5, c0), (4.5, c0), (4.1, c0 + 0.8), (2.6, c0 + 1.5), (2.1, c0 + 2.7), (1.2, c0 + 3.5), (0.5, c0 + 4.6), (0, c0 + 4.9)]
    shape += [(-x, y) for x, y in shape[2:-1][::-1]]
    m.prism(shape, z - 0.1, z + 0.45, ROSE)
    f = z - 0.1
    m.ring(0, c0 + 1.65, 1.02, 1.02, 0.34, f - 0.32, f, CREAM, 22)
    m.lathe_front(0, c0 + 1.65, f, 0.8, PINK, 0.05, 16)
    m.prism([(-0.45, c0 + 1.78), (0.45, c0 + 1.78), (0, c0 + 2.3)], f - 0.18, f, CREAM)
    m.box(-0.72, 0.72, c0 + 1.42, c0 + 1.68, f - 0.2, f, CREAM, "+z")
    m.lathe_front(0, c0 + 1.12, f, 0.26, CREAM, 0.2, 8)
    for s in (-1, 1):
        for x, y, r, t in ((1.65, 1.0, 0.5, 2.4), (1.75, 2.05, 0.52, 1.0), (1.05, 2.95, 0.5, 1.2), (0.42, 3.65, 0.42, 1.4), (0.3, 4.3, 0.28, 1.4), (2.7, 0.55, 0.5, 1.2), (3.55, 0.45, 0.42, 1.4), (4.3, 0.35, 0.33, 1.4), (0.75, 0.42, 0.42, 1.2)):
            m.curl(s * x, c0 + y, r, f, t, s, 0.5, 5)
        ax, ay = s * 2.75, c0 + 1.25  # seated angel
        m.lathe(ax, f - 0.1, [(0, ay), (0.27, ay + 0.1), (0.2, ay + 0.5), (0.29, ay + 0.95), (0.1, ay + 1.1), (0.09, ay + 1.2)], CREAM, 9)
        m.lathe(ax, f - 0.12, [(0, ay + 1.15), (0.17, ay + 1.28), (0.17, ay + 1.45), (0, ay + 1.6)], CREAM, 9)
        m.band([(ax, ay + 0.15), (ax - s * 0.5, ay + 0.1), (ax - s * 0.55, ay - 0.65)], 0.22, f - 0.4, f - 0.12, CREAM)
        m.band([(ax - s * 0.15, ay + 0.9), (ax - s * 0.5, ay + 0.75), (ax - s * 0.9, ay + 1.05)], 0.14, f - 0.35, f - 0.15, CREAM)
        m.prism([(ax + s * 0.15, ay + 1.0), (ax + s * 0.8, ay + 1.15), (ax + s * 0.6, ay + 0.3), (ax + s * 0.2, ay + 0.35)], f, f + 0.12, CREAM)
    m.lathe(0, z + 0.15, [(0.25, c0 + 4.6), (0.3, c0 + 4.9), (0.12, c0 + 5.1), (0.27, c0 + 5.35), (0, c0 + 5.65)], CREAM, 9)


def cat_tower(clock):
    m = M
    quarter = lambda fn: [m.at(0, 0, 0, k * math.pi / 2, fn) for k in range(4)]
    P0, L1, T1, C1, L2, T2, C2 = Y2, 17.7, 23.3, 24.9, 26.0, 30.0, 31.2
    a, b = 3.05, 2.4   # half widths of the two bell floors
    m.box(-3.5, 3.5, P0, YB, -3.5, 3.5, PINK, "-y")
    m.box(-3.6, 3.6, YB, YB + 0.18, -3.6, 3.6, CREAM)
    m.box(-a - 0.2, a + 0.2, YB, L1, -a - 0.2, a + 0.2, PINK, "-y")
    m.box(-a - 0.3, a + 0.3, L1 - 0.18, L1, -a - 0.3, a + 0.3, CREAM)

    def floor1():
        m.arched_wall(-a, a, L1, T1, -a, -a + 0.7, 0, 2.3, L1 + 3.3, PINK, CREAM, 14)
        m.balustrade(-1.1, 1.1, L1, -a + 0.2, 1.0)
        for s in (-1, 1):
            m.pilaster(s * (a - 0.38), -a, L1, T1, 0.76, 0.25, 4)
            m.curl(s * 1.15, T1 - 0.6, 0.3, -a, 0.9, s, 0.36, 3)
        e = a + 0.25
        m.entablature(-e, e, T1, C1, -e, 0, PINK, 0.62, ornament=False)
        o = b + 0.55
        m.balustrade(-o, o, C1, -o, 1.0, posts=(-o, -1.5, 1.5, o))
        m.urn(-o, C1 + 1.04, -o, 0.95)
        m.urn(-1.5, C1 + 1.04, -o, 0.6)
        m.urn(1.5, C1 + 1.04, -o, 0.6)
    quarter(floor1)
    m.box(-a, a, T1, C1, -a, a, PINK)

    def floor2():
        sp = L2 + 2.75
        m.arched_wall(-b, b, L2, T2, -b, -b + 0.55, 0, 1.55, sp, PINK, CREAM, 12)
        if clock:
            m.box(-0.78, 0.78, L2, sp + 0.12, -b + 0.05, -b + 0.4, PINK)
            m.clock(0, L2 + 2.0, -b - 0.02, 0.86)
        else:
            m.balustrade(-0.75, 0.75, L2, -b + 0.2, 0.8)
        for s in (-1, 1):
            m.pilaster(s * (b - 0.33), -b, L2, T2, 0.62, 0.22, 3)
        e = b + 0.22
        m.entablature(-e, e, T2, C2, -e, 0, PINK, 0.62, ornament=False)
        m.urn(-e - 0.15, C2, -e - 0.15, 0.95)
    m.box(-b, b, C1, L2, -b, b, PINK)
    quarter(floor2)
    m.box(-b, b, T2, C2 + 0.01, -b, b, CREAM)
    # bells, and the warm light of the bell floors
    for y0, h, k in ((L1, a, 1.0), (L2, b, 0.62)):
        if clock and k < 1:
            continue
        m.lathe(0, 0, [(0.8 * k, y0 + 1.6 * k), (0.64 * k, y0 + 2.05 * k), (0.45 * k, y0 + 2.8 * k), (0.3 * k, y0 + 3.1 * k), (0, y0 + 3.2 * k)], BRONZE, 12)
        m.box(-h * 0.8, h * 0.8, y0 + 3.2 * k, y0 + 3.4 * k, -0.12, 0.12, WOOD2)
    for y, h in ((T1 - 0.05, a), (T2 - 0.05, b)):
        m.face([(-h * .8, y, -h * .8), (h * .8, y, -h * .8), (h * .8, y, h * .8), (-h * .8, y, h * .8)], (0, -1, 0), LIT, "luz")
    # stepped crown
    p, y = TAU / 16, C2
    m.lathe(0, 0, [(2.35, y), (2.3, y + 0.35), (1.8, y + 0.75), (1.45, y + 1.5), (1.6, y + 1.7), (1.6, y + 1.9), (1.1, y + 2.15), (0.85, y + 2.8), (1.02, y + 2.95), (1.02, y + 3.15), (0.6, y + 3.4), (0.45, y + 3.95), (0.6, y + 4.1), (0.55, y + 4.3), (0.2, y + 4.6), (0, y + 4.8)], CREAM, 8, True, p)
    m.cross(0, y + 4.6, 0, 2.6)


def cat_nave():
    m = M
    L, AH, NH = 96.0, 11.5, 18.6
    side = lambda z: HW - 2.1 * z / L
    # aisles narrow a little towards the back, as on the map
    for s in (-1, 1):
        n = (s, 0, 0.02)
        m.face([(s * side(0), -1.5, 0), (s * side(0), AH, 0), (s * side(L), AH, L), (s * side(L), -1.5, L)], n, PINK)
        m.face([(s * side(0), AH, 0), (s * side(L), AH, L), (s * 8.5, AH + 1.6, L), (s * 8.5, AH + 1.6, 0)], (s * 0.1, 0.99, 0), BRICK)
        m.box(*sorted((s * 8.1, s * 8.5)), AH, NH, 5, L - 6, PINK, "-y")
        m.box(*sorted((s * 8.4, s * 8.85)), NH - 0.45, NH, 5, L - 6, CREAM)
        m.face([(s * 8.8, NH, 5), (s * 8.8, NH, L - 6), (0, NH + 2.0, L - 6), (0, NH + 2.0, 5)], (s * 0.22, 0.97, 0), BRICK)
        for z in np.arange(11, L - 2, 7.0):
            x = side(z)
            m.box(*sorted((s * (x - 0.2), s * (x + 0.3))), -1.5, AH - 0.4, z - 0.45, z + 0.45, CREAM)
            m.box(*sorted((s * 8.4, s * 8.7)), AH + 1.4, NH - 0.45, z - 0.35, z + 0.35, CREAM)
            if z + 3.5 > L - 4:
                continue
            def win(x=side(z + 3.5) - 0.02):
                a = np.linspace(math.pi, 0, 9)
                m.box(-0.75, 0.75, 5.0, 7.8, -x - 0.05, -x + 0.1, DARK, "+z")
                m.prism([(math.cos(t) * 0.75, 7.8 + math.sin(t) * 0.75) for t in a], -x - 0.05, -x + 0.1, DARK)
                m.band([(-0.9, 5.0), (-0.9, 7.8)] + [(math.cos(t) * 0.9, 7.8 + math.sin(t) * 0.9) for t in a[1:-1]] + [(0.9, 7.8), (0.9, 5.0)], 0.26, -x - 0.18, -x + 0.1, CREAM)
                m.box(-1.15, 1.15, 4.75, 5.0, -x - 0.25, -x + 0.1, CREAM, "+z")
                m.box(-0.9, 0.9, 14.7, 16.9, -8.56, -8.5, DARK, "+z")
            m.at(0, 0, z + 3.5, -s * math.pi / 2, win)
        q = [(s * side(z), z) for z in (5, L)]
        m.face([(q[0][0] + s * 0.35, AH - 0.4, q[0][1]), (q[0][0] + s * 0.35, AH + 0.1, q[0][1]), (q[1][0] + s * 0.35, AH + 0.1, q[1][1]), (q[1][0] + s * 0.35, AH - 0.4, q[1][1])], n, CREAM)
        m.face([(q[0][0], AH + 0.1, 5), (q[0][0] + s * 0.35, AH + 0.1, 5), (q[1][0] + s * 0.35, AH + 0.1, L), (q[1][0], AH + 0.1, L)], (0, 1, 0), CREAM)
    m.face([(-side(L), -1.5, L), (side(L), -1.5, L), (side(L), AH, L), (8.5, AH + 1.6, L), (-8.5, AH + 1.6, L), (-side(L), AH, L)], (0, 0, 1), PINK)
    m.face([(-8.5, AH, L - 6), (8.5, AH, L - 6), (8.5, NH, L - 6), (0, NH + 2, L - 6), (-8.5, NH, L - 6)], (0, 0, 1), PINK)
    m.face([(-8.5, AH, 5), (8.5, AH, 5), (8.5, NH, 5), (0, NH + 2, 5), (-8.5, NH, 5)], (0, 0, -1), PINK)
    # body behind the front, up to the balustrade
    m.box(-HW + 0.3, HW - 0.3, AH, Y2 + 0.4, 0.5, 6.9, PINK, "-y")
    # dome over the crossing
    cz, y, p = 68.0, NH + 1.6, TAU / 16
    m.box(-9.2, 9.2, AH, NH + 1.1, cz - 8.6, cz + 8.6, PINK, "-y")
    m.box(-9.5, 9.5, NH + 1.1, y, cz - 8.9, cz + 8.9, CREAM)
    m.lathe(0, cz, [(7.4, y), (7.4, y + 3.6)], PINK, 8, True, p)
    m.lathe(0, cz, [(7.4, y + 3.6), (7.95, y + 3.85), (7.95, y + 4.25), (7.1, y + 4.5)], CREAM, 8, True, p)
    m.lathe(0, cz, [(7.05 * math.cos(t), y + 4.5 + 5.9 * math.sin(t)) for t in np.linspace(0, 1.42, 10)], BRICK, 32)
    for k in range(8):
        def rib():
            a = np.linspace(0, 1.42, 9)
            for u, v in zip(a, a[1:]):
                q = [(sx * 0.2, y + 4.5 + 6.0 * math.sin(t), -7.18 * math.cos(t)) for t, sx in ((u, -1), (u, 1), (v, 1), (v, -1))]
                mm = (u + v) / 2
                m.face(q, (0, math.sin(mm), -math.cos(mm)), CREAM)
        def eye():
            m.box(-0.65, 0.65, y + 0.9, y + 2.7, -6.95, -6.8, DARK, "+z")
            m.box(-0.95, 0.95, y + 2.7, y + 2.95, -7.05, -6.8, CREAM, "+z")
            m.box(-0.95, 0.95, y + 0.65, y + 0.9, -7.05, -6.8, CREAM, "+z")
        m.at(0, 0, cz, (k + 0.5) * TAU / 8, rib)
        m.at(0, 0, cz, k * TAU / 8, eye)
    t = y + 10.3
    m.lathe(0, cz, [(1.35, t - 0.2), (1.35, t + 0.2), (1.05, t + 0.3), (1.05, t + 2.1), (1.4, t + 2.3), (1.4, t + 2.5), (0.8, t + 3.0), (0.3, t + 3.7), (0, t + 3.9)], CREAM, 8, True, p)
    m.cross(0, t + 3.7, cz, 1.9)


# ==================================================================== Cabildo
CW, CD = 53.3, 12.5        # real front, depth of the front wing
CF, CT, CP = 4.75, 8.35, 9.35   # upper floor, top of the wall, top of the parapet
GAL = 3.7                  # depth of the galleries
TX, PX = -7.1, -5.4        # tower and raised parapet stand off the middle


def cabildo():
    m = M
    R = CW / 2
    # 14 arches below and 15 above, as the real one
    low = [R - CW * (i + 0.5) / 14 for i in range(14)]
    up = [R - CW * (i + 0.5) / 15 for i in range(15)]
    for i, x in enumerate(low):
        b = CW / 28
        m.opening(x - b, x + b, -1.5, CF - 0.35, 0, 0.85, x, 2.55, 2.3, LIME, OCHRE, 12)
    for x in up:
        b = CW / 30
        m.opening(x - b, x + b, CF - 0.35, CT, 0, 0.75, x, 2.3, 6.45, LIME, OCHRE, 12)
    # piers: base, impost moulding and flat strip above
    for i in range(15):
        x = R - CW * i / 14
        c = min(max(x, -R + 0.45), R - 0.45)
        m.box(c - 0.72, c + 0.72, -1.5, 0.75, -0.22, 0.95, LIME2, "-y")
        m.box(c - 0.68, c + 0.68, 2.2, 2.38, -0.12, 0.9, LIME)
        if i % 2 == 0:
            m.box(c - 0.3, c + 0.3, 2.38, CF - 0.35, -0.1, 0, LIME, "+z")
    for i in range(16):
        c = min(max(R - CW * i / 15, -R + 0.45), R - 0.45)
        m.box(c - 0.62, c + 0.62, 6.3, 6.46, -0.1, 0.8, LIME)
    for y, h, o in ((CF - 0.45, 0.14, 0.12), (CF - 0.31, 0.16, 0.22), (CT, 0.14, 0.14), (CT + 0.14, 0.16, 0.28), (CP - 0.12, 0.14, 0.12)):
        m.box(-R - o * 0.5, R + o * 0.5, y, y + h, -o, 0.7, LIME)
    m.box(-R, R, CT, CP, 0, 0.7, LIME, "-y")
    for x in np.arange(-R + 1.8, R, 3.55):  # water spouts
        if abs(x - PX) > 4.5:
            m.box(x - 0.06, x + 0.06, CT + 0.45, CT + 0.55, -0.75, 0, TILE2, "+z")

    def galleries():
        m.face([(-R, 0.03, 0), (R, 0.03, 0), (R, 0.03, GAL), (-R, 0.03, GAL)], (0, 1, 0), BRICK)
        m.face([(-R, CF, 0), (R, CF, 0), (R, CF, GAL), (-R, CF, GAL)], (0, 1, 0), BRICK)
        for y in (CF - 0.35, CT):
            m.face([(-R, y, 0.8), (R, y, 0.8), (R, y, GAL), (-R, y, GAL)], (0, -1, 0), WOOD)
            for x in np.arange(-R + 0.5, R, 0.92):
                m.box(x - 0.08, x + 0.08, y - 0.2, y, 0.8, GAL, WOOD2, "+y+z-z")
        m.face([(-R, -1.5, GAL), (R, -1.5, GAL), (R, CT, GAL), (-R, CT, GAL)], (0, 0, -1), OCHRE)
        for i, x in enumerate(low):
            if i % 3 != 1:
                m.box(x - 0.85, x + 0.85, 0, 2.9, GAL - 0.12, GAL, WOOD, "+z-y")
                m.box(x - 0.02, x + 0.02, 0, 2.9, GAL - 0.15, GAL, WOOD2, "+z-y")
                for s in (-1, 1):
                    for y in (0.3, 1.6):
                        m.box(*sorted((x + s * 0.15, x + s * 0.7)), y, y + 1.05, GAL - 0.16, GAL - 0.12, WOOD2, "+z")
        for i, x in enumerate(up):
            if i % 2 == 0:
                m.box(x - 0.75, x + 0.75, CF, CF + 2.6, GAL - 0.12, GAL, WOOD, "+z-y")
                m.box(x - 0.02, x + 0.02, CF, CF + 2.6, GAL - 0.15, GAL, WOOD2, "+z-y")
        for s in (-1, 1):  # the galleries are open at both ends
            def end():
                for y0, y1, w, sp in ((-1.5, CF - 0.35, 2.0, 2.3), (CF - 0.35, CT, 1.9, 6.45)):
                    m.opening(-1.7, 1.45, y0, y1, 0, 0.6, 0, w, sp, LIME, OCHRE, 10)
                m.box(-0.95, 0.95, CF + 0.95, CF + 1.03, 0.25, 0.32, IRON)
            m.at(s * R, 0, 2.25, -s * math.pi / 2, end)
    m.inside(galleries)
    # iron rails and flower pots
    for i, x in enumerate(up):
        m.box(x - 1.15, x + 1.15, CF + 0.93, CF + 1.0, 0.3, 0.37, IRON)
        for k in range(12):
            q = x - 1.1 + k * 0.2
            m.box(q - 0.018, q + 0.018, CF, CF + 0.95, 0.31, 0.35, IRON, "-y+y")
        if i % 2:
            m.lathe(x + 0.5, 0.75, [(0.16, CF), (0.24, CF + 0.42), (0.19, CF + 0.42)], TILE, 8)
            m.lathe(x + 0.5, 0.75, [(0.05, CF + 0.4), (0.38, CF + 0.7), (0.3, CF + 1.0), (0, CF + 1.2)], lin(0.22, 0.4, 0.18), 7, True)
    # long balcony over the raised parapet's axis
    m.box(PX - 4.1, PX + 4.1, CF - 0.2, CF + 0.02, -1.25, 0, WOOD2)
    for x in np.linspace(PX - 3.9, PX + 3.9, 9):
        m.box(x - 0.08, x + 0.08, CF - 0.42, CF - 0.2, -1.1, 0, WOOD2)
        m.box(x - 0.03, x + 0.03, CF, CF + 1.1, -1.22, -1.16, IRON)
    m.box(PX - 4.1, PX + 4.1, CF + 1.05, CF + 1.12, -1.24, -1.15, IRON)
    for s in (-1, 1):
        m.box(PX + s * 4.05 - 0.04, PX + s * 4.05 + 0.04, CF + 1.05, CF + 1.12, -1.2, 0, IRON)
    for k in range(52):
        x = PX - 4.0 + k * 8 / 51
        m.box(x - 0.015, x + 0.015, CF, CF + 1.05, -1.21, -1.18, IRON, "-y+y")
    m.box(PX - 0.04, PX + 0.04, CF, CP + 3.2, -1.1, -1.02, WOOD2)  # flag pole
    A, W_ = lin(0.5, 0.72, 0.9), lin(0.93, 0.93, 0.93)
    for i, col in enumerate((A, W_, A)):
        for nz in (-1, 1):
            q = lambda k, d: (PX - d * 1.5, CP + 2.9 - k * 1.2 - d * 0.5, -1.06 - 0.12 * math.sin(d * 6))
            for d in (0, 0.33, 0.66):
                m.face([q(i / 3, d), q((i + 1) / 3, d), q((i + 1) / 3, d + 0.34), q(i / 3, d + 0.34)], (0, 0, nz), col)
    # raised parapet with its two curls
    m.box(PX - 3.2, PX + 3.2, CP, CP + 1.0, 0, 0.7, LIME, "-y")
    m.box(PX - 3.4, PX + 3.4, CP + 1.0, CP + 1.14, -0.16, 0.8, LIME)
    m.box(PX - 3.5, PX + 3.5, CP + 1.14, CP + 1.28, -0.28, 0.85, LIME)
    for s in (-1, 1):
        q = [(PX + s * (3.2 + 1.5 * t), CP + 0.05 + 0.95 * (1 - t) ** 2.4) for t in np.linspace(0, 1, 8)]
        for (ax, ay), (bx, by) in zip(q, q[1:]):
            m.prism([(ax, CP), (bx, CP), (bx, by + 0.02), (ax, ay)], 0, 0.7, LIME)
        m.band(q, 0.16, -0.12, 0.75, LIME)
        for x in (PX + s * 2.7, PX + s * 1.0):
            m.box(x - 0.28, x + 0.28, CT + 0.3, CP + 1.0, -0.08, 0, LIME, "+z")
    # street lanterns on the piers
    for i in (2, 4, 10, 12):
        x = R - CW * i / 14
        m.box(x - 0.03, x + 0.03, 3.35, 3.4, -0.6, 0, IRON)
        m.lathe(x, -0.58, [(0.04, 2.75), (0.13, 2.85), (0.19, 3.2)], LIT, 6, True, part="luz")
        m.lathe(x, -0.58, [(0.24, 3.2), (0.05, 3.42), (0, 3.5)], IRON, 6, True)
    m.at(TX, 0, 4.6, 0, cab_tower)
    M.part = "nave"
    cab_back()


def cab_tower():
    m = M
    quarter = lambda fn: [m.at(0, 0, 0, k * math.pi / 2, fn) for k in range(4)]
    a, b = 2.75, 2.15
    B1, B2, L0, L1, L2 = 12.5, 13.3, 13.6, 17.3, 18.3
    m.box(-a, a, CT, B1, -a, a, LIME, "-y")

    def cornice(h, y, k):
        for i, (o, t) in enumerate(((0.12, 0.16), (0.24, 0.14), (0.42, 0.18), (0.56, 0.16), (0.66, 0.16))):
            m.box(-h - o * k, h + o * k, y, y + t, -h - o * k, h + o * k, LIME if i != 2 else LIME2)
            y += t
    cornice(a, B1, 1.15)
    m.box(-b - 0.25, b + 0.25, B2, L0, -b - 0.25, b + 0.25, LIME)

    def low():
        for s in (-1, 1):
            m.box(s * (a - 0.4) - 0.4, s * (a - 0.4) + 0.4, CP, B1, -a - 0.12, -a, LIME, "+z")
    quarter(low)

    def bell():
        m.arched_wall(-b, b, L0, L1, -b, -b + 0.6, 0, 1.35, L0 + 2.15, LIME, LIME, 12)
        m.face([(-0.67, L0 + 0.05, -b), (0.67, L0 + 0.05, -b), (0.67, L0 + 0.05, -b + 0.6), (-0.67, L0 + 0.05, -b + 0.6)], (0, 1, 0), LIME)
        for s in (-1, 1):  # double corner strips on glazed green feet
            for x, d in ((b - 0.3, 0.26), (b - 0.72, 0.13)):
                m.box(s * x - 0.28, s * x + 0.28, L0 + 0.45, L1, -b - d, -b, LIME, "+z")
                m.box(s * x - 0.32, s * x + 0.32, L0, L0 + 0.45, -b - d - 0.05, -b, lin(0.27, 0.4, 0.34), "+z")
                for y in (L1 - 0.75, L1 - 0.5):
                    m.box(s * x - 0.34, s * x + 0.34, y, y + 0.12, -b - d - 0.07, -b, LIME, "+z")
        m.urn(-b - 0.5, L1 + 0.8, -b - 0.5, 0.75, LIME)
    quarter(bell)
    m.box(-b, b, L1 - 0.05, L1, -b, b, LIME)
    m.face([(-b * .8, L1 - 0.06, -b * .8), (b * .8, L1 - 0.06, -b * .8), (b * .8, L1 - 0.06, b * .8), (-b * .8, L1 - 0.06, b * .8)], (0, -1, 0), LIT, "luz")
    m.lathe(0, 0, [(0.5, L0 + 1.2), (0.4, L0 + 1.5), (0.28, L0 + 2.0), (0, L0 + 2.2)], BRONZE, 12)
    m.box(-b * 0.9, b * 0.9, L0 + 2.2, L0 + 2.38, -0.1, 0.1, WOOD2)
    cornice(b + 0.1, L1, 1.05)
    # little curved roof with glazed tiles of three colours
    prof = [(2.0, L2 - 0.2), (1.55, L2 + 0.25), (1.2, L2 + 0.75), (0.9, L2 + 1.3), (0.66, L2 + 1.85), (0.46, L2 + 2.4)]
    cols = (lin(0.5, 0.27, 0.19), lin(0.3, 0.42, 0.3), lin(0.66, 0.52, 0.32), lin(0.4, 0.22, 0.17))

    def tiles():
        for i, ((r0, y0), (r1, y1)) in enumerate(zip(prof, prof[1:])):
            for k in range(6):
                x = lambda r, q: -r + 2 * r * q / 6
                m.face([(x(r0, k), y0, -r0), (x(r0, k + 1), y0, -r0), (x(r1, k + 1), y1, -r1), (x(r1, k), y1, -r1)], (0, (r0 - r1), -(y1 - y0)) / np.hypot(r0 - r1, y1 - y0), cols[(k * 7 + i * 5 + (k * i) % 3) % 4])
    quarter(tiles)
    t = L2 + 2.4
    m.lathe(0, 0, [(0.62, t), (0.55, t + 0.2), (0.45, t + 0.5), (0.2, t + 0.75), (0, t + 0.8)], LIME, 12)
    # the weather vane: the little man with bow and arrow
    m.lathe(0, 0, [(0.04, t + 0.7), (0.035, t + 4.2)], IRON, 6)
    v = t + 1.7
    for line, w in (([(0.35, v + 0.75), (0.33, v + 1.35)], 0.26), ([(0.3, v + 0.8), (0.12, v + 0.4), (0.3, v)], 0.11), ([(0.4, v + 0.8), (0.5, v + 0.42), (0.75, v + 0.15)], 0.11), ([(0.33, v + 1.25), (0.05, v + 1.2), (-0.35, v + 1.3)], 0.09), ([(0.35, v + 1.25), (0.65, v + 1.1), (0.75, v + 1.55)], 0.09), ([(-0.6, v + 1.3), (0.8, v + 1.3)], 0.04), ([(-0.4, v + 0.85), (-0.55, v + 1.3), (-0.4, v + 1.75)], 0.05), ([(0.0, v + 0.4), (0.35, v + 0.7)], 0.05)):
        m.band(line, w, -0.03, 0.03, IRON)
        m.at(0, 0, 0, math.pi, lambda: m.band([(-x, y) for x, y in line], w, -0.03, 0.03, IRON))
    for s in (0, math.pi):
        m.at(0, 0, 0, s, lambda: m.lathe_front(-0.32 if s else 0.32, v + 1.52, -0.02, 0.15, IRON, 0.05, 9))


def cab_back():
    m = M
    R = CW / 2

    # gable roof seen as rows of tiles, ridge along x
    def roof(x0, x1, z0, z1, y, rise):
        n = max(2, int((x1 - x0) / 0.45))
        zm = (z0 + z1) / 2
        k = rise / (zm - z0)
        for i in range(n):
            a, b = x0 + (x1 - x0) * i / n, x0 + (x1 - x0) * (i + 1) / n
            for z, s in ((z0, -1), (z1, 1)):
                m.face([(a, y, z), (b, y, z), (b, y + rise, zm), (a, y + rise, zm)], np.array([0.25 if i % 2 else -0.25, 1, s * k]) / math.hypot(1, k, 0.25), TILE if i % 2 else TILE2)
        for x, s in ((x0, -1), (x1, 1)):
            m.face([(x, y, z0 + 0.4), (x, y, z1 - 0.4), (x, y + rise - 0.25, zm)], (s, 0, 0), LIME)
    m.box(-R, R, -1.5, CT, GAL + 0.01, CD, LIME, "-y-z")
    m.face([(-R, CT + 0.3, 0.7), (R, CT + 0.3, 0.7), (R, CT + 0.3, GAL), (-R, CT + 0.3, GAL)], (0, 1, 0), BRICK)
    roof(-R - 0.1, R + 0.1, 0.72, CD + 0.7, CT + 0.05, 2.1)
    # three lower wings around the patio
    H, D2 = 5.2, 34.0
    for x0, x1 in ((-R, -R + 8), (R - 8, R)):
        m.box(x0, x1, -1.5, H, CD, D2, LIME, "-y-z")
        cx = (x0 + x1) / 2
        def wing():
            roof(-(D2 - CD) / 2, (D2 - CD) / 2, -4.5, 4.5, H, 1.7)
        m.at(cx, 0, (CD + D2) / 2, math.pi / 2, wing)
    m.box(-R + 8, R - 8, -1.5, H, D2 - 7, D2, LIME, "-y")
    roof(-R + 7, R - 7, D2 - 7.5, D2 + 0.5, H, 1.6)
    m.face([(-R + 8, 0.03, CD), (R - 8, 0.03, CD), (R - 8, 0.03, D2 - 7), (-R + 8, 0.03, D2 - 7)], (0, 1, 0), lin(0.5, 0.46, 0.4))
    for x in np.arange(-R + 10.5, R - 9, 4.2):  # windows on the patio, both sides
        for y0, y1 in ((0, 2.7), (CF + 0.2, CF + 2.6)):
            m.box(x - 0.7, x + 0.7, y0, y1, CD, CD + 0.08, WOOD, "-z-y")
        m.box(x - 0.7, x + 0.7, 0, 2.6, D2 - 7.08, D2 - 7, WOOD, "+z-y")
    for s in (-1, 1):
        for z in np.arange(6.2, D2 - 2, 4.6):
            m.box(*sorted((s * R, s * (R + 0.06))), 1.1, 3.0, z - 0.6, z + 0.6, WOOD)
            m.box(*sorted((s * R, s * (R + 0.14))), 0.95, 1.1, z - 0.8, z + 0.8, LIME2)


if __name__ == "__main__":
    which = sys.argv[1]
    if which == "catedral":
        cat_front()
        M.at(17.1, 0, 2.95, 0, lambda: cat_tower(True))   # the clock is on the left tower only
        M.at(-17.1, 0, 2.95, 0, lambda: cat_tower(False))
        M.part = "nave"
        cat_nave()
    else:
        cabildo()
    sf.write(sys.argv[2] if len(sys.argv) > 2 else which + ".glb", M)
