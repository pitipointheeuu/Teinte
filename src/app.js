/*
 * Teinte LUT Lab - application: live preview (WebGL2), controls, looks deck, export.
 * Needs TeinteEngine (engine.js) and TeinteScenes (scenes.js).
 * The preview samples the very LUT that gets exported, so what you see is what the camera applies.
 */
(function () {
  'use strict';
  const E = window.TeinteEngine;
  const SCENES = window.TeinteScenes.list;
  // Example images. The photos are real HDR panoramas (Poly Haven, CC0) framed like an iPhone
  // main camera and encoded with the official Apple Log curve by tools/make-samples.py.
  const SAMPLES = [
    { id: 'venise', name: 'Venise', sub: 'Coucher de soleil', file: 'samples/venise.jpg', encoding: 'applelog' },
    { id: 'shanghai', name: 'Shanghai', sub: 'Néons de nuit', file: 'samples/shanghai.jpg', encoding: 'applelog' },
    { id: 'paris', name: 'Petit Paris', sub: 'Contre-jour', file: 'samples/paris.jpg', encoding: 'applelog' },
    { id: 'chart', name: 'Mire', sub: 'Couleurs de référence', scene: 'chart', encoding: 'display' },
  ];
  const sampleUrl = (s) => (window.TEINTE_SAMPLES && window.TEINTE_SAMPLES[s.id]) || s.file;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const clamp = E.clamp;
  const reduceMotion = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  const hasClaude = !!(window.claude && typeof window.claude.use === 'function');
  const framed = (function () { try { return window.self !== window.top; } catch (e) { return true; } })();

  // ---------------------------------------------------------------- icons & DOM helpers
  const ICONS = {
    looks: '<rect x="3.5" y="6.5" width="12.5" height="14.5" rx="2.5"/><path d="M7.5 3h11A2.5 2.5 0 0 1 21 5.5V17"/><path d="M9.75 10.5l.9 1.85 1.85.9-1.85.9-.9 1.85-.9-1.85-1.85-.9 1.85-.9z"/>',
    tones: '<circle cx="9" cy="9.2" r="5.4"/><circle cx="15" cy="9.2" r="5.4"/><circle cx="12" cy="14.6" r="5.4"/>',
    light: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
    colors: '<path d="M12 3.5c3.6 4.3 6 7.4 6 10.4a6 6 0 0 1-12 0c0-3 2.4-6.1 6-10.4z"/><path d="M9 14.4a3 3 0 0 0 3 3"/>',
    curves: '<path d="M4 20C10 20 10 4 20 4"/><path d="M4 4v16h16" opacity=".4"/>',
    export: '<path d="M12 3.5v11.5"/><path d="M7.5 10.5L12 15l4.5-4.5"/><path d="M4 16.5V19a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2.5"/>',
    undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
    redo: '<path d="M15 14l5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>',
    split: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M12 2.5v19"/>',
    image: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><circle cx="9" cy="10" r="1.8"/><path d="M20.5 16l-5-5-8 8.5"/>',
    camera: '<path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.8l1.4-2h4.6l1.4 2h1.8A2.5 2.5 0 0 1 20 8.5v8a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5z"/><circle cx="12" cy="12.5" r="3.5"/>',
    dice: '<rect x="4" y="4" width="16" height="16" rx="3.5"/><circle cx="8.6" cy="8.6" r=".9" fill="currentColor"/><circle cx="15.4" cy="15.4" r=".9" fill="currentColor"/><circle cx="15.4" cy="8.6" r=".9" fill="currentColor"/><circle cx="8.6" cy="15.4" r=".9" fill="currentColor"/><circle cx="12" cy="12" r=".9" fill="currentColor"/>',
    sparkle: '<path d="M11 3.5l1.7 4.8 4.8 1.7-4.8 1.7L11 16.5l-1.7-4.8L4.5 10l4.8-1.7z"/><path d="M18 14.5l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    reset: '<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3"/><path d="M4.5 4.5v4h4"/>',
    play: '<path d="M8 5.5v13l10.5-6.5z"/>',
    pause: '<path d="M8 5v14M16 5v14"/>',
  };
  function icon(name) {
    return '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">' + ICONS[name] + '</svg>';
  }
  function h(tag, attrs, kids) {
    const el = document.createElement(tag);
    if (attrs) {
      for (const k in attrs) {
        const v = attrs[k];
        if (v == null || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k === 'text') el.textContent = v;
        else if (k === 'html') el.innerHTML = v; // static markup only (icons)
        else if (k === 'style') el.style.cssText = v;
        else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
        else el.setAttribute(k, v === true ? '' : v);
      }
    }
    if (kids != null) for (const c of [].concat(kids)) if (c != null) el.append(c);
    return el;
  }
  let uid = 0;
  const MINUS = '−';
  const fmtSigned = (n) => { const r = Math.round(n); return r > 0 ? '+' + r : r < 0 ? MINUS + Math.abs(r) : '0'; };
  const fmt100 = (v) => fmtSigned(v * 100);
  const fmtEV = (v) => (v > 0.04 ? '+' : v < -0.04 ? MINUS : '') + Math.abs(v).toFixed(1).replace('.', ',') + ' EV';
  const fmtPct = (v) => Math.round(v * 100) + ' %';
  const HUE_NAMES = ['Rouge', 'Orange', 'Jaune', 'Lime', 'Vert', 'Menthe', 'Sarcelle', 'Azur', 'Bleu', 'Violet', 'Magenta', 'Rose'];
  const hueName = (deg) => HUE_NAMES[Math.round((((deg % 360) + 360) % 360) / 30) % 12];
  const ZONE_LABEL = { shadows: 'Ombres', midtones: 'Tons moyens', highlights: 'Lumières' };
  const TABS = ['looks', 'tones', 'light', 'colors', 'curves', 'export'];
  const GEMS = [
    { name: 'Sarcelle', hue: 188 }, { name: 'Ambre', hue: 34 }, { name: 'Rose', hue: 335 }, { name: 'Lavande', hue: 262 },
    { name: 'Menthe', hue: 150 }, { name: 'Or', hue: 50 }, { name: 'Azur', hue: 212 }, { name: 'Corail', hue: 10 },
  ];
  const BAND_CSS_HUE = [0, 28, 52, 120, 182, 220, 272, 318];
  const gemCss = (hue) => 'radial-gradient(circle at 34% 30%, hsl(' + hue + ',95%,80%), hsl(' + hue + ',78%,54%) 52%, hsl(' + hue + ',72%,32%))';
  function hslToRgb(hh, s, l) {
    const k = (n) => (n + hh / 30) % 12;
    const a = s * Math.min(l, 1 - l);
    const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
    return [Math.round(f(0) * 255), Math.round(f(8) * 255), Math.round(f(4) * 255)];
  }

  // ---------------------------------------------------------------- per-viewer storage
  const store = {
    get(k, d) {
      try { const v = localStorage.getItem('teinte.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; }
    },
    set(k, v) {
      try { localStorage.setItem('teinte.' + k, JSON.stringify(v)); } catch (e) { /* private mode */ }
    },
  };

  // ---------------------------------------------------------------- host capabilities (claude.ai viewer)
  const caps = {
    downloads: hasClaude ? Promise.resolve(window.claude.use('downloads')).catch(() => null) : Promise.resolve(null),
    sample: hasClaude ? Promise.resolve(window.claude.use('sample')).catch(() => null) : Promise.resolve(null),
  };

  // ---------------------------------------------------------------- state
  const S = {
    params: E.defaultParams(),
    profile: 'applelog',
    size: 33,
    name: 'Neutre',
    lookId: 'neutre',
    sourceIsLog: false,
    sceneId: 'venise',
    tab: 'looks',
    split: true,
    splitX: 0.5,
    beforeMode: 'log', // what "before" shows with an Apple Log input: the raw Log signal, or the conversion without look
    holdBefore: false,
    zone: 'midtones',
    band: 1,
    curveCh: 'master',
    collapsed: false,
  };
  let saved = [];
  // How the preview reads the source pixels:
  //   0 raw (already in the LUT's input space)   1 ordinary photo -> simulated Apple Log
  //   2 Apple Log source viewed under the Rec.709 profile -> converted to Rec.709 first
  function inputMode() {
    if (S.profile === 'applelog') return src.encoding === 'applelog' ? 0 : 1;
    return src.encoding === 'applelog' ? 2 : 0;
  }
  const userEncoding = () => (S.sourceIsLog ? 'applelog' : 'display');

  // ---------------------------------------------------------------- history (undo / redo)
  const hist = { stack: [], idx: -1 };
  let commitT = 0;
  function commit() {
    clearTimeout(commitT);
    const s = JSON.stringify({ p: S.params, n: S.name, id: S.lookId });
    if (hist.stack[hist.idx] === s) return;
    hist.stack.length = hist.idx + 1;
    hist.stack.push(s);
    if (hist.stack.length > 120) hist.stack.shift();
    hist.idx = hist.stack.length - 1;
    updateUndo();
    persistSoon();
  }
  const commitSoon = () => { clearTimeout(commitT); commitT = setTimeout(commit, 450); };
  function restore(s) {
    const o = JSON.parse(s);
    S.params = E.sanitizeParams(o.p);
    S.name = o.n;
    S.lookId = o.id || null;
    syncAll();
    requestLut();
    updateUndo();
    persistSoon();
  }
  function undo() { if (hist.idx > 0) { hist.idx--; restore(hist.stack[hist.idx]); toast('Annulé'); } }
  function redo() { if (hist.idx < hist.stack.length - 1) { hist.idx++; restore(hist.stack[hist.idx]); toast('Rétabli'); } }
  function updateUndo() {
    $('#btnUndo').disabled = hist.idx <= 0;
    $('#btnRedo').disabled = hist.idx >= hist.stack.length - 1;
  }
  let persistT = 0;
  function snapshotState() {
    return {
      params: S.params, profile: S.profile, size: S.size, name: S.name, lookId: S.lookId,
      sourceIsLog: S.sourceIsLog, sceneId: S.sceneId, tab: S.tab,
      split: S.split, splitX: S.splitX, beforeMode: S.beforeMode,
    };
  }
  function persistSoon() {
    clearTimeout(persistT);
    persistT = setTimeout(() => store.set('state', snapshotState()), 300);
  }

  // ---------------------------------------------------------------- WebGL2 preview
  const VS = '#version 300 es\n' +
    'in vec2 aPos;\nuniform vec4 uRect;\nuniform vec2 uView;\nout vec2 vUv;\n' +
    'void main(){ vUv = aPos; vec2 p = uRect.xy + aPos * uRect.zw;\n' +
    '  gl_Position = vec4(p.x / uView.x * 2.0 - 1.0, 1.0 - p.y / uView.y * 2.0, 0.0, 1.0); }';
  const FS = '#version 300 es\nprecision highp float;\nprecision highp sampler3D;\n' +
    'in vec2 vUv;\nout vec4 outColor;\n' +
    'uniform sampler2D uSrc; uniform sampler3D uLut; uniform sampler3D uBase; uniform sampler3D uLogDisp;\n' +
    'uniform float uN; uniform float uNB; uniform int uSim; uniform vec4 uTone; uniform mat3 uM;\n' +
    'uniform float uSplit; uniform int uBefore; uniform int uBeforeRaw; uniform vec2 uSize; uniform float uRadius;\n' +
    'float alEnc(float R){ if (R >= 0.01) return 0.08550479 * log2(R + 0.00964052) + 0.69336945;\n' +
    '  if (R >= -0.05641088) { float d = R + 0.05641088; return 47.28711236 * d * d; } return 0.0; }\n' +
    'float toneInv(float d){ if (d <= 0.0) return 0.0; if (d >= 1.0) return uTone.w;\n' +
    '  return pow(d * uTone.y / (uTone.z - d), 1.0 / uTone.x); }\n' +
    'vec3 lut(sampler3D t, float n, vec3 c){ c = clamp(c, 0.0, 1.0); return texture(t, c * ((n - 1.0) / n) + 0.5 / n).rgb; }\n' +
    'void main(){\n' +
    '  vec3 src = texture(uSrc, vUv).rgb; vec3 inp = src;\n' +
    '  if (uSim == 1) { vec3 d = pow(max(src, vec3(0.0)), vec3(2.4));\n' +
    '    vec3 x = uM * vec3(toneInv(d.r), toneInv(d.g), toneInv(d.b));\n' +
    '    inp = vec3(alEnc(x.r), alEnc(x.g), alEnc(x.b)); }\n' +
    '  else if (uSim == 2) inp = lut(uLogDisp, 33.0, src);\n' +
    '  bool before = uBefore == 1 || (uSplit >= 0.0 && vUv.x < uSplit);\n' +
    '  vec3 c = before ? (uBeforeRaw == 1 ? clamp(inp, 0.0, 1.0) : lut(uBase, uNB, inp)) : lut(uLut, uN, inp);\n' +
    '  vec2 q = abs(vUv * uSize - 0.5 * uSize) - (0.5 * uSize - uRadius);\n' +
    '  float a = clamp(0.5 - (length(max(q, 0.0)) - uRadius), 0.0, 1.0);\n' +
    '  outColor = vec4(c * a, a); }';

  function createGlView(canvas) {
    const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: 'high-performance' });
    if (!gl) return null;
    function shader(type, text) {
      const s = gl.createShader(type);
      gl.shaderSource(s, text);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'shader');
      return s;
    }
    const prog = gl.createProgram();
    gl.attachShader(prog, shader(gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FS));
    gl.bindAttribLocation(prog, 0, 'aPos');
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) || 'link');
    const U = {};
    ['uRect', 'uView', 'uSrc', 'uLut', 'uBase', 'uLogDisp', 'uN', 'uNB', 'uSim', 'uTone', 'uM', 'uSplit', 'uBefore', 'uBeforeRaw', 'uSize', 'uRadius']
      .forEach((n) => { U[n] = gl.getUniformLocation(prog, n); });
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    function tex(target, unit) {
      const t = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(target, t);
      gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(target, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(target, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      if (target === gl.TEXTURE_3D) gl.texParameteri(target, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);
      return t;
    }
    const srcTex = tex(gl.TEXTURE_2D, 0), lutTex = tex(gl.TEXTURE_3D, 1), baseTex = tex(gl.TEXTURE_3D, 2), logTex = tex(gl.TEXTURE_3D, 3);
    gl.useProgram(prog);
    gl.uniform1i(U.uSrc, 0);
    gl.uniform1i(U.uLut, 1);
    gl.uniform1i(U.uBase, 2);
    gl.uniform1i(U.uLogDisp, 3);
    const t = E.baseTone;
    gl.uniform4f(U.uTone, t.c, t.K, t.w, t.xMax);
    gl.uniformMatrix3fv(U.uM, false, new Float32Array(E.matrices.transpose3(E.matrices.M709_2020)));
    let nLut = 2, nBase = 2, hasSrc = false, rgbaMode = false;
    function upload3D(texture, unit, data, N) {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_3D, texture);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      if (!rgbaMode) {
        gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB16F, N, N, N, 0, gl.RGB, gl.FLOAT, data);
        if (gl.getError() === gl.NO_ERROR) return;
        rgbaMode = true;
      }
      const rgba = new Float32Array(N * N * N * 4);
      for (let i = 0, j = 0; i < data.length; i += 3, j += 4) { rgba[j] = data[i]; rgba[j + 1] = data[i + 1]; rgba[j + 2] = data[i + 2]; rgba[j + 3] = 1; }
      gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA16F, N, N, N, 0, gl.RGBA, gl.FLOAT, rgba);
    }
    return {
      kind: 'webgl2',
      maxTex: gl.getParameter(gl.MAX_TEXTURE_SIZE),
      setSource(el) {
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, srcTex);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, el);
        hasSrc = true;
      },
      setLut(data, N) { upload3D(lutTex, 1, data, N); nLut = N; },
      setBase(data, N) { upload3D(baseTex, 2, data, N); nBase = N; },
      setLogDisp(data, N) { upload3D(logTex, 3, data, N); },
      resize(w, hgt, dpr) {
        canvas.width = Math.max(1, Math.round(w * dpr));
        canvas.height = Math.max(1, Math.round(hgt * dpr));
      },
      draw(o) {
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        if (!hasSrc || !o.rect) return;
        gl.useProgram(prog);
        gl.bindVertexArray(vao);
        gl.uniform4f(U.uRect, o.rect.x, o.rect.y, o.rect.w, o.rect.h);
        gl.uniform2f(U.uView, o.viewW, o.viewH);
        gl.uniform2f(U.uSize, o.rect.w, o.rect.h);
        gl.uniform1f(U.uRadius, 14);
        gl.uniform1f(U.uN, nLut);
        gl.uniform1f(U.uNB, nBase);
        gl.uniform1i(U.uSim, o.mode);
        gl.uniform1i(U.uBefore, o.before ? 1 : 0);
        gl.uniform1i(U.uBeforeRaw, o.beforeRaw ? 1 : 0);
        gl.uniform1f(U.uSplit, o.split);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, srcTex);
        gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_3D, lutTex);
        gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_3D, baseTex);
        gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_3D, logTex);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      },
      isLost() { return gl.isContextLost(); },
    };
  }

  // CPU fallback, used only when WebGL2 is missing: same LUT, sampled in JavaScript.
  function createCpuView(canvas) {
    const g = canvas.getContext('2d');
    let codes = null, codesMode = null, w = 0, hgt = 0, srcPx = null;
    let lutD = null, nL = 2, baseD = null, nB = 2, graded = null, gradedBase = null, baseRaw = null, dirty = true, dprNow = 1;
    function ensureCodes(mode) {
      if (codes && codesMode === mode) return;
      codes = makeInputCodes(srcPx, w * hgt, mode);
      codesMode = mode;
      dirty = true;
    }
    function grade(data, N) {
      const c = document.createElement('canvas');
      c.width = w; c.height = hgt;
      const cg = c.getContext('2d');
      const im = cg.createImageData(w, hgt);
      if (data) gradeInto(im.data, codes, data, N);
      else {
        // raw input signal (the Log image as the camera records it)
        for (let i = 0, j = 0; j < codes.length; i += 4, j += 3) {
          im.data[i] = codes[j] * 255 + 0.5;
          im.data[i + 1] = codes[j + 1] * 255 + 0.5;
          im.data[i + 2] = codes[j + 2] * 255 + 0.5;
          im.data[i + 3] = 255;
        }
      }
      cg.putImageData(im, 0, 0);
      return c;
    }
    return {
      kind: 'cpu',
      maxTex: 4096,
      setSource(el) {
        const ew = el.videoWidth || el.width, eh = el.videoHeight || el.height;
        const sc = Math.min(1, 720 / Math.max(ew, eh));
        w = Math.max(1, Math.round(ew * sc)); hgt = Math.max(1, Math.round(eh * sc));
        const c = document.createElement('canvas');
        c.width = w; c.height = hgt;
        const cg = c.getContext('2d', { willReadFrequently: true });
        cg.drawImage(el, 0, 0, w, hgt);
        srcPx = cg.getImageData(0, 0, w, hgt).data;
        codes = null;
        dirty = true;
      },
      setLut(data, N) { lutD = data; nL = N; graded = null; },
      setBase(data, N) { baseD = data; nB = N; gradedBase = null; },
      setLogDisp() { /* the CPU path converts with makeInputCodes */ },
      resize(cw, ch, dpr) { dprNow = dpr; canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr); },
      draw(o) {
        g.setTransform(dprNow, 0, 0, dprNow, 0, 0);
        g.clearRect(0, 0, canvas.width, canvas.height);
        if (!srcPx || !lutD || !o.rect) return;
        ensureCodes(o.mode);
        if (dirty) { graded = null; gradedBase = null; dirty = false; }
        if (!graded) graded = grade(lutD, nL);
        const r = o.rect;
        g.save();
        g.beginPath();
        if (g.roundRect) g.roundRect(r.x, r.y, r.w, r.h, 14); else g.rect(r.x, r.y, r.w, r.h);
        g.clip();
        const showBase = o.before || o.split >= 0;
        if (gradedBase && baseRaw !== !!o.beforeRaw) gradedBase = null;
        if (showBase && baseD && !gradedBase) { baseRaw = !!o.beforeRaw; gradedBase = grade(o.beforeRaw ? null : baseD, nB); }
        if (o.before && gradedBase) g.drawImage(gradedBase, r.x, r.y, r.w, r.h);
        else g.drawImage(graded, r.x, r.y, r.w, r.h);
        if (!o.before && o.split >= 0 && gradedBase) {
          g.drawImage(gradedBase, 0, 0, w * o.split, hgt, r.x, r.y, r.w * o.split, r.h);
        }
        g.restore();
      },
      isLost() { return false; },
    };
  }

  // ---------------------------------------------------------------- CPU helpers (thumbnails, ambience, picking)
  const decode8 = new Float64Array(256);
  for (let v = 0; v < 256; v++) decode8[v] = E.toneInv(E.baseTone, Math.pow(v / 255, E.constants.GAMMA));
  let logDispLut = null; // neutral Apple Log -> Rec.709 conversion, for Log sources under the Rec.709 profile
  const logDisp = () => logDispLut || (logDispLut = E.buildNeutralLut('applelog', 33));
  function makeInputCodes(px, n, mode) {
    const out = new Float32Array(n * 3);
    const M = E.matrices.M709_2020;
    const ld = mode === 2 ? logDisp() : null, o = [0, 0, 0];
    for (let i = 0, j = 0, k = 0; i < n; i++, j += 3, k += 4) {
      const r = px[k], g = px[k + 1], b = px[k + 2];
      if (mode === 2) {
        E.sampleLut(ld, 33, r / 255, g / 255, b / 255, o);
        out[j] = o[0]; out[j + 1] = o[1]; out[j + 2] = o[2];
        continue;
      }
      if (mode !== 1) { out[j] = r / 255; out[j + 1] = g / 255; out[j + 2] = b / 255; continue; }
      const x0 = decode8[r], x1 = decode8[g], x2 = decode8[b];
      out[j] = E.linearToAppleLog(M[0] * x0 + M[1] * x1 + M[2] * x2);
      out[j + 1] = E.linearToAppleLog(M[3] * x0 + M[4] * x1 + M[5] * x2);
      out[j + 2] = E.linearToAppleLog(M[6] * x0 + M[7] * x1 + M[8] * x2);
    }
    return out;
  }
  function gradeInto(dst, codes, data, N) {
    const o = [0, 0, 0];
    for (let i = 0, j = 0; j < codes.length; i += 4, j += 3) {
      E.sampleLut(data, N, codes[j], codes[j + 1], codes[j + 2], o);
      dst[i] = o[0] * 255 + 0.5;
      dst[i + 1] = o[1] * 255 + 0.5;
      dst[i + 2] = o[2] * 255 + 0.5;
      dst[i + 3] = 255;
    }
  }

  // ---------------------------------------------------------------- view, layout, drawing
  const canvas = $('#view');
  let view = null;
  let dpr = Math.min(2, window.devicePixelRatio || 1);
  const insets = { l: 0, r: 0, t: 0, b: 0 };
  function measureInsets() {
    const p = h('div', { style: 'position:fixed;left:0;top:0;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)' });
    document.body.append(p);
    const cs = getComputedStyle(p);
    insets.t = parseFloat(cs.paddingTop) || 0;
    insets.r = parseFloat(cs.paddingRight) || 0;
    insets.b = parseFloat(cs.paddingBottom) || 0;
    insets.l = parseFloat(cs.paddingLeft) || 0;
    p.remove();
  }
  function initView() {
    try { view = location.hash === '#cpu' ? null : createGlView(canvas); } catch (e) { view = null; }
    if (!view) {
      const c2 = canvas.cloneNode();
      canvas.replaceWith(c2);
      viewCanvas = c2;
      view = createCpuView(c2);
      bindStage(c2);
    } else {
      bindStage(canvas);
      canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); });
      canvas.addEventListener('webglcontextrestored', () => {
        try { view = createGlView(canvas); } catch (e) { return; }
        if (src.el) view.setSource(src.el);
        lut.baseProfile = null;
        ensureBase();
        requestLut();
      });
    }
    resize();
  }
  let viewCanvas = canvas;
  function resize() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    measureInsets();
    view.resize(window.innerWidth, window.innerHeight, dpr);
    draw();
  }
  function stageArea() {
    const W = window.innerWidth, H = window.innerHeight;
    const top = $('.topbar').getBoundingClientRect().bottom + 2;
    const sb = $('#sheet').getBoundingClientRect();
    const sidebar = sb.top < 4 && sb.left > W * 0.35;
    const pad = 12;
    if (sidebar) {
      return { x: Math.max(pad, insets.l + 6), y: top, w: sb.left - pad - Math.max(pad, insets.l + 6), h: H - top - Math.max(pad, insets.b + 6) };
    }
    const x = Math.max(pad, insets.l + 6);
    return { x, y: top, w: W - x - Math.max(pad, insets.r + 6), h: sb.top - top - 10 };
  }
  function imageRect() {
    const a = stageArea();
    if (!src.w || a.w < 10 || a.h < 10) return null;
    const ar = src.w / src.h;
    let w = a.w, hh = w / ar;
    if (hh > a.h) { hh = a.h; w = hh * ar; }
    return { x: a.x + (a.w - w) / 2, y: a.y + (a.h - hh) / 2, w, h: hh, area: a };
  }
  let drawQueued = false;
  function draw() {
    if (drawQueued) return;
    drawQueued = true;
    requestAnimationFrame(drawNow);
  }
  function drawNow() {
    drawQueued = false;
    if (!view) return;
    const r = imageRect();
    view.draw({
      rect: r, viewW: window.innerWidth, viewH: window.innerHeight,
      mode: inputMode(), before: S.holdBefore, beforeRaw: beforeRaw(), split: S.split ? S.splitX : -1,
    });
    placeOverlays(r);
  }
  const beforeRaw = () => S.profile === 'applelog' && S.beforeMode === 'log';
  function beforeLabel() {
    if (S.profile !== 'applelog') return 'Avant';
    return S.beforeMode === 'log' ? 'Log brut' : 'Sans look';
  }
  function updateCompareUi() {
    const t = $('#beforeTag');
    const log = S.profile === 'applelog';
    t.textContent = beforeLabel() + (log ? ' ⇄' : '');
    t.disabled = !log;
    t.setAttribute('aria-label', log ? 'Comparer avec : ' + beforeLabel() + '. Touche pour changer.' : 'Avant');
    $('#beforeBadge').textContent = beforeLabel();
    $$('#compareSeg button').forEach((b) => b.setAttribute('aria-pressed', String(b.getAttribute('data-before') === S.beforeMode)));
    $('#compareRow').hidden = !log;
  }
  function setBeforeMode(m) {
    S.beforeMode = m === 'neutral' ? 'neutral' : 'log';
    updateCompareUi();
    drawNow();
    persistSoon();
  }
  function placeOverlays(r) {
    const split = $('#split'), badge = $('#beforeBadge');
    if (!r) return;
    const a = r.area;
    const bs = $('#btnSplit'), bi = $('#btnImage'), bp = $('#btnPlay');
    bs.style.left = a.x + a.w - 48 + 'px'; bs.style.top = a.y + 6 + 'px';
    bi.style.left = a.x + a.w - 48 + 'px'; bi.style.top = a.y + a.h - 48 + 'px';
    bp.style.left = a.x + 6 + 'px'; bp.style.top = a.y + a.h - 48 + 'px';
    split.hidden = !S.split || S.holdBefore;
    if (S.split) {
      split.style.left = r.x + r.w * S.splitX + 'px';
      split.style.top = r.y + 'px';
      split.style.height = r.h + 'px';
    }
    badge.hidden = !S.holdBefore;
    badge.style.left = r.x + 12 + 'px';
    badge.style.top = r.y + 12 + 'px';
  }

  // ---------------------------------------------------------------- LUT scheduling
  const lut = { data: null, N: 33, base: null, baseProfile: null, liveN: 25, pending: false, interact: 0 };
  function ensureBase() {
    if (lut.baseProfile === S.profile) return;
    lut.base = E.buildNeutralLut(S.profile, 33);
    lut.baseProfile = S.profile;
    view.setBase(lut.base, 33);
    view.setLogDisp(logDisp(), 33);
  }
  function requestLut() {
    if (lut.pending) return;
    lut.pending = true;
    requestAnimationFrame(runLut);
  }
  function runLut() {
    lut.pending = false;
    if (!view) return;
    const live = lut.interact > 0;
    const N = live ? lut.liveN : 33;
    const t0 = performance.now();
    const data = E.buildLut(S.params, S.profile, N);
    const dt = performance.now() - t0;
    if (N === 33) lut.liveN = dt < 14 ? 33 : dt < 34 ? 25 : 17;
    lut.data = data;
    lut.N = N;
    view.setLut(data, N);
    drawNow();
    if (!live) settled();
  }
  function beginInteract() { lut.interact++; }
  function endInteract() {
    lut.interact = Math.max(0, lut.interact - 1);
    if (lut.interact === 0) { requestLut(); commit(); }
  }
  function changed(key) {
    if (key !== 'intensity' && S.lookId) { S.lookId = null; markActiveCard(); }
    requestLut();
    if (!lut.interact) commitSoon();
  }
  let ambT = 0;
  function settled() {
    clearTimeout(ambT);
    ambT = setTimeout(() => {
      updateAmbient();
      if (S.tab === 'curves') renderCurves(true);
    }, 90);
  }

  // ---------------------------------------------------------------- sources
  const src = { kind: null, el: null, w: 0, h: 0, small: null, url: null, stream: null, encoding: 'display' };
  const sceneCache = {};
  function sceneCanvas(id) {
    if (!sceneCache[id]) {
      const s = SCENES.find((x) => x.id === id) || SCENES[0];
      sceneCache[id] = s.make();
    }
    return sceneCache[id];
  }
  const sampleCache = {};
  function loadSample(s) {
    if (s.scene) return Promise.resolve(sceneCanvas(s.scene));
    if (!sampleCache[s.id]) {
      sampleCache[s.id] = new Promise((resolve, reject) => {
        const img = new Image();
        img.decoding = 'async';
        img.onload = () => {
          const c = h('canvas', { width: img.naturalWidth, height: img.naturalHeight });
          const g = c.getContext('2d');
          g.drawImage(img, 0, 0);
          try {
            g.getImageData(0, 0, 1, 1); // a cross-origin image would taint the canvas and break the preview
          } catch (e) {
            delete sampleCache[s.id];
            reject(e);
            return;
          }
          resolve(c);
        };
        img.onerror = () => { delete sampleCache[s.id]; reject(new Error('sample ' + s.id)); };
        img.src = sampleUrl(s);
      });
    }
    return sampleCache[s.id];
  }
  let sampleReq = 0;
  async function useSample(id) {
    const s = SAMPLES.find((x) => x.id === id) || SAMPLES[0];
    const req = ++sampleReq;
    let c;
    try {
      c = await loadSample(s);
    } catch (e) {
      // the photo is missing (e.g. a copy of the page without its samples): fall back to a painted scene
      if (req !== sampleReq) return;
      stopVideo();
      S.sceneId = 'chart';
      const chart = sceneCanvas('chart');
      setSource('scene', chart, chart.width, chart.height, 'display');
      markScene();
      return;
    }
    if (req !== sampleReq) return;
    stopVideo();
    S.sceneId = s.id;
    setSource('sample', c, c.width, c.height, s.encoding);
    markScene();
    persistSoon();
  }
  function setSource(kind, el, w, hh, encoding) {
    src.kind = kind;
    src.el = el;
    src.w = w;
    src.h = hh;
    src.encoding = encoding || 'display';
    src.small = null;
    view.setSource(el);
    $('#btnPlay').hidden = !(kind === 'video');
    updatePlayIcon();
    rebuildThumbBase();
    queueThumbs();
    draw();
    settled();
  }
  function smallSource() {
    if (src.small && src.kind !== 'video' && src.kind !== 'camera') return src.small;
    const sc = Math.min(1, 320 / Math.max(src.w, src.h));
    const w = Math.max(1, Math.round(src.w * sc)), hh = Math.max(1, Math.round(src.h * sc));
    const c = h('canvas', { width: w, height: hh });
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(src.el, 0, 0, w, hh);
    src.small = { w, h: hh, d: g.getImageData(0, 0, w, hh).data };
    return src.small;
  }
  function pixelAt(u, v) {
    const s = smallSource();
    const x = clamp(Math.floor(u * s.w), 0, s.w - 1), y = clamp(Math.floor(v * s.h), 0, s.h - 1);
    const i = (y * s.w + x) * 4;
    return [s.d[i], s.d[i + 1], s.d[i + 2]];
  }
  function inputCodeAt(u, v) {
    const px = pixelAt(u, v);
    const c = makeInputCodes(px.concat(255), 1, inputMode());
    return [c[0], c[1], c[2]];
  }
  function zoneAt(u, v) {
    const c = inputCodeAt(u, v);
    return E.zoneForStops(E.inputStops(c[0], c[1], c[2], S.profile) + S.params.exposure);
  }
  function bandAt(u, v) {
    const c = inputCodeAt(u, v);
    const disp = S.profile === 'applelog' ? E.sampleLut(lut.base, 33, c[0], c[1], c[2], [0, 0, 0]) : c;
    return E.bandForDisplay(disp[0], disp[1], disp[2]);
  }
  async function loadFile(file) {
    if (!file) return;
    if (/^video\//.test(file.type)) { loadVideo(file); return; }
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.decoding = 'async';
      img.src = url;
      await img.decode();
      const max = Math.min(2560, view.maxTex || 4096);
      const sc = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = h('canvas', { width: Math.max(1, Math.round(img.naturalWidth * sc)), height: Math.max(1, Math.round(img.naturalHeight * sc)) });
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      stopVideo();
      S.sceneId = null;
      setSource('image', c, c.width, c.height, userEncoding());
      markScene();
      closeModals();
      toast(S.profile === 'applelog' && !S.sourceIsLog ? 'Photo chargée : Teinte simule sa version Apple Log' : 'Photo chargée');
    } catch (e) {
      toast("Impossible d'ouvrir cette image. Essaie un JPEG ou un PNG.");
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  function loadVideo(file) {
    stopVideo();
    const v = h('video', { playsinline: true, muted: true, loop: true, preload: 'auto' });
    v.muted = true;
    v.playsInline = true;
    const url = URL.createObjectURL(file);
    src.url = url;
    v.addEventListener('loadeddata', () => {
      S.sceneId = null;
      setSource('video', v, v.videoWidth, v.videoHeight, userEncoding());
      markScene();
      v.play().catch(() => {});
      startVideoLoop();
      closeModals();
      toast('Vidéo chargée : le look s’applique en direct');
    }, { once: true });
    v.addEventListener('error', () => {
      toast("Cette vidéo ne se lit pas ici (le ProRes n'est pas toujours lu par le navigateur). Essaie une photo ou une vidéo HEVC.", 5200);
    }, { once: true });
    v.src = url;
  }
  async function startCamera() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 } }, audio: false });
      stopVideo();
      const v = h('video', { playsinline: true, muted: true });
      v.muted = true;
      v.playsInline = true;
      v.srcObject = stream;
      src.stream = stream;
      await v.play();
      S.sceneId = null;
      setSource('camera', v, v.videoWidth || 1280, v.videoHeight || 720, 'display');
      markScene();
      startVideoLoop();
      closeModals();
    } catch (e) {
      toast("Caméra indisponible : autorise l'accès ou importe une photo.");
    }
  }
  let vLoop = 0;
  function startVideoLoop() {
    cancelAnimationFrame(vLoop);
    let lastThumb = 0;
    const step = (now) => {
      if (!src.el || (src.kind !== 'video' && src.kind !== 'camera')) return;
      if (!src.el.paused && src.el.readyState >= 2) {
        view.setSource(src.el);
        drawNow();
        if (now - lastThumb > 2500) { lastThumb = now; rebuildThumbBase(); updateAmbient(); }
      }
      vLoop = requestAnimationFrame(step);
    };
    vLoop = requestAnimationFrame(step);
  }
  function stopVideo() {
    cancelAnimationFrame(vLoop);
    if (src.el && src.el.tagName === 'VIDEO') src.el.pause();
    if (src.stream) { src.stream.getTracks().forEach((t) => t.stop()); src.stream = null; }
    if (src.url) { URL.revokeObjectURL(src.url); src.url = null; }
  }
  function updatePlayIcon() {
    const b = $('#btnPlay');
    const playing = src.el && src.el.tagName === 'VIDEO' && !src.el.paused;
    b.innerHTML = icon(playing ? 'pause' : 'play');
  }

  // ---------------------------------------------------------------- thumbnails & ambience
  const TH_W = 168, TH_H = 112;
  const thumbs = { codes: null, jobs: [], queue: [], running: false };
  function rebuildThumbBase() {
    if (!src.el) return;
    const c = h('canvas', { width: TH_W, height: TH_H });
    const g = c.getContext('2d', { willReadFrequently: true });
    const ar = src.w / src.h, tar = TH_W / TH_H;
    let sw = src.w, sh = src.h, sx = 0, sy = 0;
    if (ar > tar) { sw = src.h * tar; sx = (src.w - sw) / 2; } else { sh = src.w / tar; sy = (src.h - sh) / 2; }
    try { g.drawImage(src.el, sx, sy, sw, sh, 0, 0, TH_W, TH_H); } catch (e) { return; }
    thumbs.codes = makeInputCodes(g.getImageData(0, 0, TH_W, TH_H).data, TH_W * TH_H, inputMode());
  }
  function paintThumb(cv, params) {
    if (!thumbs.codes) return;
    const data = E.buildLut(params, S.profile, 17);
    const g = cv.getContext('2d');
    const im = g.createImageData(TH_W, TH_H);
    gradeInto(im.data, thumbs.codes, data, 17);
    g.putImageData(im, 0, 0);
  }
  function queueThumbs() {
    thumbs.jobs = thumbs.jobs.filter((j) => j.canvas.isConnected);
    thumbs.queue = thumbs.jobs.slice();
    if (!thumbs.running) pumpThumbs();
  }
  function pumpThumbs() {
    const job = thumbs.queue.shift();
    if (!job) { thumbs.running = false; return; }
    thumbs.running = true;
    if (job.canvas.isConnected) paintThumb(job.canvas, job.params());
    setTimeout(pumpThumbs, 0);
  }
  function updateAmbient() {
    if (!thumbs.codes || !lut.data) return;
    const codes = thumbs.codes, o = [0, 0, 0];
    const sums = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
    for (let y = 1; y < TH_H; y += 4) {
      const z = y < TH_H * 0.36 ? 0 : y < TH_H * 0.68 ? 1 : 2;
      for (let x = 1; x < TH_W; x += 4) {
        const j = (y * TH_W + x) * 3;
        E.sampleLut(lut.data, lut.N, codes[j], codes[j + 1], codes[j + 2], o);
        sums[z][0] += o[0]; sums[z][1] += o[1]; sums[z][2] += o[2]; sums[z][3]++;
      }
    }
    const root = document.documentElement.style;
    sums.forEach((s, i) => {
      const k = s[3] ? 1 / s[3] : 0;
      const dim = [0.62, 0.48, 0.32][i];
      root.setProperty('--amb' + (i + 1), 'rgb(' + [s[0], s[1], s[2]].map((v) => Math.round(v * k * 255 * dim)).join(',') + ')');
    });
  }

  // ---------------------------------------------------------------- UI: sliders
  const syncers = [];
  function syncAll() {
    for (const f of syncers) f();
    $('#lookName').textContent = S.name;
    const ni = $('#lutName');
    if (ni && document.activeElement !== ni) ni.value = S.name;
    markActiveCard();
  }
  function animate(dur, fn, done) {
    if (reduceMotion) { fn(1); if (done) done(); return; }
    beginInteract();
    const t0 = performance.now();
    const step = (now) => {
      const t = Math.min(1, (now - t0) / dur);
      fn(1 - Math.pow(1 - t, 3));
      if (t < 1) requestAnimationFrame(step);
      else { endInteract(); if (done) done(); }
    };
    requestAnimationFrame(step);
  }
  function Slider(o) {
    const id = 'sl' + ++uid;
    const range = o.max - o.min;
    const bipolar = o.min < 0 && o.max > 0;
    const root = h('div', { class: 'sl' + (o.compact ? ' compact' : '') + (o.inline ? ' inline' : '') });
    const val = h('output', { class: 'sl-val', id: id + 'v' });
    root.append(h('div', { class: 'sl-head' }, [h('span', { class: 'sl-label', id: id + 'l', text: o.label }), val]));
    const track = h('div', {
      class: 'sl-track', id, role: 'slider', tabindex: '0', 'aria-labelledby': id + 'l',
      'aria-valuemin': String(o.min), 'aria-valuemax': String(o.max),
    });
    const rail = h('div', { class: 'sl-rail' + (o.rail ? ' gradient' : '') });
    if (o.rail) rail.style.background = typeof o.rail === 'function' ? o.rail() : o.rail;
    const fill = h('div', { class: 'sl-fill' });
    const zero = h('div', { class: 'sl-zero' });
    const thumb = h('div', { class: 'sl-thumb' });
    track.append(rail);
    if (!o.rail) track.append(fill);
    if (bipolar) track.append(zero);
    track.append(thumb);
    root.append(track);
    if (o.ends) root.append(h('div', { class: 'sl-ends', 'aria-hidden': 'true' }, [h('span', { text: o.ends[0] }), h('span', { text: o.ends[1] })]));
    const z = bipolar ? -o.min / range : 0;
    function render() {
      const v = o.get();
      const f = clamp((v - o.min) / range, 0, 1);
      thumb.style.left = f * 100 + '%';
      fill.style.left = Math.min(f, z) * 100 + '%';
      fill.style.width = Math.abs(f - z) * 100 + '%';
      zero.style.left = z * 100 + '%';
      const text = o.fmt(v);
      val.textContent = text;
      val.classList.toggle('changed', Math.abs(v - o.def) > 1e-4);
      track.setAttribute('aria-valuenow', String(Math.round(v * 1000) / 1000));
      track.setAttribute('aria-valuetext', text);
      if (o.rail && typeof o.rail === 'function') rail.style.background = o.rail();
      if (o.onRender) o.onRender(v, text);
    }
    function setValue(v) {
      v = clamp(v, o.min, o.max);
      if (o.def !== undefined && Math.abs(v - o.def) < range * 0.012) v = o.def;
      o.set(v);
      render();
      changed(o.key);
    }
    let pid = null, sx = 0, sy = 0, sv = 0, dragging = false, w = 1, lastTap = 0;
    track.addEventListener('pointerdown', (e) => {
      if (pid !== null || (e.pointerType === 'mouse' && e.button !== 0)) return;
      pid = e.pointerId; sx = e.clientX; sy = e.clientY; sv = o.get(); dragging = false;
      w = track.getBoundingClientRect().width || 1;
      try { track.setPointerCapture(pid); } catch (err) { /* ignore */ }
    });
    let px = 0;
    track.addEventListener('pointermove', (e) => {
      if (e.pointerId !== pid) return;
      const dx = e.clientX - sx, dy = e.clientY - sy;
      if (!dragging) {
        if (Math.abs(dx) > 5 && Math.abs(dx) > Math.abs(dy)) { dragging = true; px = e.clientX; track.classList.add('active'); beginInteract(); } else return;
      }
      e.preventDefault();
      // fine control: the further the finger strays above or below the track, the slower the value moves
      const fine = 1 / (1 + Math.max(0, Math.abs(dy) - 24) / 48);
      sv += ((e.clientX - px) / w) * range * fine;
      px = e.clientX;
      sv = clamp(sv, o.min, o.max);
      setValue(sv);
    });
    function finish(e, cancelled) {
      if (e.pointerId !== pid) return;
      pid = null;
      if (dragging) { dragging = false; track.classList.remove('active'); endInteract(); return; }
      if (cancelled) return;
      const now = performance.now();
      if (now - lastTap < 330) { lastTap = 0; tweenTo(o.def); return; }
      lastTap = now;
      const r = track.getBoundingClientRect();
      tweenTo(o.min + clamp((e.clientX - r.left) / r.width, 0, 1) * range);
    }
    function tweenTo(target) {
      const from = o.get();
      if (Math.abs(target - from) < 1e-6) return;
      animate(220, (t) => setValue(from + (target - from) * t));
    }
    track.addEventListener('pointerup', (e) => finish(e, false));
    track.addEventListener('pointercancel', (e) => finish(e, true));
    track.addEventListener('keydown', (e) => {
      const step = range / (e.shiftKey ? 20 : 100);
      let v = o.get();
      if (e.key === 'ArrowRight' || e.key === 'ArrowUp') v += step;
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') v -= step;
      else if (e.key === 'Home') v = o.min;
      else if (e.key === 'End') v = o.max;
      else if (e.key === 'Delete' || e.key === 'Backspace') v = o.def;
      else return;
      e.preventDefault();
      o.set(clamp(v, o.min, o.max));
      render();
      changed(o.key);
    });
    syncers.push(render);
    render();
    return { root, render, track };
  }
  function paramSlider(key, label, extra) {
    const spec = E.SCALARS[key];
    const s = Slider(Object.assign({
      key, label, min: spec.min, max: spec.max, def: spec.def, inline: true,
      get: () => S.params[key], set: (v) => { S.params[key] = v; }, fmt: fmt100,
    }, extra || {}));
    s.root.setAttribute('data-param', key);
    return s;
  }
  function sectionHead(title, hint) {
    return h('div', { class: 'section-head' }, [h('span', { class: 'eyebrow', text: title }), hint ? h('span', { class: 'hint', text: hint }) : null]);
  }

  // ---------------------------------------------------------------- UI: looks deck
  let presetRow = null, savedRow = null;
  function cardFor(look, isSaved) {
    const cv = h('canvas', { width: TH_W, height: TH_H, 'aria-hidden': 'true' });
    const btn = h('button', { class: 'card', 'data-id': look.id, 'aria-label': 'Appliquer le look ' + look.name }, [
      cv, h('span', { class: 'card-name', text: look.name }), h('span', { class: 'card-tag', text: look.tagline || '' }),
    ]);
    btn.addEventListener('click', () => applyLook(look));
    thumbs.jobs.push({ canvas: cv, params: () => look.params });
    if (!isSaved) return h('div', { class: 'card-wrap' }, btn);
    const del = h('button', { class: 'card-del', 'aria-label': 'Supprimer ' + look.name, text: '×' });
    let armed = 0;
    del.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!armed) {
        del.classList.add('confirm');
        del.textContent = 'Supprimer ?';
        armed = setTimeout(() => { armed = 0; del.classList.remove('confirm'); del.textContent = '×'; }, 3200);
        return;
      }
      clearTimeout(armed);
      saved = saved.filter((s) => s.id !== look.id);
      store.set('saved', saved);
      renderSaved();
      toast('Look supprimé');
    });
    return h('div', { class: 'card-wrap' }, [btn, del]);
  }
  function buildLooks() {
    const p = $('#panel-looks');
    const form = h('form', { class: 'ai', id: 'aiForm', hidden: true, autocomplete: 'off' });
    const input = h('input', {
      id: 'aiInput', type: 'text', maxlength: '160', enterkeyhint: 'go',
      placeholder: 'Décris une ambiance : « été 70 sur la Riviera »', 'aria-label': 'Décris le look que tu veux',
    });
    const go = h('button', { type: 'submit', id: 'aiGo', html: icon('sparkle') + '<span>Créer</span>' });
    form.append(input, go);
    form.addEventListener('submit', (e) => { e.preventDefault(); runAi(); });
    p.append(form);
    p.append(sectionHead('Looks', 'Touche une carte'));
    presetRow = h('div', { class: 'cards', id: 'presetCards' });
    const dice = h('button', { class: 'card', 'data-id': 'random', 'aria-label': 'Look surprise au hasard' }, [
      h('span', { class: 'card-art dice', html: icon('dice') }),
      h('span', { class: 'card-name', text: 'Surprise' }),
      h('span', { class: 'card-tag', text: 'Un look au hasard, toujours harmonieux' }),
    ]);
    dice.addEventListener('click', () => {
      const L = E.randomLook();
      const art = dice.querySelector('.card-art svg');
      if (art && art.animate && !reduceMotion) art.animate([{ transform: 'rotate(0) scale(1)' }, { transform: 'rotate(200deg) scale(1.2)' }, { transform: 'rotate(360deg) scale(1)' }], { duration: 520, easing: 'cubic-bezier(.2,1.2,.3,1)' });
      applyLook(L);
      toast('🎲 ' + L.name);
    });
    presetRow.append(h('div', { class: 'card-wrap' }, dice));
    E.PRESETS.forEach((L) => presetRow.append(cardFor(L, false)));
    p.append(presetRow);
    p.append(sectionHead('Mes looks', 'Gardés sur cet appareil'));
    savedRow = h('div', { class: 'cards', id: 'savedCards' });
    p.append(savedRow);
    renderSaved();
  }
  function renderSaved() {
    savedRow.textContent = '';
    const add = h('button', { class: 'card', id: 'saveLook', 'aria-label': 'Enregistrer le look actuel' }, [
      h('span', { class: 'card-art save', html: icon('plus') }),
      h('span', { class: 'card-name', text: 'Enregistrer' }),
      h('span', { class: 'card-tag', text: 'Garde le look actuel ici' }),
    ]);
    add.addEventListener('click', saveCurrentLook);
    savedRow.append(h('div', { class: 'card-wrap' }, add));
    saved.forEach((L) => savedRow.append(cardFor(L, true)));
    queueThumbs();
    markActiveCard();
  }
  function saveCurrentLook() {
    const now = new Date();
    const look = {
      id: 'u' + Date.now().toString(36),
      name: (S.name || 'Mon look').slice(0, 40),
      tagline: 'Enregistré le ' + now.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }),
      params: E.sanitizeParams(S.params),
    };
    saved.unshift(look);
    saved = saved.slice(0, 40);
    store.set('saved', saved);
    S.lookId = look.id;
    renderSaved();
    commit();
    toast('Look « ' + look.name + ' » enregistré');
  }
  function markActiveCard() {
    $$('.card[data-id]').forEach((c) => c.classList.toggle('active', !!S.lookId && c.getAttribute('data-id') === S.lookId));
  }
  function applyLook(look) {
    S.name = look.name;
    S.lookId = look.id;
    morphTo(look.params);
    $('#lookName').textContent = S.name;
    const ni = $('#lutName');
    if (ni) ni.value = S.name;
    markActiveCard();
  }
  function morphTo(target) {
    const from = E.sanitizeParams(S.params);
    const to = E.sanitizeParams(target);
    to.intensity = S.params.intensity;
    animate(460, (t) => {
      S.params = E.lerpParams(from, to, t);
      for (const f of syncers) f();
      requestLut();
    }, () => {
      S.params = to;
      syncAll();
      requestLut();
      commit();
    });
  }

  // ---------------------------------------------------------------- UI: colour wheels & gems
  let discUrl = null;
  function wheelDisc() {
    if (discUrl) return discUrl;
    const size = 264, R = size / 2;
    const c = h('canvas', { width: size, height: size });
    const g = c.getContext('2d');
    const im = g.createImageData(size, size), d = im.data;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx = (x + 0.5 - R) / R, dy = (y + 0.5 - R) / R, rho = Math.hypot(dx, dy);
        const i = (y * size + x) * 4;
        if (rho > 1) continue;
        const hue = ((Math.atan2(-dy, dx) * 180) / Math.PI + 360) % 360;
        const rgb = hslToRgb(hue, Math.pow(rho, 0.9) * 0.72, 0.6 - rho * 0.12);
        d[i] = rgb[0]; d[i + 1] = rgb[1]; d[i + 2] = rgb[2];
        d[i + 3] = Math.round(clamp((1 - rho) * R, 0, 1) * 255);
      }
    }
    g.putImageData(im, 0, 0);
    discUrl = c.toDataURL();
    return discUrl;
  }
  const wheelEls = {};
  function Wheel(zone) {
    const title = ZONE_LABEL[zone];
    const wrap = h('div', { class: 'wheel-wrap' });
    const wheel = h('div', { class: 'wheel', role: 'slider', tabindex: '0', 'aria-label': 'Couleur des ' + title.toLowerCase(), 'data-zone': zone });
    wheel.append(h('img', { src: wheelDisc(), alt: '' }), h('span', { class: 'cross' }));
    const puck = h('span', { class: 'puck' });
    wheel.append(puck);
    const val = h('span', { class: 'wheel-val' });
    const lum = Slider({
      key: 'wheel', label: 'Luminosité', compact: true, min: -1, max: 1, def: 0,
      get: () => S.params.wheels[zone].lum, set: (v) => { S.params.wheels[zone].lum = v; }, fmt: fmt100,
    });
    wrap.append(h('span', { class: 'wheel-title', text: title }), wheel, val, lum.root);
    function render() {
      const w = S.params.wheels[zone];
      const rho = Math.min(1, Math.hypot(w.x, w.y));
      puck.style.left = 50 + w.x * 50 + '%';
      puck.style.top = 50 - w.y * 50 + '%';
      const hue = Math.round(E.hueOfWheel(w));
      if (rho < 0.02) {
        puck.style.background = '#9a9a9a';
        puck.style.boxShadow = '';
        val.textContent = 'Neutre';
      } else {
        puck.style.background = 'hsl(' + hue + ',' + Math.round(30 + rho * 65) + '%,56%)';
        puck.style.boxShadow = '0 2px 10px rgba(0,0,0,.5), 0 0 ' + Math.round(8 + rho * 20) + 'px hsla(' + hue + ',95%,60%,.75)';
        val.textContent = hueName(hue) + ' ' + Math.round(rho * 100);
      }
      wheel.setAttribute('aria-valuetext', val.textContent);
      wheel.classList.toggle('active', S.zone === zone && S.tab === 'tones');
    }
    let pid = null, sx = 0, sy = 0, s0 = null, moved = false, rect = null, lastTap = 0;
    wheel.addEventListener('pointerdown', (e) => {
      if (pid !== null) return;
      pid = e.pointerId; sx = e.clientX; sy = e.clientY; moved = false;
      rect = wheel.getBoundingClientRect();
      const w = S.params.wheels[zone];
      s0 = { x: w.x, y: w.y };
      try { wheel.setPointerCapture(pid); } catch (err) { /* ignore */ }
      setZone(zone);
      e.preventDefault();
    });
    wheel.addEventListener('pointermove', (e) => {
      if (e.pointerId !== pid) return;
      const dx = e.clientX - sx, dy = e.clientY - sy;
      if (!moved) { if (Math.hypot(dx, dy) < 4) return; moved = true; beginInteract(); }
      const R = rect.width / 2;
      let x = s0.x + dx / R, y = s0.y - dy / R;
      const r = Math.hypot(x, y);
      if (r > 1) { x /= r; y /= r; }
      if (Math.hypot(x, y) < 0.045) { x = 0; y = 0; }
      const w = S.params.wheels[zone];
      w.x = x; w.y = y;
      render();
      changed('wheel');
    });
    function end(e, cancelled) {
      if (e.pointerId !== pid) return;
      pid = null;
      if (moved) { endInteract(); return; }
      if (cancelled) return;
      const now = performance.now();
      if (now - lastTap < 330) { lastTap = 0; tweenWheel(zone, 0, 0); return; }
      lastTap = now;
      const R = rect.width / 2;
      let x = (e.clientX - rect.left - R) / R, y = -(e.clientY - rect.top - R) / R;
      const r = Math.hypot(x, y);
      if (r > 1) { x /= r; y /= r; }
      tweenWheel(zone, x, y);
    }
    wheel.addEventListener('pointerup', (e) => end(e, false));
    wheel.addEventListener('pointercancel', (e) => end(e, true));
    wheel.addEventListener('keydown', (e) => {
      const w = S.params.wheels[zone], st = e.shiftKey ? 0.1 : 0.03;
      let x = w.x, y = w.y;
      if (e.key === 'ArrowRight') x += st; else if (e.key === 'ArrowLeft') x -= st;
      else if (e.key === 'ArrowUp') y += st; else if (e.key === 'ArrowDown') y -= st;
      else if (e.key === 'Delete' || e.key === 'Backspace') { x = 0; y = 0; } else return;
      e.preventDefault();
      const r = Math.hypot(x, y);
      if (r > 1) { x /= r; y /= r; }
      w.x = x; w.y = y;
      render();
      changed('wheel');
    });
    syncers.push(render);
    render();
    wheelEls[zone] = { wheel, render };
    return wrap;
  }
  function tweenWheel(zone, x, y) {
    const w = S.params.wheels[zone];
    const fx = w.x, fy = w.y;
    animate(260, (t) => {
      w.x = fx + (x - fx) * t;
      w.y = fy + (y - fy) * t;
      wheelEls[zone].render();
      changed('wheel');
    });
  }
  function setZone(zone) {
    S.zone = zone;
    Object.keys(wheelEls).forEach((z) => wheelEls[z].render());
  }
  function pulseWheel(zone) {
    const el = wheelEls[zone] && wheelEls[zone].wheel;
    if (!el) return;
    el.classList.remove('pulse');
    void el.offsetWidth;
    el.classList.add('pulse');
  }
  function addTint(zone, hue, amount) {
    const w = S.params.wheels[zone];
    const a = (hue * Math.PI) / 180;
    let x = w.x + Math.cos(a) * amount, y = w.y + Math.sin(a) * amount;
    const r = Math.hypot(x, y);
    if (r > 1) { x /= r; y /= r; }
    setZone(zone);
    tweenWheel(zone, x, y);
    pulseWheel(zone);
  }
  function Gem(gem) {
    const b = h('button', { class: 'gem', 'aria-label': 'Pastille ' + gem.name + ' : glisse-la sur l’image', style: 'background:' + gemCss(gem.hue) });
    let pid = null, sx = 0, sy = 0, moved = false, ghost = null, label = null;
    b.addEventListener('pointerdown', (e) => {
      if (pid !== null) return;
      pid = e.pointerId; sx = e.clientX; sy = e.clientY; moved = false;
      try { b.setPointerCapture(pid); } catch (err) { /* ignore */ }
      e.preventDefault();
    });
    b.addEventListener('pointermove', (e) => {
      if (e.pointerId !== pid) return;
      if (!moved) {
        if (Math.hypot(e.clientX - sx, e.clientY - sy) < 6) return;
        moved = true;
        label = h('span', { text: 'Dépose sur l’image' });
        ghost = h('div', { class: 'gem-ghost', style: 'background:' + gemCss(gem.hue) }, label);
        $('#app').append(ghost);
      }
      ghost.style.left = e.clientX + 'px';
      ghost.style.top = e.clientY + 'px';
      const hit = imageHit(e.clientX, e.clientY - 40);
      const ring = $('#dropRing');
      if (hit) {
        label.textContent = ZONE_LABEL[hit.zone];
        ring.hidden = false;
        ring.style.left = e.clientX + 'px';
        ring.style.top = e.clientY - 40 + 'px';
        ring.style.borderColor = 'hsl(' + gem.hue + ',90%,70%)';
      } else {
        label.textContent = 'Dépose sur l’image';
        ring.hidden = true;
      }
    });
    function end(e, cancelled) {
      if (e.pointerId !== pid) return;
      pid = null;
      $('#dropRing').hidden = true;
      if (ghost) { ghost.remove(); ghost = null; }
      if (cancelled) return;
      if (moved) {
        const hit = imageHit(e.clientX, e.clientY - 40);
        if (!hit) return;
        splash(e.clientX, e.clientY - 40, gem.hue);
        addTint(hit.zone, gem.hue, 0.34);
        toast(ZONE_LABEL[hit.zone] + ' + ' + gem.name.toLowerCase());
      } else {
        addTint(S.zone, gem.hue, 0.25);
        toast(ZONE_LABEL[S.zone] + ' + ' + gem.name.toLowerCase());
      }
    }
    b.addEventListener('pointerup', (e) => end(e, false));
    b.addEventListener('pointercancel', (e) => end(e, true));
    b.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      addTint(S.zone, gem.hue, 0.25);
    });
    return b;
  }
  function splash(x, y, hue) {
    if (reduceMotion) return;
    const s = h('div', { class: 'splash', style: 'left:' + x + 'px;top:' + y + 'px;background:radial-gradient(circle, hsla(' + hue + ',95%,65%,.9), hsla(' + hue + ',95%,60%,0) 70%)' });
    $('#app').append(s);
    setTimeout(() => s.remove(), 760);
  }
  function buildTones() {
    const p = $('#panel-tones');
    p.append(sectionHead('Pastilles', 'Glisse-en une sur l’image'));
    p.append(h('div', { class: 'gems' }, GEMS.map(Gem)));
    p.append(h('div', { class: 'wheels' }, [Wheel('shadows'), Wheel('midtones'), Wheel('highlights')]));
    p.append(h('p', { class: 'export-note', text: 'Glisse le point d’une roue pour doser la couleur. Double-touche une roue pour la remettre au neutre.' }));
  }

  // ---------------------------------------------------------------- UI: light & balance
  function buildLight() {
    const p = $('#panel-light');
    p.append(sectionHead('Lumière et balance', 'Double-touche = zéro'));
    p.append(h('div', { class: 'slider-grid' }, [
      paramSlider('temperature', 'Température', { rail: 'linear-gradient(90deg,#4f8dff,#d8dde6 50%,#ffae45)' }).root,
      paramSlider('tint', 'Teinte', { rail: 'linear-gradient(90deg,#4fd67a,#d8dde6 50%,#e35ad0)' }).root,
      paramSlider('exposure', 'Exposition', { fmt: fmtEV }).root,
      paramSlider('contrast', 'Contraste').root,
      paramSlider('highlights', 'Hautes lumières').root,
      paramSlider('shadows', 'Ombres').root,
      paramSlider('whites', 'Blancs').root,
      paramSlider('blacks', 'Noirs', { ends: ['Profonds', 'Mats'] }).root,
    ]));
  }

  // ---------------------------------------------------------------- UI: colour mixer
  let bandButtons = [], bandTitle = null;
  function buildColors() {
    const p = $('#panel-colors');
    p.append(sectionHead('Couleurs'));
    p.append(h('div', { class: 'slider-grid' }, [
      paramSlider('saturation', 'Saturation').root,
      paramSlider('vibrance', 'Vibrance').root,
    ]));
    bandTitle = h('span', { class: 'band-title' });
    p.append(h('div', { class: 'section-head' }, [
      h('span', { class: 'eyebrow' }, ['Par couleur · ', bandTitle]),
      h('span', { class: 'hint', text: 'ou touche l’image' }),
    ]));
    bandButtons = E.BANDS.map((b, i) => {
      const btn = h('button', { class: 'band', 'aria-label': b.name, 'aria-pressed': 'false', style: 'background:' + gemCss(BAND_CSS_HUE[i]) });
      btn.addEventListener('click', () => selectBand(i));
      return btn;
    });
    p.append(h('div', { class: 'bands' }, bandButtons));
    const hueRail = () => {
      const c = BAND_CSS_HUE[S.band];
      return 'linear-gradient(90deg,hsl(' + (c - 40) + ',75%,55%),hsl(' + c + ',80%,55%) 50%,hsl(' + (c + 40) + ',75%,55%))';
    };
    const satRail = () => 'linear-gradient(90deg,#8c8c8c,hsl(' + BAND_CSS_HUE[S.band] + ',90%,55%))';
    const lumRail = () => 'linear-gradient(90deg,hsl(' + BAND_CSS_HUE[S.band] + ',70%,18%),hsl(' + BAND_CSS_HUE[S.band] + ',85%,72%))';
    const mk = (key, label, rail) => Slider({
      key: 'mixer', label, min: -1, max: 1, def: 0, rail, inline: true,
      get: () => S.params.mixer[key][S.band], set: (v) => { S.params.mixer[key][S.band] = v; markBands(); }, fmt: fmt100,
    });
    p.append(h('div', { class: 'slider-grid' }, [mk('hue', 'Teinte', hueRail).root, mk('sat', 'Saturation', satRail).root, mk('lum', 'Luminance', lumRail).root]));
    syncers.push(markBands);
    selectBand(S.band);
  }
  function markBands() {
    bandButtons.forEach((b, i) => {
      b.setAttribute('aria-pressed', String(i === S.band));
      const m = S.params.mixer;
      b.classList.toggle('dirty', m.hue[i] !== 0 || m.sat[i] !== 0 || m.lum[i] !== 0);
    });
    if (bandTitle) bandTitle.textContent = E.BANDS[S.band].name;
  }
  function selectBand(i) {
    S.band = i;
    for (const f of syncers) f();
  }

  // ---------------------------------------------------------------- UI: curves
  let curveBox = null, curveSvg = null, histo = null;
  const CH_COLORS = { master: '#f3f1ea', r: '#ff6b6b', g: '#63e68b', b: '#6aa8ff' };
  function buildCurves() {
    const p = $('#panel-curves');
    const seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Canal' });
    [['master', 'Luma'], ['r', 'R'], ['g', 'V'], ['b', 'B']].forEach(([ch, label]) => {
      const b = h('button', { 'data-ch': ch, 'aria-pressed': String(S.curveCh === ch), text: label });
      b.addEventListener('click', () => {
        S.curveCh = ch;
        $$('button', seg).forEach((x) => x.setAttribute('aria-pressed', String(x.getAttribute('data-ch') === ch)));
        renderCurves();
      });
      seg.append(b);
    });
    const reset = h('button', { class: 'mini-btn', html: icon('reset') + '<span>Réinitialiser</span>' });
    reset.addEventListener('click', () => {
      const ys = S.params.curves[S.curveCh], from = ys.slice();
      animate(260, (t) => {
        for (let i = 0; i < 5; i++) ys[i] = from[i] + (E.CURVE_X[i] - from[i]) * t;
        renderCurves();
        changed('curves');
      });
    });
    p.append(h('div', { class: 'curve-bar' }, [seg, reset]));
    curveBox = h('div', { class: 'curve-box', role: 'group', 'aria-label': 'Courbe de tonalité' });
    curveSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    curveBox.append(curveSvg);
    p.append(curveBox);
    p.append(h('p', { class: 'export-note', text: 'Glisse les points vers le haut ou le bas. Double-touche un point pour le remettre en place.' }));
    bindCurveDrag();
    if (window.ResizeObserver) new ResizeObserver(() => renderCurves()).observe(curveBox);
    syncers.push(() => { if (S.tab === 'curves') renderCurves(); });
  }
  function svgEl(tag, attrs) {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const k in attrs) el.setAttribute(k, attrs[k]);
    return el;
  }
  function computeHistogram() {
    if (!thumbs.codes || !lut.data) return null;
    const bins = new Float32Array(64), codes = thumbs.codes, o = [0, 0, 0];
    for (let j = 0; j < codes.length; j += 6) {
      E.sampleLut(lut.data, lut.N, codes[j], codes[j + 1], codes[j + 2], o);
      const y = 0.2126 * o[0] + 0.7152 * o[1] + 0.0722 * o[2];
      bins[Math.min(63, Math.floor(y * 64))]++;
    }
    let mx = 0;
    for (let i = 1; i < 63; i++) mx = Math.max(mx, bins[i]);
    return { bins, mx: mx || 1 };
  }
  const CP = 12; // inner padding of the curve plot, so end points stay fully visible
  function curvePath(ys, W, H) {
    const m = E.curveSlopes(ys);
    let d = '';
    for (let k = 0; k <= 64; k++) {
      const x = k / 64;
      const y = clamp(E.curveAt(ys, m, x), 0, 1);
      d += (k ? 'L' : 'M') + (CP + x * (W - 2 * CP)).toFixed(1) + ' ' + (CP + (1 - y) * (H - 2 * CP)).toFixed(1);
    }
    return d;
  }
  function renderCurves(withHisto) {
    if (!curveSvg || !curveBox.isConnected) return;
    const W = curveBox.clientWidth, H = curveBox.clientHeight;
    if (!W || !H) return;
    if (withHisto || !histo) histo = computeHistogram();
    const iw = W - 2 * CP, ih = H - 2 * CP;
    const X = (x) => CP + x * iw, Y = (y) => CP + (1 - y) * ih;
    curveSvg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    curveSvg.textContent = '';
    for (let i = 0; i <= 4; i++) {
      curveSvg.append(svgEl('line', { x1: X(i / 4), y1: CP, x2: X(i / 4), y2: H - CP, stroke: 'rgba(255,255,255,.08)', 'stroke-width': 1 }));
      curveSvg.append(svgEl('line', { x1: CP, y1: Y(i / 4), x2: W - CP, y2: Y(i / 4), stroke: 'rgba(255,255,255,.08)', 'stroke-width': 1 }));
    }
    if (histo) {
      let d = 'M' + X(0) + ' ' + Y(0);
      for (let i = 0; i < 64; i++) {
        const v = Math.min(1, histo.bins[i] / histo.mx);
        d += 'L' + X((i + 0.5) / 64).toFixed(1) + ' ' + Y(v * 0.85).toFixed(1);
      }
      d += 'L' + X(1) + ' ' + Y(0) + 'Z';
      curveSvg.append(svgEl('path', { d, fill: 'rgba(255,255,255,.09)', stroke: 'none' }));
    }
    curveSvg.append(svgEl('line', { x1: X(0), y1: Y(0), x2: X(1), y2: Y(1), stroke: 'rgba(255,255,255,.22)', 'stroke-width': 1, 'stroke-dasharray': '4 5' }));
    for (const ch of E.CHANNELS) {
      if (ch === S.curveCh || E.isIdentityCurve(S.params.curves[ch])) continue;
      curveSvg.append(svgEl('path', { d: curvePath(S.params.curves[ch], W, H), fill: 'none', stroke: CH_COLORS[ch], 'stroke-opacity': 0.35, 'stroke-width': 1.5 }));
    }
    const ys = S.params.curves[S.curveCh];
    curveSvg.append(svgEl('path', { d: curvePath(ys, W, H), fill: 'none', stroke: CH_COLORS[S.curveCh], 'stroke-width': 2.5, 'stroke-linecap': 'round' }));
    for (let i = 0; i < 5; i++) {
      curveSvg.append(svgEl('circle', { cx: X(E.CURVE_X[i]), cy: Y(ys[i]), r: 8, fill: '#15161c', stroke: CH_COLORS[S.curveCh], 'stroke-width': 2.5 }));
    }
  }
  function bindCurveDrag() {
    let pid = null, idx = -1, lastTap = 0, lastIdx = -1;
    const pointIndex = (e) => {
      const r = curveBox.getBoundingClientRect();
      const x = (e.clientX - r.left - CP) / (r.width - 2 * CP);
      let best = 0;
      for (let i = 1; i < 5; i++) if (Math.abs(E.CURVE_X[i] - x) < Math.abs(E.CURVE_X[best] - x)) best = i;
      return best;
    };
    curveBox.addEventListener('pointerdown', (e) => {
      if (pid !== null) return;
      pid = e.pointerId;
      idx = pointIndex(e);
      try { curveBox.setPointerCapture(pid); } catch (err) { /* ignore */ }
      const now = performance.now();
      if (now - lastTap < 330 && lastIdx === idx) {
        const ys = S.params.curves[S.curveCh];
        ys[idx] = E.CURVE_X[idx];
        renderCurves();
        changed('curves');
        pid = null;
        lastTap = 0;
        return;
      }
      lastTap = now;
      lastIdx = idx;
      beginInteract();
      move(e);
    });
    function move(e) {
      const r = curveBox.getBoundingClientRect();
      const y = clamp(1 - (e.clientY - r.top - CP) / (r.height - 2 * CP), 0, 1);
      S.params.curves[S.curveCh][idx] = Math.abs(y - E.CURVE_X[idx]) < 0.015 ? E.CURVE_X[idx] : y;
      renderCurves();
      changed('curves');
    }
    curveBox.addEventListener('pointermove', (e) => { if (e.pointerId === pid) move(e); });
    const end = (e) => { if (e.pointerId !== pid) return; pid = null; endInteract(); };
    curveBox.addEventListener('pointerup', end);
    curveBox.addEventListener('pointercancel', end);
  }

  // ---------------------------------------------------------------- UI: export
  function buildExport() {
    const p = $('#panel-export');
    const name = h('input', { class: 'text-input', id: 'lutName', type: 'text', maxlength: '60', value: S.name, autocomplete: 'off', enterkeyhint: 'done' });
    name.addEventListener('input', () => {
      S.name = name.value;
      $('#lookName').textContent = S.name || 'Sans nom';
      commitSoon();
    });
    p.append(h('div', { class: 'field' }, [h('label', { for: 'lutName', text: 'Nom du LUT' }), name]));
    const profSeg = h('div', { class: 'seg full', role: 'group', 'aria-label': 'Profil d’entrée', id: 'profSeg' });
    [['applelog', 'Apple Log'], ['rec709', 'Rec.709']].forEach(([id, label]) => {
      const b = h('button', { 'data-profile': id, text: label, 'aria-pressed': String(S.profile === id) });
      b.addEventListener('click', () => setProfile(id));
      profSeg.append(b);
    });
    const sizeSeg = h('div', { class: 'seg full', role: 'group', 'aria-label': 'Taille du LUT', id: 'sizeSeg' });
    [17, 33, 65].forEach((n) => {
      const b = h('button', { 'data-size': String(n), text: String(n), 'aria-pressed': String(S.size === n) });
      b.addEventListener('click', () => {
        S.size = n;
        $$('button', sizeSeg).forEach((x) => x.setAttribute('aria-pressed', String(x.getAttribute('data-size') === String(n))));
        renderExportNote();
        persistSoon();
      });
      sizeSeg.append(b);
    });
    p.append(h('div', { class: 'row2' }, [
      h('div', { class: 'field' }, [h('span', { class: 'eyebrow', text: 'Profil caméra' }), profSeg]),
      h('div', { class: 'field' }, [h('span', { class: 'eyebrow', text: 'Points' }), sizeSeg]),
    ]));
    const go = h('button', { class: 'btn primary', id: 'btnExport', html: icon('export') + '<span>Exporter le LUT</span>' });
    go.addEventListener('click', exportLut);
    p.append(go);
    p.append(h('div', { class: 'status', id: 'exportStatus', role: 'status', 'aria-live': 'polite' }));
    p.append(h('p', { class: 'export-note', id: 'exportNote' }));
    p.append(sectionHead('Dans Blackmagic Camera'));
    const steps = h('ol', { class: 'steps' });
    [
      ['Enregistre le fichier dans Fichiers.', 'Si tu reçois un .zip, touche-le une fois dans Fichiers : le .cube apparaît à côté.'],
      ['Importe-le dans l’app.', 'Blackmagic Camera ▸ Réglages ▸ LUTs, puis importe le fichier .cube depuis Fichiers.'],
      ['Choisis-le comme LUT d’affichage.', 'Le viseur montre ton look. Filme avec le profil indiqué plus haut.'],
    ].forEach(([b, t]) => steps.append(h('li', null, [h('b', { text: b }), h('span', { text: t })])));
    p.append(steps);
    const save = h('button', { class: 'btn', html: icon('plus') + '<span>Garder dans Mes looks</span>' });
    save.addEventListener('click', saveCurrentLook);
    p.append(save);
    renderExportNote();
  }
  function renderExportNote() {
    const el = $('#exportNote');
    if (!el) return;
    const prof = E.PROFILES[S.profile];
    el.textContent = '';
    el.append('Fichier .cube standard · ', h('b', { text: S.size + '³ points' }), ' · entrée ', h('b', { text: prof.label }), ' → sortie Rec.709 gamma 2.4. Le profil doit être celui choisi dans Blackmagic Camera.');
    if (S.size === 65) el.append(' 65 points pèse environ 7 Mo : reviens à 33 (conseillé) si l’import échoue.');
    else if (S.size === 17) el.append(' 17 points est plus léger mais moins précis : 33 est conseillé.');
  }
  function setExportStatus(text) {
    const s = $('#exportStatus');
    if (s) s.textContent = text || '';
  }
  async function exportLut() {
    const btn = $('#btnExport');
    if (btn.disabled) return;
    btn.disabled = true;
    btn.classList.add('busy');
    setExportStatus('Calcul du LUT…');
    try {
      await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
      const N = S.size;
      const data = E.buildLut(S.params, S.profile, N);
      const text = E.cubeText(data, N, { title: S.name, profile: S.profile });
      const cubeName = E.cubeFileName(S.name, S.profile, N);
      const dl = await caps.downloads;
      if (dl) {
        const zip = await E.makeZip([{ name: cubeName, data: text }]);
        try {
          await dl.save({ filename: cubeName.replace(/\.cube$/, '.zip'), data: new Blob([zip], { type: 'application/zip' }) });
          exported(btn, cubeName, true);
        } catch (err) {
          setExportStatus(saveErrorText(err && err.code));
        }
      } else if (hasClaude && framed) {
        setExportStatus('L’enregistrement de fichiers n’est pas disponible dans cette vue. Ouvre l’app sur claude.ai dans un navigateur.');
      } else {
        await saveDirect(text, cubeName, btn);
      }
    } catch (err) {
      setExportStatus('L’export a échoué. Réessaie, ou choisis 33 points.');
    } finally {
      btn.disabled = false;
      btn.classList.remove('busy');
    }
  }
  function saveErrorText(code) {
    switch (code) {
      case 'declined': return 'Export annulé.';
      case 'rate_limited': return 'Une fenêtre d’enregistrement est déjà ouverte. Termine-la puis réessaie.';
      case 'host_unavailable': return 'Cette app ne peut pas enregistrer de fichiers : ouvre l’artefact dans un navigateur.';
      case 'extension_not_enabled': return 'Le format .zip n’est pas autorisé dans cette vue.';
      case 'too_large': return 'Fichier trop lourd ici : choisis 33 points.';
      default: return 'L’export n’a pas abouti. Réessaie.';
    }
  }
  async function saveDirect(text, name, btn) {
    const blob = new Blob([text], { type: 'application/octet-stream' });
    const mobile = /iPhone|iPad|iPod|Android/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    if (mobile && navigator.canShare) {
      const file = new File([blob], name, { type: 'application/octet-stream' });
      if (navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: name });
          exported(btn, name, false);
          return;
        } catch (e) {
          if (e && e.name === 'AbortError') { setExportStatus('Partage annulé.'); return; }
        }
      }
    }
    const url = URL.createObjectURL(blob);
    const a = h('a', { href: url, download: name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    exported(btn, name, false);
  }
  function exported(btn, name, zipped) {
    celebrate(btn);
    setExportStatus(zipped ? name + ' prêt (dans un .zip)' : name + ' prêt');
    toast(zipped ? 'LUT prêt ! Ouvre le .zip dans Fichiers, puis importe le .cube dans Blackmagic Camera.' : 'LUT prêt ! Importe le .cube dans Blackmagic Camera.', 4200);
  }
  function celebrate(btn) {
    if (reduceMotion || !btn.getBoundingClientRect) return;
    const r = btn.getBoundingClientRect();
    const colors = ['#ff5f7e', '#ffae4f', '#f6e45c', '#5ef0a0', '#47c6ff', '#9a7cff'];
    for (let i = 0; i < 28; i++) {
      const p = h('span', { class: 'particle', style: 'left:' + (r.left + r.width / 2) + 'px;top:' + (r.top + r.height / 2) + 'px;background:' + colors[i % colors.length] });
      $('#app').append(p);
      const a = Math.random() * Math.PI * 2, d = 60 + Math.random() * 110;
      const anim = p.animate([
        { transform: 'translate(-50%,-50%) rotate(0)', opacity: 1 },
        { transform: 'translate(' + Math.cos(a) * d + 'px,' + (Math.sin(a) * d - 40) + 'px) rotate(' + (Math.random() * 540) + 'deg)', opacity: 0 },
      ], { duration: 700 + Math.random() * 400, easing: 'cubic-bezier(.15,.8,.3,1)' });
      anim.onfinish = () => p.remove();
    }
  }

  // ---------------------------------------------------------------- profile
  function setProfile(id) {
    if (id !== 'applelog' && id !== 'rec709') return;
    const changedProfile = S.profile !== id;
    S.profile = id;
    $('#profileLabel').textContent = E.PROFILES[id].label;
    $$('#profSeg button').forEach((b) => b.setAttribute('aria-pressed', String(b.getAttribute('data-profile') === id)));
    $$('#profileModal .choice').forEach((b) => b.setAttribute('aria-pressed', String(b.getAttribute('data-profile') === id)));
    $('#logSwitchRow').hidden = id !== 'applelog';
    updateCompareUi();
    if (!changedProfile) return;
    ensureBase();
    rebuildThumbBase();
    queueThumbs();
    requestLut();
    renderExportNote();
    persistSoon();
    toast(id === 'applelog' ? 'Entrée Apple Log : le LUT convertit le Log en Rec.709' : 'Entrée Rec.709 : le LUT ajoute seulement ton look');
  }

  // ---------------------------------------------------------------- describe-a-look (Claude, when the viewer allows it)
  function aiPrompt(desc) {
    return [
      'You are a senior film colorist. Turn the description below into settings for a creative 3D LUT used on iPhone footage.',
      'Description (French or English): """' + desc.replace(/"""/g, '"') + '"""',
      '',
      'Reply with ONLY one JSON object. Every key is optional; leave a key out to keep it neutral. Ranges:',
      '- "name": short evocative look name in French, at most 24 characters',
      '- "exposure": -1.5..1.5 (stops)',
      '- "contrast", "highlights", "shadows", "whites": -1..1',
      '- "blacks": -1..1 (negative = deeper crushed blacks, positive = lifted matte or faded blacks)',
      '- "temperature": -1..1 (positive = warmer orange, negative = cooler blue)',
      '- "tint": -1..1 (positive = magenta, negative = green)',
      '- "saturation": -1..1 (-1 = black and white), "vibrance": -1..1',
      '- "shadowsColor", "midtonesColor", "highlightsColor": {"hue": 0-360, "amount": 0..1, "lum": -1..1}',
      '  hue angles: 0 red, 30 orange, 60 yellow, 120 green, 180 cyan/teal, 210 azure, 240 blue, 270 violet, 300 magenta, 330 pink',
      '- "colors": per colour range {"hue": -1..1, "sat": -1..1, "lum": -1..1}; ranges: red, orange, yellow, green, aqua, blue, purple, magenta.',
      '  hue +1 pushes a range towards the next colour in the order red, orange, yellow, green, aqua, blue, purple, magenta, red.',
      'Guidance: tint amounts are usually 0.1 to 0.6; keep skin tones natural unless asked; contrast rarely beyond 0.6; exposure rarely beyond 0.5 unless the description asks for night.',
      'Example: {"name":"Été indien","temperature":0.35,"contrast":0.15,"blacks":0.2,"shadowsColor":{"hue":200,"amount":0.3},"highlightsColor":{"hue":40,"amount":0.35},"colors":{"green":{"hue":-0.3,"sat":-0.2}}}',
    ].join('\n');
  }
  let aiBusy = false;
  async function runAi() {
    const input = $('#aiInput'), form = $('#aiForm'), go = $('#aiGo');
    const desc = input.value.trim().slice(0, 160);
    if (!desc || aiBusy) { if (!desc) input.focus(); return; }
    const sample = await caps.sample;
    if (!sample) { form.hidden = true; return; }
    aiBusy = true;
    form.classList.add('busy');
    go.disabled = true;
    go.querySelector('span').textContent = 'Je compose…';
    try {
      const res = await sample.json(aiPrompt(desc), { modelTier: 'quick' });
      if (!res || typeof res !== 'object') throw { code: 'invalid_json' };
      const params = E.paramsFromDescription(res);
      const name = (typeof res.name === 'string' && res.name.trim() ? res.name.trim() : desc).slice(0, 40);
      applyLook({ id: 'ai', name, params });
      toast('Look « ' + name + ' » composé');
      input.blur();
    } catch (e) {
      const code = e && e.code;
      if (['not_granted', 'sampling_disabled', 'not_declared', 'capability_disabled', 'capability_removed'].includes(code)) {
        form.hidden = true;
        toast('La création par description n’est pas disponible ici.');
      } else if (code === 'rate_limited') toast('Trop de demandes d’un coup : réessaie dans un moment.');
      else if (code === 'cancelled') { /* nothing */ }
      else if (code === 'invalid_json' || code === 'empty_completion' || code === 'refused') toast('Je n’ai pas réussi à composer ce look : reformule ta description.');
      else toast('La connexion a coupé. Réessaie.');
    } finally {
      aiBusy = false;
      form.classList.remove('busy');
      go.disabled = false;
      go.querySelector('span').textContent = 'Créer';
    }
  }

  // ---------------------------------------------------------------- stage interactions
  function imageHit(x, y) {
    const r = imageRect();
    if (!r || x < r.x || y < r.y || x > r.x + r.w || y > r.y + r.h) return null;
    const u = (x - r.x) / r.w, v = (y - r.y) / r.h;
    return { u, v, zone: zoneAt(u, v) };
  }
  function bindStage(cv) {
    let pid = null, sx = 0, sy = 0, moved = false, holdT = 0, holding = false;
    cv.addEventListener('pointerdown', (e) => {
      if (pid !== null) return;
      const r = imageRect();
      if (!r || e.clientX < r.x || e.clientY < r.y || e.clientX > r.x + r.w || e.clientY > r.y + r.h) return;
      pid = e.pointerId; sx = e.clientX; sy = e.clientY; moved = false; holding = false;
      try { cv.setPointerCapture(pid); } catch (err) { /* ignore */ }
      holdT = setTimeout(() => {
        if (pid !== null && !moved) { holding = true; S.holdBefore = true; $('#zoneTip').hidden = true; drawNow(); }
      }, 260);
    });
    cv.addEventListener('pointermove', (e) => {
      if (e.pointerId !== pid) return;
      if (Math.hypot(e.clientX - sx, e.clientY - sy) > 8) moved = true;
    });
    const end = (e, cancelled) => {
      if (e.pointerId !== pid) return;
      pid = null;
      clearTimeout(holdT);
      if (holding) { holding = false; S.holdBefore = false; drawNow(); return; }
      if (cancelled || moved) return;
      tapStage(e.clientX, e.clientY);
    };
    cv.addEventListener('pointerup', (e) => end(e, false));
    cv.addEventListener('pointercancel', (e) => end(e, true));
    cv.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  let tipT = 0;
  function showTip(x, y, text, color) {
    const tip = $('#zoneTip');
    tip.textContent = '';
    if (color) tip.append(h('span', { style: 'display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:7px;vertical-align:-1px;background:' + color }));
    tip.append(text);
    tip.hidden = false;
    tip.style.left = x + 'px';
    tip.style.top = y + 'px';
    tip.style.animation = 'none';
    void tip.offsetWidth;
    tip.style.animation = '';
    clearTimeout(tipT);
    tipT = setTimeout(() => { tip.hidden = true; }, 1600);
  }
  function tapStage(x, y) {
    const hit = imageHit(x, y);
    if (!hit) return;
    if (S.tab === 'colors') {
      const b = bandAt(hit.u, hit.v);
      if (b.chroma < 0.02) { showTip(x, y, 'Couleur trop neutre : touche une couleur vive'); return; }
      selectBand(b.band);
      showTip(x, y, E.BANDS[b.band].name, 'hsl(' + BAND_CSS_HUE[b.band] + ',85%,58%)');
      return;
    }
    if (S.tab === 'tones') {
      setZone(hit.zone);
      pulseWheel(hit.zone);
      showTip(x, y, ZONE_LABEL[hit.zone]);
      return;
    }
    showTip(x, y, 'Maintiens le doigt pour voir l’avant');
  }
  function bindSplit() {
    const knob = $('#splitKnob');
    let pid = null;
    knob.addEventListener('pointerdown', (e) => {
      pid = e.pointerId;
      try { knob.setPointerCapture(pid); } catch (err) { /* ignore */ }
      e.preventDefault();
    });
    knob.addEventListener('pointermove', (e) => {
      if (e.pointerId !== pid) return;
      const r = imageRect();
      if (!r) return;
      S.splitX = clamp((e.clientX - r.x) / r.w, 0.02, 0.98);
      drawNow();
    });
    const end = (e) => { if (e.pointerId === pid) pid = null; };
    knob.addEventListener('pointerup', end);
    knob.addEventListener('pointercancel', end);
    knob.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      S.splitX = clamp(S.splitX + (e.key === 'ArrowRight' ? 0.05 : -0.05), 0.02, 0.98);
      drawNow();
    });
  }
  function toggleSplit(force) {
    S.split = typeof force === 'boolean' ? force : !S.split;
    $('#btnSplit').setAttribute('aria-pressed', String(S.split));
    drawNow();
  }

  // ---------------------------------------------------------------- tabs, sheet, modals, toast
  function selectTab(tab, silent) {
    if (!TABS.includes(tab)) tab = 'looks';
    S.tab = tab;
    $$('.tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.getAttribute('data-tab') === tab)));
    TABS.forEach((t) => { $('#panel-' + t).hidden = t !== tab; });
    if (S.collapsed) setCollapsed(false);
    Object.keys(wheelEls).forEach((z) => wheelEls[z].render());
    if (tab === 'curves') requestAnimationFrame(() => renderCurves(true));
    if (!silent) persistSoon();
  }
  function setCollapsed(c) {
    S.collapsed = c;
    $('#sheet').classList.toggle('collapsed', c);
    $('#grabber').setAttribute('aria-expanded', String(!c));
    draw();
  }
  let lastFocus = null;
  function openModal(id) {
    lastFocus = document.activeElement;
    const m = $('#' + id);
    m.hidden = false;
    const f = m.querySelector('button, input');
    if (f) setTimeout(() => f.focus({ preventScroll: true }), 30);
  }
  function closeModals() {
    $$('.modal').forEach((m) => { m.hidden = true; });
    if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true });
  }
  let toastT = 0;
  function toast(msg, ms) {
    const t = $('#toast');
    t.textContent = msg;
    t.hidden = false;
    t.style.animation = 'none';
    void t.offsetWidth;
    t.style.animation = '';
    clearTimeout(toastT);
    toastT = setTimeout(() => { t.hidden = true; }, ms || 2400);
  }
  // Thumbnail of a sample as it looks once converted (Log samples go through the neutral conversion).
  function sampleThumb(c, encoding) {
    const tw = 320, th = 180;
    const t = h('canvas', { width: tw, height: th });
    const g = t.getContext('2d', { willReadFrequently: true });
    const ar = c.width / c.height, tar = tw / th;
    let sw = c.width, sh = c.height, sx = 0, sy = 0;
    if (ar > tar) { sw = c.height * tar; sx = (c.width - sw) / 2; } else { sh = c.width / tar; sy = (c.height - sh) / 2; }
    g.drawImage(c, sx, sy, sw, sh, 0, 0, tw, th);
    if (encoding === 'applelog') {
      const im = g.getImageData(0, 0, tw, th);
      const codes = makeInputCodes(im.data, tw * th, 2);
      for (let i = 0, j = 0; j < codes.length; i += 4, j += 3) {
        im.data[i] = codes[j] * 255 + 0.5;
        im.data[i + 1] = codes[j + 1] * 255 + 0.5;
        im.data[i + 2] = codes[j + 2] * 255 + 0.5;
      }
      g.putImageData(im, 0, 0);
    }
    return t.toDataURL('image/jpeg', 0.82);
  }
  function buildSceneGrid() {
    const grid = $('#sceneGrid');
    grid.textContent = '';
    SAMPLES.forEach((s) => {
      const img = h('img', { alt: '' });
      const b = h('button', { class: 'scene', 'data-scene': s.id, 'aria-pressed': 'false' }, [
        img,
        h('span', { class: 'scene-name', text: s.name }),
        h('span', { class: 'scene-sub', text: (s.encoding === 'applelog' ? 'Apple Log · ' : '') + s.sub }),
      ]);
      b.addEventListener('click', () => { useSample(s.id); closeModals(); });
      grid.append(b);
      loadSample(s).then((c) => { img.src = sampleThumb(c, s.encoding); }).catch(() => { b.disabled = true; });
    });
    markScene();
  }
  function markScene() {
    $$('#sceneGrid .scene').forEach((b) => b.setAttribute('aria-pressed', String(b.getAttribute('data-scene') === S.sceneId)));
  }

  // ---------------------------------------------------------------- wiring
  function injectIcons() {
    $$('i[data-icon]').forEach((el) => { el.outerHTML = icon(el.getAttribute('data-icon')); });
    $('#btnUndo').innerHTML = icon('undo');
    $('#btnRedo').innerHTML = icon('redo');
    $('#btnSplit').innerHTML = icon('split');
    $('#btnImage').innerHTML = icon('image');
    $$('[data-close]').forEach((b) => { b.innerHTML = icon('close'); });
  }
  function buildIntensity() {
    const out = h('output', { id: 'intensityVal' });
    const s = Slider({
      key: 'intensity', label: 'Intensité', min: 0, max: 1, def: 1,
      get: () => S.params.intensity, set: (v) => { S.params.intensity = v; }, fmt: fmtPct,
      onRender: (v, text) => { out.textContent = text; },
    });
    $('#intensityHost').append(s.root, out);
  }
  function wire() {
    $$('.tabs button').forEach((b) => b.addEventListener('click', () => selectTab(b.getAttribute('data-tab'))));
    $('#grabber').addEventListener('click', () => setCollapsed(!S.collapsed));
    $('#btnUndo').addEventListener('click', undo);
    $('#btnRedo').addEventListener('click', redo);
    $('#btnSplit').addEventListener('click', () => toggleSplit());
    $('#btnImage').addEventListener('click', () => {
      if (!$('#sceneGrid').children.length) buildSceneGrid();
      markScene();
      openModal('imageModal');
    });
    $('#btnPlay').addEventListener('click', () => {
      const v = src.el;
      if (!v || v.tagName !== 'VIDEO') return;
      if (v.paused) v.play().catch(() => {}); else v.pause();
      setTimeout(updatePlayIcon, 50);
    });
    $('#btnProfile').addEventListener('click', () => openModal('profileModal'));
    $$('#profileModal .choice').forEach((b) => b.addEventListener('click', () => { setProfile(b.getAttribute('data-profile')); closeModals(); }));
    $('#btnPickFile').addEventListener('click', () => $('#fileInput').click());
    $('#btnTakePhoto').addEventListener('click', () => $('#cameraInput').click());
    const camOk = !hasClaude && navigator.mediaDevices && navigator.mediaDevices.getUserMedia;
    $('#btnLiveCam').hidden = !camOk;
    $('#btnLiveCam').addEventListener('click', startCamera);
    $('#fileInput').addEventListener('change', (e) => { loadFile(e.target.files[0]); e.target.value = ''; });
    $('#cameraInput').addEventListener('change', (e) => { loadFile(e.target.files[0]); e.target.value = ''; });
    $('#logSwitch').checked = S.sourceIsLog;
    $('#logSwitch').addEventListener('change', (e) => {
      S.sourceIsLog = e.target.checked;
      if (src.kind === 'image' || src.kind === 'video') { src.encoding = userEncoding(); src.small = null; }
      rebuildThumbBase();
      queueThumbs();
      draw();
      settled();
      persistSoon();
    });
    $$('.modal').forEach((m) => m.addEventListener('click', (e) => { if (e.target === m) closeModals(); }));
    $$('[data-close]').forEach((b) => b.addEventListener('click', closeModals));
    $('#welcomeGo').addEventListener('click', () => { store.set('welcomed', true); closeModals(); maybeInstallHint(); });
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { closeModals(); return; }
      const tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT') return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
      else if (e.key === '\\') toggleSplit();
    });
    window.addEventListener('resize', resize);
    if (window.visualViewport) window.visualViewport.addEventListener('resize', draw);
    if (window.ResizeObserver) new ResizeObserver(() => draw()).observe($('#sheet'));
    bindSplit();
    $('#beforeTag').addEventListener('click', () => {
      if (S.profile === 'applelog') setBeforeMode(S.beforeMode === 'log' ? 'neutral' : 'log');
    });
    $$('#compareSeg button').forEach((b) => b.addEventListener('click', () => setBeforeMode(b.getAttribute('data-before'))));
    caps.sample.then((s) => { if (s) $('#aiForm').hidden = false; });
  }

  // Hosted app only: once, tell iPhone Safari users how to install Teinte on the home screen.
  function maybeInstallHint() {
    const hasManifest = !!document.querySelector('link[rel="manifest"]');
    const installed = (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
    const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    if (!hasManifest || installed || !ios || store.get('installHint', false)) return;
    store.set('installHint', true);
    setTimeout(() => toast('Astuce : touche Partager puis « Sur l’écran d’accueil » pour installer Teinte comme une app.', 6500), 1200);
  }

  function start(data) {
    const st = (data && data.state) || store.get('state', null);
    if (st && typeof st === 'object') {
      S.params = E.sanitizeParams(st.params);
      S.profile = st.profile === 'rec709' ? 'rec709' : 'applelog';
      S.size = [17, 33, 65].includes(st.size) ? st.size : 33;
      S.name = typeof st.name === 'string' && st.name.trim() ? st.name.slice(0, 60) : 'Mon look';
      S.lookId = typeof st.lookId === 'string' ? st.lookId : null;
      S.sourceIsLog = !!st.sourceIsLog;
      S.sceneId = SAMPLES.some((s) => s.id === st.sceneId) ? st.sceneId : 'venise';
      if (typeof st.split === 'boolean') S.split = st.split;
      if (typeof st.splitX === 'number' && st.splitX > 0 && st.splitX < 1) S.splitX = st.splitX;
      S.beforeMode = st.beforeMode === 'neutral' ? 'neutral' : 'log';
      S.tab = TABS.includes(st.tab) ? st.tab : 'looks';
    }
    const raw = store.get('saved', []);
    saved = (Array.isArray(raw) ? raw : []).filter((s) => s && typeof s.id === 'string').slice(0, 40).map((s) => ({
      id: s.id, name: String(s.name || 'Mon look').slice(0, 40), tagline: String(s.tagline || '').slice(0, 60), params: E.sanitizeParams(s.params),
    }));
    injectIcons();
    buildIntensity();
    buildLooks();
    buildTones();
    buildLight();
    buildColors();
    buildCurves();
    buildExport();
    wire();
    initView();
    setProfile(S.profile);
    ensureBase();
    $('#btnSplit').setAttribute('aria-pressed', String(S.split));
    updateCompareUi();
    useSample(S.sceneId || 'venise');
    selectTab(S.tab, true);
    syncAll();
    requestLut();
    commit();
    if (!store.get('welcomed', false)) openModal('welcome');
    else maybeInstallHint();
    window.__teinte = { S, E, lut, src, view: () => view, drawNow, imageRect, exportLut, applyLook, setProfile, selectTab, setBeforeMode, hist };
  }

  const hot = window.claude && window.claude.hot;
  if (hot && typeof hot.snapshot === 'function') {
    try { hot.snapshot(() => ({ state: snapshotState() })); } catch (e) { /* older viewer */ }
  }
  if (hot && typeof hot.ready === 'function') hot.ready(start);
  else start((hot && hot.data) || {});
})();
