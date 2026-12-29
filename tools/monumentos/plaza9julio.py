# What stands in the Plaza 9 de Julio (Salta), built with code: numpy and scipy. Monumento a Arenales,
# fountain, bandstand (as restored in 2024), lamps, benches, railings and palms. Metres, +Y up.
# Run:  python plaza9julio.py OUTPUT_FOLDER ; see assets/monumentos/CREDITS.md
import math, sys
import numpy as np
import guemes as g
import san_francisco as sf
from san_francisco import lin, TAU

ROSE, ROSE2 = lin(0.66, 0.53, 0.48), lin(0.56, 0.45, 0.42)       # granite of the plinth
GREY, GREY2 = lin(0.42, 0.41, 0.4), lin(0.33, 0.33, 0.33)         # stone of the shaft
SAND, SAND2 = lin(0.8, 0.66, 0.55), lin(0.88, 0.8, 0.7)           # plaster of bandstand and pool
IRON, GREEN = lin(0.1, 0.11, 0.11), lin(0.09, 0.27, 0.2)
ROOF, ROOF2 = lin(0.36, 0.5, 0.42), lin(0.3, 0.44, 0.37)
LEAD = lin(0.36, 0.38, 0.36)

PARTS = "arenales musa_brazo musa_manto musa_rodilla piedra fuente glorieta cielo vidrio farol farol_luz banco reja fenix alta pedestal".split()
m = sf.Model()
m.parts = {k: [] for k in PARTS}


def put(name, mesh):
    p, n, i, c = mesh
    m.parts[name].append((p[i].reshape(-1, 3), n[i].reshape(-1, 3), c[i].reshape(-1, 3)))


# ---------------------------------------------------------------- bronzes
def arenales():
    f = g.Field((-0.85, -0.1, -1.75), (0.85, 2.95, 1.75), 0.0155)
    g.horse(f, 0.85, 0.0)
    g.legs_and_saddle(f)
    g.torso(f)
    g.head(f, (0, 2.395, -0.05), 0.045)
    # tall cap with its peak
    f.chain([((0, 2.47, -0.03), 0.115), ((0, 2.66, -0.02), 0.13)], 0.01)
    f.ball((0, 2.47, -0.14), (0.09, 0.02, 0.07), 0.01)
    # one hand with the reins, the other on the thigh
    f.chain([((-0.21, 2.12, 0.02), 0.085), ((-0.35, 1.85, 0.0), 0.066), ((-0.1, 1.74, -0.33), 0.046)], 0.03)
    f.chain([((0.21, 2.12, 0.02), 0.085), ((0.4, 1.86, 0.1), 0.066), ((0.3, 1.62, -0.12), 0.046)], 0.03)
    for s in (-1, 1):
        f.chain([((-0.08, 1.74, -0.36), 0.016), ((s * 0.13, 1.7, -0.85), 0.016), ((s * 0.075, 1.8, -1.4), 0.016)], 0.004)
        f.ball((s * 0.23, 2.17, 0.02), (0.1, 0.035, 0.075), 0.015)
        f.chain([((s * 0.14, 1.62, 0.16), 0.09), ((s * 0.3, 1.4, 0.32), 0.07), ((s * 0.34, 1.12, 0.42), 0.04)], 0.05)
    # the tail in the wind, sabre and base
    f.chain([((0, 1.38, 0.85), 0.07), ((0.02, 1.4, 1.1), 0.09), ((0.04, 1.3, 1.36), 0.075), ((0.05, 1.18, 1.58), 0.03)], 0.04)
    f.chain([((-0.36, 1.56, 0.14), 0.026), ((-0.45, 1.2, 0.46), 0.025), ((-0.46, 0.98, 0.8), 0.02)], 0.01)
    f.add(np.maximum(np.hypot(f.x / 0.46, (f.z - 0.12) / 1.16) - 1, np.abs(f.y + 0.03) - 0.045) * 0.5, 0.02)
    return g.bronze_mesh(f, 1.05)


# the provinces: robed women, 1.8 m, looking to -Z
def muse(kind):
    f = g.Field((-0.62, -0.03, -0.75), (0.62, 2.35, 0.62), 0.0205)
    kneel = kind == "rodilla"
    dy = -0.5 if kneel else 0.0
    folds = lambda a, y: np.sin(a * 9 + np.sin(y * 3.1) * 0.9)
    ang = np.arctan2(f.z, f.x)
    if kneel:
        f.chain([((0.12, 0.42, -0.05), 0.17), ((0.13, 0.46, -0.42), 0.13), ((0.13, 0.08, -0.44), 0.1)], 0.08)
        f.chain([((-0.12, 0.42, 0.02), 0.17), ((-0.13, 0.12, -0.2), 0.13), ((-0.12, 0.1, 0.42), 0.09)], 0.08)
        t = np.clip(f.y / 0.55, 0, 1)
        r = np.hypot(f.x / (0.42 - 0.2 * t), (f.z - 0.05) / (0.5 - 0.3 * t)) - 1 - 0.07 * folds(ang, f.y)
        f.add(np.maximum(r * 0.24, np.abs(f.y - 0.27) - 0.28), 0.08)
    else:
        t = np.clip(f.y / 1.05, 0, 1)
        r = np.hypot(f.x / (0.3 - 0.12 * t), f.z / (0.27 - 0.13 * t)) - 1 - 0.1 * (1.1 - t) * folds(ang, f.y)
        f.add(np.maximum(r * 0.17, np.maximum(-f.y, f.y - 1.08)), 0.05)
        f.bone((0.08, 0.95, -0.03), (0.1, 0.5, -0.2), 0.11, 0.08, 0.09)   # the bent knee under the cloth
    y = lambda v: v + dy
    f.chain([((0, y(1.02), 0), 0.15), ((0, y(1.2), 0), 0.125), ((0, y(1.4), -0.01), 0.15)], 0.06, 1.15)
    for s in (-1, 1):
        f.ball((s * 0.075, y(1.35), -0.12), 0.062, 0.05)
    f.bone((-0.15, y(1.48), 0), (0.15, y(1.48), 0), 0.066, 0.066, 0.05)
    f.bone((0, y(1.5), 0), (0, y(1.62), -0.015), 0.05, 0.045, 0.03)
    c = (0, y(1.72), -0.02)
    f.ball(c, (0.078, 0.108, 0.096), 0.02)
    f.ball((0, c[1] + 0.03, 0.03), (0.098, 0.1, 0.1), 0.02)
    f.ball((0, c[1] - 0.01, 0.12), 0.055, 0.03)                           # hair in a bun
    f.chain([((0, c[1] + 0.02, -0.105), 0.01), ((0, c[1] - 0.02, -0.122), 0.014)], 0.012)
    f.chain([((-0.09, c[1] + 0.09, -0.02), 0.018), ((0, c[1] + 0.115, -0.07), 0.018), ((0.09, c[1] + 0.09, -0.02), 0.018)], 0.012)
    if kind == "brazo":
        f.chain([((0.17, 1.47, 0), 0.058), ((0.36, 1.66, -0.06), 0.045), ((0.33, 1.98, -0.12), 0.034)], 0.025)
        f.ball((0.325, 2.03, -0.13), (0.036, 0.06, 0.03), 0.02)
        f.chain([((-0.17, 1.47, 0), 0.058), ((-0.25, 1.2, 0.03), 0.045), ((-0.12, 1.08, -0.16), 0.036)], 0.025)
    elif kneel:
        for s in (-1, 1):
            f.chain([((s * 0.17, y(1.47), 0), 0.056), ((s * 0.19, y(1.36), -0.24), 0.045), ((s * 0.08, y(1.46), -0.52), 0.032)], 0.025)
    else:
        f.chain([((0.17, 1.47, 0), 0.058), ((0.25, 1.2, -0.03), 0.046), ((0.03, 1.22, -0.2), 0.036)], 0.025)
        f.chain([((-0.17, 1.47, 0), 0.058), ((-0.24, 1.18, 0.02), 0.046), ((-0.2, 0.92, -0.08), 0.036)], 0.025)
        f.chain([((0.19, 1.5, 0.02), 0.06), ((0.05, 1.3, -0.14), 0.05), ((-0.17, 1.02, -0.13), 0.06), ((-0.24, 0.6, -0.12), 0.05), ((-0.26, 0.3, -0.12), 0.035)], 0.03)
    # cloak down the back
    h = (1.5 + dy)
    f.cloth([(h, 0.1, 0.17, 0), (h * 0.55, 0.2, 0.24, 0.02), (0.05, 0.3 + (0.12 if kneel else 0), 0.3, 0.04)], 0.03, 19, 0.03, 0.05)
    return g.bronze_mesh(f, 1.15)


# ---------------------------------------------------------------- stone of the monument
def outline(hx, hz, bow, n=9):
    # a rectangle whose short ends (front and back) are curved out
    a = np.linspace(-1, 1, n)
    front = [(t * hx, -hz - bow * (1 - t * t)) for t in a]
    return front + [(-x, -z) for x, z in front]


def slab(o0, o1, y0, y1, color, top=True):
    k = len(o0)
    for i in range(k):
        j = (i + 1) % k
        a, b, c, d = (*o0[i], y0), (*o0[j], y0), (*o1[j], y1), (*o1[i], y1)
        q = [np.array((p[0], p[2], p[1])) for p in (a, b, c, d)]
        nn = np.cross(q[1] - q[0], q[3] - q[0])
        nn /= np.linalg.norm(nn) + 1e-9
        if nn[0] * (q[0][0] + q[1][0]) + nn[2] * (q[0][2] + q[1][2]) < 0:
            nn = -nn
        m.face(q, nn, color)
    if top:
        for i in range(k):
            j = (i + 1) % k
            m.face([(0, y1, 0), (o1[i][0], y1, o1[i][1]), (o1[j][0], y1, o1[j][1])], (0, 1, 0), color)


def monument_stone():
    m.part = "piedra"
    # three round steps and the lawn on top
    for i, r in enumerate((9.2, 8.8, 8.4)):
        m.lathe(0, 0, [(r, -0.6), (r, 0.16 * (i + 1)), (r - 0.5, 0.16 * (i + 1))], ROSE2 if i % 2 else ROSE, 48)
    m.lathe(0, 0, [(7.95, 0.47), (0, 0.47)], lin(0.27, 0.42, 0.17), 48)
    o = lambda e, b=0.0: outline(3.1 + e, 3.9 + e, 0.9 + b)
    slab(o(0.25), o(0.25), 0.48, 0.95, ROSE2)
    slab(o(0.08), o(0), 0.95, 3.0, ROSE)
    slab(o(0.16), o(0.2), 3.0, 3.3, ROSE2)
    for s in (-1, 1):     # joints between the blocks and small plaques
        for z in (-3.4, -1.7, 1.7, 3.4):
            m.box(*sorted((s * 3.0, s * 3.13)), 0.95, 3.0, z - 0.025, z + 0.025, GREY2)
        m.box(*sorted((s * 3.0, s * 3.16)), 1.7, 2.35, -0.55, 0.55, lin(0.16, 0.15, 0.12))
    m.box(-0.9, 0.9, 1.4, 2.5, -5.02, -4.6, lin(0.16, 0.15, 0.12))
    r = lambda x, z: [(-x, -z), (x, -z), (x, z), (-x, z)]
    slab(r(1.75, 2.35), r(1.75, 2.35), 3.3, 3.95, GREY2)
    slab(r(1.5, 2.1), r(1.15, 1.75), 3.95, 7.7, GREY)
    slab(r(1.15, 1.75), r(1.32, 1.94), 7.62, 7.74, GREY2)
    slab(r(1.32, 1.94), r(1.34, 1.96), 7.74, 8.0, GREY2)
    for s in (-1, 1):     # bronze relief on both long sides
        m.face([(s * 1.47, 4.5, -1.3), (s * 1.47, 4.5, 1.3), (s * 1.24, 7.0, 1.2), (s * 1.24, 7.0, -1.2)], (s, 0.09, 0), lin(0.2, 0.2, 0.17))
        for i, z in enumerate(np.linspace(-0.98, 0.98, 6)):
            h = 0.12 * (i % 2)
            m.lathe(s * 1.3, z, [(0.15, 4.6), (0.13, 5.3), (0.2, 5.9 + h), (0.07, 6.12 + h), (0.12, 6.3 + h), (0.1, 6.42 + h), (0, 6.5 + h)], lin(0.23, 0.24, 0.21), 8)


# ---------------------------------------------------------------- fountain
def fountain():
    m.part = "fuente"
    P = lambda pr, c, n=40, **k: m.lathe(0, 0, pr, c, n, **k)
    P([(5.3, -0.5), (5.3, 0.14), (4.6, 0.14)], ROSE2)
    P([(4.6, 0.14), (4.6, 0.3), (4.45, 0.36), (4.42, 0.68), (4.6, 0.74), (4.6, 0.86), (4.05, 0.86), (4.05, 0.05)], SAND)
    P([(4.05, 0.08), (0, 0.08)], lin(0.2, 0.36, 0.42))
    P([(1.35, 0), (1.35, 1.5), (1.2, 1.6), (0, 1.6)], SAND, 6, flat=True)
    P([(1.05, 1.6), (1.05, 1.95), (0.95, 2.0), (0.95, 2.3), (1.02, 2.36), (0.8, 2.42), (0.62, 2.55), (0.42, 2.9), (0.36, 3.5), (0.6, 3.78)], LEAD, 16)
    for i in range(4):    # children holding the bowl
        a = i / 4 * TAU + 0.4
        x, z = math.cos(a) * 0.62, math.sin(a) * 0.62
        m.lathe(x, z, [(0.1, 2.42), (0.15, 2.7), (0.17, 2.95), (0.14, 3.12), (0.06, 3.2), (0.11, 3.32), (0.1, 3.42), (0, 3.5)], LEAD, 8)
        for s in (-1, 1):
            m.lathe(x + math.cos(a + s * 1.4) * 0.17, z + math.sin(a + s * 1.4) * 0.17, [(0.045, 3.05), (0.035, 3.7)], LEAD, 5)
    n = 40                # big fluted bowl
    pr = [(0.5, 3.66), (1.2, 3.8), (1.75, 4.02), (1.98, 4.2)]
    for (r0, y0), (r1, y1) in zip(pr, pr[1:]):
        for i in range(n * 2):
            q = []
            for r, y, k in ((r0, y0, i), (r1, y1, i), (r1, y1, i + 1), (r0, y0, i + 1)):
                a = k / (n * 2) * TAU
                e = r * (1 - (0.045 if k % 2 else 0))
                q.append((math.cos(a) * e, y, math.sin(a) * e))
            a = (i + 0.5) / (n * 2) * TAU
            w = 0.9 if i % 2 else -0.9
            m.face(q, np.array([math.cos(a + w) * 0.6, -0.8, math.sin(a + w) * 0.6]), LEAD)
    P([(1.98, 4.2), (2.08, 4.24), (2.08, 4.34), (1.9, 4.36), (1.85, 4.26)], LEAD)
    P([(0.42, 4.2), (0.46, 4.45), (0.3, 4.55), (0.34, 4.72), (0, 4.74)], LEAD, 16)
    P([(0.16, 4.72), (0.12, 5.9), (0.3, 6.02), (0.62, 6.16), (0.68, 6.24), (0.55, 6.27)], LEAD, 20)
    P([(0.14, 6.2), (0.1, 6.45), (0.2, 6.55), (0.07, 6.7), (0, 6.95)], LEAD, 10)
    P([(1.2, 1.62), (1.0, 1.75)], LEAD, 16)


# ---------------------------------------------------------------- bandstand; two stairs at +-45 from the front (-Z)
FLOOR, RAD, STAIR = 1.5, 4.75, math.pi / 4
def bandstand():
    m.part = "glorieta"
    n = 48
    gaps = [math.pi / 2 * 3 + s * STAIR for s in (-1, 1)]    # angles in x-z (cos, sin)
    def ring(pr, color, r_gap=0.0):
        for i in range(n):
            a0, a1 = i / n * TAU, (i + 1) / n * TAU
            am = (a0 + a1) / 2
            if r_gap and any(abs((am - q + math.pi) % TAU - math.pi) < r_gap for q in gaps):
                continue
            for (r0, y0), (r1, y1) in zip(pr, pr[1:]):
                l = math.hypot(r1 - r0, y1 - y0)
                nn = (math.cos(am) * (y1 - y0) / l, -(r1 - r0) / l, math.sin(am) * (y1 - y0) / l)
                m.face([(math.cos(a) * r, y, math.sin(a) * r) for a, r, y in ((a0, r0, y0), (a0, r1, y1), (a1, r1, y1), (a1, r0, y0))], nn, color)
    ring([(RAD + 0.12, -0.6), (RAD + 0.12, 0.3), (RAD, 0.36), (RAD, 1.15), (RAD + 0.14, 1.22), (RAD + 0.14, 1.36), (RAD, 1.42), (RAD, FLOOR)], SAND)
    ring([(RAD, FLOOR), (RAD, 1.95), (RAD - 0.3, 1.95), (RAD - 0.3, FLOOR)], SAND2, 0.36)
    m.lathe(0, 0, [(RAD, FLOOR), (3.4, FLOOR)], lin(0.5, 0.27, 0.2), n)
    m.lathe(0, 0, [(3.4, FLOOR), (0, FLOOR)], lin(0.6, 0.38, 0.27), n)
    # railing between the columns, on the low wall
    for i in range(96):
        a = i / 96 * TAU
        if any(abs((a - q + math.pi) % TAU - math.pi) < 0.38 for q in gaps):
            continue
        m.lathe(math.cos(a) * 4.6, math.sin(a) * 4.6, [(0.013, 1.95), (0.013, 2.5)], IRON, 4)
    ring([(4.64, 2.5), (4.64, 2.55), (4.56, 2.55), (4.56, 2.5)], IRON, 0.36)
    for i in range(8):
        a = (i + 0.5) / 8 * TAU
        m.lathe(math.cos(a) * 4.6, math.sin(a) * 4.6, [(0.13, FLOOR), (0.13, 2.0), (0.075, 2.1), (0.065, 4.3), (0.12, 4.45), (0.14, 4.6)], GREEN, 8)
    # roof with eight faces, swept up to the glass lantern
    ph = 0.0
    pr = [(6.1, 4.55), (4.3, 5.1), (2.6, 5.85), (1.5, 6.5)]
    m.lathe(0, 0, pr, ROOF, 8, flat=True, phase=ph)
    m.lathe(0, 0, [(6.1, 4.36), (6.1, 4.55)], ROOF2, 8, flat=True, phase=ph)
    for i in range(8):      # ribs and the cut-out fringe
        a, b = i / 8 * TAU, (i + 1) / 8 * TAU
        for (r0, y0), (r1, y1) in zip(pr, pr[1:]):
            p0, p1 = np.array((math.cos(a) * r0, y0, math.sin(a) * r0)), np.array((math.cos(a) * r1, y1, math.sin(a) * r1))
            sd = np.array((-math.sin(a), 0, math.cos(a))) * 0.05
            m.face([p0 - sd + (0, .04, 0), p0 + sd + (0, .04, 0), p1 + sd + (0, .04, 0), p1 - sd + (0, .04, 0)], (0, 1, 0), ROOF2)
        for k in range(18):
            t0, t1 = k / 18, (k + 1) / 18
            q = lambda t: np.array((math.cos(a) * (1 - t) + math.cos(b) * t, 0, math.sin(a) * (1 - t) + math.sin(b) * t)) * 6.1
            nn = np.array((math.cos((a + b) / 2), 0, math.sin((a + b) / 2)))
            for s in (1, -1):
                m.face([q(t0) + (0, 4.36, 0), q(t1) + (0, 4.36, 0), q((t0 + t1) / 2) + (0, 4.2, 0)], nn * s, ROOF2)
    m.lathe(0, 0, [(1.55, 6.48), (1.55, 6.6), (1.42, 6.62)], GREEN, 8, flat=True)
    for i in range(8):
        a = i / 8 * TAU
        m.lathe(math.cos(a) * 1.4, math.sin(a) * 1.4, [(0.06, 6.6), (0.06, 7.75)], GREEN, 5)
    m.lathe(0, 0, [(1.42, 7.72), (1.62, 7.74), (1.62, 7.84), (0.75, 8.35), (0.22, 8.75), (0.2, 8.95), (0.07, 9.1), (0.12, 9.25), (0, 9.6)], ROOF, 8, flat=True)
    m.part = "vidrio"
    m.lathe(0, 0, [(1.38, 6.6), (1.38, 7.74)], lin(0.25, 0.42, 0.44), 8, flat=True)
    for i in range(8):      # star of coloured glass on every pane
        a = (i + 0.5) / 8 * TAU
        nn, u = np.array((math.cos(a), 0, math.sin(a))), np.array((-math.sin(a), 0, math.cos(a)))
        c = nn * (1.38 * math.cos(math.pi / 8) + 0.015) + (0, 7.17, 0)
        for k in range(12):
            r = lambda j: 0.27 if j % 2 == 0 else 0.13
            e = lambda j: c + (u * math.cos(j / 12 * TAU) + np.array((0, 1, 0)) * math.sin(j / 12 * TAU)) * r(j)
            m.face([c, e(k), e(k + 1)], nn, lin(0.95, 0.72, 0.2) if i % 2 else lin(0.2, 0.4, 0.85))
    m.part = "cielo"
    m.lathe(0, 0, [(0, 4.5), (6.02, 4.42)], lin(0.86, 0.76, 0.6), 8, flat=True)
    m.part = "glorieta"
    def stair():            # along -Z from the platform
        k, d, w = 9, 0.3, 1.5
        for i in range(k):
            m.box(-w, w, -0.6, FLOOR - (i + 1) * FLOOR / (k + 1), -4.7 - (i + 1) * d, -4.6 - i * d, SAND2 if i % 2 else SAND, "+z")
        end = -4.7 - k * d
        for s in (-1, 1):
            x0, x1 = sorted((s * w, s * (w + 0.32)))
            for x, nx in ((x0, -1), (x1, 1)):
                m.face([(x, -0.6, -4.4), (x, 1.95, -4.4), (x, 0.75, end), (x, -0.6, end)], (nx, 0, 0), SAND)
            m.face([(x0, 1.95, -4.4), (x1, 1.95, -4.4), (x1, 0.75, end), (x0, 0.75, end)], np.array((0, 0.91, -0.41)), SAND2)
            cx = (x0 + x1) / 2
            m.box(cx - 0.25, cx + 0.25, -0.6, 0.98, end - 0.4, end + 0.1, SAND2)
            m.box(cx - 0.31, cx + 0.31, 0.98, 1.06, end - 0.46, end + 0.16, SAND2)
            m.lathe(cx, end - 0.15, [(0.1, 1.06), (0.08, 1.14), (0.2, 1.24), (0.23, 1.36), (0.17, 1.5), (0, 1.57)], SAND2, 12)
        for i in range(4):  # handrail in the middle
            z = -4.75 - i * 0.85
            y = FLOOR * (1 - (i * 0.85 + 0.1) / 2.75)
            m.lathe(0, z, [(0.025, max(-0.1, y - 0.3)), (0.025, y + 0.9)], IRON, 5)
        m.face([(-0.03, 2.38, -4.7), (0.03, 2.38, -4.7), (0.03, 0.98, -7.32), (-0.03, 0.98, -7.32)], (0, 1, 0), IRON)
        for s in (-1, 1):
            m.face([(s * 0.03, 2.38, -4.7), (s * 0.03, 2.3, -4.7), (s * 0.03, 0.9, -7.32), (s * 0.03, 0.98, -7.32)], (s, 0, 0), IRON)
    for s in (-1, 1):
        m.at(0, 0, 0, s * STAIR, stair)
    # the little window between the stairs, and the planters around
    m.box(-0.75, 0.75, 0.42, 1.0, -RAD - 0.06, -RAD + 0.2, lin(0.1, 0.1, 0.1))
    for x in np.linspace(-0.6, 0.6, 7):
        m.box(x - 0.02, x + 0.02, 0.42, 1.0, -RAD - 0.09, -RAD - 0.06, IRON)
    for a0, a1 in ((-0.33, 0.33), (1.25, 5.03)):
        k = max(4, int((a1 - a0) / 0.12))
        for i in range(k):
            t0, t1 = a0 + (a1 - a0) * i / k, a0 + (a1 - a0) * (i + 1) / k
            pt = lambda t, r, y: (-math.sin(t) * r, y, -math.cos(t) * r)
            tm = (t0 + t1) / 2
            o = np.array((-math.sin(tm), 0, -math.cos(tm)))
            m.face([pt(t0, 6.5, -0.6), pt(t1, 6.5, -0.6), pt(t1, 6.5, 0.45), pt(t0, 6.5, 0.45)], o, SAND)
            m.face([pt(t0, 6.5, 0.45), pt(t1, 6.5, 0.45), pt(t1, 6.22, 0.45), pt(t0, 6.22, 0.45)], (0, 1, 0), SAND2)
            m.face([pt(t0, 6.22, 0.36), pt(t1, 6.22, 0.36), pt(t1, 4.7, 0.36), pt(t0, 4.7, 0.36)], (0, 1, 0), lin(0.25, 0.4, 0.16))


# ---------------------------------------------------------------- street furniture
def lamp():
    m.part = "farol"
    m.lathe(0, 0, [(0.2, -0.2), (0.2, 0.18), (0.14, 0.24), (0.16, 0.5), (0.1, 0.62), (0.075, 0.9), (0.06, 2.7), (0.1, 2.78), (0.05, 2.9), (0.05, 3.55), (0.02, 3.6)], IRON, 10)
    m.box(-0.13, 0.13, 3.5, 3.95, -0.03, 0.03, IRON)        # shield of the city
    m.box(-0.09, 0.09, 3.56, 3.88, -0.04, 0.04, lin(0.3, 0.3, 0.28))
    for s in (-1, 1):
        t = np.linspace(0, 1, 7)
        line = [(s * 0.42 * math.sin(a * math.pi / 2), 2.62 + 0.42 * (1 - math.cos(a * math.pi / 2)) - 0.12 * math.sin(a * math.pi)) for a in t]
        for z in (-0.02, 0.02):
            m.band(line, 0.05, z, z + 0.02, IRON)
        m.lathe(s * 0.42, 0, [(0.05, 3.0), (0.12, 3.06), (0.12, 3.1)], IRON, 4, flat=True, phase=math.pi / 4)
        m.lathe(s * 0.42, 0, [(0.24, 3.5), (0.24, 3.54), (0.1, 3.68), (0.05, 3.72), (0.03, 3.84), (0, 3.9)], IRON, 4, flat=True, phase=math.pi / 4)
        for i in range(4):
            a = i / 4 * TAU + math.pi / 4
            for y, r in ((0, 0),):
                p0, p1 = (s * 0.42 + math.cos(a) * 0.125, 3.08, math.sin(a) * 0.125), (s * 0.42 + math.cos(a) * 0.225, 3.52, math.sin(a) * 0.225)
                w = np.array((-math.sin(a), 0, math.cos(a))) * 0.012
                m.face([np.array(p0) - w, np.array(p0) + w, np.array(p1) + w, np.array(p1) - w], (math.cos(a), 0, math.sin(a)), IRON)
    m.part = "farol_luz"
    for s in (-1, 1):
        m.lathe(s * 0.42, 0, [(0.12, 3.1), (0.215, 3.5)], lin(0.95, 0.93, 0.86), 4, flat=True, phase=math.pi / 4)


def bench():                # faces -Z
    m.part = "banco"
    for i in range(5):
        z = -0.24 + i * 0.105
        m.box(-0.9, 0.9, 0.42, 0.45, z - 0.043, z + 0.043, GREEN)
    for i in range(5):
        y, z = 0.54 + i * 0.09, 0.26 + i * 0.035
        m.box(-0.9, 0.9, y, y + 0.075, z, z + 0.03, GREEN)
    for x in (-0.72, 0.72):
        m.box(x - 0.025, x + 0.025, 0.36, 0.42, -0.28, 0.28, IRON)
        m.box(x - 0.025, x + 0.025, -0.1, 0.38, -0.28, -0.22, IRON)
        m.box(x - 0.025, x + 0.025, -0.1, 0.42, 0.2, 0.27, IRON)
        m.face([(x, 0.4, 0.22), (x, 0.4, 0.3), (x, 1.0, 0.46), (x, 1.0, 0.41)], (1, 0, 0), IRON)
        m.face([(x, 0.4, 0.22), (x, 0.4, 0.3), (x, 1.0, 0.46), (x, 1.0, 0.41)], (-1, 0, 0), IRON)
        m.box(x - 0.03, x + 0.03, 0.62, 0.66, -0.26, 0.3, IRON)
        m.box(x - 0.02, x + 0.02, 0.42, 0.62, -0.24, -0.2, IRON)


def railing():              # two metres along X
    m.part = "reja"
    m.box(-1, 1, 0.12, 0.15, -0.012, 0.012, IRON, "-x+x")
    m.box(-1, 1, 0.56, 0.59, -0.012, 0.012, IRON, "-x+x")
    m.box(-1.03, -0.97, -0.2, 0.72, -0.025, 0.025, IRON, "-y")
    for i in range(1, 13):
        x = -1 + i * 2 / 13
        m.box(x - 0.009, x + 0.009, 0.04, 0.68, -0.009, 0.009, IRON, "-y")


def palm(part, h, r0, r1, n, length, droop, skirt):
    m.part = part
    rs = np.random.default_rng(9)
    bark, bark2 = lin(0.42, 0.34, 0.26), lin(0.36, 0.29, 0.22)
    k = int(h / 0.42)
    for i in range(k):      # trunk with the scars of old leaves
        a, b = i / k, (i + 1) / k
        r = lambda t: r1 + (r0 - r1) * (1 - t) ** 3
        m.lathe(0, 0, [(r(a) * 1.06, a * h - (0.4 if i == 0 else 0)), (r(b) * 0.95, b * h)], bark if i % 2 else bark2, 9)
    m.lathe(0, 0, [(r1, h - 0.2), (r1 * 2.1, h + 0.25), (r1 * 1.4, h + 0.7), (0, h + 0.85)], lin(0.45, 0.33, 0.18), 9)
    def frond(az, up, L, col, sag):
        seg, wide = 8, 0.085 * L + 0.12
        p, e = np.array((math.cos(az) * r1, h + 0.45, math.sin(az) * r1)), up
        out, side = np.array((math.cos(az), 0, math.sin(az))), np.array((-math.sin(az), 0, math.cos(az)))
        for i in range(seg):
            d = out * math.cos(e) + np.array((0, math.sin(e), 0))
            nrm = -out * math.sin(e) + np.array((0, math.cos(e), 0))
            q = p + d * L / seg
            t = (i + 0.5) / seg
            w = wide * (0.55 + 1.5 * t) * min(1, (1.08 - t) * 3.2)
            for s in (-1, 1):
                for j in (0, 0.5):      # leaflets: slim, swept forward, hanging a little
                    a0 = p + (q - p) * j
                    a1 = a0 + (q - p) * 0.4
                    tip = a0 + side * s * w * 2.6 + d * L / seg * 1.5 - nrm * w * 0.55
                    nn = nrm + side * s * 0.45
                    m.tris([a0, a1, tip], [nn / np.linalg.norm(nn)] * 3, col * (0.86 + 0.2 * (1 - t)))
            p = q
            e -= sag / seg
    leaf, dry = lin(0.33, 0.45, 0.2), lin(0.47, 0.4, 0.25)
    for i in range(n):
        t = i / n
        az = i * 2.39996 + rs.uniform(-0.1, 0.1)
        frond(az, 1.35 - 1.55 * t, length * rs.uniform(0.88, 1.08), leaf * (0.75 + 0.5 * (1 - t)) * rs.uniform(0.9, 1.1), droop)
    for i in range(skirt):
        frond(i * 2.39996 + 1, -0.75 - 0.4 * (i % 3) / 2, length * 0.62, dry * rs.uniform(0.8, 1.05), 0.6)


def pedestal():
    m.part = "pedestal"
    W = lin(0.86, 0.84, 0.79)
    for x, y0, y1 in ((0.62, -0.4, 0.14), (0.52, 0.14, 0.24), (0.44, 0.24, 0.92), (0.52, 0.92, 1.0), (0.6, 1.0, 1.12)):
        m.box(-x, x, y0, y1, -x, x, W)


if __name__ == "__main__":
    put("arenales", arenales())
    for k in ("brazo", "manto", "rodilla"):
        put("musa_" + k, muse(k))
    monument_stone()
    fountain()
    bandstand()
    lamp()
    bench()
    railing()
    palm("fenix", 8.2, 0.52, 0.34, 40, 4.0, 1.5, 16)
    palm("alta", 15.5, 0.34, 0.2, 26, 2.2, 1.7, 16)
    pedestal()
    # the bronzes go apart: they get simplified, the rest does not
    out = sys.argv[1] if len(sys.argv) > 1 else "."
    whole = m.parts
    for name, pick in (("bronces", PARTS[:4]), ("piezas", PARTS[4:])):
        m.parts = {k: whole[k] for k in pick}
        sf.write(f"{out}/plaza9-{name}.glb", m)
