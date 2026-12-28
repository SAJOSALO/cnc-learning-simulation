import * as THREE from 'three';

export interface CoolantStreamHandle {
  readonly group: THREE.Group;
  update(
    dt: number,
    enabled: boolean,
    nozzleTips: readonly [THREE.Vector3, THREE.Vector3],
    targetTip: THREE.Vector3,
    spindleActive: boolean,
  ): void;
  dispose(): void;
}

const SPLASH_COUNT = 36;

/**
 * Dynamic flood-coolant stream system:
 * - Two smooth parabolic streams aimed continuously from the Loc-Line nozzle tips to the active cutting point
 * - Lightweight InstancedMesh mist/splash droplets around the contact zone when M8 is ON
 */
export function createCoolantStreamSystem(): CoolantStreamHandle {
  const group = new THREE.Group();
  group.name = 'coolant-stream-system';
  group.visible = false;

  const streamMat = new THREE.MeshStandardMaterial({
    color: '#60a5fa',
    emissive: '#3b82f6',
    emissiveIntensity: 0.25,
    roughness: 0.15,
    metalness: 0.05,
    transparent: true,
    opacity: 0.52,
    depthWrite: false,
  });

  const dummyGeo = new THREE.TubeGeometry(
    new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 5, 0),
      new THREE.Vector3(10, 0, 0),
    ),
    12,
    1.1,
    8,
    false,
  );
  const streamA = new THREE.Mesh(dummyGeo.clone(), streamMat);
  const streamB = new THREE.Mesh(dummyGeo, streamMat);
  group.add(streamA, streamB);

  // Instanced splash droplets
  const dropGeo = new THREE.SphereGeometry(0.85, 6, 6);
  const dropMat = new THREE.MeshBasicMaterial({
    color: '#bae6fd',
    transparent: true,
    opacity: 0.58,
    depthWrite: false,
  });
  const splashMesh = new THREE.InstancedMesh(dropGeo, dropMat, SPLASH_COUNT);
  splashMesh.frustumCulled = false;
  group.add(splashMesh);

  const dropPos = Array.from({ length: SPLASH_COUNT }, () => new THREE.Vector3());
  const dropVel = Array.from({ length: SPLASH_COUNT }, () => new THREE.Vector3());
  const dropAge = new Float32Array(SPLASH_COUNT);
  const dropLife = new Float32Array(SPLASH_COUNT);
  const dummy = new THREE.Object3D();

  const respawnDrop = (i: number, targetTip: THREE.Vector3, spindleActive: boolean) => {
    dropPos[i].copy(targetTip);
    const spread = spindleActive ? 38 : 18;
    dropVel[i].set(
      (Math.random() - 0.5) * spread,
      Math.random() * (spindleActive ? 45 : 14) + 6,
      (Math.random() - 0.5) * spread,
    );
    dropAge[i] = 0;
    dropLife[i] = 0.22 + Math.random() * 0.28;
  };

  let lastRebuildKey = '';
  const rebuildStream = (mesh: THREE.Mesh, origin: THREE.Vector3, tip: THREE.Vector3) => {
    const mid = origin.clone().lerp(tip, 0.45);
    mid.y += Math.max(8, origin.distanceTo(tip) * 0.14);
    const curve = new THREE.QuadraticBezierCurve3(origin.clone(), mid, tip.clone());
    const nextGeo = new THREE.TubeGeometry(curve, 14, 1.05, 8, false);
    mesh.geometry.dispose();
    mesh.geometry = nextGeo;
  };

  let initialized = false;

  return {
    group,
    update(dt, enabled, nozzleTips, targetTip, spindleActive) {
      group.visible = enabled;
      if (!enabled) return;

      const key = `${Math.round(targetTip.x)}:${Math.round(targetTip.y)}:${Math.round(targetTip.z)}`;
      if (key !== lastRebuildKey) {
        lastRebuildKey = key;
        rebuildStream(streamA, nozzleTips[0], targetTip);
        rebuildStream(streamB, nozzleTips[1], targetTip);
      }

      if (!initialized) {
        initialized = true;
        for (let i = 0; i < SPLASH_COUNT; i++) {
          respawnDrop(i, targetTip, spindleActive);
          dropAge[i] = Math.random() * dropLife[i];
        }
      }

      for (let i = 0; i < SPLASH_COUNT; i++) {
        dropAge[i] += dt;
        if (dropAge[i] >= dropLife[i]) {
          respawnDrop(i, targetTip, spindleActive);
        } else {
          dropVel[i].y -= 180 * dt;
          dropPos[i].addScaledVector(dropVel[i], dt);
        }
        const t = dropAge[i] / dropLife[i];
        const sc = Math.max(0.01, (1 - t) * 1.15);
        dummy.position.copy(dropPos[i]);
        dummy.scale.setScalar(sc);
        dummy.updateMatrix();
        splashMesh.setMatrixAt(i, dummy.matrix);
      }
      splashMesh.instanceMatrix.needsUpdate = true;
    },
    dispose() {
      streamA.geometry.dispose();
      streamB.geometry.dispose();
      streamMat.dispose();
      dropGeo.dispose();
      dropMat.dispose();
    },
  };
}
