import * as THREE from "../vendor/three.module.min.js";
import { GLTFLoader } from "../vendor/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "../vendor/jsm/libs/meshopt_decoder.module.js";

// Monumento a Güemes, on its own park over Avenida Uruguay, looking west to the city with the
// San Bernardo hill behind. Figures and stone are sculpted by tools/monumentos/guemes.py; here go
// the plaques, the friezes, the fountain and the esplanade. In model space the front is -Z.

export const GUEMES = { x: 582.6, z: -362.7, yaw: Math.PI / 2, clear: 46 };
// where a car arrives: down the esplanade and to one side, so nothing covers him
export const GUEMES_ARRIVAL = { x: GUEMES.x - 47, z: GUEMES.z - 8.5, yaw: -Math.PI / 2 + 0.22 };
export const GUEMES_COLLIDERS = [
  { hx: 9, hz: 6.8 },
  { hx: 6.2, hz: 10.8 },
].map((b) => ({ x: GUEMES.x, z: GUEMES.z, ...b, cos: 1, sin: 0, radius: Math.hypot(b.hx, b.hz) }));

const STATUE_Y = 13.86;
const STATUE_SCALE = 1.7;
const RIDER_SCALE = 0.6;
const LEDGE_Y = 4.08;

const canvasOf = (w, h) => {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d")];
};

// The relief is painted in greys (light = raised) and used twice: as bump and, tinted, as colour
function reliefMaterial(canvas) {
  const [c, x] = canvasOf(canvas.width, canvas.height);
  x.drawImage(canvas, 0, 0);
  const img = x.getImageData(0, 0, c.width, c.height);
  for (let i = 0; i < img.data.length; i += 4) {
    const t = img.data[i] / 255;
    img.data[i] = 62 + t * 112;
    img.data[i + 1] = 72 + t * 122;
    img.data[i + 2] = 60 + t * 104;
  }
  x.putImageData(img, 0, 0);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const bumpMap = new THREE.CanvasTexture(canvas);
  return new THREE.MeshStandardMaterial({ map, bumpMap, bumpScale: 3, metalness: 0.25, roughness: 0.55 });
}

const grey = (v) => `rgb(${v},${v},${v})`;

function leaf(x, px, py, ang, len) {
  x.save();
  x.translate(px, py);
  x.rotate(ang);
  x.fillStyle = grey(150);
  x.beginPath();
  x.moveTo(0, 0);
  x.quadraticCurveTo(len * 0.5, -len * 0.3, len, 0);
  x.quadraticCurveTo(len * 0.5, len * 0.3, 0, 0);
  x.fill();
  x.strokeStyle = grey(70);
  x.lineWidth = 1.5;
  x.beginPath();
  x.moveTo(0, 0);
  x.lineTo(len * 0.9, 0);
  x.stroke();
  x.restore();
}

// a laurel branch along a curve
function laurel(x, x0, y0, x1, y1, bow, len) {
  const n = Math.round(Math.hypot(x1 - x0, y1 - y0) / (len * 0.42));
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const px = x0 + (x1 - x0) * t, py = y0 + (y1 - y0) * t + Math.sin(t * Math.PI) * bow;
    const a = Math.atan2(y1 - y0 + Math.cos(t * Math.PI) * Math.PI * bow, x1 - x0);
    leaf(x, px, py, a - 0.7, len);
    leaf(x, px, py, a + 0.7, len);
  }
}

function namePlaque() {
  const W = 1024, H = 512;
  const [c, x] = canvasOf(W, H);
  x.fillStyle = grey(60);
  x.fillRect(0, 0, W, H);
  for (const [m, w, v] of [[14, 20, 175], [46, 8, 130]]) {
    x.strokeStyle = grey(v);
    x.lineWidth = w;
    x.strokeRect(m, m, W - m * 2, H - m * 2);
  }
  for (const [px, py] of [[36, 36], [W - 36, 36], [36, H - 36], [W - 36, H - 36]]) {
    for (const [r, v] of [[34, 185], [24, 90], [14, 215]]) {
      x.fillStyle = grey(v);
      x.beginPath();
      x.arc(px, py, r, 0, 7);
      x.fill();
    }
  }
  laurel(x, 500, 440, 90, 330, 40, 46);
  laurel(x, 524, 440, 934, 330, 40, 46);
  laurel(x, 480, 100, 90, 130, -20, 38);
  laurel(x, 544, 100, 934, 130, -20, 38);
  x.textAlign = "center";
  x.textBaseline = "middle";
  const text = (t, y, px, w) => {
    x.font = `bold ${px}px Georgia, "Times New Roman", serif`;
    x.lineWidth = px * 0.09;
    x.strokeStyle = grey(25);
    x.strokeText(t, W / 2, y, w);
    x.fillStyle = grey(250);
    x.fillText(t, W / 2, y, w);
  };
  text("GÜEMES", 250, 224, 850);
  text("MDCCLXXXV – MDCCCXXI", 408, 40, 560);
  return c;
}

// The long inscription of the shaft: worn lines, too high to be read from the ground
function inscription() {
  const W = 320, H = 1024;
  const [c, x] = canvasOf(W, H);
  x.fillStyle = grey(70);
  x.fillRect(0, 0, W, H);
  laurel(x, 160, 96, 60, 60, -18, 40);
  laurel(x, 160, 96, 260, 60, -18, 40);
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let y = 150; y < 830; y += 34) {
    let px = 46;
    while (px < W - 60) {
      const w = Math.min(W - 46 - px, 14 + rnd() * 46);
      for (let q = px; q < px + w; q += 9) {
        x.fillStyle = grey(190 + rnd() * 40);
        x.fillRect(q, y, 6, 17);
        x.fillStyle = grey(80);
        x.fillRect(q + 2, y + 4 + rnd() * 6, 3, 4);
      }
      px += w + 13;
    }
  }
  laurel(x, 160, 960, 50, 860, 20, 40);
  laurel(x, 160, 960, 270, 860, 20, 40);
  return c;
}

// flat outline with some thickness, textured by its own box
function plate(points, depth, material, side) {
  const shape = new THREE.Shape(points.map(([a, b]) => new THREE.Vector2(a, b)));
  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
  geo.computeBoundingBox();
  const { min, max } = geo.boundingBox;
  const p = geo.attributes.position, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) - min.x) / (max.x - min.x), (p.getY(i) - min.y) / (max.y - min.y));
  return new THREE.Mesh(geo, [material, side]);
}

// Paving that lies on the hill: `at(u, v)` gives local x, z
export function paving(site, nu, nv, at, lift, tone) {
  const pos = [], col = [], idx = [];
  for (let j = 0; j <= nv; j++) {
    for (let i = 0; i <= nu; i++) {
      const [lx, lz] = at(i / nu, j / nv);
      const [wx, wz] = site.toWorld(lx, lz);
      pos.push(lx, site.ground(wx, wz) - site.y + lift, lz);
      const k = 0.9 + 0.1 * Math.sin(lx * 1.7 + Math.sin(lz * 2.3) * 2) * Math.sin(lz * 1.1 + lx * 0.6);
      col.push(tone[0] * k, tone[1] * k, tone[2] * k);
      if (i < nu && j < nv) {
        const a = j * (nu + 1) + i, b = a + nu + 1;
        idx.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  if (geo.attributes.normal.getY(0) < 0) {
    geo.index.array.reverse();
    geo.computeVertexNormals();
  }
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.96, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
  }));
  mesh.receiveShadow = true;
  return mesh;
}

export function buildGuemes(scene, getHeightAt, flagTexture) {
  const group = new THREE.Group();
  group.name = "monumento_guemes";
  const c = Math.cos(GUEMES.yaw), s = Math.sin(GUEMES.yaw);
  const toWorld = (lx, lz) => [GUEMES.x + lx * c + lz * s, GUEMES.z - lx * s + lz * c];
  // its floor is level with the esplanade in front; the hill climbs a bit around the back
  const y = getHeightAt(...toWorld(0, -9.5)) + 0.1;
  group.position.set(GUEMES.x, y, GUEMES.z);
  group.rotation.y = GUEMES.yaw;
  const site = { y, toWorld, ground: getHeightAt };

  // ---- esplanade: packed pink earth around, a stone walk to the avenue with long steps ----
  const earth = [0.36, 0.245, 0.185];
  group.add(paving(site, 56, 12, (u, v) => {
    const a = u * Math.PI * 2, r = 5 + v * 17;
    return [Math.sin(a) * r * 1.12, Math.cos(a) * r];
  }, 0.07, earth));
  group.add(paving(site, 14, 26, (u, v) => [(u - 0.5) * (26 + v * -4), -17 - v * 37], 0.085, earth));
  // each step is a ribbon that follows the ground sideways: a riser, and a tread that dies in the slope
  const RUNS = 8, WIDE = 25, SEG = 12;
  const tri = [];
  for (let i = 0; i < RUNS; i++) {
    const at = (k, lz, up) => {
      const lx = (k / SEG - 0.5) * WIDE;
      return [lx, getHeightAt(...toWorld(lx, lz)) - y + 0.09 + up, lz];
    };
    const front = -32.75 + i * 1.25, back = front + 1.2;
    for (let k = 0; k < SEG; k++) {
      const rows = [[front, -0.06], [front, 0.13], [back, 0.02]].map(([lz, up]) => [at(k, lz, up), at(k + 1, lz, up)]);
      for (const [[a, b], [c2, d2]] of [[rows[0], rows[1]], [rows[1], rows[2]]]) tri.push(...a, ...c2, ...b, ...b, ...c2, ...d2);
    }
  }
  const stepGeo = new THREE.BufferGeometry();
  stepGeo.setAttribute("position", new THREE.Float32BufferAttribute(tri, 3));
  stepGeo.computeVertexNormals();
  const steps = new THREE.Mesh(stepGeo, new THREE.MeshStandardMaterial({
    color: 0xb09a8a, roughness: 0.9, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6,
  }));
  steps.receiveShadow = true;
  group.add(steps);
  const d = new THREE.Object3D();

  // ---- fountain at the foot of the front wall ----
  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(12.6, 2.6).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0x27454a, roughness: 0.08, metalness: 0.1 })
  );
  water.position.set(0, 0.2, -7.2);
  group.add(water);
  const jetGeo = new THREE.CylinderGeometry(0.2, 0.05, 1, 9, 1, true).translate(0, 0.5, 0);
  const jets = new THREE.InstancedMesh(jetGeo, new THREE.MeshBasicMaterial({ color: 0xdcecf2, transparent: true, opacity: 0.13, depthWrite: false }), 5);
  jets.frustumCulled = false;
  group.add(jets);

  // ---- bronze band: panels behind the riders, and the two plaques ----
  const bronze = new THREE.MeshStandardMaterial({ color: 0x6c7363, metalness: 0.25, roughness: 0.55 });
  const band = new THREE.Mesh(new THREE.BoxGeometry(6.1, 1.86, 5.9), bronze);
  band.position.set(0, LEDGE_Y + 0.92, 0);
  group.add(band);
  const name = plate([[-1.75, -0.86], [1.75, -0.86], [1.75, 0.86], [-1.75, 0.86]], 0.34, reliefMaterial(namePlaque()), bronze);
  name.position.set(0, LEDGE_Y + 0.9, -2.95);
  name.rotation.y = Math.PI;
  const long = plate([[-0.62, -1.75], [0, -2.2], [0.62, -1.75], [0.62, 1.95], [0.4, 2.15], [-0.4, 2.15], [-0.62, 1.95]], 0.2, reliefMaterial(inscription()), bronze);
  long.position.set(0, 10.2, -2.13);
  long.rotation.set(0.092, Math.PI, 0, "YXZ");
  group.add(name, long);

  // the slab under the horse
  const cap = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.42, 4.5), new THREE.MeshStandardMaterial({ color: 0xa88d80, roughness: 0.9 }));
  cap.position.set(0, STATUE_Y - 0.33, 0);
  group.add(cap);

  // ---- flags ----
  const poleMat = new THREE.MeshStandardMaterial({ color: 0xd0d6df, metalness: 0.8 });
  const flags = [[15.5, "arg"], [-15.5, "salta"]].map(([fx, kind]) => {
    const py = getHeightAt(...toWorld(fx, -12)) - y;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 12, 8), poleMat);
    pole.position.set(fx, py + 5.9, -12);
    const flag = new THREE.Mesh(
      new THREE.PlaneGeometry(3.4, 2.2, 6, 2),
      new THREE.MeshStandardMaterial({ map: flagTexture(kind), side: THREE.DoubleSide, roughness: 0.7 })
    );
    flag.position.set(fx - 1.75, py + 10.7, -12);
    flag.rotation.y = Math.PI;
    group.add(pole, flag);
    return flag;
  });

  group.traverse((o) => {
    if (!o.isMesh || o === jets || o === water || o.material.vertexColors) return;
    o.castShadow = o !== steps;
    o.receiveShadow = true;
  });
  scene.add(group);

  const riders = [];
  return {
    group,
    async load() {
      const loader = new GLTFLoader();
      loader.setMeshoptDecoder(MeshoptDecoder);
      const [figures, frieze, stone] = await Promise.all(
        ["bronce", "gauchos", "piedra"].map((n) => loader.loadAsync(`./assets/monumentos/guemes-${n}.glb`))
      );
      const metal = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.25, roughness: 0.5 });
      metal.color.setRGB(2, 1.85, 1.5); // the sky already tints it blue
      const rock = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
      const meshOf = (gltf, n) => {
        gltf.scene.updateMatrixWorld(true);
        let m = null;
        gltf.scene.getObjectByName(n).traverse((o) => (m ??= o.isMesh ? o : null));
        return m;
      };
      const place = (mesh, material) => {
        const m = new THREE.Mesh(mesh.geometry, material);
        m.applyMatrix4(mesh.matrixWorld);
        m.castShadow = m.receiveShadow = true;
        const holder = new THREE.Group();
        holder.add(m);
        group.add(holder);
        return holder;
      };
      place(meshOf(stone, "piedra"), rock);
      const statue = place(meshOf(figures, "guemes"), metal);
      statue.position.set(0, STATUE_Y, -0.1);
      statue.scale.setScalar(STATUE_SCALE);

      // gauchos: [x, z, turn]; three at each side of the plaque, the march on the flanks, one behind
      const spears = [], hats = [];
      for (const sd of [-1, 1]) {
        spears.push([sd * 2.12, -3.2, sd * 0.1], [sd * 3.1, -3.05, sd * -0.2], [sd * 3.42, -0.9, 0.05], [sd * 3.36, 0.75, 0], [sd * 3.42, 2.35, -0.05]);
        hats.push([sd * 2.62, -3.3, sd * -0.05], [sd * 3.62, -1.75, 0]);
      }
      hats.push([0, 3.3, -Math.PI / 2]);
      for (const [n, list] of [["gaucho_lanza", spears], ["gaucho_saluda", hats]]) {
        const src = meshOf(frieze, n);
        const inst = new THREE.InstancedMesh(src.geometry, metal, list.length);
        list.forEach(([px, pz, turn], i) => {
          d.position.set(px, LEDGE_Y, pz);
          d.rotation.set(0, turn, 0);
          d.scale.setScalar(RIDER_SCALE);
          d.updateMatrix();
          inst.setMatrixAt(i, d.matrix.multiply(src.matrixWorld));
        });
        inst.castShadow = inst.receiveShadow = true;
        riders.push(inst);
        group.add(inst);
      }
    },
    update(t, px, pz) {
      const dist = Math.hypot(px - GUEMES.x, pz - GUEMES.z);
      for (const r of riders) r.visible = dist < 260;
      jets.visible = dist < 200;
      if (!jets.visible) return;
      for (const f of flags) f.rotation.y = Math.PI + Math.sin(t * 2.4) * 0.18;
      for (let i = 0; i < 5; i++) {
        const k = i - 2;
        d.position.set(k * 1.15, 0.18, -7.2);
        d.rotation.set(0, t * 3 + i, 0);
        const h = 1.35 - Math.abs(k) * 0.3 + Math.sin(t * 7 + i * 2) * 0.08;
        d.scale.set(0.9 + Math.sin(t * 9 + i) * 0.12, h, 0.9);
        d.updateMatrix();
        jets.setMatrixAt(i, d.matrix);
      }
      jets.instanceMatrix.needsUpdate = true;
    },
  };
}
