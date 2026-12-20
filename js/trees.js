import * as THREE from "../vendor/three.module.min.js";
import { setAttached } from "./attach.js";
import { GLTFLoader } from "../vendor/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "../vendor/jsm/libs/meshopt_decoder.module.js";

// Real trees: branching trunks and leaf cards baked from EZ-Tree (MIT), oak bark from
// Poly Haven (CC0). Near the player each tree is drawn whole; farther away it becomes a
// flat "impostor" (two crossed cards with a picture of the same tree). See assets/arboles/CREDITS.md.

const BASE = new URL("../assets/arboles/", import.meta.url).href;
const CELL = 120; // metres per LOD cell

// tree "type" = geometry variant + leaf texture
const TYPES = {
  verde_a: { geo: "verde_a", leaf: "hojas_fresno", tint: 0xb9c7a0 },
  verde_b: { geo: "verde_b", leaf: "hojas_roble", tint: 0xb4c49c },
  verde_c: { geo: "verde_c", leaf: "hojas_roble", tint: 0xa9bd94 },
  rosa_a: { geo: "lapacho", leaf: "flor_rosa", tint: 0xffffff },
  rosa_b: { geo: "lapacho_b", leaf: "flor_rosa", tint: 0xffffff },
  amarillo_a: { geo: "lapacho", leaf: "flor_amarilla", tint: 0xf2f2e6 },
  amarillo_b: { geo: "lapacho_b", leaf: "flor_amarilla", tint: 0xf2f2e6 },
  violeta_a: { geo: "lapacho", leaf: "flor_violeta", tint: 0xffffff },
  violeta_b: { geo: "lapacho_b", leaf: "flor_violeta", tint: 0xffffff },
};

const KIND_TO_TYPES = {
  green: ["verde_a", "verde_b", "verde_c"],
  lapacho_pink: ["rosa_a", "rosa_b"],
  lapacho_yellow: ["amarillo_a", "amarillo_b"],
  jacaranda: ["violeta_a", "violeta_b"],
};

// Near-tree radius per quality preset (m). Beyond it trees are impostors.
export const TREE_NEAR = { high: 300, medium: 170, low: 60 };

function loadTexture(loader, url, srgb) {
  return new Promise((resolve, reject) =>
    loader.load(
      url,
      (t) => {
        if (srgb) t.colorSpace = THREE.SRGBColorSpace;
        resolve(t);
      },
      undefined,
      reject
    )
  );
}

// Gentle sway for leaves, phase taken from each instance's position.
function addWind(material, strength) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windUniform;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uWindTime;")
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          float wPhase = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.29;
        #else
          float wPhase = 0.0;
        #endif
        float wH = max(position.y - 1.5, 0.0);
        transformed.x += sin(uWindTime * 1.7 + wPhase + position.y * 0.6) * ${strength.toFixed(3)} * wH;
        transformed.z += cos(uWindTime * 1.3 + wPhase + position.x * 0.5) * ${(strength * 0.7).toFixed(3)} * wH;`
      );
  };
  material.customProgramCacheKey = () => "tree-wind-" + strength;
}
const windUniform = { value: 0 };

export async function loadTrees({ renderer, scene, trees, quality }) {
  const gltfLoader = new GLTFLoader();
  gltfLoader.setMeshoptDecoder(MeshoptDecoder);
  const texLoader = new THREE.TextureLoader();
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  const leafNames = [...new Set(Object.values(TYPES).map((t) => t.leaf))];
  const [gltf, barkColor, barkNormal, ...leafTex] = await Promise.all([
    gltfLoader.loadAsync(BASE + "arboles.glb"),
    loadTexture(texLoader, BASE + "corteza_color.jpg", true),
    loadTexture(texLoader, BASE + "corteza_normal.jpg", false),
    ...leafNames.map((n) => loadTexture(texLoader, BASE + n + ".webp", true)),
  ]);

  for (const t of [barkColor, barkNormal]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = maxAniso;
  }
  const leafMap = {};
  leafNames.forEach((n, i) => {
    leafTex[i].anisotropy = maxAniso;
    leafMap[n] = leafTex[i];
  });

  const geos = {};
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((o) => {
    if (!o.isMesh) return;
    const [, base, part] = o.name.match(/^(.*)_(tronco|hojas)$/) || [];
    if (!base) return;
    (geos[base] = geos[base] || {})[part] = bakeNodeTransform(o);
  });

  const barkMat = new THREE.MeshStandardMaterial({
    map: barkColor,
    normalMap: barkNormal,
    normalScale: new THREE.Vector2(1.2, 1.2),
    color: 0xc8b8a6,
    roughness: 0.95,
  });
  const leafMats = {};
  for (const [key, t] of Object.entries(TYPES)) {
    const m = new THREE.MeshStandardMaterial({
      map: leafMap[t.leaf],
      color: t.tint,
      alphaTest: 0.35,
      side: THREE.DoubleSide,
      roughness: 0.82,
      metalness: 0,
    });
    addWind(m, 0.012);
    leafMats[key] = m;
  }

  // --- impostor pictures, one per type, taken once at load ---
  const impostors = buildImpostors(renderer, geos, barkMat, leafMats);

  // --- placement ---
  const dummy = new THREE.Object3D();
  const items = trees.map((t, i) => {
    const list = KIND_TO_TYPES[t.kind] || KIND_TO_TYPES.green;
    const type = list[i % list.length];
    dummy.position.set(t.x, t.y - 0.05, t.z);
    dummy.rotation.set(0, (i * 2.399) % (Math.PI * 2), 0);
    dummy.scale.setScalar(t.scale);
    dummy.updateMatrix();
    return {
      type,
      matrix: dummy.matrix.clone(),
      x: t.x,
      z: t.z,
      cell: `${Math.floor(t.x / CELL)},${Math.floor(t.z / CELL)}`,
    };
  });

  // Full-detail meshes per LOD cell
  const root = new THREE.Group();
  root.name = "arboles";
  const cells = new Map();
  for (const it of items) {
    let c = cells.get(it.cell);
    if (!c) {
      const [cx, cz] = it.cell.split(",").map(Number);
      cells.set(it.cell, (c = { x: (cx + 0.5) * CELL, z: (cz + 0.5) * CELL, byType: new Map(), group: new THREE.Group() }));
    }
    if (!c.byType.has(it.type)) c.byType.set(it.type, []);
    c.byType.get(it.type).push(it);
  }
  for (const c of cells.values()) {
    for (const [type, list] of c.byType) {
      const g = geos[TYPES[type].geo];
      for (const [geo, mat] of [[g.tronco, barkMat], [g.hojas, leafMats[type]]]) {
        const inst = new THREE.InstancedMesh(geo, mat, list.length);
        list.forEach((it, i) => inst.setMatrixAt(i, it.matrix));
        inst.instanceMatrix.needsUpdate = true;
        inst.computeBoundingSphere();
        inst.castShadow = true;
        inst.receiveShadow = true;
        if (mat !== barkMat) inst.userData.noAO = true;
        c.group.add(inst);
      }
    }
  }

  // Far impostors: one instanced mesh per type for the whole city
  const farMeshes = {};
  for (const type of Object.keys(TYPES)) {
    const list = items.filter((it) => it.type === type);
    if (!list.length) continue;
    const imp = impostors[type];
    const inst = new THREE.InstancedMesh(imp.geometry, imp.material, list.length);
    inst.castShadow = true;
    inst.receiveShadow = true;
    inst.frustumCulled = false;
    inst.userData.items = list;
    inst.userData.noAO = true;
    farMeshes[type] = inst;
    root.add(inst);
  }

  scene.add(root);

  let nearRadius = TREE_NEAR[quality] ?? TREE_NEAR.medium;
  let lastKey = "";
  function refresh(px, pz, force = false) {
    const key = `${Math.round(px / 40)},${Math.round(pz / 40)},${nearRadius}`;
    if (!force && key === lastKey) return;
    lastKey = key;
    const r = nearRadius + CELL * 0.71; // a cell is near if any part of it may be in range
    const nearCells = new Set();
    for (const [k, c] of cells) {
      const near = nearRadius > 0 && Math.hypot(c.x - px, c.z - pz) < r;
      setAttached(root, c.group, near);
      if (near) nearCells.add(k);
    }
    for (const inst of Object.values(farMeshes)) {
      let n = 0;
      for (const it of inst.userData.items) {
        if (nearCells.has(it.cell)) continue;
        inst.setMatrixAt(n++, it.matrix);
      }
      inst.count = n;
      inst.instanceMatrix.needsUpdate = true;
    }
  }

  return {
    root,
    stats: { trees: items.length, cells: cells.size },
    update(dt, px, pz) {
      windUniform.value += dt;
      refresh(px, pz);
    },
    setQuality(q) {
      nearRadius = TREE_NEAR[q] ?? TREE_NEAR.medium;
      lastKey = "";
    },
  };
}

// Render each tree type once, from the side, into a small texture; far trees use it on
// two crossed cards. Normals point up so the cards light like a soft canopy, not a wall.
function buildImpostors(renderer, geos, barkMat, leafMats) {
  const W = 256;
  const H = 320;
  const out = {};
  const scene = new THREE.Scene();
  scene.add(new THREE.AmbientLight(0xffffff, 1.0));
  const prev = {
    target: renderer.getRenderTarget(),
    clear: renderer.getClearColor(new THREE.Color()),
    alpha: renderer.getClearAlpha(),
    autoClear: renderer.autoClear,
  };

  for (const [type, t] of Object.entries(TYPES)) {
    const g = geos[t.geo];
    const unlitBark = new THREE.MeshBasicMaterial({ map: barkMat.map, color: barkMat.color });
    const unlitLeaf = new THREE.MeshBasicMaterial({
      map: leafMats[type].map,
      color: leafMats[type].color,
      alphaTest: 0.45,
      side: THREE.DoubleSide,
    });
    const tree = new THREE.Group();
    tree.add(new THREE.Mesh(g.tronco, unlitBark), new THREE.Mesh(g.hojas, unlitLeaf));
    scene.add(tree);

    const box = new THREE.Box3().setFromObject(tree);
    const size = box.getSize(new THREE.Vector3());
    const half = Math.max(size.x, size.z) * 0.5;
    const height = box.max.y;
    const halfW = Math.max(half, (height * W) / H / 2);
    const cam = new THREE.OrthographicCamera(-halfW, halfW, height, 0, -50, 50);
    cam.position.set(0, 0, 10);
    cam.lookAt(0, 0, 0);

    const rt = new THREE.WebGLRenderTarget(W, H, { samples: 0 });
    rt.texture.generateMipmaps = true;
    rt.texture.minFilter = THREE.LinearMipmapLinearFilter;
    renderer.setRenderTarget(rt);
    renderer.setClearColor(0x000000, 0);
    renderer.autoClear = true;
    renderer.render(scene, cam);
    scene.remove(tree);
    unlitBark.dispose();
    unlitLeaf.dispose();

    // Two crossed quads, sized like the real tree
    const w = halfW * 2;
    const quad = new THREE.PlaneGeometry(w, height);
    quad.translate(0, height / 2, 0);
    const q2 = quad.clone().rotateY(Math.PI / 2);
    const geo = mergeTwo(quad, q2);
    const nor = geo.attributes.normal;
    for (let i = 0; i < nor.count; i++) nor.setXYZ(i, 0, 1, 0);

    const material = new THREE.MeshStandardMaterial({
      map: rt.texture,
      alphaTest: 0.45,
      side: THREE.DoubleSide,
      roughness: 0.9,
    });
    out[type] = { geometry: geo, material, rt };
  }

  renderer.setRenderTarget(prev.target);
  renderer.setClearColor(prev.clear, prev.alpha);
  renderer.autoClear = prev.autoClear;
  return out;
}

// The file is stored compressed (small integers plus a scale on the node), so turn each
// mesh back into plain floats in metres before instancing it.
function bakeNodeTransform(mesh) {
  const src = mesh.geometry;
  const geo = new THREE.BufferGeometry();
  for (const name of ["position", "normal", "uv"]) {
    const a = src.attributes[name];
    if (!a) continue;
    const arr = new Float32Array(a.count * a.itemSize);
    const get = [a.getX, a.getY, a.getZ, a.getW];
    for (let i = 0; i < a.count; i++) {
      for (let c = 0; c < a.itemSize; c++) arr[i * a.itemSize + c] = get[c].call(a, i);
    }
    geo.setAttribute(name, new THREE.BufferAttribute(arr, a.itemSize));
  }
  if (src.index) geo.setIndex(src.index.clone());
  geo.applyMatrix4(mesh.matrixWorld);
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

function mergeTwo(a, b) {
  const geo = new THREE.BufferGeometry();
  for (const name of ["position", "normal", "uv"]) {
    const A = a.attributes[name];
    const B = b.attributes[name];
    const arr = new Float32Array(A.array.length + B.array.length);
    arr.set(A.array, 0);
    arr.set(B.array, A.array.length);
    geo.setAttribute(name, new THREE.BufferAttribute(arr, A.itemSize));
  }
  const ia = a.index.array;
  const ib = b.index.array;
  const off = a.attributes.position.count;
  const idx = new Uint16Array(ia.length + ib.length);
  idx.set(ia, 0);
  for (let i = 0; i < ib.length; i++) idx[ia.length + i] = ib[i] + off;
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  return geo;
}
