import * as THREE from "../vendor/three.module.min.js";

import { iconImage } from "./icons.js";

// Light columns with a sign on top for places to go to, and the neon GPS arrows over the street.

const ARROWS = 22;
const ARROW_GAP = 15;

export class WorldMarkers {
  constructor(scene, getHeightAt) {
    this.scene = scene;
    this.getHeightAt = getHeightAt;
    this.pool = [];
    this.colGeo = new THREE.CylinderGeometry(1, 1, 1, 28, 1, true);
    this.colGeo.translate(0, 0.5, 0);
    this.ringGeo = new THREE.RingGeometry(0.8, 1.08, 32);
    this.ringGeo.rotateX(-Math.PI / 2);

    // Neon arrows: solid chevrons that float over the street, each with its glow around it
    this.arrows = neonArrows(scene, ARROWS, chevron(1.2));
    // and a row of three big ones standing at the next turn, pointing to its side
    this.turn = neonArrows(scene, 3, chevron(1.25));
    this.spots = [];
    this.turnAt = null;
    this.dummy = new THREE.Object3D();
    this.arrowKey = "";
  }

  // A yellow (or whatever `color`) diamond like the road warnings, with an icon
  signTexture(icon, color) {
    const key = icon + color;
    this.signs ??= new Map();
    let t = this.signs.get(key);
    if (t) return t;
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const x = c.getContext("2d");
    const hex = "#" + color.toString(16).padStart(6, "0");
    const fg = color === 0x3f7be0 ? "#ffffff" : "#1c1512";
    t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    const paint = () => {
      x.setTransform(1, 0, 0, 1, 64, 64);
      x.rotate(Math.PI / 4);
      for (const [r, fill] of [[42, hex], [37, fg], [33, hex]]) {
        x.fillStyle = fill;
        x.beginPath();
        x.roundRect(-r, -r, r * 2, r * 2, 9);
        x.fill();
      }
      x.setTransform(1, 0, 0, 1, 0, 0);
      if (img.complete && img.naturalWidth) x.drawImage(img, 36, 36, 56, 56);
      t.needsUpdate = true;
    };
    const img = iconImage(icon, fg, paint);
    paint();
    this.signs.set(key, t);
    return t;
  }

  // list: [{ x, z, radius, color, height, icon }]
  set(list) {
    while (this.pool.length < list.length) {
      const group = new THREE.Group();
      const colMat = new THREE.MeshBasicMaterial({ transparent: true, side: THREE.DoubleSide, depthWrite: false });
      const ringMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.88, side: THREE.DoubleSide, depthWrite: false });
      const col = new THREE.Mesh(this.colGeo, colMat);
      const ring = new THREE.Mesh(this.ringGeo, ringMat);
      ring.position.y = 0.2;
      const sign = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false, toneMapped: false, fog: false }));
      group.add(col, ring, sign);
      this.scene.add(group);
      this.pool.push({ group, col, ring, sign, colMat, ringMat, radius: 1 });
    }
    this.pool.forEach((m, i) => {
      const it = list[i];
      m.group.visible = !!it;
      if (!it) return;
      m.radius = it.radius;
      m.group.position.set(it.x, this.getHeightAt(it.x, it.z), it.z);
      m.col.scale.y = it.height || 22;
      m.colMat.color.setHex(it.color);
      m.ringMat.color.setHex(it.color);
      m.sign.material.map = this.signTexture(it.icon, it.color);
      m.sign.material.needsUpdate = true;
    });
  }

  update(timeSec, guide, cam) {
    const r = 1 + Math.sin(timeSec * 3.5) * 0.07;
    for (const m of this.pool) {
      if (!m.group.visible) continue;
      m.col.scale.x = m.col.scale.z = m.radius * r;
      m.ring.scale.set(m.radius * r, 1, m.radius * r);
      // Seen from up close or inside, the column would tint the whole screen
      const d = Math.hypot(cam.x - m.group.position.x, cam.z - m.group.position.z) - m.radius;
      const near = Math.max(0.12, Math.min(1, (d - 4) / 22));
      m.colMat.opacity = (0.34 + Math.sin(timeSec * 4.2) * 0.14) * near;
      // grows a little with distance so it can be told from a block away
      m.sign.position.y = 4.2 + Math.sin(timeSec * 2.2) * 0.18 + Math.min(5, d * 0.03);
      m.sign.scale.setScalar(2 + Math.min(7, Math.max(0, d) * 0.045));
    }

    this.updateRoute(timeSec, guide);
  }

  updateRoute(timeSec, guide) {
    if (!guide?.target || guide.pts.length < 2) {
      this.arrows.show(0);
      this.turn.show(0);
      this.arrowKey = "";
      return;
    }
    const end = guide.cum[guide.cum.length - 1] - 6;
    // Arrows stay fixed on the street; the set only changes when the player passes one
    const first = Math.floor(guide.at / ARROW_GAP) + 1;
    const key = `${guide.version}:${first}`;
    if (key !== this.arrowKey) {
      this.arrowKey = key;
      this.spots = [];
      for (let i = 0; i < ARROWS; i++) {
        const d = (first + i) * ARROW_GAP;
        if (d > end) break;
        const p = guide.pointAt(d);
        this.spots.push({ d, x: p.x, z: p.z, y: this.getHeightAt(p.x, p.z), yaw: p.yaw });
      }
      this.turnAt = findTurn(guide, end);
      if (this.turnAt) this.turnAt.y = this.getHeightAt(this.turnAt.x, this.turnAt.z);
    }

    const { dummy } = this;
    this.spots.forEach((p, i) => {
      const ahead = p.d - guide.at;
      // a wave of light runs along the route towards the destination
      const wave = Math.max(0, Math.sin(timeSec * 5.5 - p.d * 0.16)) ** 3;
      const s = Math.min(1, Math.max(0.01, (ahead - 5) / 6)) * (1 + Math.min(0.9, ahead * 0.006) + wave * 0.12);
      dummy.position.set(p.x, p.y + 0.95 + wave * 0.22 + Math.min(0.8, ahead * 0.006), p.z);
      dummy.rotation.set(0.42, p.yaw, 0, "YXZ"); // leaning back to face the driver
      dummy.scale.setScalar(s);
      this.arrows.put(i, dummy, 0.55 + wave * 0.9);
    });
    this.arrows.show(this.spots.length);

    const t = this.turnAt;
    const left = t ? t.d - guide.at : -1;
    if (!t || left < 4 || left > 130) {
      this.turn.show(0);
      return;
    }
    const grow = 0.9 + Math.min(0.7, left * 0.009);
    for (let i = 0; i < 3; i++) {
      const wave = Math.max(0, Math.sin(timeSec * 7 - i * 1.1)) ** 2;
      const off = (i - 1) * 2.1 * grow * t.side;
      dummy.position.set(t.x + Math.cos(t.yaw) * off, t.y + 3.1 + left * 0.012, t.z - Math.sin(t.yaw) * off);
      // upright, across the street the driver comes along
      dummy.rotation.set(Math.PI / 2, t.yaw, 0, "YXZ");
      dummy.rotateY(-t.side * Math.PI / 2);
      dummy.scale.setScalar(grow);
      this.turn.put(i, dummy, 0.5 + wave);
    }
    this.turn.show(3);
  }
}

// Flat V pointing to -Z, extruded upwards; `k` its size
function chevron(k) {
  const s = new THREE.Shape();
  [[0, 1.3], [1.25, -0.1], [1.25, -0.95], [0, 0.45], [-1.25, -0.95], [-1.25, -0.1]].forEach(([x, y], i) => s[i ? "lineTo" : "moveTo"](x * k, y * k));
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, { depth: 0.2 * k, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.06, bevelSegments: 1 });
  geo.translate(0, 0, -0.1 * k);
  geo.rotateX(-Math.PI / 2);
  // darker sides, so the thickness can be seen on a shape that gives its own light
  const n = geo.attributes.normal;
  const c = new Float32Array(n.count * 3);
  for (let i = 0; i < n.count; i++) c.fill(n.getY(i) > 0.9 ? 1 : n.getY(i) > 0.3 ? 0.7 : 0.26, i * 3, i * 3 + 3);
  geo.setAttribute("color", new THREE.BufferAttribute(c, 3));
  return geo;
}

let glowTex = null;
function glowTexture() {
  if (glowTex) return glowTex;
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const x = c.getContext("2d");
  x.translate(64, 64);
  x.lineJoin = "round";
  x.shadowColor = "#fff";
  x.strokeStyle = "#fff";
  // the same V, blurred
  const u = 64 / 3.4;
  for (const [blur, w, a] of [[44, 22, 0.55], [30, 18, 0.6], [14, 14, 0.7]]) {
    x.shadowBlur = blur;
    x.lineWidth = w;
    x.globalAlpha = a;
    x.beginPath();
    x.moveTo(-1.25 * u, 0.5 * u);
    x.lineTo(0, -0.88 * u);
    x.lineTo(1.25 * u, 0.5 * u);
    x.stroke();
  }
  return (glowTex = new THREE.CanvasTexture(c));
}

const NEON = new THREE.Color(0x1dff8a);
const _tint = new THREE.Color();
function neonArrows(scene, count, geo) {
  const core = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, fog: false }), count);
  const plane = new THREE.PlaneGeometry(6.8, 6.8);
  plane.rotateX(-Math.PI / 2);
  const glow = new THREE.InstancedMesh(
    plane,
    new THREE.MeshBasicMaterial({ map: glowTexture(), transparent: true, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false, toneMapped: false, fog: false }),
    count
  );
  for (const m of [core, glow]) {
    m.frustumCulled = false;
    m.count = 0;
    m.userData.noAO = true;
    m.setColorAt(0, NEON);
    scene.add(m);
  }
  return {
    put(i, dummy, light) {
      dummy.updateMatrix();
      core.setMatrixAt(i, dummy.matrix);
      glow.setMatrixAt(i, dummy.matrix);
      // the hot centre of a neon tube is almost white
      core.setColorAt(i, _tint.copy(NEON).multiplyScalar(0.75 + light * 0.6).addScalar(light * 0.22));
      glow.setColorAt(i, _tint.copy(NEON).multiplyScalar(0.45 + light * 0.6));
    },
    show(n) {
      for (const m of [core, glow]) {
        m.count = n;
        m.instanceMatrix.needsUpdate = true;
        m.instanceColor.needsUpdate = true;
      }
    },
  };
}

// First corner of the route ahead: where the heading changes a good deal in a few metres
function findTurn(guide, end) {
  for (let d = Math.max(6, guide.at + 4); d < Math.min(end - 12, guide.at + 220); d += 5) {
    const a = guide.pointAt(d - 7), b = guide.pointAt(d + 9);
    const bend = Math.atan2(Math.sin(b.yaw - a.yaw), Math.cos(b.yaw - a.yaw));
    if (Math.abs(bend) < 0.75) continue;
    const p = guide.pointAt(d);
    return { d, x: p.x, z: p.z, yaw: a.yaw, side: bend > 0 ? -1 : 1 };
  }
  return null;
}
