import * as THREE from 'three';

export type RenderQualityPreset = 'performance' | 'balanced' | 'studio';

export interface QualityConfig {
  readonly maxDpr: number;
  readonly shadows: boolean;
  readonly shadowMapSize: number;
  readonly radialSegments: number;
  readonly maxChips: number;
}

export const QUALITY_CONFIGS: Record<RenderQualityPreset, QualityConfig> = {
  performance: { maxDpr: 1.25, shadows: true, shadowMapSize: 1024, radialSegments: 64, maxChips: 200 },
  balanced: { maxDpr: 1.75, shadows: true, shadowMapSize: 2048, radialSegments: 96, maxChips: 380 },
  studio: { maxDpr: 2.0, shadows: true, shadowMapSize: 2048, radialSegments: 128, maxChips: 600 },
};

export interface StudioEnvironmentHandle {
  readonly envTexture: THREE.Texture;
  readonly keyLight: THREE.DirectionalLight;
  readonly fillLight: THREE.DirectionalLight;
  readonly rimLight: THREE.DirectionalLight;
  readonly hemiLight: THREE.HemisphereLight;
  applyQuality(renderer: THREE.WebGLRenderer, preset: RenderQualityPreset): void;
  dispose(): void;
}

/**
 * Builds a high-contrast procedural Industrial Studio HDR scene for PMREM reflections:
 * dark charcoal floor/walls contrasted with bright emissive overhead softboxes,
 * warm key panel, cool rim strip, and narrow accent bars so chrome, carbide, steel,
 * and gold TiN inserts show crisp dark/bright metallic streaks.
 */
function buildIndustrialHdrEnvScene(): {
  scene: THREE.Scene;
  disposeTemp: () => void;
} {
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color('#181f2b');
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];

  const track = <T extends THREE.BufferGeometry>(g: T): T => {
    geos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    mats.push(m);
    return m;
  };

  // Enclosed dark studio room providing rich dark reflection contrast for shiny steel
  const roomGeo = track(new THREE.BoxGeometry(26, 14, 26));
  const floorMat = trackMat(new THREE.MeshBasicMaterial({ color: '#1e2633', side: THREE.BackSide }));
  const ceilingMat = trackMat(new THREE.MeshBasicMaterial({ color: '#354357', side: THREE.BackSide }));
  const wallMat = trackMat(new THREE.MeshBasicMaterial({ color: '#2c3748', side: THREE.BackSide }));
  const room = new THREE.Mesh(roomGeo, [wallMat, wallMat, ceilingMat, floorMat, wallMat, wallMat]);
  room.position.y = 2;
  envScene.add(room);

  // Subtle mid-tone horizon band wrapping lower walls to lift curved cylinders
  const bandGeo = track(new THREE.CylinderGeometry(12.2, 12.2, 2.2, 32, 1, true));
  const bandMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color('#4c5c72').multiplyScalar(1.4),
      side: THREE.BackSide,
    }),
  );
  const horizonBand = new THREE.Mesh(bandGeo, bandMat);
  horizonBand.position.y = 1.2;
  envScene.add(horizonBand);

  const addPanel = (
    w: number,
    h: number,
    pos: [number, number, number],
    lookAt: [number, number, number],
    colorHex: string,
    intensity: number,
  ) => {
    const g = track(new THREE.PlaneGeometry(w, h));
    const c = new THREE.Color(colorHex).multiplyScalar(intensity);
    const m = trackMat(new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide }));
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.lookAt(lookAt[0], lookAt[1], lookAt[2]);
    envScene.add(mesh);
  };

  // Overhead bright softbox light banks (strong metallic specular streaks)
  addPanel(10, 3.2, [0, 8.6, -2.5], [0, 0, 0], '#ffffff', 6.5);
  addPanel(10, 2.6, [0, 8.6, 3.8], [0, 0, 0], '#f8fafc', 5.8);

  // Warm-white key panel (front-right)
  addPanel(6.5, 5.2, [9.5, 4.8, 7.5], [0, 0, 0], '#fff8eb', 5.0);

  // Cool rim strip (rear-left)
  addPanel(9.0, 2.2, [-4.5, 5.6, -10.5], [0, 0, 0], '#bae6fd', 4.5);

  // Narrow crisp side accent light bars for lathe shafts & helical drill flutes
  addPanel(1.3, 9.0, [-11.5, 3.2, 4.2], [0, 1, 0], '#e2eeff', 5.5);
  addPanel(1.2, 8.5, [11.5, 3.6, -3.8], [0, 1, 0], '#ffffff', 5.2);
  addPanel(6.0, 0.9, [0, 2.0, 11.8], [0, 0, 0], '#ffffff', 4.2);

  return {
    scene: envScene,
    disposeTemp() {
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
    },
  };
}

export function setupStudioEnvironment(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  preset: RenderQualityPreset = 'studio',
): StudioEnvironmentHandle {
  // Neutral studio backdrop with ZERO fog at any camera distance
  scene.background = new THREE.Color('#e4e9f0');
  scene.fog = null;

  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.localClippingEnabled = true;

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const hdrEnv = buildIndustrialHdrEnvScene();
  // 0.0 blur preserves razor-sharp light-strip reflections across shiny steel, carbide & chrome
  const envTarget = pmrem.fromScene(hdrEnv.scene, 0.0);
  scene.environment = envTarget.texture;
  hdrEnv.disposeTemp();
  pmrem.dispose();

  const hemiLight = new THREE.HemisphereLight('#f8fafc', '#2d3748', 0.55);
  hemiLight.position.set(0, 480, 0);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight('#fffaf2', 2.4);
  keyLight.position.set(280, 440, 360);
  keyLight.castShadow = true;
  keyLight.shadow.bias = -0.0005;
  keyLight.shadow.normalBias = 0.6;
  keyLight.shadow.camera.near = 60;
  keyLight.shadow.camera.far = 1600;
  const d = 420;
  keyLight.shadow.camera.left = -d;
  keyLight.shadow.camera.right = d;
  keyLight.shadow.camera.top = d;
  keyLight.shadow.camera.bottom = -d;
  scene.add(keyLight);

  const fillLight = new THREE.DirectionalLight('#cfe4ff', 0.95);
  fillLight.position.set(-340, 190, 320);
  scene.add(fillLight);

  const rimLight = new THREE.DirectionalLight('#ffffff', 1.35);
  rimLight.position.set(-150, 240, -340);
  scene.add(rimLight);

  const applyQuality = (r: THREE.WebGLRenderer, q: RenderQualityPreset): void => {
    const cfg = QUALITY_CONFIGS[q];
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, cfg.maxDpr));
    r.shadowMap.enabled = cfg.shadows;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    keyLight.castShadow = cfg.shadows;
    if (keyLight.shadow.mapSize.x !== cfg.shadowMapSize) {
      keyLight.shadow.mapSize.set(cfg.shadowMapSize, cfg.shadowMapSize);
      keyLight.shadow.map?.dispose();
      keyLight.shadow.map = null;
    }
  };

  applyQuality(renderer, preset);

  return {
    envTexture: envTarget.texture,
    keyLight,
    fillLight,
    rimLight,
    hemiLight,
    applyQuality,
    dispose() {
      scene.environment = null;
      envTarget.dispose();
    },
  };
}
