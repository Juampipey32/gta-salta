import * as THREE from "../vendor/three.module.min.js";
import { loadSaltaTextures, createEnvMap, loadHdriEnvironment } from "./textures.js";
import { PostFX } from "./postfx.js";
import { createSkySystem } from "./sky.js";
import { createPeugeot207 } from "./peugeot207.js";
import { loadMonuments } from "./monuments.js";
import { createPlayerCharacter } from "./character.js";
import { buildSaltaWorld } from "./world.js";
import { loadTrees } from "./trees.js";
import { VehiclePhysics } from "./vehiclePhysics.js";
import { TrafficManager } from "./traffic.js";
import { Minimap } from "./minimap.js";
import { GameAudio } from "./audio.js";

const $ = (id) => document.getElementById(id);

const TIME_PRESETS = {
  sunset: {
    label: "Atardecer",
    sky: 0xc26a62,
    fogNear: 280,
    fogFar: 1750,
    hemiSky: 0xe68899,
    hemiGround: 0x382830,
    hemiInt: 0.85,
    sunColor: 0xffa85e,
    sunInt: 2.55,
    sunPos: [-260, 88, 120],
    nightFactor: 0.58,
    lightsOn: true,
    exposure: 1.1,
  },
  morning: {
    label: "Mañana",
    sky: 0x8cc3eb,
    fogNear: 320,
    fogFar: 1650,
    hemiSky: 0xaed9ff,
    hemiGround: 0x595146,
    hemiInt: 0.92,
    sunColor: 0xfff0d4,
    sunInt: 2.35,
    sunPos: [260, 210, -80],
    nightFactor: 0.0,
    lightsOn: false,
    exposure: 1.02,
  },
  noon: {
    label: "Siesta",
    sky: 0x6fb4eb,
    fogNear: 350,
    fogFar: 1750,
    hemiSky: 0xbce2ff,
    hemiGround: 0x60584d,
    hemiInt: 1.0,
    sunColor: 0xffffff,
    sunInt: 2.5,
    sunPos: [80, 340, -60],
    nightFactor: 0.0,
    lightsOn: false,
    exposure: 1.0,
  },
  night: {
    label: "Noche",
    sky: 0x0b1122,
    fogNear: 140,
    fogFar: 980,
    hemiSky: 0x26396b,
    hemiGround: 0x0e1017,
    hemiInt: 0.42,
    sunColor: 0x6b8cff,
    sunInt: 0.55,
    sunPos: [-160, 220, 180],
    nightFactor: 1.0,
    lightsOn: true,
    exposure: 1.15,
  },
};

// With a real HDRI lighting the scene, the flat hemisphere fill is turned down and the
// environment carries the ambient light and reflections.
const HDRI_LIGHTING = {
  sunset: { envIntensity: 0.42, hemiScale: 0.8 },
  morning: { envIntensity: 0.55, hemiScale: 0.65 },
  noon: { envIntensity: 0.6, hemiScale: 0.65 },
  night: { envIntensity: 0.9, hemiScale: 1.0 },
};

// shadowExtent: half-size (m) of the sun's shadow box that follows the player.
const QUALITY_SETTINGS = {
  high: { pixelRatio: Math.min(window.devicePixelRatio || 1, 1.8), shadows: true, shadowSize: 2048, shadowExtent: 95, far: 2100, detail: 900 },
  medium: { pixelRatio: Math.min(window.devicePixelRatio || 1, 1.25), shadows: true, shadowSize: 1024, shadowExtent: 70, far: 1600, detail: 650 },
  low: { pixelRatio: 1.0, shadows: false, shadowSize: 512, shadowExtent: 60, far: 1200, detail: 420 },
};

const isTouchDevice = () =>
  "ontouchstart" in window || navigator.maxTouchPoints > 0 || window.matchMedia("(pointer: coarse)").matches;

const SENS_KEY = "gta-salta-sensibilidad";
const loadMouseSens = () => {
  const v = parseFloat(localStorage.getItem(SENS_KEY));
  return Number.isFinite(v) ? Math.min(3, Math.max(0.2, v)) : 1;
};
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const MOUSE_YAW = 0.0026; // radians per pixel at sensitivity 1
const MOUSE_PITCH = 0.0018;

class GameApp {
  constructor() {
    this.canvas = $("world");
    this.audio = new GameAudio();

    this.timeKey = "sunset";
    this.qualityKey = isTouchDevice() ? "medium" : "high";
    this.touchEnabled = isTouchDevice();

    this.keys = new Set();
    this.touchState = {
      steerLeft: false,
      steerRight: false,
      throttle: false,
      brake: false,
      handbrake: false,
      sprint: false,
      jump: false,
      joyX: 0,
      joyY: 0,
    };

    this.started = false;
    this.inCar = false;
    this.camMode = 0; // 0: chase, 1: far, 2: hood
    this.camOrbitYaw = 0;
    this.camOrbitPitch = 0.22;
    this.shake = 0;
    // On foot the camera has its own world yaw, so turning the character never drags the camera
    this.camYaw = 0;
    this.camTarget = null;
    this.lastMouseLook = -1e9;
    this.playerVel = { x: 0, z: 0 };
    this.mouseSens = loadMouseSens();
    this.autoQuality = { on: !/[?&](debug|noauto)\b/.test(location.search), t0: 0, frames: 0, acc: 0, until: 0 };

    this.missionState = "get_in_car"; // get_in_car | drive | free_roam | completed
    this.missionTimeLeft = 360;
    this.missionElapsed = 0;
    this.seenMilestones = new Set();

    this.player = { x: 0, y: 0, z: 0, vy: 0, yaw: 0, grounded: true, speed: 0 };

    this.bindMenuEvents();
  }

  bindMenuEvents() {
    document.querySelectorAll("[data-time]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.timeKey = btn.dataset.time;
        document.querySelectorAll("[data-time]").forEach((b) => b.classList.toggle("active", b === btn));
        if (this.started) this.applyTimeOfDay(this.timeKey);
      });
    });

    document.querySelectorAll("[data-quality]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.qualityKey = btn.dataset.quality;
        document.querySelectorAll("[data-quality]").forEach((b) => b.classList.toggle("active", b === btn));
        if (this.started) this.applyQuality(this.qualityKey);
      });
    });

    // Highlight default quality chip
    document.querySelectorAll("[data-quality]").forEach((b) => {
      b.classList.toggle("active", b.dataset.quality === this.qualityKey);
    });

    $("btn-start").addEventListener("click", () => this.startGame());
  }

  async startGame() {
    if (this.started) return;
    this.audio.init();
    $("title-screen").classList.add("fade-out");
    $("loading-overlay").hidden = false;
    $("loading-text").textContent = "Cargando mapa real de Salta Capital (OSRM + OSM)...";

    try {
      const resp = await fetch("./data/salta_world.json");
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      this.worldData = await resp.json();

      $("loading-text").textContent = "Construyendo 7.986 edificios y el Peugeot 207...";
      await new Promise((r) => setTimeout(r, 40));

      this.initThree();
      this.bindGameplayEvents();
      this.applyTimeOfDay(this.timeKey);
      this.applyQuality(this.qualityKey);
      this.syncTouchVisibility();
      this.resetMission();

      this.started = true;
      $("loading-overlay").hidden = true;
      $("title-screen").hidden = true;
      $("hud").hidden = false;
      this.showToast("Salís de Los Azahares 69 · Subite al Peugeot 207 [F]", 4200);

      this.lastTime = performance.now();
      requestAnimationFrame((t) => this.loop(t));
    } catch (err) {
      $("loading-text").textContent = "Error al cargar el mundo: " + err.message;
      console.error(err);
    }
  }

  initThree() {
    const q = QUALITY_SETTINGS[this.qualityKey];
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: this.qualityKey !== "low",
      powerPreference: "high-performance",
    });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(q.pixelRatio);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.enabled = q.shadows;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(0xc26a62, 280, 1750);

    this.camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.25, 3200);
    this.sky = createSkySystem(this.scene);

    // Lights
    this.hemiLight = new THREE.HemisphereLight(0xd97d9d, 0x2c2330, 0.8);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xffa663, 2.3);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(q.shadowSize, q.shadowSize);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 520;
    this.setShadowExtent(q.shadowExtent);
    this.sunLight.shadow.bias = -0.0004;
    this.sunLight.shadow.normalBias = 0.06;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Photorealistic PBR Textures + Sobel Normal Maps + Reflections
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.textures = loadSaltaTextures(maxAniso);

    // World
    this.world = buildSaltaWorld(this.scene, this.worldData, this.textures);

    // Hero Car: Sculpted Black Peugeot 207 Compact
    this.peugeot = createPeugeot207(this.textures.plate);
    this.scene.add(this.peugeot.group);

    this.carPhys = new VehiclePhysics(
      this.world.spawnCarPos.x,
      this.world.spawnCarPos.z,
      this.world.spawnCarPos.yaw,
      this.world.getHeightAt,
      this.world.resolveBuildingCollision
    );

    // Player Character
    this.character = createPlayerCharacter();
    this.scene.add(this.character.group);
    // Realistic body + walk cycle stream in after start; the simple figure stays until then.
    this.character.loadRealistic().catch((err) => console.warn("Personaje realista no cargó:", err));
    this.loadRealTrees();
    loadMonuments(this.scene, this.world.monumentSites, this.world.getHeightAt, this.textures).catch((e) =>
      console.warn("monumentos no cargaron", e)
    );

    // Traffic & Minimap
    this.traffic = new TrafficManager(this.scene, this.world, this.textures.contactShadow, {
      camera: this.camera,
      centro: this.worldData.anchors?.centro,
      quality: this.qualityKey,
    });
    this.minimap = new Minimap($("minimap-canvas"), this.worldData);

    // Pooled tire drift smoke
    this.smokePool = [];
    const smokeGeo = new THREE.SphereGeometry(0.45, 7, 5);
    const smokeMat = new THREE.MeshBasicMaterial({ color: 0xc9cdd4, transparent: true, opacity: 0.45 });
    for (let i = 0; i < 28; i++) {
      const m = new THREE.Mesh(smokeGeo, smokeMat);
      m.visible = false;
      this.scene.add(m);
      this.smokePool.push({ mesh: m, life: 0, maxLife: 0.65, vx: 0, vy: 0, vz: 0 });
    }
    this.smokeIdx = 0;

    this.envMaps = {};

    // Post-processing: ambient occlusion, bloom, tone mapping and colour grade
    this.postfx = new PostFX(this.renderer, this.scene, this.camera);
  }

  setShadowExtent(d) {
    const cam = this.sunLight.shadow.camera;
    cam.left = -d;
    cam.right = d;
    cam.top = d;
    cam.bottom = -d;
    cam.updateProjectionMatrix();
    this.shadowExtent = d;
  }

  // Swap in the Poly Haven HDRI for this time of day once it has loaded.
  applyHdri(key) {
    const p = TIME_PRESETS[key] || TIME_PRESETS.sunset;
    const lighting = HDRI_LIGHTING[key] || HDRI_LIGHTING.sunset;
    loadHdriEnvironment(this.renderer, key)
      .then(({ texture, sunAzimuth }) => {
        if (this.timeKey !== key) return;
        this.scene.environment = texture;
        this.scene.environmentIntensity = lighting.envIntensity;
        // Rotate the HDRI so its sun lines up with the game's sun direction.
        const targetAzimuth = Math.atan2(p.sunPos[2], p.sunPos[0]);
        this.scene.environmentRotation.set(0, targetAzimuth - sunAzimuth, 0);
        this.hemiLight.intensity = p.hemiInt * lighting.hemiScale;
      })
      .catch((err) => console.warn("HDRI no disponible, sigo con el cielo pintado:", err));
  }

  updateSunShadow(px, py, pz) {
    if (!this._sunBasis) {
      this._sunBasis = { f: new THREE.Vector3(), r: new THREE.Vector3(), u: new THREE.Vector3(), c: new THREE.Vector3() };
    }
    const { f, r, u, c } = this._sunBasis;
    f.copy(this.sunOffset).negate().normalize();
    r.crossVectors(f, THREE.Object3D.DEFAULT_UP);
    if (r.lengthSq() < 1e-6) r.set(1, 0, 0);
    r.normalize();
    u.crossVectors(r, f).normalize();

    const texel = (this.shadowExtent * 2) / this.sunLight.shadow.mapSize.x;
    c.set(px, py, pz);
    const cr = c.dot(r);
    const cu = c.dot(u);
    c.addScaledVector(r, Math.round(cr / texel) * texel - cr);
    c.addScaledVector(u, Math.round(cu / texel) * texel - cu);

    this.sunLight.position.copy(c).add(this.sunOffset);
    this.sunLight.target.position.copy(c);
    this.sunLight.target.updateMatrixWorld();
  }

  applyTimeOfDay(key) {
    this.timeKey = key;
    const p = TIME_PRESETS[key] || TIME_PRESETS.sunset;
    this.scene.background = new THREE.Color(p.sky);
    this.scene.fog.color.setHex(p.sky);
    this.scene.fog.near = p.fogNear;
    this.scene.fog.far = p.fogFar;

    this.hemiLight.color.setHex(p.hemiSky);
    this.hemiLight.groundColor.setHex(p.hemiGround);
    this.hemiLight.intensity = p.hemiInt;
    this.sunLight.color.setHex(p.sunColor);
    this.sunLight.intensity = p.sunInt;
    this.sunOffset = new THREE.Vector3(...p.sunPos);
    this.renderer.toneMappingExposure = p.exposure;

    if (!this.envMaps[key]) {
      this.envMaps[key] = createEnvMap(this.renderer, key);
    }
    this.scene.environment = this.envMaps[key];
    this.scene.environmentIntensity = 1.0;
    this.scene.environmentRotation.set(0, 0, 0);
    this.applyHdri(key);
    this.postfx.applyGrade(key);
    this.sky.applyPreset(key, p.sunPos);
    this.world.setNightFactor(p.nightFactor);
    this.peugeot.setLights(p.lightsOn);
    this.traffic?.fleet?.setNight(!!p.lightsOn);

    // Sync HUD time pill if open
    document.querySelectorAll("[data-hud-time]").forEach((b) => {
      b.classList.toggle("active", b.dataset.hudTime === key);
    });
  }

  // Swap the blob trees for real ones (trunks, branches, leaf cards) once their files arrive.
  async loadRealTrees() {
    const data = this.world.trees;
    if (!data || !data.positions.length) return;
    const list = data.positions.slice();
    // The signature lapacho in front of Los Azahares joins the set as a real tree too.
    const [heroTrunk] = data.heroMeshes;
    if (heroTrunk) {
      heroTrunk.updateWorldMatrix(true, false);
      const p = heroTrunk.getWorldPosition(new THREE.Vector3());
      list.push({ x: p.x, y: p.y - 1.75, z: p.z, kind: "lapacho_pink", scale: 1.15 });
    }
    try {
      this.trees = await loadTrees({
        renderer: this.renderer,
        scene: this.scene,
        trees: list,
        quality: this.qualityKey,
      });
      for (const m of data.blobMeshes) {
        this.scene.remove(m);
        m.dispose?.();
      }
      for (const m of data.heroMeshes) m.visible = false;
      const pos = this.inCar ? this.carPhys : this.player;
      this.trees.update(0, pos.x, pos.z);
    } catch (err) {
      console.warn("Árboles nuevos no cargaron, quedan los simples:", err);
    }
  }

  applyQuality(key) {
    this.qualityKey = key;
    this.trees?.setQuality(key);
    const q = QUALITY_SETTINGS[key] || QUALITY_SETTINGS.medium;
    this.renderer.setPixelRatio(q.pixelRatio);
    this.renderer.shadowMap.enabled = q.shadows;
    this.sunLight.castShadow = q.shadows;
    if (this.sunLight.shadow.mapSize.x !== q.shadowSize) {
      this.sunLight.shadow.mapSize.set(q.shadowSize, q.shadowSize);
      if (this.sunLight.shadow.map) {
        this.sunLight.shadow.map.dispose();
        this.sunLight.shadow.map = null;
      }
    }
    this.setShadowExtent(q.shadowExtent);
    this.postfx.build(key);
    this.camera.far = Math.max(3200, q.far);
    this.camera.updateProjectionMatrix();
    this.world?.setDetailDistance?.(q.detail);
    this.traffic?.setQuality?.(key, q.detail);

    document.querySelectorAll("[data-hud-quality]").forEach((b) => {
      b.classList.toggle("active", b.dataset.hudQuality === key);
    });
  }

  syncTouchVisibility() {
    $("touch-controls").hidden = !this.touchEnabled;
    $("touch-drive").hidden = !this.inCar;
    $("touch-foot").hidden = this.inCar;
    $("desktop-hints").hidden = this.touchEnabled;
  }

  resetMission() {
    const sp = this.world.spawnCarPos;
    const pp = this.world.spawnPlayerPos;
    this.carPhys.resetPose(sp.x, sp.z, sp.yaw);
    this.carPhys.health = 100;
    this.carPhys.maxSpeedReached = 0;

    this.player.x = pp.x;
    this.player.z = pp.z;
    this.player.y = this.world.getHeightAt(pp.x, pp.z);
    this.player.vy = 0;
    this.player.yaw = pp.yaw;
    this.player.grounded = true;

    this.inCar = false;
    this.peugeot.setDriverVisible(false);
    this.character.group.visible = true;

    this.missionState = "get_in_car";
    this.missionTimeLeft = 360;
    this.missionElapsed = 0;
    this.seenMilestones.clear();
    $("mission-modal").hidden = true;
    this.camOrbitYaw = 0;
    this.camYaw = this.player.yaw;
    this.camTarget = null;
    this.playerVel.x = this.playerVel.z = 0;
    this.syncTouchVisibility();
  }

  toggleVehicle() {
    this.audio.init();
    if (this.inCar) {
      // Exit Peugeot 207 on driver side (left)
      const leftX = -Math.cos(this.carPhys.yaw);
      const leftZ = Math.sin(this.carPhys.yaw);
      const exitX = this.carPhys.x + leftX * 2.1;
      const exitZ = this.carPhys.z + leftZ * 2.1;
      const resolved = this.world.resolveBuildingCollision(exitX, exitZ, 0.5);

      this.player.x = resolved.x;
      this.player.z = resolved.z;
      this.player.y = this.world.getHeightAt(resolved.x, resolved.z);
      this.player.vy = 0;
      this.player.yaw = this.carPhys.yaw;
      this.camYaw = this.carPhys.yaw + this.camOrbitYaw;
      this.camTarget = null;
      this.playerVel.x = this.playerVel.z = 0;
      this.inCar = false;
      this.peugeot.setDriverVisible(false);
      this.character.group.visible = true;
      this.audio.playDoor();
    } else {
      const dist = Math.hypot(this.player.x - this.carPhys.x, this.player.z - this.carPhys.z);
      if (dist <= 5.8) {
        this.inCar = true;
        this.peugeot.setDriverVisible(true);
        this.character.group.visible = false;
        this.camOrbitYaw = wrapAngle(this.camYaw - this.carPhys.yaw);
        this.audio.playDoor();
        if (this.missionState === "get_in_car") {
          this.missionState = "drive";
          this.showToast("¡En marcha! Seguí la ruta GPS violeta hasta Cosalta", 3800);
        }
      } else {
        this.showToast("Acercate al Peugeot 207 negro (punto celeste en el mapa)", 2500);
      }
    }
    this.syncTouchVisibility();
  }

  teleportTo(landmarkKey) {
    const lm = this.world.landmarks[landmarkKey];
    if (!lm) return;
    if (!this.inCar) {
      this.inCar = true;
      this.peugeot.setDriverVisible(true);
      this.character.group.visible = false;
      if (this.missionState === "get_in_car") this.missionState = "drive";
      this.syncTouchVisibility();
    }
    this.carPhys.resetPose(lm.x, lm.z, lm.yaw);
    this.camOrbitYaw = 0;
    const labels = {
      home: "Los Azahares 69 · Tres Cerritos",
      guemes: "Monumento al Gral. Güemes",
      centro: "Centro de Salta Capital",
      cosalta: "Acceso Cosalta · Los Lanceros 1450",
    };
    this.showToast("Zona: " + (labels[landmarkKey] || landmarkKey), 3000);
    $("quick-drawer").hidden = true;
  }

  unstuckCar() {
    const px = this.inCar ? this.carPhys.x : this.player.x;
    const pz = this.inCar ? this.carPhys.z : this.player.z;
    const st = this.world.getStreetInfoAt(px, pz);
    if (this.inCar) {
      this.carPhys.resetPose(st.x, st.z, st.yaw);
      this.showToast("Peugeot 207 reubicado en " + st.name, 2200);
    } else {
      this.player.x = st.x;
      this.player.z = st.z;
      this.player.y = this.world.getHeightAt(st.x, st.z);
    }
  }

  showToast(text, duration = 3000) {
    const el = $("toast-banner");
    el.textContent = text;
    el.classList.add("show");
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => el.classList.remove("show"), duration);
  }

  bindGameplayEvents() {
    window.addEventListener("resize", () => {
      if (!this.renderer) return;
      this.renderer.setSize(window.innerWidth, window.innerHeight);
      this.postfx.setSize(window.innerWidth, window.innerHeight);
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
    });

    const GAME_KEYS = new Set(["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Enter"]);
    window.addEventListener("keydown", (e) => {
      if (!this.started) return;
      if (e.target instanceof HTMLInputElement) return;
      const code = e.code;
      // A HUD button clicked earlier keeps focus; Space/Enter would press it again
      if (document.activeElement instanceof HTMLButtonElement) document.activeElement.blur();
      if (GAME_KEYS.has(code)) e.preventDefault();
      this.keys.add(code);
      if (e.repeat) return; // holding F/C/L/T/Q must not toggle again and again

      if (code === "KeyF") this.toggleVehicle();
      else if (code === "KeyC") {
        this.camMode = (this.camMode + 1) % 3;
        const names = ["Cámara Persecución", "Cámara Lejana", "Cámara Capot"];
        this.showToast(names[this.camMode], 1500);
      } else if (code === "KeyL") {
        const on = !this.peugeot.getLights();
        this.peugeot.setLights(on);
        this.showToast(on ? "Luces encendidas" : "Luces apagadas", 1400);
      } else if (code === "KeyH") {
        this.audio.playHorn();
      } else if (code === "KeyQ") {
        const st = this.audio.cycleRadio();
        $("radio-label").textContent = st;
        this.showToast("Radio: " + st, 1800);
      } else if (code === "KeyT") {
        const order = ["sunset", "morning", "noon", "night"];
        const next = order[(order.indexOf(this.timeKey) + 1) % order.length];
        this.applyTimeOfDay(next);
        this.showToast("Horario: " + TIME_PRESETS[next].label, 1600);
      } else if (code === "KeyR") {
        this.unstuckCar();
      }
    });

    window.addEventListener("keyup", (e) => {
      this.keys.delete(e.code);
    });
    // Keys released while the window had no focus never send keyup: forget them
    const clearKeys = () => this.keys.clear();
    window.addEventListener("blur", clearKeys);
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) clearKeys();
    });

    // Mouse look: click the game to capture the mouse (Esc frees it); dragging still works
    const look = (dx, dy) => {
      dx = Math.max(-250, Math.min(250, dx));
      dy = Math.max(-250, Math.min(250, dy));
      const k = this.mouseSens;
      if (this.inCar) this.camOrbitYaw -= dx * MOUSE_YAW * k;
      else this.camYaw -= dx * MOUSE_YAW * k;
      this.camOrbitPitch = Math.max(0.04, Math.min(0.85, this.camOrbitPitch + dy * MOUSE_PITCH * k));
      this.lastMouseLook = performance.now();
    };
    const locked = () => document.pointerLockElement === this.canvas;
    let dragging = false;
    let dragPid = null;
    let lastX = 0;
    let lastY = 0;
    this.canvas.addEventListener("pointerdown", (e) => {
      if (!this.started) return;
      this.audio.init();
      if (e.pointerType === "mouse" && !locked() && this.canvas.requestPointerLock) {
        try {
          const p = this.canvas.requestPointerLock({ unadjustedMovement: true });
          if (p && p.catch) p.catch(() => this.canvas.requestPointerLock()?.catch?.(() => {}));
        } catch {
          /* drag fallback below */
        }
      }
      dragging = true;
      dragPid = e.pointerId;
      lastX = e.clientX;
      lastY = e.clientY;
    });
    window.addEventListener("pointermove", (e) => {
      if (locked()) {
        look(e.movementX, e.movementY);
        return;
      }
      if (!dragging || e.pointerId !== dragPid) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      look(dx, dy);
    });
    const endDrag = (e) => {
      if (e.pointerId === dragPid) dragging = false;
    };
    window.addEventListener("pointerup", endDrag);
    window.addEventListener("pointercancel", endDrag);
    let lockHintShown = false;
    document.addEventListener("pointerlockchange", () => {
      if (locked() && !lockHintShown) {
        lockHintShown = true;
        this.showToast("Mové el mouse para mirar · Esc para soltarlo", 2600);
      }
    });

    // Mouse sensitivity slider (saved in this browser)
    const sens = $("sens-range");
    if (sens) {
      const label = $("sens-value");
      sens.value = String(this.mouseSens);
      label.textContent = this.mouseSens.toFixed(1);
      sens.addEventListener("input", () => {
        this.mouseSens = parseFloat(sens.value);
        label.textContent = this.mouseSens.toFixed(1);
        localStorage.setItem(SENS_KEY, String(this.mouseSens));
      });
      sens.addEventListener("change", () => sens.blur());
    }

    // HUD Buttons
    $("btn-menu-toggle").addEventListener("click", () => {
      $("quick-drawer").hidden = !$("quick-drawer").hidden;
    });
    $("btn-mute").addEventListener("click", () => {
      const m = !this.audio.muted;
      this.audio.setMuted(m);
      $("btn-mute").textContent = m ? "🔇" : "🔊";
    });
    $("btn-radio").addEventListener("click", () => {
      const st = this.audio.cycleRadio();
      $("radio-label").textContent = st;
      this.showToast("Radio: " + st, 1800);
    });

    // Quick drawer controls
    document.querySelectorAll("[data-tp]").forEach((btn) => {
      btn.addEventListener("click", () => this.teleportTo(btn.dataset.tp));
    });
    document.querySelectorAll("[data-hud-time]").forEach((btn) => {
      btn.addEventListener("click", () => this.applyTimeOfDay(btn.dataset.hudTime));
    });
    document.querySelectorAll("[data-hud-quality]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.autoQuality.on = false;
        this.applyQuality(btn.dataset.hudQuality);
      });
    });
    $("btn-toggle-touch").addEventListener("click", () => {
      this.touchEnabled = !this.touchEnabled;
      this.syncTouchVisibility();
    });
    $("btn-restart").addEventListener("click", () => {
      $("quick-drawer").hidden = true;
      this.resetMission();
    });

    // Mission complete modal buttons
    $("btn-free-roam").addEventListener("click", () => {
      this.missionState = "free_roam";
      $("mission-modal").hidden = true;
      this.showToast("Modo Libre activado en Salta Capital", 3000);
    });
    $("btn-replay-mission").addEventListener("click", () => this.resetMission());

    // Multi-touch buttons
    const bindHoldBtn = (id, prop) => {
      const el = $(id);
      const activePids = new Set();
      el.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.audio.init();
        activePids.add(e.pointerId);
        el.setPointerCapture(e.pointerId);
        el.classList.add("pressed");
        this.touchState[prop] = true;
      });
      const release = (e) => {
        activePids.delete(e.pointerId);
        if (activePids.size === 0) {
          el.classList.remove("pressed");
          this.touchState[prop] = false;
        }
      };
      el.addEventListener("pointerup", release);
      el.addEventListener("pointercancel", release);
    };

    bindHoldBtn("t-left", "steerLeft");
    bindHoldBtn("t-right", "steerRight");
    bindHoldBtn("t-gas", "throttle");
    bindHoldBtn("t-brake", "brake");
    bindHoldBtn("t-drift", "handbrake");
    bindHoldBtn("t-sprint", "sprint");
    bindHoldBtn("t-jump", "jump");

    $("t-exit").addEventListener("click", () => this.toggleVehicle());
    $("t-enter").addEventListener("click", () => this.toggleVehicle());
    $("t-cam").addEventListener("click", () => {
      this.camMode = (this.camMode + 1) % 3;
    });
    $("t-horn").addEventListener("click", () => this.audio.playHorn());
    $("t-lights").addEventListener("click", () => this.peugeot.setLights(!this.peugeot.getLights()));

    // Virtual joystick for on-foot touch
    const joyBase = $("foot-joy");
    const joyKnob = $("foot-joy-knob");
    let joyPid = null;
    const updateJoy = (clientX, clientY) => {
      const rect = joyBase.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.5;
      const maxR = rect.width * 0.36;
      let dx = clientX - cx;
      let dy = clientY - cy;
      const len = Math.hypot(dx, dy);
      if (len > maxR) {
        dx = (dx / len) * maxR;
        dy = (dy / len) * maxR;
      }
      joyKnob.style.transform = `translate(${dx}px, ${dy}px)`;
      this.touchState.joyX = dx / maxR;
      this.touchState.joyY = dy / maxR;
    };
    joyBase.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      joyPid = e.pointerId;
      joyBase.setPointerCapture(e.pointerId);
      updateJoy(e.clientX, e.clientY);
    });
    joyBase.addEventListener("pointermove", (e) => {
      if (e.pointerId === joyPid) updateJoy(e.clientX, e.clientY);
    });
    const resetJoy = (e) => {
      if (e.pointerId === joyPid) {
        joyPid = null;
        joyKnob.style.transform = "translate(0px, 0px)";
        this.touchState.joyX = 0;
        this.touchState.joyY = 0;
      }
    };
    joyBase.addEventListener("pointerup", resetJoy);
    joyBase.addEventListener("pointercancel", resetJoy);
  }

  spawnSmoke(x, y, z) {
    const p = this.smokePool[this.smokeIdx++ % this.smokePool.length];
    p.mesh.position.set(x, y + 0.18, z);
    p.mesh.scale.setScalar(0.5);
    p.mesh.visible = true;
    p.life = p.maxLife;
    p.vx = (Math.random() - 0.5) * 1.4;
    p.vy = 0.8 + Math.random() * 0.8;
    p.vz = (Math.random() - 0.5) * 1.4;
  }

  updateSmoke(dt) {
    for (const p of this.smokePool) {
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.mesh.visible = false;
        continue;
      }
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      const t = 1 - p.life / p.maxLife;
      p.mesh.scale.setScalar(0.5 + t * 2.1);
    }
  }

  stepPlayerOnFoot(dt) {
    let mx = this.touchState.joyX;
    let mz = this.touchState.joyY;
    if (this.keys.has("KeyW") || this.keys.has("ArrowUp")) mz -= 1;
    if (this.keys.has("KeyS") || this.keys.has("ArrowDown")) mz += 1;
    if (this.keys.has("KeyA") || this.keys.has("ArrowLeft")) mx -= 1;
    if (this.keys.has("KeyD") || this.keys.has("ArrowRight")) mx += 1;

    const inputLen = Math.hypot(mx, mz);
    const running = this.keys.has("ShiftLeft") || this.keys.has("ShiftRight") || this.touchState.sprint;
    const maxSpeed = running ? 8.6 : 4.5;

    // Directions are relative to the camera, which turns on its own (mouse), not with the character
    let wishX = 0;
    let wishZ = 0;
    if (inputLen > 0.1) {
      mx /= Math.max(1, inputLen);
      mz /= Math.max(1, inputLen);
      const sin = Math.sin(this.camYaw);
      const cos = Math.cos(this.camYaw);
      wishX = (mx * cos + mz * sin) * maxSpeed;
      wishZ = (-mx * sin + mz * cos) * maxSpeed;
    }
    // Ease speed in and out instead of starting and stopping dead
    const accel = 1 - Math.exp(-(inputLen > 0.1 ? 9 : 12) * dt);
    const v = this.playerVel;
    v.x += (wishX - v.x) * accel;
    v.z += (wishZ - v.z) * accel;
    this.player.x += v.x * dt;
    this.player.z += v.z * dt;
    const spd = Math.hypot(v.x, v.z);
    this.player.speed = spd;

    if (inputLen > 0.1) {
      const targetYaw = Math.atan2(-wishX, -wishZ);
      this.player.yaw += wrapAngle(targetYaw - this.player.yaw) * (1 - Math.exp(-11 * dt));
      // Walking forward with no mouse input lets the camera drift back behind the character
      const forwardness = Math.max(0, -mz);
      if (forwardness > 0 && performance.now() - this.lastMouseLook > 1500) {
        this.camYaw += wrapAngle(this.player.yaw - this.camYaw) * (1 - Math.exp(-1.6 * forwardness * dt));
      }
    }

    // Collide on foot with buildings and parked Peugeot 207
    const bCol = this.world.resolveBuildingCollision(this.player.x, this.player.z, 0.45);
    if (Math.abs(bCol.x - this.player.x) > 1e-4) v.x *= 0.5;
    if (Math.abs(bCol.z - this.player.z) > 1e-4) v.z *= 0.5;
    this.player.x = bCol.x;
    this.player.z = bCol.z;

    const dxCar = this.player.x - this.carPhys.x;
    const dzCar = this.player.z - this.carPhys.z;
    const distCar = Math.hypot(dxCar, dzCar);
    if (distCar < 1.65 && distCar > 0.01) {
      this.player.x = this.carPhys.x + (dxCar / distCar) * 1.65;
      this.player.z = this.carPhys.z + (dzCar / distCar) * 1.65;
    }

    // Jump & terrain gravity
    const groundY = (this.world.getWalkHeightAt || this.world.getHeightAt)(this.player.x, this.player.z);
    const wantsJump = this.keys.has("Space") || this.touchState.jump;
    if (this.player.grounded && wantsJump) {
      this.player.vy = 6.2;
      this.player.grounded = false;
    }
    this.player.vy -= 18.0 * dt;
    this.player.y += this.player.vy * dt;
    if (this.player.y <= groundY) {
      this.player.y = groundY;
      this.player.vy = 0;
      this.player.grounded = true;
    }

    this.character.group.position.set(this.player.x, this.player.y, this.player.z);
    this.character.group.rotation.y = this.player.yaw;
    this.character.update(dt, this.player.speed, this.player.grounded, running);

    // Highlight touch Enter button when close to car
    $("t-enter").classList.toggle("highlight", distCar <= 5.8);
  }

  stepVehicle(dt) {
    const input = {
      throttle:
        this.keys.has("KeyW") || this.keys.has("ArrowUp") || this.touchState.throttle ? 1 : 0,
      brake:
        this.keys.has("KeyS") || this.keys.has("ArrowDown") || this.touchState.brake ? 1 : 0,
      steer:
        (this.keys.has("KeyA") || this.keys.has("ArrowLeft") || this.touchState.steerLeft ? 1 : 0) -
        (this.keys.has("KeyD") || this.keys.has("ArrowRight") || this.touchState.steerRight ? 1 : 0),
      handbrake: this.keys.has("Space") || this.touchState.handbrake,
    };

    const res = this.carPhys.step(dt, input);
    if (res.impact > 4.5) {
      this.shake = Math.min(0.6, res.impact * 0.03);
      this.audio.playCrash(Math.min(1, res.impact / 20));
    }

    this.peugeot.setBraking(res.braking);
    this.peugeot.setReversing(res.reversing);

    if (this.carPhys.skidIntensity > 0.55 && Math.random() < 0.7) {
      const rearX = this.carPhys.x + Math.sin(this.carPhys.yaw) * 1.25;
      const rearZ = this.carPhys.z + Math.cos(this.carPhys.yaw) * 1.25;
      this.spawnSmoke(rearX, this.carPhys.y, rearZ);
    }

    // Recenter orbit gently while accelerating
    if (Math.abs(this.carPhys.speed) > 4) {
      this.camOrbitYaw *= Math.exp(-1.8 * dt);
    }

    this.audio.updateVehicle(true, this.carPhys.speed, input.throttle, this.carPhys.skidIntensity);
  }

  updateCamera(dt, px, py, pz, pyaw) {
    if (this.inCar && this.camMode === 2) {
      // Hood / Capot camera
      const fwdX = -Math.sin(pyaw);
      const fwdZ = -Math.cos(pyaw);
      this.camera.position.set(px + fwdX * 0.3, py + 1.48, pz + fwdZ * 0.3);
      this.camera.lookAt(px + fwdX * 22, py + 1.15 - this.carPhys.pitch * 6, pz + fwdZ * 22);
      return;
    }

    if (!this.inCar) {
      this.updateFootCamera(dt, px, py, pz);
      return;
    }

    const dist = this.inCar ? (this.camMode === 1 ? 11.2 : 7.2) : 4.5;
    const height = this.inCar ? (this.camMode === 1 ? 4.3 : 2.7) : 2.1;
    const camYaw = pyaw + this.camOrbitYaw;

    // Behind target (+Z local rotated by camYaw)
    const backX = Math.sin(camYaw);
    const backZ = Math.cos(camYaw);

    const desiredX = px + backX * dist;
    const desiredZ = pz + backZ * dist;
    const minGround = this.world.getHeightAt(desiredX, desiredZ) + 0.9;
    const desiredY = Math.max(minGround, py + height + (this.camOrbitPitch - 0.22) * 4.5);

    const lerpRate = Math.min(1, dt * 9.5);
    this.camera.position.x += (desiredX - this.camera.position.x) * lerpRate;
    this.camera.position.y += (desiredY - this.camera.position.y) * lerpRate;
    this.camera.position.z += (desiredZ - this.camera.position.z) * lerpRate;

    if (this.shake > 0.005) {
      this.camera.position.x += (Math.random() - 0.5) * this.shake;
      this.camera.position.y += (Math.random() - 0.5) * this.shake;
      this.shake *= Math.exp(-9 * dt);
    }

    const lookAhead = this.inCar ? 3.5 : 0.8;
    this.camera.lookAt(
      px - Math.sin(pyaw) * lookAhead,
      py + (this.inCar ? 1.05 : 1.35),
      pz - Math.cos(pyaw) * lookAhead
    );
  }

  // Third-person camera on foot: the mouse turns it directly (no lag), and only the point it
  // follows is smoothed, so walking looks fluid while aiming stays responsive.
  updateFootCamera(dt, px, py, pz) {
    let t = this.camTarget;
    if (!t || Math.hypot(px - t.x, pz - t.z) > 8) {
      t = this.camTarget = { x: px, y: py, z: pz, camY: null };
    }
    const a = 1 - Math.exp(-14 * dt);
    t.x += (px - t.x) * a;
    t.z += (pz - t.z) * a;
    t.y += (py - t.y) * (1 - Math.exp(-9 * dt));

    const dist = 4.6;
    const height = 2.0;
    const cx = t.x + Math.sin(this.camYaw) * dist;
    const cz = t.z + Math.cos(this.camYaw) * dist;
    const minGround = this.world.getHeightAt(cx, cz) + 0.9;
    const wantY = Math.max(minGround, t.y + height + (this.camOrbitPitch - 0.22) * 4.5);
    t.camY = t.camY == null ? wantY : t.camY + (wantY - t.camY) * (1 - Math.exp(-10 * dt));

    this.camera.position.set(cx, Math.max(minGround, t.camY), cz);
    if (this.shake > 0.005) {
      this.camera.position.x += (Math.random() - 0.5) * this.shake;
      this.camera.position.y += (Math.random() - 0.5) * this.shake;
      this.shake *= Math.exp(-9 * dt);
    }
    this.camera.lookAt(t.x, t.y + 1.35, t.z);
  }

  updateMissionAndHud(px, pz, stInfo, dt) {
    const tgt = this.world.missionTarget;
    const distM = Math.hypot(px - tgt.x, pz - tgt.z);

    if (this.missionState === "get_in_car" || this.missionState === "drive") {
      this.missionElapsed += dt;
      this.missionTimeLeft = Math.max(0, this.missionTimeLeft - dt);

      // Milestone toast notifications along real Salta corridor
      const sName = stInfo.name;
      if (sName.includes("Reyes Católicos") && !this.seenMilestones.has("reyes")) {
        this.seenMilestones.add("reyes");
        this.showToast("Bajando por Av. Reyes Católicos · Tres Cerritos", 3200);
      } else if (sName.includes("Bicentenario") && !this.seenMilestones.has("bicentenario")) {
        this.seenMilestones.add("bicentenario");
        this.showToast("Av. del Bicentenario · Monumento a Güemes a tu izquierda", 3400);
      } else if (sName.includes("Paraguay") && !this.seenMilestones.has("paraguay")) {
        this.seenMilestones.add("paraguay");
        this.showToast("Av. Paraguay · Recta final hacia Cosalta", 3200);
      } else if (sName.includes("Los Lanceros") && !this.seenMilestones.has("lanceros")) {
        this.seenMilestones.add("lanceros");
        this.showToast("¡Llegando! Estacioná en el marcador dorado de Cosalta", 3500);
      }

      if (distM <= tgt.radius) {
        this.missionState = "completed";
        this.carPhys.vx *= 0.2;
        this.carPhys.vz *= 0.2;
        this.audio.playMissionComplete();

        const mins = Math.floor(this.missionElapsed / 60);
        const secs = Math.floor(this.missionElapsed % 60);
        $("stat-time").textContent = `${mins}:${String(secs).padStart(2, "0")}`;
        $("stat-health").textContent = `${Math.round(this.carPhys.health)}%`;
        $("stat-speed").textContent = `${Math.round(this.carPhys.maxSpeedReached)} km/h`;
        $("mission-modal").hidden = false;
      }
    }

    // HUD text updates
    const minsLeft = Math.floor(this.missionTimeLeft / 60);
    const secsLeft = Math.floor(this.missionTimeLeft % 60);
    $("hud-timer").textContent = `${minsLeft}:${String(secsLeft).padStart(2, "0")}`;
    $("hud-dist").textContent = distM >= 1000 ? `${(distM / 1000).toFixed(2)} km` : `${Math.round(distM)} m`;
    $("hud-street").textContent = stInfo.name;

    if (this.missionState === "get_in_car") {
      $("hud-objective").textContent = "Subite al Peugeot 207 negro frente a Los Azahares 69";
    } else if (this.missionState === "drive") {
      $("hud-objective").textContent = "Manejá hasta Cosalta · Los Lanceros 1450";
    } else if (this.missionState === "completed") {
      $("hud-objective").textContent = "¡Llegaste a Cosalta!";
    } else {
      $("hud-objective").textContent = "Modo Libre · Salta Capital";
    }

    const kmh = this.inCar ? Math.round(Math.abs(this.carPhys.speed) * 3.6) : Math.round(this.player.speed * 3.6);
    $("hud-speed").textContent = String(kmh);
    $("hud-gear").textContent = !this.inCar
      ? "PIE"
      : this.carPhys.speed < -0.5
      ? "R"
      : kmh < 2
      ? "N"
      : String(Math.min(5, Math.max(1, Math.ceil(kmh / 28))));

    $("hud-health-fill").style.width = `${Math.round(this.carPhys.health)}%`;
  }

  // Watches the frame rate for the whole drive: steps quality down when the device can't keep up,
  // and back up (never above what the player picked) once it has been smooth for a while.
  watchFrameRate(rawDt, now) {
    const aq = this.autoQuality;
    if (!aq.on || document.hidden || rawDt > 0.5) return;
    if (!aq.max) {
      aq.max = this.qualityKey;
      aq.t0 = now + 4000; // skip shader warm-up
      aq.upAfter = now + 60000;
      aq.smooth = 0;
      return;
    }
    if (now < aq.t0) return;
    aq.frames++;
    aq.acc += rawDt;
    if (aq.acc < 5) return;
    const fps = aq.frames / aq.acc;
    aq.frames = 0;
    aq.acc = 0;
    const order = ["low", "medium", "high"];
    const cur = order.indexOf(this.qualityKey);
    let next = null;
    if ((this.qualityKey === "high" && fps < 32) || (this.qualityKey === "medium" && fps < 26)) {
      next = order[cur - 1];
      aq.smooth = 0;
      // a drop soon after stepping up means that level is too much here: stop trying to go up
      if (aq.lastUp && now - aq.lastUp < 60000) aq.noUp = true;
      aq.upAfter = now + 90000;
    } else if (!aq.noUp && cur < order.indexOf(aq.max) && fps >= 55) {
      aq.smooth++;
      if (aq.smooth >= 3 && now > aq.upAfter) {
        next = order[cur + 1];
        aq.smooth = 0;
        aq.lastUp = now;
        aq.upAfter = now + 90000;
      }
    } else {
      aq.smooth = 0;
    }
    if (next) {
      const down = order.indexOf(next) < cur;
      this.applyQuality(next);
      document.querySelectorAll("[data-quality]").forEach((b) => b.classList.toggle("active", b.dataset.quality === next));
      const name = next === "high" ? "Alta" : next === "medium" ? "Media" : "Rápida";
      this.showToast(down ? `Bajé la calidad a ${name} para que vaya fluido (podés cambiarla en el menú)` : `Subí la calidad a ${name}, va fluido`, 3600);
      aq.t0 = now + 3000;
    }
  }

  loop(now) {
    const rawDt = (now - this.lastTime) / 1000;
    // Up to 0.1 s per frame so a slow PC doesn't play in slow motion; physics runs in small steps
    const dt = Math.min(0.1, Math.max(0.001, rawDt));
    this.lastTime = now;
    this.watchFrameRate(rawDt, now);

    const steps = Math.ceil(dt / 0.034);
    const sdt = dt / steps;
    for (let i = 0; i < steps; i++) {
      if (this.inCar) {
        this.stepVehicle(sdt);
      } else {
        // Gently settle parked car if coasting
        this.carPhys.step(sdt, { throttle: 0, brake: 0.4, steer: 0, handbrake: true });
        this.stepPlayerOnFoot(sdt);
      }
    }
    if (!this.inCar) this.audio.updateVehicle(false, 0, 0, 0);

    // Sync Peugeot 207 visual transform + wheels + suspension
    this.peugeot.group.position.set(this.carPhys.x, this.carPhys.y, this.carPhys.z);
    this.peugeot.group.rotation.y = this.carPhys.yaw;
    this.peugeot.updateVisuals(
      this.carPhys.steerAngle,
      this.carPhys.wheelSpin,
      this.carPhys.pitch,
      this.carPhys.roll
    );

    const px = this.inCar ? this.carPhys.x : this.player.x;
    const py = this.inCar ? this.carPhys.y : this.player.y;
    const pz = this.inCar ? this.carPhys.z : this.player.z;
    const pyaw = this.inCar ? this.carPhys.yaw : this.player.yaw;

    // Move shadow sun frustum with player, snapped to whole shadow-map texels
    // so building edges don't shimmer while driving.
    this.updateSunShadow(px, py, pz);

    // Dynamic speed-reactive FOV kick for GTA sense of speed
    const targetFov = this.inCar ? 60 + Math.min(13, Math.abs(this.carPhys.speed) * 0.34) : 60;
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 6);
      this.camera.updateProjectionMatrix();
    }

    // Update traffic, world animations (Teleférico, semáforos, Cosalta gate), sky & smoke
    this.traffic.update(dt, px, pz, this.carPhys, this.inCar, (impactSpd) => {
      this.shake = Math.min(0.65, impactSpd * 0.032);
      this.carPhys.health = Math.max(0, this.carPhys.health - Math.min(18, impactSpd * 0.65));
      this.audio.playCrash(Math.min(1, impactSpd / 18));
    });
    const tSec = now / 1000;
    this.world.update(tSec, px, pz);
    this.trees?.update(dt, px, pz);
    this.updateSmoke(dt);

    // Camera + Sky + Minimap + HUD
    this.updateCamera(dt, px, py, pz, pyaw);
    this.sky.update(tSec, this.camera.position);
    const stInfo = this.world.getStreetInfoAt(px, pz);
    this.updateMissionAndHud(px, pz, stInfo, dt);
    this.minimap.render(px, pz, pyaw, this.carPhys.x, this.carPhys.z, this.inCar, this.traffic.vehicles);

    this.postfx.render(dt);
    requestAnimationFrame((t) => this.loop(t));
  }
}

window.addEventListener("DOMContentLoaded", () => {
  const app = new GameApp();
  if (new URLSearchParams(location.search).has("debug")) window.__gta = app;
});
