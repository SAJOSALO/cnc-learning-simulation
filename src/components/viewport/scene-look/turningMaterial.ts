import * as THREE from 'three';

export interface TurningMaterialSet {
  readonly workpieceMaterial: THREE.MeshPhysicalMaterial;
  readonly rawTexture: THREE.CanvasTexture;
  readonly roughnessTexture: THREE.CanvasTexture;
  setClippingPlanes(planes: THREE.Plane[]): void;
  dispose(): void;
}

/**
 * Generates crisp 1024x1024 procedural turned-metal bump & roughness maps so
 * machined zones show authentic circumferential feed marks and specular sheen
 * while vertex colors encode raw mill-scale vs bright finished steel contrast.
 */
function createTurnedMetalTextures(): {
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

  for (let y = 0; y < size; y++) {
    const fine = Math.sin(y * 0.35) * 16 + Math.sin(y * 0.14) * 8;
    const micro = (((Math.sin(y * 19.37) * 43758.5453) % 1) - 0.5) * 18;
    const bVal = Math.max(66, Math.min(192, Math.round(128 + fine + micro)));
    if (bCtx) {
      bCtx.fillStyle = `rgb(${bVal},${bVal},${bVal})`;
      bCtx.fillRect(0, y, size, 1);
    }

    // Glossy specular variation along lathe turning grooves (darker = mirror-smoother)
    const rVal = Math.max(44, Math.min(126, Math.round(78 - fine * 0.9 + micro * 0.55)));
    if (rCtx) {
      rCtx.fillStyle = `rgb(${rVal},${rVal},${rVal})`;
      rCtx.fillRect(0, y, size, 1);
    }
  }

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(1, 4);
  bumpMap.anisotropy = 8;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(1, 4);
  roughnessMap.anisotropy = 8;

  return { bumpMap, roughnessMap };
}

export function createTurningMaterialSet(): TurningMaterialSet {
  const { bumpMap, roughnessMap } = createTurnedMetalTextures();

  const workpieceMaterial = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    vertexColors: true,
    metalness: 0.94,
    roughness: 0.36,
    clearcoat: 0.14,
    clearcoatRoughness: 0.22,
    envMapIntensity: 1.35,
    roughnessMap,
    bumpMap,
    bumpScale: 0.10,
    side: THREE.DoubleSide,
    shadowSide: THREE.FrontSide,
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
