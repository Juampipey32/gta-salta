# Monumento a Güemes (Salta, Víctor Garino, 1931) for GTA Salta, sculpted with code: numpy and scipy only.
# The bronzes are distance fields (soft-blended bones, cloth sheets) turned into a mesh; the stone is
# hundreds of split blocks. Metres, +Y up, the front looks to -Z.
# Run: python guemes.py OUTPUT_FOLDER [--rapido] [--bronce] [--piedra]; see assets/monumentos/CREDITS.md
import json, math, struct, sys
import numpy as np
from scipy.ndimage import map_coordinates
from scipy.spatial import ConvexHull

rng = np.random.default_rng(1931)
COARSE = 1.7 if '--rapido' in sys.argv else 1.0
V = lambda *a: np.array(a, dtype=np.float32)


# ---------- distance fields ----------
class Field:
    def __init__(self, lo, hi, step):
        step *= COARSE
        ax = [np.arange(l, h, step, dtype=np.float32) for l, h in zip(lo, hi)]
        self.lo, self.step = V(*lo), step
        self.x, self.y, self.z = np.meshgrid(*ax, indexing="ij", sparse=True)
        self.shape = tuple(len(a) for a in ax)
        self.d = np.full(self.shape, 9.0, np.float32)

    def add(self, d, k=0.03):
        if k <= 0:
            np.minimum(self.d, d, out=self.d)
        else:
            h = np.maximum(k - np.abs(self.d - d), 0) / k
            self.d[...] = np.minimum(self.d, d) - h * h * k * 0.25

    # works on the box a part can touch and leaves the rest alone
    def near(self, lo, hi, pad):
        n = []
        for i in range(3):
            a = int((lo[i] - pad - self.lo[i]) / self.step)
            b = int((hi[i] + pad - self.lo[i]) / self.step) + 2
            n.append(slice(max(0, a), max(1, min(self.shape[i], b))))
        o = object.__new__(Field)
        o.lo, o.step, o.shape = self.lo, self.step, self.shape
        o.x, o.y, o.z = self.x[n[0]], self.y[:, n[1]], self.z[:, :, n[2]]
        o.d = self.d[tuple(n)]
        return o

    # bone: a capsule whose thickness changes from ra to rb; sx squashes it sideways
    def bone(self, a, b, ra, rb, k=0.03, sx=1.0):
        a, b = V(*a), V(*b)
        self = self.near(np.minimum(a, b), np.maximum(a, b), max(ra, rb) * max(1, sx) + k + 0.05)
        ab = b - a
        px, py, pz = self.x - a[0], self.y - a[1], self.z - a[2]
        t = np.clip((px * ab[0] + py * ab[1] + pz * ab[2]) / float(ab @ ab), 0, 1)
        r = ra + (rb - ra) * t
        q = np.sqrt(((px - ab[0] * t) / sx) ** 2 + (py - ab[1] * t) ** 2 + (pz - ab[2] * t) ** 2)
        self.add((q - r) * min(1, sx), k)

    def chain(self, pts, k=0.03, sx=1.0):
        for (a, ra), (b, rb) in zip(pts, pts[1:]):
            self.bone(a, b, ra, rb, k, sx)

    def ball(self, c, r, k=0.03):
        r = V(*(r if hasattr(r, "__len__") else (r, r, r)))
        self = self.near(V(*c) - r, V(*c) + r, k + 0.05)
        q = np.sqrt(((self.x - c[0]) / r[0]) ** 2 + ((self.y - c[1]) / r[1]) ** 2 + ((self.z - c[2]) / r[2]) ** 2)
        self.add((q - 1) * float(r.min()), k)

    # cloth hanging along a path in the y-z plane, w wide to each side, with folds
    def cloth(self, pts, thick=0.022, folds=16, amp=0.03, k=0.03, x0=0.0):
        best = None
        for (y0, z0, w0, c0), (y1, z1, w1, c1) in zip(pts, pts[1:]):
            dy, dz = y1 - y0, z1 - z0
            L = math.hypot(dy, dz)
            t = np.clip(((self.y - y0) * dy + (self.z - z0) * dz) / (L * L), 0, 1)
            w = w0 + (w1 - w0) * t
            cx = x0 + c0 + (c1 - c0) * t
            u = self.x - cx
            wave = amp * (0.35 + 0.65 * t) * np.sin(u * folds + 1.3) + 0.35 * u * u
            off = ((self.y - y0) * dz - (self.z - z0) * dy) / L + wave
            along = ((self.y - y0) * dy + (self.z - z0) * dz) / L
            ey = np.maximum(np.maximum(-along, along - L), 0)
            d = np.sqrt(off ** 2 + ey ** 2 + np.maximum(np.abs(u) - w, 0) ** 2) - thick
            best = d if best is None else np.minimum(best, d)
        self.add(best * 0.8, k)

    def disc(self, c, r, h, k=0.012, tilt=0.0):
        y = self.y - c[1] - (self.z - c[2]) * tilt
        q = np.sqrt((self.x - c[0]) ** 2 + (self.z - c[2]) ** 2) - r
        self.add(np.maximum(q, np.abs(y) - h), k)


# surface nets: one vertex per crossed cell, at the mean of its edge crossings
def mesh_of(f):
    d = f.d
    s = d < 0
    nx, ny, nz = d.shape
    corners = [(i, j, k) for i in (0, 1) for j in (0, 1) for k in (0, 1)]
    cell = lambda a, c: a[c[0]:nx - 1 + c[0], c[1]:ny - 1 + c[1], c[2]:nz - 1 + c[2]]
    count = sum(cell(s, c).astype(np.int8) for c in corners)
    idx = np.argwhere((count > 0) & (count < 8))
    ids = np.full((nx - 1, ny - 1, nz - 1), -1, np.int32)
    ids[tuple(idx.T)] = np.arange(len(idx))
    val = {c: d[idx[:, 0] + c[0], idx[:, 1] + c[1], idx[:, 2] + c[2]] for c in corners}
    acc, n = np.zeros((len(idx), 3), np.float32), np.zeros(len(idx), np.float32)
    for a in corners:
        for ax in range(3):
            if a[ax]:
                continue
            b = tuple(1 if i == ax else a[i] for i in range(3))
            va, vb = val[a], val[b]
            m = (va < 0) != (vb < 0)
            t = np.where(m, va / np.where(m, va - vb, 1), 0)
            p = np.tile(np.array(a, np.float32), (len(idx), 1))
            p[:, ax] += t
            acc[m] += p[m]
            n += m
    pos = (idx + acc / n[:, None]) * f.step + f.lo
    faces = []
    for ax in range(3):
        u, v = (ax + 1) % 3, (ax + 2) % 3
        lo = [slice(1, -1)] * 3
        lo[ax] = slice(0, -1)
        hi = list(lo)
        hi[ax] = slice(1, None)
        a, b = s[tuple(lo)], s[tuple(hi)]
        e = np.argwhere(a != b)
        inside = a[tuple(e.T)]
        base = e + 1
        base[:, ax] -= 1
        q = []
        for du, dv in ((1, 1), (0, 1), (0, 0), (1, 0)):
            c = base.copy()
            c[:, u] -= du
            c[:, v] -= dv
            q.append(ids[tuple(c.T)])
        q = np.stack(q, 1)
        q[~inside] = q[~inside][:, ::-1]
        faces += [q[:, [0, 1, 2]], q[:, [0, 2, 3]]]
    faces = np.concatenate(faces)
    faces = faces[(faces >= 0).all(1)]
    at = ((pos - f.lo) / f.step).T
    nrm = np.stack([map_coordinates(np.gradient(d, axis=a), at, order=1, mode="nearest") for a in range(3)], 1)
    nrm /= np.linalg.norm(nrm, axis=1, keepdims=True) + 1e-9
    return pos, nrm, faces


# ---------- bronzes ----------
def horse(f, lift=0.0, turn=0.0):
    f.chain([((0, 1.17, -0.5), 0.27), ((0, 1.13, 0.0), 0.31), ((0, 1.19, 0.5), 0.28)], 0.08, 0.86)
    f.ball((0, 1.16, -0.62), (0.22, 0.28, 0.2), 0.1)
    for s in (-1, 1):
        f.ball((s * 0.12, 1.2, 0.6), (0.18, 0.29, 0.27), 0.08)
        f.ball((s * 0.13, 1.2, -0.5), (0.13, 0.26, 0.2), 0.07)
    x = lambda t: turn * t
    f.chain([((0, 1.3, -0.62), 0.24), ((x(0.3), 1.62, -0.87), 0.175), ((x(0.7), 1.9, -1.03), 0.125), ((x(1), 2.02, -1.12), 0.1)], 0.07, 0.72)
    # head: skull, cheek, face and muzzle
    f.chain([((x(1), 2.04, -1.14), 0.115), ((x(1.15), 1.9, -1.33), 0.085), ((x(1.3), 1.76, -1.49), 0.07)], 0.05, 0.8)
    f.ball((x(1.05), 1.93, -1.17), (0.075, 0.11, 0.1), 0.05)
    f.ball((x(1.32), 1.735, -1.5), (0.062, 0.06, 0.055), 0.03)
    for s in (-1, 1):
        f.bone((x(1) + s * 0.055, 2.1, -1.09), (x(1) + s * 0.075, 2.26, -1.1), 0.036, 0.008, 0.02, 0.7)
        f.ball((x(1.08) + s * 0.075, 2.0, -1.235), 0.022, 0.015)
        # bridle
        f.bone((x(1) + s * 0.088, 2.07, -1.12), (x(1.22) + s * 0.07, 1.78, -1.42), 0.012, 0.012, 0.004)
    f.chain([((x(1), 2.15, -1.08), 0.05), ((x(0.75), 2.02, -0.9), 0.06), ((x(0.35), 1.77, -0.68), 0.065), ((0, 1.5, -0.46), 0.05)], 0.03, 0.5)
    # legs: shoulder/hip, elbow/stifle, knee/hock, fetlock, hoof
    fore = [(0, 0, 0), (0.22 * lift, 0, 0)]
    for s, up in ((-1, 0.0), (1, lift)):
        k = (s * 0.155, 0.6 + 0.16 * up, -0.62 - 0.26 * up)
        a = (s * 0.155, 0.19 + 0.22 * up, -0.58 - 0.08 * up + 0.06 * (1 - up) * (s < 0))
        f.chain([((s * 0.16, 1.08, -0.55), 0.13), ((s * 0.16, 0.88, -0.55), 0.085), (k, 0.058), ((k[0], k[1] - 0.06, k[2]), 0.045), (a, 0.036)], 0.045)
        f.ball(a, 0.05, 0.03)
        f.bone(a, (a[0], a[1] - 0.1, a[2] - 0.05 + 0.1 * up), 0.04, 0.05, 0.02)
        f.bone((a[0], a[1] - 0.1, a[2] - 0.05 + 0.1 * up), (a[0], a[1] - 0.15, a[2] - 0.065 + 0.13 * up), 0.058, 0.066, 0.012)
    for s, b in ((-1, 0.0), (1, 0.16)):
        h = (s * 0.15, 0.58, 0.86 + b)
        a = (s * 0.15, 0.19, 0.78 + b)
        f.chain([((s * 0.15, 1.12, 0.6), 0.2), ((s * 0.165, 0.88, 0.55 + b * 0.4), 0.13), (h, 0.06), ((h[0], h[1] - 0.09, h[2] - 0.01), 0.048), (a, 0.038)], 0.05)
        f.ball(a, 0.052, 0.03)
        f.bone(a, (a[0], 0.09, a[2] - 0.06), 0.042, 0.052, 0.02)
        f.bone((a[0], 0.09, a[2] - 0.06), (a[0], 0.04, a[2] - 0.075), 0.06, 0.068, 0.012)
    f.chain([((0, 1.36, 0.82), 0.06), ((0, 1.3, 1.0), 0.075), ((0, 1.0, 1.13), 0.095), ((0.02, 0.68, 1.16), 0.08), ((0.03, 0.45, 1.22), 0.025)], 0.04, 0.8)


def legs_and_saddle(f):
    f.ball((0, 1.4, 0.06), (0.32, 0.14, 0.4), 0.02)
    f.bone((0, 1.52, -0.26), (0, 1.62, -0.3), 0.07, 0.05, 0.03, 1.6)
    f.bone((0, 1.52, 0.33), (0, 1.62, 0.38), 0.07, 0.05, 0.03, 2)
    for s in (-1, 1):
        f.chain([((s * 0.13, 1.62, 0.04), 0.13), ((s * 0.36, 1.36, -0.26), 0.09), ((s * 0.385, 1.0, -0.12), 0.068), ((s * 0.39, 0.84, -0.1), 0.055)], 0.03)
        f.chain([((s * 0.39, 0.84, -0.1), 0.055), ((s * 0.4, 0.79, -0.27), 0.04)], 0.02)
        f.bone((s * 0.4, 0.755, -0.28), (s * 0.4, 0.755, -0.12), 0.03, 0.03, 0.004, 2)


def torso(f, lean=0.0):
    f.chain([((0, 1.62, 0.05), 0.17), ((0, 1.82, 0.04 - lean), 0.155), ((0, 2.04, 0.02 - lean), 0.175)], 0.05, 1.18)
    f.bone((-0.19, 2.12, 0.02 - lean), (0.19, 2.12, 0.02 - lean), 0.085, 0.085, 0.05)
    f.bone((0, 2.15, 0.01 - lean), (0, 2.28, -0.01 - lean), 0.065, 0.06, 0.03)


def head(f, c, beard=0.07, hair=True):
    x, y, z = c
    f.ball((x, y + 0.035, z + 0.01), (0.09, 0.105, 0.112), 0.02)
    f.ball((x, y - 0.045, z - 0.03), (0.068, 0.085, 0.075), 0.03)
    f.chain([((x, y + 0.035, z - 0.098), 0.013), ((x, y - 0.02, z - 0.128), 0.021)], 0.012)
    for s in (-1, 1):
        f.bone((x + s * 0.015, y + 0.048, z - 0.1), (x + s * 0.062, y + 0.042, z - 0.078), 0.016, 0.013, 0.01)
        f.ball((x + s * 0.05, y - 0.02, z - 0.072), 0.03, 0.02)
        f.bone((x + s * 0.004, y - 0.047, z - 0.112), (x + s * 0.05, y - 0.066, z - 0.082), 0.018, 0.012, 0.008)
        f.ball((x + s * 0.093, y + 0.005, z + 0.005), (0.016, 0.032, 0.022), 0.01)
    if beard:
        f.chain([((x, y - 0.1, z - 0.07), beard), ((x, y - 0.17, z - 0.085), beard * 0.5)], 0.03)
        for s in (-1, 1):
            f.bone((x + s * 0.075, y - 0.01, z - 0.02), (x + s * 0.045, y - 0.1, z - 0.06), 0.026, 0.035, 0.02)
    if hair:
        f.ball((x, y + 0.075, z + 0.03), (0.104, 0.092, 0.112), 0.008)
        f.ball((x, y - 0.03, z + 0.075), (0.085, 0.09, 0.05), 0.02)
        f.bone((x - 0.06, y + 0.125, z - 0.06), (x + 0.05, y + 0.14, z - 0.055), 0.03, 0.035, 0.012)


def guemes():
    f = Field((-0.85, -0.1, -1.75), (0.85, 2.95, 1.5), 0.0135)
    horse(f, 0.35, 0.05)
    legs_and_saddle(f)
    torso(f)
    head(f, (0.0, 2.395, -0.05), 0.058)
    # right arm up, hand shading the eyes: the gesture of the monument
    f.chain([((0.21, 2.12, 0.02), 0.085), ((0.47, 2.27, -0.06), 0.068), ((0.3, 2.44, -0.16), 0.05), ((0.17, 2.475, -0.19), 0.04)], 0.03)
    f.chain([((0.18, 2.48, -0.19), 0.038), ((0.0, 2.492, -0.215), 0.027)], 0.015)
    # left hand with the reins
    f.chain([((-0.21, 2.12, 0.02), 0.085), ((-0.33, 1.86, -0.03), 0.066), ((-0.1, 1.74, -0.33), 0.045), ((-0.06, 1.73, -0.38), 0.045)], 0.03)
    for s in (-1, 1):
        f.chain([((-0.06, 1.74, -0.38), 0.016), ((s * 0.13 + 0.02, 1.7, -0.85), 0.016), ((s * 0.075 + 0.06, 1.8, -1.4), 0.016)], 0.004)
        # skirts of the greatcoat, open to the sides over the legs
        f.chain([((s * 0.17, 1.66, 0.1), 0.1), ((s * 0.34, 1.42, 0.12), 0.1), ((s * 0.45, 1.08, 0.2), 0.05)], 0.05)
        yy = np.clip((1.62 - f.y) / 0.72, 0, 1)
        rad = np.hypot(f.x / (0.2 + 0.31 * yy), (f.z - 0.12) / (0.22 + 0.27 * yy))
        ang = np.arctan2(f.z - 0.12, f.x)
        wavy = 1 + 0.07 * yy * np.sin(ang * 13)
        shell = np.abs(rad - wavy) * (0.2 + 0.28 * yy) - 0.034
        cut = np.maximum(np.maximum(f.y - 1.66, 0.9 - f.y), 0.1 - f.x * s)
        f.add(np.maximum(shell * 0.7, cut), 0.03)
    f.disc((0, 1.7, 0.04), 0.205, 0.03, 0.02)
    # collar and cape blown back to his left
    f.chain([((-0.15, 2.2, 0.06), 0.045), ((0, 2.23, 0.09), 0.05), ((0.15, 2.2, 0.06), 0.045)], 0.03)
    f.cloth([(2.2, 0.1, 0.2, 0), (1.98, 0.27, 0.3, -0.04), (1.74, 0.52, 0.36, -0.12), (1.55, 0.86, 0.36, -0.2)], 0.034, 15, 0.045, 0.03)
    # sabre
    f.chain([((-0.4, 1.56, 0.1), 0.026), ((-0.5, 1.2, 0.42), 0.025), ((-0.52, 0.96, 0.74), 0.022)], 0.01)
    f.bone((-0.4, 1.56, 0.1), (-0.38, 1.66, 0.0), 0.028, 0.02, 0.01)
    # bronze base under the hooves
    f.add(np.maximum(np.hypot(f.x / 0.46, (f.z - 0.12) / 1.16) - 1, np.abs(f.y + 0.03) - 0.045) * 0.5, 0.02)
    return f


def gaucho(kind):
    f = Field((-0.85, -0.02, -1.7), (0.85, 3.2, 1.4), 0.021)
    horse(f, 0.8 if kind else 0.1, 0.06 if kind else -0.08)
    legs_and_saddle(f)
    torso(f)
    head(f, (0, 2.39, -0.03), 0.05, kind == 1)
    if kind == 0:  # poncho, wide hat, lance
        yy = np.clip((2.2 - f.y) / 0.85, 0, 1)
        ang = np.arctan2(f.z - 0.05, f.x)
        rad = np.hypot(f.x / (0.13 + 0.34 * yy), (f.z - 0.05) / (0.11 + 0.36 * yy)) - 1 - 0.05 * yy * np.sin(ang * 11)
        f.add(np.maximum(rad * 0.25, np.maximum(f.y - 2.2, 1.36 - f.y)), 0.02)
        f.disc((0, 2.5, -0.03), 0.23, 0.026, 0.02, -0.08)
        f.chain([((0, 2.52, -0.02), 0.11), ((0, 2.58, -0.02), 0.09)], 0.02)
        f.chain([((0.21, 2.1, 0.02), 0.075), ((0.42, 1.92, -0.12), 0.06), ((0.42, 1.9, -0.36), 0.048)], 0.03)
        f.bone((0.42, 0.95, -0.3), (0.42, 3.05, -0.44), 0.028, 0.026, 0.006)
        f.bone((0.42, 3.02, -0.44), (0.42, 3.17, -0.45), 0.045, 0.012, 0.006)
    else:  # waving the hat, short cape
        f.chain([((0.21, 2.12, 0.02), 0.08), ((0.4, 2.42, 0.02), 0.062), ((0.36, 2.72, -0.06), 0.048)], 0.03)
        f.disc((0.36, 2.765, -0.07), 0.2, 0.026, 0.012, 0.35)
        f.ball((0.36, 2.82, -0.07), (0.1, 0.07, 0.1), 0.02)
        f.cloth([(2.2, 0.08, 0.2, 0), (1.95, 0.24, 0.28, 0), (1.62, 0.36, 0.32, 0)], 0.036, 14, 0.035)
    f.chain([((-0.21, 2.1, 0.02), 0.08), ((-0.32, 1.86, -0.05), 0.062), ((-0.08, 1.74, -0.36), 0.046)], 0.03)
    for s in (-1, 1):
        f.chain([((-0.06, 1.74, -0.38), 0.016), ((s * 0.1, 1.72, -0.85), 0.016), ((s * 0.07, 1.78, -1.42), 0.016)], 0.004)
    return f


def bronze_mesh(f, tone=1.0):
    p, n, i = mesh_of(f)
    # patina: greener where rain sits, browner on worn, forward-facing metal
    m = 0.5 + 0.5 * np.sin(p[:, 0] * 9 + np.sin(p[:, 1] * 7) * 2) * np.sin(p[:, 2] * 6 + p[:, 1] * 3)
    up = np.clip(n[:, 1] * 0.5 + 0.5, 0, 1)
    dark, green, worn = V(0.075, 0.085, 0.08), V(0.2, 0.26, 0.235), V(0.17, 0.15, 0.115)
    c = dark + (green - dark) * (up * (0.35 + 0.5 * m))[:, None] + (worn - dark) * (0.25 * (1 - m) * (1 - up))[:, None]
    return p, n, i, c * tone


# ---------- stone ----------
ROSE = np.array([[0.62, 0.49, 0.4], [0.67, 0.55, 0.43], [0.58, 0.44, 0.37], [0.7, 0.59, 0.46], [0.55, 0.43, 0.37], [0.64, 0.49, 0.39], [0.72, 0.62, 0.5]]) ** 2.2


class Stone:
    def __init__(self):
        self.p, self.n, self.c = [], [], []

    def hull(self, pts, color):
        pts = np.asarray(pts, np.float64)
        h = ConvexHull(pts, qhull_options="QJ")
        ctr = pts[h.vertices].mean(0)
        for t in h.simplices:
            a, b, c = pts[t]
            n = np.cross(b - a, c - a)
            l = np.linalg.norm(n)
            if l < 1e-5:
                continue
            n /= l
            if n @ (a - ctr) < 0:
                b, c, n = c, b, -n
            self.p += [a, b, c]
            self.n += [n] * 3
            shade = color * (1 + 0.12 * (rng.random() - 0.5))
            self.c += [shade] * 3

    def tone(self):
        c = ROSE[rng.integers(len(ROSE))] * rng.uniform(0.86, 1.1)
        return c

    # a split block: a box with worn corners, o = centre of its face, u/v = its sides, w = outwards
    def block(self, o, u, v, w, a, b, deep, rough=0.12):
        pts = []
        for sx in (-1, 1):
            for sy in (-1, 1):
                e = np.array([rng.uniform(0.03, rough) * 1.2, rng.uniform(0.03, rough)])
                x, y = sx * a / 2, sy * b / 2
                out = rng.uniform(-0.04, rough)
                pts.append(o + u * (x - sx * e[0]) + v * (y - sy * 0.012) + w * out)
                pts.append(o + u * (x - sx * 0.012) + v * (y - sy * e[1]) + w * out)
                pts.append(o + u * (x - sx * 0.01) + v * (y - sy * 0.01) + w * (out - rough * 0.9))
                pts.append(o + u * x + v * y - w * deep)
        pts.append(o + u * rng.uniform(-0.25, 0.25) * a + v * rng.uniform(-0.25, 0.25) * b + w * rng.uniform(rough * 0.6, rough * 1.5))
        self.hull(pts, self.tone())

    def boulder(self, c, r):
        # points on a rounded box: chunky, split rocks instead of spikes
        q = rng.normal(size=(18, 3))
        q /= (np.abs(q) ** 3.2).sum(1, keepdims=True) ** (1 / 3.2)
        a, b = rng.uniform(0, math.tau), rng.uniform(-0.3, 0.3)
        q = q * np.asarray(r) * rng.uniform(0.88, 1.06, (18, 1))
        ry = np.array([[math.cos(a), 0, math.sin(a)], [0, 1, 0], [-math.sin(a), 0, math.cos(a)]])
        rz = np.array([[math.cos(b), -math.sin(b), 0], [math.sin(b), math.cos(b), 0], [0, 0, 1]])
        self.hull(q @ rz @ ry + np.asarray(c), self.tone())

    # four leaning faces of coursed blocks; half sizes at the bottom and top
    def tower(self, y0, y1, bot, top, course, wide, rough=0.12, skip=None):
        y = y0
        H = y1 - y0
        while y < y1 - 0.05:
            h = min(rng.uniform(*course), y1 - y)
            if y1 - y - h < course[0] * 0.6:
                h = y1 - y
            t = (y + h / 2 - y0) / H
            hx, hz = bot[0] + (top[0] - bot[0]) * t, bot[1] + (top[1] - bot[1]) * t
            for face in range(4):
                ang = face * math.pi / 2
                w = np.array([-math.sin(ang), 0, -math.cos(ang)])
                u = np.array([math.cos(ang), 0, -math.sin(ang)])
                half, dist = (hx, hz) if face % 2 == 0 else (hz, hx)
                lean = ((bot[1] - top[1]) if face % 2 == 0 else (bot[0] - top[0])) / H
                v = np.array([0, 1, 0]) - w * lean
                x = -half
                while x < half - 0.02:
                    a = min(rng.uniform(*wide), half - x)
                    if half - x - a < wide[0] * 0.6:
                        a = half - x
                    if not (skip and skip(face, x + a / 2, y + h / 2)):
                        self.block(u * (x + a / 2) + w * dist + np.array([0, y + h / 2, 0]), u, v, w, a * 1.01, h * 1.01, 0.45, rough)
                    x += a
            y += h

    def box(self, lo, hi, color):
        self.hull([[x, y, z] for x in (lo[0], hi[0]) for y in (lo[1], hi[1]) for z in (lo[2], hi[2])], np.asarray(color))


def stone():
    s = Stone()
    mortar = np.array([0.2, 0.16, 0.14]) ** 1.6
    # shaft
    s.tower(6.9, 13.4, (2.35, 2.35), (1.35, 1.75), (0.55, 1.15), (0.7, 1.7), 0.2)
    s.hull([[x * k, y, z * j] for y, k, j in ((6.6, 2.05, 2.05), (13.3, 1.15, 1.55)) for x in (-1, 1) for z in (-1, 1)], mortar)
    s.box((-1.3, 13.1, -1.7), (1.3, 13.46, 1.7), ROSE[3])
    # rough shoulders between the bronze band and the shaft
    s.tower(5.85, 6.95, (3.2, 3.0), (2.45, 2.45), (0.5, 0.65), (0.7, 1.5), 0.28)
    s.box((-2.7, 4.0, -2.6), (2.7, 6.7, 2.6), mortar)
    # the ledge the riders stand on, and the front wall of the fountain
    s.tower(3.45, 4.12, (4.6, 4.5), (4.35, 4.25), (0.32, 0.36), (0.7, 1.3), 0.08)
    s.box((-4.3, 3.4, -4.2), (4.3, 4.08, 4.2), ROSE[1])
    s.tower(1.7, 3.5, (5.3, 5.2), (4.9, 4.8), (0.4, 0.55), (0.6, 1.4), 0.12)
    s.box((-4.9, 1.5, -4.8), (4.9, 3.44, 4.8), ROSE[1])
    s.tower(-2.2, 1.75, (6.3, 6.2), (6.0, 5.9), (0.5, 0.8), (0.8, 1.8), 0.16)
    s.box((-5.9, -2.2, -5.8), (5.9, 1.68, 5.8), ROSE[1])
    # rock falls: two towers of boulders by the fountain, lower all around the back
    n = 0
    while n < 210:
        a = rng.uniform(0, math.tau)
        x, z = math.sin(a), -math.cos(a)
        front = -z  # 1 at the front
        if front > 0.86:
            continue
        flank = max(0, 1 - abs(front - 0.4) / 0.45)
        r = rng.uniform(5.8, 9.5 + 2.6 * flank)
        top = (2.2 + 1.5 * flank) * max(0, 1 - (r - 5.6) / (4.8 + 2 * flank)) ** 0.6
        y = rng.uniform(-1.5, max(0.1, top))
        k = rng.uniform(0.6, 1.25) * (1.15 if y < 0.8 else 0.85)
        s.boulder((x * r, y, z * r * 0.94), (k * 1.2, k * 0.85, k))
        n += 1
    # the rim of the basin at the front
    for x in np.linspace(-6.4, 6.4, 13):
        s.boulder((x + rng.uniform(-0.2, 0.2), rng.uniform(-0.1, 0.2), -8.3 - rng.uniform(0, 0.5) + abs(x) * 0.1), (0.62, 0.5, 0.5))
    return np.array(s.p, np.float32), np.array(s.n, np.float32), np.arange(len(s.p)).reshape(-1, 3), np.array(s.c, np.float32)


# ---------- glb ----------
def write(path, meshes):
    blob, views, acc, ms, nodes = b"", [], [], [], []

    def put(a, target, typ, comp):
        nonlocal blob
        blob += b"\0" * (-len(blob) % 4)
        views.append({"buffer": 0, "byteOffset": len(blob), "byteLength": a.nbytes, "target": target})
        e = {"bufferView": len(views) - 1, "componentType": comp, "count": len(a) if typ != "SCALAR" else a.size, "type": typ}
        if typ == "VEC3":
            e["min"], e["max"] = a.min(0).tolist(), a.max(0).tolist()
        acc.append(e)
        blob += a.tobytes()
        return len(acc) - 1

    for name, (p, n, i, c), mat in meshes:
        at = {"POSITION": put(p.astype("<f4"), 34962, "VEC3", 5126), "NORMAL": put(n.astype("<f4"), 34962, "VEC3", 5126), "COLOR_0": put(np.clip(c, 0, 1).astype("<f4"), 34962, "VEC3", 5126)}
        ms.append({"name": name, "primitives": [{"attributes": at, "indices": put(i.astype("<u4").ravel(), 34963, "SCALAR", 5125), "material": mat}]})
        nodes.append({"name": name, "mesh": len(ms) - 1})
        print(name, len(i), "triangulos", p.min(0).round(2), p.max(0).round(2))
    j = {"asset": {"version": "2.0", "generator": "guemes.py"}, "scene": 0, "scenes": [{"nodes": list(range(len(nodes)))}], "nodes": nodes, "meshes": ms, "accessors": acc, "bufferViews": views, "buffers": [{"byteLength": len(blob)}],
         "materials": [{"name": "bronce", "pbrMetallicRoughness": {"metallicFactor": 0.75, "roughnessFactor": 0.42}}, {"name": "piedra", "pbrMetallicRoughness": {"metallicFactor": 0, "roughnessFactor": 0.92}}]}
    js = json.dumps(j).encode()
    js += b" " * (-len(js) % 4)
    blob += b"\0" * (-len(blob) % 4)
    with open(path, "wb") as o:
        o.write(struct.pack("<III", 0x46546C67, 2, 28 + len(js) + len(blob)) + struct.pack("<II", len(js), 0x4E4F534A) + js + struct.pack("<II", len(blob), 0x004E4942) + blob)


if __name__ == "__main__":
    out = sys.argv[1] if len(sys.argv) > 1 else "."
    if "--piedra" not in sys.argv:
        write(out + "/bronce.glb", [
            ("guemes", bronze_mesh(guemes()), 0),
        ])
        write(out + "/gauchos.glb", [
            ("gaucho_lanza", bronze_mesh(gaucho(0), 0.9), 0),
            ("gaucho_saluda", bronze_mesh(gaucho(1), 0.9), 0),
        ])
    if "--bronce" not in sys.argv:
        write(out + "/piedra.glb", [("piedra", stone(), 1)])
