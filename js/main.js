import * as THREE from "../vendor/three.module.min.js";
import "./shaderTweaks.js"; // before any material is compiled
import { loadSaltaTextures, createEnvMap, loadHdriEnvironment } from "./textures.js";
import { PostFX } from "./postfx.js";
import { createSkySystem } from "./sky.js";
import { createPeugeot207 } from "./peugeot207.js";
import { TouchControls } from "./touch.js";
import { createPlayerCharacter } from "./character.js";
import { createCrate } from "./cosalta.js";
import { buildSaltaWorld } from "./world.js";
import { decodeBuildings } from "./cityBuildings.js";
import { loadTrees } from "./trees.js";
import { VehiclePhysics } from "./vehiclePhysics.js";
import { TrafficManager } from "./traffic.js";
import { Menu, bindCover, fillHints } from "./menu.js";
import { shortName } from "./citymap.js";
import { iconSvg } from "./icons.js";
import { StreetSigns } from "./signs.js";
import { Minimap } from "./minimap.js";
import { GameAudio } from "./audio.js";
import { createRouter, RouteGuide } from "./gps.js";
import { WorldMarkers } from "./markers.js";
import { MISSIONS, TALLER, MissionManager, makeRide } from "./missions.js";
import { Online, OnlineMenu } from "./online.js";
import { Progress, UPGRADES, pesos, clock } from "./progress.js";

const degrees = (t) => `${t.toFixed(1).replace(".", ",")} °C`;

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
  window.matchMedia("(pointer: coarse)").matches ||
  // a laptop with a touch screen also has a mouse: that one plays with the keyboard
  (navigator.maxTouchPoints > 0 && !window.matchMedia("(any-pointer: fine)").matches);

const SENS_KEY = "gta-salta-sensibilidad";
const loadMouseSens = () => {
  const v = parseFloat(localStorage.getItem(SENS_KEY));
  return Number.isFinite(v) ? Math.min(3, Math.max(0.2, v)) : 1;
};
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const MOUSE_YAW = 0.0026; // radians per pixel at sensitivity 1
const MOUSE_PITCH = 0.0018;

const safeStorage = () => {
  try {
    return window.localStorage;
  } catch {
    return null; // storage blocked: the game still runs, without saving
  }
};
// Choices kept between visits: { quality, volume }
const SETTINGS_KEY = "gta-salta-ajustes";
const loadSettings = () => {
  try {
    return JSON.parse(safeStorage()?.getItem(SETTINGS_KEY)) || {};
  } catch {
    return {};
  }
};
const TIPS = [
  "Los carteles verdes de las avenidas te dicen para dónde queda cada lugar",
  "Cada esquina tiene su chapa azul con el nombre de la calle",
  "En el mapa podés marcar cualquier calle y el GPS te lleva",
  "Si chocás mucho, pasá por el taller de Reyes Católicos",
  "Llegar antes de tiempo paga más; los golpes del 207 se descuentan",
];

class GameApp {
  constructor() {
    this.canvas = $("world");
    this.audio = new GameAudio();

    this.timeKey = "sunset";
    this.settings = loadSettings();
    this.qualityKey = QUALITY_SETTINGS[this.settings.quality] ? this.settings.quality : isTouchDevice() ? "medium" : "high";
    if (typeof this.settings.volume === "number") this.audio.setVolume(this.settings.volume);
    this.touchEnabled = isTouchDevice();

    this.keys = new Set();
    this.touch = new TouchControls(() => this.audio?.init());
    this.touchState = this.touch.state;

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
    this.renderScale = { on: !/[?&](debug|noauto)\b/.test(location.search), k: 1, t0: 0, frames: 0, acc: 0, smooth: 0, wait: 4, lastUp: 0 };

    this.progress = new Progress(safeStorage());
    this.missions = null;
    this.freeRoam = false; // chosen on the cover: no mission starts or shows up unless asked for
    this.waypoint = null; // place marked on the GPS from the missions list
    this.paused = false;
    this.prompt = null;
    this.lastSave = 0;

    this.player = { x: 0, y: 0, z: 0, vy: 0, yaw: 0, grounded: true, speed: 0 };

    this.onlineMenu = new OnlineMenu();
    this.online = null; // set when playing with others

    this.bindMenuEvents();
  }

  bindMenuEvents() {
    this.showCover = bindCover();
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
        this.saveSettings({ quality: this.qualityKey });
        document.querySelectorAll("[data-quality]").forEach((b) => b.classList.toggle("active", b === btn));
        if (this.started) this.applyQuality(this.qualityKey);
      });
    });

    // Highlight default quality chip
    document.querySelectorAll("[data-quality]").forEach((b) => {
      b.classList.toggle("active", b.dataset.quality === this.qualityKey);
    });

    $("btn-start").addEventListener("click", () => this.startGame());
    $("btn-free").addEventListener("click", () => this.startGame(null, true));
    $("cover-online").addEventListener("submit", (e) => {
      e.preventDefault();
      this.startGame(this.onlineMenu.choice());
    });
    if (this.onlineMenu.invited) this.showCover("online");

    if (this.progress.exists) {
      const done = Object.keys(this.progress.data.done).length;
      $("start-label").textContent = "Continuar";
      $("save-info").textContent = `${pesos(this.progress.money)}, ${done} de ${MISSIONS.length} misiones`;
      const btn = $("btn-new-game");
      btn.hidden = false;
      btn.addEventListener("click", () => {
        if (!btn.dataset.sure) {
          btn.dataset.sure = "1";
          btn.lastElementChild.textContent = "¿Borrar la partida? Tocá otra vez";
          return;
        }
        this.progress.reset();
        this.startGame();
      });
    }
  }

  saveSettings(change) {
    Object.assign(this.settings, change);
    try {
      safeStorage()?.setItem(SETTINGS_KEY, JSON.stringify(this.settings));
    } catch {
      /* storage full or blocked */
    }
  }

  loadStep(text, percent) {
    $("loading-text").textContent = text;
    $("loading-bar").style.width = percent + "%";
  }

  // who: { name, room, color } to play with others
  async startGame(who = null, freeRoam = false) {
    if (this.started || this.starting) return;
    this.starting = true;
    this.freeRoam = freeRoam;
    this.audio.init();
    $("title-screen").classList.add("loading");
    $("loading-tip").textContent = TIPS[Math.floor(Math.random() * TIPS.length)];
    $("loading-overlay").hidden = false;
    this.loadStep("Abriendo el mapa de Salta", 12);

    try {
      // Google's buildings are optional: without them the streets get invented row houses
      const cityLoad = fetch("./data/edificios_google.bin")
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`HTTP ${r.status}`))))
        .then(decodeBuildings)
        .catch((e) => (console.warn("edificios de Google no cargaron", e), null));
      const resp = await fetch("./data/salta_world.json");
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      this.worldData = await resp.json();
      this.cityData = await cityLoad;

      // the signs are painted once: their letters have to be here first
      await Promise.race([
        Promise.all(["800 condensed 40px Archivo", "750 20px Archivo"].map((f) => document.fonts.load(f))).catch(() => {}),
        new Promise((r) => setTimeout(r, 4000)),
      ]);
      this.loadStep("Levantando más de 90.000 edificios", 34);
      await new Promise((r) => setTimeout(r, 80));

      await this.initThree();
      this.bindGameplayEvents();
      this.applyTimeOfDay(this.timeKey);
      this.applyQuality(this.qualityKey);
      this.syncTouchVisibility();
      this.beginPlay();
      await this.prepareGraphics();
      if (who) {
        // The first frames can freeze the page for many seconds while the graphics card
        // prepares, and the server hangs up on whoever takes 8 s to say hello: connect
        // once ten frames in a row have come out without a freeze.
        const begun = performance.now();
        let last = begun;
        let smooth = 0;
        const wait = () => {
          const now = performance.now();
          smooth = now - last < 700 ? smooth + 1 : 0;
          last = now;
          if (smooth < 10 && now - begun < 60000) requestAnimationFrame(wait);
          else this.online = new Online(this, this.onlineMenu.url, who);
        };
        requestAnimationFrame(wait);
      }

      this.started = true;
      $("loading-overlay").hidden = true;
      $("title-screen").hidden = true;
      $("hud").hidden = false;

      this.lastTime = performance.now();
      requestAnimationFrame((t) => this.loop(t));
    } catch (err) {
      this.starting = false;
      $("loading-text").textContent = "No se pudo abrir la ciudad. Revisá la conexión y recargá la página";
      $("loading-tip").textContent = err.message;
      console.error(err);
    }
  }

  // Everything the first frames need, done behind the loading screen: models and sky in
  // place, shaders compiled side by side by the graphics card, and one frame drawn.
  async prepareGraphics() {
    const pause = (ms) => new Promise((r) => setTimeout(r, ms));
    this.loadStep("Trayendo autos, árboles y gente", 74);
    const compile = () => {
      this.renderer.setRenderTarget(this.postfx.target); // the target is part of what gets compiled
      this.renderer.compile(this.scene, this.camera);
      this.renderer.setRenderTarget(null);
    };
    // The city starts compiling as soon as its sky is here, while the models download
    this.skyReady.then(compile);
    await Promise.race([Promise.allSettled([this.skyReady, ...this.loads, this.traffic.ready, this.traffic.people.ready]), pause(12000)]);
    if (!this.scene.environment) this.scene.environment = this.paintedSky(this.timeKey);

    this.loadStep("Preparando los gráficos. La primera vez tarda más", 80);
    await pause(30);
    const r = this.renderer;
    const parallel = r.extensions.has("KHR_parallel_shader_compile");
    const limit = performance.now() + 90000;
    // Twice: the first update makes some things (shop signs, far trees) that only show up
    // in the scene on the next one.
    for (const [from, to] of [[80, 96], [96, 99]]) {
      const { x, y, z, yaw } = this.inCar ? this.carPhys : this.player;
      this.traffic.update(0.016, x, z, this.carPhys, this.inCar, () => {});
      this.world.update(performance.now() / 1000, x, z);
      this.signs.update(x, z);
      this.trees?.update(0.016, x, z);
      this.updateSunShadow(x, y, z);
      this.updateCamera(0.016, x, y, z, yaw);
      this.updateMissionAndHud(x, z, this.world.getStreetInfoAt(x, z), 0, performance.now() / 1000);

      compile();
      const all = [...r.info.programs];
      while (parallel && performance.now() < limit) {
        const ready = all.filter((p) => p.isReady()).length;
        $("loading-bar").style.width = from + ((to - from) * ready) / all.length + "%";
        if (ready === all.length) break;
        await pause(60);
      }
      this.postfx.render(0.016);
      await pause(0);
    }
  }

  async initThree() {
    const q = QUALITY_SETTINGS[this.qualityKey];
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: false, // postfx.js smooths the edges: here it would be done (and paid for) twice
      powerPreference: "high-performance",
    });
    // Asking for the errors of each shader makes the page wait for it: with ?shaders only
    this.renderer.debug.checkShaderErrors = new URLSearchParams(location.search).has("shaders");
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(q.pixelRatio);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.enabled = q.shadows;
    this.renderer.shadowMap.type = THREE.PCFShadowMap; // the soft one is gone from three.js: it swaps it on the first frame and every shader compiles again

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

    // Breathe between the heavy steps, so the loading bar moves
    const step = (text, percent) => (this.loadStep(text, percent), new Promise((r) => setTimeout(r, 30)));

    // World
    this.world = await buildSaltaWorld(this.scene, this.worldData, this.textures, this.cityData, (percent) =>
      step("Levantando más de 90.000 edificios", percent)
    );
    this.cityData = null;

    await step("Estacionando el 207", 64);

    // Hero Car: Sculpted Black Peugeot 207 Compact
    this.peugeot = createPeugeot207(this.textures.plate);
    this.scene.add(this.peugeot.group);

    const rapier = new URLSearchParams(location.search).has("rapier") && (await import("./crashPhysics.js"));
    const sp = this.world.spawnCarPos;
    this.carPhys = rapier ? await rapier.RapierVehicle.create(sp.x, sp.z, sp.yaw, this.world) : new VehiclePhysics(
      this.world.spawnCarPos.x,
      this.world.spawnCarPos.z,
      this.world.spawnCarPos.yaw,
      this.world.getHeightAt,
      this.world.resolveBuildingCollision
    );

    // Player Character
    this.character = createPlayerCharacter();
    this.scene.add(this.character.group);
    this.crate = createCrate();
    this.character.group.add(this.crate);
    // Realistic body + walk cycle stream in after start; the simple figure stays until then.
    this.loads = [];
    this.loads.push(this.character.loadRealistic().catch((err) => console.warn("Personaje realista no cargó:", err)));
    this.loads.push(this.loadRealTrees());
    this.loads.push(this.world.plaza9.load().catch((e) => console.warn("Catedral y Cabildo no cargaron", e)));
    if (this.world.plaza) this.loads.push(this.world.plaza.load().catch((e) => console.warn("Plaza 9 de Julio no cargó", e)));
    this.loads.push(this.world.guemes.load().catch((e) => console.warn("Güemes no cargó", e)));
    this.loads.push(this.world.sanFrancisco.load().catch((e) => console.warn("San Francisco no cargó", e)));

    // Traffic & Minimap
    await step("Largando el tránsito", 68);
    this.traffic = new TrafficManager(this.scene, this.world, this.textures.contactShadow, {
      camera: this.camera,
      centro: this.worldData.anchors?.centro,
      quality: this.qualityKey,
    });
    await step("Colgando los carteles", 71);
    if (rapier) {
      this.carPhys.traffic = this.traffic;
      this.traffic.crash = this.carPhys;
      this.traffic.settleLoose = rapier.settleLoose;
    }
    this.signs = new StreetSigns({ scene: this.scene, renderer: this.renderer, world: this.world, graph: this.traffic.graph });
    this.minimap = new Minimap($("minimap-canvas"), this.worldData);

    // Missions, GPS and the markers on the street
    const router = createRouter(this.traffic.graph);
    this.guide = new RouteGuide(router);
    this.markers = new WorldMarkers(this.scene, this.world.getHeightAt);
    this.missions = new MissionManager({
      router,
      progress: this.progress,
      world: this.world,
      host: {
        toast: (t, ms) => this.showToast(t, ms),
        setTime: (key) => this.applyTimeOfDay(key),
        step: () => {
          this.audio.playStep();
          this.refreshNav();
        },
        result: (r) => this.showResult(r),
      },
    });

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
    return loadHdriEnvironment(this.renderer, key)
      .then(({ texture, sunAzimuth }) => {
        if (this.timeKey !== key) return;
        this.scene.environment = texture;
        this.scene.environmentIntensity = lighting.envIntensity;
        // Rotate the HDRI so its sun lines up with the game's sun direction.
        const targetAzimuth = Math.atan2(p.sunPos[2], p.sunPos[0]);
        this.scene.environmentRotation.set(0, targetAzimuth - sunAzimuth, 0);
        this.hemiLight.intensity = p.hemiInt * lighting.hemiScale;
      })
      .catch((err) => {
        console.warn("HDRI no disponible, uso el cielo pintado:", err);
        if (this.timeKey !== key) return;
        this.scene.environment = this.paintedSky(key);
        this.scene.environmentIntensity = 1.0;
        this.scene.environmentRotation.set(0, 0, 0);
      });
  }

  // Reflections drawn from the sky colours, for when the photo is missing
  paintedSky(key) {
    return (this.envMaps[key] ??= createEnvMap(this.renderer, key));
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

    // The previous sky stays until the new one arrives: a stand-in of another size would
    // make every shader compile again.
    this.skyReady = this.applyHdri(key);
    this.postfx.applyGrade(key);
    this.sky.applyPreset(key, p.sunPos);
    this.world.setNightFactor(p.nightFactor);
    this.signs.setNightFactor(p.nightFactor);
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
    // See-through things with two faces are drawn in one go: in two, three.js sets their
    // material up again twice per frame
    this.scene.traverse((o) => {
      if (o.isMesh) for (const m of [].concat(o.material)) if (m.transparent) m.forceSinglePass = true;
    });
    this.trees?.setQuality(key);
    const q = QUALITY_SETTINGS[key] || QUALITY_SETTINGS.medium;
    this.renderScale.k = 1;
    this.postfx.scale = 1;
    this.renderScale.t0 = performance.now() + 4000; // let shaders and tiles settle first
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
    this.touch.reset();
    $("touch-controls").hidden = !this.touchEnabled;
    $("touch-drive").hidden = !this.inCar;
    $("touch-foot").hidden = this.inCar;
    document.body.classList.toggle("touch", this.touchEnabled);
    $("cluster").hidden = !this.inCar;
    const hints = $("desktop-hints");
    hints.hidden = this.touchEnabled;
    if (this.touchEnabled) return;
    fillHints(this.inCar);
    hints.classList.remove("off");
    clearTimeout(this.hintTimer);
    this.hintTimer = setTimeout(() => hints.classList.add("off"), 12000);
  }

  // Puts the player on foot next to the 207 at Los Azahares 69
  goHome() {
    this.ride = null;
    const sp = this.world.spawnCarPos;
    const pp = this.world.spawnPlayerPos;
    this.carPhys.resetPose(sp.x, sp.z, sp.yaw);

    this.player.x = pp.x;
    this.player.z = pp.z;
    this.player.y = this.world.getHeightAt(pp.x, pp.z);
    this.player.vy = 0;
    this.player.yaw = pp.yaw;
    this.player.grounded = true;

    this.inCar = false;
    this.peugeot.setDriverVisible(false);
    this.character.group.visible = true;
    this.camOrbitYaw = 0;
    this.camYaw = this.player.yaw;
    this.camTarget = null;
    this.playerVel.x = this.playerVel.z = 0;
    this.syncTouchVisibility();
  }

  putInCar(x, z, yaw) {
    this.ride = null;
    this.inCar = true;
    this.peugeot.setDriverVisible(true);
    this.character.group.visible = false;
    this.carPhys.resetPose(x, z, yaw);
    this.camOrbitYaw = 0;
    this.syncTouchVisibility();
  }

  // New game: straight into the first mission. Saved game: where the 207 was left.
  beginPlay() {
    this.carPhys.tune = this.progress.tuning();
    this.carPhys.health = Math.max(1, this.progress.data.health);
    this.goHome();
    if (!this.freeRoam && !this.progress.isDone("cosalta")) {
      this.startMission(MISSIONS[0]);
      this.showToast("Salís de Los Azahares 69. El 207 está en la puerta", 4200);
      return;
    }
    const p = this.progress.data.pos;
    if (p) this.putInCar(p.x, p.z, p.yaw);
    this.refreshNav();
    this.showToast(
      this.freeRoam ? "Modo libre: la ciudad es tuya. En el mapa elegís a dónde ir" : "Buscá un marcador amarillo o elegí una misión en el menú",
      4800
    );
  }

  saveGame() {
    if (!this.missions) return;
    const d = this.progress.data;
    // Mid-mission the saved place and state stay as they were before it started
    if (!this.missions.active) {
      d.health = this.carPhys.health;
      d.pos = { x: this.carPhys.x, z: this.carPhys.z, yaw: this.carPhys.yaw };
    }
    this.progress.save();
  }

  startMission(def) {
    this.saveGame();
    this.waypoint = null;
    this.carPhys.maxSpeedReached = 0;
    const from = this.inCar ? this.carPhys : this.player;
    this.missions.start(def, { x: from.x, z: from.z }, this.carPhys.health);
    this.refreshNav();
  }

  // Again from its starting point
  retryMission(def) {
    if (def.start === "home") this.goHome();
    else {
      const s = this.missions.starts.get(def.id);
      this.putInCar(s.x, s.z, s.yaw);
    }
    this.startMission(def);
  }

  // What the GPS, the markers and the minimap pins point at
  refreshNav() {
    const mm = this.missions;
    const step = mm.step;
    const marks = [];
    this.pins = [];
    if (step) {
      const p = step.pos;
      this.guide.setTarget(p.x, p.z);
      marks.push({ x: p.x, z: p.z, radius: step.foot ? 2 : step.pass ? 8 : 4.8, color: 0xffc629, icon: step.foot ? "footprints" : step.pass ? "flag" : "star" });
      this.pins.push({ x: p.x, z: p.z, icon: "star", bg: "#ffc629", fg: "#1c1512", edge: true });
    } else {
      for (const m of mm.available()) {
        if (this.freeRoam || this.progress.isDone(m.id)) continue;
        const p = mm.starts.get(m.id);
        marks.push({ x: p.x, z: p.z, radius: 4, color: 0xffc629, icon: "flag" });
        this.pins.push({ x: p.x, z: p.z, icon: "flag", bg: "#ffc629", fg: "#1c1512", edge: true });
      }
      const w = this.waypoint;
      if (w) {
        this.guide.setTarget(w.x, w.z);
        if (!marks.some((k) => k.x === w.x && k.z === w.z)) {
          marks.push({ x: w.x, z: w.z, radius: 4, color: w.id ? 0xffc629 : 0x35e08a, icon: w.id ? "flag" : "map-pin" });
          this.pins.push({ x: w.x, z: w.z, icon: "map-pin", bg: "#35e08a", fg: "#1c1512", edge: true });
        }
      } else this.guide.clear();
    }
    const t = mm.taller;
    marks.push({ x: t.x, z: t.z, radius: 3.4, color: 0x3f7be0, height: 12, icon: "wrench" });
    this.pins.unshift({ x: t.x, z: t.z, icon: "wrench", bg: "#17479e", fg: "#fffaf0", edge: true });
    this.markers.set(marks);
  }

  // Standing on a marker offers what it does; E or a tap accepts it
  updatePrompt(px, pz) {
    let next = null;
    if (!this.missions.active && !this.paused) {
      const near = (p, r) => Math.hypot(px - p.x, pz - p.z) < r;
      const platform = !this.inCar && !this.ride && this.world.teleferico.platformAt(px, pz);
      if (this.ride) {
        if (!this.world.teleferico.platformAt(px, pz)) next = { key: "llegar", text: "Llegar ya", run: () => this.getOffCabin() };
      } else if (platform) {
        next = { key: platform, text: platform === "abajo" ? "Subir al cerro en el Teleférico" : "Bajar a la ciudad en el Teleférico", run: () => this.boardCabin(platform) };
      } else if (this.inCar && near(this.missions.taller, 6)) {
        next = { key: "taller", text: `Entrar al ${TALLER.name}`, run: () => this.openWorkshop() };
      } else {
        for (const m of this.missions.available()) {
          if ((this.freeRoam || this.progress.isDone(m.id)) && this.waypoint?.id !== m.id) continue;
          if (near(this.missions.starts.get(m.id), 7)) {
            next = { key: m.id, text: `Empezar «${m.title}»`, run: () => this.startMission(m) };
            break;
          }
        }
      }
    }
    if (next?.key === this.prompt?.key) return;
    this.prompt = next;
    const el = $("hud-prompt");
    el.hidden = !next;
    if (next) {
      el.innerHTML = this.touchEnabled ? "" : "<kbd>E</kbd>";
      el.append(next.text);
    }
  }

  usePrompt() {
    const p = this.prompt;
    if (!p) return;
    this.prompt = null;
    $("hud-prompt").hidden = true;
    p.run();
  }

  setPaused(on) {
    this.paused = on;
    this.keys.clear();
    this.touch.reset();
    if (on) {
      this.releaseMouse();
      this.audio.updateVehicle(false, 0, 0, 0);
      this.online?.togglePanel(false);
    }
  }

  // Letting the mouse go on purpose, not because the player pressed Esc
  releaseMouse() {
    if (!document.pointerLockElement) return;
    this.releasing = true;
    document.exitPointerLock();
  }

  setMouseSens(v) {
    this.mouseSens = v;
    try {
      safeStorage()?.setItem(SENS_KEY, String(v));
    } catch {
      /* storage blocked */
    }
  }

  // { id: mission or undefined, x, z, name }, or null
  setWaypoint(w) {
    this.waypoint = w;
    this.refreshNav();
  }

  openMenu(tab) {
    if (this.started && !this.paused) this.menu.open(tab);
  }

  openWorkshop() {
    this.setPaused(true);
    $("panel").hidden = false;
    this.renderWorkshop();
  }

  closePanel() {
    $("panel").hidden = true;
    this.setPaused(false);
  }

  renderWorkshop() {
    $("panel-title").textContent = TALLER.name;
    $("panel-money").textContent = pesos(this.progress.money);
    this.fillWorkshop(this.itemsIn($("panel-list")));
  }

  renderMissions() {
    const done = MISSIONS.filter((m) => this.progress.isDone(m.id)).length;
    $("mission-count").textContent = `${done} de ${MISSIONS.length} cumplidas`;
    this.fillMissions(this.itemsIn($("mission-list")));
  }

  // Empties the list and gives back a function that adds rows: { icon, title, desc, note, kind, btns: [[text, run, disabled]] }
  itemsIn(list) {
    list.replaceChildren();
    return ({ icon, title, desc, note, kind = "", btns = [] }) => {
      const row = document.createElement("div");
      row.className = "panel-item " + kind;
      const pic = document.createElement("i");
      pic.innerHTML = iconSvg(icon);
      row.append(pic);
      const info = document.createElement("div");
      for (const [tag, text] of [["h3", title], ["p", desc], ["small", note]]) {
        if (!text) continue;
        const el = document.createElement(tag);
        el.textContent = text;
        info.append(el);
      }
      row.append(info);
      const actions = document.createElement("div");
      actions.className = "item-actions";
      btns.forEach(([text, run, disabled], i) => {
        const b = document.createElement("button");
        b.className = i ? "btn" : "btn-main";
        b.textContent = text;
        b.disabled = !!disabled;
        b.addEventListener("click", run);
        actions.append(b);
      });
      row.append(actions);
      list.append(row);
    };
  }

  fillMissions(item) {
    const mm = this.missions;
    if (mm.active) {
      item({
        kind: "now",
        icon: "navigation",
        title: mm.active.def.title,
        desc: mm.step.text,
        note: "En curso",
        btns: [
          !mm.active.def.ride && ["Empezar de nuevo", () => {
            const def = mm.active.def;
            this.menu.close();
            this.retryMission(def);
          }],
          ["Abandonar", () => {
            mm.cancel();
            this.refreshNav();
            this.menu.close();
            this.showToast("Misión abandonada", 2400);
          }],
        ].filter(Boolean),
      });
    } else if (mm.ridesUnlocked) {
      item({
        title: "Remís libre",
        desc: "Viajes al azar por la ciudad. Pagan según la distancia.",
        icon: "car-front",
        note: `${this.progress.data.rides} viajes hechos`,
        btns: [["Trabajar", () => {
          this.menu.close();
          const p = this.inCar ? this.carPhys : this.player;
          this.startMission(makeRide(p.x, p.z));
        }]],
      });
    }
    for (const m of MISSIONS) {
      if (m === mm.active?.def) continue;
      const open = mm.isUnlocked(m);
      const rec = this.progress.data.done[m.id];
      const needs = (m.needs || [])
        .filter((id) => !this.progress.isDone(id))
        .map((id) => MISSIONS.find((x) => x.id === id).title);
      let note = `Paga ${pesos(m.pay)}`;
      if (!open) note = `Primero: ${needs.join(" y ")}`;
      else if (rec) note = `Tu mejor tiempo: ${clock(rec.best)}. Repetirla paga ${pesos(m.pay / 2)}`;
      item({
        kind: open ? (rec ? "done" : "") : "locked",
        icon: open ? (rec ? "check" : "flag") : "lock",
        title: m.title,
        desc: m.desc,
        note,
        btns: open && !mm.active
          ? [["Marcar en el GPS", () => {
              const s = mm.starts.get(m.id);
              this.setWaypoint({ id: m.id, x: s.x, z: s.z, name: m.title });
              this.menu.close();
              this.showToast(`GPS marcado: ${m.title}`, 2600);
            }]]
          : [],
      });
    }
  }

  fillWorkshop(item) {
    const pr = this.progress;
    const health = this.carPhys.health;
    const perPoint = pr.repairCost(99);
    const full = pr.repairCost(health);
    // With little money, fix as much as it pays for
    const points = Math.min(Math.ceil(100 - health), Math.floor(pr.money / perPoint));
    const cost = points * perPoint;
    const done = (text) => {
      this.carPhys.tune = pr.tuning();
      this.audio.playStep();
      this.saveGame();
      this.renderWorkshop();
      this.showToast(text, 2200);
    };
    let note = pesos(full);
    if (full === 0) note = "No tiene nada";
    else if (points > 0 && cost < full) note = `Completo sale ${pesos(full)}. Te alcanza para ${points} puntos`;
    item({
      title: "Chapa y mecánica",
      desc: `El 207 está al ${Math.round(health)}%`,
      icon: "wrench",
      note,
      btns: [[full === 0 ? "Impecable" : points > 0 ? `Arreglar por ${pesos(cost)}` : "No te alcanza", () => {
        pr.addMoney(-cost);
        this.carPhys.health = Math.min(100, health + points);
        done(`El 207 quedó al ${Math.round(this.carPhys.health)}%`);
      }, points <= 0]],
    });
    for (const [key, u] of Object.entries(UPGRADES)) {
      const price = pr.upgradePrice(key);
      item({
        title: u.name,
        desc: u.desc,
        note: `Nivel ${pr.data.upgrades[key]} de ${u.prices.length}`,
        icon: "plus",
        btns: [[price == null ? "Al máximo" : `Comprar por ${pesos(price)}`, () => {
          if (pr.buyUpgrade(key)) done(`${u.name}: instalado`);
        }, price == null || price > pr.money]],
      });
    }
  }

  showResult(r) {
    if (r.ok) {
      this.carPhys.vx *= 0.2;
      this.carPhys.vz *= 0.2;
    } else {
      // Failing gives back the car as it was when the mission started
      this.carPhys.health = Math.max(r.healthStart, 40);
    }
    this.refreshNav();
    this.saveGame();

    // Rides are endless work: pay and go on, without stopping the game
    if (r.def.ride) {
      if (r.ok) this.audio.playMissionComplete();
      this.showToast(r.ok ? `${r.def.end} Cobraste ${pesos(r.total)}` : `Perdiste el viaje: ${r.reason}`, 4600);
      return;
    }

    if (r.ok) this.audio.playMissionComplete();
    this.setPaused(true);
    this.resultDef = r.def;
    $("res-eyebrow").textContent = r.def.title;
    $("mission-modal").classList.toggle("failed", !r.ok);
    $("res-title").textContent = r.ok ? "Misión cumplida" : "Misión fallida";
    $("res-text").textContent = r.ok ? r.def.end : r.reason;
    $("res-stats").hidden = !r.ok;
    $("res-pay").hidden = !r.ok;
    if (r.ok) {
      const stat = (k, v) => `<div><small>${k}</small><b>${v}</b></div>`;
      $("res-stats").innerHTML =
        stat(r.record ? "Tiempo récord" : "Tiempo", clock(r.elapsed)) +
        stat("Estado del 207", `${Math.round(r.health)}%`) +
        (r.def.cold ? stat("Llegó a", degrees(r.temp)) : stat("Velocidad máxima", `${Math.round(r.topSpeed)} km/h`));
      const line = (k, v, cls = "") => `<div class="${cls}"><span>${k}</span><span>${v}</span></div>`;
      $("res-pay").innerHTML =
        line("Pago", pesos(r.base)) +
        (r.bonus ? line(r.def.cold ? "Por llegar frío" : "Por llegar antes", `+ ${pesos(r.bonus)}`) : "") +
        (r.fine ? line("Golpes del 207", `− ${pesos(r.fine)}`) : "") +
        line("Cobrás", pesos(r.total), "total") +
        (r.unlocked.length ? line("Se abre", r.unlocked.map((m) => m.title).join(", ")) : "");
    }
    $("btn-replay-mission").textContent = r.ok ? "Jugarla de nuevo" : "Reintentar";
    $("mission-modal").hidden = false;
  }

  closeResult() {
    $("mission-modal").hidden = true;
    this.setPaused(false);
  }

  // ---- Teleférico: the cabins never stop; the player goes in one and gets off at the other end ----
  boardCabin(from) {
    const tele = this.world.teleferico;
    const cabin = tele.cabins[tele.nextCabin(from, this.player.x, this.player.z)];
    if (!cabin) return;
    this.ride = { cabin, to: from === "abajo" ? "arriba" : "abajo", inside: false, dist: 5 };
    this.camYaw = tele.downhill;
    this.camOrbitPitch = 0.22;
    this.playerVel.x = this.playerVel.z = 0;
    this.audio.playDoor();
    $("t-enter").hidden = true;
    this.showToast(this.touchEnabled ? "Deslizá el dedo para mirar la ciudad" : "Mirá con el mouse. Con C mirás desde adentro", 4200);
  }

  getOffCabin() {
    const { to } = this.ride;
    const p = this.world.teleferico.landing[to];
    this.ride = null;
    Object.assign(this.player, { x: p.x, y: p.y, z: p.z, yaw: p.yaw, vy: 0, grounded: true, speed: 0 });
    this.camYaw = p.yaw;
    this.camTarget = null;
    this.character.group.visible = true;
    this.audio.playDoor();
    this.showToast(to === "arriba" ? "Cerro San Bernardo. El mirador está bajando la escalera" : "Parque San Martín", 4200);
  }

  stepRide(dt) {
    const { cabin, to } = this.ride;
    if (this.world.teleferico.arrived(cabin, to)) return this.getOffCabin();
    const p = this.player;
    p.x = cabin.x;
    p.y = cabin.y + 0.08;
    p.z = cabin.z;
    p.vy = p.speed = 0;
    p.grounded = true;
    p.yaw = this.camYaw;
    this.character.group.position.set(p.x, p.y, p.z);
    this.character.group.rotation.y = p.yaw;
    this.character.group.visible = !this.ride.inside;
    this.character.update(dt, 0, true, false);
  }

  updateRideCamera(dt, px, py, pz) {
    const r = this.ride;
    const sin = Math.sin(this.camYaw), cos = Math.cos(this.camYaw);
    if (r.inside) {
      this.camera.position.set(px, py + 1.55, pz);
      this.camera.lookAt(px - sin * 10, py + 1.55 - (this.camOrbitPitch - 0.1) * 11, pz - cos * 10);
      return;
    }
    // closer inside the halls, further out on the line
    r.dist += ((this.world.teleferico.platformAt(px, pz) ? 4.6 : 8) - r.dist) * (1 - Math.exp(-1.5 * dt));
    const cx = px + sin * r.dist, cz = pz + cos * r.dist;
    const cy = Math.max(this.world.getHeightAt(cx, cz) + 0.9, py + 2 + (this.camOrbitPitch - 0.16) * r.dist * 1.2);
    this.camera.position.set(cx, cy, cz);
    this.camera.lookAt(px, py + 1.3, pz);
  }

  // From high up the haze opens and more of the city is drawn
  updateLift() {
    const k = Math.max(0, Math.min(1, (this.camera.position.y - 70) / 110));
    const p = TIME_PRESETS[this.timeKey] || TIME_PRESETS.sunset;
    this.scene.fog.near = p.fogNear * (1 + k * 2.4);
    this.scene.fog.far = p.fogFar * (1 + k * 1.5);
    const step = Math.round(k * 4) / 4;
    if (step !== this.lift) this.world.setLift((this.lift = step));
  }

  toggleVehicle() {
    if (this.ride) return;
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
        const a = this.missions.active;
        if (a?.def.id === "cosalta" && !a.seen.has("en marcha")) {
          a.seen.add("en marcha");
          this.showToast("Seguí las flechas verdes del GPS hasta Cosalta", 3800);
        }
      } else {
        this.showToast("Acercate al 207: es el auto del mapa redondo", 2500);
      }
    }
    this.syncTouchVisibility();
  }

  teleportTo(landmarkKey) {
    const lm = this.world.landmarks[landmarkKey];
    if (!lm) return;
    if (this.missions.active) {
      this.showToast("En misión no hay viaje rápido: hay que manejar", 2600);
      return;
    }
    this.ride = null;
    if (!this.inCar) {
      this.inCar = true;
      this.peugeot.setDriverVisible(true);
      this.character.group.visible = false;
      this.syncTouchVisibility();
    }
    this.carPhys.resetPose(lm.x, lm.z, lm.yaw);
    this.camOrbitYaw = 0;
    const labels = {
      home: "Los Azahares 69, Tres Cerritos",
      guemes: "Monumento al Gral. Güemes",
      centro: "Centro de Salta Capital",
      sanfrancisco: "Iglesia San Francisco",
      catedral: "Catedral Basílica",
      cabildo: "Cabildo",
      plaza: "Plaza 9 de Julio",
      cosalta: "Cosalta, Los Lanceros 1450",
      teleferico: "Teleférico: bajate del auto y entrá a la estación",
      sanbernardo: "Cerro San Bernardo",
    };
    this.showToast(labels[landmarkKey] || landmarkKey, 3000);
    if (this.waypoint) this.refreshNav();
  }

  unstuckCar() {
    if (this.ride) return this.getOffCabin();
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

  honk() {
    this.audio.playHorn();
    if (this.inCar) this.online?.honk();
  }

  // Back to the front door; a mission that starts there starts again
  restart() {
    const def = this.missions.active?.def;
    if (def?.start === "home") this.retryMission(def);
    else {
      this.missions.cancel();
      this.goHome();
      this.refreshNav();
    }
  }

  // The 207 hit another car
  crash(speed) {
    this.shake = Math.min(0.65, speed * 0.032);
    this.carPhys.health = Math.max(0, this.carPhys.health - Math.min(18, speed * 0.65));
    this.audio.playCrash(Math.min(1, speed / 18));
  }

  showToast(text, duration = 3000) {
    const el = $("toast-banner");
    el.textContent = text;
    el.classList.add("show");
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => el.classList.remove("show"), duration);
  }

  bindGameplayEvents() {
    this.menu = new Menu(this);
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
      if (this.paused) {
        if (e.repeat) return;
        const same = { KeyM: "misiones", KeyN: "mapa", Escape: this.menu.tab }[code];
        if (this.menu.isOpen) {
          // the Esc that freed the mouse is the one that opened the menu
          if (same === this.menu.tab && performance.now() - this.menu.openedAt > 250) this.menu.close();
          else if (same) this.menu.show(same);
        } else if (code === "Escape" && !$("panel").hidden) this.closePanel();
        return;
      }
      this.keys.add(code);
      if (e.repeat) return; // holding F/C/L/T/Q must not toggle again and again

      if (code === "KeyF") this.toggleVehicle();
      else if (code === "KeyE") this.usePrompt();
      else if (code === "KeyM") this.openMenu("misiones");
      else if (code === "KeyN") this.openMenu("mapa");
      else if (code === "Escape") {
        if (!$("online-panel").hidden) this.online?.togglePanel(false);
        else this.openMenu();
      }
      else if (code === "KeyC" && this.ride) this.ride.inside = !this.ride.inside;
      else if (code === "KeyC") {
        this.camMode = (this.camMode + 1) % 3;
        const names = ["Cámara cerca", "Cámara lejos", "Cámara en el capot"];
        this.showToast(names[this.camMode], 1500);
      } else if (code === "KeyL") {
        const on = !this.peugeot.getLights();
        this.peugeot.setLights(on);
        this.showToast(on ? "Luces encendidas" : "Luces apagadas", 1400);
      } else if (code === "KeyH") {
        this.honk();
      } else if (code === "KeyQ") {
        const st = this.audio.cycleRadio();
        this.showToast("Radio: " + st, 1800);
      } else if (code === "KeyT") {
        const order = ["sunset", "morning", "noon", "night"];
        const next = order[(order.indexOf(this.timeKey) + 1) % order.length];
        this.applyTimeOfDay(next);
        this.showToast("Horario: " + TIME_PRESETS[next].label, 1600);
      } else if (code === "Enter") {
        this.online?.togglePanel(true, true);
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
      if (!document.hidden) return;
      clearKeys();
      this.saveGame();
    });
    window.addEventListener("pagehide", () => this.saveGame());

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
      if (dragging && e.pointerType === "touch") return; // the first finger keeps the camera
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
      // a thumb has less room than a mouse
      const k = e.pointerType === "touch" ? 2 : 1;
      look(dx * k, dy * k);
    });
    const endDrag = (e) => {
      if (e.pointerId === dragPid) dragging = false;
    };
    window.addEventListener("pointerup", endDrag);
    window.addEventListener("pointercancel", endDrag);
    let lockHintShown = false;
    document.addEventListener("pointerlockchange", () => {
      if (!locked()) {
        // Esc frees the mouse without telling the page: that is asking for the menu
        if (!this.releasing && document.hasFocus()) this.openMenu();
        this.releasing = false;
      }
      if (locked() && !lockHintShown) {
        lockHintShown = true;
        this.showToast("Mové el mouse para mirar. Con Esc lo soltás y abrís el menú", 2600);
      }
    });

    $("btn-menu-toggle").addEventListener("click", () => this.openMenu());
    $("btn-map").addEventListener("click", () => this.openMenu("mapa"));
    $("panel-close").addEventListener("click", () => this.closePanel());
    $("hud-prompt").addEventListener("click", () => this.usePrompt());
    $("btn-free-roam").addEventListener("click", () => this.closeResult());
    $("btn-replay-mission").addEventListener("click", () => {
      this.closeResult();
      this.retryMission(this.resultDef);
    });

    // Touch buttons (wheel, pedals and joystick live in touch.js)
    $("t-exit").addEventListener("click", () => this.toggleVehicle());
    $("t-enter").addEventListener("click", () => this.toggleVehicle());
    $("t-cam").addEventListener("click", () => {
      this.camMode = (this.camMode + 1) % 3;
    });
    $("t-horn").addEventListener("click", () => this.honk());
    $("t-lights").addEventListener("click", () => this.peugeot.setLights(!this.peugeot.getLights()));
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

    // The touch button to get in only shows next to the car
    $("t-enter").hidden = distCar > 5.8;
  }

  stepVehicle(dt) {
    const input = {
      throttle:
        this.keys.has("KeyW") || this.keys.has("ArrowUp") || this.touchState.throttle ? 1 : 0,
      brake:
        this.keys.has("KeyS") || this.keys.has("ArrowDown") || this.touchState.brake ? 1 : 0,
      steer:
        (this.keys.has("KeyA") || this.keys.has("ArrowLeft") ? 1 : 0) -
          (this.keys.has("KeyD") || this.keys.has("ArrowRight") ? 1 : 0) || this.touchState.steer,
      handbrake: this.keys.has("Space") || this.touchState.handbrake,
    };

    const res = (this.lastDrive = this.carPhys.step(dt, input));
    if (res.impact > 4.5) {
      this.shake = Math.min(0.6, res.impact * 0.03);
      this.audio.playCrash(Math.min(1, res.impact / 20));
      if (this.touchEnabled) navigator.vibrate?.(Math.min(90, 20 + res.impact * 4));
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

    if (this.ride) {
      this.updateRideCamera(dt, px, py, pz);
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

    // After a fast trip it appears behind the car instead of flying across the city, through the walls
    const far = Math.hypot(desiredX - this.camera.position.x, desiredZ - this.camera.position.z) > 25;
    const lerpRate = far ? 1 : Math.min(1, dt * 9.5);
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

  updateMissionAndHud(px, pz, stInfo, dt, timeSec) {
    const mm = this.missions;
    const ctx = {
      x: px,
      z: pz,
      inCar: this.inCar,
      speed: this.inCar ? this.carPhys.speed : 0,
      kmh: Math.abs(this.carPhys.speed) * 3.6,
      health: this.carPhys.health,
      street: stInfo.name,
    };
    mm.update(dt, ctx);
    this.crate.visible = mm.carrying(ctx);
    this.character.setCarrying(this.crate.visible);

    // Out of missions a wrecked 207 gets towed and patched up, for a price
    if (!mm.active && this.carPhys.health <= 0) {
      const fee = Math.min(4000, this.progress.money);
      this.progress.addMoney(-fee);
      this.carPhys.health = 40;
      this.saveGame();
      this.showToast(`Grúa y arreglo a las apuradas: ${pesos(fee)}. Pasá por el taller, la llave azul del mapa`, 4600);
    }

    // Arrived at the place marked on the GPS: the marker stays, the line goes away
    if (this.waypoint && !mm.active && Math.hypot(px - this.waypoint.x, pz - this.waypoint.z) < 7) {
      if (this.waypoint.id) this.guide.clear();
      else {
        this.setWaypoint(null);
        this.showToast("Llegaste", 2200);
      }
    }
    this.guide.update(px, pz, timeSec);
    this.markers.update(timeSec, this.guide, this.camera.position);
    this.updatePrompt(px, pz);
    if (timeSec - this.lastSave > 20) {
      this.lastSave = timeSec;
      this.saveGame();
    }

    const a = mm.active;
    const hasRoute = !!this.guide.target;
    const distM = this.guide.remaining;
    $("hud-tag").textContent = a ? a.def.title : hasRoute ? "GPS" : this.freeRoam ? "Modo libre" : "Paseo libre";
    const cold = a?.def.cold;
    $("hud-timer").hidden = !a?.timed && !cold;
    if (cold) {
      $("hud-timer").textContent = degrees(a.temp);
      $("hud-timer").classList.toggle("low", a.temp > cold.max - 2);
    } else if (a?.timed) {
      $("hud-timer").textContent = clock(a.timeLeft);
      $("hud-timer").classList.toggle("low", a.timeLeft < 20);
    }
    // carrying the crates to the car: the distance to the shop would mislead
    $("hud-dist").hidden = !hasRoute || (this.crate.visible && !a.loaded);
    $("hud-dist").textContent = distM >= 1000 ? `${(distM / 1000).toFixed(1).replace(".", ",")} km` : `${Math.round(distM)} m`;
    $("hud-street").textContent = shortName(stInfo.name);
    const money = pesos(this.progress.money);
    const purse = $("hud-money");
    if (purse.textContent !== money) {
      purse.classList.toggle("gain", this.shownMoney !== undefined && this.progress.money > this.shownMoney);
      clearTimeout(this.moneyTimer);
      this.moneyTimer = setTimeout(() => purse.classList.remove("gain"), 2500);
      this.shownMoney = this.progress.money;
      purse.textContent = money;
    }
    $("hud-objective").textContent =
      !a && hasRoute ? this.waypoint.name : !a && this.freeRoam ? "Elegí un lugar en el mapa o andá donde quieras" : mm.objective(ctx);

    const kmh = this.inCar ? Math.round(Math.abs(this.carPhys.speed) * 3.6) : Math.round(this.player.speed * 3.6);
    if (kmh !== this.shownKmh) {
      this.shownKmh = kmh;
      $("hud-speed").textContent = String(kmh);
      $("dial-fill").style.strokeDasharray = `${Math.min(100, kmh / 1.8)} 200`;
    }
    $("hud-gear").textContent = this.carPhys.speed < -0.5
      ? "R"
      : kmh < 2
      ? "N"
      : String(Math.min(5, Math.max(1, Math.ceil(kmh / 28))));

    $("hud-health-fill").style.width = `${Math.round(this.carPhys.health)}%`;
    $("cluster").classList.toggle("hurt", this.carPhys.health < 60);
    $("cluster").classList.toggle("broken", this.carPhys.health < 25);
  }

  // First thing to give when the frame rate falls: the inner resolution of the 3D picture, in
  // steps down to 60 %. It comes back once it is smooth. Quality only drops if this was not enough.
  watchResolution(rawDt, now) {
    const rs = this.renderScale;
    if (!rs.on || document.hidden || rawDt > 0.5 || now < rs.t0) return;
    rs.frames++;
    rs.acc += rawDt;
    if (rs.acc < 1.5) return;
    const fps = rs.frames / rs.acc;
    rs.frames = 0;
    rs.acc = 0;
    let k = rs.k;
    if (fps < 40) {
      k = Math.max(0.6, k - (fps < 28 ? 0.2 : 0.1));
      rs.smooth = 0;
      // went up and it was too much: wait longer before the next try
      if (rs.lastUp && now - rs.lastUp < 12000) rs.wait = Math.min(40, rs.wait * 2);
    } else if (fps >= 54 && k < 1) {
      if (++rs.smooth >= rs.wait) {
        k = Math.min(1, k + 0.1);
        rs.smooth = 0;
        rs.lastUp = now;
      }
    } else rs.smooth = 0;
    if (Math.abs(k - rs.k) > 0.01) this.setRenderScale(k);
  }

  setRenderScale(k) {
    this.renderScale.k = k;
    if (this.postfx.settings.enabled) this.postfx.setScale(k);
    else this.renderer.setPixelRatio((QUALITY_SETTINGS[this.qualityKey] || QUALITY_SETTINGS.low).pixelRatio * k);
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
    // while the resolution still has room to give, or has not come back yet, quality stays put
    const rs = this.renderScale;
    if (rs.on && rs.k > 0.61 && rs.k < 0.99) {
      aq.frames = aq.acc = aq.smooth = 0;
      return;
    }
    aq.frames++;
    aq.acc += rawDt;
    if (aq.acc < 5) return;
    const fps = aq.frames / aq.acc;
    aq.frames = 0;
    aq.acc = 0;
    const order = ["low", "medium", "high"];
    const cur = order.indexOf(this.qualityKey);
    let next = null;
    if (rs.on && rs.k > 0.99 && fps < 40) return; // the resolution goes first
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
      this.showToast(down ? `Bajé la calidad a ${name} para que vaya fluido (se cambia en Ajustes)` : `Subí la calidad a ${name}, va fluido`, 3600);
      aq.t0 = now + 3000;
    }
  }

  loop(now) {
    const rawDt = (now - this.lastTime) / 1000;
    // Up to 0.1 s per frame so a slow PC doesn't play in slow motion; physics runs in small steps
    const dt = Math.min(0.1, Math.max(0.001, rawDt));
    this.lastTime = now;
    this.watchResolution(rawDt, now);
    this.watchFrameRate(rawDt, now);

    if (this.paused) {
      this.online?.update(dt);
      this.postfx.render(dt);
      requestAnimationFrame((t) => this.loop(t));
      return;
    }

    this.world.teleferico.move();
    const steps = Math.ceil(dt / 0.034);
    const sdt = dt / steps;
    for (let i = 0; i < steps; i++) {
      if (this.inCar) {
        this.stepVehicle(sdt);
      } else {
        // Parked: handbrake only (the brake pedal would put it in reverse)
        this.carPhys.step(sdt, { throttle: 0, brake: 0, steer: 0, handbrake: true });
        if (this.ride) this.stepRide(sdt);
        else this.stepPlayerOnFoot(sdt);
      }
      this.online?.collide(sdt);
    }
    if (!this.inCar) this.audio.updateVehicle(false, 0, 0, 0);

    // Sync Peugeot 207 visual transform + wheels + suspension
    this.peugeot.group.position.set(this.carPhys.x, this.carPhys.y, this.carPhys.z);
    this.peugeot.group.rotation.y = this.carPhys.yaw;
    if (this.carPhys.quat) this.peugeot.group.quaternion.copy(this.carPhys.quat);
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
    this.traffic.update(dt, px, pz, this.carPhys, this.inCar, (impactSpd) => this.crash(impactSpd));
    const tSec = now / 1000;
    this.world.update(tSec, px, pz);
    this.signs.update(px, pz);
    this.trees?.update(dt, px, pz);
    this.updateSmoke(dt);
    this.online?.update(dt);

    // Camera + Sky + Minimap + HUD
    this.updateCamera(dt, px, py, pz, pyaw);
    this.updateLift();
    this.sky.update(tSec, this.camera.position);
    const stInfo = this.world.getStreetInfoAt(px, pz);
    this.updateMissionAndHud(px, pz, stInfo, dt, tSec);
    this.minimap.render(px, pz, pyaw, this.carPhys.x, this.carPhys.z, this.inCar, this.traffic.vehicles, this.guide, this.pins, this.online?.players.dots());

    this.postfx.render(dt);
    requestAnimationFrame((t) => this.loop(t));
  }
}

window.addEventListener("DOMContentLoaded", () => {
  const app = new GameApp();
  if (new URLSearchParams(location.search).has("debug")) window.__gta = app;
});
