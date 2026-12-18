import * as THREE from "../vendor/three.module.min.js";

function makeFeetShadow() {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext("2d");
  const g = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
  g.addColorStop(0, "rgba(0,0,0,0.65)");
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

export function createPlayerCharacter() {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(0.9, 0.9),
    new THREE.MeshBasicMaterial({ map: makeFeetShadow(), transparent: true, depthWrite: false })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.03;
  root.add(shadow);

  const skinMat = new THREE.MeshStandardMaterial({ color: 0xdba780, roughness: 0.62 });
  const jacketMat = new THREE.MeshStandardMaterial({ color: 0x181d29, roughness: 0.52, metalness: 0.16 });
  const teeMat = new THREE.MeshStandardMaterial({ color: 0xedf0f5, roughness: 0.78 });
  const jeansMat = new THREE.MeshStandardMaterial({ color: 0x223552, roughness: 0.82 });
  const shoeMat = new THREE.MeshStandardMaterial({ color: 0xf4f6fa, roughness: 0.45 });
  const soleMat = new THREE.MeshStandardMaterial({ color: 0x22262e, roughness: 0.8 });
  const hairMat = new THREE.MeshStandardMaterial({ color: 0x151311, roughness: 0.78 });
  const glassMat = new THREE.MeshPhysicalMaterial({ color: 0x090c12, roughness: 0.08, metalness: 0.7, clearcoat: 1.0 });

  const chest = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.165, 0.52, 12), jacketMat);
  chest.scale.set(1.12, 1, 0.68);
  chest.position.y = 1.15;
  chest.castShadow = true;
  body.add(chest);

  const teeFront = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.44, 0.15), teeMat);
  teeFront.position.set(0, 1.14, -0.07);
  body.add(teeFront);

  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.032, 8, 14), jacketMat);
  collar.rotation.x = Math.PI / 2;
  collar.position.y = 1.42;
  body.add(collar);

  const pelvis = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.165, 0.18, 12), jeansMat);
  pelvis.scale.set(1.1, 1, 0.72);
  pelvis.position.y = 0.84;
  body.add(pelvis);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 0.12, 10), skinMat);
  neck.position.y = 1.45;
  body.add(neck);

  const headGroup = new THREE.Group();
  headGroup.position.set(0, 1.59, 0);
  const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.125, 16, 14), skinMat);
  cranium.scale.set(0.92, 1.08, 0.96);
  cranium.castShadow = true;
  const hairTop = new THREE.Mesh(
    new THREE.SphereGeometry(0.132, 14, 12, 0, Math.PI * 2, 0, Math.PI * 0.56),
    hairMat
  );
  hairTop.scale.set(0.95, 1.06, 1.0);
  hairTop.position.set(0, 0.018, 0.01);
  const lensL = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.048, 0.025), glassMat);
  lensL.position.set(-0.048, 0.01, -0.115);
  const lensR = lensL.clone();
  lensR.position.x = 0.048;
  const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.012, 0.02), glassMat);
  bridge.position.set(0, 0.022, -0.115);
  headGroup.add(cranium, hairTop, lensL, lensR, bridge);
  body.add(headGroup);

  const makeArm = (side) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.255, 1.36, 0);
    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.058, 0.22, 6, 10), jacketMat);
    upper.position.y = -0.14;
    upper.castShadow = true;
    shoulder.add(upper);

    const elbow = new THREE.Group();
    elbow.position.y = -0.28;
    const fore = new THREE.Mesh(new THREE.CapsuleGeometry(0.048, 0.20, 6, 10), jacketMat);
    fore.position.y = -0.12;
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.048, 8, 8), skinMat);
    hand.position.y = -0.26;
    elbow.add(fore, hand);
    shoulder.add(elbow);
    return { shoulder, elbow };
  };
  const armL = makeArm(-1);
  const armR = makeArm(1);
  body.add(armL.shoulder, armR.shoulder);

  const makeLeg = (side) => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.10, 0.78, 0);
    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.072, 0.28, 6, 10), jeansMat);
    thigh.position.y = -0.18;
    thigh.castShadow = true;
    hip.add(thigh);

    const knee = new THREE.Group();
    knee.position.y = -0.37;
    const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.27, 6, 10), jeansMat);
    shin.position.y = -0.17;
    shin.castShadow = true;

    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.085, 0.23), shoeMat);
    shoe.position.set(0, -0.35, -0.035);
    const sole = new THREE.Mesh(new THREE.BoxGeometry(0.122, 0.028, 0.24), soleMat);
    sole.position.set(0, -0.39, -0.035);
    knee.add(shin, shoe, sole);
    hip.add(knee);
    return { hip, knee };
  };
  const legL = makeLeg(-1);
  const legR = makeLeg(1);
  body.add(legL.hip, legR.hip);

  let walkPhase = 0;

  return {
    group: root,
    update(dt, speed, isGrounded, running) {
      if (speed > 0.25) {
        const freq = running ? 11.8 : 7.6;
        walkPhase += dt * freq;
        const swing = Math.sin(walkPhase) * (running ? 0.78 : 0.48);

        legL.hip.rotation.x = swing;
        legR.hip.rotation.x = -swing;
        legL.knee.rotation.x = Math.max(0, -Math.cos(walkPhase) * (running ? 0.85 : 0.45));
        legR.knee.rotation.x = Math.max(0, Math.cos(walkPhase) * (running ? 0.85 : 0.45));

        armL.shoulder.rotation.x = -swing * 0.85;
        armR.shoulder.rotation.x = swing * 0.85;
        armL.elbow.rotation.x = -(running ? 0.72 : 0.28);
        armR.elbow.rotation.x = -(running ? 0.72 : 0.28);

        body.position.y = Math.abs(Math.cos(walkPhase)) * (running ? 0.065 : 0.032);
        body.rotation.x = running ? -0.1 : -0.03;
      } else {
        walkPhase += dt * 2.2;
        legL.hip.rotation.x *= 0.82;
        legR.hip.rotation.x *= 0.82;
        legL.knee.rotation.x *= 0.82;
        legR.knee.rotation.x *= 0.82;
        armL.shoulder.rotation.x *= 0.82;
        armR.shoulder.rotation.x *= 0.82;
        armL.elbow.rotation.x = -0.1;
        armR.elbow.rotation.x = -0.1;
        body.rotation.x *= 0.82;
        body.position.y = Math.sin(walkPhase) * 0.012;
      }

      if (!isGrounded) {
        armL.shoulder.rotation.x = -0.5;
        armR.shoulder.rotation.x = -0.5;
        legL.knee.rotation.x = 0.55;
        legR.knee.rotation.x = 0.25;
      }
    },
  };
}
