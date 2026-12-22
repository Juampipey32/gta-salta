export class GameAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.engineOsc1 = null;
    this.engineOsc2 = null;
    this.engineGain = null;
    this.skidGain = null;
    this.muted = false;
    this.volume = 0.7;
    this.radioStation = 0; // 0: OFF, 1: FM CUMBIA NORTEÑA, 2: FOLKLORE BEATS, 3: VICE SUNSET
    this.radioNames = ["Apagada", "Cumbia Salta", "Folklore", "Vice Sunset"];
    this.radioTimer = null;
    this.radioStep = 0;
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === "suspended") this.ctx.resume().catch(() => {});
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;

    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.volume * 0.6;
    this.master.connect(this.ctx.destination);

    // Peugeot 207 engine synth (dual detuned sawtooth + lowpass)
    const filter = this.ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 260;

    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0.0;

    this.engineOsc1 = this.ctx.createOscillator();
    this.engineOsc1.type = "sawtooth";
    this.engineOsc1.frequency.value = 46;

    this.engineOsc2 = this.ctx.createOscillator();
    this.engineOsc2.type = "triangle";
    this.engineOsc2.frequency.value = 92;

    this.engineOsc1.connect(filter);
    this.engineOsc2.connect(filter);
    filter.connect(this.engineGain);
    this.engineGain.connect(this.master);
    this.engineFilter = filter;

    this.engineOsc1.start();
    this.engineOsc2.start();

    // Tire skid noise loop
    const bufLen = this.ctx.sampleRate * 1.5;
    const buf = this.ctx.createBuffer(1, bufLen, this.ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < bufLen; i++) ch[i] = Math.random() * 2 - 1;

    const noiseSrc = this.ctx.createBufferSource();
    noiseSrc.buffer = buf;
    noiseSrc.loop = true;

    const skidFilter = this.ctx.createBiquadFilter();
    skidFilter.type = "bandpass";
    skidFilter.frequency.value = 1350;
    skidFilter.Q.value = 4.5;

    this.skidGain = this.ctx.createGain();
    this.skidGain.gain.value = 0.0;

    noiseSrc.connect(skidFilter);
    skidFilter.connect(this.skidGain);
    this.skidGain.connect(this.master);
    noiseSrc.start();
  }

  // 0 to 1
  setVolume(v) {
    this.volume = Math.max(0, Math.min(1, v));
    this.muted = this.volume === 0;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.volume * 0.6, this.ctx.currentTime, 0.04);
    }
  }

  updateVehicle(inCar, speedMs, throttle, skidAmount) {
    if (!this.ctx || !this.engineGain) return;
    const now = this.ctx.currentTime;
    if (!inCar) {
      this.engineGain.gain.setTargetAtTime(0, now, 0.08);
      this.skidGain.gain.setTargetAtTime(0, now, 0.06);
      return;
    }

    const kmh = Math.abs(speedMs) * 3.6;
    // Simulate 5-speed transmission sawtooth RPM
    const gearSpans = [0, 32, 62, 95, 128, 175];
    let gear = 1;
    for (let i = 1; i < gearSpans.length; i++) {
      if (kmh > gearSpans[i]) gear = Math.min(5, i + 1);
    }
    const low = gearSpans[gear - 1];
    const high = gearSpans[gear];
    const gearRatio = Math.min(1, Math.max(0, (kmh - low) / Math.max(18, high - low)));
    const rpmNorm = 0.18 + gearRatio * 0.82;

    const baseFreq = 42 + rpmNorm * 92 + (throttle > 0.1 ? 8 : 0);
    this.engineOsc1.frequency.setTargetAtTime(baseFreq, now, 0.05);
    this.engineOsc2.frequency.setTargetAtTime(baseFreq * 2.01, now, 0.05);
    this.engineFilter.frequency.setTargetAtTime(220 + rpmNorm * 580 + throttle * 160, now, 0.06);
    this.engineGain.gain.setTargetAtTime(0.065 + throttle * 0.045, now, 0.06);

    const skid = Math.min(0.14, Math.max(0, skidAmount) * 0.14);
    this.skidGain.gain.setTargetAtTime(skid, now, 0.04);
  }

  // vol: 1 for mine, less for another player's far away
  playHorn(vol = 1) {
    this.init();
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    for (const freq of [392, 494]) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = "sawtooth";
      osc.frequency.value = freq;
      g.gain.setValueAtTime(0.001, now);
      g.gain.exponentialRampToValueAtTime(Math.max(0.002, 0.12 * vol), now + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      osc.connect(g);
      g.connect(this.master);
      osc.start(now);
      osc.stop(now + 0.3);
    }
  }

  playCrash(strength = 0.5) {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.22);
    g.gain.setValueAtTime(Math.min(0.35, 0.1 + strength * 0.25), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(g);
    g.connect(this.master);
    osc.start(now);
    osc.stop(now + 0.25);
  }

  playDoor() {
    this.init();
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(60, now + 0.11);
    g.gain.setValueAtTime(0.22, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(g);
    g.connect(this.master);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  playMissionComplete() {
    this.init();
    if (!this.ctx || this.muted) return;
    const notes = [261.63, 329.63, 392.0, 523.25, 659.25];
    const now = this.ctx.currentTime;
    notes.forEach((freq, i) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = "triangle";
      osc.frequency.value = freq;
      const t = now + i * 0.09;
      g.gain.setValueAtTime(0.001, t);
      g.gain.exponentialRampToValueAtTime(0.18, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
      osc.connect(g);
      g.connect(this.master);
      osc.start(t);
      osc.stop(t + 0.46);
    });
  }

  // Short two-note chime: a step of the mission done, something bought
  playStep() {
    this.init();
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    [587.33, 880].forEach((freq, i) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = "triangle";
      osc.frequency.value = freq;
      const t = now + i * 0.1;
      g.gain.setValueAtTime(0.001, t);
      g.gain.exponentialRampToValueAtTime(0.16, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
      osc.connect(g);
      g.connect(this.master);
      osc.start(t);
      osc.stop(t + 0.3);
    });
  }

  cycleRadio() {
    return this.setRadio((this.radioStation + 1) % this.radioNames.length);
  }

  setRadio(i) {
    this.init();
    this.radioStation = i;
    this.stopRadioLoop();
    if (this.radioStation > 0) {
      this.startRadioLoop();
    }
    return this.radioNames[this.radioStation];
  }

  stopRadioLoop() {
    if (this.radioTimer) {
      clearInterval(this.radioTimer);
      this.radioTimer = null;
    }
  }

  startRadioLoop() {
    this.radioStep = 0;
    const intervalMs = this.radioStation === 1 ? 155 : this.radioStation === 2 ? 190 : 140;
    this.radioTimer = setInterval(() => {
      if (!this.ctx || this.muted || this.radioStation === 0) return;
      const now = this.ctx.currentTime;
      const step = this.radioStep++ % 16;

      // Kick / Bass pattern
      const isKick =
        this.radioStation === 1
          ? step % 4 === 0
          : this.radioStation === 2
          ? step === 0 || step === 6 || step === 10
          : step % 4 === 0;

      if (isKick) {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(115, now);
        osc.frequency.exponentialRampToValueAtTime(42, now + 0.09);
        g.gain.setValueAtTime(0.12, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
        osc.connect(g);
        g.connect(this.master);
        osc.start(now);
        osc.stop(now + 0.12);
      }

      // Melodic groove per station
      let melody = null;
      let wave = "triangle";
      if (this.radioStation === 1) {
        // Cumbia Norteña syncopated keyboard
        const notes = [330, 0, 392, 440, 330, 0, 494, 440, 294, 0, 349, 392, 440, 392, 330, 0];
        melody = notes[step];
        wave = "square";
      } else if (this.radioStation === 2) {
        // Zamba/Chacarera warm guitar-like arpeggio (3/4 + 6/8 feel)
        const notes = [220, 261.6, 329.6, 392, 329.6, 261.6, 196, 246.9, 293.6, 392, 329.6, 246.9, 220, 261.6, 329.6, 0];
        melody = notes[step];
        wave = "triangle";
      } else {
        // Vice Sunset synthwave bass + arpeggio
        const notes = [110, 110, 220, 110, 130.8, 130.8, 261.6, 130.8, 98, 98, 196, 98, 146.8, 146.8, 293.6, 196];
        melody = notes[step];
        wave = "sawtooth";
      }

      if (melody > 0) {
        const osc = this.ctx.createOscillator();
        const filt = this.ctx.createBiquadFilter();
        const g = this.ctx.createGain();
        osc.type = wave;
        osc.frequency.value = melody;
        filt.type = "lowpass";
        filt.frequency.value = this.radioStation === 3 ? 950 : 1400;
        g.gain.setValueAtTime(0.055, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
        osc.connect(filt);
        filt.connect(g);
        g.connect(this.master);
        osc.start(now);
        osc.stop(now + 0.15);
      }
    }, intervalMs);
  }
}
