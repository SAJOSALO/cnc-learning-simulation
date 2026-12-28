export type ChipShapeKind = 'curled-ribbon' | 'short-arc';

export interface ChipVisualParams {
  readonly active: boolean;
  readonly shape: ChipShapeKind;
  /** Particles emitted per second while actively cutting */
  readonly emitRatePerSec: number;
  /** Initial tangential ejection speed (mm/s, visual scale) */
  readonly initialSpeedMmS: number;
  /** Scale multiplier for chip curl/length */
  readonly sizeScale: number;
  /** Base metallic tint matching the workpiece ISO family */
  readonly colorHex: string;
  /** Subtle qualitative glow factor (0..1) for dry high-speed steel cuts; never mapped to fake °C */
  readonly heatTintFactor: number;
}

export interface ChipEmissionInput {
  readonly isCutting: boolean;
  readonly spindleActive: boolean;
  readonly instantMrrCm3Min: number;
  readonly feedMmRev: number;
  readonly depthOfCutMm: number;
  readonly vcMMin: number;
  readonly coolantOn: boolean;
  readonly isoGroup: 'P' | 'M' | 'K' | 'N' | 'S' | 'H';
  readonly machinedColorHex: string;
}

const DEFAULT_INACTIVE: ChipVisualParams = {
  active: false,
  shape: 'curled-ribbon',
  emitRatePerSec: 0,
  initialSpeedMmS: 0,
  sizeScale: 1,
  colorHex: '#94a3b8',
  heatTintFactor: 0,
};

/**
 * Pure headless mapping from real cutting analytics (MRR, f, ap, Vc, ISO group)
 * to qualitative visual chip emission parameters. Does NOT invent temperature (°C)
 * or cutting-force telemetry.
 */
export function computeChipVisualParams(input: ChipEmissionInput): ChipVisualParams {
  if (!input.isCutting || !input.spindleActive || input.instantMrrCm3Min <= 0.05) {
    return DEFAULT_INACTIVE;
  }

  const isBrittle = input.isoGroup === 'K' || input.isoGroup === 'H';
  const shape: ChipShapeKind = isBrittle ? 'short-arc' : 'curled-ribbon';

  // Monotonic emission rate scaled from MRR (cm3/min)
  const normMrr = Math.min(1, Math.sqrt(Math.max(0, input.instantMrrCm3Min) / 40));
  const emitRatePerSec = Math.round((isBrittle ? 26 : 16) + normMrr * (isBrittle ? 68 : 44));

  // Ejection speed proportional to surface cutting speed Vc (clamped for visual readability)
  const initialSpeedMmS = Math.min(260, Math.max(85, 70 + input.vcMMin * 0.72));

  // Size scale derived from feed f and depth of cut ap
  const fNorm = Math.max(0.4, Math.min(1.6, input.feedMmRev / 0.2));
  const apNorm = Math.max(0.5, Math.min(1.5, input.depthOfCutMm / 1.5));
  const sizeScale = Math.min(1.75, Math.max(0.65, 0.55 + fNorm * 0.28 + apNorm * 0.25));

  // Slight qualitative straw/amber oxide tint on dry high-speed steel/hardened cuts only
  const drySteel = !input.coolantOn && (input.isoGroup === 'P' || input.isoGroup === 'H' || input.isoGroup === 'S');
  const heatTintFactor = drySteel ? Math.max(0, Math.min(1, (input.vcMMin - 110) / 140)) : 0;

  return {
    active: true,
    shape,
    emitRatePerSec,
    initialSpeedMmS,
    sizeScale,
    colorHex: input.machinedColorHex,
    heatTintFactor,
  };
}
