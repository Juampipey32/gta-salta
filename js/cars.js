import * as THREE from "../vendor/three.module.min.js";
import { GLTFLoader } from "../vendor/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "../vendor/jsm/libs/meshopt_decoder.module.js";
import { mergeGeometries } from "../vendor/jsm/utils/BufferGeometryUtils.js";

// Street cars modelled in Blender (assets/autos/autos.glb). Every model is drawn with a handful of
// InstancedMeshes, so 60 cars cost the same draw calls as one: about 7 per model and detail level.

const URL = "./assets/autos/autos.glb";

// glTF material name -> draw group
const GROUP_OF = {
  paint: "paint",
  paint_taxi: "paint",
  glass: "glass",
  trim: "dark",
  liner: "dark",
  seam: "dark",
  tyre: "dark",
  grille: "dark",
  bed: "dark",
  brake: "dark",
  alloy: "metal",
  steel: "metal",
  chrome: "metal",
  plate: "plate",
  plateband: "plate",
  roof_yellow: "plate",
  headlight: "glow",
  taxisign: "glow",
  tail: "tail",
  paint_bus: "paint",
  saeta_blue: "plate",
  saeta_orange: "plate",
  cargo_white: "plate",
  dest_board: "glow",
  tex_cosalta: "tex_cosalta",
};
const GROUPS = ["paint", "glass", "dark", "metal", "plate", "glow", "tail"];
const SHADOW = { paint: true, dark: true };

// how far the full model is drawn before the simplified one takes over (m)
const LOD_DIST = { high: 42, medium: 30, low: 20 };

function makeMaterials(quality) {
  const physical = quality !== "low";
  return {
    paint: physical
      ? new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 0.15, roughness: 0.36, clearcoat: 1, clearcoatRoughness: 0.08 })
      : new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.3, roughness: 0.3 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x0a1118, metalness: 0.2, roughness: 0.05, envMapIntensity: 1.3 }),
    dark: new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.75, metalness: 0 }),
    metal: new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.22, metalness: 1 }),
    plate: new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.5, metalness: 0 }),
    // lenses: chrome-like by day, lit at night (setNight)
    glow: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      metalness: 0.7,
      roughness: 0.08,
      emissive: 0xfff1d6,
      emissiveIntensity: 0.05,
    }),
    tail: new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }),
  };
}

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3(1, 1, 1);
const _up = new THREE.Vector3(0, 1, 0);
const _c = new THREE.Color();

export class CarFleet {
  constructor(scene, quality = "high", maxPerModel = 40, contactShadowTex = null, textures = {}) {
    this.shadowTex = contactShadowTex;
    this.textures = textures;
    this.scene = scene;
    this.quality = quality;
    this.max = maxPerModel;
    this.models = new Map(); // type -> { length, width, lods: [ { group: InstancedMesh } ] }
    this.ready = false;
    this.mats = makeMaterials(quality);
  }

  has(type) {
    return this.ready && this.models.has(type);
  }

  info(type) {
    return this.models.get(type);
  }

  async load() {
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const gltf = await loader.loadAsync(URL);
    gltf.scene.updateMatrixWorld(true);
    for (const root of gltf.scene.children) {
      const m = /^car_(\w+?)_root$/.exec(root.name);
      if (!m) continue;
      const type = m[1];
      const lodGeos = [new Map(), new Map()];
      root.traverse((o) => {
        if (!o.isMesh) return;
        let nm = o.name;
        for (let p = o.parent; p && p !== root; p = p.parent) nm += "|" + p.name;
        const lod = /lod1/.test(nm) ? 1 : 0;
        const group = GROUP_OF[o.material.name] || "dark";
        const g = new THREE.BufferGeometry();
        const attrs = ["position", "normal"];
        for (const a of attrs) {
          const src = o.geometry.attributes[a];
          const n = a === "uv" ? 2 : 3;
          const arr = new Float32Array(src.count * n);
          for (let i = 0; i < src.count; i++) {
            arr[i * n] = src.getX(i);
            arr[i * n + 1] = src.getY(i);
            if (n === 3) arr[i * n + 2] = src.getZ(i);
          }
          g.setAttribute(a, new THREE.BufferAttribute(arr, n));
        }
        if (o.geometry.index) g.setIndex(Array.from(o.geometry.index.array));
        // world transform of the part, relative to the model root (root sits at the origin)
        g.applyMatrix4(o.matrixWorld);
        if (group.startsWith("tex_")) {
          // side panels: planar UVs, u runs toward the front on the right side and to the rear on the left
          g.computeBoundingBox();
          const bb = g.boundingBox;
          const pos = g.attributes.position;
          const uv = new Float32Array(pos.count * 2);
          const right = bb.max.x + bb.min.x > 0;
          for (let i = 0; i < pos.count; i++) {
            const t = (pos.getZ(i) - bb.min.z) / Math.max(1e-6, bb.max.z - bb.min.z);
            uv[i * 2] = right ? 1 - t : t;
            uv[i * 2 + 1] = (pos.getY(i) - bb.min.y) / Math.max(1e-6, bb.max.y - bb.min.y);
          }
          g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
        }
        const n = g.attributes.position.count;
        const col = new Float32Array(n * 3);
        const mc = o.material.color || _c.set(0xffffff);
        for (let i = 0; i < n; i++) {
          col[i * 3] = mc.r;
          col[i * 3 + 1] = mc.g;
          col[i * 3 + 2] = mc.b;
        }
        g.setAttribute("color", new THREE.BufferAttribute(col, 3));
        const list = lodGeos[lod].get(group) || [];
        list.push(g);
        lodGeos[lod].set(group, list);
      });
      const box = new THREE.Box3();
      const lods = lodGeos.map((byGroup, li) => {
        const meshes = {};
        for (const [group, list] of byGroup) {
          const all = list.every((x) => x.index) ? list : list.map((x) => (x.index ? x.toNonIndexed() : x));
          const geo = mergeGeometries(all, false);
          if (!geo) continue;
          if (li === 0) {
            geo.computeBoundingBox();
            box.union(geo.boundingBox);
          }
          if (!this.mats[group] && group.startsWith("tex_"))
            this.mats[group] = new THREE.MeshStandardMaterial({ map: this.textures[group.slice(4)] || null, roughness: 0.5 });
          const im = new THREE.InstancedMesh(geo, this.mats[group] || this.mats.dark, this.max);
          im.count = 0;
          im.frustumCulled = false;
          im.castShadow = !!SHADOW[group] && li === 0;
          im.receiveShadow = li === 0 && group === "paint";
          im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
          if (group === "paint" || group === "tail") {
            im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(this.max * 3), 3);
            im.instanceColor.setUsage(THREE.DynamicDrawUsage);
          }
          this.scene.add(im);
          meshes[group] = im;
        }
        return meshes;
      });
      const length = box.max.z - box.min.z;
      const width = box.max.x - box.min.x;
      if (this.shadowTex) {
        // soft dark patch under the car, drawn at both detail levels
        const sg = new THREE.PlaneGeometry(width * 1.3, length * 1.12);
        sg.rotateX(-Math.PI / 2);
        sg.translate(0, 0.04, (box.max.z + box.min.z) / 2);
        if (!this.shadowMat)
          this.shadowMat = new THREE.MeshBasicMaterial({ map: this.shadowTex, transparent: true, depthWrite: false, opacity: 0.72 });
        const im = new THREE.InstancedMesh(sg, this.shadowMat, this.max * 2);
        im.count = 0;
        im.frustumCulled = false;
        im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.scene.add(im);
        lods.shadow = im;
      }
      this.models.set(type, { length, width, lods });
    }
    this.ready = true;
  }

  setQuality(key) {
    this.quality = key;
  }

  setNight(on) {
    this.mats.glow.emissiveIntensity = on ? 2.2 : 0.05;
  }

  // vehicles: [{ type, mesh (Object3D used for position/rotation/visibility), color (THREE.Color), braking }]
  render(vehicles, camPos) {
    if (!this.ready) return;
    const lodD = LOD_DIST[this.quality] || 30;
    const counts = new Map();
    for (const [type] of this.models) counts.set(type, [0, 0]);
    for (const v of vehicles) {
      const type = v.model || v.type;
      if (!v.mesh.visible || !this.models.has(type)) continue;
      const model = this.models.get(type);
      const pos = v.mesh.position;
      const d = camPos ? Math.hypot(pos.x - camPos.x, pos.z - camPos.z) : 0;
      const li = d < lodD ? 0 : 1;
      const c = counts.get(type);
      const idx = c[li];
      if (idx >= this.max) continue;
      c[li]++;
      _q.setFromAxisAngle(_up, v.mesh.rotation.y);
      _p.copy(pos);
      _m.compose(_p, _q, _s);
      const meshes = model.lods[li];
      if (model.lods.shadow) model.lods.shadow.setMatrixAt(c[0] + c[1] - 1, _m);
      for (const g in meshes) {
        const im = meshes[g];
        im.setMatrixAt(idx, _m);
        if (g === "paint") im.setColorAt(idx, v.color);
        else if (g === "tail") {
          if (v.braking) _c.setRGB(2.4, 0.05, 0.03);
          else _c.setRGB(0.42, 0.02, 0.02);
          im.setColorAt(idx, _c);
        }
      }
    }
    for (const [type, model] of this.models) {
      const c = counts.get(type);
      if (model.lods.shadow) {
        model.lods.shadow.count = c[0] + c[1];
        model.lods.shadow.instanceMatrix.needsUpdate = true;
      }
      model.lods.forEach((meshes, li) => {
        for (const g in meshes) {
          const im = meshes[g];
          im.count = c[li];
          im.visible = c[li] > 0;
          im.instanceMatrix.needsUpdate = true;
          if (im.instanceColor) im.instanceColor.needsUpdate = true;
        }
      });
    }
  }
}
