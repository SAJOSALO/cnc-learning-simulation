import type { MachineProfile } from '../../data/schemas/machine.schema';
import type { CylinderStockSpec } from '../../data/schemas/stock.schema';
import type { TurretSlot } from '../../data/schemas/tooling.schema';
import type { LatheTurretSide, Vec3 } from './frames';
import type { MotionSegment } from '../motion-planner';

export const LATHE_BED_SLANT_DEG = 35;

/**
 * Physical dimensions (mm) of the side-mounted 12-station BMT/VDI turret disc.
 * In turret-local space (active station at -Y, front face toward chuck at -X):
 * - Steel disc spans X ∈ [-22, +22], radius = 82 mm
 * - Radial OD tool tips sit at (-42, -142, 0) (20 mm left of disc front face)
 * - Axial drill/boring sleeves mount at radius 104 mm, projecting left so tip sits at (-90, -104, 0)
 * - Cast-iron turret gearbox sits strictly behind disc rear face: X ∈ [+22, +130]
 */
export const BMT_TURRET_SPEC = {
  discRadiusMm: 82,
  discThicknessMm: 44,
  radialTipRadiusMm: 142,
  radialTipAxialOffsetMm: 42,
  axialSleeveRadiusMm: 104,
  axialTipAxialOffsetMm: 90,
  gearboxLengthMm: 108,
  indexerServoExtensionMm: 46,
} as const;

export function isAxialToolRole(role?: string): boolean {
  return role === 'drilling' || role === 'boring';
}

/**
 * Pure right-handed rotation angle around Three.js X axis (spindle axis Z_iso)
 * composed ON TOP of canonical `isoPointToThree(pt, 'lathe', side)` (preserving det = +1):
 * - `rear`: -55° puts +X_iso at 35° slant above the rear (-Z) horizontal plane (Photo 1).
 * - `front`: -90° puts +X_iso strictly horizontal along front (+Z) at Y = 0.
 */
export function getLatheBedRollRad(side: LatheTurretSide = 'rear'): number {
  return side === 'front' ? -Math.PI / 2 : (-(90 - LATHE_BED_SLANT_DEG) * Math.PI) / 180;
}

/**
 * Rotation around Three.js X axis for the `cuttingPlaneGroup` built in canonical
 * rear coordinates (+Y_local = +X_iso, +Z_local = +Y_iso).
 * Note: Rx(-90°) * Rx(180°) === Rx(+90°) for `front`.
 */
export function getCuttingPlaneGroupRotationX(side: LatheTurretSide = 'rear'): number {
  return side === 'front' ? Math.PI / 2 : (-(90 - LATHE_BED_SLANT_DEG) * Math.PI) / 180;
}

/**
 * Applies the pure right-handed bed-roll rotation Rx(θ) (det = +1) to a point
 * already transformed by `isoPointToThree(pt, 'lathe', side)`.
 */
export function applyLatheBedRoll(pointThree: Vec3, side: LatheTurretSide = 'rear'): Vec3 {
  const a = getLatheBedRollRad(side);
  const c = Math.cos(a);
  const s = Math.sin(a);
  return {
    x: pointThree.x,
    y: pointThree.y * c - pointThree.z * s,
    z: pointThree.y * s + pointThree.z * c,
  };
}

/**
 * Computes the turret disc center in `cuttingPlaneGroup` local (X = Z_iso, Y = X_iso) coordinates
 * so that the active station's cutting tip lands exactly at (tipZMm, tipXRadMm, 0).
 */
export function computeTurretDrumCenter(
  tipXRadMm: number,
  tipZMm: number,
  isAxial: boolean,
): { x: number; y: number } {
  if (isAxial) {
    return {
      x: tipZMm + BMT_TURRET_SPEC.axialTipAxialOffsetMm,
      y: tipXRadMm + BMT_TURRET_SPEC.axialSleeveRadiusMm,
    };
  }
  return {
    x: tipZMm + BMT_TURRET_SPEC.radialTipAxialOffsetMm,
    y: tipXRadMm + BMT_TURRET_SPEC.radialTipRadiusMm,
  };
}

export interface TurretClearanceReport {
  readonly clear: boolean;
  readonly minDiscClearanceMm: number;
  readonly minInactiveStationRadiusMm: number;
  readonly violations: readonly string[];
}

/**
 * Headless mathematical clearance check verifying that at cutting pose (tipXRadMm, tipZMm):
 * 1. The steel BMT disc (R = 82 mm) stays strictly outside the raw bar & chuck envelope.
 * 2. Every inactive populated turret station clears the raw bar (and chuck when axially overlapping).
 */
export function evaluateTurretClearance(
  machine: MachineProfile,
  stock: CylinderStockSpec,
  tipXRadMm: number,
  tipZMm: number,
  activeStation: number,
  slots: readonly TurretSlot[],
): TurretClearanceReport {
  const barR = Math.max(2, stock.diameter / 2);
  const chuckR = Math.max(barR + 28, (machine.chuckOuterDiameterMm ?? 160) / 2);
  const zMax = stock.endAllowance;
  const exposedMinZ = -(stock.length - stock.endAllowance) + stock.clampedLength;
  const activeSlot = slots.find((sl) => sl.station === activeStation);
  const activeIsAxial = isAxialToolRole(activeSlot?.role);
  const drum = computeTurretDrumCenter(tipXRadMm, tipZMm, activeIsAxial);

  const discFrontX = drum.x - BMT_TURRET_SPEC.discThicknessMm / 2;
  const discRearX = drum.x + BMT_TURRET_SPEC.discThicknessMm / 2;
  const overlapsBarX = discFrontX < zMax && discRearX > exposedMinZ;
  const overlapsChuckX = discFrontX < exposedMinZ;
  const discRadialClearanceBar = drum.y - BMT_TURRET_SPEC.discRadiusMm - barR;
  const discRadialClearanceChuck = drum.y - BMT_TURRET_SPEC.discRadiusMm - chuckR;

  const violations: string[] = [];
  if (overlapsBarX && discRadialClearanceBar < 0) {
    violations.push(
      `Disco BMT invade la barra en T${activeStation} (X=${tipXRadMm.toFixed(1)}, Z=${tipZMm.toFixed(1)}, holgura=${discRadialClearanceBar.toFixed(1)} mm).`,
    );
  }
  if (overlapsChuckX && discRadialClearanceChuck < 0) {
    violations.push(
      `Disco BMT invade el plato en T${activeStation} (X=${tipXRadMm.toFixed(1)}, Z=${tipZMm.toFixed(1)}, holgura=${discRadialClearanceChuck.toFixed(1)} mm).`,
    );
  }

  // Indexing rotates active station to -Y (angle = 0)
  const drumRotRad = -(((activeStation - 1) * Math.PI * 2) / 12);
  let minInactiveStationRadiusMm = Number.POSITIVE_INFINITY;

  for (const sl of slots) {
    if (sl.station === activeStation) continue;
    const baseAng = ((sl.station - 1) * Math.PI * 2) / 12;
    const ang = baseAng + drumRotRad;
    const isAxial = isAxialToolRole(sl.role);
    const tipLocalR = isAxial
      ? BMT_TURRET_SPEC.axialSleeveRadiusMm
      : BMT_TURRET_SPEC.radialTipRadiusMm;
    const tipLocalX = isAxial
      ? -BMT_TURRET_SPEC.axialTipAxialOffsetMm
      : -BMT_TURRET_SPEC.radialTipAxialOffsetMm;

    // Station sits at local (tipLocalX, -tipLocalR, 0), rotated around X by ang
    const stY = drum.y - tipLocalR * Math.cos(ang);
    const stZ = -tipLocalR * Math.sin(ang);
    const distFromSpindleAxis = Math.hypot(stY, stZ);
    const worldTipX = drum.x + tipLocalX;

    if (distFromSpindleAxis < minInactiveStationRadiusMm) {
      minInactiveStationRadiusMm = distFromSpindleAxis;
    }

    if (worldTipX < zMax && worldTipX > exposedMinZ && distFromSpindleAxis < barR) {
      violations.push(
        `Estación inactiva T${sl.station} colisiona con la barra (r=${distFromSpindleAxis.toFixed(1)} < ${barR.toFixed(1)} mm).`,
      );
    }
    if (worldTipX <= exposedMinZ && distFromSpindleAxis < chuckR) {
      violations.push(
        `Estación inactiva T${sl.station} colisiona con el plato (r=${distFromSpindleAxis.toFixed(1)} < ${chuckR.toFixed(1)} mm).`,
      );
    }
  }

  return {
    clear: violations.length === 0,
    minDiscClearanceMm: overlapsChuckX
      ? Math.min(discRadialClearanceBar, discRadialClearanceChuck)
      : discRadialClearanceBar,
    minInactiveStationRadiusMm: Number.isFinite(minInactiveStationRadiusMm)
      ? minInactiveStationRadiusMm
      : 999,
    violations,
  };
}

export interface LatheMountGeometry {
  readonly zMin: number;
  readonly zMax: number;
  readonly exposedMinZ: number;
  readonly barRadiusMm: number;
  readonly chuckOuterRadiusMm: number;
  readonly chuckBoreRadiusMm: number;
  readonly chuckBodyLengthMm: number;
  readonly chuckFrontZ: number;
  readonly chuckBackZ: number;
  readonly jawLengthMm: number;
  readonly jawSlotEmbedMm: number;
  readonly jawRadialDepthMm: number;
  readonly jawTangentialWidthMm: number;
  readonly jawInnerRadiusMm: number;
  readonly jawFrontZ: number;
  readonly jawBackZ: number;
  readonly headstockFrontZ: number;
  readonly headstockBackZ: number;
  readonly headstockWidthMm: number;
  readonly spindleBridgeStartZ: number;
  readonly spindleBridgeEndZ: number;
  readonly spindleBridgeLengthMm: number;
  readonly bedMinZ: number;
  readonly bedMaxZ: number;
  readonly railMinZ: number;
  readonly railMaxZ: number;
  readonly bedTopY: number;
  readonly cabinetFloorY: number;
  readonly frontRailZPositions: readonly [number, number];
  readonly chamberBackZ: number;
  readonly chamberRightZ: number;
  readonly chamberTopY: number;
  readonly slantRailYLocal: number;
  readonly tailstockCenterXEngagedZ: number;
  readonly tailstockRetractedZ: number;
  readonly nozzleAnchorZ: number;
}

/**
 * Computes exact, gap-free axial and radial mounting geometry shared between
 * the 3D lathe rig and collision/layout invariants (Three.js rear space: +X = +Z_iso).
 *
 * Guarantees:
 * - `jawInnerRadiusMm === stock.diameter / 2` (0 mm radial air gap)
 * - `jawFrontZ === exposedMinZ` (exact match with latheCollision.ts chuck datum)
 * - `spindleBridgeLengthMm >= 18` (chuck always bolted to headstock spindle nose)
 * - `bedMinZ <= headstockBackZ` (no unsupported headstock overhang)
 * - `chamberBackZ`, `chamberRightZ`, `chamberTopY` strictly enclose the full turret & gearbox stroke
 */
export function computeLatheMountGeometry(
  machine: MachineProfile,
  stock: CylinderStockSpec,
): LatheMountGeometry {
  const zMax = stock.endAllowance;
  const zMin = -(stock.length - stock.endAllowance);
  const exposedMinZ = zMin + stock.clampedLength;
  const barRadiusMm = Math.max(2, stock.diameter / 2);

  const chuckOuterRadiusMm = Math.max(barRadiusMm + 28, (machine.chuckOuterDiameterMm ?? 160) / 2);
  const chuckBoreRadiusMm = Math.max(8, Math.min(chuckOuterRadiusMm * 0.42, Math.max(22, barRadiusMm + 3)));
  const chuckBodyLengthMm = machine.chuckBodyLengthMm ?? 62;

  const jawSlotEmbedMm = 8;
  const jawLengthMm = Math.max(26, Math.min(48, stock.clampedLength + jawSlotEmbedMm + 2));
  const jawFrontZ = exposedMinZ;
  const jawBackZ = jawFrontZ - jawLengthMm;
  const chuckFrontZ = jawBackZ + jawSlotEmbedMm;
  const chuckBackZ = chuckFrontZ - chuckBodyLengthMm;

  const jawRadialDepthMm = Math.max(18, Math.min(40, chuckOuterRadiusMm - barRadiusMm + 2));
  const jawTangentialWidthMm = Math.max(14, Math.min(24, chuckOuterRadiusMm * 0.25));
  const jawInnerRadiusMm = barRadiusMm;

  const headstockWidthMm = 148;
  const headstockFrontZ = Math.min(-186, chuckBackZ - 20);
  const headstockBackZ = headstockFrontZ - headstockWidthMm;
  const spindleBridgeStartZ = headstockFrontZ;
  const spindleBridgeEndZ = chuckBackZ;
  const spindleBridgeLengthMm = spindleBridgeEndZ - spindleBridgeStartZ;

  const chamberRightZ = Math.max(430, zMax + 340);
  const bedMinZ = headstockBackZ - 14;
  const bedMaxZ = chamberRightZ;
  const railMinZ = headstockFrontZ + 12;
  const railMaxZ = bedMaxZ - 16;
  const bedTopY = -92;
  const cabinetFloorY = -360;
  const frontRailZPositions: readonly [number, number] = [18, 64];
  const chamberBackZ = -420;
  const chamberTopY = 332;
  const slantRailYLocal = 368;

  const tailstockCenterXEngagedZ = zMax;
  const tailstockRetractedZ = Math.max(zMax + 150, 175);
  const nozzleAnchorZ = headstockFrontZ;

  return {
    zMin,
    zMax,
    exposedMinZ,
    barRadiusMm,
    chuckOuterRadiusMm,
    chuckBoreRadiusMm,
    chuckBodyLengthMm,
    chuckFrontZ,
    chuckBackZ,
    jawLengthMm,
    jawSlotEmbedMm,
    jawRadialDepthMm,
    jawTangentialWidthMm,
    jawInnerRadiusMm,
    jawFrontZ,
    jawBackZ,
    headstockFrontZ,
    headstockBackZ,
    headstockWidthMm,
    spindleBridgeStartZ,
    spindleBridgeEndZ,
    spindleBridgeLengthMm,
    bedMinZ,
    bedMaxZ,
    railMinZ,
    railMaxZ,
    bedTopY,
    cabinetFloorY,
    frontRailZPositions,
    chamberBackZ,
    chamberRightZ,
    chamberTopY,
    slantRailYLocal,
    tailstockCenterXEngagedZ,
    tailstockRetractedZ,
    nozzleAnchorZ,
  };
}

export interface TurretEnclosureReport {
  readonly inside: boolean;
  readonly minWorldZ: number;
  readonly maxWorldZ: number;
  readonly minWorldX: number;
  readonly maxWorldX: number;
  readonly minWorldY: number;
  readonly maxWorldY: number;
  readonly violations: readonly string[];
}

/**
 * Headless enclosure-bounds check verifying that the BMT turret disc, tool envelope,
 * gearbox, rear indexer servo, and Z-saddle remain strictly inside ALL 6 machined
 * chamber walls with zero X-carriage saddle interference.
 */
export function evaluateTurretEnclosureBounds(
  machine: MachineProfile,
  stock: CylinderStockSpec,
  tipXRadMm: number,
  tipZMm: number,
  isAxial: boolean,
): TurretEnclosureReport {
  const side = machine.turretSide ?? 'rear';
  const mount = computeLatheMountGeometry(machine, stock);
  const drum = computeTurretDrumCenter(tipXRadMm, tipZMm, isAxial);
  const a = getCuttingPlaneGroupRotationX(side);
  const c = Math.cos(a);
  const s = Math.sin(a);

  const minLocalX = drum.x - BMT_TURRET_SPEC.axialTipAxialOffsetMm;
  const maxLocalX =
    drum.x +
    BMT_TURRET_SPEC.discThicknessMm / 2 +
    BMT_TURRET_SPEC.gearboxLengthMm +
    BMT_TURRET_SPEC.indexerServoExtensionMm;

  // Sample extreme corners of gearbox + rear servo + Z-saddle + 12-station circular disc envelope
  const localXs = [minLocalX, maxLocalX];
  const localYs = [drum.y - BMT_TURRET_SPEC.radialTipRadiusMm, mount.slantRailYLocal + 40];
  const localZs = [-72, 72];

  let minWorldZ = Number.POSITIVE_INFINITY;
  let maxWorldZ = Number.NEGATIVE_INFINITY;
  let minWorldY = Number.POSITIVE_INFINITY;
  let maxWorldY = Number.NEGATIVE_INFINITY;

  for (const lx of localXs) {
    void lx;
    for (const ly of localYs) {
      for (const lz of localZs) {
        const wy = ly * c - lz * s;
        const wz = ly * s + lz * c;
        if (wy < minWorldY) minWorldY = wy;
        if (wy > maxWorldY) maxWorldY = wy;
        if (wz < minWorldZ) minWorldZ = wz;
        if (wz > maxWorldZ) maxWorldZ = wz;
      }
    }
  }

  // Also check circular 12-station tool disc extreme around turret center
  const discCenterY = drum.y * c;
  const discCenterZ = drum.y * s;
  const rDisc = BMT_TURRET_SPEC.discRadiusMm;
  minWorldZ = Math.min(minWorldZ, discCenterZ - rDisc);
  maxWorldZ = Math.max(maxWorldZ, discCenterZ + rDisc);
  minWorldY = Math.min(minWorldY, discCenterY - rDisc);
  maxWorldY = Math.max(maxWorldY, discCenterY + rDisc);

  const minWorldX = minLocalX;
  const maxWorldX = maxLocalX;

  const violations: string[] = [];
  if (minWorldX <= mount.headstockFrontZ) {
    violations.push(
      `Torreta/porta invade el mamparo izquierdo (x=${minWorldX.toFixed(1)} <= ${mount.headstockFrontZ}).`,
    );
  }
  if (maxWorldX >= mount.chamberRightZ) {
    violations.push(
      `Caja reductora/servo invade el mamparo derecho (x=${maxWorldX.toFixed(1)} >= ${mount.chamberRightZ}).`,
    );
  }
  if (minWorldZ <= mount.chamberBackZ + 6) {
    violations.push(
      `Torreta/carro invade la pared trasera (z=${minWorldZ.toFixed(1)} <= ${mount.chamberBackZ + 6}).`,
    );
  }
  if (maxWorldZ >= 144) {
    violations.push(
      `Torreta/disco sobresale hacia la puerta frontal (z=${maxWorldZ.toFixed(1)} >= 144).`,
    );
  }
  if (maxWorldY >= mount.chamberTopY) {
    violations.push(
      `Carro/guía sobresale por el techo de la cámara (y=${maxWorldY.toFixed(1)} >= ${mount.chamberTopY}).`,
    );
  }
  if (minWorldY <= -119) {
    violations.push(
      `Torreta/estación inferior toca la bandeja de virutas (y=${minWorldY.toFixed(1)} <= -119).`,
    );
  }
  if (drum.y + 84 >= mount.slantRailYLocal) {
    violations.push(
      `Cabeza de la caja reductora colisiona con el carro Z (y_local=${(drum.y + 84).toFixed(1)} >= ${mount.slantRailYLocal}).`,
    );
  }

  return {
    inside: violations.length === 0,
    minWorldZ,
    maxWorldZ,
    minWorldX,
    maxWorldX,
    minWorldY,
    maxWorldY,
    violations,
  };
}

export type TailstockMode = 'auto' | 'engaged' | 'retracted';

/**
 * Determines whether the retractable tailstock should clear the centerline
 * during drilling, boring, internal threading, or facing near X=0.
 */
export function shouldAutoRetractTailstock(
  stock: CylinderStockSpec,
  activeToolRole?: string,
  activeSegment?: MotionSegment,
): boolean {
  if ((stock.innerDiameter ?? 0) > 0.5) return true;
  if (activeToolRole === 'drilling' || activeToolRole === 'boring') return true;
  if (activeSegment && activeSegment.kind !== 'rapid' && activeSegment.kind !== 'home') {
    const minR = Math.min(activeSegment.startX, activeSegment.endX);
    if (minR <= 4.0 && activeSegment.endZ <= stock.endAllowance + 2) {
      return true;
    }
  }
  return false;
}
