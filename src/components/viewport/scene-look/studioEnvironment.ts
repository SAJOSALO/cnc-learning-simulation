import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

export type RenderQualityPreset = 'performance' | 'balanced' | 'studio';

export interface QualityConfig {
  readonly maxDpr: number;
  readonly shadows: boolean;
  readonly shadowMapSize: number;
  readonly radialSegments: number;
  readonly maxChips: number;
}

export const QUALITY_CONFIGS: Record<RenderQualityPreset, QualityConfig> = {
  performance: { maxDpr: 1, shadows: false, shadowMapSize: 512, radialSegments: 48, maxChips: 120 },
  balanced: { maxDpr: 1.5, shadows: true, shadowMapSize: 1024, radialSegments: 72, maxChips: 280 },
  studio: { maxDpr: 2, shadows: true, shadowMapSize: 2048, radialSegments: 96, maxChips: 450 },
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

export function setupStudioEnvironment(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  preset: RenderQualityPreset = 'balanced',
): StudioEnvironmentHandle {
  scene.background = new THREE.Color('#f4f6f9');
  scene.fog = new THREE.Fog('#f4f6f9', 1200, 3200);

  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.localClippingEnabled = true;

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const roomEnv = new RoomEnvironment();
  const envTarget = pmrem.fromScene(roomEnv, 0.035);
  scene.environment = envTarget.texture;
  roomEnv.dispose();
  pmrem.dispose();

  const hemiLight = new THREE.HemisphereLight('#ffffff', '#cbd5e1', 0.8);
  hemiLight.position.set(0, 480, 0);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight('#fffaf0', 1.9);
  keyLight.position.set(280, 420, 360);
  keyLight.castShadow = true;
  keyLight.shadow.bias = -0.00035;
  keyLight.shadow.normalBias = 0.04;
  keyLight.shadow.camera.near = 60;
  keyLight.shadow.camera.far = 1600;
  const d = 560;
  keyLight.shadow.camera.left = -d;
  keyLight.shadow.camera.right = d;
  keyLight.shadow.camera.top = d;
  keyLight.shadow.camera.bottom = -d;
  scene.add(keyLight);

  const fillLight = new THREE.DirectionalLight('#dbeafe', 0.85);
  fillLight.position.set(-340, 180, 320);
  scene.add(fillLight);

  const rimLight = new THREE.DirectionalLight('#f8fafc', 1.0);
  rimLight.position.set(-140, 220, -340);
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
