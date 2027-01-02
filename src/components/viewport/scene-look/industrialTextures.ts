import * as THREE from 'three';

export interface IndustrialTextureSet {
  readonly brushedStainlessMap: THREE.CanvasTexture;
  readonly brushedStainlessRoughness: THREE.CanvasTexture;
  readonly brushedStainlessBump: THREE.CanvasTexture;
  readonly castIronBump: THREE.CanvasTexture;
  readonly cncControlPanelMap: THREE.CanvasTexture;
  readonly nameplateMap: THREE.CanvasTexture;
  dispose(): void;
}

function createBrushedStainlessTextures(): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 1024;
  const colCanvas = document.createElement('canvas');
  colCanvas.width = size;
  colCanvas.height = size;
  const cCtx = colCanvas.getContext('2d');

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d');

  if (cCtx && rCtx && bCtx) {
    cCtx.fillStyle = '#aeb6bf';
    cCtx.fillRect(0, 0, size, size);
    rCtx.fillStyle = '#707070';
    rCtx.fillRect(0, 0, size, size);
    bCtx.fillStyle = '#808080';
    bCtx.fillRect(0, 0, size, size);

    for (let y = 0; y < size; y++) {
      const band = Math.sin(y * 0.04) * 6 + Math.sin(y * 0.012) * 5;
      const fine = (((Math.sin(y * 12.9898) * 43758.5453) % 1) - 0.5) * 18;
      const v = Math.max(138, Math.min(208, Math.round(170 + band + fine * 0.72)));
      cCtx.fillStyle = `rgb(${v - 2},${v},${v + 3})`;
      cCtx.fillRect(0, y, size, 1);

      const rv = Math.max(58, Math.min(132, Math.round(92 - band * 1.4 + fine * 0.8)));
      rCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
      rCtx.fillRect(0, y, size, 1);

      const bv = Math.max(88, Math.min(172, Math.round(128 + fine * 1.35)));
      bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bCtx.fillRect(0, y, size, 1);
    }

    // Fine horizontal brushed stainless streaks
    for (let i = 0; i < 840; i++) {
      const x = ((Math.sin(i * 78.233) * 43758.5453) % 1 + 1) % 1 * size;
      const y = ((Math.sin(i * 39.425) * 19283.123) % 1 + 1) % 1 * size;
      const len = 60 + (i % 220);
      const bright = i % 2 === 0;
      cCtx.fillStyle = bright ? 'rgba(255,255,255,0.065)' : 'rgba(20,30,46,0.055)';
      cCtx.fillRect(x, y, len, 1);
      bCtx.fillStyle = bright ? 'rgba(255,255,255,0.085)' : 'rgba(0,0,0,0.085)';
      bCtx.fillRect(x, y, len, 1);
    }
  }

  const configure = (canvas: HTMLCanvasElement, isColor: boolean) => {
    const t = new THREE.CanvasTexture(canvas);
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(2, 2);
    t.anisotropy = 8;
    if (isColor) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };

  return {
    map: configure(colCanvas, true),
    roughnessMap: configure(roughCanvas, false),
    bumpMap: configure(bumpCanvas, false),
  };
}

function createCastIronBumpTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const img = ctx.createImageData(size, size);
    const d = img.data;
    for (let i = 0; i < size * size; i++) {
      const s = Math.sin(i * 12.9898 + (i % size) * 78.233) * 43758.5453;
      const n = (s - Math.floor(s));
      const v = Math.max(66, Math.min(188, Math.round(90 + n * 82)));
      const p = i * 4;
      d[p] = v;
      d[p + 1] = v;
      d[p + 2] = v;
      d[p + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  }
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(4, 4);
  t.anisotropy = 8;
  return t;
}

function createCncControlPanelTexture(): THREE.CanvasTexture {
  const w = 1024;
  const h = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.save();
    ctx.scale(2, 2);
    // Charcoal recessed bezel
    ctx.fillStyle = '#1f2937';
    ctx.fillRect(0, 0, 512, 512);
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 6;
    ctx.strokeRect(10, 10, 492, 492);

    // Outer frame for LCD screen (top-left)
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(26, 28, 282, 210);
    ctx.fillStyle = '#c81e24';
    ctx.fillRect(34, 36, 266, 28);
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 15px monospace';
    ctx.fillText('ST-20 · TORNO CNC · G54', 44, 55);

    ctx.fillStyle = '#93c5fd';
    ctx.font = 'bold 24px monospace';
    ctx.fillText('X  36.000', 48, 102);
    ctx.fillText('Z -42.500', 48, 136);
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '13px monospace';
    ctx.fillText('S 1450 RPM   F 0.20   T0101', 48, 170);
    ctx.fillStyle = '#34d399';
    ctx.fillText('N010 G96 S180 M03 M08', 48, 198);
    ctx.fillStyle = '#94a3b8';
    ctx.fillText('N020 G01 X36.0 Z-62.0', 48, 218);

    // Softkeys below LCD
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(32 + i * 45, 248, 38, 18);
    }

    // Numeric / Function keypad (top-right)
    const keysX = 326;
    const keysY = 32;
    for (let r = 0; r < 6; r++) {
      for (let c = 0; c < 4; c++) {
        ctx.fillStyle = r === 0 ? '#475569' : (c === 3 ? '#f59e0b' : '#e2e8f0');
        ctx.fillRect(keysX + c * 40, keysY + r * 36, 33, 28);
        ctx.strokeStyle = '#334155';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(keysX + c * 40, keysY + r * 36, 33, 28);
      }
    }

    // Divider bar
    ctx.fillStyle = '#334155';
    ctx.fillRect(26, 286, 460, 4);

    // Lower operator button matrix
    ctx.fillStyle = '#111827';
    ctx.fillRect(26, 306, 460, 174);

    // Mode dial legend ring (right area — 3D MPG handwheel mounts over it)
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(385, 396, 48, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#e2e8f0';
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText('MPG · JOG', 350, 340);

    // E-stop ring legend (far left — 3D red mushroom mounts over it)
    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.arc(92, 396, 42, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#111827';
    ctx.font = 'bold 10px sans-serif';
    ctx.fillText('E-STOP', 73, 452);

    // Cycle start / feed hold buttons
    ctx.fillStyle = '#16a34a';
    ctx.fillRect(166, 352, 42, 36);
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(218, 352, 42, 36);
    ctx.fillStyle = '#2563eb';
    ctx.fillRect(166, 404, 42, 32);
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(218, 404, 42, 32);
    ctx.fillStyle = '#cbd5e1';
    ctx.font = 'bold 10px sans-serif';
    ctx.fillText('CYCLE', 170, 346);
    ctx.fillText('STOP', 225, 346);

    // Small yellow safety label along bottom-right
    ctx.fillStyle = '#facc15';
    ctx.fillRect(310, 316, 160, 14);
    ctx.fillStyle = '#111827';
    ctx.font = 'bold 9px sans-serif';
    ctx.fillText('PRECAUCION · ALTA RPM', 324, 326);
    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function createNameplateTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.save();
    ctx.scale(2, 2);
    ctx.fillStyle = '#1b2028';
    ctx.fillRect(0, 0, 512, 128);
    ctx.fillStyle = '#c81e24';
    ctx.fillRect(0, 0, 18, 128);
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, 508, 124);

    // Red industrial badge icon
    ctx.fillStyle = '#c81e24';
    ctx.fillRect(34, 24, 78, 80);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.arc(73, 64, 21, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 48px sans-serif';
    ctx.fillText('ST-20', 132, 68);
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '600 22px monospace';
    ctx.fillText('TORNO CNC · BMT-12 · 35°', 134, 102);
    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export function createIndustrialTextureSet(): IndustrialTextureSet {
  const stainless = createBrushedStainlessTextures();
  const castIronBump = createCastIronBumpTexture();
  const cncControlPanelMap = createCncControlPanelTexture();
  const nameplateMap = createNameplateTexture();

  return {
    brushedStainlessMap: stainless.map,
    brushedStainlessRoughness: stainless.roughnessMap,
    brushedStainlessBump: stainless.bumpMap,
    castIronBump,
    cncControlPanelMap,
    nameplateMap,
    dispose() {
      stainless.map.dispose();
      stainless.roughnessMap.dispose();
      stainless.bumpMap.dispose();
      castIronBump.dispose();
      cncControlPanelMap.dispose();
      nameplateMap.dispose();
    },
  };
}
