import * as THREE from "../vendor/three.module.min.js";
import { EXRLoader } from "../vendor/jsm/loaders/EXRLoader.js";

function makeCanvas(w, h) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

function loadTex(loader, url, { srgb = true, wrapS = THREE.RepeatWrapping, wrapT = THREE.RepeatWrapping, aniso = 4 } = {}) {
  const tex = loader.load(url);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = wrapS;
  tex.wrapT = wrapT;
  tex.anisotropy = aniso;
  return tex;
}

export function loadSaltaTextures(maxAnisotropy = 4) {
  const loader = new THREE.TextureLoader();
  const aniso = Math.min(8, maxAnisotropy);

  const asphaltNormal = loadTex(loader, "./assets/tex/asphalt_normal.jpg", {
    srgb: false,
    wrapS: THREE.ClampToEdgeWrapping,
    wrapT: THREE.RepeatWrapping,
    aniso,
  });

  const asphalt = {
    avenue: loadTex(loader, "./assets/tex/avenue_albedo.jpg", {
      srgb: true,
      wrapS: THREE.ClampToEdgeWrapping,
      wrapT: THREE.RepeatWrapping,
      aniso,
    }),
    street: loadTex(loader, "./assets/tex/street_albedo.jpg", {
      srgb: true,
      wrapS: THREE.ClampToEdgeWrapping,
      wrapT: THREE.RepeatWrapping,
      aniso,
    }),
    normal: asphaltNormal,
  };

  const facades = {};
  for (const style of ["colonial", "chalet", "commercial", "industrial"]) {
    facades[style] = {
      map: loadTex(loader, `./assets/tex/${style}_albedo.jpg`, { srgb: true, aniso }),
      normalMap: loadTex(loader, `./assets/tex/${style}_normal.jpg`, { srgb: false, aniso }),
      emissiveMap: loadTex(loader, `./assets/tex/${style}_emissive.jpg`, { srgb: true, aniso: 2 }),
    };
  }

  const terracotta = {
    map: loadTex(loader, "./assets/tex/terracotta_albedo.jpg", { srgb: true, aniso }),
    normalMap: loadTex(loader, "./assets/tex/terracotta_normal.jpg", { srgb: false, aniso }),
  };

  const terrain = {
    map: loadTex(loader, "./assets/tex/terrain_detail.jpg", { srgb: true, aniso }),
    normalMap: loadTex(loader, "./assets/tex/terrain_normal.jpg", { srgb: false, aniso }),
  };
  terrain.map.repeat.set(130, 150);
  terrain.normalMap.repeat.set(130, 150);

  return {
    asphalt,
    facades,
    terracotta,
    terrain,
    cosaltaSign: createCosaltaSignTexture(),
    homeSign: createStreetSignTexture("Los Azahares", "69"),
    cosaltaStreetSign: createStreetSignTexture("Los Lanceros", "1450"),
    guemesSign: createStreetSignTexture("Paseo Güemes", "MONUMENTO"),
    plate: createPlateTexture("AB 207 SA"),
    glowWarm: createGlowSpriteTexture(255, 206, 128),
    glowWhite: createGlowSpriteTexture(255, 248, 232),
    glowRed: createGlowSpriteTexture(255, 55, 55),
    glowGreen: createGlowSpriteTexture(55, 255, 125),
    glowAmber: createGlowSpriteTexture(255, 188, 35),
    contactShadow: createContactShadowTex(),
  };
}

export function createGlowSpriteTexture(r, g, b) {
  const c = makeCanvas(128, 128);
  const ctx = c.getContext("2d");
  const grad = ctx.createRadialGradient(64, 64, 2, 64, 64, 64);
  grad.addColorStop(0, `rgba(${r},${g},${b},1)`);
  grad.addColorStop(0.25, `rgba(${r},${g},${b},0.62)`);
  grad.addColorStop(0.6, `rgba(${r},${g},${b},0.16)`);
  grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createContactShadowTex() {
  const c = makeCanvas(128, 256);
  const ctx = c.getContext("2d");
  const grad = ctx.createRadialGradient(64, 128, 16, 64, 128, 118);
  grad.addColorStop(0, "rgba(0,0,0,0.68)");
  grad.addColorStop(0.55, "rgba(0,0,0,0.35)");
  grad.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 256);
  return new THREE.CanvasTexture(c);
}

export function createCosaltaSignTexture() {
  const c = makeCanvas(1024, 256);
  const ctx = c.getContext("2d");

  const grad = ctx.createLinearGradient(0, 0, 1024, 256);
  grad.addColorStop(0, "#082557");
  grad.addColorStop(0.5, "#1454b2");
  grad.addColorStop(1, "#082557");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 256);

  // Glossy milk wave
  ctx.fillStyle = "#f7fbff";
  ctx.beginPath();
  ctx.moveTo(0, 196);
  ctx.bezierCurveTo(280, 162, 640, 232, 1024, 184);
  ctx.lineTo(1024, 256);
  ctx.lineTo(0, 256);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = "#f6c945";
  ctx.lineWidth = 8;
  ctx.strokeRect(10, 10, 1004, 236);

  ctx.textAlign = "center";
  ctx.shadowColor = "rgba(0,0,0,0.45)";
  ctx.shadowBlur = 10;
  ctx.fillStyle = "#ffffff";
  ctx.font = "900 108px 'Arial Black', Impact, sans-serif";
  ctx.fillText("COSALTA", 512, 124);
  ctx.shadowBlur = 0;

  ctx.fillStyle = "#ffe066";
  ctx.font = "700 29px 'Segoe UI', Arial, sans-serif";
  ctx.fillText("COOPERATIVA SALTEÑA DE TAMBEROS · LÁCTEOS DE SALTA", 512, 168);

  ctx.fillStyle = "#082557";
  ctx.font = "800 28px 'Segoe UI', Arial, sans-serif";
  ctx.fillText("PLANTA INDUSTRIAL · LOS LANCEROS 1450", 512, 234);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createStreetSignTexture(streetName, numberText = "") {
  const c = makeCanvas(512, 192);
  const ctx = c.getContext("2d");

  ctx.fillStyle = "#0b3778";
  ctx.fillRect(0, 0, 512, 192);
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 8;
  ctx.strokeRect(10, 10, 492, 172);

  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center";
  const fontSize = streetName.length > 20 ? 34 : 42;
  ctx.font = `900 ${fontSize}px 'Segoe UI', Arial, sans-serif`;
  ctx.fillText(streetName.toUpperCase(), 256, 86);

  ctx.fillStyle = "#f4f7fc";
  ctx.fillRect(14, 124, 484, 54);

  ctx.fillStyle = "#0b3778";
  ctx.font = "800 28px 'Segoe UI', Arial, sans-serif";
  const footer = numberText ? `ALTURA ${numberText} · SALTA CAPITAL` : "SALTA CAPITAL";
  ctx.fillText(footer, 256, 160);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createPlateTexture(plateText = "AB 207 SA") {
  const c = makeCanvas(256, 84);
  const ctx = c.getContext("2d");

  ctx.fillStyle = "#f5f7fa";
  ctx.fillRect(0, 0, 256, 84);
  ctx.fillStyle = "#0f47a1";
  ctx.fillRect(0, 0, 256, 22);
  ctx.strokeStyle = "#181a1f";
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, 252, 80);

  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center";
  ctx.font = "700 12px Arial, sans-serif";
  ctx.fillText("REPÚBLICA ARGENTINA", 128, 15);

  ctx.fillStyle = "#111318";
  ctx.font = "900 38px 'Arial Black', Impact, sans-serif";
  ctx.fillText(plateText, 128, 66);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createEnvMap(renderer, preset = "sunset") {
  const c = makeCanvas(512, 256);
  const ctx = c.getContext("2d");

  const skies = {
    morning: ["#2461a8", "#74bbe8", "#fce2be", "#474139"],
    noon: ["#1a59a8", "#64b2ed", "#cce8ff", "#4a4640"],
    sunset: ["#1d113d", "#a83d6b", "#ff9e47", "#2b2028"],
    night: ["#030612", "#0b142b", "#1f2b4d", "#111319"],
  };
  const pal = skies[preset] || skies.sunset;

  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0.0, pal[0]);
  grad.addColorStop(0.32, pal[1]);
  grad.addColorStop(0.49, pal[2]);
  grad.addColorStop(0.51, pal[3]);
  grad.addColorStop(1.0, "#121318");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 256);

  // High-contrast studio/horizon reflection strip for glossy black Peugeot 207 clearcoat
  ctx.fillStyle = preset === "night" ? "rgba(180,210,255,0.28)" : "rgba(255,244,220,0.45)";
  ctx.fillRect(0, 121, 512, 5);

  if (preset !== "night") {
    const sunGrad = ctx.createRadialGradient(380, 102, 4, 380, 102, 68);
    sunGrad.addColorStop(0, "rgba(255, 252, 236, 1)");
    sunGrad.addColorStop(0.28, "rgba(255, 205, 130, 0.78)");
    sunGrad.addColorStop(1, "rgba(255, 145, 75, 0)");
    ctx.fillStyle = sunGrad;
    ctx.fillRect(290, 30, 180, 150);
  } else {
    ctx.fillStyle = "rgba(255, 214, 142, 0.92)";
    for (let x = 16; x < 504; x += 42) {
      ctx.beginPath();
      ctx.arc(x, 125, 4.0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const equirect = new THREE.CanvasTexture(c);
  equirect.colorSpace = THREE.SRGBColorSpace;
  equirect.mapping = THREE.EquirectangularReflectionMapping;

  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromEquirectangular(equirect).texture;
  equirect.dispose();
  pmrem.dispose();
  return envTex;
}

// --- Real sky lighting: CC0 HDRIs from Poly Haven (512 px EXR copies from @pmndrs/assets) ---
const HDRI_FILES = {
  morning: "./assets/hdri/sunrise.exr",
  noon: "./assets/hdri/park.exr",
  sunset: "./assets/hdri/sunset.exr",
  night: "./assets/hdri/night.exr",
};

const hdriCache = new Map();

// Azimuth (radians, three.js equirect convention) of the brightest pixel: the HDRI's sun.
function findHdriSunAzimuth(image) {
  const { data, width, height } = image;
  let best = -1;
  let bestX = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const l = data[i] * 0.2126 + data[i + 1] * 0.7152 + data[i + 2] * 0.0722;
      if (l > best) {
        best = l;
        bestX = x;
      }
    }
  }
  return ((bestX + 0.5) / width - 0.5) * Math.PI * 2;
}

/**
 * Loads the HDRI for a time-of-day preset and returns { texture, sunAzimuth }.
 * texture is a PMREM-filtered environment map ready for scene.environment.
 */
export function loadHdriEnvironment(renderer, preset = "sunset") {
  const url = HDRI_FILES[preset] || HDRI_FILES.sunset;
  if (hdriCache.has(url)) return hdriCache.get(url);
  const promise = new EXRLoader()
    .setDataType(THREE.FloatType)
    .loadAsync(url)
    .then((tex) => {
      tex.mapping = THREE.EquirectangularReflectionMapping;
      const sunAzimuth = findHdriSunAzimuth(tex.image);
      const pmrem = new THREE.PMREMGenerator(renderer);
      const env = pmrem.fromEquirectangular(tex).texture;
      pmrem.dispose();
      tex.dispose();
      return { texture: env, sunAzimuth };
    });
  hdriCache.set(url, promise);
  return promise;
}
