import * as THREE from "../vendor/three.module.min.js";
import { GLTFLoader } from "../vendor/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "../vendor/jsm/libs/meshopt_decoder.module.js";
import { paving } from "./guemes.js";

// The Catedral Basílica and the Cabildo on Plaza 9 de Julio, on their OpenStreetMap footprints. The models
// come from tools/monumentos/plaza.py; here go their place, what is solid and the night lights.
// In model space each facade is on z = 0 looking to -Z.

const place = (x, z, yaw) => {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return { x, z, yaw, toWorld: (lx, lz) => [x + lx * c + lz * s, z - lx * s + lz * c] };
};
const CATEDRAL = place(-550.85, -159.85, Math.PI - 0.1075);
const CABILDO = place(-566, -17.2, -0.0752);

const clear = (site, list) => list.map(([lx, lz, r]) => {
  const [x, z] = site.toWorld(lx, lz);
  return { x, z, r };
});
const solid = (site, list) => list.map(([lx, lz, hx, hz]) => {
  const [x, z] = site.toWorld(lx, lz);
  return { x, z, hx, hz, cos: Math.cos(site.yaw), sin: Math.sin(site.yaw), radius: Math.hypot(hx, hz) };
});

// no other buildings here: [local x, local z, radius]
export const PLAZA_CLEAR = [
  ...clear(CATEDRAL, [6, 22, 38, 54, 70, 86].flatMap((z) => [[-12, z, 11], [0, z, 11], [12, z, 11]])),
  ...clear(CABILDO, [5, 18, 28].flatMap((z) => [-20, -7, 7, 20].map((x) => [x, z, 9]))),
];

const PIERS = Array.from({ length: 15 }, (_, i) => [Math.max(-26.2, Math.min(26.2, 26.65 - (53.3 * i) / 14)), 0.37, 0.72, 0.6]);
export const PLAZA_COLLIDERS = [
  ...solid(CATEDRAL, [[0, 47.8, 21, 48.2], [-4.65, -1.4, 2.2, 1], [4.65, -1.4, 2.2, 1]]),
  // the lower gallery of the Cabildo can be walked through, between its piers
  ...solid(CABILDO, [[0, 18.85, 26.65, 15.15], ...PIERS]),
];

// from Mitre, across the corners of the plaza that js/plaza9julio.js keeps free of big trees
export const CATEDRAL_ARRIVAL = { x: -588.3, z: -92, yaw: -0.33 };
export const CABILDO_ARRIVAL = { x: -589.1, z: -80, yaw: Math.PI + 0.24 };

// Painted walls that give back their own colour under the floodlights. With a site, the light comes from the
// ground in front of it, so ledges and mouldings stand out.
export function floodlit(color, site) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, emissive: color, emissiveIntensity: 0 });
  let relief = "";
  if (site) {
    const front = [-Math.sin(site.yaw) * 0.8, -0.6, -Math.cos(site.yaw) * 0.8].map((v) => v.toFixed(4)).join(", ");
    relief = `\n\ttotalEmissiveRadiance *= 0.3 + 1.05 * max(0.0, dot(inverseTransformDirection(normal, viewMatrix), vec3(${front})));`;
  }
  m.customProgramCacheKey = () => "flood" + relief;
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n\ttotalEmissiveRadiance *= vColor.rgb;" + relief);
  };
  return m;
}

export function buildPlazaMonuments(scene, getHeightAt) {
  const plain = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x2b2a2c, roughness: 0.25, emissive: 0xffb84d, emissiveIntensity: 0 });
  const porch = floodlit(0xffa53d);
  const front = { catedral: floodlit(0xffe2b8, CATEDRAL), cabildo: floodlit(0xffe6c4, CABILDO) };

  const stand = (name, site, feet, area, nu, nv) => {
    const group = new THREE.Group();
    group.name = name;
    // on the lowest ground under the front, so nothing floats
    const y = Math.min(...feet.map((p) => getHeightAt(...site.toWorld(...p)))) - 0.02;
    group.position.set(site.x, y, site.z);
    group.rotation.y = site.yaw;
    group.add(paving({ y, toWorld: site.toWorld, ground: getHeightAt }, nu, nv, area, 0.06, [0.36, 0.3, 0.25]));
    scene.add(group);
    return group;
  };
  const catedral = stand("catedral", CATEDRAL, [-20, -10, 0, 10, 20].map((x) => [x, -4]), (u, v) => [-21 + u * 42, 0.5 - v * 7], 28, 6);
  const cabildo = stand("cabildo", CABILDO, [-26, -13, 0, 13, 26].map((x) => [x, 0]), (u, v) => [-26.6 + u * 53.2, 3.7 - v * 6.2], 34, 6);

  return {
    catedral,
    cabildo,
    async load() {
      const loader = new GLTFLoader();
      loader.setMeshoptDecoder(MeshoptDecoder);
      await Promise.all(Object.entries({ catedral, cabildo }).map(async ([key, group]) => {
        const gltf = await loader.loadAsync(`./assets/monumentos/${key}.glb`);
        for (const [name, mat] of Object.entries({ frente: front[key], porche: porch, nave: plain, luz: glass })) {
          gltf.scene.getObjectByName(name).traverse((o) => {
            if (!o.isMesh) return;
            o.material = mat;
            o.castShadow = o.receiveShadow = mat !== glass;
          });
        }
        group.add(gltf.scene);
      }));
    },
    setNightFactor(n) {
      // by day a little warm bounce from the ground, so the shaded fronts keep their colour under the blue sky
      front.catedral.emissiveIntensity = 0.14 + n * 0.24;
      front.cabildo.emissiveIntensity = 0.1 + n * 0.22;
      porch.emissiveIntensity = 0.05 + n * 0.7;
      glass.emissiveIntensity = n;
    },
  };
}
