import { iconImage } from "./icons.js";

const SIZE = 144; // drawing units; the canvas has twice the pixels

export class Minimap {
  constructor(canvas, worldData) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.worldData = worldData;
    this.roads = worldData.roads;
    this.home = worldData.anchors.home;
  }

  render(px, pz, pyaw, carX, carZ, inCar, trafficVehicles, guide = null, pins = [], players = []) {
    const ctx = this.ctx;
    const w = SIZE;
    const h = SIZE;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const scale = 0.42; // ~190m radius visible on minimap

    const ratio = this.canvas.width / SIZE;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);

    // Same colours as the big map
    ctx.fillStyle = "#3a2e27";
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    ctx.translate(cx, cy);
    // Rotate map so player heading points UP on minimap
    ctx.rotate(pyaw);

    // Draw real Salta streets within ~420m radius
    const maxRangeSq = 460 * 460;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    for (const r of this.roads) {
      const p0 = r.pts[0];
      const dx0 = p0[0] - px;
      const dz0 = p0[1] - pz;
      if (dx0 * dx0 + dz0 * dz0 > maxRangeSq * 1.8) continue;

      const isAve = r.cls === "trunk" || r.cls === "primary" || r.cls === "secondary";
      ctx.strokeStyle = isAve ? "#e9d9c0" : "#7b685b";
      ctx.lineWidth = isAve ? 5.2 : 2.6;
      ctx.beginPath();
      for (let i = 0; i < r.pts.length; i++) {
        const rx = (r.pts[i][0] - px) * scale;
        const rz = (r.pts[i][1] - pz) * scale;
        if (i === 0) ctx.moveTo(rx, rz);
        else ctx.lineTo(rx, rz);
      }
      ctx.stroke();
    }

    // GPS route still ahead
    if (guide?.target && guide.pts.length > 1) {
      ctx.strokeStyle = "#35e08a";
      ctx.lineWidth = 5;
      ctx.beginPath();
      const p0 = guide.pointAt(guide.at);
      ctx.moveTo((p0.x - px) * scale, (p0.z - pz) * scale);
      for (let i = guide.idx + 1; i < guide.pts.length; i++) {
        ctx.lineTo((guide.pts[i][0] - px) * scale, (guide.pts[i][1] - pz) * scale);
        if (guide.cum[i] - guide.at > 900) break;
      }
      ctx.stroke();
    }

    // Nearby traffic dots
    ctx.fillStyle = "#1c1512";
    for (const v of trafficVehicles) {
      const rx = (v.x - px) * scale;
      const rz = (v.z - pz) * scale;
      if (rx * rx + rz * rz < cx * cx) {
        ctx.fillRect(rx - 1.5, rz - 1.5, 3, 3);
      }
    }

    // Round pins with an icon; the ones with `edge` wait on the rim when they are further away
    const pin = (p) => {
      let x = (p.x - px) * scale;
      let y = (p.z - pz) * scale;
      const d = Math.hypot(x, y);
      const max = cx - 11;
      if (d > max) {
        if (!p.edge) return;
        x *= max / d;
        y *= max / d;
      }
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(-pyaw); // upright
      ctx.fillStyle = p.bg;
      ctx.strokeStyle = "#1c1512";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, 8.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      const img = iconImage(p.icon, p.fg);
      if (img.complete && img.naturalWidth) ctx.drawImage(img, -5.5, -5.5, 11, 11);
      ctx.restore();
    };
    pin({ x: this.home.x, z: this.home.z, icon: "house", bg: "#b3122a", fg: "#fffaf0", edge: true });
    if (!inCar) pin({ x: carX, z: carZ, icon: "car-front", bg: "#fffaf0", fg: "#1c1512", edge: true });
    for (const p of pins) pin(p);
    for (const p of players) pin({ ...p, icon: "users", bg: "#35e08a", fg: "#1c1512", edge: true });

    ctx.restore();

    // Player direction arrow fixed at center pointing UP
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#1c1512";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -7.5);
    ctx.lineTo(5.5, 6);
    ctx.lineTo(0, 3);
    ctx.lineTo(-5.5, 6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // North indicator on rim
    const nAng = pyaw - Math.PI / 2;
    const nx = cx + Math.cos(nAng) * (cx - 9);
    const ny = cy + Math.sin(nAng) * (cy - 9);
    ctx.fillStyle = "#fffaf0";
    ctx.font = "850 12px Archivo, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("N", nx, ny);
  }
}
