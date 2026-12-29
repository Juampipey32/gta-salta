import { CityMap } from "./citymap.js";
import { drawIcons } from "./icons.js";
import { MISSIONS, RIDE_PLACES } from "./missions.js";

// The pause menu: city map, missions, settings and controls.
const $ = (id) => document.getElementById(id);
const all = (sel, fn) => document.querySelectorAll(sel).forEach(fn);

export const CONTROLS = {
  "A pie": [
    [["W", "A", "S", "D"], "Caminar"],
    [["Shift"], "Correr"],
    [["Espacio"], "Saltar"],
    [["F"], "Subir al 207"],
  ],
  "Manejando": [
    [["W", "S"], "Acelerar y frenar"],
    [["A", "D"], "Doblar"],
    [["Espacio"], "Freno de mano"],
    [["H"], "Bocina"],
    [["L"], "Luces"],
    [["R"], "Volver a la calle"],
    [["F"], "Bajar"],
  ],
  "Siempre": [
    [["Mouse"], "Mirar (un clic lo captura)"],
    [["E"], "Aceptar lo que dice el cartel amarillo"],
    [["C"], "Cambiar la cámara"],
    [["Q"], "Cambiar la radio"],
    [["T"], "Cambiar la hora"],
    [["N"], "Mapa"],
    [["M"], "Misiones"],
    [["Enter"], "Chat, jugando con otros"],
    [["Esc"], "Menú"],
  ],
};
const TOUCH_CONTROLS = {
  "A pie": [
    ["Pulgar izquierdo", "Caminar. Estiralo más para correr"],
    ["Pantalla", "Arrastrá del lado derecho para mirar"],
    ["Subir", "Aparece cuando estás al lado del 207"],
  ],
  "Manejando": [
    ["Pulgar izquierdo", "Deslizá para doblar. En Ajustes podés cambiar la palanca por un volante o por flechas"],
    ["Verde", "Acelerar"],
    ["Rojo", "Freno y marcha atrás. Podés pasar de un pedal a otro sin levantar el dedo"],
    ["Freno de mano", "Para el drift. Entre este botón y el verde apretás los dos"],
    ["Bajar", "Aparece cuando el auto está frenado"],
    ["Cámara y luces", "Están en Ajustes"],
  ],
};

const WHITE = "#fffaf0", DARK = "#1c1512";
const PLACE_ICONS = [[/estación/i, "train-front"], [/estadio/i, "trophy"], [/plaza|parque/i, "trees"], [/terminal/i, "car-front"]];
const LANDMARKS = [
  ["home", "Los Azahares 69", "Tu casa, en Tres Cerritos", "house"],
  ["guemes", "Monumento a Güemes", "Al pie del cerro San Bernardo", "landmark"],
  ["catedral", "Catedral Basílica", "España, frente a la plaza", "church"],
  ["cabildo", "Cabildo", "Caseros, frente a la plaza", "church"],
  ["plaza", "Plaza 9 de Julio", "Zuviría, frente a la glorieta", "landmark"],
  ["sanfrancisco", "Iglesia San Francisco", "Caseros y Córdoba", "church"],
  ["teleferico", "Teleférico", "Parque San Martín: subite en cabina al cerro", "cable-car"],
  ["sanbernardo", "Cerro San Bernardo", "El mirador, con toda la ciudad abajo", "mountain"],
  ["cosalta", "Cosalta", "Los Lanceros 1450", "factory"],
];

const row = (keys, text) => {
  const p = document.createElement("p");
  const k = document.createElement("span");
  k.className = "keys";
  for (const key of keys) {
    const el = document.createElement("kbd");
    el.textContent = key;
    k.append(el);
  }
  p.append(k, text);
  return p;
};

export class Menu {
  constructor(app) {
    this.app = app;
    this.tab = "mapa";
    this.openedAt = 0;
    this.map = new CityMap($("city-map"), app.worldData, (p) => this.pick(p));
    all("[data-tab]", (b) => b.addEventListener("click", () => this.show(b.dataset.tab)));
    $("btn-resume").addEventListener("click", () => this.close());
    $("map-in").addEventListener("click", () => this.map.zoom(1.6));
    $("map-out").addEventListener("click", () => this.map.zoom(1 / 1.6));
    $("map-me").addEventListener("click", () => this.map.center());
    $("map-gps").addEventListener("click", () => this.toggleGps());
    $("map-go").addEventListener("click", () => {
      const key = this.spot.place.travel;
      this.close();
      app.teleportTo(key);
    });
    this.bindSettings();
  }

  get isOpen() {
    return !$("menu").hidden;
  }

  open(tab = this.tab) {
    this.openedAt = performance.now();
    this.app.setPaused(true);
    $("menu").hidden = false;
    this.show(tab);
  }

  close() {
    $("menu").hidden = true;
    this.app.setPaused(false);
  }

  show(tab) {
    this.tab = tab;
    all("[data-tab]", (b) => b.setAttribute("aria-selected", String(b.dataset.tab === tab)));
    all("[data-page]", (p) => (p.hidden = p.dataset.page !== tab));
    if (tab === "mapa") this.showMap();
    else if (tab === "misiones") this.app.renderMissions();
    else if (tab === "ajustes") this.syncSettings();
    else this.showControls();
  }

  // --- map ---
  places() {
    const a = this.app, mm = a.missions, w = a.world;
    const list = [];
    for (const [text, place] of RIDE_PLACES.map(([x, z, name]) => [name.replace(/^(la|el) /, ""), { x, z }])) {
      if (/9 de Julio|Güemes$/.test(text) && !/Plaza Güemes/.test(text)) continue; // landmarks below
      const name = text[0].toUpperCase() + text.slice(1);
      list.push({ ...place, name, info: "", icon: PLACE_ICONS.find(([re]) => re.test(name))?.[1] || "map-pin", bg: "#5d7f58", fg: WHITE });
    }
    for (const [key, name, info, icon] of LANDMARKS) {
      const l = w.landmarks[key];
      list.push({ x: l.x, z: l.z, name, info, icon, bg: "#b3122a", fg: WHITE, travel: key });
    }
    list.push({ x: mm.taller.x, z: mm.taller.z, name: "Taller Reyes Católicos", info: "Arreglos y mejoras para el 207", icon: "wrench", bg: "#17479e", fg: WHITE });
    if (mm.active) {
      const p = mm.step.pos;
      list.push({ x: p.x, z: p.z, name: mm.step.label, info: mm.step.text, icon: "star", bg: "#ffc629", fg: DARK, goal: true });
    } else
      for (const m of mm.available()) {
        const p = mm.starts.get(m.id);
        list.push({ x: p.x, z: p.z, name: m.title, info: a.progress.isDone(m.id) ? "Misión cumplida, se puede repetir" : m.desc, icon: a.progress.isDone(m.id) ? "check" : "flag", bg: "#ffc629", fg: DARK, mission: m.id });
      }
    for (const d of a.online?.players.dots() || []) list.push({ x: d.x, z: d.z, name: d.name || "Jugador", info: "Está jugando ahora", icon: "users", bg: "#35e08a", fg: DARK });
    return list;
  }

  showMap() {
    const a = this.app;
    const me = a.inCar ? a.carPhys : a.player;
    this.map.show({ me: { x: me.x, z: me.z, yaw: me.yaw }, places: this.places(), guide: a.guide });
    const w = a.waypoint;
    const marked = w && this.map.places.find((p) => p.x === w.x && p.z === w.z);
    if (marked) this.map.select(marked);
    else {
      this.spot = null;
      this.card("Tocá un lugar o cualquier calle", a.missions.active ? "En misión, el GPS sigue el objetivo" : "Podés marcarlo en el GPS y manejar hasta ahí");
    }
  }

  card(name, info) {
    $("map-name").textContent = name;
    $("map-info").textContent = info;
    $("map-info").hidden = !info;
    const s = this.spot, a = this.app;
    const w = a.waypoint;
    const marked = s && w && w.x === s.x && w.z === s.z;
    $("map-gps").hidden = !s || !!a.missions.active;
    $("map-gps").textContent = marked ? "Quitar del GPS" : "Marcar en el GPS";
    $("map-go").hidden = !s?.place?.travel || !!a.missions.active;
  }

  // Where a touch on the map ends up: a known place, or the nearest street
  pick({ x, z, place }) {
    const a = this.app;
    if (!place) {
      const st = a.world.getStreetInfoAt(x, z);
      if (!(st.dist < 130)) {
        this.spot = null;
        this.card("Acá no llega ninguna calle", "Tocá más cerca de una");
        return null;
      }
      x = st.x;
      z = st.z;
      place = { name: st.name, info: "" };
    }
    this.spot = { x, z, place };
    const me = a.inCar ? a.carPhys : a.player;
    const d = Math.hypot(x - me.x, z - me.z);
    const away = d < 60 ? "Estás acá" : d < 950 ? `A ${Math.round(d / 50) * 50} m en línea recta` : `A ${(d / 1000).toFixed(1).replace(".", ",")} km en línea recta`;
    this.card(place.name, [place.info, away].filter(Boolean).join(". "));
    return { x, z, icon: place.icon };
  }

  toggleGps() {
    const a = this.app, s = this.spot;
    const w = a.waypoint;
    if (w && w.x === s.x && w.z === s.z) {
      a.setWaypoint(null);
      this.map.draw();
      this.pick({ ...s });
      return;
    }
    a.setWaypoint({ id: s.place.mission, x: s.x, z: s.z, name: s.place.name });
    this.close();
    a.showToast(`GPS marcado: ${s.place.name}`, 2600);
  }

  // --- settings ---
  bindSettings() {
    const a = this.app;
    all("[data-hud-quality]", (b) =>
      b.addEventListener("click", () => {
        a.autoQuality.on = false;
        a.applyQuality(b.dataset.hudQuality);
        a.saveSettings({ quality: b.dataset.hudQuality });
      })
    );
    all("[data-hud-time]", (b) => b.addEventListener("click", () => a.applyTimeOfDay(b.dataset.hudTime)));
    $("vol-range").addEventListener("input", (e) => {
      a.audio.setVolume(+e.target.value);
      a.saveSettings({ volume: +e.target.value });
    });
    $("vol-range").addEventListener("change", () => a.audio.playStep());
    a.audio.radioNames.forEach((name, i) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = name;
      b.addEventListener("click", () => {
        a.audio.setRadio(i);
        this.syncSettings();
      });
      $("radio-seg").append(b);
    });
    $("sens-range").addEventListener("input", (e) => a.setMouseSens(+e.target.value));
    all("[data-touch]", (b) =>
      b.addEventListener("click", () => {
        a.touchEnabled = b.dataset.touch === "1";
        a.syncTouchVisibility();
        this.syncSettings();
      })
    );
    all("[data-steer]", (b) =>
      b.addEventListener("click", () => {
        a.touch.setSteerMode(b.dataset.steer);
        this.syncSettings();
      })
    );
    all("[data-cam]", (b) =>
      b.addEventListener("click", () => {
        a.camMode = +b.dataset.cam;
        this.syncSettings();
      })
    );
    all("[data-lights]", (b) =>
      b.addEventListener("click", () => {
        a.peugeot.setLights(b.dataset.lights === "1");
        this.syncSettings();
      })
    );
    // iPhone has no full screen for pages: there the button stays hidden
    const full = $("btn-fullscreen");
    full.hidden = !document.fullscreenEnabled;
    full.addEventListener("click", async () => {
      try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else {
          await document.documentElement.requestFullscreen({ navigationUI: "hide" });
          if (a.touchEnabled) await screen.orientation?.lock?.("landscape");
        }
      } catch {
        /* not every phone lets a page turn the screen */
      }
    });
    $("btn-restart").addEventListener("click", () => {
      this.close();
      a.restart();
    });
    $("btn-quit").addEventListener("click", () => {
      a.saveGame();
      location.reload();
    });
  }

  syncSettings() {
    const a = this.app;
    $("vol-range").value = String(a.audio.volume);
    $("sens-range").value = String(a.mouseSens);
    [...$("radio-seg").children].forEach((b, i) => b.classList.toggle("active", i === a.audio.radioStation));
    all("[data-touch]", (b) => b.classList.toggle("active", (b.dataset.touch === "1") === a.touchEnabled));
    all("[data-steer]", (b) => b.classList.toggle("active", b.dataset.steer === a.touch.steerMode));
    all("[data-cam]", (b) => b.classList.toggle("active", +b.dataset.cam === a.camMode));
    all("[data-lights]", (b) => b.classList.toggle("active", (b.dataset.lights === "1") === !!a.peugeot?.getLights()));
  }

  // --- controls ---
  showControls() {
    const touch = this.app.touchEnabled;
    $("controls-list").replaceChildren(
      ...Object.entries(touch ? TOUCH_CONTROLS : CONTROLS).map(([title, rows]) => {
        const box = document.createElement("div");
        const h = document.createElement("h3");
        h.textContent = title;
        box.append(h, ...rows.map(([keys, text]) => row([].concat(keys), text)));
        return box;
      })
    );
  }
}

// Keys to remember, shown for a few seconds when getting in or out of the car
export function fillHints(inCar) {
  const rows = CONTROLS[inCar ? "Manejando" : "A pie"].slice(0, 4);
  $("desktop-hints").replaceChildren(
    ...[...rows, [["Esc"], "Menú, mapa y ajustes"]].map(([keys, text]) => {
      const s = document.createElement("span");
      s.append(...row(keys, text).childNodes);
      return s;
    })
  );
}

// The cover: one page at a time
export function bindCover() {
  drawIcons();
  const pages = ["home", "online", "options", "credits"];
  const show = (page) => pages.forEach((p) => ($(`cover-${p}`).hidden = p !== page));
  all("[data-cover]", (b) => b.addEventListener("click", () => show(b.dataset.cover)));
  return show;
}

export const MISSION_COUNT = MISSIONS.length;
