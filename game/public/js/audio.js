/*
 * Procedural WebAudio engine.
 *
 * The engine is modelled the way a real one sounds rather than as a single tone:
 * a firing-frequency harmonic stack (rpm/60 x cylinders/2) driven through a soft
 * clipper, a filtered combustion-noise layer, a sub-octave rumble, an intake
 * hiss that opens with throttle, and spring/tyre/wind layers on top. Lift-off at
 * high rpm triggers overrun backfire: unburnt fuel igniting in the exhaust, which
 * is a short band-passed noise crack plus a low thump.
 */
const V8_PULSES_PER_REV = 4;

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.running = false;
    this.vol = 0.7;
    this.engineVol = 0.8;
    this.lastThrottle = 0;
    this.popCooldown = 0;
    this.popCount = 0; // diagnostics: how many backfires have fired
  }

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.vol;
      this.comp = this.ctx.createDynamicsCompressor();
      this.comp.threshold.value = -14;
      this.comp.ratio.value = 4;
      this.master.connect(this.comp).connect(this.ctx.destination);
      const len = this.ctx.sampleRate * 2;
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  setVolume(master, engine) {
    this.vol = master;
    this.engineVol = engine;
    if (this.master) this.master.gain.value = master;
  }

  /** Soft asymmetric clipper — this is what turns a sine stack into an exhaust bark. */
  makeSaturator() {
    const c = this.ctx;
    const ws = c.createWaveShaper();
    const n = 1024;
    const curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 2 - 1;
      curve[i] = Math.tanh(x * 2.6);
    }
    ws.curve = curve;
    ws.oversample = '2x';
    return ws;
  }

  startEngine() {
    if (!this.ctx || this.running) return;
    const c = this.ctx;
    const osc = (type, freq, gain) => {
      const o = c.createOscillator();
      o.type = type;
      o.frequency.value = freq;
      const g = c.createGain();
      g.gain.value = gain;
      o.connect(g);
      return { o, g };
    };

    this.engineGain = c.createGain();
    this.engineGain.gain.value = 0;
    this.exhaust = c.createBiquadFilter();
    this.exhaust.type = 'lowpass';
    this.exhaust.Q.value = 1.6;
    this.exhaust.frequency.value = 700;
    this.body = c.createBiquadFilter();
    this.body.type = 'peaking';
    this.body.frequency.value = 180;
    this.body.Q.value = 1.1;
    this.body.gain.value = 6;
    this.sat = this.makeSaturator();

    // harmonic stack: firing frequency, its octave, the half-order rumble and a sub
    const h1 = osc('sawtooth', 60, 0.5);
    const h2 = osc('sawtooth', 120, 0.22);
    const h3 = osc('square', 30, 0.3);
    const h4 = osc('sine', 30, 0.55);
    this.harm = [h1, h2, h3, h4];
    for (const h of this.harm) h.g.connect(this.sat);

    // combustion noise: broadband noise pinned to twice the firing frequency
    this.combSrc = c.createBufferSource();
    this.combSrc.buffer = this.noise;
    this.combSrc.loop = true;
    this.combFilter = c.createBiquadFilter();
    this.combFilter.type = 'bandpass';
    this.combFilter.frequency.value = 240;
    this.combFilter.Q.value = 1.3;
    this.combGain = c.createGain();
    this.combGain.gain.value = 0;
    this.combSrc.connect(this.combFilter).connect(this.combGain).connect(this.sat);

    // intake hiss, opens with throttle
    this.intakeSrc = c.createBufferSource();
    this.intakeSrc.buffer = this.noise;
    this.intakeSrc.loop = true;
    const intakeHp = c.createBiquadFilter();
    intakeHp.type = 'highpass';
    intakeHp.frequency.value = 1600;
    this.intakeGain = c.createGain();
    this.intakeGain.gain.value = 0;
    this.intakeSrc.connect(intakeHp).connect(this.intakeGain).connect(this.master);

    this.sat.connect(this.body).connect(this.exhaust).connect(this.engineGain).connect(this.master);

    // tyre screech
    this.sSrc = c.createBufferSource();
    this.sSrc.buffer = this.noise;
    this.sSrc.loop = true;
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1500;
    bp.Q.value = 4;
    this.sGain = c.createGain();
    this.sGain.gain.value = 0;
    this.sSrc.connect(bp).connect(this.sGain).connect(this.master);

    // wind
    this.wSrc = c.createBufferSource();
    this.wSrc.buffer = this.noise;
    this.wSrc.loop = true;
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 600;
    this.wGain = c.createGain();
    this.wGain.gain.value = 0;
    this.wSrc.connect(lp).connect(this.wGain).connect(this.master);

    for (const o of [h1.o, h2.o, h3.o, h4.o, this.combSrc, this.intakeSrc, this.sSrc, this.wSrc]) o.start();
    this.running = true;
  }

  stopEngine() {
    if (!this.running) return;
    const all = [...this.harm.map((h) => h.o), this.combSrc, this.intakeSrc, this.sSrc, this.wSrc];
    for (const o of all) {
      try { o.stop(); } catch { /* already stopped */ }
    }
    this.running = false;
  }

  /** rpm is the engine speed the HUD shows (900 .. ~8000). */
  engineFrequency(rpm) {
    return Math.max(18, (rpm / 60) * V8_PULSES_PER_REV);
  }

  update(rpm, throttle, speed, drift) {
    if (!this.running) return;
    const t = this.ctx.currentTime;
    const f = this.engineFrequency(rpm);
    const load = Math.max(0, Math.min(1, throttle));
    const [h1, h2, h3, h4] = this.harm;
    h1.o.frequency.setTargetAtTime(f, t, 0.02);
    h2.o.frequency.setTargetAtTime(f * 2.02, t, 0.02); // slightly detuned octave
    h3.o.frequency.setTargetAtTime(f * 0.5, t, 0.03);
    h4.o.frequency.setTargetAtTime(f * 0.25, t, 0.03);
    // harmonics lean towards the firing order as the engine revs
    h1.g.gain.setTargetAtTime(0.34 + load * 0.2, t, 0.05);
    h2.g.gain.setTargetAtTime(0.06 + load * 0.16, t, 0.05);
    h3.g.gain.setTargetAtTime(0.24 - load * 0.08, t, 0.08);
    h4.g.gain.setTargetAtTime(0.34 + (1 - load) * 0.12, t, 0.08);

    this.combFilter.frequency.setTargetAtTime(f * 1.9 + 60, t, 0.03);
    this.combGain.gain.setTargetAtTime(0.05 + load * 0.3, t, 0.04);
    this.intakeGain.gain.setTargetAtTime(load * 0.05 * (0.4 + rpm / 8000), t, 0.06);
    this.exhaust.frequency.setTargetAtTime(320 + load * 1900 + rpm * 0.16, t, 0.05);
    this.body.frequency.setTargetAtTime(120 + f * 0.5, t, 0.05);
    this.engineGain.gain.setTargetAtTime((0.22 + load * 0.2) * this.engineVol * (0.75 + rpm / 12000), t, 0.05);

    this.sGain.gain.setTargetAtTime(Math.min(0.22, drift * 0.3) * (speed > 6 ? 1 : 0), t, 0.05);
    this.wGain.gain.setTargetAtTime(Math.min(0.12, (speed / 90) ** 2 * 0.12), t, 0.1);

    // overrun: lift off at revs and unburnt fuel lights in the exhaust
    this.popCooldown = Math.max(0, this.popCooldown - 1 / 60);
    const lifted = this.lastThrottle > 0.5 && load < 0.15 && rpm > 3600;
    if (lifted && this.popCooldown === 0) {
      this.backfire(0.8 + Math.random() * 0.5);
      this.popCooldown = 0.22 + Math.random() * 0.35;
    } else if (load < 0.12 && rpm > 5200 && this.popCooldown === 0 && Math.random() < 0.06) {
      this.backfire(0.45); // crackle on the overrun
      this.popCooldown = 0.12 + Math.random() * 0.4;
    }
    this.lastThrottle = load;
  }

  /** One exhaust bang: a short band-passed noise crack plus a low thump. */
  backfire(strength = 0.8) {
    if (!this.ctx) return;
    const c = this.ctx;
    const t = c.currentTime;
    const amp = Math.min(0.75, 0.22 + strength * 0.4);

    const src = c.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = 0.8 + Math.random() * 0.7;
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 260 + Math.random() * 520;
    bp.Q.value = 0.8 + Math.random() * 1.2;
    const g = c.createGain();
    g.gain.setValueAtTime(amp, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.07 + Math.random() * 0.1);
    src.connect(bp).connect(g).connect(this.master);
    src.start(t);
    src.stop(t + 0.3);

    const o = c.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(84 + Math.random() * 46, t);
    o.frequency.exponentialRampToValueAtTime(38, t + 0.13);
    const og = c.createGain();
    og.gain.setValueAtTime(amp * 0.85, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
    o.connect(og).connect(this.master);
    o.start(t);
    o.stop(t + 0.22);
    this.popCount++;
  }

  impact(strength = 1) {
    if (!this.ctx) return;
    const c = this.ctx;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 500;
    const g = c.createGain();
    g.gain.setValueAtTime(Math.min(0.8, 0.2 + strength * 0.05), c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + 0.35);
    src.connect(lp).connect(g).connect(this.master);
    src.start();
    src.stop(c.currentTime + 0.4);
  }

  beep(freq = 660, dur = 0.15, vol = 0.25) {
    if (!this.ctx) return;
    const c = this.ctx;
    const o = c.createOscillator();
    o.type = 'square';
    o.frequency.value = freq;
    const g = c.createGain();
    g.gain.setValueAtTime(vol, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + dur);
    o.connect(g).connect(this.master);
    o.start();
    o.stop(c.currentTime + dur + 0.02);
  }

  click() { this.beep(1200, 0.04, 0.08); }
}
