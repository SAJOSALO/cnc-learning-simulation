import * as THREE from 'three';
import { getCuttingPlaneGroupRotationX } from '@/engine/kinematics/latheRigDimensions';
import type { ChipVisualParams } from '@/engine/material-removal/chipModel';

export interface ChipParticleSystemHandle {
  readonly group: THREE.Group;
  setCapacity(maxChips: number): void;
  update(
    dt: number,
    params: ChipVisualParams,
    tipWorld: THREE.Vector3,
    turretSide: 'rear' | 'front',
    trayY: number,
    visible: boolean,
    machineKind?: 'lathe' | 'mill-3-axis' | 'mill-5-axis',
  ): void;
  reset(): void;
  dispose(): void;
}

interface ChipInstance {
  active: boolean;
  isShort: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rot: THREE.Euler;
  angVel: THREE.Vector3;
  age: number;
  maxAge: number;
  baseScale: number;
  bounced: boolean;
}

/** Builds a curled helical ribbon geometry for ductile chips (ISO P / M / N). */
function createCurledRibbonGeometry(): THREE.BufferGeometry {
  const pts: THREE.Vector3[] = [];
  const segs = 14;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const ang = t * Math.PI * 3.1;
    const rad = 1.6 + t * 0.4;
    pts.push(new THREE.Vector3(Math.cos(ang) * rad, t * 4.2, Math.sin(ang) * rad));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  const geo = new THREE.TubeGeometry(curve, 14, 0.42, 5, false);
  geo.center();
  return geo;
}

/** Builds a short broken C-arc geometry for brittle chips (ISO K / H). */
function createShortArcGeometry(): THREE.BufferGeometry {
  const pts: THREE.Vector3[] = [];
  const segs = 8;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const ang = -0.9 + t * 1.85;
    pts.push(new THREE.Vector3(Math.cos(ang) * 2.0, Math.sin(ang) * 2.0, 0));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  const geo = new THREE.TubeGeometry(curve, 8, 0.55, 5, false);
  geo.center();
  return geo;
}

const HARD_CAP = 640;

/**
 * Dual InstancedMesh chip/swarf particle system driven directly by real cutting analytics
 * (MRR, f, ap, Vc, ISO material group). No allocations happen inside the per-frame tick.
 */
export function createChipParticleSystem(initialCapacity = 380): ChipParticleSystemHandle {
  const group = new THREE.Group();
  group.name = 'chip-particle-system';

  const curlGeo = createCurledRibbonGeometry();
  const shortGeo = createShortArcGeometry();

  const curlMat = new THREE.MeshPhysicalMaterial({
    color: '#e2e8f0',
    roughness: 0.14,
    metalness: 0.96,
    clearcoat: 0.18,
    envMapIntensity: 1.5,
  });
  const shortMat = new THREE.MeshPhysicalMaterial({
    color: '#cbd5e1',
    roughness: 0.16,
    metalness: 0.95,
    clearcoat: 0.12,
    envMapIntensity: 1.45,
  });

  const curlMesh = new THREE.InstancedMesh(curlGeo, curlMat, HARD_CAP);
  const shortMesh = new THREE.InstancedMesh(shortGeo, shortMat, HARD_CAP);
  curlMesh.count = 0;
  shortMesh.count = 0;
  curlMesh.frustumCulled = false;
  shortMesh.frustumCulled = false;
  curlMesh.castShadow = false;
  shortMesh.castShadow = false;
  group.add(curlMesh, shortMesh);

  let capacity = Math.max(40, Math.min(HARD_CAP, initialCapacity));
  let emitAccumulator = 0;
  let cursor = 0;

  const pool: ChipInstance[] = Array.from({ length: HARD_CAP }, () => ({
    active: false,
    isShort: false,
    pos: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    rot: new THREE.Euler(),
    angVel: new THREE.Vector3(),
    age: 0,
    maxAge: 2.2,
    baseScale: 1,
    bounced: false,
  }));

  const dummy = new THREE.Object3D();
  const tmpColor = new THREE.Color();
  const oxideColor = new THREE.Color('#c26d27');

  const spawnChip = (
    params: ChipVisualParams,
    tip: THREE.Vector3,
    side: 'rear' | 'front',
    machineKind: 'lathe' | 'mill-3-axis' | 'mill-5-axis' = 'lathe',
  ) => {
    const slot = pool[cursor];
    cursor = (cursor + 1) % capacity;

    slot.active = true;
    slot.isShort = params.shape === 'short-arc';
    slot.pos.set(
      tip.x + (Math.random() - 0.5) * (machineKind === 'lathe' ? 1.4 : 4.0),
      tip.y + (Math.random() - 0.5) * 1.4,
      tip.z + (Math.random() - 0.5) * (machineKind === 'lathe' ? 1.4 : 4.0),
    );

    const speed = params.initialSpeedMmS * (0.7 + Math.random() * 0.55);
    if (machineKind !== 'lathe') {
      const ang = Math.random() * Math.PI * 2;
      const radial = (0.45 + Math.random() * 0.55) * speed;
      slot.vel.set(Math.cos(ang) * radial, (0.35 + Math.random() * 0.45) * speed, Math.sin(ang) * radial);
    } else {
      const rollRad = getCuttingPlaneGroupRotationX(side);
      const cosR = Math.cos(rollRad);
      const sinR = Math.sin(rollRad);
      const vx = (0.32 + Math.random() * 0.45) * speed;
      const vyLocal = (0.12 + Math.random() * 0.36) * speed;
      const vzLocal = (0.32 + Math.random() * 0.48) * speed;
      slot.vel.set(
        vx,
        vyLocal * cosR - vzLocal * sinR,
        vyLocal * sinR + vzLocal * cosR,
      );
    }

    slot.rot.set(Math.random() * Math.PI, Math.random() * Math.PI, Math.random() * Math.PI);
    slot.angVel.set(
      (Math.random() - 0.5) * 16,
      (Math.random() - 0.5) * 16,
      (Math.random() - 0.5) * 16,
    );
    slot.age = 0;
    slot.maxAge = slot.isShort ? 1.6 + Math.random() * 1.2 : 2.1 + Math.random() * 1.5;
    slot.baseScale = params.sizeScale * (0.8 + Math.random() * 0.42);
    slot.bounced = false;

    tmpColor.set(params.colorHex);
    if (params.heatTintFactor > 0.02) {
      tmpColor.lerp(oxideColor, params.heatTintFactor * 0.62);
    }
    // Slight brightness jitter for individual chip contrast
    tmpColor.multiplyScalar(0.84 + Math.random() * 0.28);
  };

  return {
    group,
    setCapacity(maxChips: number) {
      capacity = Math.max(40, Math.min(HARD_CAP, maxChips));
      if (cursor >= capacity) cursor = 0;
    },
    reset() {
      for (let i = 0; i < HARD_CAP; i++) {
        pool[i].active = false;
      }
      emitAccumulator = 0;
      curlMesh.count = 0;
      shortMesh.count = 0;
    },
    update(dt, params, tipWorld, turretSide, trayY, visible, machineKind = 'lathe') {
      group.visible = visible;
      if (!visible) return;

      if (params.active) {
        emitAccumulator += params.emitRatePerSec * dt;
        const maxPerFrame = 8;
        let emitted = 0;
        while (emitAccumulator >= 1 && emitted < maxPerFrame) {
          emitAccumulator -= 1;
          spawnChip(params, tipWorld, turretSide, machineKind);
          emitted++;
        }
        if (emitAccumulator > 4) emitAccumulator = 0;
      } else {
        emitAccumulator = 0;
      }

      let curlIdx = 0;
      let shortIdx = 0;
      const gravity = -560; // visual mm/s^2 tuned for crisp readability

      for (let i = 0; i < HARD_CAP; i++) {
        const c = pool[i];
        if (!c.active) continue;

        c.age += dt;
        if (c.age >= c.maxAge) {
          c.active = false;
          continue;
        }

        // Integrate ballistic flight with subtle aerodynamic drag
        c.vel.y += gravity * dt;
        c.vel.multiplyScalar(1 - Math.min(0.18, dt * 0.65));
        c.pos.addScaledVector(c.vel, dt);

        // Bounce & settle lightly on chip tray/bed surface
        const floorY = trayY + 1.5;
        if (c.pos.y <= floorY) {
          c.pos.y = floorY;
          if (!c.bounced) {
            c.bounced = true;
            c.vel.y = Math.abs(c.vel.y) * 0.24;
            c.vel.x *= 0.42;
            c.vel.z *= 0.42;
            c.angVel.multiplyScalar(0.35);
          } else {
            c.vel.set(0, 0, 0);
            c.angVel.set(0, 0, 0);
          }
        }

        c.rot.x += c.angVel.x * dt;
        c.rot.y += c.angVel.y * dt;
        c.rot.z += c.angVel.z * dt;

        // Smooth fade-out shrink during final 25% of lifetime
        const lifeT = c.age / c.maxAge;
        const fade = lifeT > 0.75 ? Math.max(0.01, (1 - lifeT) / 0.25) : 1;

        dummy.position.copy(c.pos);
        dummy.rotation.copy(c.rot);
        dummy.scale.setScalar(c.baseScale * fade);
        dummy.updateMatrix();

        tmpColor.set(params.colorHex);
        if (params.heatTintFactor > 0.02) {
          tmpColor.lerp(oxideColor, params.heatTintFactor * 0.58 * (1 - lifeT * 0.7));
        }

        if (c.isShort) {
          shortMesh.setMatrixAt(shortIdx, dummy.matrix);
          shortMesh.setColorAt(shortIdx, tmpColor);
          shortIdx++;
        } else {
          curlMesh.setMatrixAt(curlIdx, dummy.matrix);
          curlMesh.setColorAt(curlIdx, tmpColor);
          curlIdx++;
        }
      }

      curlMesh.count = curlIdx;
      shortMesh.count = shortIdx;
      if (curlIdx > 0) {
        curlMesh.instanceMatrix.needsUpdate = true;
        if (curlMesh.instanceColor) curlMesh.instanceColor.needsUpdate = true;
      }
      if (shortIdx > 0) {
        shortMesh.instanceMatrix.needsUpdate = true;
        if (shortMesh.instanceColor) shortMesh.instanceColor.needsUpdate = true;
      }
    },
    dispose() {
      curlGeo.dispose();
      shortGeo.dispose();
      curlMat.dispose();
      shortMat.dispose();
    },
  };
}
