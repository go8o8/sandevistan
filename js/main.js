import * as vision from 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs';
import * as G from './gl.js';
import * as S from './shaders.js';
import { PARAMS, GROUPS, DEV, loadParams, saveParams, defaults, loadSavedDefaults, saveAsDefaults } from './params.js';
import { buildPanel } from './ui.js';
import { Sfx } from './audio.js';
import { t, setLang, applyStatic, loadLayout, applyOrder } from './i18n.js';
import { setupEditor } from './editor.js';   // edit mode (development only: remove this line and editor.js to drop it)

const MP_WASM = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm';
const FACE_MODEL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
const HAND_MODEL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/latest/hand_landmarker.task';
const POSE_MODEL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/latest/pose_landmarker_full.task';
const SEG_MODEL = 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite';
const MAX = S.MAX_STAMPS;
const CAM_KEY = 'sandevistan-web-camera';
const EYE_A = [33, 246, 161, 160, 159, 158, 157, 173, 133, 155, 154, 153, 145, 144, 163, 7];
const EYE_B = [362, 398, 384, 385, 386, 387, 388, 466, 263, 249, 390, 373, 374, 380, 381, 382];

const $ = (id) => document.getElementById(id);
const canvas = $('view');
const video = document.createElement('video');
video.playsInline = true;
video.muted = true;
video.loop = true;

await loadSavedDefaults();   // defaults.json / this browser's saved defaults, before the settings load
const P = loadParams();
const sfx = new Sfx();

// ---------------------------------------------------------------- state
const st = {
  running: false, t0: 0, runId: 0, exitPlayed: false, uses: 0,
  psyUntil: 0, psyAmt: 0,
  browRaw: 0, brow: 0, browPrev: 0, face: false,
  eyes: { ax: 0.4, ay: 0.45, aw: 40, bx: 0.6, by: 0.45, bw: 40, poly: new Float32Array(64) },
  stamps: Array.from({ length: MAX }, () => ({ on: 0, t: 0, hue: 0, mean: 0, serial: 0, box: [1, 1, 0, 0] })),
  stampCount: 0, lastStampE: -1e9,
  resetPlate: true, seen: null, learned: 0,
  fps: 0, frames: 0, fpsT: 0, frameNo: 0, lastNow: 0, lastVideoTime: -1,
  paused: false, pausedAt: 0,
  // multi-person: the closest person is the Sandevistan user, everybody else freezes with the background
  faceNose: null, faceCount: 0, people: 0, otherNoses: [],
};
const prof = { up: 0, seg: 0, face: 0, sel: 0, dep: 0, ren: 0 };   // per-stage ms (smoothed)
let mainArr = null, rgArr = null, labels = null, prevMain = null, bfs = null;
let frameSrc = video, heldBitmap = null;   // the image the current analysis / display belongs to
let IW = 0, IH = 0, gfOK = false;

let gl, vao, prog = {};
const T = {}, F = {};
let W = 0, H = 0, WW = 0, WH = 0, DW = 0, DH = 0, MW = 0, MH = 0, GW = 0, GH = 0;
let stampSerial = 0;
let landmarker = null, segmenter = null, poser = null;
let poseMasks = [], poseNoses = [], poseOK = false;
// hand joints (2 hands x 21, uv) and finger half-width in px, for cutting the gaps between fingers
let handTracker = null;
const handPts = new Float32Array(84), handR = [0, 0];
let handN = 0;
let person = null, SW = 0, SH = 0;
// The low-res person grid (SW x SH) covers gridRect (x, y, w, h in picture uv): the whole picture,
// or with Pose Crop a square box around the people (see runPose).
let gridRect = [0, 0, 1, 1];
function uvToGrid(u, v) { return [((u - gridRect[0]) / gridRect[2]) * SW, ((v - gridRect[1]) / gridRect[3]) * SH]; }
let dctx = null;
let uiSet = {};

// ---------------------------------------------------------------- log
function log(msg, cls = '') {
  const li = document.createElement('li');
  li.textContent = msg;
  if (cls) li.className = cls;
  $('log').appendChild(li);
  $('log').scrollTop = 1e9;
  console.log('[sandevistan]', msg);
}

// ---------------------------------------------------------------- start
await loadLayout();
applyStatic();
applyOrder($('panel'));
for (const el of document.querySelectorAll('select.langSel')) el.onchange = () => changeLanguage(el.value);
$('startCam').onclick = () => start(null);
$('camRefresh').onclick = () => listCameras(true);
$('camSelect').onchange = () => { try { localStorage.setItem(CAM_KEY, $('camSelect').value); } catch (e) { /* ignore */ } };
listCameras(false);

// Camera picker. Browsers hide camera names until camera permission is granted once,
// so "목록 새로고침" asks for permission briefly (and releases the camera right away).
async function listCameras(askPermission) {
  const sel = $('camSelect');
  if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
  try {
    let devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
    if (askPermission && devs.length && devs.every((d) => !d.label)) {
      try {
        const s = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        s.getTracks().forEach((t) => t.stop());
      } catch (err) { log(t('camPermFail', { name: err.name, msg: err.message }), 'err'); }
      devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
    }
    let saved = '';
    try { saved = localStorage.getItem(CAM_KEY) || ''; } catch (e) { /* ignore */ }
    const cur = sel.value || saved;
    sel.innerHTML = '';
    const def = document.createElement('option');
    def.value = '';
    def.textContent = t('defaultCamera');
    sel.appendChild(def);
    devs.forEach((d, i) => {
      if (!d.deviceId) return;
      const o = document.createElement('option');
      o.value = d.deviceId;
      o.textContent = d.label || t('cameraN', { n: i + 1 });
      sel.appendChild(o);
    });
    if ([...sel.options].some((o) => o.value === cur)) sel.value = cur;
    if (askPermission) log(t('camFound', { n: devs.length }), 'ok');
  } catch (err) {
    log(t('camListFail', { msg: err.message }), 'err');
  }
}
navigator.mediaDevices && navigator.mediaDevices.addEventListener && navigator.mediaDevices.addEventListener('devicechange', () => listCameras(false));
$('startFile').onchange = (e) => { if (e.target.files[0]) start(e.target.files[0]); };

async function start(file) {
  $('startCam').disabled = true;
  try {
    await sfx.init(DEV);   // deployed site: always the default sound files
    if (file) {
      video.src = URL.createObjectURL(file);
      log(t('videoFile', { name: file.name }));
    } else {
      video.srcObject = await openCamera();
      listCameras(false);   // names are visible now that permission was granted
    }
    await new Promise((res, rej) => { video.onloadedmetadata = res; video.onerror = () => rej(new Error(t('videoOpenFail'))); });
    await video.play();
    log(t('videoSize', { w: video.videoWidth, h: video.videoHeight }), 'ok');
    setupGL(video.videoWidth, video.videoHeight);
    log(t('glReady'), 'ok');
    // a lock from an earlier visit can stay on the camera itself: always start in automatic exposure
    setExposureLock(false);
    log(t('mpLoading'));
    const fileset = await vision.FilesetResolver.forVisionTasks(MP_WASM);
    [landmarker, segmenter, poser, handTracker] = await Promise.all([
      vision.FaceLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: FACE_MODEL, delegate: 'GPU' },
        runningMode: 'VIDEO', numFaces: 4, outputFaceBlendshapes: true,
      }),
      vision.ImageSegmenter.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: SEG_MODEL, delegate: 'GPU' },
        runningMode: 'VIDEO', outputCategoryMask: false, outputConfidenceMasks: true,
      }),
      // per-person masks: only real people (a detected body) are cut out, never walls or objects
      vision.PoseLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: POSE_MODEL, delegate: 'GPU' },
        runningMode: 'VIDEO', numPoses: 4, outputSegmentationMasks: true,
      }).catch((err) => { log(t('poseFail', { msg: err.message }), 'err'); return null; }),
      vision.HandLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: HAND_MODEL, delegate: 'GPU' },
        runningMode: 'VIDEO', numHands: 2,
      }).catch((err) => { log(t('handFail', { msg: err.message }), 'err'); return null; }),
    ]);
    log(t('modelsReady'), 'ok');
    setupPanel();
    $('start').classList.add('hidden');
    $('panel').classList.remove('hidden');
    $('panelToggle').classList.remove('hidden');
    applyView();
    requestAnimationFrame(frame);
  } catch (err) {
    console.error(err);
    log(t('error', { msg: err && err.message || err }), 'err');
    $('startCam').disabled = false;
  }
}

// Target camera format: 1920x1080 at 60 fps (the camera falls back to the nearest mode it supports).
const CAM_W = 1920, CAM_H = 1080, CAM_FPS = 60;

function reportCamera(stream) {
  const s2 = stream.getVideoTracks()[0].getSettings();
  const fps = s2.frameRate ? Math.round(s2.frameRate) : 0;
  log(t('camInfo', { w: s2.width, h: s2.height, fps: fps ? ` @ ${fps}fps` : '' }), 'ok');
  if (fps && fps < CAM_FPS - 2) log(t('camLowFps', { w: s2.width, h: s2.height, want: CAM_FPS, fps }));   // information, not an error
  return stream;
}

// Camera: try 1920x1080 @ 60fps first, then 1080p at any fps, then any format, then each camera device one by one.
// "Timeout starting video source" / NotReadableError usually means another program
// (TouchDesigner, Zoom, OBS, ...) is already using the webcam.
async function openCamera() {
  const id = $('camSelect').value;
  const pick = id ? { deviceId: { exact: id } } : {};
  const name = id ? $('camSelect').selectedOptions[0].textContent : t('defaultCamera');
  log(t('camSelected', { name }));
  const attempts = [
    { video: { ...pick, width: { ideal: CAM_W }, height: { ideal: CAM_H }, frameRate: { ideal: CAM_FPS, min: 50 } }, audio: false },
    { video: { ...pick, width: { ideal: CAM_W }, height: { ideal: CAM_H }, frameRate: { ideal: CAM_FPS } }, audio: false },
    { video: id ? pick : true, audio: false },
  ];
  let lastErr = null;
  log(t('camConnecting'));
  for (const c of attempts) {
    try {
      return reportCamera(await navigator.mediaDevices.getUserMedia(c));
    } catch (err) {
      // a camera that cannot do 60 fps / 1080p simply falls through to the next format: not an error
      lastErr = err;
      console.warn('camera attempt failed', err.name, err.message);
      if (err.name === 'NotAllowedError') break;   // permission denied: retrying will not help
    }
  }
  if (lastErr && lastErr.name !== 'NotAllowedError') {
    try {
      const devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
      for (const d of devs) {
        try {
          log(t('camTryOther', { name: d.label || d.deviceId.slice(0, 8) }));
          return reportCamera(await navigator.mediaDevices.getUserMedia({ video: { deviceId: { exact: d.deviceId } }, audio: false }));
        } catch (err) { lastErr = err; }
      }
    } catch (e) { /* ignore */ }
  }
  const busy = lastErr && /NotReadable|AbortError|TrackStart/i.test(lastErr.name + lastErr.message) || /Timeout starting video source/i.test(String(lastErr && lastErr.message));
  if (busy) {
    throw new Error(t('camBusy'));
  }
  if (lastErr && lastErr.name === 'NotAllowedError') {
    throw new Error(t('camDenied'));
  }
  throw new Error(t('camOpenFail') + (lastErr ? ` (${lastErr.name}: ${lastErr.message})` : ''));
}

// ---------------------------------------------------------------- GL setup
function setupGL(vw, vh) {
  W = vw; H = vh;
  canvas.width = W; canvas.height = H;
  // working resolution for the background plate / trail stamps: about 1280x720 worth of pixels
  // (48 stamp layers have to fit in GPU memory), the final image stays at full camera resolution
  WW = Math.min(W, Math.round(Math.sqrt((1280 * 720 * W) / H))); WH = Math.round((WW * H) / W);
  MW = Math.min(W, 960); MH = Math.round((MW * H) / W);   // refined person mask
  DW = 196; DH = Math.max(14, Math.round((DW * H) / W / 14) * 14);

  gl = G.createGL(canvas);
  vao = G.triangle(gl);
  prog = {
    refine: G.program(gl, S.REFINE, 'refine'),
    hand: G.program(gl, S.HAND, 'hand'),
    gfPrep: G.program(gl, S.GF_PREP, 'gf-prep'),
    mblur: G.program(gl, S.MASK_BLUR, 'mask-blur'),
    mstab: G.program(gl, S.MASK_STAB, 'mask-stab'),
    mfuse: G.program(gl, S.MASK_FUSE, 'mask-fuse'),
    mflow: G.program(gl, S.MASK_FLOW, 'mask-flow'),
    mstabOut: G.program(gl, S.MASK_STAB_OUT, 'mask-stab-out'),
    gfBox: G.program(gl, S.GF_BOX, 'gf-box'),
    gfAB: G.program(gl, S.GF_AB, 'gf-ab'),
    gfOut: G.program(gl, S.GF_OUT, 'gf-out'),
    bg: G.program(gl, S.BG_UPDATE, 'bg'),
    pend: G.program(gl, S.PENDING, 'pending'),
    gsnap: G.program(gl, S.GLITCH_SNAP, 'glitch-snap'),
    prem: G.program(gl, S.PREMULT, 'premult'),
    fill: G.program(gl, S.FILL, 'fill'),
    comp: G.program(gl, S.COMPOSITE, 'composite'),
    psy: G.program(gl, S.PSYCHO, 'psycho'),
    inpSrc: G.program(gl, S.INPAINT_SRC, 'inpaint-src'),
    patch: G.program(gl, S.PATCH, 'patch'),
  };
  T.cam = G.tex2D(gl, 1, 1, { dynamic: true });
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.generateMipmap(gl.TEXTURE_2D);
  T.segRaw = G.tex2D(gl, 1, 1, { internal: gl.RGBA16F, format: gl.RGBA, type: gl.FLOAT, data: new Float32Array(4) });
  // person mask: REFINE -> segPre, then guided filter + temporal smoothing -> segA / segB (ping-pong);
  // T.seg always points at the finished mask (r = user, g = other people, b = ignored)
  T.segPre = G.tex2D(gl, MW, MH); F.segPre = G.fbo(gl, T.segPre);
  T.segH = G.tex2D(gl, MW, MH); F.segH = G.fbo(gl, T.segH);   // after the hand step
  T.segA = G.tex2D(gl, MW, MH); F.segA = G.fbo(gl, T.segA);
  T.segB = G.tex2D(gl, MW, MH); F.segB = G.fbo(gl, T.segB);
  T.seg = T.segA;
  // contour smoothing output (what everything draws with); T.seg stays the unsmoothed history
  T.segS1 = G.tex2D(gl, MW, MH); F.segS1 = G.fbo(gl, T.segS1);
  T.segS2 = G.tex2D(gl, MW, MH); F.segS2 = G.fbo(gl, T.segS2);
  // anti-shake state (ping-pong) and its output (see MASK_STAB)
  T.stA = G.tex2D(gl, MW, MH); F.stA = G.fbo(gl, T.stA);
  T.stB = G.tex2D(gl, MW, MH); F.stB = G.fbo(gl, T.stB);
  T.stOut = G.tex2D(gl, MW, MH); F.stOut = G.fbo(gl, T.stOut);
  T.fuse = G.tex2D(gl, MW, MH); F.fuse = G.fbo(gl, T.fuse);   // Pose + colour difference (see MASK_FUSE)
  T.flA = G.tex2D(gl, MW, MH); F.flA = G.fbo(gl, T.flA);   // outline smoothing (ping-pong, see MASK_FLOW)
  T.flB = G.tex2D(gl, MW, MH); F.flB = G.fbo(gl, T.flB);
  T.fgB = G.tex2D(gl, MW, MH); F.fgB = G.fbo(gl, T.fgB);
  T.segDraw = T.segA;
  // the guided filter needs float render targets
  gfOK = !!gl.getExtension('EXT_color_buffer_float');
  if (gfOK) {
    try {
      T.gf1 = G.tex2D(gl, MW, MH, { internal: gl.RGBA16F }); F.gf1 = G.fbo(gl, T.gf1);
      T.gf2 = G.tex2D(gl, MW, MH, { internal: gl.RGBA16F }); F.gf2 = G.fbo(gl, T.gf2);
      T.gf3 = G.tex2D(gl, MW, MH, { internal: gl.RGBA16F }); F.gf3 = G.fbo(gl, T.gf3);
      T.gf4 = G.tex2D(gl, MW, MH, { internal: gl.RGBA16F }); F.gf4 = G.fbo(gl, T.gf4);
    } catch (e) { gfOK = false; }
  }
  T.depth = G.tex2D(gl, 1, 1, { internal: gl.R16F, format: gl.RED, type: gl.FLOAT, data: new Float32Array([0]) });
  T.plateA = G.tex2D(gl, WW, WH); F.plateA = G.fbo(gl, T.plateA);
  T.plateB = G.tex2D(gl, WW, WH); F.plateB = G.fbo(gl, T.plateB);
  T.pend = G.tex2D(gl, WW, WH); F.pend = G.fbo(gl, T.pend);
  T.prem = G.tex2D(gl, WW, WH, { mips: true }); F.prem = G.fbo(gl, T.prem);
  T.frozen = G.tex2D(gl, WW, WH); F.frozen = G.fbo(gl, T.frozen);
  T.comp = G.tex2D(gl, W, H); F.comp = G.fbo(gl, T.comp);
  T.frozenB = G.tex2D(gl, WW, WH); F.frozenB = G.fbo(gl, T.frozenB);
  T.matte = G.tex2D(gl, 1, 1, { internal: gl.R16F, format: gl.RED, type: gl.FLOAT, data: new Float32Array([0]) });
  T.inpaint = G.tex2D(gl, 1, 1, { dynamic: true });
  IW = Math.min(WW, 640); IH = Math.round((IW * H) / W);
  T.inpSrc = G.tex2D(gl, IW, IH); F.inpSrc = G.fbo(gl, T.inpSrc);
  T.stampC = G.texArray(gl, WW, WH, MAX, gl.RGBA8);
  // where each copy is wrong (for its glitch streaks), a quarter of the picture size
  GW = Math.ceil(W / 4); GH = Math.ceil(H / 4);
  T.stampG = G.texArray(gl, GW, GH, MAX, gl.RGBA8);
  F.layer = gl.createFramebuffer();
  F.glayer = gl.createFramebuffer();
  for (const f of [F.plateA, F.plateB, F.frozen, F.pend, F.segPre, F.segA, F.segB]) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  const oc = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(DW, DH) : Object.assign(document.createElement('canvas'), { width: DW, height: DH });
  dctx = oc.getContext('2d', { willReadFrequently: true });
}

function resetBackground() {
  st.resetPlate = true;
  if (st.seen) st.seen.fill(0);
  st.learned = 0;
  st.emptyT = 0;
  st.learnDoneOnce = false;
  setExposureLock(false);   // learn again with automatic exposure, lock again when done
}

// ---------------------------------------------------------------- per-frame analysis
// One camera frame per tick. Reading the <video> element directly lets each step (display,
// pose, face, hands) see a different camera frame when a new one arrives mid-way, which made the
// hand mask sit where the hand was a moment ago (or ahead of it). A VideoFrame holds one picture.
function grabFrame() {
  if (typeof VideoFrame === 'undefined' || st.noVideoFrame) return video;
  try { return new VideoFrame(video); } catch (e) { st.noVideoFrame = true; return video; }
}
function releaseFrame() {
  if (frameSrc !== video && frameSrc && typeof frameSrc.close === 'function' && frameSrc !== heldBitmap) frameSrc.close();
  frameSrc = video;
}
// Runs one frame's analysis on a single grabbed frame. If this browser cannot use the grabbed
// frame somewhere, that frame is skipped and later frames read the <video> element as before.
function withFrame(fn) {
  frameSrc = grabFrame();
  try {
    fn();
  } catch (e) {
    if (frameSrc === video) throw e;
    st.noVideoFrame = true;
    console.warn('VideoFrame not usable here, reading the video element instead:', e);
  } finally {
    releaseFrame();
  }
}

function uploadCam() {
  gl.bindTexture(gl.TEXTURE_2D, T.cam);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, frameSrc);
  gl.generateMipmap(gl.TEXTURE_2D);   // mask refinement reads the camera at mask resolution
}

// The segmenter returns its mask at the size of the image it is given. Feeding the full camera
// frame meant reading back and processing ~2 million mask pixels every frame (the main cause of
// low fps at 1080p). The model works at 256 px internally anyway, so give it a 256-wide copy.
let segCanvas = null, segCtx = null;
function drawSegCanvas() {
  if (!segCanvas) {
    segCanvas = document.createElement('canvas');
    segCanvas.width = 256;
    segCanvas.height = Math.max(16, Math.round((256 * H) / W));
    segCtx = segCanvas.getContext('2d');
  }
  segCtx.drawImage(frameSrc, 0, 0, segCanvas.width, segCanvas.height);
  return segCanvas;
}

// MediaPipe Pose: one mask per detected person (needs a visible body). Returns false when nobody
// was found, so the caller can fall back to the general segmenter for that frame.
// Pose Crop: the model works on a 256x256 square. Squeezing the whole 16:9 picture into it wastes
// most of that square; instead a square box around the people (from last frame's body points) is
// cut out, so about twice as many model pixels land on the person (sharper edges, fewer mix-ups
// with a busy background). Every 30th frame, and whenever someone reaches the box border, the
// whole picture is used again so nobody is missed.
const POSE_CROP = 256;
let poseCanvas = null, poseCtx = null;
function drawPoseCrop(rect) {
  if (!poseCanvas) {
    poseCanvas = document.createElement('canvas');
    poseCanvas.width = poseCanvas.height = POSE_CROP;
    poseCtx = poseCanvas.getContext('2d');
  }
  poseCtx.drawImage(frameSrc, rect[0] * W, rect[1] * H, rect[2] * W, rect[3] * H, 0, 0, POSE_CROP, POSE_CROP);
  return poseCanvas;
}
// next frame's crop from this frame's body points (uv), or null for the whole picture
function nextPoseCrop(x0, y0, x1, y1) {
  if (x1 <= x0 || y1 <= y0) return null;
  const bw = (x1 - x0) * W, bh = (y1 - y0) * H;
  if (bw * 1.2 > H) return null;                      // the people are wider than the picture is tall
  let side = Math.max(bw, bh) * 1.45;                 // room for hair, hands and movement
  side = Math.min(H, Math.max(side, 0.35 * H));       // at most the picture height (still ~1.8x vs 16:9)
  let cx = ((x0 + x1) / 2) * W, cy = ((y0 + y1) / 2) * H - 0.06 * side;   // a bit more room above the head
  const prev = st.poseCrop;
  if (prev) {                                         // move smoothly, shrink slowly
    const pcx = (prev[0] + prev[2] / 2) * W, pcy = (prev[1] + prev[3] / 2) * H, ps = prev[2] * W;
    side = Math.max(side, ps * 0.95);
    cx = pcx + (cx - pcx) * 0.5; cy = pcy + (cy - pcy) * 0.5;
  }
  side = Math.min(side, H);
  cx = Math.min(W - side / 2, Math.max(side / 2, cx));
  cy = Math.min(H - side / 2, Math.max(side / 2, cy));
  return [(cx - side / 2) / W, (cy - side / 2) / H, side / W, side / H];
}
function runPose(now) {
  const seg = drawSegCanvas();
  const crop = st.poseCrop && st.frameNo % 30 !== 0 ? st.poseCrop : null;
  const rect = crop || [0, 0, 1, 1];
  const r = poser.detectForVideo(crop ? drawPoseCrop(crop) : seg, now);
  const masks = r.segmentationMasks || [];
  poseMasks = []; poseNoses = [];
  let x0 = 1, y0 = 1, x1 = 0, y1 = 0;
  for (let i = 0; i < masks.length; i++) {
    ensurePerson(masks[i].width, masks[i].height);
    poseMasks.push(Float32Array.from(masks[i].getAsFloat32Array()));
    const L = r.landmarks && r.landmarks[i];
    const toUv = (p) => [rect[0] + p.x * rect[2], rect[1] + p.y * rect[3]];
    poseNoses.push(L && L[0] ? toUv(L[0]) : null);
    if (L) for (const p of L) {
      const [u, v] = toUv(p);
      const cu = Math.min(1, Math.max(0, u)), cv = Math.min(1, Math.max(0, v));
      if (cu < x0) x0 = cu; if (cu > x1) x1 = cu; if (cv < y0) y0 = cv; if (cv > y1) y1 = cv;
    }
  }
  r.close();
  gridRect = rect;
  poseOK = poseMasks.length > 0;
  if (!poseOK) { st.poseCrop = null; return false; }
  // someone reaches the crop border (where it is not the picture border): use the whole picture next
  let edge = false;
  if (crop) {
    const chk = (j) => { for (const pm of poseMasks) if (pm[j] > 0.5) return true; return false; };
    for (let x = 0; x < SW && !edge; x += 2) {
      if (rect[1] > 0.001 && chk(x)) edge = true;
      if (rect[1] + rect[3] < 0.999 && chk((SH - 1) * SW + x)) edge = true;
    }
    for (let y = 0; y < SH && !edge; y += 2) {
      if (rect[0] > 0.001 && chk(y * SW)) edge = true;
      if (rect[0] + rect[2] < 0.999 && chk(y * SW + SW - 1)) edge = true;
    }
  }
  st.poseCrop = !edge ? nextPoseCrop(x0, y0, x1, y1) : null;
  const n = SW * SH;
  for (let j = 0; j < n; j++) {
    let p = 0;
    for (const mm of poseMasks) if (mm[j] > p) p = mm[j];
    person[j] = p;
  }
  updateLearned();
  return true;
}

// Pose mode: the user is the pose whose nose is nearest the chosen (closest) face, else the
// biggest one. Other poses are other people. Nothing else is ever part of a person.
function runHands(now) {
  handN = 0;
  if (!handTracker) return;
  const r = handTracker.detectForVideo(frameSrc, now);
  const hands = r.landmarks || [];
  for (let h = 0; h < Math.min(2, hands.length); h++) {
    const L = hands[h];
    for (let k = 0; k < 21; k++) { handPts[(h * 21 + k) * 2] = L[k].x; handPts[(h * 21 + k) * 2 + 1] = L[k].y; }
    // finger half-width ~ half the spacing of neighbouring knuckles (index-middle, middle-ring)
    const sp = (a, b) => Math.hypot((L[a].x - L[b].x) * W, (L[a].y - L[b].y) * H);
    handR[h] = 0.5 * (sp(5, 9) + sp(9, 13)) / 2 * 1.05;
    handN++;
  }
}

function selectFromPose() {
  const n = SW * SH;
  let main = -1;
  if (st.faceNose) {
    let bd = 0.15;
    poseNoses.forEach((q, i) => { if (!q) return; const d = Math.hypot(q[0] - st.faceNose[0], q[1] - st.faceNose[1]); if (d < bd) { bd = d; main = i; } });
  }
  if (main < 0) {
    let ba = -1;
    poseMasks.forEach((m, i) => { let a = 0; for (let j = 0; j < n; j += 3) a += m[j]; if (a > ba) { ba = a; main = i; } });
  }
  st.people = poseMasks.length;
  const M = poseMasks[main];
  for (let j = 0; j < n; j++) {
    const u = M[j];
    let ot = 0;
    for (let i = 0; i < poseMasks.length; i++) if (i !== main && poseMasks[i][j] > ot) ot = poseMasks[i][j];
    ot *= 1 - u;
    mainArr[j] = u;
    prevMain[j] = u > 0.3 ? 1 : 0;
    rgArr[4 * j] = u;
    rgArr[4 * j + 1] = ot;
    rgArr[4 * j + 2] = 0;
  }
  for (let j = 0; j < n; j++) rgArr[4 * j + 3] = 0;
  gl.bindTexture(gl.TEXTURE_2D, T.segRaw);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, SW, SH, 0, gl.RGBA, gl.FLOAT, rgArr);
  refineMask();
}

function runSeg(now) {
  gridRect = [0, 0, 1, 1];
  // This general segmenter runs only when Pose found nobody. On a busy background it often takes
  // objects for a person, so it is trusted only while a face is seen (someone is really there and
  // Pose just missed the body). With no face anywhere, the picture counts as empty.
  if (st.faceCount === 0) {
    ensurePerson(drawSegCanvas().width, segCanvas.height);
    person.fill(0);
    updateLearned();
    return;
  }
  const r = segmenter.segmentForVideo(drawSegCanvas(), now);
  const masks = r.confidenceMasks;
  if (masks && masks.length) {
    const bgc = masks[0];
    const arr = bgc.getAsFloat32Array();
    ensurePerson(bgc.width, bgc.height);
    for (let i = 0; i < person.length; i++) {
      const p = 1 - arr[i];
      person[i] = p;
      if (p < 0.1) st.seen[i] = 1;
    }
  }
  r.close();
  updateLearned();
}

function ensurePerson(sw, sh) {
  if (person && SW === sw && SH === sh) return;
  SW = sw; SH = sh;
  person = new Float32Array(SW * SH);
  mainArr = new Float32Array(SW * SH);
  rgArr = new Float32Array(SW * SH * 4);
  labels = new Int32Array(SW * SH);
  prevMain = new Uint8Array(SW * SH);
  bfs = new Int32Array(SW * SH);
  st.seen = new Uint8Array(SW * SH);
}

// Is anybody in the picture? (a face, or person-mask area above 0.3% of the frame)
function updateLearned() {
  if (!person) return;
  let a = 0, c = 0;
  for (let i = 0; i < person.length; i += 2) { c++; if (person[i] > 0.3) a++; }
  st.sceneEmpty = st.faceCount === 0 && (a / Math.max(1, c)) * gridRect[2] * gridRect[3] < 0.003;
}

// The background is learned only while nobody is in the picture (no shadows, no half-moved
// furniture next to a person). LEARN_SECONDS of empty picture in total = 100%.
const LEARN_SECONDS = 1.5;
// Learning needs LEARN_SECONDS of empty picture IN A ROW: if someone shows up before it is done, the
// half-learned background is thrown away and learning starts over (so no blurry half-person stays in
// it). Once done, the background is fixed for good: it is never updated again (B learns it anew).
function updateLearning(dt) {
  if (learnDone()) return;
  if (st.paused || st.running) return;
  if (st.sceneEmpty) {
    st.emptyT = (st.emptyT || 0) + dt;
  } else if ((st.emptyT || 0) > 0) {
    st.emptyT = 0;
    st.resetPlate = true;   // someone appeared: start the background over
  }
  st.learned = Math.min(1, (st.emptyT || 0) / LEARN_SECONDS);
  if (!st.learnDoneOnce && learnDone()) {
    st.learnDoneOnce = true;
    log(t('learnDoneLog'), 'ok');
  }
}

// Sandevistan only starts once the background has been learned with nobody in the picture.
function learnDone() { return st.learned >= 1; }

function updateLearnBanner() {
  const el = $('learnBanner');
  if (!el) return;
  const nag = performance.now() - (st.learnNag || -1e9) < 2500;
  if (learnDone() || !gl) { el.classList.add('hidden'); return; }
  const pct = Math.min(99, Math.floor(st.learned * 100));
  el.innerHTML = `${nag ? `<b>${t('learnNag')}</b><br>` : ''}`
    + t(st.sceneEmpty ? 'learning' : 'learnStepOut', { pct })
    + `<div class="barl"><i style="width:${pct}%"></i></div>`;
  el.classList.remove('hidden');
}

// Camera exposure / white balance lock (only cameras that support it): after the background is
// learned, brightness must not change when a person walks in, or the whole background would look
// "different" from the learned one.
async function setExposureLock(lock) {
  const tr = video.srcObject && video.srcObject.getVideoTracks ? video.srcObject.getVideoTracks()[0] : null;
  if (!tr || !tr.getCapabilities) { st.expLock = '지원 안 함'; return; }
  const caps = tr.getCapabilities(), cur = tr.getSettings(), adv = {};
  const mode = lock ? 'manual' : 'continuous';
  if (caps.exposureMode && caps.exposureMode.includes(mode)) {
    adv.exposureMode = mode;
    if (lock && cur.exposureTime) adv.exposureTime = cur.exposureTime;
  }
  if (caps.whiteBalanceMode && caps.whiteBalanceMode.includes(mode)) {
    adv.whiteBalanceMode = mode;
    if (lock && cur.colorTemperature) adv.colorTemperature = cur.colorTemperature;
  }
  if (!Object.keys(adv).length) { st.expLock = '지원 안 함'; return; }
  try {
    await tr.applyConstraints({ advanced: [adv] });
    st.expLock = lock ? '고정됨' : '자동';
  } catch (e) { st.expLock = '지원 안 함'; }
}

// Several faces may be visible. The closest one (largest on screen) is the Sandevistan user.
// While the mode runs the user is tracked by position, so it does not jump to somebody else.
function pickFace(faces) {
  const sizes = faces.map((L) => Math.hypot((L[33].x - L[263].x) * W, (L[33].y - L[263].y) * H));
  let largest = 0;
  for (let i = 1; i < faces.length; i++) if (sizes[i] > sizes[largest]) largest = i;
  if (!st.faceNose) return largest;
  let tracked = -1, best = 0.12;
  for (let i = 0; i < faces.length; i++) {
    const d = Math.hypot(faces[i][1].x - st.faceNose[0], faces[i][1].y - st.faceNose[1]);
    if (d < best) { best = d; tracked = i; }
  }
  if (tracked < 0) return st.running ? -1 : largest;
  if (!st.running && sizes[largest] > sizes[tracked] * 1.15) return largest;   // hysteresis
  return tracked;
}

function runFace(now) {
  const r = landmarker.detectForVideo(frameSrc, now);
  const faces = r.faceLandmarks || [];
  st.faceCount = faces.length;
  const fi = faces.length ? pickFace(faces) : -1;
  const L = fi >= 0 ? faces[fi] : null;
  st.face = !!L;
  st.otherNoses = faces.filter((_, i) => i !== fi).map((F2) => [F2[1].x, F2[1].y]);
  if (L) st.faceNose = [L[1].x, L[1].y];
  else if (!st.running) st.faceNose = null;
  if (L) {
    const px = (i) => [L[i].x * W, L[i].y * H];
    const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    const e = st.eyes;
    e.aw = dist(px(33), px(133));
    e.bw = dist(px(362), px(263));
    const ca = L.length > 473 ? L[468] : { x: (L[33].x + L[133].x) / 2, y: (L[33].y + L[133].y) / 2 };
    const cb = L.length > 473 ? L[473] : { x: (L[362].x + L[263].x) / 2, y: (L[362].y + L[263].y) / 2 };
    e.ax = ca.x; e.ay = ca.y; e.bx = cb.x; e.by = cb.y;
    EYE_A.concat(EYE_B).forEach((idx, j) => { e.poly[2 * j] = L[idx].x * W; e.poly[2 * j + 1] = L[idx].y * H; });
  }
  const cats = L && r.faceBlendshapes && r.faceBlendshapes[fi] && r.faceBlendshapes[fi].categories;
  if (cats) {
    const g = (n) => { const c = cats.find((x) => x.categoryName === n); return c ? c.score : 0; };
    st.browRaw = (g('browDownLeft') + g('browDownRight')) / 2;
  } else { st.browRaw = 0; }
}

// Split the segmentation (all people together) into separate people with connected components,
// then decide which one is the user: the body under the chosen (closest) face. Without a face, the
// body that overlaps the previous user the most, else the largest one. Small detached blobs
// (a raised hand, a gap in the mask) stay with the user unless another face is on them.
// CORE: weak mask regions below this do not connect blobs, so a faint "bridge" can no longer
// join a false detection (e.g. something on the wall) to the user's body
const CORE = 0.5, SOFT = 0.02;
function selectPerson() {
  if (!person) return;
  const n = SW * SH;
  labels.fill(0);
  const area = [0], ov = [0], pk = [0], bb = [[0, 0, 0, 0]];
  let nl = 0;
  for (let s = 0; s < n; s++) {
    if (labels[s] || person[s] < CORE) continue;
    nl++; area.push(0); ov.push(0); pk.push(0);
    const box = [SW, SH, -1, -1];
    bb.push(box);
    let top = 0;
    bfs[top++] = s; labels[s] = nl;
    while (top) {
      const i = bfs[--top];
      area[nl]++;
      if (prevMain[i]) ov[nl]++;
      if (person[i] > pk[nl]) pk[nl] = person[i];
      const x = i % SW, y = (i - x) / SW;
      if (x < box[0]) box[0] = x; if (x > box[2]) box[2] = x;
      if (y < box[1]) box[1] = y; if (y > box[3]) box[3] = y;
      if (x > 0 && !labels[i - 1] && person[i - 1] >= CORE) { labels[i - 1] = nl; bfs[top++] = i - 1; }
      if (x < SW - 1 && !labels[i + 1] && person[i + 1] >= CORE) { labels[i + 1] = nl; bfs[top++] = i + 1; }
      if (i >= SW && !labels[i - SW] && person[i - SW] >= CORE) { labels[i - SW] = nl; bfs[top++] = i - SW; }
      if (i < n - SW && !labels[i + SW] && person[i + SW] >= CORE) { labels[i + SW] = nl; bfs[top++] = i + SW; }
    }
  }
  // grow labels a few pixels into the soft mask edge
  for (let it = 0; it < 4; it++) {
    bfs.set(labels);
    for (let i = 0; i < n; i++) {
      if (bfs[i] || person[i] < SOFT) continue;
      const x = i % SW;
      labels[i] = (x > 0 && bfs[i - 1]) || (x < SW - 1 && bfs[i + 1]) || (i >= SW && bfs[i - SW]) || (i < n - SW && bfs[i + SW]) || 0;
    }
  }
  const at = (p) => {
    if (!p) return 0;
    const [gx, gy] = uvToGrid(p[0], p[1]);
    const cx = Math.round(gx), cy = Math.round(gy);
    const cnt = new Map();
    for (let y = cy - 4; y <= cy + 4; y++) for (let x = cx - 4; x <= cx + 4; x++) {
      if (x < 0 || y < 0 || x >= SW || y >= SH) continue;
      const l = labels[y * SW + x];
      if (l) cnt.set(l, (cnt.get(l) || 0) + 1);
    }
    let bl = 0, bc = 0;
    for (const [l, c] of cnt) if (c > bc) { bc = c; bl = l; }
    return bl;
  };
  let main = st.face ? at(st.faceNose) : 0;
  if (!main) {
    let bo = 0;
    for (let l = 1; l <= nl; l++) if (ov[l] > bo) { bo = ov[l]; main = l; }
  }
  if (!main) {
    let ba = 0;
    for (let l = 1; l <= nl; l++) if (area[l] > ba) { ba = area[l]; main = l; }
  }
  const otherFace = new Set(st.otherNoses.map(at));
  otherFace.delete(main);
  // 1 = user, 2 = another person, 0 = stray blob (a false detection: ignored, stays background)
  const cls = new Uint8Array(nl + 1);
  let people = main ? 1 : 0;
  for (let l = 1; l <= nl; l++) {
    if (l === main) { cls[l] = 1; continue; }
    if (otherFace.has(l)) { cls[l] = 2; people++; continue; }
    // anything else detached from the user (no face on it) is treated as a false detection and
    // ignored: the segmenter sometimes marks big blobs on plain walls, which must not become a
    // "frozen person" (someone with their back to the camera is therefore also ignored)
  }
  st.people = people;
  const keep = main ? userCore(cls, at) : null;
  for (let i = 0; i < n; i++) {
    const l = labels[i], p = person[i];
    const u = cls[l] === 1 && (!keep || keep[i]) ? p : 0;
    const ot = cls[l] === 2 ? p : 0;
    rgArr[4 * i + 2] = u || ot ? 0 : p;   // ignored (shown red in Debug View > 사람 마스크)
    mainArr[i] = u;
    prevMain[i] = u > 0.3 ? 1 : 0;
    rgArr[4 * i] = u;
    rgArr[4 * i + 1] = ot;
  }
  for (let i = 0; i < SW * SH; i++) rgArr[4 * i + 3] = 0;
  gl.bindTexture(gl.TEXTURE_2D, T.segRaw);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, SW, SH, 0, gl.RGBA, gl.FLOAT, rgArr);
  refineMask();
}

const OPEN_R = 2, GROW_R = 7;
let ero = null, tmpU8 = null, lab2 = null;
// Binary dilate (isMax) / erode along rows or columns in O(n): distance to the nearest 1 (dilate)
// or nearest 0 (erode, outside the image counts as 0), from both sides.
function minMax1D(src, dst, r, isMax, horiz, w = SW, h = SH) {
  const lines = horiz ? h : w, len = horiz ? w : h, step = horiz ? 1 : w;
  const want = isMax ? 1 : 0;
  for (let k = 0; k < lines; k++) {
    const base = horiz ? k * w : k;
    let last = isMax ? -1e9 : -1;   // erode: virtual 0 just before the start
    for (let j = 0; j < len; j++) {
      const p = base + j * step;
      if (src[p] === want) last = j;
      dst[p] = Math.min(255, j - last);   // distance to the previous "want" pixel (fits in a byte)
    }
    last = isMax ? 1e9 : len;
    for (let j = len - 1; j >= 0; j--) {
      const p = base + j * step;
      if (src[p] === want) last = j;
      const d = Math.min(dst[p], last - j);
      dst[p] = isMax ? (d <= r ? 1 : 0) : (d > r ? 1 : 0);
    }
  }
}
function userCore(cls, at) {
  const n = SW * SH;
  if (!ero || ero.length !== n) { ero = new Uint8Array(n); tmpU8 = new Uint8Array(n); lab2 = new Int32Array(n); }
  for (let i = 0; i < n; i++) ero[i] = cls[labels[i]] === 1 && person[i] >= CORE ? 1 : 0;
  minMax1D(ero, tmpU8, OPEN_R, false, true);
  minMax1D(tmpU8, ero, OPEN_R, false, false);
  // components of the eroded mask
  lab2.fill(0);
  const ar = [0], ovp = [0];
  let nl = 0;
  for (let s = 0; s < n; s++) {
    if (!ero[s] || lab2[s]) continue;
    nl++; ar.push(0); ovp.push(0);
    let top = 0;
    bfs[top++] = s; lab2[s] = nl;
    while (top) {
      const i = bfs[--top];
      ar[nl]++;
      if (prevMain[i]) ovp[nl]++;
      const x = i % SW;
      if (x > 0 && ero[i - 1] && !lab2[i - 1]) { lab2[i - 1] = nl; bfs[top++] = i - 1; }
      if (x < SW - 1 && ero[i + 1] && !lab2[i + 1]) { lab2[i + 1] = nl; bfs[top++] = i + 1; }
      if (i >= SW && ero[i - SW] && !lab2[i - SW]) { lab2[i - SW] = nl; bfs[top++] = i - SW; }
      if (i < n - SW && ero[i + SW] && !lab2[i + SW]) { lab2[i + SW] = nl; bfs[top++] = i + SW; }
    }
  }
  if (!nl) return null;   // user too thin to erode (far away): no filtering
  // pick the part with the face, else the one overlapping the previous user most, else the largest
  let pick = 0;
  if (st.face && st.faceNose) {
    const [gx, gy] = uvToGrid(st.faceNose[0], st.faceNose[1]);
    const cx = Math.round(gx), cy = Math.round(gy);
    let bd = 1e9;
    for (let y = Math.max(0, cy - 12); y <= Math.min(SH - 1, cy + 12); y++) {
      for (let x = Math.max(0, cx - 12); x <= Math.min(SW - 1, cx + 12); x++) {
        const l = lab2[y * SW + x];
        const d = (x - cx) * (x - cx) + (y - cy) * (y - cy);
        if (l && d < bd) { bd = d; pick = l; }
      }
    }
  }
  if (!pick) { let b = 0; for (let l = 1; l <= nl; l++) if (ovp[l] > b) { b = ovp[l]; pick = l; } }
  if (!pick) { let b = 0; for (let l = 1; l <= nl; l++) if (ar[l] > b) { b = ar[l]; pick = l; } }
  for (let i = 0; i < n; i++) ero[i] = lab2[i] === pick ? 1 : 0;
  minMax1D(ero, tmpU8, GROW_R, true, true);
  minMax1D(tmpU8, ero, GROW_R, true, false);
  return ero;
}

function refineMask() {
  pass(prog.refine, F.segPre, MW, MH, (p) => {
    bindTex(p, 'uRaw', T.segRaw);
    bindTex(p, 'uCam', T.cam);
    u2f(p, 'uRawRes', SW, SH);
    u4f(p, 'uRect', gridRect[0], gridRect[1], gridRect[2], gridRect[3]);
    u1f(p, 'uLod', Math.max(0, Math.log2(Math.max((W * gridRect[2]) / SW, (H * gridRect[3]) / SH))));
    u1f(p, 'uSigC', 0.035);   // snap the upscaled AI mask to image edges
    bindTex(p, 'uMatte', T.matte);
    u1f(p, 'uMode', 0);
  });
  postMask();
}

// guided filter (edges follow the camera image) + motion-aware temporal smoothing
function postMask() {
  const mode = maskMode();
  const useGF = gfOK && mode !== 1;   // guided filter: always on (fixed radius / smoothness below)
  // hand step first, so the guided filter + smoothing below also clean the hand
  let src = T.segPre;
  if (handN > 0) {
    pass(prog.hand, F.segH, MW, MH, (p) => {
      bindTex(p, 'uSeg', T.segPre);
      bindTex(p, 'uCam', T.cam);
      bindTex(p, 'uPlate', T.plateA);
      u2f(p, 'uImg', W, H);
      u1i(p, 'uHandN', handN);
      u2f(p, 'uHandR', handR[0], handR[1]);
      u2f(p, 'uGap', 0.1, 0.06);   // finger-gap colour / skin tolerance (fixed; Hand Colour Difference Tolerance does the rest)
      u4f(p, 'uHandP', 1, P.handShrink, P.handWidth, 6);   // hand threshold and edge softness fixed
      if (p.u.uHand != null) gl.uniform2fv(p.u.uHand, handPts);
    });
    src = T.segH;
  }
  // guided filter: (a, b) coefficients into tB, using tA as scratch
  const guided = (radius, eps, tA, fA, tB, fB) => {
    const r = Math.max(1, radius);
    const sx = r / 8 / MW, sy = r / 8 / MH;
    const box = (s2, dst, dx, dy) => pass(prog.gfBox, dst, MW, MH, (p) => { bindTex(p, 'uSrc', s2); u2f(p, 'uStep', dx, dy); });
    pass(prog.gfPrep, fA, MW, MH, (p) => { bindTex(p, 'uSeg', src); bindTex(p, 'uCam', T.cam); });
    box(tA, fB, sx, 0); box(tB, fA, 0, sy);
    pass(prog.gfAB, fB, MW, MH, (p) => { bindTex(p, 'uMean', tA); u1f(p, 'uEps', eps); });
    box(tB, fA, sx, 0); box(tA, fB, 0, sy);
  };
  if (useGF) guided(3, 0.001, T.gf1, F.gf1, T.gf2, F.gf2);
  // the hand gets its own guided filter (own radius / smoothness), blended in over the hand area
  const useHandGF = gfOK && handN > 0 && src === T.segH;   // hand guided filter: always on, fixed
  if (useHandGF) guided(2, 0.0005, T.gf3, F.gf3, T.gf4, F.gf4);
  const prevT = T.seg === T.segA ? T.segA : T.segB;
  const outF = T.seg === T.segA ? F.segB : F.segA;
  pass(prog.gfOut, outF, MW, MH, (p) => {
    bindTex(p, 'uAB', useGF ? T.gf2 : src);
    bindTex(p, 'uCam', T.cam);
    bindTex(p, 'uSeg', src);
    bindTex(p, 'uPrev', prevT);
    bindTex(p, 'uRaw', T.segRaw);
    u1f(p, 'uOn', useGF ? 1 : 0);
    bindTex(p, 'uABH', useHandGF ? T.gf4 : src);
    u1f(p, 'uOnH', useHandGF ? 1 : 0);
    u1f(p, 'uStab', st.paused ? 0 : 0.9);
  });
  T.seg = T.seg === T.segA ? T.segB : T.segA;
  // 1) Pose AI + colour difference to the learned background (see MASK_FUSE)
  pass(prog.mfuse, F.fuse, MW, MH, (p) => {
    bindTex(p, 'uAi', T.seg);
    bindTex(p, 'uCam', T.cam);
    bindTex(p, 'uPlate', T.plateA);
    u2f(p, 'uRes', W, H);
    bindTex(p, 'uZone', T.segH);
    u1f(p, 'uHandTol', P.handColorTol);
    u4f(p, 'uF', P.colorTol, 16, learnDone() ? 1 : 0, handN > 0 ? 1 : 0);   // band: 16 camera px around the AI outline
  });
  let cur = T.fuse;
  // 2) outline smoothing that keeps finger gaps open: 4 small steps (see MASK_FLOW). Removes bumps
  //    and small holes left by the colour comparison (e.g. a printed curtain behind the hand).
  const es = (P.edgeSmooth * MW) / W;
  if (es > 0.3) {
    const tex = [T.flA, T.flB], fbo = [F.flA, F.flB];
    for (let i = 0; i < 4; i++) {
      const src = cur;
      pass(prog.mflow, fbo[i % 2], MW, MH, (p) => { bindTex(p, 'uSrc', src); u2f(p, 'uStep', es / MW, es / MH); });
      cur = tex[i % 2];
    }
  }
  // 3) anti-shake (see MASK_STAB). Not while paused, so setting changes show at once.
  const cut = 0.5;
  const smoothed = cur;
  let state = smoothed;
  if (P.antiShake > 0 && !st.paused) {
    pass(prog.mstab, F.stB, MW, MH, (p) => {
      bindTex(p, 'uSrc', smoothed);
      bindTex(p, 'uPrev', T.stA);
      bindTex(p, 'uCam', T.cam);
      bindTex(p, 'uPlate', T.plateA);
      u4f(p, 'uS', cut, P.antiShake * 0.5, Math.max(0, Math.log2(W / MW)) + 1, learnDone() ? 1 : 0);
      u1f(p, 'uReset', st.stabFresh ? 0 : 1);
    });
    st.stabFresh = true;
    [T.stA, T.stB] = [T.stB, T.stA];
    [F.stA, F.stB] = [F.stB, F.stA];
    state = T.stA;
  } else {
    st.stabFresh = false;
  }
  // 4) smooth reference shape (the AI body blurred by 16 camera px), to tell wrong parts (holes,
  //    stray blobs) from the normal curved outline
  const rr = (16 * MW) / W;
  pass(prog.mblur, F.segS1, MW, MH, (p) => { bindTex(p, 'uSrc', T.seg); u2f(p, 'uStep', rr / 4 / MW, 0); });
  pass(prog.mblur, F.segS2, MW, MH, (p) => { bindTex(p, 'uSrc', T.segS1); u2f(p, 'uStep', 0, rr / 4 / MH); });
  // 5) solid mask (no half-transparent patches) + speck cleanup; alpha marks the wrong parts
  pass(prog.mstabOut, F.stOut, MW, MH, (p) => {
    bindTex(p, 'uSrc', smoothed); bindTex(p, 'uState', state); u2f(p, 'uTexel', 1 / MW, 1 / MH); u1f(p, 'uCut', cut);
    bindTex(p, 'uRef', T.segS2); bindTex(p, 'uZone', T.segH); u1f(p, 'uHandOn', handN > 0 ? 1 : 0);
  });
  cur = T.stOut;
  // 6) Edge Feather: soften the finished (solid) outline by blurring it
  const fe = (P.edgeFeather * MW) / W;
  if (fe > 0.3) {
    pass(prog.mblur, F.segS1, MW, MH, (p) => { bindTex(p, 'uSrc', T.stOut); u2f(p, 'uStep', fe / 4 / MW, 0); });
    pass(prog.mblur, F.segS2, MW, MH, (p) => { bindTex(p, 'uSrc', T.segS1); u2f(p, 'uStep', 0, fe / 4 / MH); });
    cur = T.segS2;
  }
  T.segDraw = cur;
}

// ---------------------------------------------------------------- mode logic
function startSandevistan() {
  if (!learnDone()) { st.learnNag = performance.now(); updateLearnBanner(); return; }
  st.running = true;
  st.t0 = performance.now();
  st.runId++;
  st.exitPlayed = false;
  st.exitAt = null;
  st.vanish = null;
  st.stampCount = 0;
  st.lastStampE = -1e9;
  for (const s of st.stamps) s.on = 0;
  freezeBackground();
  sfx.play('on', P.sfxVolume);
  // Trails start vanishing only after the activation sound has ended. If that sound is longer
  // than (Mode Duration - Vanish Time), the mode is extended so the vanish still gets its full time.
  st.exitStart = Math.max(Math.max(0, P.duration - P.exitTime), sfx.tail('on') + P.exitDelay);
  st.dur = Math.max(P.duration, st.exitStart + P.exitTime);
  // Only MAX trail copies fit in memory. If Stamp Interval would need more than that before the
  // vanish starts, the newest copy would overwrite the oldest (trails would seem to vanish early),
  // so space the copies out just enough that all of them fit.
  st.stampEvery = Math.max(P.stampInterval, st.exitStart / MAX);
}

function endSandevistan() {
  st.running = false;
  st.uses++;
  if (st.uses >= P.psyAfter) { st.uses = 0; startCyberpsycho(); }
  updateCountInfo();
}

function startCyberpsycho() {
  st.psyUntil = performance.now() + P.psyDuration * 1000;
  if (P.psyEnable) sfx.play('psy', P.psyVolume);   // eye glitch off → no cyberpsycho sound either
  updateCountInfo();
}

// Bounding box of the user (uv, padded) so the composite can skip stamps far from a pixel
function userBox() {
  let x0 = SW, y0 = SH, x1 = -1, y1 = -1;
  if (mainArr) {
    for (let y = 0; y < SH; y++) {
      const r = y * SW;
      for (let x = 0; x < SW; x++) {
        if (mainArr[r + x] > 0.05) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      }
    }
  }
  if (x1 < 0) return [1, 1, 0, 0];   // nobody: empty box
  const pad = 2 + (4 / (W * gridRect[2])) * SW;
  const [gx, gy, gw, gh] = gridRect;
  return [gx + ((x0 - pad) / SW) * gw, gy + ((y0 - pad) / SH) * gh, gx + ((x1 + 1 + pad) / SW) * gw, gy + ((y1 + 1 + pad) / SH) * gh];
}

// Small (64 px wide) on/off copy of the user's mask at the moment a trail copy is taken. Used to
// see how much of the picture actually changes when that copy vanishes.
const LMW = 64;
function lowMask(dst) {
  if (!mainArr || !SW || !SH) return null;
  // always in whole-picture coordinates (the grid may cover only a crop), so copies compare
  const lw = LMW, lh = Math.max(1, Math.round((LMW * H) / W));
  if (!dst || dst.length !== lw * lh) dst = new Uint8Array(lw * lh);
  for (let y = 0; y < lh; y++) {
    for (let x = 0; x < lw; x++) {
      const [gx, gy] = uvToGrid((x + 0.5) / lw, (y + 0.5) / lh);
      const sx = Math.floor(gx), sy = Math.floor(gy);
      dst[y * lw + x] = sx >= 0 && sy >= 0 && sx < SW && sy < SH && mainArr[sy * SW + sx] > 0.5 ? 1 : 0;
    }
  }
  return dst;
}

// Vanish schedule. Copies go oldest first, but each copy gets vanish time in proportion to how
// much of the picture changes when it disappears: the part of it NOT covered by the next newer
// copy. Copies taken while standing still lie under the newer ones (removing them changes nothing
// on screen), so they get almost no time; otherwise the picture would seem to stand still and then
// lose the last stacked copies all at once. Result: the visible trail shrinks at an even pace.
function vanishPlan() {
  const list = st.stamps.filter((s) => s.on).sort((a, b) => a.t - b.t);
  const n = list.length;
  const w = list.map((s, i) => {
    const a = s.low, b = i + 1 < n ? list[i + 1].low : null;
    let c = 0, tot = 0;
    if (a) for (let j = 0; j < a.length; j++) if (a[j]) { tot++; if (!b || b.length !== a.length || !b[j]) c++; }
    return c + 0.5;   // identical copies still take a moment, so nothing is skipped
  });
  const W = w.reduce((x, y) => x + y, 0) || 1;
  let acc = 0;
  const mid = w.map((x) => { const m = (acc + x / 2) / W; acc += x; return m; });
  return { ts: list.map((s) => s.t), mid };
}

function tryStamp(E) {
  if (E - st.lastStampE < (st.stampEvery || P.stampInterval) * 0.999) return;
  if (E >= st.dur) return;
  if (st.exitAt != null && E >= st.exitAt) return;   // no new trails once they start vanishing
  st.lastStampE = E;
  const k = st.stampCount % MAX;
  st.stampCount++;
  renderPending();
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, F.pend);
  gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, F.layer);
  gl.framebufferTextureLayer(gl.DRAW_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, T.stampC, 0, k);
  gl.blitFramebuffer(0, 0, WW, WH, 0, 0, WW, WH, gl.COLOR_BUFFER_BIT, gl.NEAREST);
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
  gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
  // the copy remembers where it is wrong right now; COMPOSITE keeps drawing crackling streaks there
  gl.bindFramebuffer(gl.FRAMEBUFFER, F.glayer);
  gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, T.stampG, 0, k);
  pass(prog.gsnap, F.glayer, GW, GH, (p) => {
    maskUniforms(p, W, H, 1);   // same px scale as the final picture
    u4f(p, 'uGlitch', 0, P.smearGlitch, Math.floor(st.frameNo / 2) % 997, P.glitchBlock);
  });
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  const s = st.stamps[k];
  s.on = 1;
  s.serial = ++stampSerial;
  s.t = Math.max(0.0001, E / st.dur);
  s.E = E;
  s.mean = 0;
  s.box = userBox();
  s.low = lowMask(s.low);
}

function updateLogic(now, dt) {
  updateLearning(dt);
  // eyebrows -> Sandevistan
  const k = 1 - Math.exp(-dt / 0.05);
  st.brow += (st.browRaw - st.brow) * k;
  if (!st.running && st.brow >= P.threshold && st.browPrev < P.threshold) startSandevistan();
  st.browPrev = st.brow;

  if (st.running) {
    const E = (now - st.t0) / 1000;
    // The off sound is started early by its lead (quiet start of the file + audio output delay), so
    // the trails start vanishing exactly when the sound is heard.
    const exitStart = st.exitStart;
    const lead = sfx.lead('off');
    if (!st.exitPlayed && E >= exitStart - lead) {
      st.exitPlayed = true;
      sfx.play('off', P.offVolume);
      st.exitAt = E + lead;   // when the sound is heard (= exitStart, or later if the lead is longer than the mode)
    }
    tryStamp(E);
    if (E >= st.dur) endSandevistan();
  }

  // psychosis eyes gate (eye wide / cyberpsycho mode / forced), lagged
  const psyMode = now < st.psyUntil;
  const gate = P.psyForce || (P.psyEnable && psyMode);   // the preview works even with the eye glitch off
  if (gate) st.psyAmt += (1 - st.psyAmt) * (1 - Math.exp(-dt / 0.04));
  else st.psyAmt *= Math.exp(-dt / Math.max(0.01, P.psyHold));
  if (st.psyAmt < 0.001) st.psyAmt = 0;
}

// ---------------------------------------------------------------- rendering
let unit = 0;
function bindTex(p, name, tex, target = gl.TEXTURE_2D) {
  const loc = p.u[name];
  if (loc == null) return;
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(target, tex);
  gl.uniform1i(loc, unit);
  unit++;
}
function u1f(p, n, x) { if (p.u[n] != null) gl.uniform1f(p.u[n], x); }
function u1i(p, n, x) { if (p.u[n] != null) gl.uniform1i(p.u[n], x); }
function u2f(p, n, x, y) { if (p.u[n] != null) gl.uniform2f(p.u[n], x, y); }
function u4f(p, n, x, y, z, w) { if (p.u[n] != null) gl.uniform4f(p.u[n], x, y, z, w); }

function pass(p, fbo, w, h, setup) {
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.viewport(0, 0, w, h);
  gl.useProgram(p.p);
  unit = 0;
  setup(p);
  gl.bindVertexArray(vao);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}

function maskUniforms(p, w, h, shrinkScale = 1) {
  bindTex(p, 'uSeg', T.segDraw || T.seg);
  // The finished mask is solid (0 or 1). With Edge Feather it is blurred: 0.5 is the real outline,
  // 1 is inside. Only the inside half (0.5 -> 1) is shown as the soft ramp, so the edge fades INWARD
  // and ends exactly at the outline: nothing outside the person (live background) is ever drawn.
  if (P.edgeFeather > 0) u4f(p, 'uMask', 0.75, 0.25, P.maskShrink * shrinkScale, 0);
  else u4f(p, 'uMask', 0.5, 0.1, P.maskShrink * shrinkScale, 0);
  u2f(p, 'uRes', w, h);
}

function renderPending() {
  pass(prog.pend, F.pend, WW, WH, (p) => {
    maskUniforms(p, WW, WH, WW / W);
    bindTex(p, 'uCam', T.cam);
  });
}

function updatePlate() {
  pass(prog.bg, F.plateB, WW, WH, (p) => {
    maskUniforms(p, WW, WH, WW / W);
    bindTex(p, 'uCam', T.cam);
    bindTex(p, 'uPrev', T.plateA);
    u1f(p, 'uRate', 0.15);
    u1f(p, 'uMargin', 0);
    u1f(p, 'uReset', st.resetPlate ? 1 : 0);
    u1f(p, 'uAll', 1);   // nobody in the picture: learn every pixel
  });
  st.resetPlate = false;
  [T.plateA, T.plateB] = [T.plateB, T.plateA];
  [F.plateA, F.plateB] = [F.plateB, F.plateA];
}

// The mask always comes from Pose (or the MediaPipe segmenter when no pose is found).
function maskMode() { return 0; }

function freezeBackground() {
  pass(prog.prem, F.prem, WW, WH, (p) => bindTex(p, 'uPlate', T.plateA));
  gl.bindTexture(gl.TEXTURE_2D, T.prem);
  gl.generateMipmap(gl.TEXTURE_2D);
  pass(prog.fill, F.frozen, WW, WH, (p) => {
    maskUniforms(p, WW, WH, WW / W);   // other people are frozen as they are right now
    bindTex(p, 'uPlate', T.plateA);
    bindTex(p, 'uPrem', T.prem);
    bindTex(p, 'uCam', T.cam);
  });
}

const stampU = new Float32Array(MAX * 4);
const boxU = new Float32Array(MAX * 4);
const DEBUG = { none: 0, mask: 1, depth: 2, plate: 3, bgdiff: 4 };

function render(now, frozen = false) {
  // learn only while nobody is in the picture, and only until learning is done (then it stays fixed)
  if (person && !frozen && st.sceneEmpty && !st.running && !learnDone()) updatePlate();

  let E = 0, fade = 0, flash = 0, exitP = 0;
  if (st.running) {
    E = (now - st.t0) / 1000;
    // trails start vanishing when the off sound is heard (st.exitAt), and are gone at the end
    const D = st.dur;
    const Sx = st.exitAt != null ? Math.min(st.exitAt, D - 0.001) : D + 1;
    fade = Math.min(1, E / 0.25) * Math.min(1, Math.max(0, D - E) / 0.15);
    flash = Math.max(0, 1 - E / 0.35) * 0.8;
    // Steady speed: the vanish front moves linearly from the oldest trail to the newest over the
    // vanish time, so trails disappear one after another at an even pace (oldest first).
    if (E >= Sx) {
      if (!st.vanish) st.vanish = vanishPlan();
      const r = Math.min(1, (E - Sx) / Math.max(0.001, D - Sx));
      const { ts, mid } = st.vanish;
      let i = -1;
      while (i + 1 < mid.length && mid[i + 1] <= r) i++;
      exitP = r >= 1 ? 1 : (i >= 0 ? ts[i] : -1);   // every copy up to ts[i] is gone
    }
  }
  for (let k = 0; k < MAX; k++) {
    const s = st.stamps[k];
    stampU[4 * k] = s.t; stampU[4 * k + 1] = (((P.hueStart + (s.E || 0) * 60 * P.hueSpeed) % 1) + 1) % 1; stampU[4 * k + 2] = s.mean; stampU[4 * k + 3] = s.on;
    boxU.set(s.box, 4 * k);
  }
  const dbg = DEBUG[P.debugView] ?? 0;
  pass(prog.comp, F.comp, W, H, (p) => {
    maskUniforms(p, W, H, 1);
    bindTex(p, 'uCam', T.cam);
    bindTex(p, 'uFrozen', P.debugView === 'plate' ? T.plateA : T.frozen);
    bindTex(p, 'uLiveDepth', T.depth);
    bindTex(p, 'uPlate', T.plateA);
    bindTex(p, 'uStampC', T.stampC, gl.TEXTURE_2D_ARRAY);
    bindTex(p, 'uStampG', T.stampG, gl.TEXTURE_2D_ARRAY);
    if (p.u.uStamp != null) gl.uniform4fv(p.u.uStamp, stampU);
    if (p.u.uBox != null) gl.uniform4fv(p.u.uBox, boxU);
    u4f(p, 'uState', fade, flash, P.greenStrength, st.running ? 1 : 0);
    u4f(p, 'uTrail', P.trailAlpha, exitP, 1, P.tint);
    u4f(p, 'uLook', 0, P.pastel, 0, 0);
    u4f(p, 'uEdge', 0, 0, 0, 0);
    u4f(p, 'uDepth', 0, 0, 0, 0);
    u1i(p, 'uDebug', dbg);
    u1i(p, 'uCount', Math.min(st.stampCount, MAX));
    // live glitch in the colour the next copy gets
    u4f(p, 'uGlitch', (((P.hueStart + E * 60 * P.hueSpeed) % 1) + 1) % 1, P.smearGlitch, Math.floor(st.frameNo / 2) % 997, P.glitchBlock);
  });

  const e = st.eyes;
  pass(prog.psy, null, W, H, (p) => {
    bindTex(p, 'uSrc', T.comp);
    u2f(p, 'uOut', W, H);
    u4f(p, 'uL', e.ax, e.ay, e.aw, 0);
    u4f(p, 'uR', e.bx, e.by, e.bw, 0);
    u4f(p, 'uP', st.psyAmt, st.frameNo % 100000, P.psyCopies, P.psySpread);
    u4f(p, 'uQ', P.psyFeather, 0, 0, P.psyFlicker);
    u4f(p, 'uS', (now / 1000) % 10000, P.psyLife, P.psyMove, P.psyExpand);
    u4f(p, 'uT', P.psyStretch, P.psyStretchChance, P.psyStretchRate, 0);
    if (p.u.uPoly != null) gl.uniform2fv(p.u.uPoly, e.poly);
  });
}

// ---------------------------------------------------------------- main loop
function frame(now) {
  requestAnimationFrame(frame);
  if (st.paused) {
    // frozen frame, but keep redrawing it so colour / mask settings can be adjusted while paused
    if (person) refineMask();
    render(st.pausedAt, true);
    return;
  }
  if (video.readyState < 2) return;
  const dt = Math.min(0.1, Math.max(0.001, (now - (st.lastNow || now)) / 1000));
  st.lastNow = now;
  if (video.currentTime !== st.lastVideoTime) {
    st.lastVideoTime = video.currentTime;
    st.frameNo++;
    withFrame(() => {
      let t = performance.now();
      const lap = (k) => { const n2 = performance.now(); prof[k] = prof[k] * 0.9 + (n2 - t) * 0.1; t = n2; };
      uploadCam(); lap('up');
      const usePose = poser && runPose(now);
      if (!usePose) runSeg(now);
      lap('seg');
      runFace(now); lap('face');
      runHands(now);
      if (usePose) selectFromPose(); else selectPerson();
      lap('sel');
    });
  }
  updateLogic(now, dt);
  const tr = performance.now();
  render(now);
  prof.ren = prof.ren * 0.9 + (performance.now() - tr) * 0.1;
  st.frames++;
  if (now - st.fpsT > 500) {
    st.fps = (st.frames * 1000) / (now - st.fpsT);
    st.frames = 0; st.fpsT = now;
    updateHud(now);
  }
}

// ---------------------------------------------------------------- pause
// Freezes the whole picture (and every timer / sound), so the current frame can be looked at.
function togglePause() {
  const now = performance.now();
  if (!st.paused) {
    st.paused = true;
    st.pausedAt = now;
    video.pause();
    if (sfx.ctx) sfx.ctx.suspend();
  } else {
    const shift = now - st.pausedAt;
    st.paused = false;
    st.t0 += shift;
    if (st.psyUntil > st.pausedAt) st.psyUntil += shift;
    st.lastNow = 0;
    video.play();
    if (sfx.ctx) sfx.ctx.resume();
  }
  $('pauseBadge').classList.toggle('hidden', !st.paused);
  $('kPauseLabel').textContent = t(st.paused ? 'kResume' : 'kPause');
}

// ---------------------------------------------------------------- UI
function updateCountInfo() { updateStatus(); }

function applyView() {
  canvas.classList.add('mirror');   // always mirrored
}

// Save every current setting as the defaults ("모든 값 기본값으로" then returns to them)
async function saveDefaultsNow() {
  const info = $('defaultsInfo');
  if (!window.confirm(t('saveConfirm'))) return;
  const where = await saveAsDefaults(P);
  // sound files picked in this browser become the default sounds (files in sounds/ next to index.html)
  const snd = await sfx.saveAsDefaults();
  if (!info) return;
  info.textContent = t(where === 'file' ? 'savedFile' : where === 'local' ? 'savedLocal' : 'saveFail')
    + (snd.count ? (snd.ok ? t('soundsSaved', { n: snd.count }) : t('soundsFail')) : '');
}

let panelReady = false;
function setupPanel() {
  const actions = {
    // each sound file right under its volume
    sound: [
      { type: 'file', dev: true, key: 'soundOn', after: 'sfxVolume', onFile: (f) => sfx.setFile('on', f), onReset: () => sfx.reset('on'), nameId: 'nameOn' },
      { type: 'file', dev: true, key: 'soundOff', after: 'offVolume', onFile: (f) => sfx.setFile('off', f), onReset: () => sfx.reset('off'), nameId: 'nameOff' },
      { type: 'file', dev: true, key: 'soundPsy', after: 'psyVolume', onFile: (f) => sfx.setFile('psy', f), onReset: () => sfx.reset('psy'), nameId: 'namePsy' },
    ],
    psychosis: [
      { type: 'button', dev: true, key: 'resetCount', after: 'psyDuration', onClick: () => { st.uses = 0; updateCountInfo(); } },
    ],
  };
  uiSet = buildPanel($('groups'), PARAMS, GROUPS, P, onParam, actions, $('quickParams'));
  setupQuick();
  $('saveDefaults').classList.toggle('hidden', !DEV);   // deployed site: no saving defaults
  if (!panelReady && DEV) { panelReady = true; setupEditor({ rerender: () => { applyStatic(); setupPanel(); applyOrder($('panel')); } }); }
  sfx.onNames = () => {
    const set = (id, k) => { const el = $(id); if (el) el.textContent = t('soundCurrent', { name: sfx.names[k] || t('soundDefault') }); };
    set('nameOn', 'on'); set('nameOff', 'off'); set('namePsy', 'psy');
  };
  sfx.onNames();
  updateCountInfo();
  $('saveDefaults').onclick = saveDefaultsNow;
  $('resetParams').onclick = () => {
    Object.assign(P, defaults());
    for (const d of PARAMS) uiSet[d.k] && uiSet[d.k](P[d.k]);
    saveParams(P); applyView(); updateCountInfo();
  };
  $('panelToggle').onclick = () => $('panel').classList.toggle('hidden');
}

// Simple panel: shortcut buttons and the advanced-settings switch.
const ADV_KEY = 'sandevistan-web-advanced';
function setupQuick() {
  const btn = (id, fn) => { $(id).onclick = (e) => { e.currentTarget.blur(); fn(); }; };   // blur: Space must not click it again
  btn('kTrigger', () => { if (!st.paused) startSandevistan(); });
  btn('kPause', togglePause);
  btn('kPsy', () => { if (!st.paused) { st.uses = 0; startCyberpsycho(); } });
  btn('kRelearn', () => { if (!st.paused) resetBackground(); });
  btn('kPanel', () => $('panel').classList.add('hidden'));
  btn('kFull', toggleFullscreen);
  let adv = false;
  try { adv = localStorage.getItem(ADV_KEY) === '1'; } catch (e) { /* ignore */ }
  const show = (on) => {
    $('advanced').classList.toggle('hidden', !on);
    $('advToggle').textContent = t(on ? 'advClose' : 'advOpen');
    try { localStorage.setItem(ADV_KEY, on ? '1' : '0'); } catch (e) { /* ignore */ }
  };
  show(adv);
  btn('advToggle', () => show($('advanced').classList.contains('hidden')));
  $('kPauseLabel').textContent = t(st.paused ? 'kResume' : 'kPause');
  updateStatus();
}

function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen();
}

// Frown level against the Sandevistan trigger, and uses against the cyberpsycho trigger.
const BROW_MAX = 0.5;   // frown bar scale = the Sandevistan trigger slider range
function updateStatus() {
  const el = $('status');
  if (!el || $('panel').classList.contains('hidden')) return;
  const uses = Math.min(1, st.uses / Math.max(1, P.psyAfter));
  el.innerHTML = `
    <div class="srow"><span>${t('statusBrow')}</span><span>${st.brow.toFixed(2)} / ${P.threshold.toFixed(2)}</span></div>${bar(st.brow / BROW_MAX, P.threshold / BROW_MAX)}
    <div class="srow"><span>${t('statusUses')}</span><span>${st.uses} / ${P.psyAfter}</span></div>${bar(uses, null, true)}`;
}

// Switch Korean / English: fixed page text, panel (keeps open groups), camera list, counters.
function changeLanguage(l) {
  setLang(l);
  listCameras(false);
  if (gl) { setupPanel(); updateHud(performance.now()); }
}

function onParam(k) {
  saveParams(P);
  if (k === 'psyAfter' || k === 'threshold') updateStatus();
}

window.addEventListener('keydown', (e) => {
  const tg = e.target;
  if (tg && (tg.tagName === 'SELECT' || tg.tagName === 'TEXTAREA' || (tg.tagName === 'INPUT' && !/^(range|checkbox|button|file)$/.test(tg.type)))) return;
  if (tg && tg.tagName === 'INPUT') tg.blur();
  if (!gl) return;
  if (e.key === 's' || e.key === 'S') { togglePause(); return; }
  if (e.key === 'h' || e.key === 'H') { $('panel').classList.toggle('hidden'); return; }
  if (e.key === 'f' || e.key === 'F') { toggleFullscreen(); return; }
  if (st.paused) return;
  if (e.code === 'Space') { e.preventDefault(); startSandevistan(); }
  else if (e.key === 'p' || e.key === 'P') { st.uses = 0; startCyberpsycho(); }
  else if (e.key === 'b' || e.key === 'B') resetBackground();
});

function bar(v, thr, psy = false) {
  const w = Math.round(Math.max(0, Math.min(1, v)) * 100);
  const mark = thr == null ? '' : `<b style="left:${Math.round(thr * 100)}%"></b>`;
  return `<div class="bar${psy ? ' psy' : ''}"><i style="width:${w}%"></i>${mark}</div>`;
}

function updateHud(now) {
  updateLearnBanner();
  updateStatus();
}
