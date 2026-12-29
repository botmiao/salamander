import * as THREE from 'three';

const TEX_SIZE = 256;

function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clampByte(v) {
  return v < 0 ? 0 : v > 255 ? 255 : v | 0;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function smoothstep(e0, e1, x) {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

function createCanvas(size = TEX_SIZE) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  return canvas;
}

function makeTexture(canvas, isColor = true, repeatX = 1, repeatY = 1) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 8;
  tex.generateMipmaps = true;
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.needsUpdate = true;
  return tex;
}

// Tileable 2D value noise with periodic lattice
function createTileNoise(gridSize, seed) {
  const rng = makeRng(seed);
  const grid = new Float32Array(gridSize * gridSize);
  for (let i = 0; i < grid.length; i++) grid[i] = rng();
  return (u, v) => {
    const gx = ((u % 1) + 1) % 1 * gridSize;
    const gy = ((v % 1) + 1) % 1 * gridSize;
    const x0 = Math.floor(gx) % gridSize;
    const y0 = Math.floor(gy) % gridSize;
    const x1 = (x0 + 1) % gridSize;
    const y1 = (y0 + 1) % gridSize;
    const fx = gx - Math.floor(gx);
    const fy = gy - Math.floor(gy);
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const n00 = grid[y0 * gridSize + x0];
    const n10 = grid[y0 * gridSize + x1];
    const n01 = grid[y1 * gridSize + x0];
    const n11 = grid[y1 * gridSize + x1];
    return lerp(lerp(n00, n10, sx), lerp(n01, n11, sx), sy);
  };
}

function createTileFbm(seed, baseGrid = 8, octaves = 4) {
  const layers = [];
  for (let i = 0; i < octaves; i++) {
    layers.push(createTileNoise(baseGrid << i, seed + i * 97));
  }
  return (u, v) => {
    let sum = 0;
    let amp = 0.5;
    let norm = 0;
    for (let i = 0; i < layers.length; i++) {
      sum += layers[i](u, v) * amp;
      norm += amp;
      amp *= 0.5;
    }
    return sum / norm;
  };
}

// Tileable 2D Voronoi returning f1, f2, edge distance, and cell hash
function createTileVoronoi(cells, seed, jitter = 0.85) {
  const rng = makeRng(seed);
  const px = new Float32Array(cells * cells);
  const py = new Float32Array(cells * cells);
  const id = new Float32Array(cells * cells);
  for (let i = 0; i < cells * cells; i++) {
    px[i] = 0.5 + (rng() - 0.5) * jitter;
    py[i] = 0.5 + (rng() - 0.5) * jitter;
    id[i] = rng();
  }
  return (u, v) => {
    const gx = ((u % 1) + 1) % 1 * cells;
    const gy = ((v % 1) + 1) % 1 * cells;
    const ix = Math.floor(gx);
    const iy = Math.floor(gy);
    let f1 = 999;
    let f2 = 999;
    let bestId = 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const cx = ((ix + dx) % cells + cells) % cells;
        const cy = ((iy + dy) % cells + cells) % cells;
        const idx = cy * cells + cx;
        const rx = ix + dx + px[idx] - gx;
        const ry = iy + dy + py[idx] - gy;
        const d = Math.hypot(rx, ry);
        if (d < f1) {
          f2 = f1;
          f1 = d;
          bestId = id[idx];
        } else if (d < f2) {
          f2 = d;
        }
      }
    }
    return { f1, f2, edge: f2 - f1, id: bestId };
  };
}

// ---------------------------------------------------------------------------
// 1. HULL METAL: Brushed aerospace titanium alloy + panel seams + rivets
// ---------------------------------------------------------------------------
function buildHullMetalSet() {
  const mapC = createCanvas();
  const bumpC = createCanvas();
  const roughC = createCanvas();
  const emisC = createCanvas();
  const mCtx = mapC.getContext('2d');
  const bCtx = bumpC.getContext('2d');
  const rCtx = roughC.getContext('2d');
  const eCtx = emisC.getContext('2d');
  const rng = makeRng(101);

  // Base brushed titanium
  mCtx.fillStyle = '#adb8c7';
  mCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  bCtx.fillStyle = '#888888';
  bCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  rCtx.fillStyle = '#555555';
  rCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  // Sub-panels with subtle alloy tonal variation
  const panels = [
    { x: 0, y: 0, w: 128, h: 96, tone: '#bcc6d4', rough: '#464646' },
    { x: 128, y: 0, w: 128, h: 96, tone: '#9ca8ba', rough: '#5a5a5a' },
    { x: 0, y: 96, w: 86, h: 80, tone: '#a4b0c2', rough: '#505050' },
    { x: 86, y: 96, w: 170, h: 80, tone: '#c3cddb', rough: '#404040' },
    { x: 0, y: 176, w: 164, h: 80, tone: '#96a2b5', rough: '#5d5d5d' },
    { x: 164, y: 176, w: 92, h: 80, tone: '#b3bece', rough: '#494949' }
  ];

  for (const p of panels) {
    mCtx.fillStyle = p.tone;
    mCtx.fillRect(p.x + 2, p.y + 2, p.w - 4, p.h - 4);
    rCtx.fillStyle = p.rough;
    rCtx.fillRect(p.x + 2, p.y + 2, p.w - 4, p.h - 4);

    // Beveled plate highlight in bump map
    bCtx.fillStyle = '#a2a2a2';
    bCtx.fillRect(p.x + 2, p.y + 2, p.w - 4, p.h - 4);
    bCtx.strokeStyle = '#d4d4d4';
    bCtx.lineWidth = 1.5;
    bCtx.strokeRect(p.x + 3, p.y + 3, p.w - 6, p.h - 6);
  }

  // Fine horizontal brushed titanium grain
  for (let i = 0; i < 1600; i++) {
    const y = Math.floor(rng() * TEX_SIZE);
    const x = Math.floor(rng() * TEX_SIZE);
    const len = 12 + rng() * 56;
    const bright = rng() > 0.5;
    mCtx.fillStyle = bright ? 'rgba(255,255,255,0.065)' : 'rgba(20,30,45,0.06)';
    mCtx.fillRect(x, y, len, 1);
    bCtx.fillStyle = bright ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)';
    bCtx.fillRect(x, y, len, 1);
    rCtx.fillStyle = bright ? 'rgba(20,20,20,0.08)' : 'rgba(180,180,180,0.06)';
    rCtx.fillRect(x, y, len, 1);
  }

  // Recessed panel seam channels + micro-rivets
  for (const p of panels) {
    mCtx.strokeStyle = '#333d4d';
    mCtx.lineWidth = 2;
    mCtx.strokeRect(p.x + 0.5, p.y + 0.5, p.w - 1, p.h - 1);

    bCtx.strokeStyle = '#181818';
    bCtx.lineWidth = 2.5;
    bCtx.strokeRect(p.x + 0.5, p.y + 0.5, p.w - 1, p.h - 1);

    rCtx.strokeStyle = '#c8c8c8';
    rCtx.lineWidth = 2.5;
    rCtx.strokeRect(p.x + 0.5, p.y + 0.5, p.w - 1, p.h - 1);

    // Corner & edge rivets
    const step = 22;
    for (let rx = p.x + 8; rx < p.x + p.w - 6; rx += step) {
      for (const ry of [p.y + 7, p.y + p.h - 7]) {
        mCtx.fillStyle = '#5a6678';
        mCtx.beginPath();
        mCtx.arc(rx, ry, 1.8, 0, Math.PI * 2);
        mCtx.fill();
        mCtx.fillStyle = '#dce5f2';
        mCtx.beginPath();
        mCtx.arc(rx - 0.5, ry - 0.5, 0.8, 0, Math.PI * 2);
        mCtx.fill();

        bCtx.fillStyle = '#353535';
        bCtx.beginPath();
        bCtx.arc(rx, ry, 2.2, 0, Math.PI * 2);
        bCtx.fill();
        bCtx.fillStyle = '#dddddd';
        bCtx.beginPath();
        bCtx.arc(rx, ry, 1.1, 0, Math.PI * 2);
        bCtx.fill();
      }
    }
  }

  // Technical cooling louver strip & subtle cyan power micro-seam
  for (let i = 0; i < 7; i++) {
    const ly = 112 + i * 7;
    mCtx.fillStyle = '#252d3a';
    mCtx.fillRect(18, ly, 48, 3);
    bCtx.fillStyle = '#121212';
    bCtx.fillRect(18, ly, 48, 3);
  }
  eCtx.fillStyle = '#0ea5e9';
  eCtx.fillRect(102, 134, 136, 2);
  eCtx.fillStyle = '#7dd3fc';
  eCtx.fillRect(102, 134, 48, 2);

  return {
    map: makeTexture(mapC, true),
    bumpMap: makeTexture(bumpC, false),
    roughnessMap: makeTexture(roughC, false),
    emissiveMap: makeTexture(emisC, true)
  };
}

// ---------------------------------------------------------------------------
// 2. BIO: Wet glossy cellular organic flesh membrane + veins + arterial pulse
// ---------------------------------------------------------------------------
function buildBioSet() {
  const mapC = createCanvas();
  const bumpC = createCanvas();
  const roughC = createCanvas();
  const emisC = createCanvas();
  const mCtx = mapC.getContext('2d');
  const bCtx = bumpC.getContext('2d');
  const rCtx = roughC.getContext('2d');
  const eCtx = emisC.getContext('2d');

  const mImg = mCtx.createImageData(TEX_SIZE, TEX_SIZE);
  const bImg = bCtx.createImageData(TEX_SIZE, TEX_SIZE);
  const rImg = rCtx.createImageData(TEX_SIZE, TEX_SIZE);
  const eImg = eCtx.createImageData(TEX_SIZE, TEX_SIZE);

  const cellMajor = createTileVoronoi(6, 211, 0.88);
  const cellMinor = createTileVoronoi(12, 223, 0.85);
  const fbm = createTileFbm(239, 8, 4);

  for (let y = 0; y < TEX_SIZE; y++) {
    const v = y / TEX_SIZE;
    for (let x = 0; x < TEX_SIZE; x++) {
      const u = x / TEX_SIZE;
      const n = fbm(u, v);
      const warpU = u + (n - 0.5) * 0.06;
      const warpV = v + (fbm(u + 0.37, v + 0.19) - 0.5) * 0.06;

      const c1 = cellMajor(warpU, warpV);
      const c2 = cellMinor(warpU, warpV);

      const bulge = Math.pow(Math.max(0, 1 - c1.f1 * 1.25), 0.72);
      const subBulge = Math.pow(Math.max(0, 1 - c2.f1 * 1.15), 0.8);
      const veinMajor = 1 - smoothstep(0.0, 0.11, c1.edge);
      const veinMinor = 1 - smoothstep(0.0, 0.075, c2.edge);
      const artery = Math.max(veinMajor, veinMinor * 0.55);

      // Fleshy crimson / maroon / wet violet-pink membrane
      const r = lerp(52, 168, bulge * 0.75 + subBulge * 0.25) + veinMajor * 62 + n * 24;
      const g = lerp(12, 46, bulge * 0.65 + n * 0.35) + veinMinor * 18;
      const b = lerp(28, 78, bulge * 0.55 + (1 - c1.id) * 0.45) + veinMajor * 28;

      // Height: plump domes + raised sinewy veins
      const h = bulge * 0.55 + subBulge * 0.25 + veinMajor * 0.32 + n * 0.12;
      // Wet glossy domes, slightly rougher deep creases
      const rough = lerp(0.14, 0.56, Math.min(1, veinMajor * 0.6 + (1 - bulge) * 0.5));

      // Pulsing arterial emissive network
      const pulseCore = Math.pow(artery, 2.2) * (0.65 + 0.35 * Math.sin((u + v + c1.id) * Math.PI * 4));
      const nodeGlow = Math.pow(Math.max(0, 1 - c1.f1 * 2.6), 3.0) * 0.55;
      const er = (pulseCore * 255 + nodeGlow * 220);
      const eg = (pulseCore * 52 + nodeGlow * 45);
      const eb = (pulseCore * 110 + nodeGlow * 130);

      const idx = (y * TEX_SIZE + x) * 4;
      mImg.data[idx] = clampByte(r);
      mImg.data[idx + 1] = clampByte(g);
      mImg.data[idx + 2] = clampByte(b);
      mImg.data[idx + 3] = 255;

      const bv = clampByte(h * 255);
      bImg.data[idx] = bv;
      bImg.data[idx + 1] = bv;
      bImg.data[idx + 2] = bv;
      bImg.data[idx + 3] = 255;

      const rv = clampByte(rough * 255);
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;

      eImg.data[idx] = clampByte(er);
      eImg.data[idx + 1] = clampByte(eg);
      eImg.data[idx + 2] = clampByte(eb);
      eImg.data[idx + 3] = 255;
    }
  }

  mCtx.putImageData(mImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  eCtx.putImageData(eImg, 0, 0);

  return {
    map: makeTexture(mapC, true),
    bumpMap: makeTexture(bumpC, false),
    roughnessMap: makeTexture(roughC, false),
    emissiveMap: makeTexture(emisC, true)
  };
}

// ---------------------------------------------------------------------------
// 3. SOLAR: Dark cooled basaltic magma crust + incandescent lava fissures
// ---------------------------------------------------------------------------
function buildSolarSet() {
  const mapC = createCanvas();
  const bumpC = createCanvas();
  const roughC = createCanvas();
  const emisC = createCanvas();
  const mCtx = mapC.getContext('2d');
  const bCtx = bumpC.getContext('2d');
  const rCtx = roughC.getContext('2d');
  const eCtx = emisC.getContext('2d');

  const mImg = mCtx.createImageData(TEX_SIZE, TEX_SIZE);
  const bImg = bCtx.createImageData(TEX_SIZE, TEX_SIZE);
  const rImg = rCtx.createImageData(TEX_SIZE, TEX_SIZE);
  const eImg = eCtx.createImageData(TEX_SIZE, TEX_SIZE);

  const plates = createTileVoronoi(5, 311, 0.92);
  const subPlates = createTileVoronoi(11, 331, 0.85);
  const fbm = createTileFbm(347, 8, 4);

  for (let y = 0; y < TEX_SIZE; y++) {
    const v = y / TEX_SIZE;
    for (let x = 0; x < TEX_SIZE; x++) {
      const u = x / TEX_SIZE;
      const n1 = fbm(u, v);
      const n2 = fbm(u + 0.53, v + 0.27);
      const wu = u + (n1 - 0.5) * 0.085;
      const wv = v + (n2 - 0.5) * 0.085;

      const p1 = plates(wu, wv);
      const p2 = subPlates(wu, wv);

      const mainCrack = 1 - smoothstep(0.0, 0.135, p1.edge);
      const fineCrack = (1 - smoothstep(0.0, 0.06, p2.edge)) * 0.65;
      const lava = Math.max(mainCrack, fineCrack);
      const whiteHot = 1 - smoothstep(0.0, 0.045, p1.edge);

      // Dark cooled scorched basalt rock plates
      const rockTone = 22 + n1 * 34 + p1.id * 18;
      const mr = rockTone * 1.15 + lava * 170;
      const mg = rockTone * 0.88 + lava * 62;
      const mb = rockTone * 0.82 + whiteHot * 35;

      // Craggy raised basalt plates, recessed lava trenches
      const h = Math.max(0, (1 - lava * 0.88) * (0.45 + n1 * 0.42 + p2.edge * 0.25));
      // Rough matte rock vs glossy liquid magma
      const rough = lerp(0.92, 0.16, lava);

      // Blazing incandescent lava crack emissive
      const er = lava * 255;
      const eg = Math.pow(lava, 1.5) * 195 + whiteHot * 60;
      const eb = whiteHot * 185 + Math.pow(lava, 3.0) * 45;

      const idx = (y * TEX_SIZE + x) * 4;
      mImg.data[idx] = clampByte(mr);
      mImg.data[idx + 1] = clampByte(mg);
      mImg.data[idx + 2] = clampByte(mb);
      mImg.data[idx + 3] = 255;

      const bv = clampByte(h * 255);
      bImg.data[idx] = bv;
      bImg.data[idx + 1] = bv;
      bImg.data[idx + 2] = bv;
      bImg.data[idx + 3] = 255;

      const rv = clampByte(rough * 255);
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;

      eImg.data[idx] = clampByte(er);
      eImg.data[idx + 1] = clampByte(eg);
      eImg.data[idx + 2] = clampByte(eb);
      eImg.data[idx + 3] = 255;
    }
  }

  mCtx.putImageData(mImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  eCtx.putImageData(eImg, 0, 0);

  return {
    map: makeTexture(mapC, true),
    bumpMap: makeTexture(bumpC, false),
    roughnessMap: makeTexture(roughC, false),
    emissiveMap: makeTexture(emisC, true)
  };
}

// ---------------------------------------------------------------------------
// 4. FORTRESS: Riveted armored bulkheads + hazard stripes + cyan energy conduits
// ---------------------------------------------------------------------------
function buildFortressSet() {
  const mapC = createCanvas();
  const bumpC = createCanvas();
  const roughC = createCanvas();
  const emisC = createCanvas();
  const mCtx = mapC.getContext('2d');
  const bCtx = bumpC.getContext('2d');
  const rCtx = roughC.getContext('2d');
  const eCtx = emisC.getContext('2d');
  const rng = makeRng(409);

  mCtx.fillStyle = '#313d4f';
  mCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  bCtx.fillStyle = '#707070';
  bCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  rCtx.fillStyle = '#767676';
  rCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  // Armored bulkhead quadrants
  const blocks = [
    { x: 4, y: 4, w: 120, h: 98, c: '#3f4e65' },
    { x: 132, y: 4, w: 120, h: 98, c: '#38465b' },
    { x: 4, y: 138, w: 120, h: 114, c: '#364357' },
    { x: 132, y: 138, w: 120, h: 114, c: '#44546d' }
  ];

  for (const bl of blocks) {
    mCtx.fillStyle = bl.c;
    mCtx.fillRect(bl.x, bl.y, bl.w, bl.h);
    mCtx.strokeStyle = '#18202c';
    mCtx.lineWidth = 3;
    mCtx.strokeRect(bl.x, bl.y, bl.w, bl.h);

    // Chamfered inner armor plate
    mCtx.strokeStyle = '#607390';
    mCtx.lineWidth = 1.5;
    mCtx.strokeRect(bl.x + 6, bl.y + 6, bl.w - 12, bl.h - 12);

    bCtx.fillStyle = '#a4a4a4';
    bCtx.fillRect(bl.x + 2, bl.y + 2, bl.w - 4, bl.h - 4);
    bCtx.strokeStyle = '#202020';
    bCtx.lineWidth = 3;
    bCtx.strokeRect(bl.x, bl.y, bl.w, bl.h);
    bCtx.strokeStyle = '#d2d2d2';
    bCtx.lineWidth = 2;
    bCtx.strokeRect(bl.x + 6, bl.y + 6, bl.w - 12, bl.h - 12);

    rCtx.fillStyle = '#5e5e5e';
    rCtx.fillRect(bl.x + 4, bl.y + 4, bl.w - 8, bl.h - 8);

    // Heavy hexagonal armor bolts at corners
    const corners = [
      [bl.x + 12, bl.y + 12],
      [bl.x + bl.w - 12, bl.y + 12],
      [bl.x + 12, bl.y + bl.h - 12],
      [bl.x + bl.w - 12, bl.y + bl.h - 12]
    ];
    for (const [cx, cy] of corners) {
      mCtx.fillStyle = '#1f2836';
      mCtx.beginPath();
      mCtx.arc(cx, cy, 4.2, 0, Math.PI * 2);
      mCtx.fill();
      mCtx.fillStyle = '#899bb5';
      mCtx.beginPath();
      mCtx.arc(cx, cy, 2.5, 0, Math.PI * 2);
      mCtx.fill();

      bCtx.fillStyle = '#ededed';
      bCtx.beginPath();
      bCtx.arc(cx, cy, 3.4, 0, Math.PI * 2);
      bCtx.fill();
      rCtx.fillStyle = '#2a2a2a';
      rCtx.beginPath();
      rCtx.arc(cx, cy, 3.4, 0, Math.PI * 2);
      rCtx.fill();
    }
  }

  // Hazard stripe industrial band (y = 106..124)
  mCtx.save();
  mCtx.beginPath();
  mCtx.rect(0, 106, TEX_SIZE, 16);
  mCtx.clip();
  mCtx.fillStyle = '#eab308';
  mCtx.fillRect(0, 106, TEX_SIZE, 16);
  mCtx.fillStyle = '#141923';
  for (let x = -32; x < TEX_SIZE + 32; x += 24) {
    mCtx.beginPath();
    mCtx.moveTo(x, 122);
    mCtx.lineTo(x + 12, 122);
    mCtx.lineTo(x + 24, 106);
    mCtx.lineTo(x + 12, 106);
    mCtx.closePath();
    mCtx.fill();
  }
  mCtx.restore();
  rCtx.fillStyle = '#b4b4b4';
  rCtx.fillRect(0, 106, TEX_SIZE, 16);

  // Recessed glowing cyan energy conduit trench (y = 124..134)
  mCtx.fillStyle = '#0e1726';
  mCtx.fillRect(0, 123, TEX_SIZE, 12);
  bCtx.fillStyle = '#141414';
  bCtx.fillRect(0, 123, TEX_SIZE, 12);
  bCtx.fillStyle = '#bebebe';
  bCtx.fillRect(0, 126, TEX_SIZE, 6);

  // Glowing cyan conduit & segmented power nodes
  eCtx.fillStyle = '#0284c7';
  eCtx.fillRect(0, 126, TEX_SIZE, 6);
  eCtx.fillStyle = '#38bdf8';
  eCtx.fillRect(0, 127, TEX_SIZE, 4);
  eCtx.fillStyle = '#e0f2fe';
  for (let x = 8; x < TEX_SIZE; x += 32) {
    eCtx.fillRect(x, 128, 18, 2);
  }
  // Vertical conduit tap lines
  eCtx.fillStyle = '#0ea5e9';
  eCtx.fillRect(126, 0, 4, TEX_SIZE);
  eCtx.fillStyle = '#bae6fd';
  eCtx.fillRect(127, 24, 2, 54);
  eCtx.fillRect(127, 164, 2, 62);

  // Subtle grime & metallic scratches
  for (let i = 0; i < 650; i++) {
    const x = rng() * TEX_SIZE;
    const y = rng() * TEX_SIZE;
    mCtx.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.06)';
    mCtx.fillRect(x, y, 4 + rng() * 14, 1);
  }

  return {
    map: makeTexture(mapC, true),
    bumpMap: makeTexture(bumpC, false),
    roughnessMap: makeTexture(roughC, false),
    emissiveMap: makeTexture(emisC, true)
  };
}

// ---------------------------------------------------------------------------
// 5. CRYO: Sharp geometric icy crystal facets + specular bump + cyan subsurface
// ---------------------------------------------------------------------------
function buildCryoSet() {
  const mapC = createCanvas();
  const bumpC = createCanvas();
  const roughC = createCanvas();
  const emisC = createCanvas();
  const mCtx = mapC.getContext('2d');
  const bCtx = bumpC.getContext('2d');
  const rCtx = roughC.getContext('2d');
  const eCtx = emisC.getContext('2d');

  const mImg = mCtx.createImageData(TEX_SIZE, TEX_SIZE);
  const bImg = bCtx.createImageData(TEX_SIZE, TEX_SIZE);
  const rImg = rCtx.createImageData(TEX_SIZE, TEX_SIZE);
  const eImg = eCtx.createImageData(TEX_SIZE, TEX_SIZE);

  const shards = createTileVoronoi(7, 509, 0.94);
  const microShards = createTileVoronoi(15, 523, 0.9);
  const fbm = createTileFbm(541, 8, 3);

  for (let y = 0; y < TEX_SIZE; y++) {
    const v = y / TEX_SIZE;
    for (let x = 0; x < TEX_SIZE; x++) {
      const u = x / TEX_SIZE;
      const s1 = shards(u, v);
      const s2 = microShards(u, v);
      const n = fbm(u, v);

      // Sharp planar crystal facets determined by cell hash + distance
      const facetShade = 0.35 + s1.id * 0.55 + (s2.id - 0.5) * 0.18;
      const ridge = 1 - smoothstep(0.0, 0.055, s1.edge);
      const microCrack = (1 - smoothstep(0.0, 0.03, s2.edge)) * 0.55;
      const fracture = Math.max(ridge, microCrack);

      const r = lerp(45, 190, facetShade) + ridge * 65;
      const g = lerp(130, 238, facetShade) + ridge * 30;
      const b = lerp(188, 255, facetShade) + n * 18;

      // Razor-sharp faceted slope heights
      const h = clampByte((0.25 + s1.id * 0.45 + (1 - s1.f1) * 0.25 - fracture * 0.28) * 255);
      // Mirror-gloss crystal faces vs frosted fracture seams
      const rough = lerp(0.09, 0.62, fracture * 0.8 + n * 0.2);

      // Cyan subsurface internal glow along fracture planes & deep shards
      const subGlow = Math.pow(fracture, 1.4) * 0.9 + Math.pow(Math.max(0, 1 - s1.f1 * 1.4), 2.5) * 0.35;
      const er = subGlow * 50;
      const eg = subGlow * 215;
      const eb = subGlow * 255;

      const idx = (y * TEX_SIZE + x) * 4;
      mImg.data[idx] = clampByte(r);
      mImg.data[idx + 1] = clampByte(g);
      mImg.data[idx + 2] = clampByte(b);
      mImg.data[idx + 3] = 255;

      bImg.data[idx] = h;
      bImg.data[idx + 1] = h;
      bImg.data[idx + 2] = h;
      bImg.data[idx + 3] = 255;

      const rv = clampByte(rough * 255);
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;

      eImg.data[idx] = clampByte(er);
      eImg.data[idx + 1] = clampByte(eg);
      eImg.data[idx + 2] = clampByte(eb);
      eImg.data[idx + 3] = 255;
    }
  }

  mCtx.putImageData(mImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  eCtx.putImageData(eImg, 0, 0);

  return {
    map: makeTexture(mapC, true),
    bumpMap: makeTexture(bumpC, false),
    roughnessMap: makeTexture(roughC, false),
    emissiveMap: makeTexture(emisC, true)
  };
}

// ---------------------------------------------------------------------------
// 6. VOID: Obsidian hexagonal lattice + glowing violet singularity circuits
// ---------------------------------------------------------------------------
function buildVoidSet() {
  const mapC = createCanvas();
  const bumpC = createCanvas();
  const roughC = createCanvas();
  const emisC = createCanvas();
  const mCtx = mapC.getContext('2d');
  const bCtx = bumpC.getContext('2d');
  const rCtx = roughC.getContext('2d');
  const eCtx = emisC.getContext('2d');
  const rng = makeRng(613);

  mCtx.fillStyle = '#0c0818';
  mCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  bCtx.fillStyle = '#181818';
  bCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  rCtx.fillStyle = '#a8a8a8';
  rCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  // Seamless tiled hex grid
  const cols = 4;
  const rows = 4;
  const dx = TEX_SIZE / cols; // 64
  const dy = TEX_SIZE / rows; // 64
  const radius = 31;

  function drawHex(ctx, cx, cy, r) {
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 3) * i + Math.PI / 6;
      const hx = cx + Math.cos(a) * r;
      const hy = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(hx, hy);
      else ctx.lineTo(hx, hy);
    }
    ctx.closePath();
  }

  for (let row = -1; row <= rows + 1; row++) {
    for (let col = -1; col <= cols + 1; col++) {
      const cx = col * dx + (row & 1 ? dx * 0.5 : 0);
      const cy = row * dy;
      const activeNode = ((row * 7 + col * 13) & 3) === 0;

      // Obsidian hex tile face
      drawHex(mCtx, cx, cy, radius - 2.5);
      mCtx.fillStyle = activeNode ? '#1a1130' : '#130d24';
      mCtx.fill();
      mCtx.strokeStyle = '#3b2468';
      mCtx.lineWidth = 1.5;
      mCtx.stroke();

      // Raised hex plateau in bump
      drawHex(bCtx, cx, cy, radius - 3);
      bCtx.fillStyle = '#b0b0b0';
      bCtx.fill();
      bCtx.strokeStyle = '#e5e5e5';
      bCtx.lineWidth = 1.5;
      bCtx.stroke();

      // Glossy obsidian face in roughness
      drawHex(rCtx, cx, cy, radius - 3);
      rCtx.fillStyle = '#383838';
      rCtx.fill();

      // Glowing violet singularity circuit grooves along hex seams
      drawHex(eCtx, cx, cy, radius - 0.5);
      eCtx.strokeStyle = activeNode ? '#c084fc' : '#6b21a8';
      eCtx.lineWidth = activeNode ? 2.4 : 1.4;
      eCtx.stroke();

      if (activeNode) {
        drawHex(eCtx, cx, cy, radius * 0.42);
        eCtx.strokeStyle = '#e9d5ff';
        eCtx.lineWidth = 1.6;
        eCtx.stroke();

        eCtx.fillStyle = '#a855f7';
        eCtx.beginPath();
        eCtx.arc(cx, cy, 3.5, 0, Math.PI * 2);
        eCtx.fill();
      }
    }
  }

  // Quantum circuit micro-traces
  for (let i = 0; i < 24; i++) {
    const x = Math.floor(rng() * TEX_SIZE);
    const y = Math.floor(rng() * TEX_SIZE);
    eCtx.fillStyle = 'rgba(216,180,254,0.45)';
    eCtx.fillRect(x, y, 10 + rng() * 18, 1.5);
  }

  return {
    map: makeTexture(mapC, true),
    bumpMap: makeTexture(bumpC, false),
    roughnessMap: makeTexture(roughC, false),
    emissiveMap: makeTexture(emisC, true)
  };
}

// ---------------------------------------------------------------------------
// 7. FORGE: Industrial dark foundry steel + blazing glowing furnace grates
// ---------------------------------------------------------------------------
function buildForgeSet() {
  const mapC = createCanvas();
  const bumpC = createCanvas();
  const roughC = createCanvas();
  const emisC = createCanvas();
  const mCtx = mapC.getContext('2d');
  const bCtx = bumpC.getContext('2d');
  const rCtx = roughC.getContext('2d');
  const eCtx = emisC.getContext('2d');
  const rng = makeRng(719);

  // Dark soot-stained foundry steel
  mCtx.fillStyle = '#242022';
  mCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  bCtx.fillStyle = '#909090';
  bCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  rCtx.fillStyle = '#9a9a9a';
  rCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  // Heavy forged girder frames
  mCtx.strokeStyle = '#3d3436';
  mCtx.lineWidth = 14;
  mCtx.strokeRect(7, 7, TEX_SIZE - 14, TEX_SIZE - 14);
  mCtx.fillStyle = '#332b2d';
  mCtx.fillRect(0, 118, TEX_SIZE, 20);
  mCtx.fillRect(118, 0, 20, TEX_SIZE);

  bCtx.fillStyle = '#d4d4d4';
  bCtx.fillRect(0, 118, TEX_SIZE, 20);
  bCtx.fillRect(118, 0, 20, TEX_SIZE);
  bCtx.strokeStyle = '#dcdcdc';
  bCtx.lineWidth = 14;
  bCtx.strokeRect(7, 7, TEX_SIZE - 14, TEX_SIZE - 14);

  // Four recessed glowing furnace grate bays
  const bays = [
    { x: 20, y: 20, w: 90, h: 90 },
    { x: 146, y: 20, w: 90, h: 90 },
    { x: 20, y: 146, w: 90, h: 90 },
    { x: 146, y: 146, w: 90, h: 90 }
  ];

  for (const bay of bays) {
    // Furnace glow behind grate
    const grad = eCtx.createRadialGradient(
      bay.x + bay.w * 0.5,
      bay.y + bay.h * 0.5,
      4,
      bay.x + bay.w * 0.5,
      bay.y + bay.h * 0.5,
      bay.w * 0.65
    );
    grad.addColorStop(0, '#fef08a');
    grad.addColorStop(0.45, '#f97316');
    grad.addColorStop(0.85, '#dc2626');
    grad.addColorStop(1, '#450a0a');

    eCtx.fillStyle = grad;
    eCtx.fillRect(bay.x, bay.y, bay.w, bay.h);

    mCtx.fillStyle = '#4a180a';
    mCtx.fillRect(bay.x, bay.y, bay.w, bay.h);
    bCtx.fillStyle = '#141414';
    bCtx.fillRect(bay.x, bay.y, bay.w, bay.h);
    rCtx.fillStyle = '#303030';
    rCtx.fillRect(bay.x, bay.y, bay.w, bay.h);

    // Heavy iron grate bars masking the furnace glow
    for (let gy = bay.y + 8; gy < bay.y + bay.h; gy += 12) {
      mCtx.fillStyle = '#1b181a';
      mCtx.fillRect(bay.x, gy, bay.w, 6);
      bCtx.fillStyle = '#c8c8c8';
      bCtx.fillRect(bay.x, gy, bay.w, 6);
      rCtx.fillStyle = '#888888';
      rCtx.fillRect(bay.x, gy, bay.w, 6);
      eCtx.fillStyle = '#000000';
      eCtx.fillRect(bay.x, gy, bay.w, 6);
    }
    // Cross-bar
    mCtx.fillStyle = '#292224';
    mCtx.fillRect(bay.x + bay.w * 0.45, bay.y, 10, bay.h);
    bCtx.fillStyle = '#e0e0e0';
    bCtx.fillRect(bay.x + bay.w * 0.45, bay.y, 10, bay.h);
    eCtx.fillStyle = '#000000';
    eCtx.fillRect(bay.x + bay.w * 0.45, bay.y, 10, bay.h);
  }

  // Foundry rivets & soot speckles
  for (let i = 16; i < TEX_SIZE; i += 24) {
    for (const [rx, ry] of [[i, 128], [128, i]]) {
      mCtx.fillStyle = '#6c5a55';
      mCtx.beginPath();
      mCtx.arc(rx, ry, 2.5, 0, Math.PI * 2);
      mCtx.fill();
      bCtx.fillStyle = '#ffffff';
      bCtx.beginPath();
      bCtx.arc(rx, ry, 2.5, 0, Math.PI * 2);
      bCtx.fill();
    }
  }
  for (let i = 0; i < 800; i++) {
    const x = rng() * TEX_SIZE;
    const y = rng() * TEX_SIZE;
    mCtx.fillStyle = rng() > 0.5 ? 'rgba(255,140,60,0.04)' : 'rgba(0,0,0,0.12)';
    mCtx.fillRect(x, y, 2 + rng() * 5, 2);
  }

  return {
    map: makeTexture(mapC, true),
    bumpMap: makeTexture(bumpC, false),
    roughnessMap: makeTexture(roughC, false),
    emissiveMap: makeTexture(emisC, true)
  };
}

// ---------------------------------------------------------------------------
// BONUS UTILITY TEXTURE: Hexagonal Energy Shield Pattern (used by Force Field)
// ---------------------------------------------------------------------------
function buildHexShieldTexture() {
  const c = createCanvas();
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, TEX_SIZE, TEX_SIZE);

  const cols = 8;
  const rows = 8;
  const dx = TEX_SIZE / cols;
  const dy = TEX_SIZE / rows;
  const r = 16;

  ctx.strokeStyle = 'rgba(125, 211, 252, 0.85)';
  ctx.lineWidth = 1.6;
  for (let row = -1; row <= rows + 1; row++) {
    for (let col = -1; col <= cols + 1; col++) {
      const cx = col * dx + (row & 1 ? dx * 0.5 : 0);
      const cy = row * dy;
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (Math.PI / 3) * i + Math.PI / 6;
        const hx = cx + Math.cos(a) * r;
        const hy = cy + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(hx, hy);
        else ctx.lineTo(hx, hy);
      }
      ctx.closePath();
      ctx.stroke();
    }
  }
  return makeTexture(c, true, 3, 2);
}

/**
 * Generates all 7 procedural 256x256 PBR CanvasTexture sets plus utility maps.
 */
export function createPBRTextures() {
  return {
    hullMetal: buildHullMetalSet(),
    bio: buildBioSet(),
    solar: buildSolarSet(),
    fortress: buildFortressSet(),
    cryo: buildCryoSet(),
    void: buildVoidSet(),
    forge: buildForgeSet(),
    hexShield: buildHexShieldTexture()
  };
}

/**
 * Safely disposes all CanvasTextures created by createPBRTextures().
 */
export function disposePBRTextures(texSets) {
  if (!texSets) return;
  for (const val of Object.values(texSets)) {
    if (!val) continue;
    if (val.isTexture) {
      val.dispose();
    } else if (typeof val === 'object') {
      for (const t of Object.values(val)) {
        if (t && t.isTexture) t.dispose();
      }
    }
  }
}
