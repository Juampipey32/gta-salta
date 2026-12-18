import * as THREE from "../vendor/three.module.min.js";

const SKY_VERT = `
  varying vec3 vWorldDir;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKY_FRAG = `
  uniform vec3 uTopColor;
  uniform vec3 uMidColor;
  uniform vec3 uHorizonColor;
  uniform vec3 uGroundColor;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform float uNight;
  uniform float uTime;
  varying vec3 vWorldDir;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash(i);
    float b = hash(i + vec2(1.0, 0.0));
    float c = hash(i + vec2(0.0, 1.0));
    float d = hash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float amp = 0.5;
    for (int i = 0; i < 4; i++) {
      v += amp * noise(p);
      p *= 2.05;
      amp *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 dir = normalize(vWorldDir);
    float h = dir.y;

    // Sky vertical gradient
    vec3 col;
    if (h >= 0.0) {
      float t1 = smoothstep(0.0, 0.24, h);
      float t2 = smoothstep(0.18, 0.78, h);
      col = mix(uHorizonColor, uMidColor, t1);
      col = mix(col, uTopColor, t2);
    } else {
      col = mix(uHorizonColor, uGroundColor, smoothstep(0.0, -0.25, h));
    }

    // Sun / Moon disc & Mie atmospheric scattering halo
    float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
    float sunHalo = pow(sunDot, 10.0) * (0.45 - uNight * 0.25);
    float sunGlow = pow(sunDot, 90.0) * (0.85 - uNight * 0.35);
    float sunDisc = smoothstep(0.9985, 0.9994, sunDot);
    col += uSunColor * (sunHalo + sunGlow + sunDisc * 1.8);

    // Horizon warm scatter band near sun azimuth
    float horizGlow = exp(-abs(h) * 8.0) * pow(sunDot, 2.5) * (0.35 - uNight * 0.28);
    col += uSunColor * horizGlow;

    // Procedural animated wispy clouds
    if (h > 0.03) {
      vec2 uv = dir.xz / (h + 0.16) * 1.45 + vec2(uTime * 0.008, uTime * 0.003);
      float c = fbm(uv);
      float cloudMask = smoothstep(0.52, 0.78, c) * smoothstep(0.03, 0.22, h) * (1.0 - smoothstep(0.65, 0.95, h));
      vec3 cloudLight = mix(vec3(0.95, 0.92, 0.94), uSunColor * 1.15, 0.45 + 0.45 * pow(sunDot, 3.0));
      vec3 cloudCol = mix(cloudLight, vec3(0.14, 0.18, 0.28), uNight * 0.85);
      col = mix(col, cloudCol, cloudMask * 0.62);
    }

    // Crisp twinkling stars at night
    if (uNight > 0.25 && h > 0.06) {
      vec2 starGrid = floor((dir.xz / (h + 0.35)) * 180.0);
      float s = hash(starGrid);
      if (s > 0.9945) {
        float twinkle = 0.6 + 0.4 * sin(uTime * 3.0 + s * 400.0);
        col += vec3(0.85, 0.92, 1.0) * twinkle * smoothstep(0.25, 0.9, uNight) * smoothstep(0.06, 0.25, h);
      }
    }

    gl_FragColor = vec4(col, 1.0);
  }
`;

export function createSkySystem(scene) {
  const uniforms = {
    uTopColor: { value: new THREE.Color(0x1f1442) },
    uMidColor: { value: new THREE.Color(0xa63f6d) },
    uHorizonColor: { value: new THREE.Color(0xf99d4e) },
    uGroundColor: { value: new THREE.Color(0x281e2c) },
    uSunDir: { value: new THREE.Vector3(-0.7, 0.25, 0.4).normalize() },
    uSunColor: { value: new THREE.Color(0xffb86c) },
    uNight: { value: 0.35 },
    uTime: { value: 0 },
  };

  const skyGeo = new THREE.SphereGeometry(2600, 32, 20);
  const skyMat = new THREE.ShaderMaterial({
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  skyMesh.frustumCulled = false;
  scene.add(skyMesh);

  // Distant Salta Valley / Precordillera mountain silhouette ring (subtle 360° horizon)
  const ringSegs = 96;
  const ringR = 2350;
  const ringPos = [];
  const ringIdx = [];
  for (let i = 0; i <= ringSegs; i++) {
    const ang = (i / ringSegs) * Math.PI * 2;
    const x = Math.cos(ang) * ringR;
    const z = Math.sin(ang) * ringR;
    // Higher peaks to West (Andes/San Lorenzo) and East (Sierras Subandinas)
    const ridge =
      140 +
      Math.sin(ang * 3.0 + 0.8) * 95 +
      Math.cos(ang * 7.0) * 45 +
      Math.sin(ang * 13.0) * 22;
    ringPos.push(x, -90, z, x, ridge, z);
    if (i < ringSegs) {
      const b = i * 2;
      ringIdx.push(b, b + 1, b + 2, b + 2, b + 1, b + 3);
    }
  }
  const ridgeGeo = new THREE.BufferGeometry();
  ridgeGeo.setAttribute("position", new THREE.Float32BufferAttribute(ringPos, 3));
  ridgeGeo.setIndex(ringIdx);
  const ridgeMat = new THREE.MeshBasicMaterial({
    color: 0x3b2440,
    side: THREE.DoubleSide,
    fog: false,
  });
  const ridgeMesh = new THREE.Mesh(ridgeGeo, ridgeMat);
  ridgeMesh.frustumCulled = false;
  scene.add(ridgeMesh);

  const presets = {
    sunset: {
      top: 0x1e1342,
      mid: 0x9c3c68,
      horizon: 0xf7994c,
      ground: 0x2c2030,
      sun: 0xffb366,
      ridge: 0x3a203e,
      night: 0.35,
    },
    morning: {
      top: 0x2262a8,
      mid: 0x6cb4e8,
      horizon: 0xfce0be,
      ground: 0x52524c,
      sun: 0xfff0c8,
      ridge: 0x5e768f,
      night: 0.0,
    },
    noon: {
      top: 0x1656a3,
      mid: 0x5aa6e8,
      horizon: 0xc2e2fa,
      ground: 0x5b5a52,
      sun: 0xffffff,
      ridge: 0x5c7c94,
      night: 0.0,
    },
    night: {
      top: 0x030612,
      mid: 0x0a1329,
      horizon: 0x1b2747,
      ground: 0x0b0e18,
      sun: 0x99b6ff,
      ridge: 0x0c1324,
      night: 1.0,
    },
  };

  return {
    applyPreset(key, sunPosArr) {
      const p = presets[key] || presets.sunset;
      uniforms.uTopColor.value.setHex(p.top);
      uniforms.uMidColor.value.setHex(p.mid);
      uniforms.uHorizonColor.value.setHex(p.horizon);
      uniforms.uGroundColor.value.setHex(p.ground);
      uniforms.uSunColor.value.setHex(p.sun);
      uniforms.uNight.value = p.night;
      uniforms.uSunDir.value.set(...sunPosArr).normalize();
      ridgeMat.color.setHex(p.ridge);
    },
    update(timeSec, camPos) {
      uniforms.uTime.value = timeSec;
      skyMesh.position.set(camPos.x, 0, camPos.z);
      ridgeMesh.position.set(camPos.x, 0, camPos.z);
    },
  };
}
