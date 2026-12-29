// Missions: the list, and the manager that runs one at a time.
// No three.js and no DOM here: main.js listens through the `host` callbacks.
//
// A mission is a list of steps. Each step has a place (`at`, snapped to the nearest street) and:
//   foot    you have to get out of the car and walk to it
//   pass    drive through it (a checkpoint); otherwise the car has to stop there
//   pace    average speed in m/s the clock allows for that leg; no pace = no hurry
//   extra   seconds added on top (getting out, ringing the bell...)
//   say     what is said when you get there
//   get     what to do there on foot, if it is not handing something over
// A mission with `cold` has no clock: the cargo warms up from `from` to `max` degrees in the time the
// legs with a pace allow, and hits warm it up too. Each degree left at the end pays `perDegree`.
// To add a mission, add an entry here: the GPS, markers, clock, pay and saving work on their own.

export const TALLER = { at: [644, -1788], name: "Taller Reyes Católicos" };

export const MISSIONS = [
  {
    id: "cosalta",
    title: "A laburar en Cosalta",
    desc: "Cruzá la ciudad desde Los Azahares 69 hasta Los Lanceros 1450.",
    start: "home",
    pay: 12000,
    timeRate: 60,
    late: "half", // the first one can't be lost on time: being late only pays less
    streets: [
      ["Reyes Católicos", "Bajando por Av. Reyes Católicos"],
      ["Bicentenario", "Av. del Bicentenario. A tu izquierda, el Monumento a Güemes"],
      ["Paraguay", "Av. Paraguay: recta final hacia Cosalta"],
      ["Los Lanceros", "¡Llegando! Estacioná en el marcador amarillo"],
    ],
    steps: [{ at: "cosalta", label: "Cosalta", text: "Manejá hasta Cosalta, Los Lanceros 1450", pace: 15, extra: 20 }],
    end: "Llegaste al laburo en tu Peugeot 207 negro.",
  },
  {
    id: "reparto",
    title: "Reparto de Cosalta",
    desc: "Cargá lácteos en la planta y repartilos en cuatro almacenes sin cortar la cadena de frío.",
    needs: ["cosalta"],
    start: "cosaltaPatio",
    pay: 24000,
    cargo: true,
    cold: { from: 3, max: 10, perDegree: 1500 },
    intro: "Encargado: «Tengo cuatro pedidos y el camión en el taller. ¿Te animás con el 207?»",
    steps: [
      { at: "cosaltaDeposito", foot: true, get: "cargá los cajones", label: "Depósito", text: "Cargá los cajones en el depósito", say: "Encargado: «Salen a 3 grados. Si pasan los 10, no te los recibe nadie»" },
      { at: [-900, 2130], foot: true, label: "Almacén Arenales", text: "Primer pedido: el almacén de barrio Arenales", pace: 10, extra: 40, say: "Almacenera: «¡Por fin! Ya no me quedaba ni un sachet»" },
      { at: [-594, 2470], foot: true, label: "Despensa Ceferino", text: "Segundo pedido: la despensa de Plaza Ceferino", pace: 10, extra: 35, say: "Despensero: «El dulce de leche no llega ni a la góndola»" },
      { at: [207, 444], foot: true, label: "Kiosco del parque", text: "Tercer pedido: el kiosco del Parque San Martín", pace: 10, extra: 35, say: "Kiosquera: «Yogur para los changos que salen de la escuela»" },
      { at: [-777, -429], foot: true, label: "Almacén Belgrano", text: "Último pedido: el almacén de Plaza Belgrano", pace: 10, extra: 35 },
    ],
    end: "Cuatro pedidos entregados y la cadena de frío intacta.",
  },
  {
    id: "remis",
    title: "Remís trucho",
    desc: "Tres pasajeros esperando y ninguno tiene paciencia.",
    needs: ["cosalta"],
    start: [448, 515],
    pay: 18000,
    timeRate: 50,
    intro: "Doña Rosa: «A la Plaza 9 de Julio, m'hijo, que llego tarde a misa»",
    steps: [
      { at: [-588, -86], label: "Plaza 9 de Julio", text: "Llevá a Doña Rosa a la Plaza 9 de Julio", pace: 11.5, extra: 20, say: "Doña Rosa: «Dios te lo pague... y yo también»" },
      { at: [-627, -1388], label: "Estación", text: "Buscá al turista en la estación de tren", pace: 11.5, extra: 15, say: "Turista: «¿El monumento queda lejos? Tengo sólo un ratito»" },
      { at: [524, -456], label: "Monumento", text: "Llevá al turista al Monumento a Güemes", pace: 11.5, extra: 15, say: "Turista: «¡Espectacular! Quedate con el vuelto»" },
      { at: [247, -985], label: "Pasajero", text: "Levantá al último pasajero", pace: 11.5, extra: 15, say: "Changuito: «A Tres Cerritos, que mi vieja me mata»" },
      { at: [1126, -1996], label: "Tres Cerritos", text: "Llevalo a la Plaza Gabriela Mistral", pace: 11.5, extra: 15, say: "Changuito: «¡Sos un crack!»" },
    ],
    end: "Tres pasajeros, tres viajes cobrados. Ya podés hacer remís libre cuando quieras.",
  },
  {
    id: "empanadas",
    title: "Empanadas calientes",
    desc: "Cuatro docenas para repartir a pie de puerta antes de que se enfríen.",
    needs: ["cosalta"],
    start: [-643, 394],
    pay: 20000,
    timeRate: 60,
    intro: "Cocinera: «Cuatro docenas. Si llegan frías no las cobro yo, las pagás vos»",
    steps: [
      { at: [-557, -150], foot: true, label: "Catedral", text: "Primera docena: la Catedral", pace: 9, extra: 30, say: "«Que Dios bendiga esas empanadas»" },
      { at: [-535, -640], foot: true, label: "Hospital", text: "Segunda docena: la guardia del hospital", pace: 9, extra: 30, say: "«¡Doce horas de guardia esperando esto!»" },
      { at: [-676, -842], foot: true, label: "Plaza Güemes", text: "Tercera docena: Plaza Güemes", pace: 9, extra: 30, say: "«¿Trajiste llajua?»" },
      { at: [-627, -1388], foot: true, label: "Estación", text: "Última docena: la estación de tren", pace: 9, extra: 30, say: "«Justo, justo. Todavía queman»" },
    ],
    end: "Repartiste las cuatro docenas y llegaron calientes.",
  },
  {
    id: "martearena",
    title: "Todos al Martearena",
    desc: "Juntá a los muchachos y llegá al estadio antes de que empiece el partido.",
    needs: ["remis"],
    start: [668, -3165],
    pay: 28000,
    timeRate: 70,
    intro: "El Negro: «¡Metele que empieza! Faltan el Chato y el Gordo»",
    steps: [
      { at: [-741, -2164], label: "El Chato", text: "Pasá a buscar al Chato por Plaza Bolívar", pace: 12.3, extra: 15, say: "El Chato: «¿Trajeron las entradas? ...yo tampoco»" },
      { at: [207, 444], label: "El Gordo", text: "Levantá al Gordo en el Parque San Martín", pace: 12.3, extra: 15, say: "El Gordo: «Pará que termino el choripán»" },
      { at: [-1257, 3330], label: "Estadio", text: "¡Al Estadio Martearena!", pace: 12.3, extra: 15, say: "«¡Vamos, vamos que ya salieron!»" },
    ],
    end: "Entraron justo cuando salían los equipos.",
  },
  {
    id: "picada",
    title: "Picada del Bicentenario",
    desc: "Vuelta nocturna por las avenidas. Pasá por todos los puntos de control.",
    needs: ["empanadas"],
    start: [384, -1680],
    pay: 30000,
    timeRate: 150,
    time: "night",
    intro: "«Una vuelta, sin frenar y sin llorar. ¡Dale gas!»",
    steps: [
      { at: [524, -456], pass: true, label: "1", text: "Punto 1 de 5: Monumento a Güemes", pace: 14, extra: 12 },
      { at: [526, 529], pass: true, label: "2", text: "Punto 2 de 5: Av. Hipólito Yrigoyen", pace: 14, extra: 4 },
      { at: [-643, 394], pass: true, label: "3", text: "Punto 3 de 5: Av. San Martín", pace: 14, extra: 4 },
      { at: [-627, -1060], pass: true, label: "4", text: "Punto 4 de 5: Av. Entre Ríos", pace: 14, extra: 4 },
      { at: [384, -1680], pass: true, label: "Meta", text: "¡A la meta! Av. del Bicentenario", pace: 14, extra: 4 },
    ],
    end: "Nadie en Salta dobla como vos.",
  },
  {
    id: "virgen",
    title: "Peregrino del cerro",
    desc: "Subí a la Virgen del Cerro con una imagen de yeso. Un golpe fuerte y se rompe.",
    needs: ["martearena", "picada"],
    start: [1642, -2096],
    pay: 45000,
    timeRate: 60,
    fragile: 18, // points of car health you may lose
    time: "morning",
    intro: "Peregrina: «Es de mi abuela, es de yeso. Despacito por las piedras»",
    steps: [
      { at: [2242, -3293], label: "Virgen del Cerro", text: "Subí con cuidado por el acceso a la Virgen del Cerro", pace: 9, extra: 25, say: "Peregrina: «Llegó enterita. Ahora a bendecirla a la Catedral»" },
      { at: [-588, -86], label: "Catedral", text: "Bajá la imagen hasta la Catedral", pace: 10, extra: 25 },
    ],
    end: "La imagen llegó sana y salva. Salta entera habla de vos.",
  },
];

// Places for the endless taxi rides
export const RIDE_PLACES = [
  [448, 515, "la Terminal"],
  [-588, -86, "la Plaza 9 de Julio"],
  [-627, -1388, "la estación de tren"],
  [524, -456, "el Monumento a Güemes"],
  [1126, -1996, "la Plaza Gabriela Mistral"],
  [-676, -842, "la Plaza Güemes"],
  [-777, -429, "la Plaza Belgrano"],
  [207, 444, "el Parque San Martín"],
  [-741, -2164, "la Plaza Simón Bolívar"],
  [668, -3165, "la Rotonda de Tres Cerritos"],
  [-2070, -1009, "la Plaza Evita"],
  [-594, 2470, "la Plaza Ceferino"],
  [-1444, 2248, "el Parque Los Sauces"],
  [384, -1680, "la Plaza Isabel la Católica"],
  [-1257, 3330, "el Estadio Martearena"],
];
const RIDERS = ["Una señora con bolsas", "Un estudiante", "Un turista", "Un mozo que sale de turno", "Una enfermera", "Un gaucho", "Una pareja", "Un músico con bombo"];

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export function makeRide(px, pz, random = Math.random) {
  const pick = (list) => list[Math.floor(random() * list.length)];
  const d = (p) => Math.hypot(p[0] - px, p[1] - pz);
  const from = pick(RIDE_PLACES.slice().sort((a, b) => d(a) - d(b)).slice(0, 4));
  const far = RIDE_PLACES.filter((p) => Math.hypot(p[0] - from[0], p[1] - from[1]) > 900);
  const to = pick(far);
  const who = pick(RIDERS);
  return {
    id: "ride",
    title: "Remís libre",
    ride: true,
    pay: 0, // set from the real distance when it starts
    timeRate: 25,
    steps: [
      { at: [from[0], from[1]], label: "Pasajero", text: `Pasá a buscar el viaje por ${from[2]}`, say: `${who}: «Hasta ${to[2]}, por favor»` },
      { at: [to[0], to[1]], label: "Destino", text: `Viaje hasta ${to[2]}`, pace: 9.5, extra: 20 },
    ],
    end: `Dejaste el pasaje en ${to[2]}.`,
  };
}

// host: { toast(text, ms), result(info), started(def), step(), setTime(key) }
export class MissionManager {
  constructor({ router, progress, world, host }) {
    this.router = router;
    this.progress = progress;
    this.host = host;
    this.blocked = world.resolveBuildingCollision
      ? (x, z) => world.resolveBuildingCollision(x, z, 0.6).hit
      : null;
    this.fixed = {
      home: { ...world.spawnCarPos, foot: false },
      cosalta: { x: world.missionTarget.x, z: world.missionTarget.z, yaw: 0, foot: false },
      ...world.cosaltaYard, // cosaltaPatio, cosaltaDeposito
    };
    this.active = null;
    this.starts = new Map(MISSIONS.map((m) => [m.id, this.place(m.start)]));
    this.taller = this.place(TALLER.at);
  }

  place(at, foot = false) {
    if (typeof at === "string") return this.fixed[at];
    return this.router.spot(at[0], at[1], { foot, blocked: this.blocked });
  }

  isUnlocked(m) {
    return (m.needs || []).every((id) => this.progress.isDone(id));
  }

  available() {
    return MISSIONS.filter((m) => this.isUnlocked(m));
  }

  get ridesUnlocked() {
    return this.progress.isDone("remis");
  }

  // from: where the player is now ({x, z}), health: of the car
  start(def, from, health) {
    const steps = def.steps.map((s) => ({ ...s, pos: this.place(s.at, !!s.foot) }));
    let prev = from;
    for (const s of steps) {
      const r = this.router.route(prev.x, prev.z, s.pos.x, s.pos.z);
      s.len = r ? r.len : dist(prev, s.pos);
      s.time = s.pace ? Math.round(s.len / s.pace + (s.extra || 0)) : 0;
      prev = s.pos;
    }
    let pay = def.pay;
    if (def.ride) pay = 2500 + Math.round((steps[1].len * 3) / 100) * 100;
    else if (this.progress.isDone(def.id)) pay = Math.round(pay * 0.5);
    this.active = {
      def,
      steps,
      pay,
      i: 0,
      timeLeft: steps[0].time,
      timed: !def.cold && steps[0].time > 0,
      temp: def.cold?.from,
      warming: def.cold ? (def.cold.max - def.cold.from) / steps.reduce((t, s) => t + s.time, 0) : 0,
      health,
      loaded: false, // the cargo is in the car
      late: false,
      elapsed: 0,
      healthStart: health,
      topSpeed: 0,
      seen: new Set(),
    };
    this.host.started?.(def);
    if (def.time) this.host.setTime?.(def.time);
    if (def.intro) this.host.toast?.(def.intro, 5200);
    return this.active;
  }

  get step() {
    return this.active ? this.active.steps[this.active.i] : null;
  }

  cancel() {
    this.active = null;
  }

  fail(reason) {
    const a = this.active;
    if (!a) return;
    this.active = null;
    this.host.result?.({ ok: false, def: a.def, reason, elapsed: a.elapsed, healthStart: a.healthStart });
  }

  // c: { x, z, inCar, speed (m/s), kmh, health, street, grounded }
  update(dt, c) {
    const a = this.active;
    if (!a) return;
    a.elapsed += dt;
    if (c.inCar) a.topSpeed = Math.max(a.topSpeed, c.kmh);

    if (c.health <= 0) return this.fail("Hiciste pelota el 207. Tuvo que venir la grúa.");
    if (a.def.fragile && a.healthStart - c.health > a.def.fragile) {
      return this.fail("La imagen se rompió con los golpes.");
    }
    if (a.def.cold && this.step.time) {
      a.temp += a.warming * dt + Math.max(0, a.health - c.health) * 0.06;
      a.loaded ||= c.inCar;
      if (a.temp >= a.def.cold.max) return this.fail("Se cortó la cadena de frío: los lácteos pasaron los 10 grados.");
    }
    a.health = c.health;
    if (a.timed) {
      a.timeLeft -= dt;
      if (a.timeLeft <= 0) {
        a.timeLeft = 0;
        if (a.def.late !== "half") return this.fail("Se te acabó el tiempo.");
        if (!a.late) {
          a.late = true;
          this.host.toast?.("Vas tarde: te van a pagar la mitad", 3200);
        }
      }
    }

    for (const [name, text] of a.def.streets || []) {
      if (c.street.includes(name) && !a.seen.has(name)) {
        a.seen.add(name);
        this.host.toast?.(text, 3300);
      }
    }

    const s = this.step;
    const d = Math.hypot(c.x - s.pos.x, c.z - s.pos.z);
    const radius = s.foot ? 2.6 : s.pass ? 12 : 6.5;
    if (d > radius) return;
    if (s.foot ? c.inCar : !c.inCar) return;
    if (!s.foot && !s.pass && Math.abs(c.speed) > 2.2) return;
    this.advance(c);
  }

  advance(c) {
    const a = this.active;
    const done = this.step;
    a.i++;
    if (a.i < a.steps.length) {
      const next = this.step;
      a.timeLeft += next.time;
      a.timed = !a.def.cold && (a.timed || next.time > 0);
      if (done.say) this.host.toast?.(done.say, 4200);
      this.host.step?.();
      return;
    }
    this.active = null;
    const lost = Math.max(0, a.healthStart - c.health);
    const cold = a.def.cold;
    const bonus = cold ? Math.round(((cold.max - a.temp) * cold.perDegree) / 100) * 100 : a.late ? 0 : Math.round((a.timeLeft * a.def.timeRate) / 100) * 100;
    const base = a.late ? Math.round(a.pay / 2) : a.pay;
    const fine = Math.min(base, Math.round(lost * 0.6) * 100);
    const total = base + bonus - fine;
    const before = new Set(this.available().map((m) => m.id));
    let record = false;
    if (a.def.ride) this.progress.data.rides++;
    else record = this.progress.recordMission(a.def.id, a.elapsed);
    this.progress.addMoney(total);
    this.host.result?.({
      ok: true,
      def: a.def,
      elapsed: a.elapsed,
      topSpeed: a.topSpeed,
      temp: a.temp,
      health: c.health,
      base,
      bonus,
      fine,
      total,
      record,
      unlocked: this.available().filter((m) => !before.has(m.id)),
    });
  }

  // On foot with a crate in the arms: from the plant to the car, and from the car to each shop
  carrying(c) {
    const a = this.active;
    if (!a?.def.cargo || c.inCar || !this.step.time) return false;
    return !a.loaded || Math.hypot(c.x - this.step.pos.x, c.z - this.step.pos.z) < 45;
  }

  // Objective line for the HUD
  objective(c) {
    const s = this.step;
    if (!s) return "Elegí una misión en el menú";
    if (!s.foot && !c.inCar) return "Subite al Peugeot 207 negro";
    if (this.active.def.cargo && s.time && !this.active.loaded) return "Llevá los cajones al 207";
    const d = Math.hypot(c.x - s.pos.x, c.z - s.pos.z);
    if (s.foot && c.inCar && d < 35) return `Estacioná, bajate del auto y ${s.get || `entregá: ${s.label}`}`;
    if (!s.foot && !s.pass && d < 14 && Math.abs(c.speed) > 2.2) return `Frená en el marcador: ${s.label}`;
    return s.text;
  }
}
