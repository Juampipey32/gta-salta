// Multiplayer relay. Every player simulates their own car; this server checks what arrives and
// passes it on to the others in the same room. It keeps nothing on disk.
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";
import { WebSocketServer } from "ws";

export const VERSION = 1; // bump together with PROTOCOL in js/net.js
const COLORS = ["negro", "blanco", "rojo", "azul", "verde", "amarillo"];
const TICK = 66; // ms between updates
const NEAR = 650; // metres: closer players get every update, the rest one per second
const LIMIT = 20000; // the map is far smaller than this

const clean = (v, max) =>
  String(v ?? "")
    .replace(/[\p{C}\p{Zl}\p{Zp}]/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max)
    .trim();
export const cleanRoom = (v) => String(v ?? "").toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 20) || "salta";

// [x, y, z, yaw, speed, ...]: all finite and in range, rounded to save bytes
function numbers(a, n) {
  if (!Array.isArray(a) || a.length !== n) return null;
  const out = [];
  for (const v of a) {
    if (typeof v !== "number" || !Number.isFinite(v) || Math.abs(v) > LIMIT) return null;
    out.push(Math.round(v * 1000) / 1000);
  }
  return out;
}

// Tokens refill with time; take() says whether there was one left
function bucket(perSecond, burst) {
  let left = burst, last = performance.now();
  return () => {
    const now = performance.now();
    left = Math.min(burst, left + ((now - last) / 1000) * perSecond);
    last = now;
    if (left < 1) return false;
    left--;
    return true;
  };
}

export function startServer({
  port = 8211,
  host = "0.0.0.0",
  origins = ["https://juampipey32.github.io"],
  allowLocal = true,
  behindProxy = false,
  maxPerRoom = 24,
  maxTotal = 200,
  maxPerIp = 16, // phones on one carrier often share an address
} = {}) {
  const rooms = new Map(); // code -> Map(id -> player)
  const perIp = new Map();
  const started = Date.now();
  let nextId = 1;
  let total = 0;

  const http = createServer((req, res) => {
    if (req.method === "GET" && req.url === "/salud") {
      res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
      res.end(JSON.stringify({ ok: true, version: VERSION, jugadores: total, segundos: Math.round((Date.now() - started) / 1000) }));
      return;
    }
    res.writeHead(404).end();
  });

  const originOk = (o) => {
    if (origins.includes("*") || origins.includes(o)) return true;
    if (!allowLocal) return false;
    try {
      return ["localhost", "127.0.0.1"].includes(new URL(o).hostname);
    } catch {
      return false;
    }
  };
  const ipOf = (req) => {
    // the proxy appends the address it saw, so only the last one can be trusted
    const f = behindProxy && req.headers["x-forwarded-for"];
    return (f && String(f).split(",").pop().trim()) || req.socket.remoteAddress;
  };

  const wss = new WebSocketServer({ noServer: true, maxPayload: 2048, perMessageDeflate: false });
  http.on("upgrade", (req, socket, head) => {
    socket.on("error", () => {});
    const deny = (code) => socket.end(`HTTP/1.1 ${code}\r\nConnection: close\r\n\r\n`);
    if (!originOk(req.headers.origin)) return deny("403 Forbidden");
    if (total >= maxTotal) return deny("503 Service Unavailable");
    if ((perIp.get(ipOf(req)) || 0) >= maxPerIp) return deny("429 Too Many Requests");
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req));
  });

  const send = (ws, msg) => {
    // a phone with no signal must not pile up old positions here
    if (ws.readyState === 1 && ws.bufferedAmount < 256 * 1024) ws.send(typeof msg === "string" ? msg : JSON.stringify(msg));
  };
  const toRoom = (room, msg, except) => {
    const s = JSON.stringify(msg);
    for (const p of room.values()) if (p !== except) send(p.ws, s);
  };

  wss.on("connection", (ws, req) => {
    const ip = ipOf(req);
    total++;
    perIp.set(ip, (perIp.get(ip) || 0) + 1);
    let me = null, room = null, code = null;
    const any = bucket(40, 80);
    const chat = bucket(0.5, 4);
    const horn = bucket(2, 4);
    ws.alive = true;
    ws.on("pong", () => (ws.alive = true));
    ws.on("error", () => {});
    const hello = setTimeout(() => ws.close(4000, "sin saludo"), 8000);

    ws.on("message", (data, binary) => {
      if (binary || !any()) return;
      let m;
      try {
        m = JSON.parse(data);
      } catch {
        return;
      }
      if (!m || typeof m !== "object") return;

      if (!me) {
        if (m.k !== "hola") return;
        if (m.v !== VERSION) return ws.close(4001, "version");
        code = cleanRoom(m.sala);
        room = rooms.get(code);
        if (room && room.size >= maxPerRoom) {
          room = null;
          return ws.close(4002, "sala llena");
        }
        if (!room) rooms.set(code, (room = new Map()));
        clearTimeout(hello);
        let name = clean(m.nombre, 16) || "Salteño";
        const used = new Set([...room.values()].map((p) => p.name));
        for (let i = 2, base = name.slice(0, 13); used.has(name); i++) name = `${base} ${i}`;
        me = { id: nextId++, ws, name, color: COLORS.includes(m.color) ? m.color : "negro", state: null, at: 0, sent: new Map() };
        send(ws, { k: "hola", id: me.id, sala: code, nombre: name, jugadores: [...room.values()].map((p) => [p.id, p.name, p.color]) });
        toRoom(room, { k: "entra", j: [me.id, me.name, me.color] });
        room.set(me.id, me);
        return;
      }

      if (m.k === "e") {
        const car = numbers(m.a, 8), foot = numbers(m.p, 5);
        if (!car || !foot || !Number.isInteger(m.f) || m.f < 0 || m.f > 63) return;
        me.state = [m.f, car, foot];
        me.at = performance.now();
      } else if (m.k === "chat") {
        const text = clean(m.t, 120);
        if (text && chat()) toRoom(room, { k: "chat", id: me.id, t: text });
      } else if (m.k === "bocina") {
        if (horn()) toRoom(room, { k: "bocina", id: me.id }, me);
      }
    });

    ws.on("close", () => {
      clearTimeout(hello);
      total--;
      const n = perIp.get(ip) - 1;
      if (n > 0) perIp.set(ip, n);
      else perIp.delete(ip);
      if (!me) return;
      room.delete(me.id);
      for (const p of room.values()) p.sent.delete(me.id);
      if (room.size) toRoom(room, { k: "sale", id: me.id });
      else rooms.delete(code);
    });
  });

  const where = (p) => (p.state[0] & 1 ? p.state[1] : p.state[2]);
  const tick = setInterval(() => {
    const now = performance.now();
    for (const room of rooms.values()) {
      if (room.size < 2) continue;
      for (const p of room.values()) {
        const j = [];
        for (const o of room.values()) {
          if (o === p || !o.state) continue;
          const last = p.sent.get(o.id);
          if (last?.at === o.at) continue; // nothing new
          if (p.state && last && now - last.now < 1000) {
            const a = where(p), b = where(o);
            if (Math.hypot(a[0] - b[0], a[2] - b[2]) > NEAR) continue;
          }
          p.sent.set(o.id, { at: o.at, now });
          j.push([o.id, Math.round(o.at), ...o.state]);
        }
        if (j.length) send(p.ws, { k: "e", j });
      }
    }
  }, TICK);

  // Connections that died without saying so
  const beat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.alive) {
        ws.terminate();
        continue;
      }
      ws.alive = false;
      ws.ping();
    }
  }, 15000);

  return new Promise((resolve, reject) => {
    http.once("error", reject);
    http.listen(port, host, () =>
      resolve({
        port: http.address().port,
        rooms,
        close() {
          clearInterval(tick);
          clearInterval(beat);
          for (const ws of wss.clients) ws.terminate();
          http.closeAllConnections();
          return new Promise((r) => http.close(r));
        },
      })
    );
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const e = process.env;
  const s = await startServer({
    port: Number(e.PUERTO) || 8211,
    host: e.DIRECCION || "0.0.0.0",
    origins: (e.ORIGENES || "https://juampipey32.github.io").split(",").map((v) => v.trim()),
    allowLocal: e.LOCAL !== "0",
    behindProxy: e.PROXY === "1",
  });
  console.log(`Servidor de GTA Salta escuchando en el puerto ${s.port}`);
  for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => s.close().then(() => process.exit(0)));
}
