// Touch controls: a stick to steer (or a wheel, or arrows), pedals you can slide between and a
// stick to walk. It only fills `state`; the game reads it every frame next to the keyboard.

const STEER_KEY = "gta-salta-volante";
const STEER_RANGE = 54; // px of thumb travel to full lock
const WHEEL_LOCK = 105; // degrees of the wheel to full lock
const STEER_MODES = ["palanca", "volante", "flechas"];
const RUN_STRETCH = 1.5; // joystick pulled this many times its radius: run
const BOTH = 18; // px around the handbrake and the pedals where a thumb presses two
const $ = (id) => document.getElementById(id);

export class TouchControls {
  constructor(onFirstTouch) {
    this.state = { steer: 0, throttle: false, brake: false, handbrake: false, sprint: false, jump: false, joyX: 0, joyY: 0 };
    this.onFirstTouch = onFirstTouch;
    this.resets = [];
    this.bindSteering();
    this.bindPedals();
    this.bindJoystick();
    this.bindHold($("t-jump"), (on) => (this.state.jump = on));
    this.arrows = { l: false, r: false };
    for (const [id, k] of [["t-left", "l"], ["t-right", "r"]]) {
      this.bindHold($(id), (on) => {
        this.arrows[k] = on;
        this.state.steer = (this.arrows.l ? 1 : 0) - (this.arrows.r ? 1 : 0);
      });
    }
    let saved = null;
    try {
      saved = localStorage.getItem(STEER_KEY);
    } catch {
      /* private mode */
    }
    this.setSteerMode(STEER_MODES.includes(saved) ? saved : "palanca");
    // A thumb left on the glass when the game loses focus must not keep the car going
    window.addEventListener("blur", () => this.reset());
    document.addEventListener("visibilitychange", () => document.hidden && this.reset());
  }

  // Everything released: opening a panel, getting in or out, losing focus
  reset() {
    for (const r of this.resets) r();
  }

  setSteerMode(mode) {
    this.reset();
    this.steerMode = mode;
    $("steer-zone").hidden = mode === "flechas";
    $("steer-stick").hidden = mode !== "palanca";
    $("steer-wheel").hidden = mode !== "volante";
    $("touch-drive").classList.toggle("with-wheel", mode === "volante");
    $("steer-arrows").hidden = mode !== "flechas";
    try {
      localStorage.setItem(STEER_KEY, mode);
    } catch {
      /* private mode */
    }
  }

  // One finger at a time over `el`, followed wherever it goes until it lifts
  track(el, { down, move, up }) {
    let pid = null;
    el.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.onFirstTouch();
      if (pid !== null) return;
      pid = e.pointerId;
      el.setPointerCapture(pid);
      down(e);
    });
    el.addEventListener("pointermove", (e) => e.pointerId === pid && move(e));
    const end = (e) => {
      if (e && e.pointerId !== pid) return;
      pid = null;
      up();
    };
    for (const t of ["pointerup", "pointercancel", "lostpointercapture"]) el.addEventListener(t, end);
    this.resets.push(() => end());
  }

  bindHold(el, set) {
    const on = (v) => {
      el.classList.toggle("pressed", v);
      set(v);
    };
    this.track(el, { down: () => on(true), move: () => {}, up: () => on(false) });
  }

  // Puts a stick under the thumb, whole on screen. Returns its centre
  float(zone, stick, e) {
    const r = stick.getBoundingClientRect(), z = zone.getBoundingClientRect();
    const half = r.width / 2;
    const x = Math.max(z.left + half + 6, e.clientX);
    const y = Math.min(z.bottom - half - 6, e.clientY);
    stick.style.transform = `translate(${x - r.left - half}px, ${y - r.top - half}px)`;
    stick.classList.add("active");
    return [x, y];
  }

  bindSteering() {
    const zone = $("steer-zone");
    const stick = $("steer-stick"), knob = $("steer-knob");
    const wheel = $("steer-wheel"), turn = $("wheel-turn");
    let x0 = 0, cx = 0, cy = 0, last = null, angle = 0;
    const steer = (v, curve) => (this.state.steer = -Math.sign(v) * Math.abs(v) ** curve); // finer near the centre
    // Where the thumb is around the wheel, in degrees. Too close to the hub it means nothing
    const around = (e) => {
      const dx = e.clientX - cx, dy = e.clientY - cy;
      return Math.hypot(dx, dy) < 16 ? null : (Math.atan2(dy, dx) * 180) / Math.PI;
    };
    this.track(zone, {
      down: (e) => {
        if (this.steerMode === "volante") {
          const r = wheel.getBoundingClientRect();
          cx = r.left + r.width / 2;
          cy = r.top + r.height / 2;
          angle = 0;
          last = around(e);
          wheel.classList.add("active");
          return;
        }
        this.float(zone, stick, e);
        x0 = e.clientX;
      },
      move: (e) => {
        if (this.steerMode === "volante") {
          const now = around(e);
          if (now !== null && last !== null) {
            const d = ((now - last + 540) % 360) - 180;
            angle = Math.max(-WHEEL_LOCK, Math.min(WHEEL_LOCK, angle + d));
          }
          last = now;
          turn.style.transform = `rotate(${angle}deg)`;
          steer(angle / WHEEL_LOCK, 1.15);
          return;
        }
        // Past full lock the centre follows the thumb, so turning back answers at once
        const d = e.clientX - x0;
        if (Math.abs(d) > STEER_RANGE) x0 = e.clientX - Math.sign(d) * STEER_RANGE;
        const v = Math.max(-1, Math.min(1, d / STEER_RANGE));
        knob.style.transform = `translateX(${v * 38}px)`;
        steer(v, 1.35);
      },
      up: () => {
        this.state.steer = 0;
        stick.style.transform = knob.style.transform = turn.style.transform = "";
        stick.classList.remove("active");
        wheel.classList.remove("active");
      },
    });
  }

  // The whole block listens, so a thumb slides from gas to brake without lifting. Resting between
  // the handbrake and the gas presses both.
  bindPedals() {
    const box = $("t-pedals");
    const pedals = [["t-gas", "throttle"], ["t-brake", "brake"], ["t-drift", "handbrake"]].map(([id, prop]) => ({ el: $(id), prop }));
    const fingers = new Map();
    const away = (r, x, y) =>
      this.steerMode === "volante" && r.height !== r.width // pedals of the wheel: rectangles
        ? Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom))
        : Math.max(0, Math.hypot(x - r.left - r.width / 2, y - r.top - r.height / 2) - r.width / 2);
    const pick = (x, y) => {
      const [gas, brake, drift] = pedals.map((p) => away(p.el.getBoundingClientRect(), x, y));
      const out = new Set();
      if (Math.min(gas, brake) === 0) return out.add(gas === 0 ? "throttle" : "brake");
      if (drift <= BOTH) out.add("handbrake");
      if (drift > 0 && Math.min(gas, brake) <= (out.size ? BOTH : 40)) out.add(gas <= brake ? "throttle" : "brake");
      return out;
    };
    const apply = () => {
      for (const { el, prop } of pedals) {
        const on = [...fingers.values()].some((s) => s.has(prop));
        this.state[prop] = on;
        el.classList.toggle("pressed", on);
      }
    };
    box.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.onFirstTouch();
      box.setPointerCapture(e.pointerId);
      fingers.set(e.pointerId, pick(e.clientX, e.clientY));
      apply();
    });
    box.addEventListener("pointermove", (e) => {
      if (!fingers.has(e.pointerId)) return;
      fingers.set(e.pointerId, pick(e.clientX, e.clientY));
      apply();
    });
    const end = (e) => fingers.delete(e.pointerId) && apply();
    for (const t of ["pointerup", "pointercancel", "lostpointercapture"]) box.addEventListener(t, end);
    this.resets.push(() => {
      fingers.clear();
      apply();
    });
  }

  // The joystick appears under the thumb, anywhere on the lower left. Pulled well past its edge, run.
  bindJoystick() {
    const zone = $("joy-zone");
    const base = $("foot-joy");
    const knob = $("foot-joy-knob");
    let cx = 0, cy = 0, maxR = 40;
    this.track(zone, {
      down: (e) => {
        maxR = base.offsetWidth * 0.36;
        [cx, cy] = this.float(zone, base, e);
      },
      move: (e) => {
        let dx = e.clientX - cx, dy = e.clientY - cy;
        const len = Math.hypot(dx, dy);
        this.state.sprint = len > maxR * RUN_STRETCH;
        base.classList.toggle("run", this.state.sprint);
        if (len > maxR) {
          dx *= maxR / len;
          dy *= maxR / len;
        }
        knob.style.transform = `translate(${dx}px, ${dy}px)`;
        this.state.joyX = dx / maxR;
        this.state.joyY = dy / maxR;
      },
      up: () => {
        base.style.transform = knob.style.transform = "";
        base.classList.remove("active", "run");
        this.state.joyX = this.state.joyY = 0;
        this.state.sprint = false;
      },
    });
  }
}
