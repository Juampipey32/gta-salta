# Cabildo y Catedral Basílica de Salta for GTA Salta, modelled in Blender (bpy) from their known layout.
# Blender axes: +Y = front (the facade looks onto Plaza 9 de Julio), +Z = up, metres.
# Run:  python tools/blender/monumentos.py -- monumentos-sin-comprimir.glb
import bpy, bmesh, math, sys, os
from mathutils import Vector

OUT = sys.argv[sys.argv.index("--") + 1] if "--" in sys.argv else "monumentos.glb"

MATS = {}


def mat(name, color, rough=0.8, metal=0.0):
    if name in MATS:
        return MATS[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes.get("Principled BSDF")
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    MATS[name] = m
    return m


def select_only(o):
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o


def apply_tf(o):
    select_only(o)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)


def apply_mods(o):
    select_only(o)
    for m in list(o.modifiers):
        bpy.ops.object.modifier_apply(modifier=m.name)


def box(size, loc, material, name="box", bevel=0.0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
    o = bpy.context.active_object
    o.name = name
    o.scale = size
    apply_tf(o)
    if bevel:
        m = o.modifiers.new("b", "BEVEL")
        m.width = bevel
        m.segments = 1
        apply_mods(o)
    o.data.materials.append(material)
    return o


def cyl(r, depth, loc, material, verts=24, rot=(0, 0, 0), name="cyl", r2=None):
    if r2 is None:
        bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=depth, location=loc, rotation=rot)
    else:
        bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r, radius2=r2, depth=depth, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.name = name
    apply_tf(o)
    o.data.materials.append(material)
    return o


def dome(r, loc, material, zscale=1.0, segs=32, rings=12, name="dome"):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segs, ring_count=rings, radius=r, location=loc)
    o = bpy.context.active_object
    o.name = name
    # keep the upper half
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < -1e-4], context="VERTS")
    bm.to_mesh(o.data)
    bm.free()
    o.scale = (1, 1, zscale)
    apply_tf(o)
    o.data.materials.append(material)
    select_only(o)
    bpy.ops.object.shade_smooth()
    return o


def join(objs, name):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    o = bpy.context.active_object
    o.name = name
    return o


def arch_cutter(cx, y0, y1, z0, w, spring):
    """A round-headed opening: a box up to the spring line and a half cylinder on top."""
    depth = y1 - y0
    b = box((w, depth, spring - z0), (cx, (y0 + y1) / 2, (z0 + spring) / 2), MATS["wall"])
    c = cyl(w / 2, depth, (cx, (y0 + y1) / 2, spring), MATS["wall"], verts=20, rot=(math.pi / 2, 0, 0))
    return [b, c]


def through_arches(cx, cy, span, z0, w, spring):
    """Arched openings through a square tower on all four faces."""
    out = arch_cutter(0, -span / 2, span / 2, z0, w, spring)
    rot = arch_cutter(0, -span / 2, span / 2, z0, w, spring)
    for c in rot:
        c.rotation_euler = (0, 0, math.pi / 2)
        apply_tf(c)
    for c in out + rot:
        c.location = (cx, cy, 0)
        apply_tf(c)
    return out + rot


def cut(target, cutters):
    if not cutters:
        return target
    tool = join(cutters, "cutter")
    m = target.modifiers.new("cut", "BOOLEAN")
    m.object = tool
    m.operation = "DIFFERENCE"
    m.solver = "EXACT"
    # the cutter is many overlapping boxes and half cylinders
    m.use_self = True
    m.use_hole_tolerant = True
    apply_mods(target)
    bpy.data.objects.remove(tool)
    return target


def gable_roof(x0, x1, y0, y1, z0, ridge, material, along="x", name="roof"):
    """A prism roof. along='x': ridge runs along x; along='y': ridge runs along y."""
    bm = bmesh.new()
    if along == "x":
        ym = (y0 + y1) / 2
        p = [(x0, y0, z0), (x0, y1, z0), (x0, ym, ridge), (x1, y0, z0), (x1, y1, z0), (x1, ym, ridge)]
    else:
        xm = (x0 + x1) / 2
        p = [(x0, y0, z0), (x1, y0, z0), (xm, y0, ridge), (x0, y1, z0), (x1, y1, z0), (xm, y1, ridge)]
    v = [bm.verts.new(q) for q in p]
    for f in ((0, 2, 1), (3, 4, 5), (0, 3, 5, 2), (1, 2, 5, 4), (0, 1, 4, 3)):
        bm.faces.new([v[i] for i in f])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(o)
    o.data.materials.append(material)
    return o


def pyramid(cx, cy, half, z0, h, material, name="pyr"):
    o = cyl(half * 1.414, h, (cx, cy, z0 + h / 2), material, verts=4, rot=(0, 0, math.pi / 4), r2=0.05, name=name)
    return o


def materials():
    mat("wall", (0.9, 0.88, 0.83), rough=0.9)  # whitewash
    mat("stone", (0.62, 0.6, 0.56), rough=0.85)
    mat("wood", (0.22, 0.12, 0.06), rough=0.7)
    mat("roof_tile", (0.62, 0.3, 0.18), rough=0.85)
    mat("dark", (0.05, 0.05, 0.06), rough=0.9)
    mat("glass_dark", (0.04, 0.05, 0.07), rough=0.2)
    mat("pink", (0.8, 0.46, 0.33), rough=0.85)  # cathedral walls
    mat("cream", (0.93, 0.87, 0.74), rough=0.8)  # cathedral trim
    mat("dome_tile", (0.33, 0.36, 0.4), rough=0.5, metal=0.2)
    mat("iron", (0.08, 0.08, 0.09), rough=0.5, metal=0.6)
    mat("gold", (0.8, 0.62, 0.25), rough=0.35, metal=1.0)


# ------------------------------------------------------------------ Cabildo
def cabildo():
    W = 57.0  # frontage along Caseros
    N = 15  # arches per gallery
    bay = W / N
    parts = []
    g1, g2 = 5.2, 4.6  # storey heights
    zf = g1 + 0.35  # upper floor level
    top = zf + g2
    gal = 4.2  # gallery depth
    D = 15.0  # depth of the front wing
    # front arcade walls (ground and upper), arches cut through
    a1 = box((W, 0.9, g1), (0, -0.45, g1 / 2), MATS["wall"], "arcade1")
    cuts = []
    for i in range(N):
        cx = -W / 2 + bay * (i + 0.5)
        cuts += arch_cutter(cx, -1.2, 0.3, -0.1, bay * 0.66, 3.25)
    parts.append(cut(a1, cuts))
    a2 = box((W, 0.7, g2), (0, -0.55, zf + g2 / 2), MATS["wall"], "arcade2")
    cuts = []
    for i in range(N):
        cx = -W / 2 + bay * (i + 0.5)
        cuts += arch_cutter(cx, -1.2, 0.3, zf + 0.0, bay * 0.6, zf + 2.85)
    parts.append(cut(a2, cuts))
    # floor band / cornice between storeys and the top cornice
    parts.append(box((W + 0.4, 1.3, 0.35), (0, -0.55, g1 + 0.17), MATS["wall"], "band", bevel=0.05))
    parts.append(box((W + 0.6, 1.5, 0.3), (0, -0.6, top + 0.15), MATS["wall"], "cornice", bevel=0.05))
    # pier plinths
    for i in range(N + 1):
        x = -W / 2 + bay * i
        parts.append(box((bay * 0.36, 1.05, 0.5), (x, -0.45, 0.25), MATS["stone"], "plinth"))
    # wooden balustrade in every upper arch
    for i in range(N):
        cx = -W / 2 + bay * (i + 0.5)
        bw = bay * 0.6
        parts.append(box((bw, 0.14, 0.1), (cx, -0.5, zf + 1.0), MATS["wood"], "rail"))
        parts.append(box((bw, 0.12, 0.08), (cx, -0.5, zf + 0.12), MATS["wood"], "rail"))
        for k in range(7):
            x = cx - bw / 2 + bw * (k + 0.5) / 7
            parts.append(box((0.07, 0.07, 0.86), (x, -0.5, zf + 0.55), MATS["wood"], "baluster"))
    # inner wall of the galleries, with doors below and doors with shutters above
    inner = box((W, 0.6, top), (0, -gal - 0.3, top / 2), MATS["wall"], "inner")
    parts.append(inner)
    for i in range(N):
        cx = -W / 2 + bay * (i + 0.5)
        if i % 2 == 0:
            parts.append(box((1.5, 0.12, 2.9), (cx, -gal + 0.02, 1.45), MATS["wood"], "door"))
        parts.append(box((1.3, 0.12, 2.5), (cx, -gal + 0.02, zf + 1.25), MATS["wood"], "door2"))
    # gallery floor slab and ceilings
    parts.append(box((W, gal, 0.3), (0, -gal / 2, zf - 0.15), MATS["wall"], "slab"))
    parts.append(box((W, gal, 0.25), (0, -gal / 2, top - 0.12), MATS["wall"], "ceil"))
    parts.append(box((W, gal + 0.5, 0.12), (0, -gal / 2, 0.06), MATS["stone"], "floor"))
    # body of the wing behind
    parts.append(box((W, D - gal, top), (0, -gal - (D - gal) / 2, top / 2), MATS["wall"], "body"))
    # side walls close the galleries
    for s in (-1, 1):
        parts.append(box((0.8, gal + 0.9, top), (s * (W / 2 - 0.4), -gal / 2 - 0.2, top / 2), MATS["wall"], "side"))
    # tiled roof with overhang
    parts.append(gable_roof(-W / 2 - 0.6, W / 2 + 0.6, -D - 0.6, 0.9, top + 0.3, top + 3.6, MATS["roof_tile"], "x", "roof"))
    # tower over the middle arch
    tw = 5.6
    ty = -2.6
    t0 = top + 0.3
    parts.append(box((tw, tw, 4.2), (0, ty, t0 + 2.1), MATS["wall"], "tower_body"))
    parts.append(box((tw + 0.5, tw + 0.5, 0.35), (0, ty, t0 + 4.35), MATS["wall"], "tower_band", bevel=0.05))
    bel = box((tw - 0.4, tw - 0.4, 3.8), (0, ty, t0 + 4.5 + 1.9), MATS["wall"], "belfry")
    cuts = through_arches(0, ty, tw + 1, t0 + 4.9, 1.7, t0 + 6.9)
    parts.append(cut(bel, cuts))
    parts.append(cyl(0.35, 1.2, (0, ty, t0 + 6.0), MATS["gold"], verts=12, name="bell"))
    parts.append(box((tw + 0.4, tw + 0.4, 0.35), (0, ty, t0 + 8.45), MATS["wall"], "tower_cornice", bevel=0.05))
    parts.append(pyramid(0, ty, tw / 2 + 0.2, t0 + 8.6, 2.6, MATS["roof_tile"], "tower_roof"))
    parts.append(box((0.08, 0.08, 1.2), (0, ty, t0 + 11.7), MATS["iron"], "cross_v"))
    parts.append(box((0.6, 0.08, 0.08), (0, ty, t0 + 11.9), MATS["iron"], "cross_h"))
    # clock on the tower front
    parts.append(cyl(0.9, 0.12, (0, ty + tw / 2 + 0.05, t0 + 2.2), MATS["cream"], verts=24, rot=(math.pi / 2, 0, 0), name="clock"))
    parts.append(box((0.08, 0.04, 0.7), (0, ty + tw / 2 + 0.13, t0 + 2.45), MATS["iron"], "hand"))
    for p in parts:
        if p.type == "MESH":
            apply_tf(p)
    return join(parts, "cabildo")


# ------------------------------------------------------------------ Catedral
def catedral():
    parts = []
    FW = 32.0  # facade width
    FD = 7.0
    FH = 22.0
    NW = 22.0  # nave width
    NL = 70.0
    NH = 19.0
    # nave, transept and apse
    parts.append(box((NW, NL, NH), (0, -FD - NL / 2, NH / 2), MATS["pink"], "nave"))
    parts.append(gable_roof(-NW / 2 - 0.4, NW / 2 + 0.4, -FD - NL, -FD, NH, NH + 5.5, MATS["dome_tile"], "y", "nave_roof"))
    tY = -FD - 42
    parts.append(box((44, 16, NH), (0, tY, NH / 2), MATS["pink"], "transept"))
    parts.append(gable_roof(-22.4, 22.4, tY - 8, tY + 8, NH, NH + 5.5, MATS["dome_tile"], "x", "tr_roof"))
    parts.append(cyl(NW / 2, NH, (0, -FD - NL, NH / 2), MATS["pink"], verts=28, name="apse"))
    # side windows along the nave
    for s in (-1, 1):
        for k in range(6):
            y = -FD - 6 - k * 9
            if abs(y - tY) < 10:
                continue
            parts.append(box((0.2, 2.0, 4.2), (s * (NW / 2 + 0.05), y, 12.5), MATS["glass_dark"], "win"))
            parts.append(box((0.3, 2.6, 0.3), (s * (NW / 2 + 0.1), y, 14.8), MATS["cream"], "winhead"))
        for k in range(9):
            parts.append(box((0.4, 0.9, NH), (s * (NW / 2 + 0.15), -FD - 2 - k * 8.5, NH / 2), MATS["cream"], "pilaster"))
    # dome on a drum over the crossing
    dz = NH + 5.0
    parts.append(box((15, 15, 5.2), (0, tY, NH + 2.6), MATS["pink"], "dome_base"))
    drum = cyl(7.2, 6.5, (0, tY, dz + 3.25), MATS["pink"], verts=32, name="drum")
    parts.append(drum)
    for k in range(16):
        a = 2 * math.pi * k / 16
        if k % 2 == 0:
            w = box((0.25, 1.3, 3.2), (7.25, 0, dz + 3.3), MATS["glass_dark"], "drumwin")
        else:
            w = box((0.5, 0.7, 6.5), (7.25, 0, dz + 3.25), MATS["cream"], "drumcol")
        w.rotation_euler = (0, 0, a)
        apply_tf(w)
        w.location = (0, tY, 0)
        apply_tf(w)
        parts.append(w)
    parts.append(cyl(7.7, 0.6, (0, tY, dz + 6.8), MATS["cream"], verts=32, name="drumcornice"))
    parts.append(dome(7.4, (0, tY, dz + 7.1), MATS["dome_tile"], zscale=1.15, name="dome"))
    parts.append(cyl(1.3, 3.0, (0, tY, dz + 7.1 + 8.5 + 1.5), MATS["cream"], verts=16, name="lantern"))
    parts.append(dome(1.4, (0, tY, dz + 7.1 + 8.5 + 3.0), MATS["dome_tile"], zscale=1.3, segs=16, rings=8, name="lantern_dome"))
    parts.append(box((0.12, 0.12, 1.6), (0, tY, dz + 21.3), MATS["gold"], "cross_v"))
    parts.append(box((0.8, 0.12, 0.12), (0, tY, dz + 21.5), MATS["gold"], "cross_h"))
    # front: facade block with three arched portals
    fac = box((FW, FD, FH), (0, -FD / 2, FH / 2), MATS["pink"], "facade")
    cuts = []
    cuts += arch_cutter(0, -0.8, 0.5, -0.1, 4.6, 6.5)
    for s in (-1, 1):
        cuts += arch_cutter(s * 8.0, -0.8, 0.5, -0.1, 3.2, 5.0)
    parts.append(cut(fac, cuts))
    parts.append(box((4.6, 0.2, 6.5), (0, -0.65, 3.25), MATS["wood"], "door_main"))
    parts.append(cyl(2.3, 0.2, (0, -0.65, 6.5), MATS["wood"], verts=20, rot=(math.pi / 2, 0, 0), name="door_top"))
    for s in (-1, 1):
        parts.append(box((3.2, 0.2, 5.0), (s * 8.0, -0.65, 2.5), MATS["wood"], "door_side"))
        parts.append(cyl(1.6, 0.2, (s * 8.0, -0.65, 5.0), MATS["wood"], verts=16, rot=(math.pi / 2, 0, 0), name="door_side_top"))
    # columns either side of the main door, pilasters and cornices in cream
    for s in (-1, 1):
        for dx in (3.4, 4.6):
            parts.append(cyl(0.38, 10.5, (s * dx, 0.5, 5.25), MATS["cream"], verts=16, name="col"))
        for dx in (5.6, 10.4, 14.6):
            parts.append(box((0.9, 0.35, FH), (s * dx, 0.12, FH / 2), MATS["cream"], "pil"))
    parts.append(box((10.4, 1.4, 1.0), (0, 0.55, 11.0), MATS["cream"], "entab", bevel=0.05))
    parts.append(box((FW + 0.6, 1.0, 0.7), (0, 0.2, 11.6), MATS["cream"], "band1", bevel=0.05))
    parts.append(box((FW + 0.8, 1.2, 0.9), (0, 0.25, FH + 0.45), MATS["cream"], "band2", bevel=0.05))
    # upper level: arched window over the main door and a triangular pediment
    parts.append(box((3.0, 0.3, 4.5), (0, 0.05, 15.5), MATS["glass_dark"], "upwin"))
    parts.append(cyl(1.5, 0.3, (0, 0.05, 17.75), MATS["glass_dark"], verts=20, rot=(math.pi / 2, 0, 0), name="upwin_top"))
    parts.append(cyl(1.9, 0.4, (0, 0.12, 17.75), MATS["cream"], verts=20, rot=(math.pi / 2, 0, 0), name="upwin_frame"))
    bm = bmesh.new()
    pw, ph, py0, py1 = 12.0, 5.0, -FD, 0.6
    pts = [(-pw / 2, py0, FH + 0.9), (pw / 2, py0, FH + 0.9), (0, py0, FH + 0.9 + ph),
           (-pw / 2, py1, FH + 0.9), (pw / 2, py1, FH + 0.9), (0, py1, FH + 0.9 + ph)]
    v = [bm.verts.new(q) for q in pts]
    for f in ((0, 2, 1), (3, 4, 5), (0, 1, 4, 3), (1, 2, 5, 4), (0, 3, 5, 2)):
        bm.faces.new([v[i] for i in f])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new("pediment")
    bm.to_mesh(me)
    bm.free()
    ped = bpy.data.objects.new("pediment", me)
    bpy.context.collection.objects.link(ped)
    ped.data.materials.append(MATS["cream"])
    parts.append(ped)
    # two bell towers on the facade corners
    TW = 7.2
    for s in (-1, 1):
        tx = s * (FW / 2 - TW / 2)
        t0 = FH + 0.9
        parts.append(box((TW, TW, 3.0), (tx, -TW / 2 + 0.3, t0 + 1.5), MATS["pink"], "tower_base"))
        bel = box((TW - 0.8, TW - 0.8, 7.0), (tx, -TW / 2 + 0.3, t0 + 3.0 + 3.5), MATS["pink"], "belfry")
        cuts = through_arches(tx, -TW / 2 + 0.3, TW + 1, t0 + 4.2, 2.2, t0 + 7.8)
        parts.append(cut(bel, cuts))
        parts.append(cyl(0.5, 1.4, (tx, -TW / 2 + 0.3, t0 + 6.0), MATS["gold"], verts=12, name="bell"))
        for cx in (-1, 1):
            for cy in (-1, 1):
                parts.append(box((0.7, 0.7, 7.0), (tx + cx * (TW / 2 - 0.55), -TW / 2 + 0.3 + cy * (TW / 2 - 0.55), t0 + 6.5),
                                 MATS["cream"], "tcorner"))
        parts.append(box((TW + 0.6, TW + 0.6, 0.7), (tx, -TW / 2 + 0.3, t0 + 10.35), MATS["cream"], "tcornice", bevel=0.05))
        parts.append(cyl(3.0, 1.6, (tx, -TW / 2 + 0.3, t0 + 11.5), MATS["pink"], verts=24, name="tdrum"))
        parts.append(dome(3.0, (tx, -TW / 2 + 0.3, t0 + 12.3), MATS["dome_tile"], zscale=1.25, segs=24, rings=10, name="tdome"))
        parts.append(cyl(0.5, 1.4, (tx, -TW / 2 + 0.3, t0 + 16.4), MATS["cream"], verts=10, name="tlantern"))
        parts.append(box((0.1, 0.1, 1.2), (tx, -TW / 2 + 0.3, t0 + 17.7), MATS["gold"], "tcross_v"))
        parts.append(box((0.6, 0.1, 0.1), (tx, -TW / 2 + 0.3, t0 + 17.9), MATS["gold"], "tcross_h"))
        # clock under the belfry
        parts.append(cyl(1.1, 0.15, (tx, 0.42, t0 + 1.5), MATS["cream"], verts=24, rot=(math.pi / 2, 0, 0), name="clock"))
    # front steps and atrium railing
    for k in range(4):
        parts.append(box((FW - 2 - k * 0.6, 0.45, 0.18), (0, 1.0 + (3 - k) * 0.45, 0.09 + k * 0.18), MATS["stone"], "step"))
    for p in parts:
        if p.type == "MESH":
            apply_tf(p)
    return join(parts, "catedral")


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    materials()
    for fn, key in ((cabildo, "cabildo"), (catedral, "catedral")):
        o = fn()
        select_only(o)
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.mesh.remove_doubles(threshold=0.001)
        bpy.ops.object.mode_set(mode="OBJECT")
        root = bpy.data.objects.new(key + "_root", None)
        bpy.context.collection.objects.link(root)
        o.parent = root
        print("TRIS", key, sum(len(p.vertices) - 2 for p in o.data.polygons))
    os.makedirs(os.path.dirname(os.path.abspath(OUT)), exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", export_apply=True, export_yup=True)


if __name__ == "__main__":
    main()
