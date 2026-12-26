import * as THREE from 'three';

export interface TurningMaterialSet {
  readonly workpieceMaterial: THREE.MeshStandardMaterial;
  readonly rawTexture: THREE.CanvasTexture;
  setClippingPlanes(planes: THREE.Plane[]): void;
  dispose(): void;
}

/**
 * Generates a subtle procedural brushed/turned circumferential bump & roughness texture
 * so raw stock and machined cylinders read with genuine studio CAD metallic craft.
 */
function createTurnedMetalBumpTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, size, size);
    for (let y = 0; y < size; y++) {
      // Periodic micro feed grooves along axial V direction
      const wave = Math.sin(y * 1.15) * 14 + Math.sin(y * 0.42) * 8;
      const noise = (Math.sin(y * 12.9898) * 43758.5453) % 1;
      const val = Math.max(85, Math.min(175, Math.round(128 + wave + (noise - 0.5) * 16)));
      ctx.fillStyle = `rgb(${val},${val},${val})`;
      ctx.fillRect(0, y, size, 1);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 6);
  return tex;
}

export function createTurningMaterialSet(): TurningMaterialSet {
  const rawTexture = createTurnedMetalBumpTexture();

  const workpieceMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    metalness: 0.86,
    roughness: 0.28,
    bumpMap: rawTexture,
    bumpScale: 0.14,
    side: THREE.DoubleSide,
    clipShadows: true,
  });

  return {
    workpieceMaterial,
    rawTexture,
    setClippingPlanes(planes: THREE.Plane[]) {
      workpieceMaterial.clippingPlanes = planes;
      workpieceMaterial.needsUpdate = true;
    },
    dispose() {
      rawTexture.dispose();
      workpieceMaterial.dispose();
    },
  };
}
