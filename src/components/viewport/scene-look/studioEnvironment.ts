import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

export type RenderQualityPreset = 'performance' | 'balanced' | 'studio';

export interface QualityConfig {
  readonly maxDpr: number;
  readonly shadows: boolean;
  readonly shadowMapSize: number;
  readonly radialSegments: number;
}

export const QUALITY_CONFIGS: Record<RenderQualityPreset, QualityConfig> = {
  performance: { maxDpr: 1, shadows: false, shadowMapSize: 512, radialSegments: 48 },
  balanced: { maxDpr: 1.5, shadows: true, shadowMapSize: 1024, radialSegments: 72 },
  studio: { maxDpr: 2, shadows: true, shadowMapSize: 2048, radialSegments: 96 },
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
  scene.fog = new THREE.Fog('#f4f6f9', 550, 1400);

  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.04;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.localClippingEnabled = true;

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const roomEnv = new RoomEnvironment();
  const envTarget = pmrem.fromScene(roomEnv, 0.04);
  scene.environment = envTarget.texture;
  roomEnv.dispose();
  pmrem.dispose();

  const hemiLight = new THREE.HemisphereLight('#ffffff', '#cbd5e1', 0.85);
  hemiLight.position.set(0, 260, 0);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight('#ffffff', 1.65);
  keyLight.position.set(140, 220, 160);
  keyLight.castShadow = true;
  keyLight.shadow.bias = -0.0004;
  keyLight.shadow.normalBias = 0.04;
  keyLight.shadow.camera.near = 20;
  keyLight.shadow.camera.far = 700;
  const d = 220;
  keyLight.shadow.camera.left = -d;
  keyLight.shadow.camera.right = d;
  keyLight.shadow.camera.top = d;
  keyLight.shadow.camera.bottom = -d;
  scene.add(keyLight);

  const fillLight = new THREE.DirectionalLight('#dbeafe', 0.7);
  fillLight.position.set(-180, 90, 140);
  scene.add(fillLight);

  const rimLight = new THREE.DirectionalLight('#f8fafc', 0.6);
  rimLight.position.set(-90, 140, -190);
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
