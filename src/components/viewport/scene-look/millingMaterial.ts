import * as THREE from 'three';

export interface MillingMaterialSet {
  readonly workpieceMaterial: THREE.MeshPhysicalMaterial;
  readonly bumpTexture: THREE.CanvasTexture;
  readonly roughnessTexture: THREE.CanvasTexture;
  setClippingPlanes(planes: THREE.Plane[]): void;
  dispose(): void;
}

/**
 * Generates crisp 1024x1024 procedural CNC milled-metal bump & roughness maps
 * blending subtle overlapping cycloidal face-mill cutter arcs with fine directional
 * brushed steel grain so machined pockets, channels, and raw sides look genuinely metallic.
 */
function createMilledMetalTextures(): {
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const size = 1024;
  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d');

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d');

  if (bCtx && rCtx) {
    bCtx.fillStyle = 'rgb(128,128,128)';
    bCtx.fillRect(0, 0, size, size);
    rCtx.fillStyle = 'rgb(88,88,88)';
    rCtx.fillRect(0, 0, size, size);

    // Fine directional machined grain
    for (let y = 0; y < size; y++) {
      const fine = (((Math.sin(y * 17.13) * 43758.5453) % 1) - 0.5) * 16;
      const bVal = Math.max(96, Math.min(160, Math.round(128 + fine)));
      const rVal = Math.max(58, Math.min(126, Math.round(84 - fine * 0.7)));
      bCtx.fillStyle = `rgb(${bVal},${bVal},${bVal})`;
      bCtx.fillRect(0, y, size, 1);
      rCtx.fillStyle = `rgb(${rVal},${rVal},${rVal})`;
      rCtx.fillRect(0, y, size, 1);
    }

    // Subtle overlapping cycloidal face-mill cutter arc witness marks (tiling-friendly passes)
    bCtx.lineWidth = 1.4;
    rCtx.lineWidth = 1.6;
    const rows = 4;
    const stepX = 28;
    for (let row = 0; row < rows; row++) {
      const cy = ((row + 0.5) / rows) * size;
      const radius = 148;
      for (let x = -radius; x < size + radius; x += stepX) {
        const shade = ((x * 13 + row * 7) % 2 === 0);
        bCtx.strokeStyle = shade ? 'rgba(175,175,175,0.22)' : 'rgba(92,92,92,0.18)';
        bCtx.beginPath();
        bCtx.arc(x, cy, radius, -0.58, 0.58);
        bCtx.stroke();

        rCtx.strokeStyle = shade ? 'rgba(56,56,56,0.24)' : 'rgba(116,116,116,0.16)';
        rCtx.beginPath();
        rCtx.arc(x, cy, radius, -0.58, 0.58);
        rCtx.stroke();
      }
    }

    // Subtle micro-scratches for realistic machined light breakup
    for (let i = 0; i < 360; i++) {
      const sx = (((Math.sin(i * 73.13) * 43758.5453) % 1) + 1) % 1 * size;
      const sy = (((Math.sin(i * 29.41) * 19283.713) % 1) + 1) % 1 * size;
      const len = 30 + (i % 90);
      bCtx.fillStyle = i % 2 === 0 ? 'rgba(200,200,200,0.08)' : 'rgba(50,50,50,0.08)';
      bCtx.fillRect(sx, sy, len, 1);
    }
  }

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.anisotropy = 8;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = 8;

  return { bumpMap, roughnessMap };
}

export function createMillingMaterialSet(): MillingMaterialSet {
  const { bumpMap, roughnessMap } = createMilledMetalTextures();

  const workpieceMaterial = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    vertexColors: true,
    metalness: 0.92,
    roughness: 0.36,
    clearcoat: 0.12,
    clearcoatRoughness: 0.24,
    envMapIntensity: 1.35,
    roughnessMap,
    bumpMap,
    bumpScale: 0.16,
    side: THREE.FrontSide,
    clipShadows: true,
  });

  return {
    workpieceMaterial,
    bumpTexture: bumpMap,
    roughnessTexture: roughnessMap,
    setClippingPlanes(planes: THREE.Plane[]) {
      workpieceMaterial.clippingPlanes = planes;
      workpieceMaterial.needsUpdate = true;
    },
    dispose() {
      bumpMap.dispose();
      roughnessMap.dispose();
      workpieceMaterial.dispose();
    },
  };
}
