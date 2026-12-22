import * as THREE from "../vendor/three.module.min.js";

import { iconImage } from "./icons.js";

// Light columns with a sign on top for places to go to, and the green GPS arrows on the street.

const ARROWS = 26;
const ARROW_GAP = 22;

export class WorldMarkers {
  constructor(scene, getHeightAt) {
    this.scene = scene;
    this.getHeightAt = getHeightAt;
    this.pool = [];
    this.colGeo = new THREE.CylinderGeometry(1, 1, 1, 28, 1, true);
    this.colGeo.translate(0, 0.5, 0);
    this.ringGeo = new THREE.RingGeometry(0.8, 1.08, 32);
    this.ringGeo.rotateX(-Math.PI / 2);

    const s = new THREE.Shape();
    s.moveTo(0, 1.4);
    s.lineTo(1.2, -0.6);
    s.lineTo(0.65, -0.6);
    s.lineTo(0, 0.5);
    s.lineTo(-0.65, -0.6);
    s.lineTo(-1.2, -0.6);
    s.closePath();
    const geo = new THREE.ShapeGeometry(s);
    geo.rotateX(-Math.PI / 2);
    this.arrows = new THREE.InstancedMesh(
      geo,
      new THREE.MeshBasicMaterial({ color: 0x35e08a, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false }),
      ARROWS
    );
    this.arrows.frustumCulled = false;
    this.arrows.count = 0;
    scene.add(this.arrows);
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

    if (!guide?.target || guide.pts.length < 2) {
      this.arrows.count = 0;
      this.arrowKey = "";
      return;
    }
    // Arrows stay fixed on the street; the set only changes when the player passes one
    const first = Math.floor(guide.at / ARROW_GAP) + 1;
    const key = `${guide.version}:${first}`;
    if (key === this.arrowKey) return;
    this.arrowKey = key;
    const end = guide.cum[guide.cum.length - 1] - 6;
    let n = 0;
    for (let i = 0; i < ARROWS; i++) {
      const d = (first + i) * ARROW_GAP;
      if (d > end) break;
      const p = guide.pointAt(d);
      this.dummy.position.set(p.x, this.getHeightAt(p.x, p.z) + 0.16, p.z);
      this.dummy.rotation.set(0, p.yaw, 0);
      this.dummy.updateMatrix();
      this.arrows.setMatrixAt(n++, this.dummy.matrix);
    }
    this.arrows.count = n;
    this.arrows.instanceMatrix.needsUpdate = true;
  }
}
