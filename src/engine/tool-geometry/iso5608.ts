import { ISO1832_CLEARANCE_ANGLES, ISO1832_SHAPES } from './iso1832';
import type {
  DecodedIso5608Holder,
  ImaginaryTipQuadrant,
  Iso1832ClearanceCode,
  Iso1832FixingCode,
  Iso1832ShapeCode,
  Iso5608ClampingCode,
  Iso5608HandCode,
  Iso5608StyleCode,
} from './types';

interface ClampingMeta {
  readonly name: string;
  readonly compatibleFixingCodes: readonly Iso1832FixingCode[];
}

export const ISO5608_CLAMPING: Record<Iso5608ClampingCode, ClampingMeta> = {
  P: { name: 'Palanca / pin central', compatibleFixingCodes: ['G', 'A', 'M', 'W'] },
  M: { name: 'Brida superior + pin', compatibleFixingCodes: ['G', 'A', 'M', 'W'] },
  D: { name: 'Brida superior rígida', compatibleFixingCodes: ['G', 'A', 'F', 'N', 'M', 'W'] },
  C: { name: 'Brida superior (sin agujero req.)', compatibleFixingCodes: ['F', 'N', 'G', 'A'] },
  S: { name: 'Tornillo central avellanado', compatibleFixingCodes: ['T', 'M', 'W'] },
};

/**
 * ISO 5608 approach / entering angle KAPR (kappa_r, deg) by style code.
 */
export const ISO5608_STYLE_KAPR: Record<Iso5608StyleCode, number> = {
  A: 90,
  B: 75,
  D: 45,
  F: 90,
  G: 90,
  J: 93,
  K: 75,
  L: 95,
  N: 63,
  R: 75,
  S: 45,
};

/**
 * Standard ISO 5608 overall length table (OAL, mm).
 */
export const ISO5608_LENGTH_MM: Record<string, number> = {
  E: 70,
  F: 80,
  G: 90,
  H: 100,
  J: 110,
  K: 125,
  L: 140,
  M: 150,
  P: 170,
  Q: 180,
  R: 200,
  S: 250,
  T: 300,
};

/**
 * Pure ISO 5608 external turning holder decoder (also handles common boring bar prefix like "S16Q-SCLCR 09").
 * Examples:
 * - "PCLNR 2525M 12" -> P lever, C 80°, L 95°, N 0°, R hand, 25x25 shank, OAL=150 mm, size 12
 * - "SCLCR 2020K 09" -> S screw, C 80°, L 95°, C 7°, R hand, 20x20 shank, OAL=125 mm, size 09
 * - "S16Q-SCLCR 09"  -> Internal boring bar Ø16, OAL=180 mm, SCLCR head, size 09
 */
export function parseIso5608(rawCode: string): DecodedIso5608Holder {
  const cleaned = rawCode.trim().toUpperCase();

  // Check optional internal boring bar prefix (e.g. S16Q-SCLCR 09)
  const boringMatch = cleaned.match(/^([A-Z])(\d{2})([A-Z])-([PMDCS][CDVSTRW][ABDFGJKLNRS][NBCP][RLN])\s*(\d{2})$/);
  if (boringMatch) {
    const [, , diaStr, lenCode, headCode, sizeCode] = boringMatch;
    const dia = Number(diaStr);
    const OAL = ISO5608_LENGTH_MM[lenCode] ?? 180;
    const base = parseExternalIso5608(headCode, dia, dia, lenCode, OAL, sizeCode, true);
    return {
      ...base,
      code: `${cleaned.replace(/\s+/g, ' ')}`,
      WF: dia * 0.65,
      LF: OAL - 20,
      defaultTipQuadrant: 2, // Internal boring bar (rear turret, ID toward chuck)
      isInternal: true,
    };
  }

  const extMatch = cleaned.replace(/\s+/g, '').match(/^([PMDCS])([CDVSTRW])([ABDFGJKLNRS])([NBCP])([RLN])(\d{2})(\d{2})([EFGHJKLMPQRST])(\d{2})$/);
  if (!extMatch) {
    throw new Error(
      `Código ISO 5608 inválido ("${rawCode}"): se espera formato externo (ej. PCLNR 2525M 12) o barra (ej. S16Q-SCLCR 09).`,
    );
  }

  const [, clamping, shape, style, clearance, hand, hStr, bStr, lenCode, sizeCode] = extMatch;
  const headCode = `${clamping}${shape}${style}${clearance}${hand}`;
  const HF = Number(hStr);
  const B = Number(bStr);
  const OAL = ISO5608_LENGTH_MM[lenCode];
  if (OAL === undefined) {
    throw new Error(`Código de longitud ISO 5608 desconocido: "${lenCode}" en "${rawCode}".`);
  }

  return parseExternalIso5608(headCode, HF, B, lenCode, OAL, sizeCode, false);
}

function parseExternalIso5608(
  headCode: string,
  HF: number,
  B: number,
  lengthCode: string,
  OAL: number,
  sizeCode: string,
  isInternal: boolean,
): DecodedIso5608Holder {
  const clampingCode = headCode[0] as Iso5608ClampingCode;
  const shapeCode = headCode[1] as Iso1832ShapeCode;
  const styleCode = headCode[2] as Iso5608StyleCode;
  const clearanceCode = headCode[3] as Iso1832ClearanceCode;
  const handCode = headCode[4] as Iso5608HandCode;

  if (!(clampingCode in ISO5608_CLAMPING)) {
    throw new Error(`Sistema de sujeción ISO 5608 no soportado: "${clampingCode}".`);
  }
  if (!(shapeCode in ISO1832_SHAPES)) {
    throw new Error(`Forma de inserto en portaherramientas no soportada: "${shapeCode}".`);
  }
  if (!(styleCode in ISO5608_STYLE_KAPR)) {
    throw new Error(`Estilo ISO 5608 no soportado: "${styleCode}".`);
  }
  if (!(clearanceCode in ISO1832_CLEARANCE_ANGLES)) {
    throw new Error(`Incidencia ISO 5608 no soportada: "${clearanceCode}".`);
  }

  const clampMeta = ISO5608_CLAMPING[clampingCode];
  const KAPR = ISO5608_STYLE_KAPR[styleCode];
  const PSIR = KAPR - 90;
  const clearanceAngleDeg = ISO1832_CLEARANCE_ANGLES[clearanceCode];
  const polarity: 'negative' | 'positive' = clearanceAngleDeg === 0 ? 'negative' : 'positive';
  const defaultTipQuadrant: ImaginaryTipQuadrant = isInternal
    ? 2
    : handCode === 'L'
      ? 4
      : 3;

  const canonical = `${headCode} ${String(HF).padStart(2, '0')}${String(B).padStart(2, '0')}${lengthCode} ${sizeCode}`;

  return {
    code: canonical,
    clampingCode,
    clampingName: clampMeta.name,
    compatibleFixingCodes: clampMeta.compatibleFixingCodes,
    shapeCode,
    styleCode,
    KAPR,
    PSIR,
    clearanceCode,
    clearanceAngleDeg,
    polarity,
    handCode,
    HF,
    B,
    lengthCode,
    OAL,
    sizeCode,
    LF: OAL,
    WF: isInternal ? HF * 0.65 : B + 7,
    defaultTipQuadrant,
    isInternal,
  };
}
