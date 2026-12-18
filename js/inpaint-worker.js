// Background inpainting with MI-GAN (Picsart AI Research, MIT license). Runs once per activation:
// fills the part of the frozen background that was hidden behind people and never seen.
// Pipeline ONNX: image uint8 [1,3,H,W], mask uint8 [1,1,H,W] (255 = known, 0 = fill) -> uint8 [1,3,H,W].
import { ORT_URL, ORT_WASM, loadModel } from './model-cache.js';

const MODEL = 'https://huggingface.co/andraniksargsyan/migan/resolve/main/migan_pipeline_v2.onnx';
let ort = null, sess = null, buf = null, device = 'wasm';

async function create(dev) {
  sess = await ort.InferenceSession.create(buf, { executionProviders: [dev] });
  device = dev;
}

async function run(img, mask, w, h) {
  const names = sess.inputNames;
  const feeds = {};
  feeds[names.find((n) => /image/i.test(n)) || names[0]] = new ort.Tensor('uint8', img, [1, 3, h, w]);
  feeds[names.find((n) => /mask/i.test(n)) || names[1]] = new ort.Tensor('uint8', mask, [1, 1, h, w]);
  const out = await sess.run(feeds);
  const r = out[sess.outputNames[0]];
  return r.data instanceof Uint8Array ? r.data : Uint8Array.from(r.data);
}

self.onmessage = async (e) => {
  const m = e.data;
  try {
    if (m.type === 'init') {
      ort = await import(ORT_URL);
      ort.env.wasm.wasmPaths = ORT_WASM;
      ort.env.wasm.numThreads = 1;
      buf = await loadModel(MODEL, (pct) => self.postMessage({ type: 'progress', pct }));
      // the pipeline has crop / paste-back ops that WebGPU may not support: fall back to the CPU
      const devs = ('gpu' in navigator) ? ['webgpu', 'wasm'] : ['wasm'];
      let lastErr = null;
      for (const d of devs) {
        try {
          await create(d);
          const w = 64, h = 64, img = new Uint8Array(3 * w * h).fill(128), mask = new Uint8Array(w * h).fill(255);
          for (let y = 20; y < 40; y++) for (let x = 20; x < 40; x++) mask[y * w + x] = 0;
          await run(img, mask, w, h);   // warm-up / capability check
          lastErr = null;
          break;
        } catch (err) { lastErr = err; }
      }
      if (lastErr) throw lastErr;
      self.postMessage({ type: 'ready', device });
    } else if (m.type === 'run') {
      const t0 = performance.now();
      const out = await run(m.img, m.mask, m.w, m.h);
      self.postMessage({ type: 'result', id: m.id, w: m.w, h: m.h, data: out, ms: performance.now() - t0 }, [out.buffer]);
    }
  } catch (err) {
    self.postMessage({ type: m.type === 'init' ? 'error' : 'runerror', id: m.id, message: String((err && err.message) || err) });
  }
};
