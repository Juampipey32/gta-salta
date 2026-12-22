import { iconImage } from "./icons.js";

// The whole city on a canvas: drag, zoom, touch a place or any street. It only draws when
// something changed, so an open map costs nothing.
const BIG = new Set(["trunk", "primary", "secondary"]);
const MIN = 0.05, MAX = 2.4; // pixels per metre

export class CityMap {
  // onPick({ x, z, place }): place is one of `places`, or null for a spot anywhere
  constructor(canvas, { roads, parks }, onPick) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.onPick = onPick;
    this.view = { x: 0, z: 0, k: 0.12 };
    this.places = [];
    this.me = null;
    this.guide = null;
    this.picked = null;
    this.queued = false;

    this.big = new Path2D();
    this.small = new Path2D();
    this.tiny = new Path2D();
    this.parks = new Path2D();
    const trace = (path, pts) => pts.forEach(([x, z], i) => (i ? path.lineTo(x, z) : path.moveTo(x, z)));
    const longest = new Map();
    for (const r of roads) {
      trace(BIG.has(r.cls) ? this.big : r.cls === "service" ? this.tiny : this.small, r.pts);
      if (!r.name || r.name === "Salida") continue;
      // one label per street, on its longest straight piece... two for the avenues
      for (let i = 1; i < r.pts.length; i++) {
        const [ax, az] = r.pts[i - 1], [bx, bz] = r.pts[i];
        const len = Math.hypot(bx - ax, bz - az);
        const key = r.name + (BIG.has(r.cls) ? Math.floor(az / 1600) : "");
        if (len > (longest.get(key)?.len || 0)) {
          let a = Math.atan2(bz - az, bx - ax);
          if (Math.abs(a) > Math.PI / 2) a += Math.PI;
          longest.set(key, { name: shortName(r.name), len, x: (ax + bx) / 2, z: (az + bz) / 2, a, big: BIG.has(r.cls) });
        }
      }
    }
    this.labels = [...longest.values()].sort((a, b) => b.big - a.big || b.len - a.len);
    for (const p of parks) {
      trace(this.parks, p.pts);
      this.parks.closePath();
    }
    this.bind();
    new ResizeObserver(() => this.draw()).observe(canvas);
  }

  // Opens around the player
  show({ me, places, guide }) {
    Object.assign(this, { me, places, guide, picked: null });
    this.view = { x: me.x, z: me.z, k: 0.22 };
    this.draw();
  }

  draw() {
    if (this.queued) return;
    this.queued = true;
    requestAnimationFrame(() => {
      this.queued = false;
      this.paint();
    });
  }

  zoom(f, sx = this.w / 2, sy = this.h / 2) {
    const v = this.view;
    const k = Math.max(MIN, Math.min(MAX, v.k * f));
    // what is under the finger stays there
    v.x += (sx - this.w / 2) * (1 / v.k - 1 / k);
    v.z += (sy - this.h / 2) * (1 / v.k - 1 / k);
    v.k = k;
    this.draw();
  }

  center(p = this.me) {
    this.view.x = p.x;
    this.view.z = p.z;
    this.draw();
  }

  toScreen(x, z) {
    const v = this.view;
    return [(x - v.x) * v.k + this.w / 2, (z - v.z) * v.k + this.h / 2];
  }

  bind() {
    const el = this.canvas;
    const at = new Map();
    let moved = 0, gap = 0;
    const local = (e) => {
      const r = el.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top];
    };
    el.addEventListener("pointerdown", (e) => {
      el.setPointerCapture(e.pointerId);
      at.set(e.pointerId, local(e));
      if (at.size === 1) moved = 0;
      gap = 0;
    });
    el.addEventListener("pointermove", (e) => {
      const old = at.get(e.pointerId);
      if (!old) return;
      const now = local(e);
      at.set(e.pointerId, now);
      const share = 1 / at.size;
      const dx = (now[0] - old[0]) * share, dy = (now[1] - old[1]) * share;
      moved += Math.abs(dx) + Math.abs(dy);
      this.view.x -= dx / this.view.k;
      this.view.z -= dy / this.view.k;
      if (at.size === 2) {
        const [a, b] = [...at.values()];
        const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        moved += 20; // two fingers are never a tap
        if (gap) this.zoom(d / gap, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
        gap = d;
      }
      this.draw();
    });
    el.addEventListener("pointerup", (e) => {
      if (at.delete(e.pointerId) && !at.size && moved < 8) this.pick(...local(e));
      gap = 0;
    });
    el.addEventListener("pointercancel", (e) => at.delete(e.pointerId));
    el.addEventListener("wheel", (e) => {
      e.preventDefault();
      this.zoom(Math.exp(-e.deltaY * 0.0015), ...local(e));
    }, { passive: false });
  }

  pick(sx, sy) {
    let place = null, best = 26;
    for (const p of this.places) {
      const [x, y] = this.toScreen(p.x, p.z);
      const d = Math.hypot(x - sx, y - sy);
      if (d < best) [best, place] = [d, p];
    }
    const v = this.view;
    this.select(place || { x: v.x + (sx - this.w / 2) / v.k, z: v.z + (sy - this.h / 2) / v.k }, place);
  }

  select(p, place = p) {
    const got = this.onPick({ x: p.x, z: p.z, place });
    this.picked = got || p; // a spot moves to its nearest street
    this.draw();
  }

  paint() {
    const c = this.canvas, ctx = this.ctx, v = this.view;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.w = c.clientWidth;
    this.h = c.clientHeight;
    if (!this.w) return;
    if (c.width !== Math.round(this.w * dpr) || c.height !== Math.round(this.h * dpr)) {
      c.width = Math.round(this.w * dpr);
      c.height = Math.round(this.h * dpr);
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "#3a2e27";
    ctx.fillRect(0, 0, c.width, c.height);
    const world = () => ctx.setTransform(dpr * v.k, 0, 0, dpr * v.k, dpr * (this.w / 2 - v.x * v.k), dpr * (this.h / 2 - v.z * v.k));
    world();
    ctx.lineCap = ctx.lineJoin = "round";
    ctx.fillStyle = "#37553d";
    ctx.fill(this.parks);
    const line = (path, color, metres, px) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(metres, px / v.k);
      ctx.stroke(path);
    };
    if (v.k > 0.3) line(this.tiny, "#5d4d43", 4, 1);
    line(this.small, "#7b685b", 8, 1);
    line(this.big, "#1c1512", 20, 4.6);
    line(this.big, "#e9d9c0", 14, 2.6);
    const g = this.guide;
    if (g?.target && g.pts.length > 1) {
      const route = new Path2D();
      const from = g.pointAt(g.at || 0);
      route.moveTo(from.x, from.z);
      for (let i = (g.idx || 0) + 1; i < g.pts.length; i++) route.lineTo(...g.pts[i]);
      line(route, "#0b3b24", 26, 9);
      line(route, "#35e08a", 16, 5.5);
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.paintLabels(ctx);
    const redraw = () => this.draw();
    for (const p of this.places) this.pin(ctx, p, redraw);
    if (this.picked && !this.picked.icon) this.pin(ctx, { ...this.picked, icon: "map-pin", bg: "#fffaf0", fg: "#1c1512" }, redraw);
    if (this.me) {
      const [x, y] = this.toScreen(this.me.x, this.me.z);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(-this.me.yaw);
      ctx.beginPath();
      ctx.moveTo(0, -15);
      ctx.lineTo(11, 12);
      ctx.lineTo(0, 6);
      ctx.lineTo(-11, 12);
      ctx.closePath();
      ctx.fillStyle = "#fff";
      ctx.strokeStyle = "#1c1512";
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.fill();
      ctx.restore();
    }
    // 1 km for scale
    const bar = 1000 * v.k > 260 ? 100 : 1000;
    ctx.fillStyle = "#fffaf0";
    ctx.fillRect(16, 26, bar * v.k, 3);
    ctx.font = "650 13px Archivo, sans-serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.fillText(bar === 1000 ? "1 km" : "100 m", 16, 20);
  }

  paintLabels(ctx) {
    const v = this.view;
    const boxes = [];
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    for (const l of this.labels) {
      if (l.big ? v.k < 0.13 : v.k < 0.75) continue;
      const [x, y] = this.toScreen(l.x, l.z);
      if (x < -60 || y < -60 || x > this.w + 60 || y > this.h + 60) continue;
      ctx.font = l.big ? "750 13px Archivo, sans-serif" : "600 12px Archivo, sans-serif";
      const w = ctx.measureText(l.name).width / 2 + 6;
      const bw = Math.abs(Math.cos(l.a)) * w + 9, bh = Math.abs(Math.sin(l.a)) * w + 9;
      if (boxes.some((b) => Math.abs(b.x - x) < b.bw + bw && Math.abs(b.y - y) < b.bh + bh)) continue;
      boxes.push({ x, y, bw, bh });
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(l.a);
      ctx.strokeStyle = "#1c1512";
      ctx.lineWidth = 4;
      ctx.strokeText(l.name, 0, 0);
      ctx.fillStyle = "#fffaf0";
      ctx.fillText(l.name, 0, 0);
      ctx.restore();
    }
  }

  pin(ctx, p, redraw) {
    const [x, y] = this.toScreen(p.x, p.z);
    if (x < -30 || y < -30 || x > this.w + 30 || y > this.h + 30) return;
    const on = this.picked && this.picked.x === p.x && this.picked.z === p.z;
    const r = on ? 19 : 14;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = p.bg;
    ctx.strokeStyle = on ? "#fff" : "#1c1512";
    ctx.lineWidth = on ? 4 : 2.5;
    ctx.fill();
    ctx.stroke();
    if (p.dot) return;
    const img = iconImage(p.icon, p.fg, redraw);
    const s = r * 1.2;
    if (img.complete && img.naturalWidth) ctx.drawImage(img, x - s / 2, y - s / 2, s, s);
  }
}

const SHORT = [
  [/^Avenida del Bicentenario de la Batalla de Salta$/, "Av. del Bicentenario"],
  [/^Avenida /, "Av. "],
  [/^General /, "Gral. "],
  [/^Doctor /, "Dr. "],
  [/^Coronel /, "Cnel. "],
  [/^Monseñor /, "Mons. "],
  [/^Pasaje /, "Pje. "],
];
// As written on a street plate
export function shortName(name) {
  for (const [re, s] of SHORT) name = name.replace(re, s);
  return name;
}
