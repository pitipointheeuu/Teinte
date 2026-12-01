/*
 * Teinte LUT Lab - procedural sample scenes (no photos shipped: everything is painted at load).
 * Each scene returns a canvas of display-referred sRGB pixels, like an ordinary photo.
 */
(function (global) {
  'use strict';

  function rng(seed) {
    return function () {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function makeCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }
  // midpoint displacement ridge: returns `count` y values spread evenly across the width
  function ridge(r, y0, amp, rough, count) {
    let pts = [y0 + (r() - 0.5) * amp, y0 + (r() - 0.5) * amp];
    let disp = amp;
    while (pts.length < count) {
      const next = [];
      for (let i = 0; i < pts.length - 1; i++) {
        next.push(pts[i], (pts[i] + pts[i + 1]) / 2 + (r() * 2 - 1) * disp);
      }
      next.push(pts[pts.length - 1]);
      pts = next;
      disp *= rough;
    }
    return pts;
  }
  function grain(g, w, h, amount, r) {
    const im = g.getImageData(0, 0, w, h);
    const d = im.data;
    for (let i = 0; i < d.length; i += 4) {
      const n = (r() - 0.5) * amount;
      d[i] += n;
      d[i + 1] += n;
      d[i + 2] += n;
    }
    g.putImageData(im, 0, 0);
  }
  function softBlob(g, x, y, rx, ry, inner, outer) {
    g.save();
    g.translate(x, y);
    g.scale(1, ry / rx);
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, rx);
    gr.addColorStop(0, inner);
    gr.addColorStop(1, outer);
    g.fillStyle = gr;
    g.beginPath();
    g.arc(0, 0, rx, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }

  // ------------------------------------------------------------ golden hour lake
  function lake(w, h) {
    w = w || 1440; h = h || 960;
    const r = rng(11);
    const c = makeCanvas(w, h), g = c.getContext('2d');
    const horizon = Math.round(h * 0.6);

    let gr = g.createLinearGradient(0, 0, 0, horizon);
    gr.addColorStop(0, '#16224a');
    gr.addColorStop(0.3, '#43407a');
    gr.addColorStop(0.56, '#a35a7c');
    gr.addColorStop(0.8, '#ec8a5e');
    gr.addColorStop(1, '#ffcf87');
    g.fillStyle = gr;
    g.fillRect(0, 0, w, horizon + 2);

    const sx = w * 0.64, sy = horizon - h * 0.075;
    let rg = g.createRadialGradient(sx, sy, 0, sx, sy, w * 0.6);
    rg.addColorStop(0, 'rgba(255,238,196,0.95)');
    rg.addColorStop(0.07, 'rgba(255,206,142,0.7)');
    rg.addColorStop(0.3, 'rgba(255,150,104,0.25)');
    rg.addColorStop(1, 'rgba(255,120,90,0)');
    g.fillStyle = rg;
    g.fillRect(0, 0, w, horizon);

    for (let i = 0; i < 11; i++) {
      const cy = h * (0.08 + r() * 0.36);
      const warm = cy > h * 0.28;
      softBlob(g, r() * w, cy, w * (0.12 + r() * 0.26), h * (0.014 + r() * 0.03),
        warm ? 'rgba(255,196,160,0.55)' : 'rgba(226,150,196,0.42)', 'rgba(255,170,170,0)');
    }

    rg = g.createRadialGradient(sx, sy, 0, sx, sy, w * 0.042);
    rg.addColorStop(0, '#fffdf4');
    rg.addColorStop(0.65, '#fff1c4');
    rg.addColorStop(1, 'rgba(255,226,166,0)');
    g.fillStyle = rg;
    g.beginPath();
    g.arc(sx, sy, w * 0.042, 0, Math.PI * 2);
    g.fill();

    const layers = [
      { y: horizon - h * 0.14, amp: h * 0.12, top: '#8f6d9c', bottom: '#b9848f' },
      { y: horizon - h * 0.07, amp: h * 0.09, top: '#5f4879', bottom: '#80586f' },
      { y: horizon - h * 0.02, amp: h * 0.05, top: '#2e2646', bottom: '#3d2c47' },
    ];
    for (const L of layers) {
      const pts = ridge(r, L.y, L.amp, 0.56, 257);
      const lg = g.createLinearGradient(0, L.y - L.amp, 0, horizon);
      lg.addColorStop(0, L.top);
      lg.addColorStop(1, L.bottom);
      g.beginPath();
      g.moveTo(0, horizon + 1);
      pts.forEach((y, k) => g.lineTo((k / (pts.length - 1)) * w, Math.min(y, horizon)));
      g.lineTo(w, horizon + 1);
      g.closePath();
      g.fillStyle = lg;
      g.fill();
    }

    gr = g.createLinearGradient(0, horizon, 0, h);
    gr.addColorStop(0, '#f0ad78');
    gr.addColorStop(0.12, '#b56679');
    gr.addColorStop(0.48, '#3d3a69');
    gr.addColorStop(1, '#121833');
    g.fillStyle = gr;
    g.fillRect(0, horizon, w, h - horizon);
    g.fillStyle = 'rgba(32,24,52,0.6)';
    g.fillRect(0, horizon, w, h * 0.028);

    for (let i = 0; i < 320; i++) {
      const t = Math.pow(r(), 1.5);
      const yy = horizon + t * (h - horizon);
      const xx = sx + (r() * 2 - 1) * w * (0.015 + t * 0.13);
      const len = w * (0.004 + r() * 0.03) * (0.35 + t);
      g.fillStyle = 'rgba(255,' + ((200 + r() * 45) | 0) + ',' + ((140 + r() * 70) | 0) + ',' + (0.2 + r() * 0.6).toFixed(2) + ')';
      g.fillRect(xx - len / 2, yy, len, 1 + r() * 2.4);
    }
    for (let i = 0; i < 160; i++) {
      const yy = horizon + r() * (h - horizon);
      g.fillStyle = 'rgba(255,255,255,' + (0.03 + r() * 0.05).toFixed(3) + ')';
      g.fillRect(r() * w, yy, w * (0.03 + r() * 0.12), 1);
    }

    const shore = ridge(r, h * 0.86, h * 0.05, 0.6, 129);
    g.beginPath();
    g.moveTo(0, h);
    shore.forEach((y, k) => {
      const x = (k / (shore.length - 1)) * w;
      g.lineTo(x, y + Math.max(0, x - w * 0.42) * 0.45);
    });
    g.lineTo(w, h);
    g.closePath();
    gr = g.createLinearGradient(0, h * 0.8, 0, h);
    gr.addColorStop(0, '#4c6b2c');
    gr.addColorStop(0.45, '#2b4419');
    gr.addColorStop(1, '#121c0b');
    g.fillStyle = gr;
    g.fill();

    // bushes with sunlit edges
    for (let i = 0; i < 14; i++) {
      const bx = r() * w * 0.5, by = h * (0.84 + r() * 0.08), br = w * (0.02 + r() * 0.035);
      softBlob(g, bx, by, br, br * 0.8, 'rgba(110,150,62,0.95)', 'rgba(40,70,25,0)');
      softBlob(g, bx + br * 0.25, by - br * 0.3, br * 0.5, br * 0.35, 'rgba(190,210,96,0.7)', 'rgba(150,190,80,0)');
    }
    // reeds
    g.lineCap = 'round';
    for (let i = 0; i < 90; i++) {
      const x = r() * w * 0.55, y = h * (0.86 + r() * 0.14), len = h * (0.06 + r() * 0.12);
      g.strokeStyle = r() < 0.5 ? 'rgba(26,36,16,0.9)' : 'rgba(64,78,30,0.9)';
      g.lineWidth = 1.5 + r() * 2;
      g.beginPath();
      g.moveTo(x, y);
      g.quadraticCurveTo(x + (r() - 0.3) * 20, y - len * 0.6, x + (r() - 0.2) * 30, y - len);
      g.stroke();
    }
    // wild flowers
    const flowers = ['#e63946', '#ffb703', '#f15bb5', '#fb8500', '#f8f9fa', '#9b5de5'];
    for (let i = 0; i < 70; i++) {
      const x = r() * w * 0.5, y = h * (0.88 + r() * 0.11), fr = 3 + r() * 6;
      g.fillStyle = flowers[(r() * flowers.length) | 0];
      g.beginPath();
      g.arc(x, y, fr, 0, Math.PI * 2);
      g.fill();
    }
    grain(g, w, h, 7, r);
    return c;
  }

  // ------------------------------------------------------------ neon street at night
  function neon(w, h) {
    w = w || 1440; h = h || 960;
    const r = rng(29);
    const c = makeCanvas(w, h), g = c.getContext('2d');
    const street = Math.round(h * 0.7);

    let gr = g.createLinearGradient(0, 0, 0, street);
    gr.addColorStop(0, '#04050d');
    gr.addColorStop(0.6, '#120f2e');
    gr.addColorStop(1, '#2b1747');
    g.fillStyle = gr;
    g.fillRect(0, 0, w, street);
    softBlob(g, w * 0.82, h * 0.13, w * 0.03, w * 0.03, 'rgba(236,240,255,0.95)', 'rgba(200,210,255,0)');
    softBlob(g, w * 0.82, h * 0.13, w * 0.12, w * 0.12, 'rgba(160,170,255,0.18)', 'rgba(160,170,255,0)');

    // far skyline
    for (let x = 0; x < w;) {
      const bw = 40 + r() * 90, bh = h * (0.15 + r() * 0.3);
      g.fillStyle = '#0d0f22';
      g.fillRect(x, street - bh - h * 0.12, bw, bh + h * 0.12);
      x += bw + 2;
    }
    // near buildings with windows
    const fronts = [];
    for (let x = -20; x < w;) {
      const bw = 110 + r() * 170, bh = h * (0.32 + r() * 0.38);
      const top = street - bh;
      const shade = 10 + ((r() * 12) | 0);
      g.fillStyle = 'rgb(' + shade + ',' + (shade + 2) + ',' + (shade + 16) + ')';
      g.fillRect(x, top, bw, bh);
      const cols = Math.max(2, Math.floor(bw / 34)), rows = Math.floor(bh / 46);
      for (let cx = 0; cx < cols; cx++) {
        for (let cy = 0; cy < rows; cy++) {
          const v = r();
          g.fillStyle = v < 0.22 ? '#ffd38a' : v < 0.32 ? '#9fd8ff' : v < 0.36 ? '#ff9ad5' : '#171a30';
          g.fillRect(x + 12 + cx * (bw - 24) / cols, top + 18 + cy * 46, (bw - 24) / cols - 10, 24);
        }
      }
      fronts.push({ x, bw, top });
      x += bw + 6 + r() * 20;
    }

    const signs = [
      { text: 'HÔTEL', color: '#ff3ea5', size: 64 },
      { text: 'BAR', color: '#2de2e6', size: 70 },
      { text: 'CINÉ', color: '#ffd400', size: 58 },
      { text: 'NUIT', color: '#8f6bff', size: 62 },
    ];
    const placed = [];
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    signs.forEach((s, i) => {
      const f = fronts[Math.min(fronts.length - 1, 1 + i * Math.max(1, Math.floor(fronts.length / 4)))];
      const x = f.x + f.bw / 2, y = Math.max(f.top + 70, street - h * (0.22 + r() * 0.25));
      g.font = '800 ' + s.size + 'px system-ui, -apple-system, "Segoe UI", sans-serif';
      g.save();
      g.shadowColor = s.color;
      g.shadowBlur = 34;
      g.lineWidth = 5;
      g.strokeStyle = s.color;
      g.strokeText(s.text, x, y);
      g.shadowBlur = 14;
      g.strokeText(s.text, x, y);
      g.shadowBlur = 0;
      g.lineWidth = 1.6;
      g.strokeStyle = 'rgba(255,255,255,0.85)';
      g.strokeText(s.text, x, y);
      g.restore();
      placed.push({ x, y, color: s.color, width: g.measureText(s.text).width });
    });
    // neon tubes
    g.save();
    g.lineWidth = 6;
    g.shadowBlur = 30;
    [['#2de2e6', 0.12], ['#ff3ea5', 0.47], ['#ff7b2e', 0.8]].forEach(([col, fx]) => {
      g.shadowColor = col;
      g.strokeStyle = col;
      g.beginPath();
      g.arc(w * fx, street - h * 0.08, 28, 0, Math.PI * 2);
      g.stroke();
    });
    g.restore();

    // wet street
    gr = g.createLinearGradient(0, street, 0, h);
    gr.addColorStop(0, '#15122a');
    gr.addColorStop(1, '#040409');
    g.fillStyle = gr;
    g.fillRect(0, street, w, h - street);
    g.save();
    g.globalCompositeOperation = 'lighter';
    placed.forEach((p) => {
      for (let k = 0; k < 26; k++) {
        const yy = street + k * ((h - street) / 26);
        const a = 0.24 * (1 - k / 26);
        g.fillStyle = p.color + Math.round(a * 255).toString(16).padStart(2, '0');
        const wob = Math.sin(k * 1.7 + p.x) * 10;
        g.fillRect(p.x - p.width / 2 + wob, yy, p.width, (h - street) / 26 - 2);
      }
    });
    // car lights bokeh
    for (let i = 0; i < 26; i++) {
      const red = r() < 0.55;
      const x = r() * w, y = street + h * (0.02 + r() * 0.06), rad = 6 + r() * 16;
      softBlob(g, x, y, rad, rad, red ? 'rgba(255,60,60,0.85)' : 'rgba(255,244,220,0.9)', 'rgba(255,80,80,0)');
    }
    g.restore();
    // rain
    g.strokeStyle = 'rgba(190,210,255,0.08)';
    g.lineWidth = 1;
    for (let i = 0; i < 260; i++) {
      const x = r() * w, y = r() * h;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x - 6, y + 22);
      g.stroke();
    }
    grain(g, w, h, 9, r);
    return c;
  }

  // ------------------------------------------------------------ test chart
  const PATCHES = [
    '#735244', '#c29682', '#627a9d', '#576c43', '#8580b1', '#67bdaa',
    '#d67e2c', '#505ba6', '#c15a63', '#5e3c6c', '#9dbc40', '#e0a32e',
    '#383d96', '#469449', '#af363c', '#e7c71f', '#bb5695', '#0885a1',
    '#f3f3f2', '#c8c8c8', '#a0a0a0', '#7a7a79', '#555555', '#343434',
  ];
  const SKINS = ['#f6d7c3', '#eac0a6', '#d9a385', '#c68863', '#a86b4a', '#8a5538', '#6b3f2a', '#4b2c1f'];

  function chart(w, h) {
    w = w || 1440; h = h || 960;
    const c = makeCanvas(w, h), g = c.getContext('2d');
    g.fillStyle = '#3b3b3b';
    g.fillRect(0, 0, w, h);
    const m = 40, gap = 12;
    const areaW = w * 0.6, areaH = h * 0.6;
    const pw = (areaW - 5 * gap) / 6, ph = (areaH - 3 * gap) / 4;
    PATCHES.forEach((col, i) => {
      g.fillStyle = col;
      g.fillRect(m + (i % 6) * (pw + gap), m + Math.floor(i / 6) * (ph + gap), pw, ph);
    });
    const sx = m + areaW + 30, sw = w - sx - m;
    const sh = (areaH - 3 * gap) / 4, swd = (sw - gap) / 2;
    SKINS.forEach((col, i) => {
      g.fillStyle = col;
      g.fillRect(sx + (i % 2) * (swd + gap), m + Math.floor(i / 2) * (sh + gap), swd, sh);
    });
    let y = m + areaH + 28;
    const bandH = (h - y - m - 2 * gap) / 3;
    const hue = g.createLinearGradient(m, 0, w - m, 0);
    for (let k = 0; k <= 12; k++) hue.addColorStop(k / 12, 'hsl(' + k * 30 + ',100%,50%)');
    g.fillStyle = hue;
    g.fillRect(m, y, w - 2 * m, bandH);
    const fadeToGrey = g.createLinearGradient(0, y, 0, y + bandH);
    fadeToGrey.addColorStop(0, 'rgba(128,128,128,0)');
    fadeToGrey.addColorStop(1, 'rgba(128,128,128,1)');
    g.fillStyle = fadeToGrey;
    g.fillRect(m, y, w - 2 * m, bandH);
    y += bandH + gap;
    const ramp = g.createLinearGradient(m, 0, w - m, 0);
    ramp.addColorStop(0, '#000');
    ramp.addColorStop(1, '#fff');
    g.fillStyle = ramp;
    g.fillRect(m, y, w - 2 * m, bandH);
    y += bandH + gap;
    const steps = 11, stw = (w - 2 * m) / steps;
    for (let k = 0; k < steps; k++) {
      const v = Math.round((k / (steps - 1)) * 255);
      g.fillStyle = 'rgb(' + v + ',' + v + ',' + v + ')';
      g.fillRect(m + k * stw, y, Math.ceil(stw), bandH);
    }
    return c;
  }

  global.TeinteScenes = {
    list: [
      { id: 'lake', name: 'Lac doré', make: lake },
      { id: 'neon', name: 'Néon', make: neon },
      { id: 'chart', name: 'Mire', make: chart },
    ],
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
