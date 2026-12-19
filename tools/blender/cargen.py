# Generic street cars for GTA Salta, built from scratch in Blender (bpy) and exported to GLB.
# No brand shapes or logos: each body is lofted from profile tables.
# Blender axes: +Y = front, +Z = up, +X = right. glTF export turns +Y into -Z (game front).
import bpy, bmesh, math, sys, os
from mathutils import Vector, Matrix

OUT = sys.argv[sys.argv.index("--") + 1] if "--" in sys.argv else "autos.glb"


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


MATS = {}


def mat(name, color, metal=0.0, rough=0.5, emit=None, emit_strength=1.0):
    if name in MATS:
        return MATS[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes.get("Principled BSDF")
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Metallic"].default_value = metal
    b.inputs["Roughness"].default_value = rough
    if emit:
        b.inputs["Emission Color"].default_value = (*emit, 1)
        b.inputs["Emission Strength"].default_value = emit_strength
    MATS[name] = m
    return m


def lerp_table(tab, t):
    # tab: list of (t, value), sorted; smoothstep between keys
    if t <= tab[0][0]:
        return tab[0][1]
    for (t0, v0), (t1, v1) in zip(tab, tab[1:]):
        if t <= t1:
            u = (t - t0) / max(1e-6, t1 - t0)
            u = u * u * (3 - 2 * u)
            return v0 + (v1 - v0) * u
    return tab[-1][1]


def linear_table(tab, t):
    if t <= tab[0][0]:
        return tab[0][1]
    for (t0, v0), (t1, v1) in zip(tab, tab[1:]):
        if t <= t1:
            u = (t - t0) / max(1e-6, t1 - t0)
            return v0 + (v1 - v0) * u
    return tab[-1][1]


def link(obj):
    bpy.context.collection.objects.link(obj)
    return obj


def new_obj(name, bm):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    return link(bpy.data.objects.new(name, me))


def select_only(o):
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o


def apply_all(o):
    select_only(o)
    for m in list(o.modifiers):
        bpy.ops.object.modifier_apply(modifier=m.name)


def smooth(o, angle=40):
    select_only(o)
    bpy.ops.object.shade_smooth()
    try:
        bpy.ops.object.shade_auto_smooth(angle=math.radians(angle))
        apply_all(o)
    except Exception:
        pass


# ---------------------------------------------------------------- body loft
def build_body(spec, name):
    L = spec["L"]
    NS = spec.get("stations", 46)
    NL = 7  # lower side points (bottom tuck to belt)
    NU = 15  # upper points (belt to roof centre)
    bm = bmesh.new()
    rings = []
    meta = []  # per station: dict with t, y
    for i in range(NS):
        # cluster stations near the ends for round noses
        a = i / (NS - 1)
        t = 0.5 - 0.5 * math.cos(math.pi * a) * 0.985 - 0.0075 * (1 if a > 0.5 else -1) * 0
        y = -L / 2 + t * L
        bot = lerp_table(spec["bottom"], t)
        belt = lerp_table(spec["belt"], t)
        top = lerp_table(spec["top"], t)
        w = lerp_table(spec["width"], t)
        wsh = w * lerp_table(spec.get("shoulder", [(0, 0.97), (1, 0.97)]), t)
        p = lerp_table(spec["exp"], t)
        nose = lerp_table(spec.get("nose", [(0, 1), (1, 1)]), t)
        ring = []
        # bottom centre to lower side
        lower = []
        for k in range(NL):
            s = k / (NL - 1)
            # tuck under at the sill, full width around a third of the way up, slight inward to belt
            bulge = math.sin(math.pi * (0.25 + 0.75 * s) * 0.9)
            x = w * (0.86 + 0.14 * min(1, bulge * 1.15)) * nose
            if k == NL - 1:
                x = wsh * nose
            z = bot + (belt - bot) * s
            lower.append((x, z))
        upper = []
        for k in range(1, NU):
            th = (k / (NU - 1)) * math.pi / 2
            c = math.cos(th)
            sn = math.sin(th)
            x = wsh * nose * (abs(c) ** (2 / p))
            z = belt + (top - belt) * (abs(sn) ** (2 / p))
            upper.append((x, z, th))
        half = [(x, z, -1 - k / (NL - 1)) for k, (x, z) in enumerate(lower)] + upper
        # closed ring: right half bottom->top, then left half top->bottom (skip centre duplicates)
        pts = []
        pts.append((0.0, bot - 0.005, -3))
        for x, z, th in half:
            pts.append((x, z, th))
        for x, z, th in reversed(half[:-1]):
            pts.append((-x, z, th))
        verts = [bm.verts.new((px, y, pz)) for px, pz, _ in pts]
        rings.append(verts)
        meta.append(dict(t=t, y=y, th=[th for _, _, th in pts], belt=belt, top=top))
    bm.verts.ensure_lookup_table()
    n = len(rings[0])
    faces = []
    for i in range(NS - 1):
        for k in range(n):
            a, b = rings[i][k], rings[i][(k + 1) % n]
            c, d = rings[i + 1][(k + 1) % n], rings[i + 1][k]
            f = bm.faces.new((a, b, c, d))
            faces.append((f, i, k))
    # end caps
    for idx, rev in ((0, True), (NS - 1, False)):
        r = rings[idx]
        cen = Vector((0, sum(v.co.y for v in r) / n, sum(v.co.z for v in r) / n))
        cv = bm.verts.new(cen)
        for k in range(n):
            vs = (r[k], r[(k + 1) % n], cv)
            bm.faces.new(tuple(reversed(vs)) if rev else vs)
    bm.normal_update()
    # materials: 0 paint, 1 glass, 2 trim (black)
    gl = spec["glass"]
    for f, i, k in faces:
        t = (meta[i]["t"] + meta[i + 1]["t"]) / 2
        th0 = meta[i]["th"][k]
        th1 = meta[i]["th"][(k + 1) % n]
        if th0 < -2.5 or th1 < -2.5:
            continue
        if (th0 < 0) != (th1 < 0):
            continue
        th = (th0 + th1) / 2
        mi = 0
        for zone in gl:
            if callable(zone):
                z = zone(t, th)
                if z is not None:
                    mi = z
            elif zone[0] <= t <= zone[1] and zone[2] <= th <= zone[3]:
                mi = zone[4]
        f.material_index = mi
    o = new_obj(name, bm)
    for m in [spec["paint"], MATS["glass"], MATS["trim"]] + spec.get("slots", []):
        o.data.materials.append(m)
    # recombine + clean
    select_only(o)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.remove_doubles(threshold=0.002)
    bpy.ops.mesh.normals_make_consistent(inside=False)
    # inset glass for a rubber frame
    bpy.ops.mesh.select_all(action="DESELECT")
    o.active_material_index = 1
    bpy.ops.object.material_slot_select()
    bpy.ops.mesh.inset(thickness=0.025, depth=-0.012, use_individual=False)
    ls = spec.get("lamp_slot")
    for slot in (ls if isinstance(ls, (list, tuple)) else [ls] if ls else []):
        bpy.ops.mesh.select_all(action="DESELECT")
        o.active_material_index = slot
        bpy.ops.object.material_slot_select()
        bpy.ops.mesh.inset(thickness=0.018, depth=-0.008, use_individual=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    # the inset ring is still glass; repaint faces at the border of glass/paint as trim
    bm = bmesh.new()
    bm.from_mesh(o.data)
    for f in bm.faces:
        if f.material_index == 1:
            if any(any(lf.material_index != 1 for lf in e.link_faces) for e in f.edges):
                f.material_index = 2
    bm.to_mesh(o.data)
    bm.free()
    return o


def cut_arches(body, spec):
    r = spec["wheel_r"] + 0.07
    for wy in spec["axles"]:
        bpy.ops.mesh.primitive_cylinder_add(vertices=40, radius=r, depth=spec["W"] + 0.6,
                                            location=(0, wy, spec["wheel_r"]), rotation=(0, math.pi / 2, 0))
        cyl = bpy.context.active_object
        mod = body.modifiers.new("arch", "BOOLEAN")
        mod.object = cyl
        mod.operation = "DIFFERENCE"
        mod.solver = "EXACT"
        apply_all(body)
        bpy.data.objects.remove(cyl)
        # dark liner inside the arch
        bm = bmesh.new()
        segs = 28
        half = spec["W"] / 2
        inner = half - 0.28
        for side in (-1, 1):
            vs_o, vs_i = [], []
            for s in range(segs + 1):
                a = math.pi * (-0.08 + 1.16 * s / segs)
                yy = wy + math.cos(a) * (r - 0.01)
                zz = spec["wheel_r"] + math.sin(a) * (r - 0.01)
                vs_o.append(bm.verts.new((side * (half - 0.02), yy, zz)))
                vs_i.append(bm.verts.new((side * inner, yy, zz)))
            for s in range(segs):
                q = (vs_o[s], vs_o[s + 1], vs_i[s + 1], vs_i[s])
                bm.faces.new(q if side > 0 else tuple(reversed(q)))
        lo = new_obj("liner", bm)
        lo.data.materials.append(MATS["liner"])
        join(body, [lo])


def join(target, others):
    bpy.ops.object.select_all(action="DESELECT")
    for o in others:
        o.select_set(True)
    target.select_set(True)
    bpy.context.view_layer.objects.active = target
    bpy.ops.object.join()
    return target


# ---------------------------------------------------------------- wheel
def build_wheel(r, width, spokes=5, name="wheel", style="alloy"):
    parts = []
    # tyre: lathe a rounded profile around X
    prof = []
    rim_r = r * 0.64
    for k in range(9):
        a = math.pi * k / 8
        x = -width / 2 * math.cos(a)
        rr = rim_r + (r - rim_r) * (0.35 + 0.65 * math.sin(a) ** 0.6)
        prof.append((x, rr))
    bm = bmesh.new()
    segs = 28
    rings = []
    for s in range(segs):
        ang = 2 * math.pi * s / segs
        rings.append([bm.verts.new((x, rr * math.cos(ang), rr * math.sin(ang))) for x, rr in prof])
    for s in range(segs):
        a, b = rings[s], rings[(s + 1) % segs]
        for k in range(len(prof) - 1):
            bm.faces.new((a[k], a[k + 1], b[k + 1], b[k]))
    t = new_obj(name + "_tyre", bm)
    t.data.materials.append(MATS["tyre"])
    parts.append(t)
    # rim face: disc with spokes, on the outer side (+X)
    face_x = width / 2 - 0.035
    if style == "steel":
        bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=rim_r, depth=0.04, location=(face_x, 0, 0),
                                            rotation=(0, math.pi / 2, 0))
        d = bpy.context.active_object
        d.data.materials.append(MATS["steel"])
        parts.append(d)
        for s in range(8):
            ang = 2 * math.pi * s / 8
            bpy.ops.mesh.primitive_cylinder_add(vertices=10, radius=0.035, depth=0.05,
                                                location=(face_x + 0.003, math.cos(ang) * rim_r * 0.62,
                                                          math.sin(ang) * rim_r * 0.62),
                                                rotation=(0, math.pi / 2, 0))
            h = bpy.context.active_object
            h.data.materials.append(MATS["tyre"])
            parts.append(h)
    else:
        # recessed barrel (dark) + rim lip + spokes + hub
        bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=rim_r * 0.98, depth=0.03,
                                            location=(face_x - 0.07, 0, 0), rotation=(0, math.pi / 2, 0))
        d = bpy.context.active_object
        d.data.materials.append(MATS["brake"])
        parts.append(d)
        bpy.ops.mesh.primitive_torus_add(major_radius=rim_r * 0.96, minor_radius=0.022, major_segments=36,
                                         minor_segments=6, location=(face_x, 0, 0), rotation=(0, math.pi / 2, 0))
        lip = bpy.context.active_object
        lip.data.materials.append(MATS["alloy"])
        parts.append(lip)
        for s in range(spokes):
            ang = 2 * math.pi * s / spokes
            for off in (-0.13, 0.13):
                a2 = ang + off / spokes * 2.2
                bpy.ops.mesh.primitive_cube_add(size=1)
                sp = bpy.context.active_object
                sp.scale = (0.03, rim_r * 0.74, 0.045)
                sp.location = (face_x - 0.012, math.cos(a2) * rim_r * 0.58, math.sin(a2) * rim_r * 0.58)
                sp.rotation_euler = (a2, 0, 0)
                sp.data.materials.append(MATS["alloy"])
                parts.append(sp)
        bpy.ops.mesh.primitive_cylinder_add(vertices=20, radius=rim_r * 0.2, depth=0.05,
                                            location=(face_x - 0.005, 0, 0), rotation=(0, math.pi / 2, 0))
        hub = bpy.context.active_object
        hub.data.materials.append(MATS["alloy"])
        parts.append(hub)
    for p in parts:
        apply_transform(p)
    w = join(parts[0], parts[1:])
    w.name = name
    smooth(w, 50)
    return w


def apply_transform(o):
    select_only(o)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)


def box(name, size, loc, material, bevel=0.0, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.name = name
    o.scale = size
    apply_transform(o)
    if bevel > 0:
        m = o.modifiers.new("bev", "BEVEL")
        m.width = bevel
        m.segments = 2
        apply_all(o)
    o.data.materials.append(material)
    return o


def surface_point(body, x, y, z_from=3.0, dir_=(0, 0, -1)):
    # ray onto the body to find the skin
    depsgraph = bpy.context.evaluated_depsgraph_get()
    ok, loc, nor, idx = body.ray_cast(Vector((x, y, z_from)), Vector(dir_))
    return (loc, nor) if ok else (None, None)


def lamp(name, body, spec, front=True):
    # a lamp patch: project a grid onto the body nose/tail and push it out a little
    L = spec["L"]
    y0 = L / 2 + 0.5 if front else -L / 2 - 0.5
    d = (0, -1, 0) if front else (0, 1, 0)
    cfg = spec["head"] if front else spec["tail"]
    xs = cfg["x"]
    zs = cfg["z"]
    nx, nz = 8, 4
    out = []
    for side in (-1, 1):
        bm = bmesh.new()
        grid = []
        for j in range(nz + 1):
            row = []
            for i in range(nx + 1):
                u = i / nx
                v = j / nz
                x = side * (xs[0] + (xs[1] - xs[0]) * u)
                # slanted shape: the outer end sits a bit higher/lower
                z = zs[0] + (zs[1] - zs[0]) * v + cfg.get("slant", 0) * u
                ok, loc, nor, _ = body.ray_cast(Vector((x, y0, z)), Vector(d))
                if not ok:
                    # try sideways for wrap-around lamps
                    ok, loc, nor, _ = body.ray_cast(Vector((side * 2, (L / 2 - 0.3) * (1 if front else -1), z)),
                                                    Vector((-side, 0, 0)))
                if not ok:
                    loc, nor = Vector((x, (L / 2) * (1 if front else -1), z)), Vector(d) * -1
                row.append(bm.verts.new(loc + nor * 0.009))
            grid.append(row)
        for j in range(nz):
            for i in range(nx):
                q = (grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i])
                f = bm.faces.new(q)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        o = new_obj(name, bm)
        # make sure normals face outward (away from the car centre)
        c = sum((v.co for v in o.data.vertices), Vector()) / len(o.data.vertices)
        if o.data.polygons[0].normal.dot(Vector((c.x, c.y, 0))) < 0:
            select_only(o)
            bpy.ops.object.mode_set(mode="EDIT")
            bpy.ops.mesh.select_all(action="SELECT")
            bpy.ops.mesh.flip_normals()
            bpy.ops.object.mode_set(mode="OBJECT")
        sol = o.modifiers.new("s", "SOLIDIFY")
        sol.thickness = 0.012
        sol.offset = 1
        apply_all(o)
        o.data.materials.append(MATS["headlight" if front else "tail"])
        out.append(o)
    return out


def skin_strip(name, body, path, widths, out_dir, material, offset=0.006, thick=0.012, nu=14, nv=4):
    """A patch that hugs the body: centre line `path(u)` (u 0..1), half width `widths(u)` along `across(u)`,
    projected onto the skin by rays coming from `out_dir(p)` (outward direction at a point)."""
    out = []
    for side in (-1, 1):
        bm = bmesh.new()
        grid = []
        for i in range(nu + 1):
            u = i / nu
            c, across = path(u)
            hw = widths(u)
            row = []
            for j in range(nv + 1):
                v = -1 + 2 * j / nv
                p = Vector((side * (c[0] + across[0] * hw * v), c[1] + across[1] * hw * v, c[2] + across[2] * hw * v))
                n = Vector(out_dir(p, side)).normalized()
                ok, loc, nor, _ = body.ray_cast(p + n * 0.6, -n)
                if not ok:
                    # from inside the car toward the point always meets the shell
                    o = Vector((0, p.y - 0.35 * (1 if p.y > 0 else -1), p.z - 0.05))
                    d = (p - o).normalized()
                    ok, loc, nor, _ = body.ray_cast(o, d)
                    if ok and nor.dot(d) < 0:
                        nor = -nor
                    if ok:
                        nor = d if nor.dot(d) < 0 else nor
                if not ok:
                    loc, nor = p, n
                row.append(bm.verts.new(loc + nor * offset))
            grid.append(row)
        for i in range(nu):
            for j in range(nv):
                q = (grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1])
                bm.faces.new(q if side > 0 else tuple(reversed(q)))
        o = new_obj(name, bm)
        cen = sum((v.co for v in o.data.vertices), Vector()) / len(o.data.vertices)
        if o.data.polygons[0].normal.dot(Vector((cen.x, cen.y * 0.3, 0.2))) < 0:
            select_only(o)
            bpy.ops.object.mode_set(mode="EDIT")
            bpy.ops.mesh.select_all(action="SELECT")
            bpy.ops.mesh.flip_normals()
            bpy.ops.object.mode_set(mode="OBJECT")
        if thick:
            sol = o.modifiers.new("s", "SOLIDIFY")
            sol.thickness = thick
            sol.offset = 1
            apply_all(o)
        o.data.materials.append(material)
        out.append(o)
    return out


def extras_207(spec, body):
    L = spec["L"]
    out = []
    # big lower mouth with slats and a chrome lip, round fog lamps in the bumper corners
    yf = end_y(body, 0, 0.42, True) or L / 2
    out.append(box("mouth", (0.92, 0.06, 0.2), (0, yf - 0.028, 0.41), MATS["grille"], bevel=0.04))
    for k in range(2):
        out.append(box("slat", (0.86, 0.018, 0.01), (0, yf + 0.004, 0.38 + k * 0.065), MATS["trim"]))
    out.append(box("lip", (0.96, 0.026, 0.014), (0, yf - 0.002, 0.515), MATS["chrome"], bevel=0.006))
    for sx in (-1, 1):
        yy = end_y(body, sx * 0.64, 0.4, True) or L / 2
        out.append(cyl_y("fog", 0.055, 0.03, (sx * 0.64, yy - 0.005, 0.4), MATS["headlight"]))
        out.append(cyl_y("fogring", 0.072, 0.02, (sx * 0.64, yy - 0.012, 0.4), MATS["trim"]))
    # rear bumper: black lower band across the tailgate
    yr = end_y(body, 0, 0.5, False) or -L / 2
    out.append(box("rbumper", (1.42, 0.06, 0.15), (0, yr + 0.022, 0.47), MATS["trim"], bevel=0.03))
    # slim upper grille between the lamps, under the hood edge
    out.append(box("upgrille", (0.5, 0.05, 0.045), (0, (end_y(body, 0, 0.6, True) or L / 2) - 0.02, 0.6), MATS["grille"], bevel=0.015))
    # black protective strip along the doors
    def strip_path(u):
        y = 1.0 - 2.0 * u
        return (0.9, y, 0.5), (0.0, 0.0, 1.0)
    out += skin_strip("doorstrip", body, strip_path, lambda u: 0.03, lambda p, sd: (sd, 0, 0), MATS["trim"],
                      offset=0.004, thick=0.008, nu=16, nv=1)
    # roof antenna at the back
    ant = cyl("antenna", 0.008, 0.38, (0, -0.95, 1.55), MATS["trim"])
    ant.rotation_euler = (-0.6, 0, 0)
    apply_transform(ant)
    out.append(ant)
    out.append(box("antbase", (0.05, 0.08, 0.03), (0, -0.85, 1.425), MATS["trim"], bevel=0.01))
    return out


def cyl_y(name, r, depth, loc, material):
    bpy.ops.mesh.primitive_cylinder_add(vertices=20, radius=r, depth=depth, location=loc, rotation=(math.pi / 2, 0, 0))
    o = bpy.context.active_object
    o.name = name
    apply_transform(o)
    o.data.materials.append(material)
    return o


def cyl(name, r, depth, loc, material):
    bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=r, depth=depth, location=loc)
    o = bpy.context.active_object
    o.name = name
    o.data.materials.append(material)
    return o


def plate(spec, body, front=True):
    L = spec["L"]
    z = spec["plate_z"][0 if front else 1]
    ys = [end_y(body, sx * 0.2, zz, front) for sx in (-1, 1) for zz in (z - 0.065, z + 0.065)]
    ys = [y for y in ys if y is not None]
    y = ((max(ys) + 0.012) if front else (min(ys) - 0.012)) if ys else (L / 2 if front else -L / 2)
    o = box("plate", (0.40, 0.012, 0.13), (0, y, z), MATS["plate"])
    s = box("plate_band", (0.40, 0.014, 0.022), (0, y + (0.002 if front else -0.002), z + 0.054), MATS["plateband"])
    return [o, s]


def mirrors(spec):
    out = []
    my, mz, mx = spec["mirror"]
    for side in (-1, 1):
        o = box("mirror", (0.07, 0.17, 0.11), (side * mx, my, mz), spec["paint"], bevel=0.025)
        st = box("mirror_arm", (0.10, 0.05, 0.03), (side * (mx - 0.07), my + 0.02, mz - 0.03), MATS["trim"])
        out += [o, st]
    return out


def handles(spec):
    out = []
    for hy in spec.get("handles", []):
        for side in (-1, 1):
            hx = spec["W"] / 2 * spec.get("handle_x", 0.985)
            out.append(box("handle", (0.02, 0.15, 0.03), (side * hx, hy, spec["handle_z"]), MATS["trim"], bevel=0.008))
    return out


def end_y(body, x, z, front=True):
    L = 20
    ok, loc, nor, _ = body.ray_cast(Vector((x, L if front else -L, z)), Vector((0, -1 if front else 1, 0)))
    return loc.y if ok else None


def grille(spec, body):
    out = []
    for gx, gz, gw, gh, dy in spec["grille"]:
        ys = [end_y(body, gx + sx * gw * 0.45, gz, True) for sx in (-1, 0, 1)]
        ys = [y for y in ys if y is not None]
        y = (min(ys) if ys else spec["L"] / 2) - 0.012
        o = box("grille", (gw, 0.05, gh), (gx, y, gz), MATS["grille"], bevel=0.012)
        out.append(o)
        # horizontal slats so it reads as a grille, not a slab
        n = max(2, int(gh / 0.045))
        for k in range(n):
            zz = gz - gh / 2 + gh * (k + 0.5) / n
            out.append(box("slat", (gw * 0.94, 0.012, 0.012), (gx, y + 0.026, zz), MATS["trim" if spec.get("slats") != "chrome" else "chrome"]))
    return out


def lower_trim(spec):
    out = []
    L, W = spec["L"], spec["W"]
    # side skirts (black) and bumper lips
    for side in (-1, 1):
        out.append(box("skirt", (0.04, spec["axles"][0] - spec["axles"][1] - 2 * spec["wheel_r"] - 0.15, 0.07),
                       (side * (W / 2 * 0.955), (spec["axles"][0] + spec["axles"][1]) / 2, spec["sill_z"]),
                       MATS["trim"], bevel=0.015))
    return out


def door_lines(body, spec):
    # thin dark strips on the body skin for door cut lines (projected from the side)
    out = []
    for dy in spec.get("doors", []):
        for side in (-1, 1):
            bm = bmesh.new()
            vs = []
            z0, z1 = spec["sill_z"] + 0.05, spec["door_top"]
            n = 10
            for j in range(n + 1):
                z = z0 + (z1 - z0) * j / n
                yy = dy + spec.get("door_lean", 0.0) * (j / n)
                ok, loc, nor, _ = body.ray_cast(Vector((side * 2, yy, z)), Vector((-side, 0, 0)))
                if not ok:
                    continue
                p1 = loc + nor * 0.003
                vs.append((bm.verts.new(p1 + Vector((0, -0.005, 0))), bm.verts.new(p1 + Vector((0, 0.005, 0)))))
            for j in range(len(vs) - 1):
                q = (vs[j][0], vs[j][1], vs[j + 1][1], vs[j + 1][0])
                bm.faces.new(q if side > 0 else tuple(reversed(q)))
            if len(vs) > 1:
                o = new_obj("doorline", bm)
                o.data.materials.append(MATS["seam"])
                out.append(o)
            else:
                bm.free()
    return out


def build_car(spec, name):
    body = build_body(spec, name)
    sub = body.modifiers.new("sub", "SUBSURF")
    sub.levels = 1
    sub.render_levels = 1
    apply_all(body)
    cut_arches(body, spec)
    dec = body.modifiers.new("dec", "DECIMATE")
    dec.ratio = spec.get("body_ratio", 0.5)
    apply_all(body)
    smooth(body, 32)
    extras = []
    if spec.get("head"):
        extras += lamp("head", body, spec, True)
    if spec.get("tail"):
        extras += lamp("tail", body, spec, False)
    if spec.get("plate_z"):
        extras += plate(spec, body, True) + plate(spec, body, False)
    if spec.get("mirror"):
        extras += mirrors(spec)
    extras += handles(spec)
    extras += grille(spec, body)
    if spec.get("skirts", True):
        extras += lower_trim(spec)
    extras += door_lines(body, spec)
    for f in spec.get("extra", []):
        extras += f(spec, body) if f in BODY_AWARE else f(spec)
    for e in extras:
        apply_transform(e)
    car = join(body, extras)
    car.name = name
    if spec.get("shift"):
        car.location.y += spec["shift"]
        apply_transform(car)
    # wheels
    wheels = []
    for wy in spec["axles"]:
        for side in (-1, 1):
            w = build_wheel(spec["wheel_r"], spec["wheel_w"], spokes=spec.get("spokes", 5),
                            name=f"{name}_wheel", style=spec.get("wheel_style", "alloy"))
            if side < 0:
                w.scale.x = -1
                apply_transform(w)
                select_only(w)
                bpy.ops.object.mode_set(mode="EDIT")
                bpy.ops.mesh.select_all(action="SELECT")
                bpy.ops.mesh.flip_normals()
                bpy.ops.object.mode_set(mode="OBJECT")
            w.location = (side * (spec["track"] / 2), wy + spec.get("shift", 0), spec["wheel_r"])
            apply_transform(w)
            wheels.append(w)
    for wy in spec.get("rear_duals", []):
        for side in (-1, 1):
            for dx in (0.0, -0.27):
                w = build_wheel(spec["wheel_r"], spec["wheel_w"], name=f"{name}_wheel", style="steel")
                if side < 0:
                    w.scale.x = -1
                    apply_transform(w)
                    select_only(w)
                    bpy.ops.object.mode_set(mode="EDIT")
                    bpy.ops.mesh.select_all(action="SELECT")
                    bpy.ops.mesh.flip_normals()
                    bpy.ops.object.mode_set(mode="OBJECT")
                w.location = (side * (spec["track"] / 2 + dx), wy, spec["wheel_r"])
                apply_transform(w)
                wheels.append(w)
    for f in spec.get("extra_free", []):
        extras2 = f(spec)
        for e in extras2:
            apply_transform(e)
        car = join(car, extras2)
        car.name = name
    wheel_obj = join(wheels[0], wheels[1:])
    wheel_obj.name = name + "_wheels"
    return car, wheel_obj


# ---------------------------------------------------------------- materials
def materials():
    mat("paint", (0.8, 0.8, 0.8), metal=0.6, rough=0.32)
    mat("paint_taxi", (0.02, 0.02, 0.025), metal=0.5, rough=0.3)
    mat("glass", (0.02, 0.03, 0.04), metal=0.0, rough=0.04)
    mat("trim", (0.025, 0.025, 0.03), metal=0.0, rough=0.6)
    mat("liner", (0.012, 0.012, 0.014), metal=0.0, rough=0.9)
    mat("seam", (0.01, 0.01, 0.012), metal=0.0, rough=0.9)
    mat("tyre", (0.03, 0.03, 0.032), metal=0.0, rough=0.88)
    mat("alloy", (0.72, 0.74, 0.77), metal=1.0, rough=0.28)
    mat("steel", (0.5, 0.52, 0.55), metal=0.9, rough=0.45)
    mat("brake", (0.08, 0.08, 0.09), metal=0.6, rough=0.5)
    mat("headlight", (0.85, 0.88, 0.92), metal=0.9, rough=0.08)
    mat("tail", (0.45, 0.02, 0.02), metal=0.2, rough=0.15)
    mat("grille", (0.03, 0.03, 0.035), metal=0.3, rough=0.45)
    mat("plate", (0.92, 0.92, 0.9), metal=0.0, rough=0.5)
    mat("plateband", (0.05, 0.14, 0.5), metal=0.0, rough=0.5)
    mat("chrome", (0.9, 0.9, 0.92), metal=1.0, rough=0.1)
    mat("bed", (0.03, 0.03, 0.035), metal=0.0, rough=0.8)
    mat("taxisign", (1.0, 0.8, 0.1), metal=0.0, rough=0.4, emit=(1.0, 0.75, 0.1), emit_strength=2.0)
    mat("roof_yellow", (1.0, 0.72, 0.05), metal=0.3, rough=0.35)
    mat("paint_bus", (0.92, 0.93, 0.95), metal=0.1, rough=0.35)
    mat("dest_board", (1.0, 0.55, 0.08), metal=0.0, rough=0.5, emit=(1, 0.55, 0.08))
    mat("cargo_white", (0.9, 0.92, 0.94), metal=0.0, rough=0.5)
    mat("tex_cosalta", (1, 1, 1), metal=0.0, rough=0.5)


# ---------------------------------------------------------------- specs
# t runs 0 (rear) .. 1 (front). Zones: (t0, t1, theta0, theta1, material) for the upper surface.
def spec_hatch():
    L, W = 4.02, 1.74
    return dict(
        L=L, W=W, paint=MATS["paint"],
        bottom=[(0, 0.42), (0.05, 0.3), (0.12, 0.22), (0.88, 0.22), (0.95, 0.3), (1, 0.42)],
        belt=[(0, 0.86), (0.04, 0.95), (0.3, 0.99), (0.62, 0.95), (0.8, 0.86), (0.93, 0.76), (1, 0.6)],
        top=[(0, 0.88), (0.02, 1.2), (0.08, 1.42), (0.2, 1.47), (0.5, 1.48), (0.6, 1.42), (0.72, 1.06),
             (0.76, 0.98), (0.92, 0.86), (1, 0.66)],
        width=[(0, 0.74), (0.04, 0.84), (0.1, 0.87), (0.85, 0.87), (0.95, 0.82), (1, 0.66)],
        shoulder=[(0, 0.95), (0.5, 0.96), (1, 0.95)],
        exp=[(0, 2.6), (0.06, 3.4), (0.55, 3.4), (0.7, 2.6), (1, 2.4)],
        nose=[(0, 1), (1, 1)],
        glass=[
            (0.10, 0.37, 0.12, 0.98, 1),  # rear side glass (behind C pillar zone)
            (0.39, 0.66, 0.12, 0.98, 1),  # door glass
            (0.585, 0.725, 1.12, 1.571, 1),  # windshield
            (0.015, 0.085, 0.75, 1.571, 1),  # rear glass
            (0.355, 0.405, 0.1, 1.0, 2),  # B pillar
        ],
        wheel_r=0.31, wheel_w=0.2, track=1.5, axles=[1.3, -1.22],
        head=dict(x=[0.34, 0.68], z=[0.7, 0.8], slant=0.05),
        tail=dict(x=[0.5, 0.8], z=[0.9, 1.08], slant=0.02),
        plate_z=[0.42, 0.75], plate_dy=[0.0, 0.0],
        mirror=(0.62, 1.02, 0.92), handles=[-0.25, 0.42], handle_z=0.93,
        grille=[(0, 0.42, 0.8, 0.14, 0.04), (0, 0.66, 0.5, 0.06, 0.08)],
        sill_z=0.33, doors=[0.92, -0.05, -0.85], door_top=0.98, door_lean=-0.12,
    )


def spec_sedan():
    L, W = 4.45, 1.76
    return dict(
        L=L, W=W, paint=MATS["paint"],
        bottom=[(0, 0.45), (0.05, 0.3), (0.12, 0.22), (0.88, 0.22), (0.95, 0.3), (1, 0.42)],
        belt=[(0, 0.86), (0.05, 0.94), (0.25, 0.98), (0.62, 0.95), (0.8, 0.86), (0.93, 0.76), (1, 0.6)],
        top=[(0, 0.9), (0.04, 0.98), (0.17, 1.02), (0.2, 1.06), (0.32, 1.44), (0.42, 1.49), (0.56, 1.46),
             (0.69, 1.06), (0.72, 0.99), (0.92, 0.86), (1, 0.66)],
        width=[(0, 0.76), (0.05, 0.86), (0.12, 0.88), (0.85, 0.88), (0.95, 0.83), (1, 0.66)],
        shoulder=[(0, 0.95), (1, 0.95)],
        exp=[(0, 2.4), (0.18, 2.4), (0.3, 3.3), (0.6, 3.3), (0.7, 2.6), (1, 2.4)],
        glass=[
            (0.255, 0.4, 0.12, 0.98, 1),
            (0.415, 0.64, 0.12, 0.98, 1),
            (0.575, 0.695, 1.12, 1.571, 1),
            (0.2, 0.31, 1.0, 1.571, 1),
            (0.39, 0.43, 0.1, 1.0, 2),
        ],
        wheel_r=0.315, wheel_w=0.2, track=1.5, axles=[1.42, -1.25],
        head=dict(x=[0.34, 0.7], z=[0.7, 0.8], slant=0.05),
        tail=dict(x=[0.45, 0.82], z=[0.84, 0.94], slant=0.0),
        plate_z=[0.42, 0.62], plate_dy=[0.0, 0.0],
        mirror=(0.58, 1.02, 0.93), handles=[-0.3, 0.38], handle_z=0.93,
        grille=[(0, 0.42, 0.85, 0.14, 0.04), (0, 0.66, 0.6, 0.07, 0.08)],
        sill_z=0.33, doors=[0.95, -0.02, -0.92], door_top=0.98, door_lean=-0.12,
    )


def spec_suv():
    L, W = 4.3, 1.8
    return dict(
        L=L, W=W, paint=MATS["paint"],
        bottom=[(0, 0.55), (0.05, 0.38), (0.12, 0.3), (0.88, 0.3), (0.95, 0.38), (1, 0.52)],
        belt=[(0, 1.02), (0.05, 1.08), (0.3, 1.1), (0.62, 1.07), (0.8, 0.98), (0.93, 0.88), (1, 0.72)],
        top=[(0, 1.05), (0.02, 1.4), (0.07, 1.62), (0.2, 1.66), (0.52, 1.67), (0.6, 1.62), (0.72, 1.2),
             (0.76, 1.1), (0.92, 0.98), (1, 0.8)],
        width=[(0, 0.8), (0.04, 0.88), (0.1, 0.9), (0.85, 0.9), (0.95, 0.86), (1, 0.72)],
        exp=[(0, 3.0), (0.06, 3.6), (0.55, 3.6), (0.7, 2.8), (1, 2.6)],
        glass=[
            (0.09, 0.36, 0.12, 0.98, 1),
            (0.38, 0.655, 0.12, 0.98, 1),
            (0.59, 0.725, 1.12, 1.571, 1),
            (0.012, 0.075, 0.75, 1.571, 1),
            (0.35, 0.39, 0.1, 1.0, 2),
        ],
        wheel_r=0.34, wheel_w=0.22, track=1.56, axles=[1.33, -1.25],
        head=dict(x=[0.36, 0.72], z=[0.84, 0.94], slant=0.05),
        tail=dict(x=[0.55, 0.84], z=[1.06, 1.24], slant=0.0),
        plate_z=[0.5, 0.88], plate_dy=[0.0, 0.0],
        mirror=(0.6, 1.17, 0.95), handles=[-0.25, 0.42], handle_z=1.06,
        grille=[(0, 0.52, 0.9, 0.16, 0.05), (0, 0.8, 0.62, 0.09, 0.07)],
        sill_z=0.42, doors=[0.95, -0.05, -0.85], door_top=1.12, door_lean=-0.12,
        wheel_style="alloy", spokes=6,
        extra=[roof_rails],
    )


def roof_rails(spec):
    out = []
    for side in (-1, 1):
        out.append(box("rail", (0.04, 1.6, 0.04), (side * 0.6, -0.25, spec_top(spec) + 0.04), MATS["trim"], bevel=0.012))
    return out


def spec_top(spec):
    return lerp_table(spec["top"], 0.4)


def spec_pickup():
    L, W = 5.3, 1.85
    return dict(
        L=L, W=W, paint=MATS["paint"],
        bottom=[(0, 0.6), (0.04, 0.45), (0.1, 0.42), (0.9, 0.42), (0.96, 0.45), (1, 0.55)],
        belt=[(0, 1.06), (0.02, 1.1), (0.4, 1.12), (0.62, 1.1), (0.8, 1.04), (0.93, 0.98), (1, 0.85)],
        top=[(0, 1.1), (0.02, 1.12), (0.36, 1.12), (0.38, 1.3), (0.4, 1.76), (0.45, 1.8), (0.6, 1.79),
             (0.67, 1.66), (0.72, 1.2), (0.76, 1.14), (0.92, 1.08), (1, 0.92)],
        width=[(0, 0.86), (0.03, 0.92), (0.1, 0.925), (0.85, 0.925), (0.95, 0.88), (1, 0.75)],
        exp=[(0, 3.6), (0.37, 3.6), (0.4, 3.8), (0.66, 3.8), (0.72, 3.0), (1, 2.8)],
        glass=[
            (0.405, 0.525, 0.12, 0.98, 1),
            (0.535, 0.67, 0.12, 0.98, 1),
            (0.65, 0.72, 1.12, 1.571, 1),
            (0.375, 0.392, 0.75, 1.571, 1),
            (0.515, 0.545, 0.1, 1.0, 2),
        ],
        wheel_r=0.38, wheel_w=0.25, track=1.6, axles=[1.62, -1.45],
        head=dict(x=[0.44, 0.77], z=[0.96, 1.04], slant=0.03),
        tail=dict(x=[0.6, 0.78], z=[0.78, 1.0], slant=0.0),
        plate_z=[0.58, 0.62], plate_dy=[0.0, 0.0],
        mirror=(0.95, 1.3, 1.0), handles=[0.05, 0.75], handle_z=1.1,
        grille=[(0, 0.82, 1.1, 0.26, 0.05), (0, 0.56, 0.8, 0.1, 0.06)],
        sill_z=0.48, doors=[1.25, 0.4, -0.45], door_top=1.14, door_lean=-0.06,
        wheel_style="alloy", spokes=6,
        extra=[pickup_bed],
    )


def pickup_bed(spec):
    # a dark box sunk into the rear deck makes the open bed
    L = spec["L"]
    y0, y1 = -L / 2 + 0.08, -L / 2 + 0.375 * L - 0.05
    o = box("bed", (spec["W"] * 0.82, y1 - y0, 0.06), (0, (y0 + y1) / 2, 1.13), MATS["bed"])
    rim = []
    for side in (-1, 1):
        rim.append(box("bedrail", (0.06, y1 - y0, 0.05), (side * spec["W"] * 0.44, (y0 + y1) / 2, 1.14), MATS["trim"], bevel=0.01))
    bump = box("rearbump", (spec["W"] * 0.96, 0.18, 0.16), (0, -L / 2 - 0.02, 0.55), MATS["chrome"], bevel=0.03)
    return [o, bump] + rim


def lamp_zone_207(t, th):
    """Swept headlamp painted onto the shell: a wedge on the front corner that runs from the
    bumper top up the fender, narrowing toward the windshield. Returns the slot or None."""
    if t < 0.075:
        # rear: tail lamps wrapping the corners just under the window, black bumper band low down
        if th >= 0:
            return 4 if (t < 0.05 and th <= 0.32) else None
        s = -1 - th
        if s >= 0.62 and t < 0.07:
            return 4
        if s <= 0.22 and t < 0.05:
            return 2
        return None
    if th >= 0:
        # upper surface (hood side edge): wedge from t 0.79 (narrow) to the nose (wide)
        if 0.765 <= t <= 0.995:
            u = (t - 0.765) / 0.23
            if th <= 0.06 + 0.62 * u * u ** 0.2:
                return 3
        return None
    # lower ring near the belt = upper part of the front face / fender top
    s = -1 - th  # 0 bottom .. 1 belt
    if 0.93 <= t <= 0.998 and s >= 0.5:
        return 3
    if 0.85 <= t < 0.93 and s >= 0.8:
        return 3
    return None


def spec_207():
    # the player's black 5-door hatch, after the cover art: long raked windshield, short tall nose,
    # beltline rising to the back, swept headlamps up the fenders and a wide lower mouth
    L, W = 4.03, 1.75
    s = dict(
        L=L, W=W, paint=MATS["paint"], stations=60, slots=[MATS["headlight"], MATS["tail"]], lamp_slot=[3, 4],
        bottom=[(0, 0.44), (0.05, 0.3), (0.12, 0.22), (0.88, 0.22), (0.94, 0.25), (0.98, 0.3), (1, 0.38)],
        belt=[(0, 0.95), (0.04, 1.01), (0.25, 1.03), (0.55, 0.97), (0.72, 0.91), (0.86, 0.84), (0.95, 0.75), (1, 0.58)],
        top=[(0, 1.0), (0.012, 1.08), (0.03, 1.27), (0.06, 1.39), (0.09, 1.43), (0.3, 1.47), (0.5, 1.43), (0.62, 1.26),
             (0.79, 0.95), (0.86, 0.9), (0.93, 0.84), (0.97, 0.77), (0.995, 0.67), (1, 0.6)],
        width=[(0, 0.76), (0.04, 0.84), (0.1, 0.875), (0.84, 0.875), (0.95, 0.8), (1, 0.62)],
        shoulder=[(0, 0.95), (0.5, 0.965), (1, 0.95)],
        exp=[(0, 2.6), (0.06, 3.2), (0.48, 3.2), (0.62, 2.7), (0.8, 2.2), (1, 2.1)],
        glass=[
            (0.1, 0.36, 0.12, 0.98, 1),
            (0.385, 0.6, 0.12, 0.98, 1),
            (0.6, 0.785, 0.12, 0.62, 1),
            (0.5, 0.8, 1.08, 1.571, 1),
            (0.009, 0.075, 0.5, 1.571, 1),
            (0.355, 0.39, 0.1, 1.0, 2),
            (0.6, 0.785, 0.62, 1.08, 2),
            lamp_zone_207,
        ],
        wheel_r=0.31, wheel_w=0.2, track=1.6, axles=[1.28, -1.28],
        head=None,
        tail=None,
        plate_z=None,
        mirror=(0.93, 1.0, 0.86), handles=[-0.22, 0.42], handle_z=0.95,
        grille=[],
        sill_z=0.33, doors=[0.86, -0.08, -0.82], door_top=1.0, door_lean=-0.12,
    )
    s["extra"] = [extras_207]
    BODY_AWARE.add(extras_207)
    return s


def spec_taxi():
    s = spec_sedan()
    s["paint"] = MATS["paint_taxi"]
    s["extra"] = [taxi_roof]
    return s


def taxi_roof(spec):
    out = []
    z = lerp_table(spec["top"], 0.45)
    out.append(box("taxisign", (0.62, 0.24, 0.16), (0, -0.05, z + 0.08), MATS["taxisign"], bevel=0.03))
    return out


BODY_AWARE = set()


def quad_uv(name, corners, uvs, material):
    bm = bmesh.new()
    vs = [bm.verts.new(c) for c in corners]
    f = bm.faces.new(vs)
    uvl = bm.loops.layers.uv.new("UVMap")
    for loop, uv in zip(f.loops, uvs):
        loop[uvl].uv = uv
    o = new_obj(name, bm)
    o.data.materials.append(material)
    return o


def spec_bus():
    L, W = 10.6, 2.5
    blue = mat("saeta_blue", (0.01, 0.1, 0.4), metal=0.1, rough=0.4)
    orange = mat("saeta_orange", (0.92, 0.2, 0.02), metal=0.1, rough=0.4)
    s = dict(
        L=L, W=W, paint=MATS["paint_bus"], slots=[blue, orange], stations=60,
        bottom=[(0, 0.5), (0.03, 0.36), (0.97, 0.36), (1, 0.5)],
        belt=[(0, 1.15), (1, 1.15)],
        top=[(0, 2.9), (0.02, 3.0), (0.98, 3.02), (1, 2.92)],
        width=[(0, 1.2), (0.02, 1.25), (0.98, 1.25), (1, 1.2)],
        shoulder=[(0, 1.0), (1, 1.0)],
        exp=[(0, 9), (1, 9)],
        glass=[(0.05, 0.95, 0.04, 0.62, 1)]
        + [(t, t + 0.012, 0.02, 0.66, 2) for t in [0.05 + 0.1 * k for k in range(10)]]
        + [(0.0, 1.0, -1.62, -1.2, 3), (0.0, 1.0, -1.08, -1.0, 4), (0.0, 1.0, 0.0, 0.03, 4)],
        wheel_r=0.5, wheel_w=0.3, track=2.02, axles=[3.35, -2.6], wheel_style="steel",
        head=dict(x=[0.72, 1.08], z=[0.62, 0.76], slant=0.0),
        tail=dict(x=[0.86, 1.1], z=[0.7, 1.3], slant=0.0),
        plate_z=[0.5, 0.55], plate_dy=[0, 0],
        mirror=(L / 2 - 0.25, 2.2, 1.38), handles=[], handle_z=1.0,
        grille=[(0, 0.6, 1.2, 0.18, 0.04)],
        sill_z=0.5, doors=[], door_top=2.5, skirts=False,
        extra=[bus_glass],
    )
    BODY_AWARE.add(bus_glass)
    return s


def bus_glass(spec, body):
    out = []
    L = spec["L"]
    yf = end_y(body, 0, 2.0, True) or L / 2
    yr = end_y(body, 0, 2.2, False) or -L / 2
    out.append(box("windshield", (2.24, 0.03, 1.55), (0, yf + 0.0, 1.98), MATS["glass"], bevel=0.04))
    out.append(box("dest", (1.8, 0.035, 0.3), (0, yf + 0.004, 2.82), MATS["dest_board"], bevel=0.01))
    out.append(box("rearwin", (1.9, 0.03, 0.9), (0, yr - 0.0, 2.3), MATS["glass"], bevel=0.03))
    out.append(box("ac", (1.6, 3.4, 0.28), (0, 0.6, 3.12), MATS["paint_bus"], bevel=0.08))
    # doors: dark glass panels on the right side (front and middle)
    for dy, dw in ((L / 2 - 1.0, 1.1), (0.2, 1.2)):
        out.append(box("door", (0.03, dw, 2.1), (W2(spec) + 0.0, dy, 1.45), MATS["glass"], bevel=0.01))
    return out


def W2(spec):
    return spec["W"] / 2 - 0.005


def spec_truck():
    # refrigerated dairy truck: a lofted cab plus a box body with the company sides
    Lc, W = 2.25, 2.2
    s = dict(
        L=Lc, W=W, paint=MATS["paint"], shift=2.2, stations=40,
        bottom=[(0, 0.75), (0.1, 0.6), (0.9, 0.55), (1, 0.62)],
        belt=[(0, 1.6), (0.6, 1.62), (0.85, 1.55), (1, 1.2)],
        top=[(0, 2.6), (0.55, 2.62), (0.75, 2.5), (0.92, 1.7), (1, 1.3)],
        width=[(0, 1.08), (0.1, 1.1), (0.85, 1.1), (1, 1.02)],
        shoulder=[(0, 1.0), (1, 1.0)],
        exp=[(0, 8), (0.6, 8), (1, 4)],
        glass=[(0.45, 0.78, 0.08, 0.7, 1), (0.74, 0.95, 0.86, 1.571, 1)],
        wheel_r=0.48, wheel_w=0.28, track=1.86, axles=[0.45], rear_duals=[-2.4], wheel_style="steel",
        head=dict(x=[0.62, 0.92], z=[0.82, 0.96], slant=0.0),
        tail=None,
        plate_z=None, mirror=(0.42, 1.95, 1.16), handles=[0.2], handle_z=1.45,
        grille=[(0, 1.05, 1.3, 0.34, 0.05)],
        sill_z=0.7, doors=[0.75], door_top=1.62, skirts=False,
        extra_free=[truck_box],
    )
    return s


def truck_box(spec):
    out = []
    y0, y1 = -3.35, 1.0
    z0, z1 = 1.0, 3.3
    hw = 1.16
    out.append(box("cargo", (hw * 2, y1 - y0, z1 - z0), (0, (y0 + y1) / 2, (z0 + z1) / 2), MATS["cargo_white"], bevel=0.03))
    # textured company sides (UV u runs toward the front on the right side, toward the rear on the left)
    e = 0.006
    out.append(quad_uv("side_r", [(hw + e, y0 + 0.1, z0 + 0.1), (hw + e, y1 - 0.1, z0 + 0.1), (hw + e, y1 - 0.1, z1 - 0.1), (hw + e, y0 + 0.1, z1 - 0.1)],
                       [(0, 0), (1, 0), (1, 1), (0, 1)], MATS["tex_cosalta"]))
    out.append(quad_uv("side_l", [(-hw - e, y1 - 0.1, z0 + 0.1), (-hw - e, y0 + 0.1, z0 + 0.1), (-hw - e, y0 + 0.1, z1 - 0.1), (-hw - e, y1 - 0.1, z1 - 0.1)],
                       [(0, 0), (1, 0), (1, 1), (0, 1)], MATS["tex_cosalta"]))
    out.append(box("reefer", (1.2, 0.4, 0.6), (0, y1 + 0.2, z1 - 0.4), MATS["cargo_white"], bevel=0.04))
    out.append(box("chassis", (1.0, 4.6, 0.25), (0, -1.2, 0.72), MATS["trim"]))
    for side in (-1, 1):
        out.append(box("guard", (0.5, 1.2, 0.05), (side * 0.92, -2.4, 1.0), MATS["trim"]))
        out.append(box("tl", (0.12, 0.04, 0.26), (side * 1.0, y0 - 0.02, 1.2), MATS["tail"]))
    out.append(box("rearbar", (2.0, 0.1, 0.12), (0, y0 - 0.05, 0.75), MATS["trim"]))
    out.append(box("plate", (0.4, 0.012, 0.13), (0, y0 - 0.07, 0.95), MATS["plate"]))
    return out


def lod(src, ratio, name):
    select_only(src)
    bpy.ops.object.duplicate()
    d = bpy.context.active_object
    d.name = name
    m = d.modifiers.new("dec", "DECIMATE")
    m.ratio = ratio
    apply_all(d)
    return d


def main():
    reset()
    materials()
    built = []
    only = sys.argv[sys.argv.index("--only") + 1] if "--only" in sys.argv else None
    if only == "207":
        car, wheels = build_car(spec_207(), "car_207")
        root = bpy.data.objects.new("car_207_root", None)
        link(root)
        car.parent = root
        bpy.data.objects.remove(wheels)
        os.makedirs(os.path.dirname(os.path.abspath(OUT)), exist_ok=True)
        bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", export_apply=True, export_yup=True)
        print("TRIS 207", sum(len(p.vertices) - 2 for p in car.data.polygons))
        return
    for key, fn in (("hatch", spec_hatch), ("sedan", spec_sedan), ("suv", spec_suv), ("pickup", spec_pickup),
                    ("taxi", spec_taxi), ("saeta", spec_bus), ("truck", spec_truck)):
        spec = fn()
        car, wheels = build_car(spec, "car_" + key)
        built.append((key, car, wheels))
    # lay them out for the preview but keep origins at 0: separate roots
    for key, car, wheels in built:
        root = bpy.data.objects.new("car_" + key + "_root", None)
        link(root)
        car.parent = root
        wheels.parent = root
        lo = lod(car, 0.14, "car_" + key + "_lod1")
        lo.parent = root
        low_w = lod(wheels, 0.07, "car_" + key + "_wheels_lod1")
        low_w.parent = root
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", export_apply=True, export_yup=True,
                              export_materials="EXPORT", export_cameras=False, export_lights=False)
    for key, car, wheels in built:
        print("TRIS", key, sum(len(p.vertices) - 2 for p in car.data.polygons),
              sum(len(p.vertices) - 2 for p in wheels.data.polygons))


if __name__ == "__main__":
    main()
