export class Minimap {
  constructor(canvas, worldData) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.worldData = worldData;
    this.roads = worldData.roads;
    this.routePts = worldData.route.pts;
    this.cosalta = worldData.anchors.cosalta;
    this.home = worldData.anchors.home;
    this.guemes = worldData.anchors.guemes;
  }

  render(px, pz, pyaw, carX, carZ, inCar, trafficVehicles) {
    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const scale = 0.42; // ~190m radius visible on minimap

    ctx.clearRect(0, 0, w, h);

    // GTA-style dark radar background
    ctx.fillStyle = "#11161f";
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
      ctx.strokeStyle = isAve ? "#465164" : "#2b3340";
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

    // Draw GPS Route (from nearest route point ahead to Cosalta)
    let closestIdx = 0;
    let bestDistSq = Infinity;
    for (let i = 0; i < this.routePts.length; i++) {
      const dx = this.routePts[i][0] - px;
      const dz = this.routePts[i][1] - pz;
      const d = dx * dx + dz * dz;
      if (d < bestDistSq) {
        bestDistSq = d;
        closestIdx = i;
      }
    }

    ctx.strokeStyle = "#b066ff";
    ctx.lineWidth = 4.2;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    for (let i = closestIdx; i < this.routePts.length; i++) {
      const rx = (this.routePts[i][0] - px) * scale;
      const rz = (this.routePts[i][1] - pz) * scale;
      ctx.lineTo(rx, rz);
    }
    ctx.stroke();

    // Nearby traffic dots
    ctx.fillStyle = "rgba(215, 224, 240, 0.72)";
    for (const v of trafficVehicles) {
      const rx = (v.x - px) * scale;
      const rz = (v.z - pz) * scale;
      if (rx * rx + rz * rz < cx * cx) {
        ctx.fillRect(rx - 1.5, rz - 1.5, 3, 3);
      }
    }

    // Parked Peugeot 207 marker when on foot
    if (!inCar) {
      const cxCar = (carX - px) * scale;
      const czCar = (carZ - pz) * scale;
      ctx.fillStyle = "#36b6ff";
      ctx.beginPath();
      ctx.arc(cxCar, czCar, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // Clamped edge icons for Cosalta (Destination) and Home
    const drawEdgePin = (wx, wz, label, bg, fg) => {
      const rx = (wx - px) * scale;
      const rz = (wz - pz) * scale;
      const dist = Math.hypot(rx, rz);
      const maxR = Math.min(cx, cy) - 12;
      const clampedR = Math.min(dist, maxR);
      const ang = Math.atan2(rz, rx);
      const ix = Math.cos(ang) * clampedR;
      const iy = Math.sin(ang) * clampedR;

      ctx.save();
      ctx.translate(ix, iy);
      ctx.rotate(-pyaw); // Keep letter upright
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.arc(0, 0, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#11161f";
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = fg;
      ctx.font = "900 10px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, 0, 0.5);
      ctx.restore();
    };

    drawEdgePin(this.home.x, this.home.z, "H", "#39d98a", "#081410");
    drawEdgePin(this.cosalta.x, this.cosalta.z, "C", "#ffcb36", "#1a1200");

    ctx.restore();

    // Player direction arrow fixed at center pointing UP
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#0b0f17";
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
    ctx.fillStyle = "#ff5b69";
    ctx.font = "900 10px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("N", nx, ny);
  }
}
