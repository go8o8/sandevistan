// Sound effects. Default sounds: files listed in sounds/sounds.json (saved by "현재 설정을 기본값으로"),
// else the built-in synthesized ones. A file picked in the panel overrides them (remembered in IndexedDB).

const DB = 'sandevistan-web';
const STORE = 'sounds';

function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function idbGet(key) {
  try {
    const db = await idb();
    return await new Promise((res) => {
      const q = db.transaction(STORE).objectStore(STORE).get(key);
      q.onsuccess = () => res(q.result || null);
      q.onerror = () => res(null);
    });
  } catch (e) { return null; }
}
async function idbPut(key, val) {
  try {
    const db = await idb();
    db.transaction(STORE, 'readwrite').objectStore(STORE).put(val, key);
  } catch (e) { /* ignore */ }
}
async function idbDel(key) {
  try {
    const db = await idb();
    db.transaction(STORE, 'readwrite').objectStore(STORE).delete(key);
  } catch (e) { /* ignore */ }
}

function render(ctx, dur, fn) {
  const sr = ctx.sampleRate;
  const buf = ctx.createBuffer(2, Math.floor(sr * dur), sr);
  const L = buf.getChannelData(0);
  const R = buf.getChannelData(1);
  const s = {};
  for (let i = 0; i < L.length; i++) {
    const [l, r] = fn(i / sr, s, sr);
    L[i] = Math.max(-0.95, Math.min(0.95, l));
    R[i] = Math.max(-0.95, Math.min(0.95, r));
  }
  return buf;
}

// Mode ON: sub drop + rising filtered whoosh + bright shimmer
function synthOn(ctx) {
  return render(ctx, 1.6, (t, s, sr) => {
    s.ph = (s.ph || 0) + (2 * Math.PI * (35 + 85 * Math.exp(-t * 3.5))) / sr;
    const sub = Math.sin(s.ph) * Math.min(1, t / 0.01) * Math.exp(-t * 2.2) * 0.8;
    const n = Math.random() * 2 - 1;
    s.lp = (s.lp || 0) + (n - (s.lp || 0)) * (0.02 + 0.5 * Math.min(1, t / 0.25));
    const whoosh = s.lp * (t < 0.25 ? t / 0.25 : Math.exp(-(t - 0.25) * 4)) * 0.6;
    s.p2 = (s.p2 || 0) + (2 * Math.PI * (1800 + 1400 * Math.min(1, t / 0.3))) / sr;
    const sh = Math.sin(s.p2) * Math.sin(s.p2 * 1.5) * 0.12 * Math.exp(-t * 5);
    const v = sub + whoosh + sh;
    return [v, v * 0.97 + whoosh * 0.03];
  });
}

// Mode OFF: falling sweep + fading noise
function synthOff(ctx) {
  return render(ctx, 1.0, (t, s, sr) => {
    s.ph = (s.ph || 0) + (2 * Math.PI * (110 + 790 * Math.exp(-t * 4))) / sr;
    const env = Math.min(1, t / 0.02) * Math.exp(-t * 3.2);
    const n = Math.random() * 2 - 1;
    s.lp = (s.lp || 0) + (n - (s.lp || 0)) * (0.3 * Math.exp(-t * 3) + 0.01);
    const v = (Math.sin(s.ph) * 0.45 + s.lp * 0.5) * env;
    return [v, v];
  });
}

// Cyberpsycho: two high, wobbling "kiing" whines
function synthPsy(ctx) {
  const bursts = [[0.02, 0.5], [0.62, 1.12]];
  return render(ctx, 1.3, (t, s, sr) => {
    let env = 0;
    for (const [a, b] of bursts) {
      if (t >= a && t <= b + 0.08) env = Math.max(env, Math.min(1, (t - a) / 0.01) * (t > b ? 1 - (t - b) / 0.08 : 1));
    }
    const f = 2900 + 260 * Math.sin(2 * Math.PI * 38 * t) + 120 * Math.sin(2 * Math.PI * 7 * t);
    s.ph = (s.ph || 0) + (2 * Math.PI * f) / sr;
    const tone = Math.sin(s.ph) + 0.35 * Math.sin(2 * s.ph) + 0.12 * Math.sign(Math.sin(3 * s.ph));
    const crackle = Math.random() < 0.004 ? (Math.random() * 2 - 1) * 0.6 : 0;
    const v = (tone * 0.32 + crackle) * env;
    return [v, v * 0.95];
  });
}

const SYNTH = { on: synthOn, off: synthOff, psy: synthPsy };

export class Sfx {
  constructor() {
    this.ctx = null;
    this.buffers = {};
    this.names = {};
    this.defaults = {};   // default sound per name (file from sounds/ or synthesized)
    this.onNames = () => {};
  }

  // useSaved = false (deployed site): only the default sounds, never files picked in this browser
  async init(useSaved = true) {
    this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (this.ctx.state === 'suspended') await this.ctx.resume();
    let files = {};
    try {
      const r = await fetch('sounds/sounds.json', { cache: 'no-store' });
      if (r.ok) files = await r.json();
    } catch (e) { /* no default sound files: synthesized */ }
    for (const k of Object.keys(SYNTH)) {
      this.defaults[k] = SYNTH[k](this.ctx);
      if (typeof files[k] === 'string' && /^[a-z]+\.[a-z0-9]+$/.test(files[k])) {
        try {
          const r = await fetch('sounds/' + files[k], { cache: 'no-store' });
          if (r.ok) this.defaults[k] = await this.ctx.decodeAudioData(await r.arrayBuffer());
        } catch (e) { /* keep synthesized */ }
      }
      this.buffers[k] = this.defaults[k];
      this.names[k] = '';   // '' = default sound (name shown in the chosen language)
      const saved = useSaved ? await idbGet(k) : null;
      if (saved && saved.data) {
        try {
          this.buffers[k] = await this.ctx.decodeAudioData(saved.data.slice(0));
          this.names[k] = saved.name;
        } catch (e) { /* keep default */ }
      }
    }
    this.onNames();
  }

  // Seconds from play() until the sound is actually heard: the quiet start of the file (until it
  // first reaches 10% of its peak level) plus the audio output delay of this device.
  lead(name) {
    const b = this.buffers[name];
    if (!b || !this.ctx) return 0;
    this._measure(b);
    return b._onset + this._outDelay();
  }

  // Seconds from play() until the sound has died away: its last moment above 5% of its peak level
  // (a faint tail after that is not counted) plus the audio output delay.
  tail(name) {
    const b = this.buffers[name];
    if (!b || !this.ctx) return 0;
    this._measure(b);
    return b._end + this._outDelay();
  }

  _outDelay() {
    return Math.min(0.5, (this.ctx.outputLatency || 0) + (this.ctx.baseLatency || 0));
  }

  _measure(b) {
    if (b._onset !== undefined) return;
    const ch = [];
    for (let c = 0; c < b.numberOfChannels; c++) ch.push(b.getChannelData(c));
    let peak = 0;
    for (const d of ch) for (let i = 0; i < d.length; i++) { const v = Math.abs(d[i]); if (v > peak) peak = v; }
    let first = 0, last = 0;
    if (peak > 0) {
      const t1 = peak * 0.1;
      outer: for (let i = 0; i < b.length; i++) for (const d of ch) if (Math.abs(d[i]) >= t1) { first = i; break outer; }
      // end: the last 20 ms block whose loudness (RMS) is above 1% of the loudest block (-40 dB),
      // so a fading tail that can still be heard counts as part of the sound
      const B = Math.max(64, Math.round(b.sampleRate * 0.02));
      const nb = Math.ceil(b.length / B), rms = new Float32Array(nb);
      let top = 0;
      for (let k = 0; k < nb; k++) {
        let acc = 0, cnt = 0;
        for (const d of ch) for (let i = k * B; i < Math.min(b.length, (k + 1) * B); i++) { acc += d[i] * d[i]; cnt++; }
        rms[k] = Math.sqrt(acc / Math.max(1, cnt));
        if (rms[k] > top) top = rms[k];
      }
      for (let k = nb - 1; k >= 0; k--) if (rms[k] >= top * 0.01) { last = Math.min(b.length, (k + 1) * B); break; }
    }
    b._onset = first / b.sampleRate;
    b._end = last / b.sampleRate;
  }

  play(name, vol = 1) {
    const b = this.buffers[name];
    if (!b || !this.ctx) return;
    const src = this.ctx.createBufferSource();
    src.buffer = b;
    const g = this.ctx.createGain();
    g.gain.value = vol; // file loudness is used as-is; volume only scales down (no clipping)
    src.connect(g).connect(this.ctx.destination);
    src.start();
  }

  async setFile(name, file) {
    if (!this.ctx) return;
    const ab = await file.arrayBuffer();
    this.buffers[name] = await this.ctx.decodeAudioData(ab.slice(0));
    this.names[name] = file.name;
    await idbPut(name, { name: file.name, data: ab });
    this.onNames();
  }

  async reset(name) {
    if (!this.ctx) return;
    this.buffers[name] = this.defaults[name] || SYNTH[name](this.ctx);
    this.names[name] = '';   // '' = default sound (name shown in the chosen language)
    await idbDel(name);
    this.onNames();
  }

  // Make every sound file picked in this browser the default sound: send it to server.py, which keeps
  // it in sounds/. Returns { count: files found, ok: all saved }.
  async saveAsDefaults() {
    let count = 0, ok = true;
    for (const k of Object.keys(SYNTH)) {
      const saved = await idbGet(k);
      if (!saved || !saved.data) continue;
      count++;
      const ext = ((saved.name || '').match(/\.([a-z0-9]{2,5})$/i) || [, 'mp3'])[1].toLowerCase();
      try {
        const r = await fetch(`api/sound?name=${k}&ext=${ext}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: saved.data });
        const j = r.ok ? await r.json() : null;
        if (!j || !j.ok) { ok = false; continue; }
        this.defaults[k] = this.buffers[k];   // the file now is the default
        this.names[k] = '';
        await idbDel(k);
      } catch (e) { ok = false; }
    }
    this.onNames();
    return { count, ok };
  }
}
