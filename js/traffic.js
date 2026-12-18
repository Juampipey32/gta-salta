import * as THREE from "../vendor/three.module.min.js";

function makeSaetaDestinationTex() {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 48;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#0a0c10";
  ctx.fillRect(0, 0, 256, 48);
  ctx.fillStyle = "#ff9d1c";
  ctx.font = "900 24px monospace";
  ctx.textAlign = "center";
  ctx.fillText("3A TRES CERRITOS", 128, 33);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeCosaltaSideTex() {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 192;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#f7fbff";
  ctx.fillRect(0, 0, 512, 192);
  ctx.fillStyle = "#0e499c";
  ctx.fillRect(0, 118, 512, 48);
  ctx.fillStyle = "#48a2eb";
  ctx.fillRect(0, 166, 512, 14);
  ctx.fillStyle = "#0e499c";
  ctx.font = "900 72px 'Arial Black', Impact, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("COSALTA", 256, 86);
  ctx.fillStyle = "#ffffff";
  ctx.font = "700 22px sans-serif";
  ctx.fillText("LÁCTEOS DE SALTA", 256, 150);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const saetaTex = makeSaetaDestinationTex();
const cosaltaSideTex = makeCosaltaSideTex();

function createSculptedNpcCar(type, colorHex, contactShadowTex) {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: colorHex,
    roughness: 0.28,
    metalness: 0.55,
    clearcoat: 0.75,
    clearcoatRoughness: 0.14,
  });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x15181f, roughness: 0.8 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xcbd3de, roughness: 0.25, metalness: 0.85 });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0d1722,
    roughness: 0.08,
    metalness: 0.3,
    clearcoat: 0.9,
  });

  let length = 4.25;
  let width = 1.76;

  if (type === "saeta") {
    // Detailed Colectivo SAETA Salta
    length = 8.8;
    width = 2.4;
    const whiteMat = new THREE.MeshPhysicalMaterial({ color: 0xf4f7fb, roughness: 0.35, clearcoat: 0.5 });
    const blueMat = new THREE.MeshStandardMaterial({ color: 0x0f56a8, roughness: 0.4 });
    const orangeMat = new THREE.MeshStandardMaterial({ color: 0xf57c1f, roughness: 0.4 });

    const body = new THREE.Mesh(new THREE.BoxGeometry(width, 2.55, length), whiteMat);
    body.position.y = 1.62;
    body.castShadow = true;
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(width + 0.04, 0.54, length + 0.04), blueMat);
    stripe.position.y = 1.02;
    const orange = new THREE.Mesh(new THREE.BoxGeometry(width + 0.06, 0.24, length + 0.05), orangeMat);
    orange.position.y = 1.44;
    const winBand = new THREE.Mesh(new THREE.BoxGeometry(width + 0.03, 0.86, length * 0.92), glassMat);
    winBand.position.y = 2.16;
    const acPod = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.28, 3.2), whiteMat);
    acPod.position.set(0, 3.02, 0.4);
    const destBoard = new THREE.Mesh(
      new THREE.PlaneGeometry(1.65, 0.30),
      new THREE.MeshBasicMaterial({ map: saetaTex })
    );
    destBoard.position.set(0, 2.66, -length * 0.5 - 0.02);
    destBoard.rotation.y = Math.PI;
    g.add(body, stripe, orange, winBand, acPod, destBoard);
  } else if (type === "cosalta_truck") {
    // Detailed Camión Refrigerado Cosalta
    length = 6.5;
    width = 2.2;
    const cab = new THREE.Mesh(new THREE.BoxGeometry(width, 1.9, 1.95), bodyMat);
    cab.position.set(0, 1.32, -2.15);
    cab.castShadow = true;
    const cabGlass = new THREE.Mesh(new THREE.BoxGeometry(width + 0.03, 0.72, 1.05), glassMat);
    cabGlass.position.set(0, 1.72, -2.62);
    const cargoMat = new THREE.MeshStandardMaterial({ map: cosaltaSideTex, roughness: 0.45 });
    const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf4f8fc, roughness: 0.5 });
    const cargo = new THREE.Mesh(
      new THREE.BoxGeometry(width + 0.12, 2.3, 4.3),
      [cargoMat, cargoMat, whiteMat, whiteMat, whiteMat, whiteMat]
    );
    cargo.position.set(0, 1.68, 1.05);
    cargo.castShadow = true;
    const reefer = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.48, 0.45), whiteMat);
    reefer.position.set(0, 2.65, -1.25);
    g.add(cab, cabGlass, cargo, reefer);
  } else {
    // Sculpted Sedan / Taxi / Pickup with tapered cabin & bumpers
    if (type === "pickup") {
      length = 4.85;
      width = 1.88;
    }
    const lower = new THREE.Mesh(new THREE.BoxGeometry(width, 0.62, length), bodyMat);
    lower.position.y = 0.62;
    lower.castShadow = true;

    const hoodSlope = new THREE.Mesh(new THREE.BoxGeometry(width * 0.92, 0.16, length * 0.28), bodyMat);
    hoodSlope.position.set(0, 0.92, -length * 0.30);
    hoodSlope.rotation.x = 0.14;

    const cabinLen = type === "pickup" ? length * 0.36 : length * 0.50;
    const cabinZ = type === "pickup" ? -0.35 : 0.15;
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(width * 0.84, 0.54, cabinLen), glassMat);
    cabin.position.set(0, 1.18, cabinZ);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(width * 0.76, 0.08, cabinLen * 0.84), bodyMat);
    roof.position.set(0, 1.47, cabinZ);

    // Bumpers & grille
    const frontBump = new THREE.Mesh(new THREE.BoxGeometry(width * 0.98, 0.24, 0.16), darkMat);
    frontBump.position.set(0, 0.36, -length * 0.50);
    const rearBump = frontBump.clone();
    rearBump.position.z = length * 0.50;

    g.add(lower, hoodSlope, cabin, roof, frontBump, rearBump);

    if (type === "pickup") {
      // Dark truck bed recess + roll bar
      const bed = new THREE.Mesh(new THREE.BoxGeometry(width * 0.86, 0.1, length * 0.34), darkMat);
      bed.position.set(0, 0.92, length * 0.29);
      const bar = new THREE.Mesh(new THREE.TorusGeometry(width * 0.38, 0.04, 6, 12, Math.PI), darkMat);
      bar.position.set(0, 0.96, 0.62);
      g.add(bed, bar);
    }

    if (type === "taxi") {
      // Salta Taxi (black body with iconic yellow roof / lit TAXI sign!)
      roof.material = new THREE.MeshStandardMaterial({ color: 0xffc81c, roughness: 0.3 });
      const sign = new THREE.Mesh(
        new THREE.BoxGeometry(0.48, 0.18, 0.22),
        new THREE.MeshStandardMaterial({ color: 0xffda3d, emissive: 0xffb300, emissiveIntensity: 1.2 })
      );
      sign.position.set(0, 1.59, 0.05);
      g.add(sign);
    }
  }

  // Contact shadow under NPC vehicle
  if (contactShadowTex) {
    const sh = new THREE.Mesh(
      new THREE.PlaneGeometry(width * 1.32, length * 1.14),
      new THREE.MeshBasicMaterial({ map: contactShadowTex, transparent: true, depthWrite: false, opacity: 0.72 })
    );
    sh.rotation.x = -Math.PI / 2;
    sh.position.y = 0.04;
    g.add(sh);
  }

  // Wheels with metallic rims
  const wheelGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.22, 12);
  wheelGeo.rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(0.19, 0.19, 0.23, 10);
  rimGeo.rotateZ(Math.PI / 2);
  const wx = width * 0.47;
  const wz = length * 0.33;
  for (const [x, z] of [[-wx, -wz], [wx, -wz], [-wx, wz], [wx, wz]]) {
    const w = new THREE.Mesh(wheelGeo, darkMat);
    w.position.set(x, 0.32, z);
    const r = new THREE.Mesh(rimGeo, rimMat);
    r.position.set(x, 0.32, z);
    g.add(w, r);
  }

  // Glowing headlights & taillights
  const hlMat = new THREE.MeshBasicMaterial({ color: 0xfff3cc });
  const tlMat = new THREE.MeshBasicMaterial({ color: 0xff2929 });
  const hlGeo = new THREE.BoxGeometry(0.28, 0.13, 0.06);
  for (const sx of [-width * 0.34, width * 0.34]) {
    const hl = new THREE.Mesh(hlGeo, hlMat);
    hl.position.set(sx, 0.68, -length * 0.505);
    const tl = new THREE.Mesh(hlGeo, tlMat);
    tl.position.set(sx, 0.72, length * 0.505);
    g.add(hl, tl);
  }

  g.userData.radius = length * 0.46;
  return g;
}

export class TrafficManager {
  constructor(scene, world, contactShadowTex) {
    this.scene = scene;
    this.world = world;
    this.vehicles = [];
    this.pedestrians = [];

    this.driveSegs = world.roadSegments.filter(
      (s) => s.cls !== "service" && Math.hypot(s.bx - s.ax, s.bz - s.az) > 14
    );

    const presets = [
      ["taxi", 0x16181e],
      ["sedan", 0xe4e8ef],
      ["sedan", 0x9e2121],
      ["sedan", 0x1e4a82],
      ["sedan", 0x454d59],
      ["pickup", 0xdbe0e8],
      ["saeta", 0xffffff],
      ["cosalta_truck", 0x144996],
    ];

    const count = Math.min(26, Math.max(10, Math.floor(this.driveSegs.length / 8)));
    for (let i = 0; i < count; i++) {
      const [type, col] = presets[i % presets.length];
      const mesh = createSculptedNpcCar(type, col, contactShadowTex);
      scene.add(mesh);
      const seg = this.driveSegs[(i * 37) % this.driveSegs.length];
      const v = {
        mesh,
        type,
        seg,
        t: (i * 0.17) % 1,
        dir: i % 2 === 0 || seg.oneway ? 1 : -1,
        speed: type === "saeta" || type === "cosalta_truck" ? 8.5 : 11 + (i % 4) * 1.4,
        x: 0,
        z: 0,
        yaw: 0,
        radius: mesh.userData.radius,
        hitPause: 0,
      };
      this.placeOnSegment(v);
      this.vehicles.push(v);
    }

    // Stylized pedestrians with articulated walk bob
    const pedColors = [0xd64545, 0x2f74b5, 0xe0a12b, 0x3a9461, 0x8d4cb8, 0x2c3340];
    const torsoGeo = new THREE.CapsuleGeometry(0.16, 0.42, 5, 8);
    const headGeo = new THREE.SphereGeometry(0.13, 10, 8);
    const legGeo = new THREE.CapsuleGeometry(0.065, 0.52, 4, 8);

    for (let i = 0; i < 18; i++) {
      const pg = new THREE.Group();
      const shirt = new THREE.Mesh(
        torsoGeo,
        new THREE.MeshStandardMaterial({ color: pedColors[i % pedColors.length], roughness: 0.78 })
      );
      shirt.position.y = 1.08;
      const head = new THREE.Mesh(headGeo, new THREE.MeshStandardMaterial({ color: 0xd7a37e, roughness: 0.65 }));
      head.position.y = 1.56;
      const legMat = new THREE.MeshStandardMaterial({ color: 0x252c3a, roughness: 0.85 });
      const legL = new THREE.Mesh(legGeo, legMat);
      legL.position.set(-0.08, 0.36, 0);
      const legR = new THREE.Mesh(legGeo, legMat);
      legR.position.set(0.08, 0.36, 0);
      pg.add(shirt, head, legL, legR);
      scene.add(pg);

      const seg = this.driveSegs[(i * 53 + 7) % this.driveSegs.length];
      this.pedestrians.push({
        mesh: pg,
        legL,
        legR,
        phase: i * 1.3,
        seg,
        t: (i * 0.23) % 1,
        dir: i % 2 === 0 ? 1 : -1,
        side: i % 2 === 0 ? 1 : -1,
        speed: 1.45 + (i % 3) * 0.25,
      });
    }
  }

  placeOnSegment(v) {
    const s = v.seg;
    const dx = s.bx - s.ax;
    const dz = s.bz - s.az;
    const len = Math.hypot(dx, dz) || 1;
    const tx = (dx / len) * v.dir;
    const tz = (dz / len) * v.dir;
    const rightX = -tz;
    const rightZ = tx;
    const laneOffset = Math.min(2.3, s.halfW * 0.45);

    v.x = s.ax + dx * v.t + rightX * laneOffset;
    v.z = s.az + dz * v.t + rightZ * laneOffset;
    v.yaw = Math.atan2(-tx, -tz);
    const y = this.world.getHeightAt(v.x, v.z);
    v.mesh.position.set(v.x, y, v.z);
    v.mesh.rotation.y = v.yaw;
  }

  respawnNear(entity, px, pz, minDist = 65, maxDist = 290) {
    for (let tries = 0; tries < 24; tries++) {
      const cand = this.driveSegs[Math.floor(Math.random() * this.driveSegs.length)];
      const mx = (cand.ax + cand.bx) * 0.5;
      const mz = (cand.az + cand.bz) * 0.5;
      const d = Math.hypot(mx - px, mz - pz);
      if (d >= minDist && d <= maxDist) {
        entity.seg = cand;
        entity.t = Math.random();
        return;
      }
    }
  }

  update(dt, px, pz, playerCar, inCar, onHit) {
    for (const v of this.vehicles) {
      const distPlayer = Math.hypot(v.x - px, v.z - pz);
      if (distPlayer > 330) {
        this.respawnNear(v, px, pz, 90, 275);
        this.placeOnSegment(v);
        continue;
      }

      if (v.hitPause > 0) {
        v.hitPause -= dt;
      } else {
        let slow = 1;
        if (distPlayer < 13) {
          const fwdX = -Math.sin(v.yaw);
          const fwdZ = -Math.cos(v.yaw);
          const dot = ((px - v.x) * fwdX + (pz - v.z) * fwdZ) / Math.max(1, distPlayer);
          if (dot > 0.72) slow = 0.08;
        }

        const len = Math.hypot(v.seg.bx - v.seg.ax, v.seg.bz - v.seg.az) || 1;
        v.t += ((v.speed * slow * dt) / len) * v.dir;
        if (v.t > 1 || v.t < 0) {
          if (!v.seg.oneway && Math.random() < 0.35) {
            v.dir *= -1;
            v.t = Math.max(0, Math.min(1, v.t));
          } else {
            this.respawnNear(v, px, pz, 95, 270);
          }
        }
        this.placeOnSegment(v);
      }

      const carDist = Math.hypot(v.x - playerCar.x, v.z - playerCar.z);
      const minSep = v.radius + 1.45;
      if (carDist < minSep && carDist > 0.01) {
        const nx = (playerCar.x - v.x) / carDist;
        const nz = (playerCar.z - v.z) / carDist;
        const overlap = minSep - carDist;
        playerCar.x += nx * overlap * 0.7;
        playerCar.z += nz * overlap * 0.7;

        const impactSpeed = Math.hypot(playerCar.vx, playerCar.vz);
        playerCar.vx *= 0.58;
        playerCar.vz *= 0.58;
        v.hitPause = 2.0;

        if (inCar && impactSpeed > 4.5 && onHit) {
          onHit(impactSpeed);
        }
      }
    }

    for (const p of this.pedestrians) {
      const s = p.seg;
      const mx = s.ax + (s.bx - s.ax) * p.t;
      const mz = s.az + (s.bz - s.az) * p.t;
      if (Math.hypot(mx - px, mz - pz) > 220) {
        this.respawnNear(p, px, pz, 35, 165);
        continue;
      }

      const dx = s.bx - s.ax;
      const dz = s.bz - s.az;
      const len = Math.hypot(dx, dz) || 1;
      p.t += ((p.speed * dt) / len) * p.dir;
      if (p.t > 1 || p.t < 0) {
        p.dir *= -1;
        p.t = Math.max(0, Math.min(1, p.t));
      }

      const tx = (dx / len) * p.dir;
      const tz = (dz / len) * p.dir;
      const perpX = -tz;
      const perpZ = tx;
      const sideWalk = s.halfW + 1.1;
      const wx = s.ax + dx * p.t + perpX * p.side * sideWalk;
      const wz = s.az + dz * p.t + perpZ * p.side * sideWalk;
      const wy = this.world.getHeightAt(wx, wz);

      p.phase += dt * 7.5;
      p.legL.rotation.x = Math.sin(p.phase) * 0.42;
      p.legR.rotation.x = -Math.sin(p.phase) * 0.42;

      p.mesh.position.set(wx, wy, wz);
      p.mesh.rotation.y = Math.atan2(-tx, -tz);
    }
  }
}
