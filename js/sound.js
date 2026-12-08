/* Doom Clock sound engine: an ORIGINAL synthesized sax-like voice and an original motif.
   Nothing here samples or imitates any existing score. Everything is oscillators, filters and noise. */
(function () {
  const PACKS = {
    alto:  { name: "Smoky Alto",     root: 62, wave: "sawtooth", sub: 0.25, detune: 7,  f1: 700,  f2: 1250, cut: [500, 3600], bpm: [50, 118], rev: 1.0, vib: 5.2, breath: 1.0, harm: 7 },
    bari:  { name: "Baritone Dread", root: 50, wave: "sawtooth", sub: 0.6,  detune: 11, f1: 480,  f2: 900,  cut: [300, 2400], bpm: [44, 100], rev: 1.3, vib: 4.4, breath: 1.3, harm: 6 },
    glass: { name: "Glass Siren",    root: 67, wave: "triangle", sub: 0.0,  detune: 4,  f1: 1100, f2: 2400, cut: [900, 5200], bpm: [56, 130], rev: 1.8, vib: 6.5, breath: 0.4, harm: 12 }
  };
  // Original motif: [semitones above root, length in beats]. A creeping, rising phrase that never resolves.
  const MOTIF = [[0, 1.5], [1, 0.5], [0, 1], [3, 2], [7, 1.5], [6, 0.5], [3, 1], [1, 1.5], [0, 2.5]];

  function Engine() {
    this.ctx = null; this.level = 0; this.vol = 0.7; this.muted = false; this.pack = "alto";
    this.on = false; this.timer = null;
    this.nextT = 0; this.mi = 0; this.phraseNo = 0; this.restLeft = 0; this.beatT = 0;
  }
  Engine.prototype.init = function (ctx, dest) {
    this.ctx = ctx;
    const c = ctx;
    this.master = c.createGain(); this.master.gain.value = 0;
    this.comp = c.createDynamicsCompressor();
    this.comp.threshold.value = -14; this.comp.ratio.value = 4;
    this.clip = c.createWaveShaper(); const cc = new Float32Array(513);
    for (let i = 0; i < 513; i++) { const x = i / 256 - 1; cc[i] = Math.tanh(x * 1.2) * 0.92; } this.clip.curve = cc; // soft limiter: never clips the speaker
    this.master.connect(this.comp); this.comp.connect(this.clip); this.clip.connect(dest || c.destination);
    // voice chain: bus -> formants -> tone lowpass -> dry/wet
    this.bus = c.createGain(); this.bus.gain.value = 1;
    this.fm1 = c.createBiquadFilter(); this.fm1.type = "peaking"; this.fm1.Q.value = 3; this.fm1.gain.value = 9;
    this.fm2 = c.createBiquadFilter(); this.fm2.type = "peaking"; this.fm2.Q.value = 3; this.fm2.gain.value = 7;
    this.tone = c.createBiquadFilter(); this.tone.type = "lowpass"; this.tone.Q.value = 1.2;
    this.dry = c.createGain(); this.wet = c.createGain();
    this.conv = c.createConvolver(); this.conv.buffer = this._impulse(2.4);
    this.bus.connect(this.fm1); this.fm1.connect(this.fm2); this.fm2.connect(this.tone);
    this.tone.connect(this.dry); this.tone.connect(this.conv); this.conv.connect(this.wet);
    this.dry.connect(this.master); this.wet.connect(this.master);
    // shared noise
    const nb = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = nb.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.noiseBuf = nb;
    // creek (quiet water-ish noise for low doom)
    this.creekSrc = c.createBufferSource(); this.creekSrc.buffer = nb; this.creekSrc.loop = true;
    this.creekBP = c.createBiquadFilter(); this.creekBP.type = "bandpass"; this.creekBP.frequency.value = 900; this.creekBP.Q.value = 0.7;
    this.creekG = c.createGain(); this.creekG.gain.value = 0;
    this.creekLfo = c.createOscillator(); this.creekLfo.frequency.value = 0.27;
    const cl = c.createGain(); cl.gain.value = 500; this.creekLfo.connect(cl); cl.connect(this.creekBP.frequency);
    this.creekSrc.connect(this.creekBP); this.creekBP.connect(this.creekG); this.creekG.connect(this.master);
    this.creekSrc.start(); this.creekLfo.start();
    // drone for deep doom
    this.drone = c.createOscillator(); this.drone.type = "sawtooth";
    this.droneLP = c.createBiquadFilter(); this.droneLP.type = "lowpass"; this.droneLP.frequency.value = 180;
    this.droneG = c.createGain(); this.droneG.gain.value = 0;
    this.drone.connect(this.droneLP); this.droneLP.connect(this.droneG); this.droneG.connect(this.master);
    this.drone.start();
    this.setPack(this.pack); this._apply(true);
  };
  Engine.prototype._impulse = function (sec) {
    const c = this.ctx, n = Math.floor(c.sampleRate * sec), b = c.createBuffer(2, n, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = b.getChannelData(ch); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 2.6); }
    return b;
  };
  Engine.prototype.setPack = function (id) {
    if (!PACKS[id]) id = "alto"; this.pack = id; if (!this.ctx) return;
    const p = PACKS[id], t = this.ctx.currentTime;
    this.fm1.frequency.setTargetAtTime(p.f1, t, 0.05); this.fm2.frequency.setTargetAtTime(p.f2, t, 0.05);
    this.drone.frequency.setValueAtTime(440 * Math.pow(2, (p.root - 24 - 69) / 12), t);
    this._apply(false);
  };
  Engine.prototype._loud = function () { return this.muted ? 0 : this.vol * 0.32 * (0.2 + 0.8 * Math.pow(this.level, 1.6)); };
  Engine.prototype._apply = function (instant) {
    if (!this.ctx) return;
    const p = PACKS[this.pack], t = this.ctx.currentTime, L = this.level, k = instant ? 0.001 : 0.6;
    this.master.gain.setTargetAtTime(Math.min(1.2, this._loud()), t, k);
    this.tone.frequency.setTargetAtTime(p.cut[0] + (p.cut[1] - p.cut[0]) * Math.pow(L, 1.2), t, k);
    const wet = (0.62 - 0.5 * L) * p.rev; this.wet.gain.setTargetAtTime(Math.min(1.2, wet), t, k);
    this.dry.gain.setTargetAtTime(0.5 + 0.5 * L, t, k);
    const quiet = this.muted ? 0 : this.vol * 0.07 * Math.max(0, 1 - L * 3.5);
    this.creekG.gain.setTargetAtTime(quiet, t, k);
    this.droneG.gain.setTargetAtTime(this.muted ? 0 : Math.max(0, L - 0.55) * 0.5 * (L > 0.55 ? 1 : 0), t, k);
  };
  Engine.prototype.setLevel = function (l) { this.level = Math.max(0, Math.min(1, l)); this._apply(false); };
  Engine.prototype.setVolume = function (v) { this.vol = Math.max(0, Math.min(1, v)); this._apply(false); };
  Engine.prototype.setMuted = function (m) { this.muted = !!m; this._apply(false); };

  Engine.prototype.note = function (t, midi, dur, vel) {
    const c = this.ctx, p = PACKS[this.pack], L = this.level;
    const f = 440 * Math.pow(2, (midi - 69) / 12);
    const g = c.createGain(); g.gain.value = 0;
    const att = Math.max(0.025, 0.14 - 0.11 * L), rel = 0.16 + 0.1 * (1 - L);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vel * 1.15, t + att);
    g.gain.setTargetAtTime(vel * 0.85, t + att, 0.12);
    g.gain.setTargetAtTime(0.0001, t + Math.max(att + 0.05, dur - 0.04), rel / 3);
    const end = t + dur + rel * 2.5;
    const mix = c.createGain(); mix.gain.value = 0.5; mix.connect(g);
    const sh = c.createWaveShaper(), curve = new Float32Array(257);
    for (let i = 0; i < 257; i++) { const x = i / 128 - 1; curve[i] = Math.tanh(x * (1.4 + 2.2 * L)); }
    sh.curve = curve; g.connect(sh); sh.connect(this.bus);
    const lfo = c.createOscillator(); lfo.frequency.value = p.vib + L * 1.2;
    const lg = c.createGain(); lg.gain.setValueAtTime(0, t); lg.gain.setTargetAtTime(5 + 38 * L, t + 0.18, 0.2);
    lfo.connect(lg);
    const oscs = [];
    const mk = (type, freq, det, gain) => {
      const o = c.createOscillator(); o.type = type;
      o.frequency.setValueAtTime(freq * 0.972, t); o.frequency.exponentialRampToValueAtTime(freq, t + 0.07);
      o.detune.value = det; lg.connect(o.detune);
      const og = c.createGain(); og.gain.value = gain; o.connect(og); og.connect(mix);
      o.start(t); o.stop(end); oscs.push(o);
    };
    mk(p.wave, f, 0, 0.55); mk(p.wave, f, p.detune, 0.4);
    if (p.sub > 0) mk("square", f / 2, -3, p.sub * 0.5);
    if (p.bell) mk("sine", f * 2.76, 0, 0.12);
    lfo.start(t); lfo.stop(end);
    // breath noise
    const ns = c.createBufferSource(); ns.buffer = this.noiseBuf;
    const nbp = c.createBiquadFilter(); nbp.type = "bandpass"; nbp.frequency.value = 2800; nbp.Q.value = 0.9;
    const ng = c.createGain(); ng.gain.value = 0.045 * p.breath * (0.5 + L);
    ns.connect(nbp); nbp.connect(ng); ng.connect(g);
    ns.start(t, Math.random()); ns.stop(end);
  };
  Engine.prototype.thump = function (t, v) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.type = "sine"; o.frequency.setValueAtTime(95, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.14);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + 0.3);
  };
  // Schedule every musical event up to time tEnd (works for live and for offline rendering).
  Engine.prototype.scheduleUntil = function (tEnd) {
    const L = this.level, p = PACKS[this.pack];
    if (this.nextT < this.ctx.currentTime) this.nextT = this.ctx.currentTime + 0.05;
    while (L > 0.04 && this.nextT < tEnd) {
      const bpm = p.bpm[0] + (p.bpm[1] - p.bpm[0]) * L, beat = 60 / bpm;
      if (this.restLeft > 0) { const r = Math.min(this.restLeft, 1); this.nextT += r * beat; this.restLeft -= r; continue; }
      const len = L < 0.3 ? 3 : L < 0.6 ? 6 : MOTIF.length;
      const [semi, beats] = MOTIF[this.mi];
      const up = L > 0.7 && this.phraseNo % 2 === 1 ? 12 : 0;
      const dur = beats * beat, vel = 0.35 + 0.35 * L;
      this.note(this.nextT, p.root + semi + up, dur, vel);
      if (L > 0.55) this.note(this.nextT, p.root + semi + up + p.harm, dur, vel * 0.55);
      if (L > 0.9 && this.mi === len - 1) this.note(this.nextT, p.root + 6 + up + 12, dur, vel * 0.5);
      this.nextT += dur;
      this.mi++;
      if (this.mi >= len) { this.mi = 0; this.phraseNo++; this.restLeft = Math.max(0, (1 - L) * 9 - 0.5); }
    }
    if (L > 0.7) {
      const bpm = 64 + L * 70, step = 60 / bpm;
      if (this.beatT < this.ctx.currentTime) this.beatT = this.ctx.currentTime + 0.05;
      while (this.beatT < tEnd) { this.thump(this.beatT, 0.22 * L); this.thump(this.beatT + step * 0.3, 0.14 * L); this.beatT += step; }
    }
  };
  Engine.prototype.start = async function () {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return false;
      this.init(new AC());
    }
    if (this.ctx.state !== "running") await this.ctx.resume();
    if (this.on) return true;
    this.on = true; this.nextT = 0; this.beatT = 0; this._apply(false);
    const loop = () => { if (!this.on) return; this.scheduleUntil(this.ctx.currentTime + 0.6); this.timer = setTimeout(loop, 150); };
    loop(); return true;
  };
  Engine.prototype.stop = function () {
    this.on = false; clearTimeout(this.timer);
    if (this.ctx && this.master) { this.master.gain.cancelScheduledValues(this.ctx.currentTime); this.master.gain.setTargetAtTime(0, this.ctx.currentTime, 0.1); }
    if (this.ctx && this.ctx.state === "running") setTimeout(() => { if (!this.on) this.ctx.suspend(); }, 600);
  };
  window.DoomAudio = new Engine();
  window.DoomAudioEngine = Engine;
  window.DOOM_PACKS = PACKS;
})();
