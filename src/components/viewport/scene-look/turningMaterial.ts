import * as THREE from 'three';

export interface TurningMaterialSet {
  readonly workpieceMaterial: THREE.MeshStandardMaterial;
  readonly rawTexture: THREE.CanvasTexture;
  readonly roughnessTexture: THREE.CanvasTexture;
  setClippingPlanes(planes: THREE.Plane[]): void;
  dispose(): void;
}

/**
 * Generates sharper 512x512 procedural turned-metal bump & roughness maps so
 * machined zones show authentic circumferential feed marks while vertex colors
 * encode raw vs machined vs roughing/finishing feed contrast.
 */
function createTurnedMetalTextures(): {
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const size = 512;
  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d');

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d');

  for (let y = 0; y < size; y++) {
    const fine = Math.sin(y * 1.45) * 16 + Math.sin(y * 0.55) * 9;
    const micro = (((Math.sin(y * 19.37) * 43758.5453) % 1) - 0.5) * 18;
    const bVal = Math.max(70, Math.min(188, Math.round(128 + fine + micro)));
    if (bCtx) {
      bCtx.fillStyle = `rgb(${bVal},${bVal},${bVal})`;
      bCtx.fillRect(0, y, size, 1);
    }

    // Subtle sheen variation along feed grooves (darker = smoother/glossier)
    const rVal = Math.max(58, Math.min(140, Math.round(92 - fine * 0.9 + micro * 0.6)));
    if (rCtx) {
      rCtx.fillStyle = `rgb(${rVal},${rVal},${rVal})`;
      rCtx.fillRect(0, y, size, 1);
    }
  }

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(1, 9);

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(1, 9);

  return { bumpMap, roughnessMap };
}

export function createTurningMaterialSet(): TurningMaterialSet {
  const { bumpMap, roughnessMap } = createTurnedMetalTextures();

  const workpieceMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    metalness: 0.89,
    roughness: 0.52, // multiplied by roughnessMap (~0.23..0.55)
    roughnessMap,
    bumpMap,
    bumpScale: 0.16,
    side: THREE.DoubleSide,
    clipShadows: true,
  });

  return {
    workpieceMaterial,
    rawTexture: bumpMap,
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
