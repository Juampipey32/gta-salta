import * as THREE from "../vendor/three.module.min.js";
import { GLTFLoader } from "../vendor/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "../vendor/jsm/libs/meshopt_decoder.module.js";

// The Cabildo and the Catedral Basílica on Plaza 9 de Julio, modelled in Blender
// (tools/blender/monumentos.py). Their spots come from MONUMENT_SITES in world.js.

const URL = "./assets/monumentos/monumentos.glb";

export async function loadMonuments(scene, sites, getHeightAt, textures) {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.loadAsync(URL);
  const placed = [];
  for (const site of sites) {
    const root = gltf.scene.getObjectByName(site.key + "_root");
    if (!root) continue;
    root.updateMatrixWorld(true);
    // stand on the lowest ground under the front, so nothing floats where the street slopes
    const c = Math.cos(site.yaw);
    const s = Math.sin(site.yaw);
    let y = Infinity;
    for (const u of [-0.5, 0, 0.5]) {
      const lx = u * site.w;
      y = Math.min(y, getHeightAt(site.x + lx * c, site.z - lx * s));
    }
    const group = new THREE.Group();
    group.name = "monumento_" + site.key;
    group.position.set(site.x, y - 0.05, site.z);
    group.rotation.y = site.yaw;
    root.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true;
      o.receiveShadow = true;
      const m = o.material;
      if (m && m.name === "roof_tile" && textures && textures.terracotta) {
        // tiles: world-sized planar UVs (1 repeat every 3 m) with the game's terracotta texture
        const g = o.geometry;
        const pos = g.attributes.position;
        const uv = new Float32Array(pos.count * 2);
        for (let i = 0; i < pos.count; i++) {
          uv[i * 2] = pos.getX(i) / 3;
          uv[i * 2 + 1] = pos.getZ(i) / 3;
        }
        g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
        o.material = new THREE.MeshStandardMaterial({
          map: textures.terracotta.map,
          normalMap: textures.terracotta.normalMap,
          roughness: 0.8,
        });
      }
    });
    group.add(root);
    // a stone base under the whole footprint so a sloping street never shows a gap
    const base = new THREE.Mesh(
      new THREE.BoxGeometry(site.w, 6, site.d),
      new THREE.MeshStandardMaterial({ color: 0x8e8a83, roughness: 0.9 })
    );
    base.position.set(0, -3.02, site.d / 2);
    base.receiveShadow = true;
    group.add(base);
    scene.add(group);
    placed.push(group);
  }
  return placed;
}
