// Small WebGL2 helpers.
// Convention: every texture stores the image top-down (row 0 = top of the picture),
// and offscreen passes write row 0 = top as well, so `uv` can be used directly as the
// image coordinate. Only the final pass to the canvas flips (uv.y -> 1 - uv.y).

export const VS = `#version 300 es
in vec2 p;
out vec2 uv;
void main() {
  uv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}`;

export function createGL(canvas) {
  const gl = canvas.getContext('webgl2', {
    antialias: false, alpha: false, premultipliedAlpha: false, depth: false, stencil: false,
    powerPreference: 'high-performance', preserveDrawingBuffer: false,
  });
  if (!gl) throw new Error('이 브라우저는 WebGL2를 지원하지 않습니다.');
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  return gl;
}

function shader(gl, type, src, name) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(s);
    throw new Error(`셰이더 컴파일 실패 (${name}):\n${log}`);
  }
  return s;
}

export function program(gl, fs, name) {
  const p = gl.createProgram();
  gl.attachShader(p, shader(gl, gl.VERTEX_SHADER, VS, name + ' vs'));
  gl.attachShader(p, shader(gl, gl.FRAGMENT_SHADER, fs, name));
  gl.bindAttribLocation(p, 0, 'p');
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    throw new Error(`셰이더 링크 실패 (${name}):\n${gl.getProgramInfoLog(p)}`);
  }
  const u = {};
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) {
    const info = gl.getActiveUniform(p, i);
    const base = info.name.replace(/\[0\]$/, '');
    u[base] = gl.getUniformLocation(p, base);
  }
  return { p, u, name };
}

export function triangle(gl) {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const b = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, b);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  return vao;
}

function params(gl, target, filter, minFilter) {
  gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, minFilter ?? filter);
  gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(target, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(target, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
}

export function tex2D(gl, w, h, opt = {}) {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  const filter = opt.filter ?? gl.LINEAR;
  if (opt.mips) {
    const levels = Math.floor(Math.log2(Math.max(w, h))) + 1;
    gl.texStorage2D(gl.TEXTURE_2D, levels, opt.internal ?? gl.RGBA8, w, h);
    params(gl, gl.TEXTURE_2D, filter, gl.LINEAR_MIPMAP_LINEAR);
  } else if (opt.data !== undefined || opt.dynamic) {
    gl.texImage2D(gl.TEXTURE_2D, 0, opt.internal ?? gl.RGBA8, w, h, 0, opt.format ?? gl.RGBA,
      opt.type ?? gl.UNSIGNED_BYTE, opt.data ?? null);
    params(gl, gl.TEXTURE_2D, filter);
  } else {
    gl.texStorage2D(gl.TEXTURE_2D, 1, opt.internal ?? gl.RGBA8, w, h);
    params(gl, gl.TEXTURE_2D, filter);
  }
  return t;
}

export function texArray(gl, w, h, layers, internal) {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D_ARRAY, t);
  gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, internal, w, h, layers);
  params(gl, gl.TEXTURE_2D_ARRAY, gl.LINEAR);
  return t;
}

export function fbo(gl, tex, level = 0) {
  const f = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, f);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, level);
  const st = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  if (st !== gl.FRAMEBUFFER_COMPLETE) throw new Error('프레임버퍼 생성 실패: ' + st);
  return f;
}
