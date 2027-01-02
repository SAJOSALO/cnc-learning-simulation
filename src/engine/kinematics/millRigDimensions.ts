import type { MachineProfile } from '../../data/schemas/machine.schema';
import type { BlockStockSpec } from '../../data/schemas/stock.schema';

export const MILL_3X_RIG_SPEC = {
  tableWidthMm: 360,
  tableDepthMm: 200,
  tableThicknessMm: 26,
  viseParallelHeightMm: 22,
  viseBaseHeightMm: 38,
  jawHeightMm: 36,
  chamberHalfX: 335,
  chamberBackZ: -290,
  chamberFrontZ: 250,
  chamberBottomY: -215,
  chamberTopY: 355,
  floorY: -362,
  columnFrontZ: -140,
  columnBackZ: -280,
  smtcCenterX: -215,
  smtcCenterY: 185,
  smtcCenterZ: -85,
  smtcRadiusMm: 74,
} as const;

export interface Mill3xMountGeometry {
  readonly stockWidthMm: number;
  readonly stockDepthMm: number;
  readonly stockHeightMm: number;
  /** Y_three of bottom face of stock (= -stock.height in WCS G54 top-center Z=0) */
  readonly stockBottomY: number;
  /** Y_three of top surface of vise parallels supporting the stock */
  readonly parallelTopY: number;
  /** Y_three of vise base top surface */
  readonly viseBaseTopY: number;
  /** Y_three of T-slot table top surface */
  readonly tableTopY: number;
  /** Y_three of table bottom surface */
  readonly tableBottomY: number;
}

export function computeMill3xMountGeometry(
  _machine: MachineProfile,
  stock: BlockStockSpec,
): Mill3xMountGeometry {
  const stockBottomY = -stock.height;
  const parallelTopY = stockBottomY;
  const viseBaseTopY = parallelTopY - MILL_3X_RIG_SPEC.viseParallelHeightMm;
  const tableTopY = viseBaseTopY - MILL_3X_RIG_SPEC.viseBaseHeightMm;
  const tableBottomY = tableTopY - MILL_3X_RIG_SPEC.tableThicknessMm;

  return {
    stockWidthMm: stock.width,
    stockDepthMm: stock.depth,
    stockHeightMm: stock.height,
    stockBottomY,
    parallelTopY,
    viseBaseTopY,
    tableTopY,
    tableBottomY,
  };
}

export interface Mill3xEnclosureCheck {
  readonly inside: boolean;
  readonly violations: readonly string[];
  readonly tableMinX: number;
  readonly tableMaxX: number;
  readonly tableMinZ: number;
  readonly tableMaxZ: number;
  readonly headMaxY: number;
}

/**
 * Evaluates physical containment of the moving X/Y table and Z spindle head inside the
 * Haas VF-2 interior machining chamber (Three.js world coordinates in mm).
 * Note: Table moves OPPOSITE to WCS tool motion: tableX = -tipX, tableZ = +tipY.
 */
export function evaluateMill3xEnclosureBounds(
  machine: MachineProfile,
  stock: BlockStockSpec,
  tipX: number,
  tipY: number,
  tipZ: number,
): Mill3xEnclosureCheck {
  const violations: string[] = [];
  const mount = computeMill3xMountGeometry(machine, stock);

  const tableX = -tipX;
  const tableZ = tipY;
  const tableMinX = tableX - MILL_3X_RIG_SPEC.tableWidthMm / 2;
  const tableMaxX = tableX + MILL_3X_RIG_SPEC.tableWidthMm / 2;
  const tableMinZ = tableZ - MILL_3X_RIG_SPEC.tableDepthMm / 2;
  const tableMaxZ = tableZ + MILL_3X_RIG_SPEC.tableDepthMm / 2;
  const headMaxY = tipZ + 92 + 120; // projection + compact spindle nose allowance

  if (tableMinX < -MILL_3X_RIG_SPEC.chamberHalfX) {
    violations.push(`Mesa X- excede pared izquierda (${tableMinX.toFixed(1)} < -${MILL_3X_RIG_SPEC.chamberHalfX})`);
  }
  if (tableMaxX > MILL_3X_RIG_SPEC.chamberHalfX) {
    violations.push(`Mesa X+ excede pared derecha (${tableMaxX.toFixed(1)} > ${MILL_3X_RIG_SPEC.chamberHalfX})`);
  }
  if (tableMinZ < MILL_3X_RIG_SPEC.columnFrontZ) {
    violations.push(`Mesa Z- penetra columna trasera (${tableMinZ.toFixed(1)} < ${MILL_3X_RIG_SPEC.columnFrontZ})`);
  }
  if (tableMaxZ > MILL_3X_RIG_SPEC.chamberFrontZ) {
    violations.push(`Mesa Z+ excede puerta frontal (${tableMaxZ.toFixed(1)} > ${MILL_3X_RIG_SPEC.chamberFrontZ})`);
  }
  if (headMaxY > MILL_3X_RIG_SPEC.chamberTopY) {
    violations.push(`Cabezal excede techo de cámara (${headMaxY.toFixed(1)} > ${MILL_3X_RIG_SPEC.chamberTopY})`);
  }
  if (mount.tableBottomY < MILL_3X_RIG_SPEC.chamberBottomY) {
    violations.push(`Base de mesa bajo suelo de cámara (${mount.tableBottomY.toFixed(1)} < ${MILL_3X_RIG_SPEC.chamberBottomY})`);
  }

  return {
    inside: violations.length === 0,
    violations,
    tableMinX,
    tableMaxX,
    tableMinZ,
    tableMaxZ,
    headMaxY,
  };
}
