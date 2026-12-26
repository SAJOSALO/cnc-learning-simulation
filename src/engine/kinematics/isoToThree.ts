import type { LatheTurretSide, MachineKind, Vec3 } from './frames';
import { fromBasisMat4, invertRigidMat4, transformPoint, type Mat4 } from './mat4';

/**
 * Pure right-handed ISO -> Three.js rotation matrices (det(M) === +1):
 *
 * - Lathe `rear` (default industrial slant-bed):
 *   (x, y, z)_iso -> (z, x, y)_three
 *   Columns (images of ISO basis eX, eY, eZ in Three.js):
 *     eX_iso -> (0, 1, 0)
 *     eY_iso -> (0, 0, 1)
 *     eZ_iso -> (1, 0, 0)
 *
 * - Lathe `front` (VirtLabs comparison mode, 180° rotation about spindle Z_iso):
 *   (x, y, z)_iso -> (z, -x, -y)_three
 *   Columns:
 *     eX_iso -> (0, -1, 0)
 *     eY_iso -> (0, 0, -1)
 *     eZ_iso -> (1, 0, 0)
 *
 * - Milling (3-axis and 5-axis):
 *   (x, y, z)_iso -> (x, z, -y)_three
 *   Columns:
 *     eX_iso -> (1, 0, 0)
 *     eY_iso -> (0, 0, -1)
 *     eZ_iso -> (0, 1, 0)
 */
const LATHE_REAR_ISO_TO_THREE: Mat4 = fromBasisMat4(
  { x: 0, y: 1, z: 0 },
  { x: 0, y: 0, z: 1 },
  { x: 1, y: 0, z: 0 },
);

const LATHE_FRONT_ISO_TO_THREE: Mat4 = fromBasisMat4(
  { x: 0, y: -1, z: 0 },
  { x: 0, y: 0, z: -1 },
  { x: 1, y: 0, z: 0 },
);

const MILL_ISO_TO_THREE: Mat4 = fromBasisMat4(
  { x: 1, y: 0, z: 0 },
  { x: 0, y: 0, z: -1 },
  { x: 0, y: 1, z: 0 },
);

export function isoToThreeMatrix(
  machineKind: MachineKind,
  turretSide: LatheTurretSide = 'rear',
): Mat4 {
  if (machineKind === 'lathe') {
    return turretSide === 'front' ? LATHE_FRONT_ISO_TO_THREE : LATHE_REAR_ISO_TO_THREE;
  }
  return MILL_ISO_TO_THREE;
}

export function threeToIsoMatrix(
  machineKind: MachineKind,
  turretSide: LatheTurretSide = 'rear',
): Mat4 {
  return invertRigidMat4(isoToThreeMatrix(machineKind, turretSide));
}

export function isoPointToThree(
  p: Vec3,
  machineKind: MachineKind,
  turretSide: LatheTurretSide = 'rear',
): Vec3 {
  return transformPoint(isoToThreeMatrix(machineKind, turretSide), p);
}

export function threePointToIso(
  p: Vec3,
  machineKind: MachineKind,
  turretSide: LatheTurretSide = 'rear',
): Vec3 {
  return transformPoint(threeToIsoMatrix(machineKind, turretSide), p);
}
