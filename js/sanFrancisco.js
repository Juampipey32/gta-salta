import * as THREE from "../vendor/three.module.min.js";
import { GLTFLoader } from "../vendor/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "../vendor/jsm/libs/meshopt_decoder.module.js";
import { paving } from "./guemes.js";

// Iglesia San Francisco, on Caseros and Córdoba, where OpenStreetMap has it. The model comes from
// tools/monumentos/san_francisco.py; here go its lettering, the square in front and the night lights.
// In model space the facade is on z = 0 looking to -Z, and the bell tower at -X.

const X = -315.8, Z = 14.6, YAW = Math.PI / 2 - 0.077;
const C = Math.cos(YAW), S = Math.sin(YAW);
const toWorld = (lx, lz) => [X + lx * C + lz * S, Z - lx * S + lz * C];

const TOWER = [-14.4, -4.4];
const SAINT = [-6.6, -9.2];

// no other buildings here: [local x, local z, radius]
export const SF_CLEAR = [[0, 6, 10], [0, 22, 10], [0, 38, 10], [0, 54, 10], [0, 66, 8], [...TOWER, 7], [0, -8, 9]].map(([lx, lz, r]) => {
  const [x, z] = toWorld(lx, lz);
  return { x, z, r };
});
export const SF_COLLIDERS = [[0, 34, 9.9, 36.2], [...TOWER, 4.9, 4.9], [...SAINT, 1.3, 1.3]].map(([lx, lz, hx, hz]) => {
  const [x, z] = toWorld(lx, lz);
  return { x, z, hx, hz, cos: Math.cos(-YAW), sin: Math.sin(-YAW), radius: Math.hypot(hx, hz) };
});
// coming along Caseros, with the tower in front
export const SF_ARRIVAL = { x: -367, z: -4.2, yaw: -Math.PI / 2 - 0.16 };

function lettering(w, h, draw) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const x = c.getContext("2d");
  x.textAlign = "center";
  x.textBaseline = "middle";
  draw(x);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return new THREE.MeshStandardMaterial({ map, transparent: true, roughness: 0.8, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0 });
}

export function buildSanFrancisco(scene, getHeightAt) {
  const group = new THREE.Group();
  group.name = "san_francisco";
  // on the lowest ground under the front, so nothing floats
  const y = Math.min(...[[-19, -9], [10, -4], [0, -9], [-19, 0]].map((p) => getHeightAt(...toWorld(...p)))) - 0.02;
  group.position.set(X, y, Z);
  group.rotation.y = YAW;
  group.add(paving({ y, toWorld, ground: getHeightAt }, 24, 12, (u, v) => [-20 + u * 31, 1 - v * 13], 0.06, [0.3, 0.235, 0.19]));

  const word = (x, text, px, cx, cy, w) => {
    x.font = `bold ${px}px Georgia, "Times New Roman", serif`;
    x.fillStyle = "#4a160f";
    x.fillText(text, cx + px * 0.05, cy + px * 0.06, w);
    x.fillStyle = "#f0cd84";
    x.fillText(text, cx, cy, w);
  };
  const frieze = lettering(1024, 72, (x) => {
    x.fillStyle = "#96291d";
    x.fillRect(0, 0, 1024, 72);
    word(x, "FRANCISCO DIVO", 62, 512, 39, 960);
  });
  const year = lettering(256, 340, (x) => {
    word(x, "AÑO", 72, 128, 78);
    word(x, "DE", 44, 128, 164);
    word(x, "1882", 80, 128, 256);
  });
  const sign = (mat, w, h, x, yy, z, turn = 0) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    m.position.set(x, yy, z);
    m.rotation.y = Math.PI + turn;
    group.add(m);
  };
  sign(frieze, 9.2, 0.64, 0, 10.57, -2.36);
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 2, r = 3.44;
    sign(year, 1.35, 1.8, TOWER[0] - Math.sin(a) * r, 20.7, TOWER[1] - Math.cos(a) * r, a);
  }
  scene.add(group);

  // Floodlit at night: the painted front gives back its own colour, without one more lamp
  const flood = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, emissive: 0xffc987, emissiveIntensity: 0 });
  flood.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n\ttotalEmissiveRadiance *= vColor.rgb;");
  };
  const glass = new THREE.MeshStandardMaterial({ color: 0x2b2a2c, roughness: 0.25, emissive: 0xffb84d, emissiveIntensity: 0 });
  return {
    group,
    async load() {
      const loader = new GLTFLoader();
      loader.setMeshoptDecoder(MeshoptDecoder);
      const gltf = await loader.loadAsync("./assets/monumentos/san-francisco.glb");
      const plain = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
      const mats = { frente: flood, nave: plain, luz: glass };
      for (const [name, mat] of Object.entries(mats)) {
        gltf.scene.getObjectByName(name).traverse((o) => {
          if (!o.isMesh) return;
          o.material = mat;
          o.castShadow = o.receiveShadow = mat !== glass;
        });
      }
      group.add(gltf.scene);
    },
    setNightFactor(n) {
      flood.emissiveIntensity = n * 0.36;
      frieze.emissiveIntensity = year.emissiveIntensity = n * 0.36;
      glass.emissiveIntensity = n * 1;
    },
  };
}
