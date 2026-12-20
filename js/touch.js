// Touch controls: sliding steering wheel (or arrows), pedals you can slide between and a floating
// joystick. It only fills `state`; the game reads it every frame next to the keyboard.

const STEER_KEY = "gta-salta-volante";
const STEER_RANGE = 62; // px of thumb travel to full lock
const RUN_STRETCH = 1.5; // joystick pulled this many times its radius: run
const $ = (id) => document.getElementById(id);

export class TouchControls {
  constructor(onFirstTouch) {
    this.state = { steer: 0, throttle: false, brake: false, handbrake: false, sprint: false, jump: false, joyX: 0, joyY: 0 };
    this.onFirstTouch = onFirstTouch;
    this.resets = [];
    this.bindWheel();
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
    this.setSteerMode(saved === "flechas" ? "flechas" : "deslizar");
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
    $("steer-zone").hidden = mode !== "deslizar";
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

  // The wheel is centred where the thumb lands. Past full lock the centre follows it, so turning
  // back answers at once.
  bindWheel() {
    const zone = $("steer-zone");
    const knob = $("steer-knob");
    let x0 = 0;
    const show = (v) => {
      knob.style.transform = `translateX(${v * 50}px)`;
      zone.classList.toggle("active", v !== 0);
    };
    this.track(zone, {
      down: (e) => {
        x0 = e.clientX;
        zone.classList.add("active");
      },
      move: (e) => {
        const d = e.clientX - x0;
        if (Math.abs(d) > STEER_RANGE) x0 = e.clientX - Math.sign(d) * STEER_RANGE;
        const v = Math.max(-1, Math.min(1, d / STEER_RANGE));
        this.state.steer = -Math.sign(v) * Math.abs(v) ** 1.35; // finer near the centre
        show(v);
      },
      up: () => {
        this.state.steer = 0;
        show(0);
      },
    });
  }

  // The whole block listens, so a thumb slides from gas to brake without lifting. The drift
  // button overlaps its neighbours a little: resting between it and the gas presses both.
  bindPedals() {
    const box = $("t-pedals");
    const pedals = [["t-gas", "throttle"], ["t-brake", "brake"], ["t-drift", "handbrake"]].map(([id, prop]) => ({ el: $(id), prop }));
    const fingers = new Map();
    const away = (r, x, y) => Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
    const pick = (x, y) => {
      const [gas, brake, drift] = pedals.map((p) => away(p.el.getBoundingClientRect(), x, y));
      const out = new Set();
      if (drift <= 9) out.add("handbrake");
      if (drift > 0 && Math.min(gas, brake) <= (out.size ? 9 : 40)) out.add(gas <= brake ? "throttle" : "brake");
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
        const r = base.getBoundingClientRect();
        const z = zone.getBoundingClientRect();
        maxR = r.width * 0.36;
        const half = r.width / 2;
        // whole ring on screen
        cx = Math.max(z.left + half + 6, e.clientX);
        cy = Math.min(z.bottom - half - 6, e.clientY);
        base.style.transform = `translate(${cx - r.left - half}px, ${cy - r.top - half}px)`;
        base.classList.add("active");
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
