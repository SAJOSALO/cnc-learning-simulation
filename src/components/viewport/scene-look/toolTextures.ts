import * as THREE from 'three';

function markOwned(tex: THREE.CanvasTexture): THREE.CanvasTexture {
  tex.userData.ownedByTool = true;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a subtle fine-ground steel bump texture for tool holders, shanks, and BMT blocks.
 */
export function createMicroGroundSteelBump(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, 256, 256);

    // Subtle deterministic linear grinding streaks
    for (let y = 0; y < 256; y++) {
      const wave = Math.sin(y * 1.73) * 0.5 + Math.cos(y * 4.19) * 0.3 + Math.sin(y * 9.1) * 0.2;
      const lum = Math.round(128 + wave * 24);
      ctx.fillStyle = `rgb(${lum},${lum},${lum})`;
      ctx.fillRect(0, y, 256, 1);
    }

    // Very light micro-grain speckles
    for (let i = 0; i < 1200; i++) {
      const x = (i * 73) % 256;
      const y = (i * 151 + Math.floor(i / 4) * 7) % 256;
      const lum = 112 + ((i * 29) % 34);
      ctx.fillStyle = `rgba(${lum},${lum},${lum},0.45)`;
      ctx.fillRect(x, y, 4, 1);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  return markOwned(tex);
}

/**
 * Generates a dark black-oxide tool shank face texture with crisp laser-etched ISO marking.
 */
export function createLaserMarkingTexture(primaryCode: string, subCode = 'ISO 5608'): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#19202a';
    ctx.fillRect(0, 0, 512, 128);

    // Fine brushed oxide background sheen
    for (let y = 0; y < 128; y += 2) {
      const alpha = 0.03 + 0.025 * Math.sin(y * 0.8);
      ctx.fillStyle = `rgba(226,232,240,${alpha.toFixed(3)})`;
      ctx.fillRect(0, y, 512, 1);
    }

    // Subtle hairline framing border
    ctx.strokeStyle = 'rgba(148,163,184,0.28)';
    ctx.lineWidth = 2;
    ctx.strokeRect(10, 10, 492, 108);

    // Crisp laser-etched primary ISO code
    ctx.fillStyle = '#dbe4ef';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '700 44px "JetBrains Mono", "Consolas", monospace';
    ctx.fillText(primaryCode, 256, 52);

    // Secondary spec line
    ctx.fillStyle = '#94a3b8';
    ctx.font = '500 22px "JetBrains Mono", "Consolas", monospace';
    ctx.fillText(subCode, 256, 94);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return markOwned(tex);
}

/**
 * Generates a laser-etched cylindrical sleeve texture with circumferential depth graduation rings
 * (`10 · 20 · 30 · 40 · 50 mm`) and `S16Q-SCLCR 09` identification for the internal boring bar.
 */
export function createBoringBarScaleTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#1e2530';
    ctx.fillRect(0, 0, 512, 256);

    // Fine circumferential lathe-ground finish
    for (let y = 0; y < 256; y += 2) {
      const lum = 30 + Math.round(6 * Math.sin(y * 1.1));
      ctx.fillStyle = `rgb(${lum},${lum + 7},${lum + 16})`;
      ctx.fillRect(0, y, 512, 1);
    }

    // Axial depth graduation rings mapped along cylinder height (v=0 bottom -> cutting head, v=1 top -> sleeve)
    const marks: { y: number; label: string }[] = [
      { y: 230, label: '10' },
      { y: 192, label: '20' },
      { y: 154, label: '30' },
      { y: 116, label: '40' },
      { y: 78, label: '50' },
    ];

    for (const m of marks) {
      ctx.fillStyle = 'rgba(226,232,240,0.82)';
      ctx.fillRect(0, m.y - 0.75, 512, 1.5);

      // Minor halfway tick marks
      ctx.fillStyle = 'rgba(148,163,184,0.45)';
      ctx.fillRect(0, m.y + 19, 512, 1.0);

      // Single crisp row facing +Z (drawn at seam 0/512) and opposite side (256), aspect-corrected for cylinder UVs
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '700 18px "JetBrains Mono", "Consolas", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const x of [0, 256, 512]) {
        ctx.save();
        ctx.translate(x, m.y - 9);
        ctx.rotate(-Math.PI / 2);
        ctx.scale(0.58, -1.45);
        ctx.fillText(m.label, 0, 0);
        ctx.restore();
      }
    }

    // Crisp right-side-up laser-etched ISO bar designation along flanks, shifted clear of sleeve collar
    for (const x of [112, 368]) {
      ctx.save();
      ctx.fillStyle = 'rgba(226,232,240,0.88)';
      ctx.font = '700 16px "JetBrains Mono", "Consolas", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.translate(x, 168);
      ctx.rotate(-Math.PI / 2);
      ctx.scale(0.58, -1.45);
      ctx.fillText('S16Q-SCLCR 09', 0, 0);
      ctx.restore();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return markOwned(tex);
}
