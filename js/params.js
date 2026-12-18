// Parameter definitions. Names, tooltips and group titles (Korean / English) are in i18n.js.

// Opened from this computer (start.bat, localhost) = development: every setting, the editor and the
// save buttons. Anywhere else (the deployed site) = only the settings for visitors; developer-only ones
// (dev: true) are hidden and fixed at their saved defaults (defaults.json).
// Add ?deploy to the local address to preview the deployed version.
export const DEV = (() => {
  const h = location.hostname;
  const local = h === 'localhost' || h === '127.0.0.1' || h === '[::1]';
  return local && !new URLSearchParams(location.search).has('deploy');
})();

export const GROUPS = [
  { id: 'quick', flat: true },   // always visible above the advanced settings
  { id: 'trigger', open: true },
  { id: 'trail' },
  { id: 'look' },
  { id: 'mask' },
  { id: 'hand' },
  { id: 'sound' },
  { id: 'psychosis' },
];

export const PARAMS = [
  // Simple panel: the two triggers
  { k: 'threshold', g: 'quick', min: 0, max: 0.5, step: 0.01, def: 0.01 },
  { k: 'psyEnable', g: 'quick', type: 'bool', def: true },
  { k: 'psyAfter', g: 'quick', type: 'int', min: 1, max: 10, step: 1, def: 3 },

  // Trigger
  { k: 'duration', g: 'trigger', dev: true, min: 1, max: 30, step: 0.5, def: 10 },

  // Afterimages
  { k: 'stampInterval', g: 'trail', min: 0.05, max: 1, step: 0.01, def: 0.1 },
  { k: 'trailAlpha', g: 'trail', min: 0, max: 1, step: 0.01, def: 0.8 },
  { k: 'exitDelay', g: 'trail', dev: true, min: -1, max: 3, step: 0.05, def: 0 },
  { k: 'exitTime', g: 'trail', dev: true, min: 0.1, max: 5, step: 0.05, def: 0.8 },

  // Colour & effects
  { k: 'tint', g: 'look', min: 0, max: 1, step: 0.01, def: 0.6 },
  { k: 'hueStart', g: 'look', min: 0, max: 1, step: 0.01, def: 1 },
  { k: 'hueSpeed', g: 'look', min: 0, max: 0.03, step: 0.0005, def: 0.003 },
  { k: 'pastel', g: 'look', min: 0, max: 1, step: 0.01, def: 0 },
  { k: 'greenStrength', g: 'look', min: 0, max: 1, step: 0.01, def: 1 },
  { k: 'smearGlitch', g: 'look', min: 0, max: 1, step: 0.01, def: 1 },
  { k: 'glitchBlock', g: 'look', min: 4, max: 48, step: 1, def: 16 },

  // Person mask
  { k: 'debugView', g: 'mask', type: 'select', def: 'none', options: ['none', 'mask', 'plate', 'bgdiff'], devOptions: ['bgdiff'] },
  { k: 'colorTol', g: 'mask', min: 0.03, max: 0.3, step: 0.005, def: 0.1 },
  { k: 'edgeSmooth', g: 'mask', min: 0, max: 12, step: 0.5, def: 5 },
  { k: 'antiShake', g: 'mask', min: 0, max: 0.9, step: 0.05, def: 0.5 },
  { k: 'edgeFeather', g: 'mask', min: 0, max: 30, step: 0.5, def: 0 },
  { k: 'maskShrink', g: 'mask', min: 0, max: 15, step: 0.5, def: 0 },

  // Hand mask
  { k: 'handColorTol', g: 'hand', min: 0.03, max: 0.3, step: 0.005, def: 0.1 },
  { k: 'handShrink', g: 'hand', min: -10, max: 15, step: 0.5, def: 15 },
  { k: 'handWidth', g: 'hand', min: 0.6, max: 1.6, step: 0.01, def: 1.6 },

  // Sound
  { k: 'sfxVolume', g: 'sound', min: 0, max: 1, step: 0.01, def: 0.9 },   // start sound
  { k: 'offVolume', g: 'sound', min: 0, max: 1, step: 0.01, def: 0.9 },
  { k: 'psyVolume', g: 'sound', min: 0, max: 1, step: 0.01, def: 1 },

  // Cyberpsychosis eyes
  { k: 'psyForce', g: 'psychosis', noSave: true, type: 'bool', def: false },
  { k: 'psyDuration', g: 'psychosis', dev: true, min: 0.1, max: 10, step: 0.1, def: 2 },
  { k: 'psyHold', g: 'psychosis', dev: true, min: 0, max: 2, step: 0.01, def: 0.3 },
  { k: 'psyCopies', g: 'psychosis', dev: true, type: 'int', min: 0, max: 6, step: 1, def: 3 },
  { k: 'psySpread', g: 'psychosis', dev: true, min: 0, max: 2, step: 0.01, def: 1 },
  { k: 'psyLife', g: 'psychosis', dev: true, min: 0.1, max: 2, step: 0.01, def: 0.6 },
  { k: 'psyMove', g: 'psychosis', dev: true, min: 0, max: 2, step: 0.01, def: 0.6 },
  { k: 'psyStretch', g: 'psychosis', dev: true, min: 0, max: 2, step: 0.01, def: 0.8 },
  { k: 'psyStretchChance', g: 'psychosis', dev: true, min: 0, max: 1, step: 0.01, def: 0.35 },
  { k: 'psyStretchRate', g: 'psychosis', dev: true, min: 0.5, max: 20, step: 0.5, def: 6 },
  { k: 'psyExpand', g: 'psychosis', min: -3, max: 10, step: 0.5, def: 2 },
  { k: 'psyFeather', g: 'psychosis', min: 0.5, max: 8, step: 0.5, def: 2 },
  { k: 'psyFlicker', g: 'psychosis', dev: true, min: 0, max: 1, step: 0.01, def: 0.5 },

];

const KEY = 'sandevistan-web-params-v1';

// Saved defaults ("현재 설정을 기본값으로"): defaults.json next to index.html (written by server.py,
// deployed with the site) and, where that cannot be written, this browser only.
const LOCAL_DEFAULTS_KEY = 'sandevistan-web-defaults-v1';
let savedDefaults = {};

function validValue(d, v) {
  if (typeof v !== typeof d.def) return false;
  if (d.type === 'select') return d.options.includes(v) && (DEV || !(d.devOptions || []).includes(v));
  if (typeof v === 'number') return Number.isFinite(v) && (d.min === undefined || (v >= d.min && v <= d.max));
  return true;
}

// The end sound used to share the start sound's volume (sfxVolume): start from the same value.
function splitVolume(o) {
  if (o && !('offVolume' in o) && typeof o.sfxVolume === 'number') o.offVolume = o.sfxVolume;
}

export async function loadSavedDefaults() {
  let file = null, local = null;
  try {
    const r = await fetch('defaults.json', { cache: 'no-store' });
    if (r.ok) file = await r.json();
  } catch (e) { /* no file: code defaults */ }
  try { local = JSON.parse(localStorage.getItem(LOCAL_DEFAULTS_KEY) || 'null'); } catch (e) { /* ignore */ }
  savedDefaults = { ...(file && typeof file === 'object' ? file : {}), ...(local && typeof local === 'object' ? local : {}) };
  splitVolume(savedDefaults);
  return { file: !!file, local: !!local };
}

export function defaults() {
  const o = {};
  for (const d of PARAMS) o[d.k] = d.k in savedDefaults && validValue(d, savedDefaults[d.k]) ? savedDefaults[d.k] : d.def;
  return o;
}

// Save the current settings as the defaults. Returns 'file' (defaults.json), 'local' (this browser) or 'fail'.
export async function saveAsDefaults(p) {
  const data = {};
  for (const d of PARAMS) data[d.k] = p[d.k];
  try {
    const r = await fetch('api/defaults', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
    const j = r.ok ? await r.json() : null;
    if (j && j.ok) {
      try { localStorage.removeItem(LOCAL_DEFAULTS_KEY); } catch (e) { /* ignore */ }
      savedDefaults = data;
      return 'file';
    }
  } catch (e) { /* no local server: fall back to this browser */ }
  try {
    localStorage.setItem(LOCAL_DEFAULTS_KEY, JSON.stringify(data));
    savedDefaults = data;
    return 'local';
  } catch (e) { return 'fail'; }
}

export function loadParams() {
  const p = defaults();
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
    // v2: afterimages are coloured by default -> drop an old saved "tint" value
    if ((saved._v || 1) < 2) delete saved.tint;
    // v3: RVM matting -> softer default edge, no shrink
    if ((saved._v || 1) < 3) { delete saved.maskSoftness; delete saved.maskShrink; }
    // v5: Pose becomes the default separation model (Longpipe removed)
    if ((saved._v || 1) < 5) delete saved.maskModel;
    // v7: exposure lock is off by default (it darkened the picture on some cameras)
    if ((saved._v || 1) < 7) delete saved.lockExposure;
    splitVolume(saved);
    // v6: removed settings (fixed values now) are simply ignored; nothing to migrate
    // deployed site: developer-only settings always keep the saved defaults
    // noSave: a preview switch that always starts off
    for (const d of PARAMS) if ((DEV || !d.dev) && !d.noSave && d.k in saved && validValue(d, saved[d.k])) p[d.k] = saved[d.k];
  } catch (e) { /* storage unavailable: use defaults */ }
  return p;
}

let saveTimer = 0;
export function saveParams(p) {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { localStorage.setItem(KEY, JSON.stringify({ ...p, _v: 8 })); } catch (e) { /* ignore */ }
  }, 300);
}
