// Fake players for testing: node bots.mjs [how many] [room] [x] [z] [url]
// The first one walks in circles, the rest drive in circles around the point.
import { WebSocket } from "ws";
import { VERSION } from "./server.mjs";

const [n = 3, sala = "prueba", x = 0, z = 0, url = "ws://127.0.0.1:8211"] = process.argv.slice(2);
const colors = ["rojo", "blanco", "azul", "amarillo", "verde", "negro"];
const y = Number(process.env.ALTURA) || 0;

for (let i = 0; i < Number(n); i++) {
  const ws = new WebSocket(url, { origin: "http://localhost:8207" });
  const r = i ? 9 + i * 4 : 4;
  const speed = i ? 7 + i : 1.5;
  ws.on("open", () => {
    ws.send(JSON.stringify({ k: "hola", v: VERSION, nombre: `Bot ${i + 1}`, sala, color: colors[i % colors.length] }));
    const t0 = performance.now();
    setInterval(() => {
      const a = (((performance.now() - t0) / 1000) * speed) / r + i;
      const px = +x + Math.cos(a) * r, pz = +z + Math.sin(a) * r;
      const yaw = Math.atan2(Math.sin(a), -Math.cos(a)); // forward is (-sin, -cos)
      const car = i ? [px, y, pz, yaw, speed, -0.15, 0, 0] : [+x, y, +z, 0, 0, 0, 0, 0];
      const foot = [px, y, pz, yaw, i ? 0 : speed];
      ws.send(JSON.stringify({ k: "e", f: i ? 1 + 8 + 32 : 32, a: car, p: foot }));
    }, 66);
  });
  ws.on("message", (d) => {
    const m = JSON.parse(d);
    if (m.k === "chat" && !m.t.startsWith("eco")) if (i === 0) ws.send(JSON.stringify({ k: "chat", t: "eco: " + m.t }));
  });
  ws.on("close", (c) => console.log("bot", i + 1, "cerrado", c));
  ws.on("error", (e) => console.log("bot", i + 1, e.message));
}
