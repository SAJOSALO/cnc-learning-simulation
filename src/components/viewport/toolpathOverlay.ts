import * as THREE from 'three';
import type { CollisionEvent } from '@/engine/collision-detection/latheCollision';
import type { LatheTurretSide } from '@/engine/kinematics/frames';
import { isoPointToThree } from '@/engine/kinematics/isoToThree';
import { applyLatheBedRoll } from '@/engine/kinematics/latheRigDimensions';
import type { MotionSegment } from '@/engine/motion-planner';

export interface ToolpathOverlayHandle {
  readonly group: THREE.Group;
  updatePaths(segments: readonly MotionSegment[], turretSide: LatheTurretSide): void;
  updateCollisions(collisions: readonly CollisionEvent[], turretSide: LatheTurretSide): void;
  setShowPaths(show: boolean): void;
  setShowCollisions(show: boolean): void;
  dispose(): void;
}

export function createToolpathOverlay(): ToolpathOverlayHandle {
  const group = new THREE.Group();
  group.name = 'toolpath-overlay';

  const pathsGroup = new THREE.Group();
  const collisionGroup = new THREE.Group();
  group.add(pathsGroup, collisionGroup);

  const rapidMat = new THREE.LineBasicMaterial({ color: '#f59e0b', transparent: true, opacity: 0.72 });
  const cutMat = new THREE.LineBasicMaterial({ color: '#2563eb', transparent: true, opacity: 0.92 });
  const threadMat = new THREE.LineBasicMaterial({ color: '#059669', transparent: true, opacity: 0.95 });
  const collisionMat = new THREE.MeshBasicMaterial({ color: '#dc2626', transparent: true, opacity: 0.85 });

  const clearGroup = (grp: THREE.Group) => {
    while (grp.children.length > 0) {
      const child = grp.children[0];
      if (child instanceof THREE.LineSegments || child instanceof THREE.Mesh) {
        child.geometry.dispose();
      }
      grp.remove(child);
    }
  };

  const toThree = (xRad: number, z: number, side: LatheTurretSide): [number, number, number] => {
    const rolled = applyLatheBedRoll(isoPointToThree({ x: xRad, y: 0, z }, 'lathe', side), side);
    return [rolled.x, rolled.y, rolled.z];
  };

  return {
    group,
    updatePaths(segments, turretSide) {
      clearGroup(pathsGroup);
      const rapidVerts: number[] = [];
      const cutVerts: number[] = [];
      const threadVerts: number[] = [];

      for (const seg of segments) {
        if (seg.kind === 'dwell' || seg.kind === 'tool-change') continue;
        const pts = seg.pathPoints ?? [
          { x: seg.startX, z: seg.startZ },
          { x: seg.endX, z: seg.endZ },
        ];
        const target =
          seg.kind === 'rapid' || seg.kind === 'home'
            ? rapidVerts
            : seg.kind === 'thread'
              ? threadVerts
              : cutVerts;

        for (let i = 0; i < pts.length - 1; i++) {
          const a = toThree(pts[i].x, pts[i].z, turretSide);
          const b = toThree(pts[i + 1].x, pts[i + 1].z, turretSide);
          target.push(a[0], a[1], a[2], b[0], b[1], b[2]);
        }
      }

      if (rapidVerts.length > 0) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(rapidVerts, 3));
        pathsGroup.add(new THREE.LineSegments(g, rapidMat));
      }
      if (cutVerts.length > 0) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(cutVerts, 3));
        pathsGroup.add(new THREE.LineSegments(g, cutMat));
      }
      if (threadVerts.length > 0) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(threadVerts, 3));
        pathsGroup.add(new THREE.LineSegments(g, threadMat));
      }
    },
    updateCollisions(collisions, turretSide) {
      clearGroup(collisionGroup);
      for (const c of collisions) {
        const [tx, ty, tz] = toThree(c.positionWcs.x, c.positionWcs.z, turretSide);
        const marker = new THREE.Mesh(new THREE.SphereGeometry(c.severity === 'critical' ? 2.6 : 1.9, 14, 14), collisionMat);
        marker.position.set(tx, ty, tz);
        collisionGroup.add(marker);
      }
    },
    setShowPaths(show) {
      pathsGroup.visible = show;
    },
    setShowCollisions(show) {
      collisionGroup.visible = show;
    },
    dispose() {
      clearGroup(pathsGroup);
      clearGroup(collisionGroup);
      rapidMat.dispose();
      cutMat.dispose();
      threadMat.dispose();
      collisionMat.dispose();
    },
  };
}
