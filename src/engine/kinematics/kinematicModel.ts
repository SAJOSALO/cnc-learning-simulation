import {
  addVec3,
  subVec3,
  type LatheTurretSide,
  type MachineAxesPose,
  type MachineKind,
  type Vec3,
  type XProgrammingMode,
  ZERO_VEC3,
} from './frames';
import {
  invertRigidMat4,
  multiplyMat4,
  rotationXMat4,
  rotationZMat4,
  transformPoint,
  translationMat4,
  type Mat4,
} from './mat4';

export interface KinematicEvaluation {
  /** Transform from Tool Coordinate System (TCS) tip to MCS */
  readonly toolToMcs: Mat4;
  /** Transform from Workpiece Coordinate System (WCS) to MCS (includes rotary table A/C on 5-axis) */
  readonly workpieceToMcs: Mat4;
  /** Relative transform of TCS tip expressed in WCS */
  readonly toolInWcs: Mat4;
  /** Convenience tip position in WCS */
  readonly tipInWcs: Vec3;
  /** Convenience tip position in MCS */
  readonly tipInMcs: Vec3;
}

export interface KinematicModel {
  readonly machineKind: MachineKind;
  readonly turretSide?: LatheTurretSide;
  evaluate(pose: MachineAxesPose, wcsOffset: Vec3, toolOffset?: Vec3): KinematicEvaluation;
}

export function wcsToMcs(pointWcs: Vec3, wcsOffset: Vec3): Vec3 {
  return addVec3(pointWcs, wcsOffset);
}

export function mcsToWcs(pointMcs: Vec3, wcsOffset: Vec3): Vec3 {
  return subVec3(pointMcs, wcsOffset);
}

export function latheProgramXToRadius(xProgrammed: number, mode: XProgrammingMode): number {
  return mode === 'diameter' ? xProgrammed / 2 : xProgrammed;
}

export function radiusToLatheProgramX(radius: number, mode: XProgrammingMode): number {
  return mode === 'diameter' ? radius * 2 : radius;
}

/**
 * Signed cross-product helper for G18 (Z-X plane) circular interpolation.
 * In right-handed ISO (+Z horizontal, +X radial):
 * - Rear turret (`+X` away/up from operator): looking from +Y_iso toward origin,
 *   from +Z to +X is CCW (G3) and +X to +Z is CW (G2).
 * - Front turret (`turretSide === 'front'`): operator stands on opposite side (+X down),
 *   so visual CW/CCW in the G18 plane flips relative to rear turret.
 */
export function g18ArcSenseSign(
  command: 'G2' | 'G3',
  turretSide: LatheTurretSide = 'rear',
): 1 | -1 {
  // Standard math angle in (Z, X) plane where angle = atan2(X - cX, Z - cZ):
  // Rear turret (looking down +Y_iso, where Z_iso x X_iso = +Y_iso):
  //   increasing angle (+Z -> +X) is CCW (G3 -> +1), decreasing angle is CW (G2 -> -1).
  // Front turret (flipped 180° around Z_iso): CW/CCW reverses for operator perspective.
  const baseSign: 1 | -1 = command === 'G3' ? 1 : -1;
  return turretSide === 'rear' ? baseSign : (baseSign === 1 ? -1 : 1);
}

export function createLatheKinematicModel(
  turretSide: LatheTurretSide = 'rear',
): KinematicModel {
  return {
    machineKind: 'lathe',
    turretSide,
    evaluate(pose, wcsOffset, toolOffset = ZERO_VEC3): KinematicEvaluation {
      const toolToMcs = translationMat4(
        pose.x - toolOffset.x,
        pose.y - toolOffset.y,
        pose.z - toolOffset.z,
      );
      const workpieceToMcs = translationMat4(wcsOffset.x, wcsOffset.y, wcsOffset.z);
      const toolInWcs = multiplyMat4(invertRigidMat4(workpieceToMcs), toolToMcs);
      return {
        toolToMcs,
        workpieceToMcs,
        toolInWcs,
        tipInMcs: transformPoint(toolToMcs, ZERO_VEC3),
        tipInWcs: transformPoint(toolInWcs, ZERO_VEC3),
      };
    },
  };
}

export function createMill3AxisKinematicModel(): KinematicModel {
  return {
    machineKind: 'mill-3-axis',
    evaluate(pose, wcsOffset, toolOffset = ZERO_VEC3): KinematicEvaluation {
      const toolToMcs = translationMat4(
        pose.x - toolOffset.x,
        pose.y - toolOffset.y,
        pose.z - toolOffset.z,
      );
      const workpieceToMcs = translationMat4(wcsOffset.x, wcsOffset.y, wcsOffset.z);
      const toolInWcs = multiplyMat4(invertRigidMat4(workpieceToMcs), toolToMcs);
      return {
        toolToMcs,
        workpieceToMcs,
        toolInWcs,
        tipInMcs: transformPoint(toolToMcs, ZERO_VEC3),
        tipInWcs: transformPoint(toolInWcs, ZERO_VEC3),
      };
    },
  };
}

/**
 * 5-axis trunnion A/C kinematic chain (Boothroyd Fig. 1.2a/b — ISO 841):
 * - Tool translates along X, Y, Z in MCS.
 * - Workpiece rides on rotary table: Base -> Translation(wcsOffset) -> RotA(a) -> RotC(c).
 * Note: positive table motions are applied directly to workpieceToMcs so
 * toolInWcs = invertRigid(workpieceToMcs) * toolToMcs yields exact TCP coordinates.
 */
export function createMill5AxisTrunnionModel(): KinematicModel {
  return {
    machineKind: 'mill-5-axis',
    evaluate(pose, wcsOffset, toolOffset = ZERO_VEC3): KinematicEvaluation {
      const toolToMcs = translationMat4(
        pose.x - toolOffset.x,
        pose.y - toolOffset.y,
        pose.z - toolOffset.z,
      );
      const trunnionRot = multiplyMat4(rotationXMat4(pose.a), rotationZMat4(pose.c));
      const workpieceToMcs = multiplyMat4(
        translationMat4(wcsOffset.x, wcsOffset.y, wcsOffset.z),
        trunnionRot,
      );
      const toolInWcs = multiplyMat4(invertRigidMat4(workpieceToMcs), toolToMcs);
      return {
        toolToMcs,
        workpieceToMcs,
        toolInWcs,
        tipInMcs: transformPoint(toolToMcs, ZERO_VEC3),
        tipInWcs: transformPoint(toolInWcs, ZERO_VEC3),
      };
    },
  };
}

export function createKinematicModel(
  machineKind: MachineKind,
  turretSide: LatheTurretSide = 'rear',
): KinematicModel {
  switch (machineKind) {
    case 'lathe':
      return createLatheKinematicModel(turretSide);
    case 'mill-3-axis':
      return createMill3AxisKinematicModel();
    case 'mill-5-axis':
      return createMill5AxisTrunnionModel();
  }
}
