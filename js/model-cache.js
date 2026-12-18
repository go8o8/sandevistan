// Download a model file once and keep it in the browser cache (Cache API), with progress.
export const ORT_URL = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/ort.webgpu.bundle.min.mjs';
export const ORT_WASM = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/';

export async function loadModel(url, onProgress) {
  let cache = null;
  try { cache = await caches.open('sandevistan-models-v1'); } catch (e) { /* no Cache API: download every time */ }
  if (cache) {
    const hit = await cache.match(url);
    if (hit) { onProgress && onProgress(100); return new Uint8Array(await hit.arrayBuffer()); }
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`모델 다운로드 실패 (${res.status})`);
  const total = Number(res.headers.get('content-length')) || 0;
  const reader = res.body.getReader();
  const parts = [];
  let got = 0, lastPct = -1;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    got += value.length;
    const pct = total ? Math.floor((got / total) * 100) : 0;
    if (pct !== lastPct && onProgress) { lastPct = pct; onProgress(pct); }
  }
  const buf = new Uint8Array(got);
  let o = 0;
  for (const p of parts) { buf.set(p, o); o += p.length; }
  if (cache) { try { await cache.put(url, new Response(buf)); } catch (e) { /* cache full: ignore */ } }
  return buf;
}
