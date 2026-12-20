// Talks to the multiplayer server (server/server.mjs). No graphics here.
const PROTOCOL = 1; // bump together with VERSION in server/server.mjs
const SEND_MS = 66;

export const COLORS = {
  negro: 0x090b10,
  blanco: 0xe9ebee,
  rojo: 0xa80d16,
  azul: 0x0f3f9e,
  verde: 0x0e6b3c,
  amarillo: 0xe0a800,
};

export const cleanRoom = (v) => String(v ?? "").toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 20);

// Where the server lives: a <meta> in index.html; on this computer, the local one
export function serverUrl() {
  if (["localhost", "127.0.0.1"].includes(location.hostname)) return `ws://${location.hostname}:8211`;
  const url = document.querySelector('meta[name="servidor-multijugador"]')?.content.trim();
  return url && /^wss:\/\//.test(url) ? url : null;
}

const r3 = (v) => Math.round(v * 1000) / 1000;

export class Net {
  // on: { hello(id, players, name), join(p), leave(id), states(list), chat(id, text), horn(id), status(text, ok) }
  // getState: () => [flags, car[8], foot[5]]
  constructor(url, who, on, getState) {
    Object.assign(this, { url, who, on, getState });
    this.id = 0;
    this.online = false;
    this.tries = 0;
    this.last = "";
    this.lastSent = 0;
    this.timer = setInterval(() => this.sendState(), SEND_MS);
    this.connect();
  }

  connect() {
    this.on.status(this.tries ? "Reconectando..." : "Conectando...", false);
    let ws;
    try {
      ws = this.ws = new WebSocket(this.url);
    } catch {
      this.on.status("No se pudo conectar", false);
      return;
    }
    ws.onopen = () =>
      ws.send(JSON.stringify({ k: "hola", v: PROTOCOL, nombre: this.who.name, sala: this.who.room, color: this.who.color }));
    ws.onmessage = (e) => {
      let m;
      try {
        m = JSON.parse(e.data);
      } catch {
        return;
      }
      if (m.k === "e") this.on.states(m.j);
      else if (m.k === "hola") {
        this.id = m.id;
        this.online = true;
        this.tries = 0;
        this.last = "";
        this.on.hello(m.id, m.jugadores, m.nombre);
        this.on.status(`Conectado · sala ${m.sala}`, true);
      } else if (m.k === "entra") this.on.join(m.j);
      else if (m.k === "sale") this.on.leave(m.id);
      else if (m.k === "chat") this.on.chat(m.id, m.t);
      else if (m.k === "bocina") this.on.horn(m.id);
    };
    ws.onclose = (e) => {
      const was = this.online;
      this.online = false;
      if (was) this.on.hello(0, [], "");
      if (e.code === 4001) return this.stop("Hay una versión nueva del juego: recargá la página");
      if (e.code === 4002) return this.stop("La sala está llena: probá con otra");
      if (this.stopped) return;
      this.tries++;
      this.on.status("Sin conexión con el servidor. Reintentando...", false);
      const wait = Math.min(15000, 1000 * 2 ** Math.min(4, this.tries - 1));
      this.retry = setTimeout(() => this.connect(), wait * (0.8 + Math.random() * 0.4));
    };
  }

  stop(text) {
    this.stopped = true;
    clearInterval(this.timer);
    clearTimeout(this.retry);
    this.ws?.close();
    this.on.status(text, false);
  }

  send(m) {
    if (this.online && this.ws.readyState === 1) this.ws.send(JSON.stringify(m));
  }

  sendState() {
    if (!this.online || this.ws.readyState !== 1 || this.ws.bufferedAmount > 4096) return;
    const [f, a, p] = this.getState();
    const msg = JSON.stringify({ k: "e", f, a: a.map(r3), p: p.map(r3) });
    const now = performance.now();
    // Standing still costs one message per second
    if (msg === this.last && now - this.lastSent < 1000) return;
    this.last = msg;
    this.lastSent = now;
    this.ws.send(msg);
  }
}
