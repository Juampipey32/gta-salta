import { Net, COLORS, cleanRoom, serverUrl } from "./net.js";
import { RemotePlayers, F } from "./remotePlayers.js";

// Multiplayer as the game sees it: the choice on the cover, the players panel, chat and the glue
// between the network and what is drawn.
const $ = (id) => document.getElementById(id);
const KEY = "gta-salta-jugador";
const css = (hex) => "#" + (hex ?? 0).toString(16).padStart(6, "0");

function load() {
  try {
    return JSON.parse(localStorage.getItem(KEY)) || {};
  } catch {
    return {};
  }
}

// The cover: alone or with others, name, car colour and room
export class OnlineMenu {
  constructor() {
    this.url = serverUrl();
    const saved = load();
    const invited = cleanRoom(new URLSearchParams(location.search).get("sala"));
    this.multi = false;
    this.color = Object.hasOwn(COLORS, saved.color) ? saved.color : "negro";
    if (!this.url) return;
    $("online-row").hidden = false;
    $("net-name").value = String(saved.name || "").slice(0, 16);
    $("net-room").value = invited;
    document.querySelectorAll("[data-modo]").forEach((b) => {
      b.addEventListener("click", () => this.setMulti(b.dataset.modo === "multi"));
    });
    for (const [name, hex] of Object.entries(COLORS)) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "swatch";
      b.style.background = css(hex);
      b.title = `207 ${name}`;
      b.setAttribute("aria-label", b.title);
      b.dataset.color = name;
      b.addEventListener("click", () => this.setColor(name));
      $("net-colors").append(b);
    }
    this.setColor(this.color);
    this.setMulti(!!invited);
  }

  setMulti(on) {
    this.multi = on;
    $("online-fields").hidden = !on;
    document.querySelectorAll("[data-modo]").forEach((b) => b.classList.toggle("active", (b.dataset.modo === "multi") === on));
  }

  setColor(name) {
    this.color = name;
    document.querySelectorAll(".swatch").forEach((b) => {
      b.classList.toggle("active", b.dataset.color === name);
      b.setAttribute("aria-pressed", String(b.dataset.color === name));
    });
  }

  // null when playing alone
  choice() {
    if (!this.multi) return null;
    const who = { name: $("net-name").value.trim(), room: cleanRoom($("net-room").value) || "salta", color: this.color };
    try {
      localStorage.setItem(KEY, JSON.stringify({ name: who.name, color: who.color }));
    } catch {
      /* storage blocked */
    }
    return who;
  }
}

export class Online {
  constructor(app, url, who) {
    this.app = app;
    this.who = who;
    this.myName = who.name;
    this.players = new RemotePlayers(app.scene, app.textures.plate);
    this.placed = null; // null: not in yet, false: has to find a parking spot, true: stays put
    app.peugeot.setColor(COLORS[who.color]);
    this.bindPanel();
    const on = {
      status: (text, ok) => this.status(text, ok),
      hello: (id, list, name) => {
        this.myName = name;
        this.players.clear();
        for (const p of list) this.players.add(p);
        if (id && this.placed === null) this.placed = !list.length;
      },
      join: (p) => {
        this.players.add(p);
        this.feed(null, `${p[1]} entró a la sala`);
        this.refresh();
      },
      leave: (id) => {
        const p = this.players.list.get(id);
        if (p) this.feed(null, `${p.name} se fue`);
        this.players.remove(id);
        this.refresh();
      },
      states: (list) => {
        this.players.push(list);
        this.findRoomToPark();
      },
      chat: (id, text) => this.feed(id === this.net.id ? this.myName : this.players.list.get(id)?.name || "?", text),
      horn: (id) => this.horn(id),
    };
    this.net = new Net(url, who, on, () => this.state());
  }

  state() {
    const a = this.app, c = a.carPhys, p = a.player;
    const f =
      (a.inCar ? F.IN_CAR : 0) |
      (a.inCar && a.lastDrive?.braking ? F.BRAKING : 0) |
      (a.inCar && a.lastDrive?.reversing ? F.REVERSING : 0) |
      (a.peugeot.getLights() ? F.LIGHTS : 0) |
      (p.speed > 5 ? F.RUNNING : 0) |
      (p.grounded ? F.GROUNDED : 0);
    const go = a.paused ? 0 : 1; // a paused game stands still
    return [
      f,
      [c.x, c.y, c.z, c.yaw, c.speed * go, c.steerAngle, c.pitch, c.roll],
      [p.x, p.y, p.z, p.yaw, a.inCar ? 0 : p.speed * go],
    ];
  }

  // Everyone starts at the same house: whoever arrives later parks further along the street
  findRoomToPark() {
    if (this.placed !== false) return;
    this.placed = true;
    const a = this.app, c = a.carPhys;
    const others = [...this.players.list.values()].map((p) => RemotePlayers.latest(p)).filter(Boolean);
    const free = (x, z) => others.every((o) => Math.hypot(o.car[0] - x, o.car[2] - z) > 5.5);
    if (Math.abs(c.speed) > 1 || free(c.x, c.z)) return;
    const bx = Math.sin(c.yaw), bz = Math.cos(c.yaw);
    for (let i = 1; i < 24; i++) {
      for (const d of [i * 6.2, -i * 6.2]) {
        const x = c.x + bx * d, z = c.z + bz * d;
        const r = a.world.resolveBuildingCollision(x, z, 2);
        if (Math.hypot(r.x - x, r.z - z) > 0.05 || !free(x, z)) continue;
        c.resetPose(x, z, c.yaw);
        if (!a.inCar) {
          a.player.x += bx * d;
          a.player.z += bz * d;
          a.player.y = a.world.getHeightAt(a.player.x, a.player.z);
          a.camTarget = null;
        }
        return;
      }
    }
  }

  // Once per physics step
  collide(dt) {
    const a = this.app;
    const hit = this.players.collideCar(a.carPhys, dt);
    if (!a.inCar) this.players.collideFoot(a.player);
    else if (hit > 4.5) a.crash(hit);
  }

  update(dt) {
    this.players.update(dt, this.app.camera.position);
  }

  honk() {
    this.net.send({ k: "bocina" });
  }

  horn(id) {
    const p = this.players.list.get(id);
    if (!p?.car) return;
    const cam = this.app.camera.position;
    const d = Math.hypot(p.car[0] - cam.x, p.car[2] - cam.z);
    if (d < 220) this.app.audio.playHorn(1 / (1 + (d / 25) ** 2));
  }

  // --- panel and chat ---
  bindPanel() {
    $("btn-online").hidden = false;
    $("btn-online").addEventListener("click", () => this.togglePanel());
    $("online-close").addEventListener("click", () => this.togglePanel(false));
    $("online-invite").addEventListener("click", () => this.invite());
    const input = $("chat-input");
    $("chat-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const t = input.value.trim();
      if (t && !this.net.online) {
        this.app.showToast("Sin conexión: el mensaje no salió", 2200);
        return;
      }
      if (t) this.net.send({ k: "chat", t });
      input.value = "";
      this.togglePanel(false);
    });
    input.addEventListener("keydown", (e) => {
      if (e.key === "Escape") this.togglePanel(false);
    });
    // typing: nothing stays pressed
    input.addEventListener("focus", () => this.app.keys.clear());
  }

  togglePanel(on = $("online-panel").hidden, write = false) {
    $("online-panel").hidden = !on;
    if (!on) {
      $("chat-input").blur();
      return;
    }
    $("quick-drawer").hidden = true;
    if (document.pointerLockElement) document.exitPointerLock();
    if (write) $("chat-input").focus();
  }

  status(text, ok) {
    $("online-status").textContent = text;
    $("btn-online").classList.toggle("accent", ok);
    this.refresh();
  }

  refresh() {
    const ok = !!this.net?.online;
    const rows = ok ? [{ name: `${this.myName} (vos)`, color: this.who.color }, ...this.players.list.values()] : [];
    $("online-count").textContent = ok ? String(rows.length) : "–";
    $("online-list").replaceChildren(
      ...rows.map(({ name, color }) => {
        const li = document.createElement("li");
        const dot = document.createElement("i");
        dot.style.background = css(COLORS[color]);
        li.append(dot, name);
        return li;
      })
    );
  }

  async invite() {
    const link = `${location.origin}${location.pathname}?sala=${this.who.room}`;
    try {
      if (navigator.share && this.app.touchEnabled) await navigator.share({ title: "GTA Salta Capital", url: link });
      else {
        await navigator.clipboard.writeText(link);
        this.app.showToast("Link copiado: pasáselo a tus amigos", 2600);
      }
    } catch (e) {
      if (e.name !== "AbortError") this.app.showToast(link, 6000);
    }
  }

  feed(name, text) {
    const el = document.createElement("div");
    if (name) {
      const b = document.createElement("b");
      b.textContent = name + ": ";
      el.append(b);
    } else el.className = "aviso";
    el.append(text);
    const box = $("chat-feed");
    box.append(el);
    while (box.children.length > 5) box.firstChild.remove();
    setTimeout(() => el.remove(), 12000);
  }
}
