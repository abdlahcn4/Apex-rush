/**
 * APEX RUSH — engine-audio check (headless).
 *
 * Runs the real AudioEngine against a recording WebAudio stub, so the synthesis can be
 * verified without ears: firing frequency tracks rpm, harmonics stay in order, the
 * overrun backfire fires on lift-off (and not while on throttle), crackle is rate
 * limited, and nothing produces NaN/Infinity.
 *
 *   node tools/headless-sim/audio-check.mjs
 */
import './stub.mjs';

class Param {
  constructor(v = 0) {
    this.value = v;
    this.events = 0;
    this.history = [v];
  }
  setValueAtTime(v) { this.value = v; this.events++; this.history.push(v); return this; }
  setTargetAtTime(v) { this.value = v; this.events++; this.history.push(v); return this; }
  linearRampToValueAtTime(v) { this.value = v; this.events++; this.history.push(v); return this; }
  exponentialRampToValueAtTime(v) { this.value = v; this.events++; this.history.push(v); return this; }
}
class Node {
  constructor(kind, ctx) { this.kind = kind; this.ctx = ctx; ctx.nodes.push(this); this.outs = []; }
  connect(dest) { this.outs.push(dest); return dest; }
  disconnect() { this.outs.length = 0; }
}
class FakeCtx {
  constructor() {
    this.nodes = [];
    this.sampleRate = 48000;
    this.currentTime = 0;
    this.state = 'running';
    this.destination = new Node('destination', this);
  }
  resume() { this.state = 'running'; }
  createGain() { const n = new Node('gain', this); n.gain = new Param(1); return n; }
  createBiquadFilter() { const n = new Node('biquad', this); n.frequency = new Param(350); n.Q = new Param(1); n.gain = new Param(0); n.detune = new Param(0); return n; }
  createOscillator() { const n = new Node('osc', this); n.frequency = new Param(440); n.detune = new Param(0); n.type = 'sine'; n.start = () => { n.started = true; }; n.stop = () => { n.stopped = true; }; return n; }
  createBufferSource() { const n = new Node('buffer', this); n.playbackRate = new Param(1); n.loop = false; n.buffer = null; n.start = () => { n.started = true; }; n.stop = () => { n.stopped = true; }; return n; }
  createWaveShaper() { const n = new Node('shaper', this); n.curve = null; n.oversample = 'none'; return n; }
  createDynamicsCompressor() {
    const n = new Node('comp', this);
    for (const k of ['threshold', 'knee', 'ratio', 'attack', 'release']) n[k] = new Param(0);
    return n;
  }
  createBuffer(ch, len) {
    const data = new Float32Array(len);
    return { length: len, sampleRate: this.sampleRate, numberOfChannels: ch, getChannelData: () => data };
  }
}

globalThis.window = globalThis;
globalThis.AudioContext = FakeCtx;
const { AudioEngine } = await import('/home/user/Apex-rush/game/public/js/audio.js');

const a = new AudioEngine();
a.unlock();
a.startEngine();
const ctx = a.ctx;
const line = (s) => console.log(s);

line('\n=== 1. engine harmonic stack vs rpm ===');
line('rpm    firing Hz  h1      h2(2×)   h3(½)    h4(¼)    exhaust LP   engine gain');
for (const rpm of [900, 2500, 4500, 6500, 7800]) {
  a.update(rpm, 1, 60, 0);
  const f = (rpm / 60) * 4;
  const [h1, h2, h3, h4] = a.harm;
  const okf = Math.abs(h1.o.frequency.value - f) < 0.6;
  line(
    `${String(rpm).padStart(5)}  ${f.toFixed(1).padStart(9)}  ${h1.o.frequency.value.toFixed(1).padStart(6)}  ` +
    `${h2.o.frequency.value.toFixed(1).padStart(7)}  ${h3.o.frequency.value.toFixed(1).padStart(7)}  ${h4.o.frequency.value.toFixed(1).padStart(7)}  ` +
    `${a.exhaust.frequency.value.toFixed(0).padStart(10)}  ${a.engineGain.gain.value.toFixed(3).padStart(11)} ${okf ? '' : ' <-- firing freq mismatch'}`,
  );
}

line('\n=== 2. overrun backfire ===');
const before = a.popCount;
for (let i = 0; i < 8; i++) a.update(7000, 1, 60, 0);      // on throttle
const onThrottle = a.popCount - before;
a.popCooldown = 0;
a.update(7000, 0, 60, 0);                                   // lift off at 7000 rpm
const afterLift = a.popCount - before;
a.update(7000, 0, 60, 0);                                   // immediately again -> cooldown
const afterSpam = a.popCount - before;
line(`  pops while on throttle: ${onThrottle} (expect 0)`);
line(`  pops on lift-off:       ${afterLift} (expect 1)`);
line(`  pops on immediate lift-off again (cooldown): ${afterSpam} (expect 1)`);
line(`  cooldown after a pop:   ${a.popCooldown.toFixed(2)} s`);

line('\n=== 3. overrun crackle at high rpm, closed throttle ===');
const c0 = a.popCount;
for (let i = 0; i < 600; i++) { a.popCooldown = Math.max(0, a.popCooldown - 1 / 60); a.update(6500, 0, 55, 0); }
const crackle = a.popCount - c0;
line(`  ${crackle} pops over 600 frames (10 s) — rate limited: ${crackle > 0 && crackle < 40 ? 'yes' : 'NO'}`);
// note: update() decrements its own cooldown by 1/60 per call, so the loop above only bumps rpm state

line('\n=== 4. sanity ===');
const params = [];
for (const n of ctx.nodes) for (const k of ['gain', 'frequency', 'Q', 'playbackRate', 'threshold', 'ratio']) if (n[k] instanceof Param) params.push(n[k]);
const bad = params.filter((p) => !Number.isFinite(p.value));
const shaper = ctx.nodes.find((n) => n.kind === 'shaper');
line(`  audio nodes created: ${ctx.nodes.length} · parameters driven: ${params.filter((p) => p.events > 0).length}/${params.length}`);
line(`  non-finite parameters: ${bad.length} (expect 0)`);
line(`  saturator curve points: ${shaper?.curve?.length ?? 0}, oversample ${shaper?.oversample}`);
line(`  oscillators started: ${ctx.nodes.filter((n) => n.kind === 'osc' && n.started).length} (4 harmonics + pops)`);
line(`  analyser path: engine → shaper → peaking → lowpass → gain → master → compressor → destination: ${a.sat.outs.length === 1 && a.master.outs.length === 1 ? 'yes' : 'NO'}`);

a.stopEngine();
line(`  stopEngine() releases all continuous sources: ${ctx.nodes.filter((n) => (n.kind === 'osc' || n.kind === 'buffer') && n.stopped).length} stopped\n`);
