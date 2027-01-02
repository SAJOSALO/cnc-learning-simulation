import type { MachineProfile } from '../../data/schemas/machine.schema';
import type { BlockStockSpec } from '../../data/schemas/stock.schema';
import type { Vec3 } from './frames';

export const MILL_5X_RIG_SPEC = {
  pivotWorldY: -72,
  platterTopOffsetFromPivot: -22,
  riserViseHeightMm: 44,
  platterRadiusMm: 105,
  trunnionSpanHalfX: 185,
  chamberHalfX: 360,
  chamberBackZ: -310,
  chamberFrontZ: 270,
  chamberBottomY: -225,
  chamberTopY: 370,
  floorY: -362,
  gantryRailY: 285,
} as const;

/** Height in mm from A-axis trunnion pivot to WCS G54 top-center of stock (Z=0). */
export function computeWcsAbovePivotMm(stock: BlockStockSpec): number {
  return (
    MILL_5X_RIG_SPEC.platterTopOffsetFromPivot +
    MILL_5X_RIG_SPEC.riserViseHeightMm +
    stock.height
  );
}

/**
 * Exact unit vector of the vertical MCS spindle axis expressed in WCS ISO coordinates.
 * Satisfies: RotX(aRad) * RotZ(cRad) * u_wcs === (0, 0, 1).
 */
export function computeToolAxisWcs(aRad: number, cRad: number): Vec3 {
  const sinA = Math.sin(aRad);
  return {
    x: Math.sin(cRad) * sinA,
    y: Math.cos(cRad) * sinA,
    z: Math.cos(aRad),
  };
}

/**
 * Transforms a WCS ISO point (xWcs, yWcs, zWcs) mounted on the rotating C-platter / tilting A-cradle
 * into exact Three.js world coordinates so the overhead gantry spindle tracks the TCP accurately.
 */
export function computeTcpWorldPointThree(
  xWcs: number,
  yWcs: number,
  zWcs: number,
  aRad: number,
  cRad: number,
  stock: BlockStockSpec,
): Vec3 {
  // Local coordinates inside cPlatterGroup (MILL_ISO_TO_THREE: x->x, z->y, -y->z)
  const p0x = xWcs;
  const p0y = zWcs + computeWcsAbovePivotMm(stock);
  const p0z = -yWcs;

  // Apply RotY_three(cRad) (corresponds to RotZ_iso(cRad))
  const cosC = Math.cos(cRad);
  const sinC = Math.sin(cRad);
  const x1 = p0x * cosC + p0z * sinC;
  const y1 = p0y;
  const z1 = -p0x * sinC + p0z * cosC;

  // Apply RotX_three(aRad) (corresponds to RotX_iso(aRad))
  const cosA = Math.cos(aRad);
  const sinA = Math.sin(aRad);
  const x2 = x1;
  const y2 = y1 * cosA - z1 * sinA;
  const z2 = y1 * sinA + z1 * cosA;

  return {
    x: x2,
    y: y2 + MILL_5X_RIG_SPEC.pivotWorldY,
    z: z2,
  };
}

export interface Mill5xEnclosureCheck {
  readonly inside: boolean;
  readonly violations: readonly string[];
  readonly tcpWorld: Vec3;
}

export function evaluateMill5xEnclosureBounds(
  machine: MachineProfile,
  stock: BlockStockSpec,
  xWcs: number,
  yWcs: number,
  zWcs: number,
  aRad: number,
  cRad: number,
): Mill5xEnclosureCheck {
  const violations: string[] = [];
  const aLim = machine.axisLimitsRad?.a;
  const cLim = machine.axisLimitsRad?.c;
  if (aLim && (aRad < aLim.min - 1e-4 || aRad > aLim.max + 1e-4)) {
    violations.push(`Eje A fuera de rango (${((aRad * 180) / Math.PI).toFixed(1)}°)`);
  }
  if (cLim && (cRad < cLim.min - 1e-4 || cRad > cLim.max + 1e-4)) {
    violations.push(`Eje C fuera de rango (${((cRad * 180) / Math.PI).toFixed(1)}°)`);
  }

  const tcpWorld = computeTcpWorldPointThree(xWcs, yWcs, zWcs, aRad, cRad, stock);
  if (Math.abs(tcpWorld.x) > MILL_5X_RIG_SPEC.chamberHalfX - 20) {
    violations.push(`TCP X fuera de cámara (${tcpWorld.x.toFixed(1)} mm)`);
  }
  if (tcpWorld.z < MILL_5X_RIG_SPEC.chamberBackZ + 20 || tcpWorld.z > MILL_5X_RIG_SPEC.chamberFrontZ - 20) {
    violations.push(`TCP Z fuera de cámara (${tcpWorld.z.toFixed(1)} mm)`);
  }
  if (tcpWorld.y < MILL_5X_RIG_SPEC.chamberBottomY || tcpWorld.y > MILL_5X_RIG_SPEC.chamberTopY - 20) {
    violations.push(`TCP Y fuera de cámara (${tcpWorld.y.toFixed(1)} mm)`);
  }

  return {
    inside: violations.length === 0,
    violations,
    tcpWorld,
  };
}
