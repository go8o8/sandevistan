// Fragment shaders. See gl.js for the top-down texture convention.

export const MAX_STAMPS = 90;

const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2DArray;
in vec2 uv;
out vec4 o;
`;

// Person masks. uSeg is the refined mask (see REFINE): r = the Sandevistan user (closest person),
// g = everybody else. Values are probabilities; personMask() applies threshold / softness / shrink.
const MASK = `
// Threshold curve for masks. The top of the transition is capped at 1, so a high threshold with a
// wide softness never makes the inside of a person semi-transparent (it only moves the edge inwards).
float edgeCurve(float thr, float soft, float a) {
  float hi = min(thr + max(soft, 0.001), 1.0);
  float lo = min(thr - max(soft, 0.001), hi - 0.001);
  return smoothstep(lo, hi, a);
}
uniform sampler2D uSeg;
uniform vec4 uMask;   // threshold, softness, shrink px, -
uniform vec2 uRes;    // resolution of the pass in px
vec2 segRG(vec2 t) { return texture(uSeg, clamp(t, vec2(0.0), vec2(1.0))).rg; }
float rawP(vec2 t) { return segRG(t).r; }
float rawAll(vec2 t) { vec2 m = segRG(t); return max(m.r, m.g); }
float personMask(vec2 t) {
  float a = rawP(t);
  float r = uMask.z;
  if (r > 0.25) {
    vec2 px = r / uRes;
    for (int i = 0; i < 8; i++) {
      float ang = 6.2831853 * (float(i) + 0.5) / 8.0;
      a = min(a, rawP(t + vec2(cos(ang), sin(ang)) * px));
    }
  }
  float h = max(uMask.y, 0.001);
  return edgeCurve(uMask.x, h, a);
}
float othersMask(vec2 t) {
  float h = max(uMask.y, 0.001);
  return edgeCurve(uMask.x, h, segRG(t).g);
}
`;

// 0) Mask refinement: the segmentation model only gives a 256x256 mask, which looks blocky when
//    stretched to camera resolution. Joint-bilateral upsampling uses the full-resolution camera
//    image as a guide, so the mask edge snaps to the real silhouette edge and stays smooth.
export const REFINE = HEAD + `
uniform sampler2D uRaw;    // low-res mask (r = user, g = others, b = ignored false detections)
uniform sampler2D uCam;    // camera, mipmapped
uniform vec2 uRawRes;
uniform vec4 uRect;        // picture area the low-res mask covers (x, y, w, h in uv): all, or a crop
uniform float uLod;        // camera mip level matching one mask texel
uniform float uSigC;       // colour sigma (small = snap harder to image edges)
uniform sampler2D uMatte;  // RVM alpha matte (full detail)
uniform float uMode;       // 0 = MediaPipe mask (guided upsampling), 1 = RVM matte x per-person region,
                           // 2 = MediaPipe, with RVM detail where both agree (alpha of uRaw)
void main() {
  if (uMode > 0.5 && uMode < 1.5) {
    // the matte already has exact edges; the low-res channels only say WHO each pixel belongs to
    float a = texture(uMatte, uv).r;
    vec3 ind = texture(uRaw, uv).rgb;
    float u = ind.r;
    float ot = ind.g * (1.0 - u);
    float ig = ind.b * (1.0 - u) * (1.0 - ot);
    o = vec4(a * u, a * ot, a * ig, 1.0);
    return;
  }
  vec2 tr = (uv - uRect.xy) / uRect.zw;   // position inside the mask's area
  if (tr.x < 0.0 || tr.y < 0.0 || tr.x > 1.0 || tr.y > 1.0) { o = vec4(0.0, 0.0, 0.0, 1.0); return; }
  vec3 c0 = textureLod(uCam, uv, max(uLod - 2.0, 0.0)).rgb;
  vec2 lp = tr * uRawRes - 0.5;
  vec2 b = floor(lp);
  vec2 f = lp - b;
  float ic = 0.5 / (uSigC * uSigC);
  vec3 acc = vec3(0.0);
  float ws = 0.0;
  for (int j = -1; j <= 2; j++) {
    for (int i = -1; i <= 2; i++) {
      vec2 q = b + vec2(float(i), float(j));
      vec2 tq = (q + 0.5) / uRawRes;
      vec3 m = texture(uRaw, tq).rgb;
      vec3 dc = c0 - textureLod(uCam, uRect.xy + tq * uRect.zw, uLod).rgb;
      vec2 dd = vec2(float(i), float(j)) - f;
      float w = exp(-dot(dd, dd) * 0.5) * exp(-dot(dc, dc) * ic) + 1e-6;
      acc += m * w;
      ws += w;
    }
  }
  vec3 mp = acc / ws;
  if (uMode > 1.5) {
    float wa = texture(uRaw, uv).a;
    float u = mix(mp.r, texture(uMatte, uv).r, wa);
    o = vec4(u, mp.g * (1.0 - u), mp.b * (1.0 - u), 1.0);
    return;
  }
  o = vec4(mp, 1.0);
}`;

// 1) Background plate: keep learning the scene wherever no person is (dilated by a margin).
//    alpha = 1 where the background has been seen at least once.
export const BG_UPDATE = HEAD + MASK + `
uniform sampler2D uCam;
uniform sampler2D uPrev;
uniform float uRate;
uniform float uMargin;
uniform float uReset;
uniform float uAll;   // 1 = nobody in the picture: learn every pixel
void main() {
  vec2 t = uv;
  vec4 prev = uReset > 0.5 ? vec4(0.0) : texture(uPrev, t);
  float p = uAll > 0.5 ? 0.0 : rawAll(t);
  vec2 px = uMargin / uRes;
  for (int i = 0; i < 12; i++) {
    if (uAll > 0.5) break;
    float ang = 6.2831853 * float(i) / 12.0;
    vec2 d = vec2(cos(ang), sin(ang)) * px;
    p = max(p, rawAll(t + d));
    p = max(p, rawAll(t + d * 0.5));
  }
  vec3 cam = texture(uCam, t).rgb;
  if (p < 0.15) {
    float k = prev.a < 0.5 ? 1.0 : uRate;
    o = vec4(mix(prev.rgb, cam, k), 1.0);
  } else {
    o = prev;
  }
}`;

// Error glitch, shared part. uGlitch: current afterimage hue, amount, seed (changes every 2 frames), size px
const GLITCH = `
uniform vec4 uGlitch;
float gHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
`;

// 2b) Where a new trail copy is wrong, kept with the copy (its streaks are redrawn every frame, so
//     they keep crackling): r = wrong here, g = a wrong part lies within streak reach (wide to the
//     sides, a little up / down), so COMPOSITE can skip everything else quickly.
export const GLITCH_SNAP = HEAD + MASK + GLITCH + `
float wrong(vec2 p) { return step(0.5, 1.0 - texture(uSeg, clamp(p, vec2(0.0), vec2(1.0))).a); }
void main() {
  float bp = max(uGlitch.w, 4.0);
  float near = 0.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -16; i <= 16; i++) {
      near = max(near, wrong(uv + vec2(float(i) * bp, float(j) * bp * 0.5) / uRes));
    }
  }
  o = vec4(wrong(uv), near, 0.0, 1.0);
}`;

// 2) Snapshot for a trail stamp: camera colour + person mask in alpha
export const PENDING = HEAD + MASK + `
uniform sampler2D uCam;
void main() {
  o = vec4(texture(uCam, uv).rgb, rawP(uv));   // raw probability: mask settings stay adjustable later
}`;

// 3) Premultiply the plate (for hole filling through the mip chain)
export const PREMULT = HEAD + `
uniform sampler2D uPlate;
void main() {
  vec4 p = texture(uPlate, uv);
  o = vec4(p.rgb * p.a, p.a);
}`;

// 4) Frozen background: learned plate, holes filled from the nearest learned colours.
//    Other people (not the user) are frozen in place as they were at the moment of activation.
export const FILL = HEAD + MASK + `
uniform sampler2D uPlate;
uniform sampler2D uPrem;
uniform sampler2D uCam;
void main() {
  vec4 pl = texture(uPlate, uv);
  vec3 fill = texture(uCam, uv).rgb;   // nothing learned at all -> camera (last resort)
  vec3 prevFill = fill;
  float prevA = 0.0;
  for (int l = 1; l <= 11; l++) {
    vec4 q = textureLod(uPrem, uv, float(l));
    if (q.a > 0.02) {
      vec3 c = q.rgb / q.a;
      // blend with the previous (finer) level for a softer fill
      fill = prevA > 0.0 ? mix(c, prevFill, prevA / 0.02) : c;
      break;
    }
    prevFill = q.a > 0.0 ? q.rgb / q.a : prevFill;
    prevA = q.a;
  }
  vec3 bgc = mix(fill, pl.rgb, pl.a);
  float om = othersMask(uv);
  o = vec4(mix(bgc, texture(uCam, uv).rgb, om), max(pl.a, om));
}`;

// 4b) Source for AI inpainting: learned background where known (alpha 1), camera elsewhere (alpha 0)
export const INPAINT_SRC = HEAD + `
uniform sampler2D uFrozen;
void main() {
  o = texture(uFrozen, uv);
}`;

// 4c) Put the AI-inpainted colours into the parts of the frozen background that were only guessed
export const PATCH = HEAD + `
uniform sampler2D uFrozen;
uniform sampler2D uInpaint;
void main() {
  vec4 f = texture(uFrozen, uv);
  o = vec4(mix(texture(uInpaint, uv).rgb, f.rgb, smoothstep(0.3, 0.9, f.a)), 1.0);
}`;

// 5) Composite: frozen green background + trail stamps + live person, ordered by depth
export const COMPOSITE = HEAD + MASK + `
uniform sampler2D uCam;
uniform sampler2D uFrozen;
uniform sampler2D uLiveDepth;
uniform sampler2DArray uStampC;
uniform sampler2DArray uStampG;   // where each copy was wrong when it was taken (see GLITCH_SNAP)
uniform vec4 uStamp[${MAX_STAMPS}];   // t (0..1 of mode), hue, mean depth, on
uniform vec4 uBox[${MAX_STAMPS}];     // stamp bounding box in uv (x0, y0, x1, y1): skip pixels outside
uniform vec4 uState;   // fade, flash, green strength, active
uniform vec4 uTrail;   // opacity, exit progress, realism, tint
uniform vec4 uEdge;    // outline width px, outline brightness
uniform vec4 uDepth;   // on, per-pixel detail, live priority, live mean depth
uniform int uDebug;
uniform int uCount;
uniform sampler2D uPlate;   // learned background (debug view 'bgdiff')
` + GLITCH + `
vec3 hue2rgb(float h) {
  return clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0);
}

uniform vec4 uLook;    // cel shading amount, pastel (white mixed into the afterimage / glitch colours), -, -
// afterimage colour of a hue: pure at pastel 0, mixed with white (soft pastel) as pastel goes up
vec3 hueCol(float h) { return mix(hue2rgb(h), vec3(1.0), uLook.y * 0.6); }

// Whole afterimage recoloured in its hue: shadows -> deep hue, lights -> pale hue,
// with optional cel (posterized) shading for the flat anime look.
vec3 hueBody(vec3 c, vec3 hc) {
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  l = clamp((l - 0.06) / 0.8, 0.0, 1.0);
  float cel = floor(l * 3.0 + 0.5) / 3.0;
  float s = mix(l, cel, uLook.x);
  vec3 dark = hc * 0.28 + vec3(0.02);
  vec3 mid = hc * 0.95;
  vec3 light = mix(hc, vec3(1.0), 0.6);
  return s < 0.5 ? mix(dark, mid, s * 2.0) : mix(mid, light, s * 2.0 - 1.0);
}

vec3 stampLook(vec3 c, float hue) {
  vec3 hc = hueCol(hue);
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  vec3 real = mix(c, hueBody(c, hc), uTrail.w);
  float pl = floor(l * 4.0 + 0.5) / 4.0;
  vec3 styl = hc * (0.35 + 0.9 * pl);
  vec3 r = mix(styl, real, uTrail.z);
  return mix(r, vec3(1.0), uLook.y * 0.25 * (1.0 - dot(r, vec3(0.333))));
}

// Error glitch streaks (like a broken digital signal): the wrong parts of a mask (holes, stray blobs,
// anti-shake smears) become horizontal bars and thin lines of random length that streak out to the
// sides, plus small square specks around them. Colours stay around the afterimage hue, drifting to the
// neighbouring hues (e.g. blue <-> violet <-> pink). Bars jump sideways and switch on / off with the
// seed, so the glitch crackles. k = -1: the live person (uSeg), else trail copy k (uStampG).
float wrongAt(vec2 p, int k) {
  p = clamp(p, vec2(0.0), vec2(1.0));
  return k < 0 ? step(0.5, 1.0 - texture(uSeg, p).a) : step(0.5, texture(uStampG, vec3(p, float(k))).r);
}
vec3 streakColour(vec2 id, float hue, float f) {
  float h = hue + (gHash(id + 2.0) - 0.5) * 0.24 + (f - 0.5) * 0.1 * sign(gHash(id + 4.0) - 0.5);
  vec3 c = hueCol(fract(h));
  c = mix(c, vec3(1.0), 0.45 * step(0.82, gHash(id + 6.0)));   // some pale, nearly white bars
  return c * (0.8 + 0.3 * gHash(id + 8.0));   // small brightness steps between bars
}
vec4 glitchStreaks(vec2 t, int k, float hue) {
  if (uGlitch.y <= 0.0) return vec4(0.0);
  float bp = max(uGlitch.w, 4.0);
  vec2 px = t * uRes;
  float seed = floor(uGlitch.z) + float(k + 1) * 17.0;   // every copy crackles on its own
  // rows: thick bars and thin lines, the thickness changes per band
  float band = floor(px.y / bp);
  float th = gHash(vec2(band, 3.1));
  float rh = max(1.0, bp * (th < 0.3 ? 0.5 : th < 0.65 ? 0.25 : 0.125));
  float row = floor(px.y / rh);
  // crackle: rows jump sideways now and then
  float jump = step(0.55, gHash(vec2(row * 1.7, floor(seed * 0.5)))) * (gHash(vec2(row, seed)) - 0.5) * bp * 6.0;
  // bars of random length along the row (many short, some very long)
  float L = bp * mix(1.0, 16.0, pow(gHash(vec2(row, 9.3)), 2.5));
  float o0 = gHash(vec2(row, 5.5)) * L;
  float x = px.x + jump + o0;
  float si = floor(x / L);
  float f = fract(x / L);
  float x0 = (si * L - jump - o0) / uRes.x, x1 = x0 + L / uRes.x;
  float yc = (row + 0.5) * rh / uRes.y;
  // a bar lights up when the wrong area touches it, and then streaks along its whole length
  float here = wrongAt(t, k);
  float w = max(here, max(wrongAt(vec2(mix(x0, x1, 0.15), yc), k), max(wrongAt(vec2(mix(x0, x1, 0.5), yc), k), wrongAt(vec2(mix(x0, x1, 0.85), yc), k))));
  vec2 id = vec2(si, row);
  // bars flicker on / off; dense over the wrong spot itself, sparser where they streak out
  float on = w * step(mix(0.12, 0.4, 1.0 - here) + 0.5 * (1.0 - uGlitch.y), gHash(id + floor(seed) * 0.37));
  // flat bars: no scan lines and no darkened bar ends (they showed as thin dark lines)
  vec3 c = streakColour(id, hue, f);
  if (on > 0.5) return vec4(c, 1.0);
  // small square specks scattered around the wrong area
  float sq = max(2.0, bp * 0.35);
  vec2 cell = floor(px / sq);
  if (gHash(cell + seed * 0.71) > 0.86) {
    vec2 near = (cell + 0.5) * sq / uRes + (vec2(gHash(cell + 1.3), gHash(cell + 2.9)) - 0.5) * bp * 3.0 / uRes;
    if (wrongAt(near, k) > 0.5) return vec4(streakColour(cell, hue, 0.5), 1.0);
  }
  return vec4(0.0);
}

float maskCurve(float a) { return edgeCurve(uMask.x, uMask.y, a); }
float layerRaw(vec2 t, int k) { return texture(uStampC, vec3(t, float(k))).a; }
float layerA(vec2 t, int k) { return maskCurve(layerRaw(t, k)); }
// stamp mask with the current threshold / softness / shrink
float layerMask(vec2 t, int k) {
  float a = layerRaw(t, k);
  float r = uMask.z;
  if (r > 0.25) {
    vec2 px = r / uRes;
    for (int i = 0; i < 8; i++) {
      float ang = 6.2831853 * (float(i) + 0.5) / 8.0;
      a = min(a, layerRaw(t + vec2(cos(ang), sin(ang)) * px, k));
    }
  }
  return maskCurve(a);
}
// the live user's full silhouette, widened by the outline width: stamps behind the user are hidden
// there, so a stamp lying exactly under a still user does not show its outline around them
float liveHalo(vec2 t) {
  vec2 px = (uEdge.x + 1.5) / uRes;
  float a = rawP(t);
  for (int i = 0; i < 8; i++) {
    float ang = 6.2831853 * (float(i) + 0.5) / 8.0;
    a = max(a, rawP(t + vec2(cos(ang), sin(ang)) * px));
  }
  return maskCurve(a);
}

float innerEdge(vec2 t, int k, float a) {
  float w = uEdge.x;
  if (w < 0.25) return 0.0;
  vec2 px = w / uRes;
  float mn = 1.0;
  for (int i = 0; i < 12; i++) {
    float ang = 6.2831853 * (float(i) + 0.5) / 12.0;
    mn = min(mn, layerA(t + vec2(cos(ang), sin(ang)) * px, k));
  }
  return clamp(a - mn, 0.0, 1.0);
}

// keep the 4 nearest layers (largest inverse depth first)
void ins(inout float kd[4], inout int ki[4], inout float ka[4], float d, int id, float a) {
  for (int j = 0; j < 4; j++) {
    if (d > kd[j]) {
      for (int s = 3; s > j; s--) { kd[s] = kd[s - 1]; ki[s] = ki[s - 1]; ka[s] = ka[s - 1]; }
      kd[j] = d; ki[j] = id; ka[j] = a;
      return;
    }
  }
}

void main() {
  vec2 t = uv;
  vec3 cam = texture(uCam, t).rgb;
  float m = personMask(t);
  if (uDebug == 1) {
    // green = Sandevistan user, blue = other people, red = ignored (false detection)
    float h = max(uMask.y, 0.001);
    float ig = edgeCurve(uMask.x, h, texture(uSeg, t).b);
    vec3 dc = mix(cam * 0.35, vec3(1.0, 0.25, 0.2), ig);
    dc = mix(dc, vec3(0.3, 0.55, 1.0), othersMask(t));
    o = vec4(mix(dc, vec3(0.2, 1.0, 0.5), m), 1.0);
    return;
  }
  if (uDebug == 2) {
    float d = clamp(texture(uLiveDepth, t).r, 0.0, 1.0);
    o = vec4(mix(vec3(0.05, 0.0, 0.25), vec3(1.0, 0.92, 0.3), d), 1.0);
    return;
  }
  if (uDebug == 3) { o = vec4(texture(uFrozen, t).rgb, 1.0); return; }
  if (uDebug == 4) {
    // Background difference (difference key): bright = the camera differs from the learned empty
    // background, dark = same as the background. Green line = the AI person outline, to compare.
    vec4 pl = texture(uPlate, t);
    if (pl.a < 0.5) { o = vec4(cam * 0.25 + vec3(0.3, 0.0, 0.0), 1.0); return; }   // not learned yet
    // camera and learned background blurred exactly the same way (3x3 taps, 2 px apart): less
    // sensor noise, and sharp background edges are not counted as a difference
    vec3 c = vec3(0.0), pb = vec3(0.0);
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec2 q = t + vec2(float(x), float(y)) * 2.0 / uRes;
      c += textureLod(uCam, q, 0.0).rgb; pb += texture(uPlate, q).rgb;
    }
    c /= 9.0; pb /= 9.0;
    // exposure / white-balance drift, measured on background points around this pixel (outside people)
    vec3 camR = vec3(0.0), plR = vec3(0.0);
    float nR = 0.0;
    for (int i = 0; i < 16; i++) {
      float a = 6.2831853 * (float(i) + 0.5) / 8.0;
      vec2 q = t + vec2(cos(a), sin(a)) * (i < 8 ? 60.0 : 120.0) / uRes;
      vec2 mq = segRG(q);
      if (mq.r < 0.05 && mq.g < 0.05 && texture(uPlate, q).a > 0.5) {
        camR += textureLod(uCam, q, 0.0).rgb; plR += texture(uPlate, q).rgb; nR += 1.0;
      }
    }
    vec3 gain = nR >= 3.0 ? clamp((camR + 0.03) / (plR + 0.03), vec3(0.5), vec3(2.0)) : vec3(1.0);
    vec3 pc = clamp(pb * gain, 0.0, 1.0);
    vec3 luma = vec3(0.299, 0.587, 0.114);
    float lc = dot(c, luma), lp = dot(pc, luma);
    float chromaD = length(c / max(lc, 0.03) - pc / max(lp, 0.03)) * 0.33 * min(1.0, lp * 6.0 + 0.2);
    float shadow = step(lc, lp) * (1.0 - smoothstep(0.03, 0.08, chromaD));   // darker, same colour
    float diff = max(chromaD * 1.5, abs(lc - lp) * mix(1.0, 0.35, shadow));
    vec3 col = vec3(smoothstep(0.03, 0.2, diff));
    float edge = clamp(m * (1.0 - m) * 6.0, 0.0, 1.0);
    o = vec4(mix(col, vec3(0.2, 1.0, 0.5), edge), 1.0);
    return;
  }
  if (uState.w < 0.5) { o = vec4(cam, 1.0); return; }

  // frozen background, slight chromatic split, green grade
  vec2 off = (t - 0.5) * 0.006;
  vec3 fb = vec3(texture(uFrozen, t + off).r, texture(uFrozen, t).g, texture(uFrozen, t - off).b);
  float l = dot(fb, vec3(0.299, 0.587, 0.114));
  vec3 green = vec3(0.03, 0.80, 0.24) * pow(l, 1.15) * 1.25 + vec3(0.0, 0.035, 0.012)
             + smoothstep(0.7, 1.0, l) * vec3(0.6, 1.0, 0.7) * 0.25;
  vec3 bg = mix(fb, green, uState.z);

  float kd[4]; int ki[4]; float ka[4];
  for (int i = 0; i < 4; i++) { kd[i] = -1e9; ki[i] = -2; ka[i] = 0.0; }
  bool useDepth = uDepth.x > 0.5;

  float halo = liveHalo(t);
  // live person's glitch: streaks (gl.a = 1) and the wrong spots they leave open (wrongL = 1)
  vec4 gLive = glitchStreaks(t, -1, uGlitch.x);
  float wrongL = uGlitch.y > 0.0 ? wrongAt(t, -1) : 0.0;
  if (halo > 0.01 || gLive.a > 0.0 || wrongL > 0.0) {
    float dl = useDepth ? mix(uDepth.w, texture(uLiveDepth, t).r, uDepth.y) + uDepth.z : 1e6;
    ins(kd, ki, ka, dl, -1, m);
  }
  for (int k = 0; k < ${MAX_STAMPS}; k++) {
    if (k >= uCount) break;
    vec4 s = uStamp[k];
    if (s.w < 0.5) continue;
    vec4 bx = uBox[k];
    if (t.x < bx.x || t.y < bx.y || t.x > bx.z || t.y > bx.w) continue;
    if (uTrail.y >= 0.999 || s.x <= uTrail.y) continue;      // vanishing in order of appearance
    float a = layerA(t, k);
    if (uGlitch.y > 0.0 && texture(uStampG, vec3(t, float(k))).g > 0.5) {   // glitch within reach
      if (glitchStreaks(t, k, s.y).a > 0.0) a = 1.0;            // a streak
      else if (wrongAt(t, k) > 0.5) a = 0.0;                    // the wrong spot itself stays open
    }
    a *= uTrail.x;
    if (a < 0.02) continue;
    float d = s.x;   // no depth: copies stack oldest to newest
    ins(kd, ki, ka, d, k, a);
  }

  // back to front
  vec3 col = bg;
  for (int i = 3; i >= 0; i--) {
    int id = ki[i];
    if (id == -2) continue;
    if (id == -1) {
      // live person; along the outline and in the anti-shake smear it is drawn as a glitch
      vec3 lc = cam;
      float la = ka[i];
      if (gLive.a > 0.0) { lc = gLive.rgb; la = 1.0; }
      else if (wrongL > 0.0) la = 0.0;
      col = mix(col, lc, la);
      continue;
    }
    vec4 sc = texture(uStampC, vec3(t, float(id)));
    float am = layerMask(t, id);
    // Edge Feather: where the live person's soft edge lies over this copy (standing still on top of
    // it), both edges are half see-through at the same place and the background shows through as a
    // ring. Under the live edge the copy is drawn solid up to its own outline instead.
    if (uMask.x > 0.6 && m > 0.01) am = max(am, step(0.5, layerRaw(t, id)) / max(uTrail.x, 0.01));   // feather on: threshold 0.75
    float hue = uStamp[id].y;
    vec3 c = stampLook(sc.rgb, hue);
    float e = innerEdge(t, id, am) * uEdge.y;
    // a stamp behind the user (e.g. one taken while standing still) would draw its outline right
    // along the user's silhouette: no outline there, so the user blends into the afterimage colour
    bool behind = !useDepth || uStamp[id].z <= uDepth.w + uDepth.z;
    if (behind) e *= 1.0 - halo;
    c = mix(c, hueCol(hue) * 1.15 + 0.15, clamp(e * 1.6, 0.0, 1.0));
    // the wrong parts of this copy keep crackling as streaks in its colour
    if (uGlitch.y > 0.0 && texture(uStampG, vec3(t, float(id))).g > 0.5) {
      vec4 g = glitchStreaks(t, id, hue);
      if (g.a > 0.0) { c = g.rgb; am = 1.0; }
      else if (wrongAt(t, id) > 0.5) am = 0.0;
    }
    col = mix(col, c, min(am * uTrail.x, 1.0));
  }

  float v = 1.0 - smoothstep(0.35, 1.15, length((t - 0.5) * vec2(1.25, 1.0)));
  col *= mix(1.0, v, 0.55 * uState.z);
  col += uState.y * vec3(0.75, 1.0, 0.85);
  o = vec4(mix(cam, col, uState.x), 1.0);
}`;

// 6) Cyberpsychosis eyes (final pass to the canvas): clean eye cut-outs duplicated at random,
//    drifting positions, with flicker and occasional random stretch.
export const PSYCHO = HEAD + `
uniform sampler2D uSrc;
uniform vec2 uOut;        // output resolution px
uniform vec4 uL;          // eye A centre (u, v top-down, width px, -)
uniform vec4 uR;          // eye B centre
uniform vec4 uP;          // amount, frame, copies, spread
uniform vec4 uQ;          // feather px, -, -, flicker
uniform vec4 uS;          // seconds, lifetime s, move, expand px
uniform vec4 uT;          // stretch amount, stretch chance, stretch rate, -
uniform vec2 uPoly[32];   // eye contours in px (top-down): 0-15 eye A, 16-31 eye B

float h1(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }

float sdEye(vec2 p, int o) {
  vec2 v0 = uPoly[o];
  float d = dot(p - v0, p - v0);
  float s = 1.0;
  for (int i = 0, j = 15; i < 16; j = i, i++) {
    vec2 vi = uPoly[o + i];
    vec2 vj = uPoly[o + j];
    vec2 e = vj - vi;
    vec2 w = p - vi;
    vec2 b = w - e * clamp(dot(w, e) / max(dot(e, e), 1e-4), 0.0, 1.0);
    d = min(d, dot(b, b));
    bvec3 c = bvec3(p.y >= vi.y, p.y < vj.y, e.x * w.y > e.y * w.x);
    if (all(c) || all(not(c))) s *= -1.0;
  }
  return s * sqrt(d);
}

float eyeMask(vec2 p, int o, vec2 c, float ew) {
  if (length(p - c) > ew * 1.2 + uS.w + uQ.x) return 0.0;
  float sd = sdEye(p, o);
  return 1.0 - smoothstep(uS.w - uQ.x, uS.w + uQ.x, sd);
}

void main() {
  vec2 t = vec2(uv.x, 1.0 - uv.y);
  vec2 RES = uOut;
  vec4 base = texture(uSrc, t);
  float amt = uP.x;
  if (amt < 0.002) { o = vec4(base.rgb, 1.0); return; }

  float flick = uQ.w;
  float gs = mod(floor(uP.y * mix(0.12, 1.0, flick)), 4096.0);
  vec2 px = t * RES;
  vec2 cA = uL.xy * RES;
  vec2 cB = uR.xy * RES;
  vec3 col = base.rgb;
  int n = int(uP.z + 0.5);
  float life = max(uS.y, 0.05);
  for (int e = 0; e < 2; e++) {
    vec2 c = (e == 0) ? cA : cB;
    float ew = max((e == 0) ? uL.z : uR.z, 8.0);
    int oo = e * 16;
    for (int k = 0; k < 6; k++) {
      if (k >= n) break;
      float fk = float(k * 13 + e * 101) + 1.0;
      float cyc = uS.x / (life * mix(0.7, 1.3, h1(fk * 1.7))) + h1(fk);
      float id = mod(floor(cyc), 4096.0);
      float f = fract(cyc);
      float sd = fk * 31.7 + id * 1.913;
      float ang = 6.2832 * h1(sd);
      float rad = mix(0.6, 1.5, h1(sd + 11.0)) * ew * uP.w;
      vec2 off = vec2(cos(ang), sin(ang) * 0.8) * rad;
      vec2 vel = (vec2(h1(sd + 23.0), h1(sd + 37.0)) - 0.5) * 2.0 * ew * uS.z;
      off += vel * f;
      off *= smoothstep(0.0, 1.0, amt);
      // copies are never smaller than the eye overall (base size 1 .. 1.2)
      vec2 scl = vec2(mix(1.0, 1.2, h1(sd + 47.0)));
      float stp = mod(floor(uS.x * max(uT.z, 0.05) + h1(fk * 5.3) * 7.0), 4096.0);
      float ss = fk * 13.1 + stp * 2.71;
      if (h1(ss) < uT.y) {
        float a = 1.0 + uT.x;
        scl.x *= mix(1.0 / a, a, h1(ss + 5.0));
        scl.y *= mix(1.0 / a, a, h1(ss + 9.0));
      }
      // shorter than the eye in ONE direction is fine, but not in both: if both came out shorter,
      // the one closer to the original size is flipped to the same amount longer instead
      if (scl.x < 1.0 && scl.y < 1.0) {
        if (scl.x > scl.y) scl.x = 1.0 / scl.x; else scl.y = 1.0 / scl.y;
      }
      vec2 src = c + (px - (c + off)) / scl;
      float m = eyeMask(src, oo, c, ew);
      if (m <= 0.0) continue;
      float vis = smoothstep(0.0, 0.08, f) * (1.0 - smoothstep(0.9, 1.0, f));
      float on = (h1(sd * 0.37 + gs * 3.1) > 0.4 * flick) ? 1.0 : 0.0;
      vec3 ec = texture(uSrc, src / RES).rgb;
      col = mix(col, ec, m * vis * on * amt);
    }
  }
  o = vec4(col, 1.0);
}`;

// ---------------------------------------------------------------- guided filter (He et al.)
// Refines the user mask with the camera image as the guide: the edge follows real image edges
// (clean silhouette, hair outline) instead of the blocky low-resolution mask. Then a motion-aware
// temporal blend removes flicker without adding lag when the mask really changes.
const LUMA = 'vec3(0.299, 0.587, 0.114)';
export const GF_PREP = HEAD + `
uniform sampler2D uSeg;
uniform sampler2D uCam;
void main() {
  float I = dot(textureLod(uCam, uv, 1.0).rgb, ${LUMA});
  float p = texture(uSeg, uv).r;
  o = vec4(I, p, I * p, I * I);
}`;

export const GF_BOX = HEAD + `
uniform sampler2D uSrc;
uniform vec2 uStep;   // uv distance between taps (radius / 8)
void main() {
  vec4 s = vec4(0.0);
  for (int i = -8; i <= 8; i++) s += texture(uSrc, uv + uStep * float(i));
  o = s / 17.0;
}`;

export const GF_AB = HEAD + `
uniform sampler2D uMean;
uniform float uEps;
void main() {
  vec4 m = texture(uMean, uv);
  float varI = max(m.w - m.x * m.x, 0.0);
  float cov = m.z - m.x * m.y;
  float a = cov / (varI + uEps);
  o = vec4(a, m.y - a * m.x, 0.0, 1.0);
}`;

export const GF_OUT = HEAD + `
uniform sampler2D uAB;
uniform sampler2D uABH;    // guided filter with the hand's own settings
uniform float uOnH;
uniform sampler2D uCam;
uniform sampler2D uSeg;    // refined mask (r user, g others, b ignored)
uniform sampler2D uPrev;   // previous final mask
uniform sampler2D uRaw;    // alpha: where RVM detail is used (hybrid) -> keep it unfiltered
uniform float uOn;         // guided filter on
uniform float uStab;       // temporal stability 0..1
void main() {
  vec4 s = texture(uSeg, uv);
  float q = s.r;
  float I = dot(textureLod(uCam, uv, 1.0).rgb, ${LUMA});
  if (uOn > 0.5) {
    vec2 ab = texture(uAB, uv).rg;
    q = mix(clamp(ab.x * I + ab.y, 0.0, 1.0), s.r, texture(uRaw, uv).a);
  }
  float hw = 1.0 - s.a;   // hand area (from the hand step)
  if (uOnH > 0.5 && hw > 0.0) {
    vec2 abh = texture(uABH, uv).rg;
    q = mix(q, clamp(abh.x * I + abh.y, 0.0, 1.0), hw);
  }
  float pr = texture(uPrev, uv).r;
  float k = clamp(1.0 - uStab + smoothstep(0.1, 0.4, abs(q - pr)), 0.0, 1.0);
  o = vec4(mix(pr, q, k), s.g, s.b, 1.0);
}`;


// Hand step (runs BEFORE the guided filter, so the hand also gets edge snapping and smoothing).
export const HAND = HEAD + `
uniform sampler2D uSeg;    // refined person mask (r user, g others, b ignored)
uniform sampler2D uCam;
// Hands: the coarse person mask cannot follow fingers. Near a tracked hand the mask is rebuilt
// from the hand joints: rounded capsules along each finger + the palm (clean geometric shape),
// combined with the person mask (own threshold), then pixels between fingers that match the
// learned background are carved out. The forearm beyond the wrist is left to the person mask.
uniform sampler2D uPlate;
uniform vec2 uImg;         // camera size px
uniform int uHandN;
uniform vec2 uHandR;       // finger half-width px, per hand
uniform vec2 uGap;         // colour tolerance
uniform vec4 uHandP;       // hand threshold, shrink px, width scale, feather px
uniform vec2 uHand[42];    // 2 hands x 21 joints, uv
const int BA[20] = int[20](0, 1, 2, 3, 0, 5, 6, 7, 9, 10, 11, 13, 14, 15, 0, 17, 18, 19, 5, 9);
const int BB[20] = int[20](1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 14, 15, 16, 17, 18, 19, 20, 9, 13);
const int PALM[6] = int[6](0, 1, 5, 9, 13, 17);
// skin colour samples: middles of these finger / palm segments
const int SKA[8] = int[8](5, 9, 13, 17, 6, 10, 14, 0);
const int SKB[8] = int[8](6, 10, 14, 18, 7, 11, 15, 9);
// Threshold curve for masks. The top of the transition is capped at 1, so a high threshold with a
// wide softness never makes the inside of a person semi-transparent (it only moves the edge inwards).
float edgeCurve(float thr, float soft, float a) {
  float hi = min(thr + max(soft, 0.001), 1.0);
  float lo = min(thr - max(soft, 0.001), hi - 0.001);
  return smoothstep(lo, hi, a);
}
float segDist(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-4), 0.0, 1.0);
  return length(pa - ba * h);
}
float handZone = 0.0;
float handApply(vec2 t, float q) {
  if (uHandN == 0) return q;
  vec2 p = t * uImg;
  float res = q;
  for (int h = 0; h < 2; h++) {
    if (h >= uHandN) break;
    int o = h * 21;
    float r = (h == 0 ? uHandR.x : uHandR.y) * uHandP.z;
    if (r < 1.0) continue;
    float d = 1e9;
    for (int k = 0; k < 20; k++) d = min(d, segDist(p, uHand[o + BA[k]] * uImg, uHand[o + BB[k]] * uImg));
    if (d > r * 3.0 + abs(uHandP.y)) continue;
    bool inside = false;
    for (int i = 0, j = 5; i < 6; j = i, i++) {
      vec2 vi = uHand[o + PALM[i]] * uImg, vj = uHand[o + PALM[j]] * uImg;
      if (((vi.y > p.y) != (vj.y > p.y)) && (p.x < (vj.x - vi.x) * (p.y - vi.y) / (vj.y - vi.y + 1e-6) + vi.x)) inside = !inside;
    }
    if (inside) d = 0.0;
    // past the wrist (towards the forearm) is not hand area
    vec2 w0 = uHand[o] * uImg, w9 = uHand[o + 9] * uImg;
    float past = dot(p - w0, normalize(w0 - w9 + vec2(1e-4)));
    // fade the hand area out a little before the wrist joint, so the hand shape and the forearm's
    // person mask meet without a seam
    float zone = (1.0 - smoothstep(r * 2.4, r * 3.0, d)) * (1.0 - smoothstep(-r * 2.0, -r * 0.4, past));
    if (zone <= handZone) continue;
    float f = max(uHandP.w, 0.5);
    float re = max(r - uHandP.y, 0.5);
    float shape = 1.0 - smoothstep(re - f, re + f, d);                 // finger / palm shape
    // surely on the hand (never cut). It does not grow with a negative shrink: a wider core would
    // fill the narrow gaps at the finger bases.
    float rc = min(re, r) * 0.55;
    float core = 1.0 - smoothstep(rc - f, rc + f, d);
    float qh = edgeCurve(uHandP.x, 0.08, q);                            // person mask, hand threshold
    // The hand shape only ADDS to the person mask. Around it, a pixel is removed only when it
    // matches the learned background colour, so a hand held in front of the body (whose pixels
    // around the fingers are the body, never seen as background) keeps the body: no outline.
    float bgm = 0.0;
    vec4 pl = texture(uPlate, t);
    // compare on a slightly smoothed camera image, so sensor noise does not cause speckles
    vec3 cam = textureLod(uCam, t, 1.5).rgb;
    float plateOK = smoothstep(0.3, 0.7, pl.a);
    if (plateOK > 0.0) {
      float diff = length(cam - pl.rgb);
      bgm = (1.0 - smoothstep(uGap.x * 0.6, uGap.x * 1.4, diff)) * plateOK;
    }
    // Where the background behind the hand was never seen, use the hand's own skin colour instead:
    // a pixel next to the fingers whose colour (hue, not brightness) differs from the skin is a gap.
    // Much darker pixels (clothes behind the hand) are left alone.
    if (uGap.y > 0.0 && plateOK < 1.0) {
      vec3 sk = vec3(0.0);
      for (int i = 0; i < 8; i++) sk += textureLod(uCam, mix(uHand[o + SKA[i]], uHand[o + SKB[i]], 0.5), 2.0).rgb;
      sk /= 8.0;
      float sl = sk.r + sk.g + sk.b, cl3 = cam.r + cam.g + cam.b;
      float dc = length(cam / max(cl3, 0.03) - sk / max(sl, 0.03));
      float notSkin = smoothstep(uGap.y * 0.6, uGap.y * 1.4, dc) * smoothstep(0.35, 0.6, cl3 / max(sl, 0.03));
      bgm = max(bgm, notSkin * (1.0 - plateOK));
    }
    bgm *= 1.0 - core;
    // Never cut deep inside the body: if the person mask is solid all around this pixel (an
    // eroded mask), it is the body behind the hand, even when its colour resembles the wall.
    if (bgm > 0.0) {
      float er = q;
      // The ring must reach past the hand itself: the coarse person mask covers the whole hand
      // including its gaps, so a small ring around the middle-ring finger gap only ever saw the hand
      // and treated that gap as body. 0.6 x hand length (wrist to middle fingertip) goes beyond it.
      float hl = length((uHand[o + 12] - uHand[o]) * uImg);
      vec2 rr = vec2(max(r * 2.5, hl * 0.6)) / uImg;
      for (int i = 0; i < 8; i++) {
        float ang = 0.7853982 * float(i) + 0.39;
        vec2 dd = vec2(cos(ang), sin(ang));
        er = min(er, min(texture(uSeg, t + dd * rr).r, texture(uSeg, t + dd * rr * 0.5).r));
      }
      bgm *= 1.0 - smoothstep(0.4, 0.7, er);
    }
    // close thin creases of the person mask (e.g. between the hand and the body behind it):
    // a pixel with person on two opposite sides counts as person; this does not grow outer edges
    float cl = q;
    vec2 cr = vec2(r * 0.9) / uImg;
    for (int i = 0; i < 4; i++) {
      float ang = 0.7853982 * float(i);
      vec2 dd = vec2(cos(ang), sin(ang)) * cr;
      cl = max(cl, min(texture(uSeg, t + dd).r, texture(uSeg, t - dd).r));
    }
    float hm = max(qh * shape * (1.0 - bgm), max(core, cl * (1.0 - bgm)));
    res = mix(q, hm, zone);
    handZone = zone;
  }
  return res;
}
void main() {
  vec4 s = texture(uSeg, uv);
  float q = handApply(uv, s.r);
  o = vec4(q, s.g, s.b, 1.0 - handZone);   // alpha: 1 - hand area
}`;

// Contour smoothing: a small gaussian blur of the finished mask. Drawn through the usual threshold
// (Mask Threshold), this rounds off bumps smaller than the radius while keeping the overall shape.
export const MASK_BLUR = HEAD + `
uniform sampler2D uSrc;
uniform vec2 uStep;   // uv distance between taps (radius / 4)
void main() {
  vec4 s = texture(uSrc, uv) * 0.2270;
  s += (texture(uSrc, uv + uStep) + texture(uSrc, uv - uStep)) * 0.1945;
  s += (texture(uSrc, uv + uStep * 2.0) + texture(uSrc, uv - uStep * 2.0)) * 0.1216;
  s += (texture(uSrc, uv + uStep * 3.0) + texture(uSrc, uv - uStep * 3.0)) * 0.0540;
  s += (texture(uSrc, uv + uStep * 4.0) + texture(uSrc, uv - uStep * 4.0)) * 0.0162;
  o = s;
}`;

// Anti-shake for the finished mask (user, r). Per pixel it keeps what was shown last frame and only
// lets it change for a real reason, so the edge does not tremble while you stand still:
// - hysteresis: a pixel shown as person stays person until the mask is CLEARLY below the cut-off
//   (cut-off - margin), and the other way round; small ups and downs around the cut-off do nothing;
// - a change must hold for 2 frames in a row (single-frame glitches of the AI are ignored);
// - where the camera picture itself changed (real motion) the new mask is taken at once;
// - a held "person" pixel that now looks like the learned empty background is let go at once,
//   so a move never leaves a smear.
// While held, the last shown value is kept as it is (fully shown, not half-transparent); on the
// same side as before, the value simply follows the mask.
// State: r = shown value, g = camera brightness, b = frames the change has held (x 1/255).
export const MASK_STAB = HEAD + `
uniform sampler2D uSrc;    // smoothed mask, r = user
uniform sampler2D uPrev;   // state from the last frame
uniform sampler2D uCam;    // camera, mipmapped
uniform sampler2D uPlate;  // learned background (a = learned)
uniform vec4 uS;           // cut-off, margin, camera lod, background learned (0/1)
uniform float uReset;
void main() {
  float s = texture(uSrc, uv).r;
  vec3 cam = textureLod(uCam, uv, uS.z).rgb;
  float lc = dot(cam, vec3(0.299, 0.587, 0.114));
  if (uReset > 0.5) { o = vec4(s, lc, 0.0, 1.0); return; }
  vec4 pv = texture(uPrev, uv);
  float wasOn = step(uS.x, pv.r);
  float change = wasOn > 0.5 ? 1.0 - step(uS.x - uS.y, s)    // clearly not person now
                             : step(uS.x + uS.y, s);         // clearly person now
  float held = change > 0.5 ? min(pv.b * 255.0 + 1.0, 10.0) : 0.0;
  float moved = smoothstep(0.03, 0.08, abs(lc - pv.g));
  vec4 pl = texture(uPlate, uv);
  float bgLike = uS.w * step(0.5, pl.a) * (1.0 - smoothstep(0.05, 0.1, length(cam - pl.rgb)));
  float follow = max(max(moved, step(1.5, held)), bgLike * wasOn * step(s, pv.r));
  float crossed = wasOn > 0.5 ? 1.0 - step(uS.x, s) : step(uS.x, s);   // the mask is on the other side now
  float keep = mix(s, pv.r, crossed);                                   // held: the last shown value
  o = vec4(mix(keep, s, follow), lc, held / 255.0, 1.0);
}`;

// Final output: speck cleanup + solid mask (always runs, also with Anti-Shake off).
export const MASK_STAB_OUT = HEAD + `
uniform sampler2D uSrc;    // smoothed mask (g = other people, b = ignored)
uniform sampler2D uState;  // MASK_STAB state, r = shown user value (or the mask itself)
uniform vec2 uTexel;       // one mask texel in uv
uniform float uCut;        // the shown cut-off (middle of Mask Threshold / Softness)
uniform sampler2D uRef;    // smooth reference shape: the AI body, blurred a lot (r)
uniform sampler2D uZone;   // hand step output: alpha = 1 - hand area
uniform float uHandOn;
void main() {
  vec4 s = texture(uSrc, uv);
  // 3x3 average: a lone pixel that decided differently from its neighbours does not show as a speck
  float a = 0.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) a += texture(uState, uv + vec2(x, y) * uTexel).r;
  // solid: every pixel is fully person or fully background; only a thin (1-2 px) blend right at the
  // outline remains, so there are no half-transparent patches inside the person
  float shown = smoothstep(uCut - 0.06, uCut + 0.06, a / 9.0);
  // alpha = 1 - "held": where the anti-shake hold shows something else than the current mask (the
  // smear left while moving). The composite draws that as a glitch.
  float now = smoothstep(uCut - 0.06, uCut + 0.06, s.r);
  float held = abs(shown - now);
  // "Wrong" parts: a hole well inside the smooth reference shape, or a blob well outside it.
  // Small differences near the reference outline are the normal (curved) edge and do not count.
  // Inside the hand, holes are the finger gaps: not counted.
  float ref = texture(uRef, uv).r;
  float handA = uHandOn * (1.0 - texture(uZone, uv).a);
  float hole = (1.0 - shown) * smoothstep(0.8, 0.92, ref) * (1.0 - handA);
  float blob = shown * (1.0 - smoothstep(0.08, 0.2, ref));
  o = vec4(shown, s.g, s.b, 1.0 - max(held, max(hole, blob)));
}`;

// Person mask = Pose AI (roughly where the body is) + colour difference to the learned empty
// background (exact edges where the colours differ). Per pixel:
// - deep inside the AI body (AI sure everywhere within the band): person. Dark hair or clothes
//   that look like the dark shelf behind are never cut;
// - far from the AI body (AI empty everywhere within the band): background. Shadows, moved
//   objects and noise away from the person never get in;
// - near the AI outline: a clear colour difference = person (edges the AI missed), a clear match
//   with the background = background (finger gaps, the exact outline) unless the AI is certain,
//   and anything unclear keeps the AI value.
// The camera and the background are blurred the same way, the background is corrected for
// exposure / white-balance drift (measured on background points just outside the person), and
// darker-same-colour pixels (shadows) count less.
export const MASK_FUSE = HEAD + `
uniform sampler2D uAi;     // AI mask (r user, g others, b ignored)
uniform sampler2D uCam;    // camera
uniform sampler2D uPlate;  // learned background (a = learned)
uniform vec2 uRes;         // camera size px
uniform vec4 uF;           // tolerance, band px, on (background learned and enabled), hand on (0/1)
uniform sampler2D uZone;   // hand step output: alpha = 1 - hand area
uniform float uHandTol;    // colour difference tolerance inside the hand
void main() {
  vec4 a = texture(uAi, uv);
  float q = a.r;
  vec4 pl = texture(uPlate, uv);
  if (uF.z < 0.5 || pl.a < 0.5) { o = a; return; }
  vec2 px = uF.y / uRes;
  float lo = q, hi = q;
  for (int i = 0; i < 12; i++) {
    float an = 6.2831853 * (float(i) + 0.5) / 12.0;
    vec2 dd = vec2(cos(an), sin(an)) * px;
    float v1 = texture(uAi, uv + dd).r, v2 = texture(uAi, uv + dd * 0.5).r;
    lo = min(lo, min(v1, v2)); hi = max(hi, max(v1, v2));
  }
  float handA = uF.w * (1.0 - texture(uZone, uv).a);
  if (lo > 0.97 && handA < 0.5) { o = vec4(1.0, a.g, a.b, a.a); return; }   // deep inside the body (not the hand)
  if (hi < 0.03) { o = vec4(0.0, a.g, a.b, a.a); return; }   // far from the body
  // camera and background, blurred the same way (3x3 taps, 1.5 px apart)
  vec3 c = vec3(0.0), pb = vec3(0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 qq = uv + vec2(float(x), float(y)) * 1.5 / uRes;
    c += textureLod(uCam, qq, 0.0).rgb; pb += texture(uPlate, qq).rgb;
  }
  c /= 9.0; pb /= 9.0;
  // exposure / white-balance drift from background points outside the person
  vec3 camR = vec3(0.0), plR = vec3(0.0);
  float nR = 0.0;
  for (int i = 0; i < 12; i++) {
    float an = 6.2831853 * (float(i) + 0.5) / 12.0;
    vec2 qq = uv + vec2(cos(an), sin(an)) * px * 2.0;
    vec2 mq = texture(uAi, qq).rg;
    if (mq.r < 0.03 && mq.g < 0.03 && texture(uPlate, qq).a > 0.5) {
      camR += textureLod(uCam, qq, 2.0).rgb; plR += texture(uPlate, qq).rgb; nR += 1.0;
    }
  }
  vec3 gain = nR >= 3.0 ? clamp((camR + 0.03) / (plR + 0.03), vec3(0.5), vec3(2.0)) : vec3(1.0);
  vec3 pc = clamp(pb * gain, 0.0, 1.0);
  vec3 luma = vec3(0.299, 0.587, 0.114);
  float lc = dot(c, luma), lp = dot(pc, luma);
  float chromaD = length(c / max(lc, 0.03) - pc / max(lp, 0.03)) * 0.33 * min(1.0, lp * 6.0 + 0.2);
  float shadow = step(lc, lp) * (1.0 - smoothstep(0.03, 0.08, chromaD));
  float diff = max(chromaD * 1.5, abs(lc - lp) * mix(1.0, 0.35, shadow));
  float tol = mix(uF.x, uHandTol, handA);   // body / hand tolerance
  float isFg = smoothstep(tol, tol * 1.8, diff);               // clearly differs
  float isBg = 1.0 - smoothstep(tol * 0.35, tol * 0.7, diff);  // clearly the same
  float f = max(q, isFg);                                       // add what the AI missed
  // Cut what is clearly background, but only at the real outline: there must be AI background close
  // by (otherwise it is a spot inside the body that just looks like the shelf, e.g. a dark sleeve in
  // front of the dark shirt), and the AI must not be sure. In the hand it is cut anywhere: the gaps
  // between the fingers are often filled by the AI; small spots this leaves inside the palm are
  // filled again by the outline smoothing (MASK_FLOW), long finger gaps stay open.
  float atOutline = 1.0 - smoothstep(0.1, 0.3, lo);
  float cutOk = max(handA, atOutline * (1.0 - smoothstep(0.85, 0.97, q)));
  f = mix(f, 0.0, isBg * cutOk);
  f *= 1.0 - smoothstep(0.3, 0.6, a.g);                         // not over other people
  o = vec4(f, a.g, a.b, a.a);
}`;

// Outline smoothing that keeps gaps open (curvature-flow style). One step = a small blur followed by
// a re-cut at the middle; repeated a few times. Bumps and small holes smaller than the step size
// disappear; a gap wider than about the step size (e.g. between two fingers) survives every step.
export const MASK_FLOW = HEAD + `
uniform sampler2D uSrc;
uniform vec2 uStep;   // step size in uv (x, y)
void main() {
  vec4 c = texture(uSrc, uv);
  float acc = c.r * 0.25;
  for (int i = 0; i < 8; i++) {
    float a = 0.7853982 * float(i);
    vec2 d = vec2(cos(a), sin(a)) * uStep;
    acc += texture(uSrc, uv + d * 0.5).r * 0.0625 + texture(uSrc, uv + d).r * 0.03125;
  }
  o = vec4(smoothstep(0.3, 0.7, acc), c.g, c.b, c.a);
}`;
