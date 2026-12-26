import type {
  DecodedIso1832Insert,
  Iso1832ClearanceCode,
  Iso1832FixingCode,
  Iso1832ShapeCode,
  Iso1832ToleranceCode,
} from './types';

interface ShapeMetadata {
  readonly name: string;
  readonly includedAngleDeg: number;
  readonly edgesPerSide: number;
  /** Factor relating edge length L to inscribed circle IC: L = IC * factor (approx. exact geometry) */
  readonly edgeToIcRatio: number;
}

export const ISO1832_SHAPES: Record<Iso1832ShapeCode, ShapeMetadata> = {
  C: { name: 'Rómbica 80°', includedAngleDeg: 80, edgesPerSide: 2, edgeToIcRatio: 1 / Math.sin((80 * Math.PI) / 180) },
  D: { name: 'Rómbica 55°', includedAngleDeg: 55, edgesPerSide: 2, edgeToIcRatio: 1 / Math.sin((55 * Math.PI) / 180) },
  V: { name: 'Rómbica 35°', includedAngleDeg: 35, edgesPerSide: 2, edgeToIcRatio: 1 / Math.sin((35 * Math.PI) / 180) },
  S: { name: 'Cuadrada 90°', includedAngleDeg: 90, edgesPerSide: 4, edgeToIcRatio: 1.0 },
  T: { name: 'Triangular 60°', includedAngleDeg: 60, edgesPerSide: 3, edgeToIcRatio: Math.sqrt(3) },
  W: { name: 'Trigon 80°', includedAngleDeg: 80, edgesPerSide: 3, edgeToIcRatio: 0.684 },
  R: { name: 'Redonda', includedAngleDeg: 360, edgesPerSide: 8, edgeToIcRatio: 1.0 },
};

export const ISO1832_CLEARANCE_ANGLES: Record<Iso1832ClearanceCode, number> = {
  N: 0,
  B: 5,
  C: 7,
  P: 11,
  E: 20,
  G: 30,
};

/**
 * Standard ISO 1832 insert thickness lookup table (metric mm).
 */
export const ISO1832_THICKNESS_MM: Record<string, number> = {
  '01': 1.59,
  'T1': 1.98,
  '02': 2.38,
  '03': 3.18,
  'T3': 3.97,
  '04': 4.76,
  '05': 5.56,
  '06': 6.35,
  '07': 7.94,
  '09': 9.52,
};

/**
 * Standard ISO 1832 nose radius code lookup (mm).
 */
export const ISO1832_RADIUS_MM: Record<string, number> = {
  '00': 0.0,
  '01': 0.1,
  '02': 0.2,
  '04': 0.4,
  '08': 0.8,
  '12': 1.2,
  '16': 1.6,
  '24': 2.4,
};

/**
 * Standard IC (mm) indexed by shape and two-digit ISO size code.
 * Values follow ISO 1832 metric/imperial inch-based standard sizes.
 */
const SIZE_TO_IC_MM: Record<Iso1832ShapeCode, Record<string, number>> = {
  C: { '06': 6.35, '09': 9.525, '12': 12.7, '16': 15.875, '19': 19.05, '25': 25.4 },
  D: { '07': 6.35, '11': 9.525, '15': 12.7 },
  V: { '11': 6.35, '16': 9.525, '22': 12.7 },
  S: { '09': 9.525, '12': 12.7, '15': 15.875, '19': 19.05, '25': 25.4 },
  T: { '06': 3.97, '09': 5.56, '11': 6.35, '16': 9.525, '22': 12.7, '27': 15.875 },
  W: { '04': 6.35, '06': 9.525, '08': 12.7 },
  R: { '06': 6.0, '08': 8.0, '10': 10.0, '12': 12.0, '16': 16.0, '20': 20.0 },
};

const FIXING_FLAGS: Record<Iso1832FixingCode, { hasHole: boolean; hasCountersink: boolean; hasChipbreaker: boolean }> = {
  A: { hasHole: true, hasCountersink: false, hasChipbreaker: false },
  F: { hasHole: false, hasCountersink: false, hasChipbreaker: true },
  G: { hasHole: true, hasCountersink: false, hasChipbreaker: true },
  M: { hasHole: true, hasCountersink: true, hasChipbreaker: true },
  N: { hasHole: false, hasCountersink: false, hasChipbreaker: false },
  T: { hasHole: true, hasCountersink: true, hasChipbreaker: true },
  W: { hasHole: true, hasCountersink: true, hasChipbreaker: false },
};

const VALID_TOLERANCES = new Set<string>(['A', 'F', 'C', 'H', 'E', 'G', 'J', 'K', 'L', 'M', 'U']);

/**
 * Pure ISO 1832 turning insert designation decoder.
 * Examples:
 * - "CNMG 120408" -> C (80°), N (0° negative), M tolerance, G (hole + chipbreaker), IC=12.7, S=4.76, RE=0.8
 * - "CCMT 09T304" -> C (80°), C (7° positive), M tolerance, T (countersunk hole + chipbreaker), IC=9.525, S=3.97, RE=0.4
 */
export function parseIso1832(rawCode: string): DecodedIso1832Insert {
  const normalized = rawCode.toUpperCase().replace(/\s+/g, '').replace(/-/g, '');
  if (normalized.length < 10) {
    throw new Error(`Código ISO 1832 inválido ("${rawCode}"): se esperan 10 caracteres (ej. CNMG 120408).`);
  }

  const shapeCode = normalized[0] as Iso1832ShapeCode;
  const clearanceCode = normalized[1] as Iso1832ClearanceCode;
  const toleranceCode = normalized[2] as Iso1832ToleranceCode;
  const fixingCode = normalized[3] as Iso1832FixingCode;
  const sizeCode = normalized.slice(4, 6);
  const thicknessCode = normalized.slice(6, 8);
  const radiusCode = normalized.slice(8, 10);

  if (!(shapeCode in ISO1832_SHAPES)) {
    throw new Error(`Forma de inserto ISO 1832 no soportada: "${shapeCode}" en "${rawCode}".`);
  }
  if (!(clearanceCode in ISO1832_CLEARANCE_ANGLES)) {
    throw new Error(`Incidencia ISO 1832 no soportada: "${clearanceCode}" en "${rawCode}".`);
  }
  if (!VALID_TOLERANCES.has(toleranceCode)) {
    throw new Error(`Tolerancia ISO 1832 no reconocida: "${toleranceCode}" en "${rawCode}".`);
  }
  if (!(fixingCode in FIXING_FLAGS)) {
    throw new Error(`Fijación/rompevirutas ISO 1832 no soportado: "${fixingCode}" en "${rawCode}".`);
  }

  const icTable = SIZE_TO_IC_MM[shapeCode];
  const IC = icTable[sizeCode];
  if (IC === undefined) {
    throw new Error(`Tamaño "${sizeCode}" no registrado para forma "${shapeCode}" en "${rawCode}".`);
  }

  const S = ISO1832_THICKNESS_MM[thicknessCode];
  if (S === undefined) {
    throw new Error(`Código de espesor ISO 1832 desconocido: "${thicknessCode}" en "${rawCode}".`);
  }

  const RE = ISO1832_RADIUS_MM[radiusCode];
  if (RE === undefined) {
    throw new Error(`Código de radio de punta ISO 1832 desconocido: "${radiusCode}" en "${rawCode}".`);
  }

  const shapeMeta = ISO1832_SHAPES[shapeCode];
  const clearanceAngleDeg = ISO1832_CLEARANCE_ANGLES[clearanceCode];
  const polarity: 'negative' | 'positive' = clearanceAngleDeg === 0 ? 'negative' : 'positive';
  const flags = FIXING_FLAGS[fixingCode];
  const doubleSided = polarity === 'negative' && !flags.hasCountersink;
  const LE = Number((IC * shapeMeta.edgeToIcRatio).toFixed(2));
  const canonicalCode = `${shapeCode}${clearanceCode}${toleranceCode}${fixingCode} ${sizeCode}${thicknessCode}${radiusCode}`;

  return {
    code: canonicalCode,
    shapeCode,
    shapeName: shapeMeta.name,
    includedAngleDeg: shapeMeta.includedAngleDeg,
    cuttingEdgesCount: doubleSided ? shapeMeta.edgesPerSide * 2 : shapeMeta.edgesPerSide,
    clearanceCode,
    clearanceAngleDeg,
    polarity,
    doubleSided,
    toleranceCode,
    fixingCode,
    hasHole: flags.hasHole,
    hasCountersink: flags.hasCountersink,
    hasChipbreaker: flags.hasChipbreaker,
    sizeCode,
    IC,
    LE,
    thicknessCode,
    S,
    radiusCode,
    RE,
  };
}
