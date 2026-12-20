import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { WebSocket } from "ws";
import { startServer, VERSION } from "./server.mjs";

const ORIGIN = "https://juampipey32.github.io";
let s;
before(async () => (s = await startServer({ port: 0, host: "127.0.0.1", allowLocal: false, maxPerRoom: 3, maxPerIp: 12 })));
after(() => s.close());

function join(nombre, sala, extra = {}, origin = ORIGIN) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${s.port}`, { origin });
    const c = { ws, got: [], closed: null, send: (m) => ws.send(typeof m === "string" ? m : JSON.stringify(m)) };
    c.wait = async (f, ms = 2500) => {
      const t = Date.now();
      for (;;) {
        const i = c.got.findIndex(f);
        if (i >= 0) return c.got.splice(i, 1)[0];
        if (Date.now() - t > ms) throw new Error("no llegó: " + f);
        await new Promise((r) => setTimeout(r, 5));
      }
    };
    c.bye = () => new Promise((r) => (ws.once("close", r), ws.close()));
    ws.on("error", reject);
    ws.on("close", (code) => { c.closed = code; resolve(c); });
    ws.on("message", (d) => {
      const m = JSON.parse(d);
      c.got.push(m);
      if (m.k === "hola") { c.hello = m; resolve(c); }
    });
    ws.on("open", () => c.send({ k: "hola", v: VERSION, nombre, sala, color: "rojo", ...extra }));
  });
}
const state = (x, z = 0, f = 1) => ({ k: "e", f, a: [x, 1, z, 0.5, 10, 0, 0, 0], p: [x, 1, z, 0, 0] });

test("dos jugadores se ven, hablan y se despiden", async () => {
  const a = await join("Ana", "Uno");
  const b = await join("Ana", "uno");
  assert.equal(a.hello.sala, "uno");
  assert.equal(b.hello.nombre, "Ana 2");
  assert.deepEqual(b.hello.jugadores, [[a.hello.id, "Ana", "rojo"]]);
  assert.deepEqual((await a.wait((m) => m.k === "entra")).j, [b.hello.id, "Ana 2", "rojo"]);
  a.send(state(12.34567));
  const e = await b.wait((m) => m.k === "e");
  assert.equal(e.j[0][0], a.hello.id);
  assert.equal(e.j[0][3][0], 12.346);
  b.send({ k: "chat", t: "  hola\u0000\n che  " });
  assert.equal((await a.wait((m) => m.k === "chat")).t, "hola che");
  b.send({ k: "bocina" });
  await a.wait((m) => m.k === "bocina" && m.id === b.hello.id);
  await b.bye();
  assert.equal((await a.wait((m) => m.k === "sale")).id, b.hello.id);
  await a.bye();
});

test("las salas no se mezclan", async () => {
  const a = await join("A", "x1"), b = await join("B", "x2");
  a.send(state(1));
  await assert.rejects(b.wait((m) => m.k === "e", 300));
  await Promise.all([a.bye(), b.bye()]);
});

test("ignora datos rotos sin caerse ni cortar", async () => {
  const a = await join("A", "rota"), b = await join("B", "rota");
  for (const m of ["{", "null", "[]", "5", { k: "e" }, { ...state(1), f: 99 }, { ...state(1), a: [1] }, { ...state(1), p: "hola" }, state(1e9),
    '{"k":"e","f":1,"a":[1e999,0,0,0,0,0,0,0],"p":[0,0,0,0,0]}', { k: "chat", t: { a: 1 } }]) a.send(m);
  await assert.rejects(b.wait((m) => m.k === "e", 300));
  a.send(state(7));
  assert.equal((await b.wait((m) => m.k === "e")).j[0][3][0], 7);
  await Promise.all([a.bye(), b.bye()]);
});

test("el que está lejos llega una vez por segundo", async () => {
  const a = await join("A", "lejos"), b = await join("B", "lejos");
  b.send(state(5000));
  const t = setInterval(() => a.send(state(Math.random())), 40);
  await new Promise((r) => setTimeout(r, 2300));
  clearInterval(t);
  const n = b.got.filter((m) => m.k === "e").length;
  assert.ok(n >= 2 && n <= 4, `llegaron ${n}`);
  await Promise.all([a.bye(), b.bye()]);
});

test("frena el chat en catarata", async () => {
  const a = await join("A", "spam"), b = await join("B", "spam");
  for (let i = 0; i < 30; i++) a.send({ k: "chat", t: "x" + i });
  await new Promise((r) => setTimeout(r, 300));
  assert.ok(b.got.filter((m) => m.k === "chat").length <= 5);
  await Promise.all([a.bye(), b.bye()]);
});

test("rechaza otra página, otra versión, sala llena y mensajes enormes", async () => {
  await assert.rejects(join("A", "z", {}, "https://otra.example"), /403/);
  assert.equal((await join("A", "z", { v: 999 })).closed, 4001);
  const in3 = [await join("1", "llena"), await join("2", "llena"), await join("3", "llena")];
  assert.equal((await join("4", "llena")).closed, 4002);
  const big = in3[0];
  const gone = new Promise((r) => big.ws.once("close", r));
  big.send("x".repeat(5000));
  assert.equal(await gone, 1009);
  await Promise.all([in3[1].bye(), in3[2].bye()]);
  for (let i = 0; s.rooms.size && i < 100; i++) await new Promise((r) => setTimeout(r, 10));
  assert.equal(s.rooms.size, 0);
});
