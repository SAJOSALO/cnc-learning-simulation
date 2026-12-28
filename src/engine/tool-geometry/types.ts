import type { Vec2 } from '../kinematics/frames';

/**
 * Field names intentionally aligned with ISO 13399 cutting tool data dictionary:
 * - RE: corner/nose radius (mm)
 * - IC: inscribed circle diameter (mm)
 * - LE: effective cutting edge length (mm)
 * - S: insert thickness (mm)
 * - KAPR: tool cutting edge angle / entering angle kappa_r (deg)
 * - PSIR: lead / approach angle complementary to KAPR (deg)
 * - OAL: overall tool length (mm)
 * - HF / H: functional shank height (mm)
 * - B: shank width (mm)
 * - LF: functional length from reference point (mm)
 * - WF: functional width / radial reach (mm)
 * - DC: cutting diameter for rotary tools / drills (mm)
 */

export type Iso1832ShapeCode = 'C' | 'D' | 'V' | 'S' | 'T' | 'W' | 'R';
export type Iso1832ClearanceCode = 'N' | 'B' | 'C' | 'P' | 'E' | 'G';
export type Iso1832ToleranceCode = 'A' | 'F' | 'C' | 'H' | 'E' | 'G' | 'J' | 'K' | 'L' | 'M' | 'U';
export type Iso1832FixingCode = 'A' | 'F' | 'G' | 'M' | 'N' | 'T' | 'W';

export type Iso5608ClampingCode = 'P' | 'M' | 'D' | 'C' | 'S';
export type Iso5608StyleCode = 'A' | 'B' | 'D' | 'F' | 'G' | 'J' | 'K' | 'L' | 'N' | 'R' | 'S';
export type Iso5608HandCode = 'R' | 'L' | 'N';

/**
 * Standard turning imaginary tool tip orientation code (P1..P9, Fanuc/ISO G41/G42).
 * Rear turret external OD turning facing chuck (right-hand): P3 (tip bottom-left in ZX view).
 */
export type ImaginaryTipQuadrant = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

export type ToolZoneClassification = 'cuttingZone' | 'nonCuttingBody';

export type TurningOperationCategory =
  | 'external-turning'
  | 'facing'
  | 'profiling'
  | 'grooving'
  | 'parting'
  | 'threading'
  | 'boring'
  | 'drilling';

export interface DecodedIso1832Insert {
  readonly code: string;
  readonly shapeCode: Iso1832ShapeCode;
  readonly shapeName: string;
  readonly includedAngleDeg: number;
  readonly cuttingEdgesCount: number;
  readonly clearanceCode: Iso1832ClearanceCode;
  readonly clearanceAngleDeg: number;
  readonly polarity: 'negative' | 'positive';
  readonly doubleSided: boolean;
  readonly toleranceCode: Iso1832ToleranceCode;
  readonly fixingCode: Iso1832FixingCode;
  readonly hasHole: boolean;
  readonly hasCountersink: boolean;
  readonly hasChipbreaker: boolean;
  readonly sizeCode: string;
  readonly IC: number;
  readonly LE: number;
  readonly thicknessCode: string;
  readonly S: number;
  readonly radiusCode: string;
  readonly RE: number;
}

export interface DecodedIso5608Holder {
  readonly code: string;
  readonly clampingCode: Iso5608ClampingCode;
  readonly clampingName: string;
  readonly compatibleFixingCodes: readonly Iso1832FixingCode[];
  readonly shapeCode: Iso1832ShapeCode;
  readonly styleCode: Iso5608StyleCode;
  readonly KAPR: number;
  readonly PSIR: number;
  readonly clearanceCode: Iso1832ClearanceCode;
  readonly clearanceAngleDeg: number;
  readonly polarity: 'negative' | 'positive';
  readonly handCode: Iso5608HandCode;
  readonly HF: number;
  readonly B: number;
  readonly lengthCode: string;
  readonly OAL: number;
  readonly sizeCode: string;
  readonly LF: number;
  readonly WF: number;
  readonly defaultTipQuadrant: ImaginaryTipQuadrant;
  readonly isInternal: boolean;
}

export interface CompatibilityIssue {
  readonly kind: 'shape' | 'clearance-polarity' | 'clamping-hole' | 'size';
  readonly severity: 'error';
  readonly message: string;
}

export interface CompatibilityResult {
  readonly compatible: boolean;
  readonly issues: readonly CompatibilityIssue[];
}

export interface LatheToolGeometry2D {
  /** Closed polygon in tool-local (z, x) mm relative to theoretical tip (0,0), including rounded RE arc */
  readonly cuttingZone: readonly Vec2[];
  /** Closed polygon(s) in tool-local (z, x) mm representing pocketed shank/non-cutting heel */
  readonly nonCuttingBody: readonly Vec2[];
  /** Corner radius center offset from theoretical tip (0,0) in (z, x) mm */
  readonly noseRadiusCenter: Vec2;
  /** Center of clamping hole / Torx screw in tool-local (z, x) mm */
  readonly holeCenter: Vec2;
  /** Nose radius RE in mm */
  readonly RE: number;
  /** Effective insert edge length LE in mm */
  readonly LE: number;
  /** True when the tool is an internal boring bar */
  readonly isInternal: boolean;
}
