import * as THREE from "../vendor/three.module.min.js";
import { GLTFLoader } from "../vendor/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "../vendor/jsm/libs/meshopt_decoder.module.js";

// One download for every 207 in the game
let bodyPromise = null;
function loadBody() {
  if (!bodyPromise) {
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    bodyPromise = loader.loadAsync("./assets/autos/207.glb").then((g) => g.scene);
    bodyPromise.catch(() => (bodyPromise = null));
  }
  return bodyPromise;
}

function makeRadialGlowTexture(r, g, b) {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext("2d");
  const grad = ctx.createRadialGradient(64, 64, 2, 64, 64, 64);
  grad.addColorStop(0, `rgba(${r},${g},${b},1)`);
  grad.addColorStop(0.28, `rgba(${r},${g},${b},0.65)`);
  grad.addColorStop(0.65, `rgba(${r},${g},${b},0.16)`);
  grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeContactShadowTexture() {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext("2d");
  const grad = ctx.createRadialGradient(64, 128, 18, 64, 128, 118);
  grad.addColorStop(0, "rgba(0,0,0,0.72)");
  grad.addColorStop(0.55, "rgba(0,0,0,0.42)");
  grad.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 256);
  return new THREE.CanvasTexture(c);
}

/**
 * Multi-station lofted automotive body shell with real tumblehome,
 * hood curvature, flared fenders, tapered nose and hatchback tail.
 */
function buildLoftedCarShell(stations) {
  const ringPts = 10;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let s = 0; s < stations.length; s++) {
    const st = stations[s];
    const v = s / (stations.length - 1);
    const yMidLow = st.yBot + (st.yBelt - st.yBot) * 0.48;
    const wLow = Math.max(st.wBot, st.wBelt * 0.99);

    const ring = [
      [-st.wBot, st.yBot],
      [-wLow, yMidLow],
      [-st.wBelt, st.yBelt],
      [-st.wTop, st.yTop],
      [0, st.yTop + (st.crown || 0.04)],
      [st.wTop, st.yTop],
      [st.wBelt, st.yBelt],
      [wLow, yMidLow],
      [st.wBot, st.yBot],
      [0, st.yBot - 0.01],
    ];

    for (let k = 0; k < ringPts; k++) {
      positions.push(ring[k][0], ring[k][1], st.z);
      uvs.push(k / ringPts, v);
    }

    if (s < stations.length - 1) {
      const a0 = s * ringPts;
      const b0 = (s + 1) * ringPts;
      for (let k = 0; k < ringPts; k++) {
        const kn = (k + 1) % ringPts;
        indices.push(a0 + k, b0 + k, a0 + kn);
        indices.push(a0 + kn, b0 + k, b0 + kn);
      }
    }
  }

  const addCap = (stationIdx, flip) => {
    const st = stations[stationIdx];
    const centerIdx = positions.length / 3;
    positions.push(0, (st.yBot + st.yTop) * 0.5, st.z);
    uvs.push(0.5, stationIdx === 0 ? 0 : 1);
    const base = stationIdx * ringPts;
    for (let k = 0; k < ringPts; k++) {
      const kn = (k + 1) % ringPts;
      if (flip) indices.push(centerIdx, base + kn, base + k);
      else indices.push(centerIdx, base + k, base + kn);
    }
  };
  addCap(0, true);
  addCap(stations.length - 1, false);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createSculptedAlloyWheel() {
  const wheel = new THREE.Group();

  const tireMat = new THREE.MeshStandardMaterial({ color: 0x13151a, roughness: 0.84, metalness: 0.08 });
  const sideMat = new THREE.MeshStandardMaterial({ color: 0x1b1f27, roughness: 0.68, metalness: 0.12 });
  const alloyMat = new THREE.MeshStandardMaterial({ color: 0xcfd5dd, roughness: 0.3, metalness: 0.62 });
  const discMat = new THREE.MeshStandardMaterial({ color: 0x8f97a3, roughness: 0.35, metalness: 0.85 });
  const caliperMat = new THREE.MeshStandardMaterial({ color: 0xc92626, roughness: 0.35, metalness: 0.4 });

  const tireGeo = new THREE.CylinderGeometry(0.312, 0.312, 0.215, 28);
  tireGeo.rotateZ(Math.PI / 2);
  const tire = new THREE.Mesh(tireGeo, tireMat);
  tire.castShadow = true;
  wheel.add(tire);

  const shoulderGeo = new THREE.TorusGeometry(0.275, 0.036, 10, 24);
  shoulderGeo.rotateY(Math.PI / 2);
  const shL = new THREE.Mesh(shoulderGeo, sideMat);
  shL.position.x = -0.078;
  const shR = shL.clone();
  shR.position.x = 0.078;
  wheel.add(shL, shR);

  const lipGeo = new THREE.TorusGeometry(0.206, 0.016, 10, 24);
  lipGeo.rotateY(Math.PI / 2);
  const lipL = new THREE.Mesh(lipGeo, alloyMat);
  lipL.position.x = -0.116;
  const lipR = lipL.clone();
  lipR.position.x = 0.116;
  wheel.add(lipL, lipR);

  const barrelGeo = new THREE.CylinderGeometry(0.195, 0.195, 0.20, 20);
  barrelGeo.rotateZ(Math.PI / 2);
  wheel.add(new THREE.Mesh(barrelGeo, new THREE.MeshStandardMaterial({ color: 0x15181f, roughness: 0.6 })));

  // Ventilated brake rotor + red caliper
  const discGeo = new THREE.CylinderGeometry(0.155, 0.155, 0.03, 18);
  discGeo.rotateZ(Math.PI / 2);
  const disc = new THREE.Mesh(discGeo, discMat);
  disc.position.x = -0.02;
  wheel.add(disc);

  const caliper = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.095, 0.065), caliperMat);
  caliper.position.set(-0.025, 0.08, -0.08);
  wheel.add(caliper);

  // 5-twin-spoke Peugeot alloy rim
  const spokeGeo = new THREE.BoxGeometry(0.034, 0.046, 0.2);
  for (let i = 0; i < 5; i++) {
    const baseAng = (i * Math.PI * 2) / 5;
    for (const pairOff of [-0.14, 0.14]) {
      const ang = baseAng + pairOff;
      const sp = new THREE.Mesh(spokeGeo, alloyMat);
      sp.position.set(-0.118, Math.sin(ang) * 0.105, Math.cos(ang) * 0.105);
      sp.rotation.x = -ang;
      wheel.add(sp);
    }
  }

  const hubGeo = new THREE.CylinderGeometry(0.05, 0.058, 0.262, 16);
  hubGeo.rotateZ(Math.PI / 2);
  wheel.add(new THREE.Mesh(hubGeo, alloyMat));

  return wheel;
}

// Wheels of the modelled 207, in metres
const WHEEL_R = 0.285;
const WHEEL_X = 0.665;
const FRONT_AXLE = -1.239;
const REAR_AXLE = 1.228;

// remote: another player's car. Its lamps shine but light nothing: real lights are too dear per car.
export function createPeugeot207(plateTexture, { remote = false } = {}) {
  const group = new THREE.Group();
  const bodyPivot = new THREE.Group();
  group.add(bodyPivot);

  // Contact Ambient Occlusion shadow
  const shadowPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(2.45, 4.75),
    new THREE.MeshBasicMaterial({
      map: makeContactShadowTexture(),
      transparent: true,
      depthWrite: false,
      opacity: 0.85,
    })
  );
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = 0.04;
  group.add(shadowPlane);

  const paintMat = new THREE.MeshPhysicalMaterial({
    color: 0x090b10,
    metalness: 0.78,
    roughness: 0.13,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    reflectivity: 1.0,
    envMapIntensity: 1.6,
  });

  const trimBlackMat = new THREE.MeshStandardMaterial({
    color: 0x14171d,
    roughness: 0.7,
    metalness: 0.18,
  });

  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xe6ecf5,
    roughness: 0.1,
    metalness: 0.96,
    envMapIntensity: 1.45,
  });

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0a131c,
    metalness: 0.25,
    roughness: 0.04,
    transparent: true,
    opacity: 0.8,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    envMapIntensity: 1.6,
  });

  const clearLensMat = new THREE.MeshPhysicalMaterial({
    color: 0xdff0ff,
    metalness: 0.1,
    roughness: 0.05,
    transparent: true,
    opacity: 0.42,
    clearcoat: 1.0,
  });

  const interiorMat = new THREE.MeshStandardMaterial({ color: 0x1a1c22, roughness: 0.88 });

  // 1. LOWER SCULPTED BODY + FENDERS
  const lowerStations = [
    { z: -2.04, wBot: 0.62, wBelt: 0.68, wTop: 0.58, yBot: 0.23, yBelt: 0.42, yTop: 0.56, crown: 0.03 },
    { z: -1.94, wBot: 0.78, wBelt: 0.84, wTop: 0.74, yBot: 0.22, yBelt: 0.52, yTop: 0.69, crown: 0.04 },
    { z: -1.68, wBot: 0.85, wBelt: 0.89, wTop: 0.80, yBot: 0.22, yBelt: 0.66, yTop: 0.81, crown: 0.05 },
    { z: -1.28, wBot: 0.87, wBelt: 0.91, wTop: 0.83, yBot: 0.24, yBelt: 0.74, yTop: 0.87, crown: 0.04 },
    { z: -0.96, wBot: 0.85, wBelt: 0.89, wTop: 0.82, yBot: 0.22, yBelt: 0.78, yTop: 0.92, crown: 0.03 },
    { z: -0.45, wBot: 0.84, wBelt: 0.88, wTop: 0.82, yBot: 0.21, yBelt: 0.80, yTop: 0.93, crown: 0.02 },
    { z: 0.35,  wBot: 0.84, wBelt: 0.88, wTop: 0.82, yBot: 0.21, yBelt: 0.83, yTop: 0.96, crown: 0.02 },
    { z: 0.98,  wBot: 0.86, wBelt: 0.90, wTop: 0.83, yBot: 0.22, yBelt: 0.86, yTop: 0.99, crown: 0.02 },
    { z: 1.32,  wBot: 0.87, wBelt: 0.91, wTop: 0.82, yBot: 0.24, yBelt: 0.88, yTop: 1.01, crown: 0.03 },
    { z: 1.72,  wBot: 0.83, wBelt: 0.86, wTop: 0.77, yBot: 0.25, yBelt: 0.84, yTop: 0.97, crown: 0.03 },
    { z: 1.96,  wBot: 0.74, wBelt: 0.78, wTop: 0.69, yBot: 0.28, yBelt: 0.72, yTop: 0.86, crown: 0.03 },
    { z: 2.04,  wBot: 0.60, wBelt: 0.66, wTop: 0.56, yBot: 0.32, yBelt: 0.56, yTop: 0.68, crown: 0.02 },
  ];
  const lowerBody = new THREE.Mesh(buildLoftedCarShell(lowerStations), paintMat);
  lowerBody.castShadow = true;
  lowerBody.receiveShadow = true;
  bodyPivot.add(lowerBody);

  // 2. UPPER GREENHOUSE WITH REAL AUTOMOTIVE TUMBLEHOME
  const cabinStations = [
    { z: -0.96, wBot: 0.79, wBelt: 0.76, wTop: 0.73, yBot: 0.89, yBelt: 0.93, yTop: 0.95, crown: 0.02 },
    { z: -0.44, wBot: 0.80, wBelt: 0.72, wTop: 0.61, yBot: 0.91, yBelt: 1.24, yTop: 1.42, crown: 0.05 },
    { z: 0.18,  wBot: 0.80, wBelt: 0.71, wTop: 0.60, yBot: 0.93, yBelt: 1.29, yTop: 1.47, crown: 0.055 },
    { z: 0.92,  wBot: 0.79, wBelt: 0.70, wTop: 0.59, yBot: 0.96, yBelt: 1.28, yTop: 1.45, crown: 0.05 },
    { z: 1.50,  wBot: 0.76, wBelt: 0.67, wTop: 0.56, yBot: 0.98, yBelt: 1.22, yTop: 1.38, crown: 0.035 },
    { z: 1.84,  wBot: 0.72, wBelt: 0.67, wTop: 0.60, yBot: 0.94, yBelt: 1.00, yTop: 1.03, crown: 0.02 },
  ];
  bodyPivot.add(new THREE.Mesh(buildLoftedCarShell(cabinStations), glassMat));

  // Painted Roof Panel
  const roofStations = [
    { z: -0.44, wBot: 0.62, wBelt: 0.61, wTop: 0.59, yBot: 1.39, yBelt: 1.42, yTop: 1.435, crown: 0.055 },
    { z: 0.18,  wBot: 0.62, wBelt: 0.61, wTop: 0.59, yBot: 1.44, yBelt: 1.47, yTop: 1.485, crown: 0.06 },
    { z: 0.94,  wBot: 0.61, wBelt: 0.60, wTop: 0.58, yBot: 1.42, yBelt: 1.45, yTop: 1.465, crown: 0.055 },
    { z: 1.54,  wBot: 0.58, wBelt: 0.57, wTop: 0.55, yBot: 1.35, yBelt: 1.38, yTop: 1.395, crown: 0.04 },
  ];
  const roofCap = new THREE.Mesh(buildLoftedCarShell(roofStations), paintMat);
  roofCap.castShadow = true;
  bodyPivot.add(roofCap);

  // Pillars, wheel arch flares, moldings, door handles & aerodynamic side mirrors
  for (const side of [-1, 1]) {
    const aPillar = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, 0.76), paintMat);
    aPillar.position.set(side * 0.69, 1.18, -0.71);
    aPillar.rotation.set(-0.74, side * -0.15, side * -0.22);
    bodyPivot.add(aPillar);

    const bPillar = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.48, 0.13), trimBlackMat);
    bPillar.position.set(side * 0.72, 1.19, 0.25);
    bPillar.rotation.z = side * 0.34;
    bodyPivot.add(bPillar);

    const cPillar = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.46, 0.36), paintMat);
    cPillar.position.set(side * 0.69, 1.19, 1.44);
    cPillar.rotation.set(0.32, side * 0.12, side * 0.32);
    bodyPivot.add(cPillar);

    for (const wz of [-1.28, 1.28]) {
      const flare = new THREE.Mesh(new THREE.TorusGeometry(0.365, 0.042, 8, 18, Math.PI), paintMat);
      flare.rotation.y = Math.PI / 2;
      flare.position.set(side * 0.885, 0.32, wz);
      bodyPivot.add(flare);

      const tub = new THREE.Mesh(
        new THREE.CylinderGeometry(0.35, 0.35, 0.28, 14, 1, false, 0, Math.PI),
        trimBlackMat
      );
      tub.rotation.z = Math.PI / 2;
      tub.rotation.x = Math.PI / 2;
      tub.position.set(side * 0.74, 0.32, wz);
      bodyPivot.add(tub);
    }

    const molding = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.048, 1.88), trimBlackMat);
    molding.position.set(side * 0.895, 0.56, 0.02);
    bodyPivot.add(molding);

    for (const hz of [-0.08, 0.74]) {
      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.038, 0.16), paintMat);
      handle.position.set(side * 0.88, 0.82, hz);
      bodyPivot.add(handle);
    }

    const stalk = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.04, 0.06), trimBlackMat);
    stalk.position.set(side * 0.88, 0.94, -0.56);
    const mirrorCap = new THREE.Mesh(new THREE.SphereGeometry(0.085, 12, 10), paintMat);
    mirrorCap.scale.set(1.25, 0.78, 0.85);
    mirrorCap.position.set(side * 0.97, 0.97, -0.55);
    bodyPivot.add(stalk, mirrorCap);
  }

  // 3. CABIN INTERIOR + PEUGEOT AMBER INSTRUMENT DIALS
  const seatL = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.56, 0.42), interiorMat);
  seatL.position.set(-0.35, 0.78, 0.05);
  seatL.rotation.x = 0.15;
  const headRestL = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.2, 0.12), interiorMat);
  headRestL.position.set(-0.35, 1.15, 0.18);
  const seatR = seatL.clone();
  seatR.position.x = 0.35;
  const headRestR = headRestL.clone();
  headRestR.position.x = 0.35;
  const dash = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.24, 0.46), interiorMat);
  dash.position.set(0, 0.88, -0.72);
  const dials = new THREE.Mesh(
    new THREE.PlaneGeometry(0.32, 0.09),
    new THREE.MeshBasicMaterial({ color: 0xff8c2b })
  );
  dials.position.set(-0.35, 0.98, -0.52);
  const steeringWheel = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.022, 8, 18), trimBlackMat);
  steeringWheel.position.set(-0.35, 0.98, -0.48);
  steeringWheel.rotation.x = -0.35;
  bodyPivot.add(seatL, headRestL, seatR, headRestR, dash, dials, steeringWheel);

  const driverMesh = new THREE.Group();
  const dTorso = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.16, 0.26, 6, 10),
    new THREE.MeshStandardMaterial({ color: 0x1d2536, roughness: 0.7 })
  );
  dTorso.position.set(-0.35, 0.96, 0.02);
  const dHead = new THREE.Mesh(
    new THREE.SphereGeometry(0.115, 12, 10),
    new THREE.MeshStandardMaterial({ color: 0xd9a782, roughness: 0.6 })
  );
  dHead.position.set(-0.35, 1.27, 0.0);
  const dHair = new THREE.Mesh(
    new THREE.SphereGeometry(0.12, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.56),
    new THREE.MeshStandardMaterial({ color: 0x161412, roughness: 0.85 })
  );
  dHair.position.set(-0.35, 1.285, 0.01);
  driverMesh.add(dTorso, dHead, dHair);
  driverMesh.visible = false;
  bodyPivot.add(driverMesh);

  // 4. PEUGEOT 207 SMILING GRILLE + LION BADGE + FELINE CRYSTAL HEADLIGHTS
  const grille = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.24, 0.08), trimBlackMat);
  grille.position.set(0, 0.37, -2.025);
  bodyPivot.add(grille);

  for (let i = -1; i <= 1; i++) {
    const slat = new THREE.Mesh(new THREE.BoxGeometry(1.10, 0.017, 0.095), chromeMat);
    slat.position.set(0, 0.37 + i * 0.062, -2.03);
    bodyPivot.add(slat);
  }

  const lionFrame = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.15, 0.03), trimBlackMat);
  lionFrame.position.set(0, 0.62, -1.965);
  lionFrame.rotation.x = -0.58;
  const lionSilver = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.105, 0.036), chromeMat);
  lionSilver.position.set(0, 0.625, -1.968);
  lionSilver.rotation.x = -0.58;
  bodyPivot.add(lionFrame, lionSilver);

  const headMat = new THREE.MeshStandardMaterial({
    color: 0xb9c1cc,
    emissive: 0xfff2d2,
    emissiveIntensity: 2.8,
    roughness: 0.12,
    metalness: 0.7,
  });
  const headGlowTex = makeRadialGlowTexture(255, 240, 200);
  const brakeGlowTex = makeRadialGlowTexture(255, 35, 35);
  const headGlowSprites = [];

  for (const side of [-1, 1]) {
    const refl = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.10, 0.42), chromeMat);
    refl.position.set(side * 0.62, 0.65, -1.78);
    refl.rotation.set(0.24, side * -0.26, side * 0.14);
    bodyPivot.add(refl);

    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), headMat);
    bulb.position.set(side * 0.61, 0.64, -1.89);
    bodyPivot.add(bulb);

    const lens = new THREE.Mesh(new THREE.BoxGeometry(0.29, 0.12, 0.46), clearLensMat);
    lens.position.set(side * 0.625, 0.66, -1.79);
    lens.rotation.set(0.24, side * -0.26, side * 0.14);
    bodyPivot.add(lens);

    const spr = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: headGlowTex,
        blending: THREE.AdditiveBlending,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      })
    );
    spr.position.set(side * 0.61, 0.64, -2.02);
    spr.scale.set(0.95, 0.95, 1);
    bodyPivot.add(spr);
    headGlowSprites.push(spr);

    const fogRing = new THREE.Mesh(new THREE.TorusGeometry(0.064, 0.012, 8, 16), chromeMat);
    fogRing.position.set(side * 0.67, 0.35, -1.99);
    const fogBulb = new THREE.Mesh(new THREE.CircleGeometry(0.054, 14), headMat);
    fogBulb.position.set(side * 0.67, 0.35, -1.995);
    fogBulb.rotation.y = Math.PI;
    bodyPivot.add(fogRing, fogBulb);
  }

  const spotTarget = new THREE.Object3D();
  spotTarget.position.set(0, 0.15, -18);
  bodyPivot.add(spotTarget);

  const spotL = new THREE.SpotLight(0xfff1d2, 0, 62, Math.PI / 4.0, 0.55, 1.35);
  spotL.position.set(-0.58, 0.65, -2.04);
  spotL.target = spotTarget;
  const spotR = new THREE.SpotLight(0xfff1d2, 0, 62, Math.PI / 4.0, 0.55, 1.35);
  spotR.position.set(0.58, 0.65, -2.04);
  spotR.target = spotTarget;
  if (!remote) bodyPivot.add(spotL, spotR);

  // 5. REAR HATCHBACK FASCIA
  const tailMat = new THREE.MeshStandardMaterial({
    color: 0xb81018,
    emissive: 0xff1e1e,
    emissiveIntensity: 1.0,
    roughness: 0.14,
    metalness: 0.2,
  });
  const revMat = new THREE.MeshStandardMaterial({
    color: 0xeaf0f8,
    emissive: 0xffffff,
    emissiveIntensity: 0.0,
  });

  const brakeSprites = [];
  for (const side of [-1, 1]) {
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.24, 0.22), tailMat);
    tl.position.set(side * 0.66, 0.80, 1.88);
    tl.rotation.y = side * 0.28;
    bodyPivot.add(tl);

    const rev = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.055, 0.04), revMat);
    rev.position.set(side * 0.64, 0.74, 1.98);
    bodyPivot.add(rev);

    const bSpr = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: brakeGlowTex,
        blending: THREE.AdditiveBlending,
        transparent: true,
        opacity: 0.25,
        depthWrite: false,
      })
    );
    bSpr.position.set(side * 0.66, 0.80, 2.02);
    bSpr.scale.set(0.85, 0.85, 1);
    bodyPivot.add(bSpr);
    brakeSprites.push(bSpr);
  }

  const spoiler = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.065, 0.22), paintMat);
  spoiler.position.set(0, 1.40, 1.56);
  spoiler.rotation.x = -0.14;
  const thirdStop = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.025, 0.03), tailMat);
  thirdStop.position.set(0, 1.405, 1.675);
  bodyPivot.add(spoiler, thirdStop);

  const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.011, 0.42, 6), trimBlackMat);
  antenna.position.set(0, 1.62, 1.28);
  antenna.rotation.x = 0.58;
  const rearWiper = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.018, 0.02), trimBlackMat);
  rearWiper.position.set(0.08, 1.03, 1.85);
  rearWiper.rotation.z = 0.14;
  bodyPivot.add(antenna, rearWiper);

  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.13, 0.09), trimBlackMat);
  diffuser.position.set(0, 0.28, 1.98);
  const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.044, 0.18, 14), chromeMat);
  exhaust.rotation.x = Math.PI / 2;
  exhaust.position.set(-0.46, 0.24, 2.01);
  const rearLion = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.09, 0.02), chromeMat);
  rearLion.position.set(0, 0.78, 1.995);
  bodyPivot.add(diffuser, exhaust, rearLion);

  if (plateTexture) {
    const plateMat = new THREE.MeshStandardMaterial({ map: plateTexture, roughness: 0.35 });
    const plateGeo = new THREE.PlaneGeometry(0.43, 0.138);
    const frontPlate = new THREE.Mesh(plateGeo, plateMat);
    frontPlate.userData.keep = "front";
    frontPlate.position.set(0, 0.41, -2.075);
    frontPlate.rotation.y = Math.PI;
    const rearPlate = new THREE.Mesh(plateGeo, plateMat);
    rearPlate.userData.keep = "rear";
    rearPlate.position.set(0, 0.54, 2.045);
    bodyPivot.add(frontPlate, rearPlate);
  }

  // 6. WHEELS
  const flSteer = new THREE.Group();
  flSteer.position.set(-0.80, 0.312, -1.28);
  const frSteer = new THREE.Group();
  frSteer.position.set(0.80, 0.312, -1.28);

  const fl = createSculptedAlloyWheel();
  const fr = createSculptedAlloyWheel();
  fr.rotation.y = Math.PI;
  flSteer.add(fl);
  frSteer.add(fr);

  const rl = createSculptedAlloyWheel();
  rl.position.set(-0.80, 0.312, 1.28);
  const rr = createSculptedAlloyWheel();
  rr.position.set(0.80, 0.312, 1.28);
  rr.rotation.y = Math.PI;

  group.add(flSteer, frSteer, rl, rr);

  let lightsOn = true;
  let braking = false;
  let reversing = false;

  const syncLights = () => {
    headMat.emissiveIntensity = lightsOn ? 3.2 : 0.15;
    spotL.intensity = lightsOn ? 28 : 0;
    spotR.intensity = lightsOn ? 28 : 0;
    for (const s of headGlowSprites) s.visible = lightsOn;
    tailMat.emissiveIntensity = braking ? 4.0 : lightsOn ? 1.3 : 0.15;
    for (const s of brakeSprites) {
      s.visible = braking || lightsOn;
      s.material.opacity = braking ? 0.85 : 0.25;
      s.scale.setScalar(braking ? 1.1 : 0.65);
    }
    revMat.emissiveIntensity = reversing ? 2.8 : 0.0;
  };
  syncLights();

  // The real body (assets/autos/207.glb, see CREDITS.md there) replaces the built-in shell once it
  // loads. Its lamps reuse headMat and tailMat, so the light switch and the brake lights keep working.
  // The windows are tinted and opaque, so cabin and driver go away with the old shell.
  loadBody()
    .then((scene) => {
      const body = (scene.getObjectByName("car_207_root") || scene).clone();
      const tintMat = new THREE.MeshPhysicalMaterial({
        color: 0x0c1218,
        metalness: 0.1,
        roughness: 0.05,
        clearcoat: 1.0,
        envMapIntensity: 1.3,
      });
      const lampMat = new THREE.MeshPhysicalMaterial({
        color: 0x6d7782,
        metalness: 0.85,
        roughness: 0.22,
        clearcoat: 1.0,
        envMapIntensity: 1.2,
      });
      const byName = {
        paint: paintMat,
        glass: tintMat,
        lamp: lampMat,
        headlight: headMat,
        tail: tailMat,
        trim: trimBlackMat,
        chrome: chromeMat,
      };
      body.traverse((o) => {
        if (!o.isMesh) return;
        const m = byName[o.material.name];
        if (m) o.material = m;
        o.castShadow = true;
        o.receiveShadow = o.material === paintMat;
      });
      bodyPivot.traverse((o) => {
        if (!o.isMesh) return;
        if (o.userData.keep === "front") o.position.set(0, 0.252, -2.045);
        else if (o.userData.keep === "rear") o.position.set(0, 0.735, 1.79);
        else o.visible = false;
      });
      driverMesh.removeFromParent();

      for (const s of headGlowSprites) s.position.set(Math.sign(s.position.x) * 0.58, 0.71, -1.82);
      for (const s of brakeSprites) s.position.set(Math.sign(s.position.x) * 0.68, 0.84, 1.78);

      // dark wheel wells behind the turning wheels
      const wellMat = new THREE.MeshStandardMaterial({ color: 0x050506, roughness: 1, side: THREE.DoubleSide });
      const disc = new THREE.CircleGeometry(0.34, 24);
      const arch = new THREE.CylinderGeometry(0.325, 0.325, 0.2, 20, 1, true, 0, Math.PI);
      arch.rotateZ(Math.PI / 2);
      for (const side of [-1, 1]) {
        for (const z of [FRONT_AXLE, REAR_AXLE]) {
          const back = new THREE.Mesh(disc, wellMat);
          back.rotation.y = Math.PI / 2;
          back.position.set(side * 0.53, WHEEL_R, z);
          const top = new THREE.Mesh(arch, wellMat);
          top.position.set(side * 0.63, WHEEL_R, z);
          body.add(back, top);
        }
      }
      const k = WHEEL_R / 0.312;
      for (const w of [fl, fr, rl, rr]) w.scale.setScalar(k);
      flSteer.position.set(-WHEEL_X, WHEEL_R, FRONT_AXLE);
      frSteer.position.set(WHEEL_X, WHEEL_R, FRONT_AXLE);
      rl.position.set(-WHEEL_X, WHEEL_R, REAR_AXLE);
      rr.position.set(WHEEL_X, WHEEL_R, REAR_AXLE);
      bodyPivot.add(body);
    })
    .catch((e) => console.warn("el 207 nuevo no cargó, queda el de antes", e));

  return {
    group,
    bodyPivot,
    driverMesh,
    wheels: { fl, fr, rl, rr },
    flSteer,
    frSteer,
    setColor(hex) {
      paintMat.color.setHex(hex);
      // only black keeps the mirror finish: light paints look like bare metal with it
      const black = hex === 0x090b10;
      paintMat.metalness = black ? 0.78 : 0.3;
      paintMat.roughness = black ? 0.13 : 0.3;
    },
    setLights(on) {
      lightsOn = !!on;
      syncLights();
    },
    getLights() {
      return lightsOn;
    },
    setBraking(v) {
      if (braking !== !!v) {
        braking = !!v;
        syncLights();
      }
    },
    setReversing(v) {
      if (reversing !== !!v) {
        reversing = !!v;
        syncLights();
      }
    },
    setDriverVisible(v) {
      driverMesh.visible = !!v;
    },
    updateVisuals(steerAngle, wheelSpinDelta, pitch, roll) {
      flSteer.rotation.y = steerAngle;
      frSteer.rotation.y = steerAngle;
      fl.rotation.x -= wheelSpinDelta;
      fr.rotation.x += wheelSpinDelta;
      rl.rotation.x -= wheelSpinDelta;
      rr.rotation.x += wheelSpinDelta;

      bodyPivot.rotation.x = pitch;
      bodyPivot.rotation.z = roll;
    },
  };
}
