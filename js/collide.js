// Two cars seen from above as turned rectangles: { x, z, yaw, hw, hl } (half width, half length).
// Returns the way out for `a` ({ nx, nz, depth }) or null when they do not touch.
export function carContact(a, b) {
  const dx = a.x - b.x, dz = a.z - b.z;
  const reach = Math.hypot(a.hw, a.hl) + Math.hypot(b.hw, b.hl);
  if (dx * dx + dz * dz > reach * reach) return null;
  let best = null;
  for (const o of [a, b]) {
    const s = Math.sin(o.yaw), c = Math.cos(o.yaw);
    for (const [ax, az] of [[c, -s], [s, c]]) {
      const span = (q) => {
        const qs = Math.sin(q.yaw), qc = Math.cos(q.yaw);
        return q.hw * Math.abs(ax * qc - az * qs) + q.hl * Math.abs(ax * qs + az * qc);
      };
      const gap = dx * ax + dz * az;
      const depth = span(a) + span(b) - Math.abs(gap);
      if (depth <= 0) return null;
      if (!best || depth < best.depth) {
        const side = gap < 0 ? -1 : 1;
        best = { nx: ax * side, nz: az * side, depth };
      }
    }
  }
  return best;
}

// Body of the 207, without the mirrors
export const MY_CAR = { hw: 0.84, hl: 1.95 };
