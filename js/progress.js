// Saved game: money, finished missions, upgrades and where the 207 was left.

const KEY = "gta-salta-partida";

export const UPGRADES = {
  motor: { name: "Motor preparado", desc: "Más aceleración y más velocidad final", prices: [45000, 90000] },
  gomas: { name: "Gomas y frenos", desc: "Dobla mejor y frena en menos metros", prices: [30000, 65000] },
};
export const REPAIR_PER_POINT = 180;

const fresh = () => ({ v: 1, money: 0, done: {}, upgrades: { motor: 0, gomas: 0 }, health: 100, pos: null, rides: 0 });

const num = (v, min, max, def) => (Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : def);

export class Progress {
  constructor(storage) {
    this.storage = storage;
    this.data = fresh();
    this.exists = this.load();
  }

  load() {
    try {
      const raw = JSON.parse(this.storage?.getItem(KEY) || "null");
      if (!raw || raw.v !== 1) return false;
      const d = fresh();
      d.money = Math.round(num(raw.money, 0, 1e9, 0));
      d.health = num(raw.health, 0, 100, 100);
      d.rides = Math.round(num(raw.rides, 0, 1e6, 0));
      for (const k of Object.keys(UPGRADES)) {
        d.upgrades[k] = Math.round(num(raw.upgrades?.[k], 0, UPGRADES[k].prices.length, 0));
      }
      for (const [id, r] of Object.entries(raw.done || {})) {
        d.done[id] = { times: Math.round(num(r?.times, 1, 1e6, 1)), best: num(r?.best, 0, 1e6, 0) };
      }
      const p = raw.pos;
      if (p && [p.x, p.z, p.yaw].every(Number.isFinite)) d.pos = { x: p.x, z: p.z, yaw: p.yaw };
      this.data = d;
      return true;
    } catch {
      return false;
    }
  }

  save() {
    try {
      this.storage?.setItem(KEY, JSON.stringify(this.data));
      this.exists = true;
    } catch {
      /* private window or storage full: keep playing without saving */
    }
  }

  reset() {
    this.data = fresh();
    this.exists = false;
    try {
      this.storage?.removeItem(KEY);
    } catch {
      /* nothing saved anyway */
    }
  }

  get money() {
    return this.data.money;
  }

  addMoney(n) {
    this.data.money = Math.max(0, Math.round(this.data.money + n));
  }

  isDone(id) {
    return !!this.data.done[id];
  }

  // Returns true when this is a new best time
  recordMission(id, seconds) {
    const r = this.data.done[id];
    if (!r) {
      this.data.done[id] = { times: 1, best: seconds };
      return true;
    }
    r.times++;
    if (seconds < r.best) {
      r.best = seconds;
      return true;
    }
    return false;
  }

  repairCost(health) {
    return Math.ceil(100 - health) * REPAIR_PER_POINT;
  }

  // Price of the next level, or null when it is already at the top
  upgradePrice(key) {
    return UPGRADES[key].prices[this.data.upgrades[key]] ?? null;
  }

  buyUpgrade(key) {
    const price = this.upgradePrice(key);
    if (price == null || price > this.money) return false;
    this.addMoney(-price);
    this.data.upgrades[key]++;
    return true;
  }

  tuning() {
    const { motor, gomas } = this.data.upgrades;
    return { power: 1 + motor * 0.16, top: 1 + motor * 0.08, grip: 1 + gomas * 0.22, brake: 1 + gomas * 0.18 };
  }
}

export const pesos = (n) => "$ " + String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
export const clock = (s) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, "0")}`;
