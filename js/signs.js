import * as THREE from "../vendor/three.module.min.js";
import { shortName } from "./citymap.js";

// Street furniture you can read: the blue plates with the real street names on every corner,
// green boards with where the avenue takes you, and speed, stop and traffic-light signs.
// Only the ones near the player are drawn, in five draw calls; names are painted when needed.

const CELL_W = 512, CELL_H = 128, ROWS = 16; // the plates' atlas: 2 columns of 16 names
const CORNERS = 16; // posts with plates at once
const CORNER_R = 120;
const BOARDS = 6;
const BOARD_R = 260;
const DISCS = 14;
const DISC_R = 150;
const GRID = 130;
const EDGE = 1.1; // metres from the curb

const DESTINATIONS = [
  ["Centro", -536, -89],
  ["Monumento a Güemes", 536, -156],
  ["Tres Cerritos", 1126, -1996],
  ["Terminal", 448, 515],
  ["Estación de tren", -627, -1388],
  ["Estadio Martearena", -1257, 3330],
  ["Cosalta", -1290, 2032],
  ["Cerro San Bernardo", 1254, -71],
  ["Parque San Martín", 207, 444],
];
const ARROWS = ["left", "up", "right"];

function plate(ctx, w, h, bg, inset) {
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = 5;
  if (inset) {
    ctx.beginPath();
    ctx.roundRect(8, 8, w - 16, h - 16, 12);
    ctx.stroke();
  }
}

function fitText(ctx, text, x, y, max, size) {
  // long names get narrower letters first, then smaller ones
  const set = (stretch, px) => {
    ctx.font = `700 ${stretch} ${px}px Archivo, Arial, sans-serif`;
    return ctx.measureText(text).width <= max;
  };
  if (!set("condensed", size)) while (!set("extra-condensed", size) && size > 30) size -= 3;
  ctx.fillText(text, x, y, max);
}

const canvas = (w, h) => Object.assign(document.createElement("canvas"), { width: w, height: h });

function texture(c, aniso) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  return t;
}

// Lit like the rest, with a bit of its own light: they are reflective
function signMaterial(map, extra = {}) {
  const m = new THREE.MeshLambertMaterial({ map, ...extra });
  m.userData.glow = { value: 0.12 };
  m.onBeforeCompile = (s) => {
    s.uniforms.uGlow = m.userData.glow;
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec2 aCell;")
      .replace("#include <uv_vertex>", "#include <uv_vertex>\nvMapUv += aCell;");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float uGlow;")
      .replace("#include <emissivemap_fragment>", "if (!gl_FrontFacing) diffuseColor.rgb = vec3(0.3); // bare metal behind\ntotalEmissiveRadiance += diffuseColor.rgb * uGlow;");
  };
  return m;
}

// Front and back, both readable. uv covers one cell of the atlas, starting at 0,0.
function twoSided(w, h, u, v, back = true) {
  const x = w / 2, y = h / 2, t = 0.02;
  const pos = [-x, -y, t, x, -y, t, x, y, t, -x, y, t];
  const uv = [0, 0, u, 0, u, v, 0, v];
  const nor = [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1];
  const idx = [0, 1, 2, 0, 2, 3];
  if (back) {
    pos.push(x, -y, -t, -x, -y, -t, -x, y, -t, x, y, -t);
    uv.push(...uv);
    nor.push(0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1);
    idx.push(4, 5, 6, 4, 6, 7);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

export class StreetSigns {
  constructor({ scene, renderer, world, graph }) {
    this.world = world;
    this.renderer = renderer;
    this.grid = new Map();
    this.nextLook = 0;
    this.lastX = Infinity;
    this.lastZ = Infinity;
    this.dummy = new THREE.Object3D();
    const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());

    this.lamps = new Set(world.streetLamps.map((l) => `${Math.round(l.x / 2)},${Math.round(l.z / 2)}`));
    this.findCorners();
    this.placeRoadside(graph);

    // names, repainted as streets come near
    const blank = canvas(CELL_W * 2, CELL_H * ROWS);
    plate(blank.getContext("2d"), blank.width, blank.height, "#17479e", false);
    this.atlas = texture(blank, aniso);
    this.cell = canvas(CELL_W, CELL_H);
    this.cellTex = texture(this.cell, 1);
    this.cellTex.generateMipmaps = false;
    this.cellTex.minFilter = THREE.LinearFilter;
    this.names = new Map(); // name -> cell, least recently used first
    this.free = Array.from({ length: ROWS * 2 }, (_, i) => i);

    const mesh = (geo, mat, cap, cells = true) => {
      const m = new THREE.InstancedMesh(geo, mat, cap);
      if (cells) {
        geo.setAttribute("aCell", new THREE.InstancedBufferAttribute(new Float32Array(cap * 2), 2).setUsage(THREE.DynamicDrawUsage));
        geo.attributes.aCell.needsUpdate = true;
      }
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.count = 0;
      m.frustumCulled = false;
      scene.add(m);
      return m;
    };
    const post = new THREE.CylinderGeometry(0.045, 0.055, 1, 7);
    post.translate(0, 0.5, 0);
    this.posts = mesh(post, new THREE.MeshLambertMaterial({ color: 0x8d9094 }), CORNERS + BOARDS * 2 + DISCS, false);
    this.mats = [signMaterial(this.atlas), signMaterial(this.boardTexture(aniso)), signMaterial(this.discTexture(aniso), { alphaTest: 0.5, side: THREE.DoubleSide })];
    this.plates = mesh(twoSided(1.9, 0.475, 0.5, 1 / ROWS), this.mats[0], CORNERS * 2);
    this.boards = mesh(twoSided(3.2, 0.8, 0.5, 1 / ROWS, false), this.mats[1], BOARDS * 2);
    this.discs = mesh(twoSided(0.86, 0.86, 0.25, 1, false), this.mats[2], DISCS);
  }

  add(kind, x, z, s) {
    const k = `${kind}${Math.floor(x / GRID)},${Math.floor(z / GRID)}`;
    let l = this.grid.get(k);
    if (!l) this.grid.set(k, (l = []));
    l.push({ x, z, ...s });
  }

  // Junctions where two streets with different names meet. The exact spot is worked out the
  // first time the player comes near.
  findCorners() {
    const nodes = new Map();
    for (const s of this.world.roadSegments) {
      if (s.cls === "service" || !s.name || s.name === "Salida") continue;
      const len = Math.hypot(s.bx - s.ax, s.bz - s.az);
      if (len < 3) continue;
      const dx = (s.bx - s.ax) / len, dz = (s.bz - s.az) / len;
      for (const [x, z, k] of [[s.ax, s.az, 1], [s.bx, s.bz, -1]]) {
        const key = `${Math.round(x * 2)},${Math.round(z * 2)}`;
        let n = nodes.get(key);
        if (!n) nodes.set(key, (n = { x, z, arms: [] }));
        n.arms.push({ dx: dx * k, dz: dz * k, hw: s.halfW, name: s.name });
      }
    }
    for (const n of nodes.values()) {
      if (new Set(n.arms.map((a) => a.name)).size > 1) this.add("c", n.x, n.z, { arms: n.arms });
    }
  }

  // A clear spot on the sidewalk between two arms of the junction, or null
  corner(n) {
    if (n.spot !== undefined) return n.spot;
    n.spot = null;
    for (const a of n.arms) {
      for (const b of n.arms) {
        if (a.name === b.name) continue;
        const sin = Math.abs(a.dx * b.dz - a.dz * b.dx);
        if (sin < 0.6) continue;
        const da = (b.hw + EDGE) / sin, db = (a.hw + EDGE) / sin;
        const x = n.x + a.dx * da + b.dx * db;
        const z = n.z + a.dz * da + b.dz * db;
        if (!this.clear(x, z, Math.min(a.hw, b.hw))) continue;
        const yaw = (s) => Math.atan2(-s.dz, s.dx); // the plate runs along its own street
        n.spot = { x, z, y: this.world.getHeightAt(x, z), plates: [[shortName(a.name), yaw(a)], [shortName(b.name), yaw(b)]] };
        return n.spot;
      }
    }
    return null;
  }

  clear(x, z, hw) {
    if (this.world.getStreetInfoAt(x, z).dist < hw + 0.5) return false;
    for (const i of [-1, 0, 1]) for (const j of [-1, 0, 1]) if (this.lamps.has(`${Math.round(x / 2) + i},${Math.round(z / 2) + j}`)) return false;
    const r = this.world.resolveBuildingCollision(x, z, 0.3);
    return Math.hypot(r.x - x, r.z - z) < 0.02;
  }

  // Signs on the right-hand side of the road, facing whoever comes
  placeRoadside(graph) {
    const taken = [];
    const far = (x, z, d) => taken.every((t) => Math.hypot(t[0] - x, t[1] - z) > d);
    const right = (e, back) => ({
      x: e.to.x - e.dx * back - e.dz * (e.halfW + EDGE),
      z: e.to.z - e.dz * back + e.dx * (e.halfW + EDGE),
      yaw: Math.atan2(-e.dx, -e.dz),
    });
    const put = (kind, e, back, extra) => {
      const p = right(e, back);
      if (!this.clear(p.x, p.z, e.halfW)) return false;
      this.add(kind, p.x, p.z, { yaw: p.yaw, ...extra });
      return true;
    };
    for (const e of graph.edges) {
      if (!e.drivable || !e.isAve || e.len < 45) continue;
      const mx = (e.from.x + e.to.x) / 2, mz = (e.from.z + e.to.z) / 2;
      // two boards may share a place only if they face opposite ways
      if (!far(mx, mz, 420)) continue;
      const rows = this.whereTo(mx, mz, e);
      if (rows.length < 2) continue;
      if (put("b", e, e.len * 0.5, { rows })) taken.push([mx, mz]);
    }
    for (const e of graph.edges) {
      if (!e.drivable || e.len < 34) continue;
      const n = e.to;
      if (n.signal) {
        if (e.isAve && e.len > 80 && (e.id * 7) % 3 === 0) put("d", e, Math.min(e.len - 12, n.clear + 34), { cell: 3 });
      } else if (n.arms >= 3 && e.cls !== "secondary" && !e.isAve) {
        // whoever drives across the junction's first street stops
        const r = n.out[0];
        if (Math.abs(e.dx * r.dx + e.dz * r.dz) < 0.6) put("d", e, n.clear - 1, { cell: 0 });
      }
      if ((e.isAve && e.len > 60 && (e.id * 5) % 4 === 0) || (e.cls === "tertiary" && e.len > 60 && (e.id * 5) % 3 === 0))
        put("d", e, e.len - 16, { cell: e.isAve ? 1 : 2 });
    }
  }

  // Two places this road leads to, the nearest in different directions: [destination, arrow]
  whereTo(x, z, e) {
    const list = DESTINATIONS.map(([, tx, tz], i) => {
      const dx = tx - x, dz = tz - z, d = Math.hypot(dx, dz);
      const ahead = (dx * e.dx + dz * e.dz) / d;
      const side = (dz * e.dx - dx * e.dz) / d; // positive: to the right
      return { i, d, ahead, arrow: ahead > 0.8 ? 1 : side < 0 ? 0 : 2 };
    })
      .filter((t) => t.d > 350 && t.ahead > -0.1)
      .sort((a, b) => a.d - b.d);
    const first = list[0];
    const second = list.find((t) => t !== first && t.arrow !== first.arrow) || list[1];
    return [first, second].filter(Boolean).sort((a, b) => (a.arrow === 1 ? -1 : b.arrow === 1 ? 1 : 0)).map((t) => t.i * 3 + t.arrow);
  }

  boardTexture(aniso) {
    const c = canvas(CELL_W * 2, CELL_H * ROWS);
    const x = c.getContext("2d");
    x.textBaseline = "middle";
    DESTINATIONS.forEach(([name], i) =>
      ARROWS.forEach((dir, k) => {
        const cell = i * 3 + k;
        x.save();
        // rows count from the bottom, like the texture's v
        x.translate((cell % 2) * CELL_W, (ROWS - 1 - (cell >> 1)) * CELL_H);
        plate(x, CELL_W, CELL_H, "#00663a", true);
        x.save();
        x.translate(dir === "right" ? CELL_W - 62 : 62, CELL_H / 2);
        x.rotate((k - 1) * (Math.PI / 2));
        x.strokeStyle = "#fff";
        x.lineWidth = 12;
        x.beginPath();
        x.moveTo(0, 34);
        x.lineTo(0, -28);
        x.moveTo(-24, -6);
        x.lineTo(0, -31);
        x.lineTo(24, -6);
        x.stroke();
        x.restore();
        x.fillStyle = "#fff";
        x.textAlign = dir === "right" ? "right" : "left";
        fitText(x, name, dir === "right" ? CELL_W - 116 : 116, CELL_H / 2 + 4, CELL_W - 142, 74);
        x.restore();
      })
    );
    return texture(c, aniso);
  }

  // stop, 60, 40, traffic light ahead
  discTexture(aniso) {
    const c = canvas(1024, 256);
    const x = c.getContext("2d");
    x.textAlign = "center";
    x.textBaseline = "middle";
    const poly = (cx, r, n, rot, color) => {
      x.beginPath();
      for (let i = 0; i < n; i++) x.lineTo(cx + Math.cos(rot + (i * 2 * Math.PI) / n) * r, 128 + Math.sin(rot + (i * 2 * Math.PI) / n) * r);
      x.closePath();
      x.fillStyle = color;
      x.fill();
    };
    const disc = (cx, r, color) => {
      x.beginPath();
      x.arc(cx, 128, r, 0, Math.PI * 2);
      x.fillStyle = color;
      x.fill();
    };
    poly(128, 124, 8, Math.PI / 8, "#fff");
    poly(128, 114, 8, Math.PI / 8, "#c1121f");
    x.fillStyle = "#fff";
    x.font = "850 condensed 84px Archivo, Arial, sans-serif";
    x.fillText("PARE", 128, 134);
    [[384, "60"], [640, "40"]].forEach(([cx, n]) => {
      disc(cx, 122, "#c1121f");
      disc(cx, 94, "#fff");
      x.fillStyle = "#1c1512";
      x.font = "850 condensed 128px Archivo, Arial, sans-serif";
      x.fillText(n, cx, 137);
    });
    poly(896, 126, 4, 0, "#1c1512");
    poly(896, 114, 4, 0, "#ffc629");
    x.fillStyle = "#1c1512";
    x.beginPath();
    x.roundRect(870, 58, 52, 140, 12);
    x.fill();
    ["#e63946", "#ffc629", "#35c46a"].forEach((color, i) => {
      x.beginPath();
      x.arc(896, 86 + i * 42, 16, 0, Math.PI * 2);
      x.fillStyle = color;
      x.fill();
    });
    return texture(c, aniso);
  }

  setNightFactor(n) {
    for (const m of this.mats) m.userData.glow.value = 0.12 + n * 0.3;
  }

  // Cell of a name in the atlas, painting it if it is new. Two at most per frame, so that
  // arriving at a new area does not stutter: null means wait for the next one.
  cellOf(name) {
    let i = this.names.get(name);
    if (i !== undefined) {
      this.names.delete(name);
      this.names.set(name, i);
      return i;
    }
    if (this.budget-- <= 0) return null;
    if (this.free.length) i = this.free.pop();
    else {
      const [old] = this.names.keys();
      i = this.names.get(old);
      this.names.delete(old);
    }
    this.names.set(name, i);
    const x = this.cell.getContext("2d");
    plate(x, CELL_W, CELL_H, "#17479e", true);
    x.fillStyle = "#fff";
    x.textAlign = "center";
    x.textBaseline = "middle";
    fitText(x, name, CELL_W / 2, CELL_H / 2 + 5, CELL_W - 44, 84);
    this.cellTex.needsUpdate = true;
    this.renderer.copyTextureToTexture(this.cellTex, this.atlas, null, new THREE.Vector2((i % 2) * CELL_W, (i >> 1) * CELL_H));
    return i;
  }

  near(kind, px, pz, r, max) {
    const out = [];
    const n = Math.ceil(r / GRID);
    const gx = Math.floor(px / GRID), gz = Math.floor(pz / GRID);
    for (let i = -n; i <= n; i++)
      for (let j = -n; j <= n; j++)
        for (const s of this.grid.get(`${kind}${gx + i},${gz + j}`) || []) {
          const d = Math.hypot(s.x - px, s.z - pz);
          if (d < r) out.push([d, s]);
        }
    return out.sort((a, b) => a[0] - b[0]).slice(0, max).map((e) => e[1]);
  }

  update(px, pz) {
    if (Math.hypot(px - this.lastX, pz - this.lastZ) < 8) return;
    this.lastX = px;
    this.lastZ = pz;
    this.budget = 2;
    const d = this.dummy;
    const set = (mesh, x, y, z, yaw, sy = 1, cell = null) => {
      const i = mesh.count++;
      d.position.set(x, y, z);
      d.rotation.set(0, yaw, 0);
      d.scale.set(1, sy, 1);
      d.updateMatrix();
      mesh.setMatrixAt(i, d.matrix);
      if (cell) mesh.geometry.attributes.aCell.setXY(i, ...cell);
    };
    const uv = (c) => [(c % 2) * 0.5, (c >> 1) / ROWS];
    const all = [this.posts, this.plates, this.boards, this.discs];
    for (const m of all) m.count = 0;

    // some junctions have no room for a post: ask for more than fit
    let left = CORNERS;
    for (const n of this.near("c", px, pz, CORNER_R, CORNERS * 2)) {
      const s = this.corner(n);
      if (!s) continue;
      set(this.posts, s.x, s.y, s.z, 0, 2.6);
      s.plates.forEach(([name, yaw], i) => {
        const c = this.cellOf(name);
        if (c === null) this.lastX = Infinity; // come back next frame
        else set(this.plates, s.x, s.y + 2.8 + i * 0.48, s.z, yaw, 1, uv(c));
      });
      if (!--left) break;
    }
    for (const s of this.near("b", px, pz, BOARD_R, BOARDS)) {
      const y = this.world.getHeightAt(s.x, s.z);
      const rx = Math.cos(s.yaw), rz = -Math.sin(s.yaw);
      for (const k of [-1.1, 1.1]) set(this.posts, s.x + rx * k, y, s.z + rz * k, 0, 4.1);
      const fx = Math.sin(s.yaw) * 0.06, fz = Math.cos(s.yaw) * 0.06;
      s.rows.forEach((c, i) => set(this.boards, s.x + fx, y + 3.7 - i * 0.82, s.z + fz, s.yaw, 1, uv(c)));
    }
    for (const s of this.near("d", px, pz, DISC_R, DISCS)) {
      const y = this.world.getHeightAt(s.x, s.z);
      set(this.posts, s.x, y, s.z, 0, 2.75);
      set(this.discs, s.x + Math.sin(s.yaw) * 0.06, y + 2.4, s.z + Math.cos(s.yaw) * 0.06, s.yaw, 1, [s.cell * 0.25, 0]);
    }
    for (const m of all) {
      m.instanceMatrix.needsUpdate = true;
      if (m.geometry.attributes.aCell) m.geometry.attributes.aCell.needsUpdate = true;
    }
  }
}
