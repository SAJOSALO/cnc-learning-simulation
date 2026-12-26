import { parseIso1832 } from '../../engine/tool-geometry/iso1832';
import { parseIso5608 } from '../../engine/tool-geometry/iso5608';
import {
  InsertSpecSchema,
  SpecialLatheToolSpecSchema,
  ToolHolderSpecSchema,
  TurretSlotSchema,
  type InsertSpec,
  type SpecialLatheToolSpec,
  type ToolHolderSpec,
  type TurretSlot,
} from '../schemas/tooling.schema';

function makeInsert(
  id: string,
  isoCode: string,
  gradeName: string,
  substrate: string,
  coatingColorHex: string,
  recommendedGroups: InsertSpec['recommendedGroups'],
  notes: string,
): InsertSpec {
  const d = parseIso1832(isoCode);
  return InsertSpecSchema.parse({
    id,
    isoCode: d.code,
    shapeCode: d.shapeCode,
    clearanceCode: d.clearanceCode,
    fixingCode: d.fixingCode,
    sizeCode: d.sizeCode,
    IC: d.IC,
    LE: d.LE,
    S: d.S,
    RE: d.RE,
    gradeName,
    substrate,
    coatingColorHex,
    recommendedGroups,
    notes,
  });
}

function makeHolder(id: string, isoCode: string, gaugeX = 0, gaugeZ = 0): ToolHolderSpec {
  const d = parseIso5608(isoCode);
  return ToolHolderSpecSchema.parse({
    id,
    isoCode: d.code,
    clampingCode: d.clampingCode,
    shapeCode: d.shapeCode,
    clearanceCode: d.clearanceCode,
    handCode: d.handCode,
    sizeCode: d.sizeCode,
    KAPR: d.KAPR,
    HF: d.HF,
    B: d.B,
    OAL: d.OAL,
    LF: d.LF,
    WF: d.WF,
    imaginaryTipQuadrant: d.defaultTipQuadrant,
    gaugeOffsets: { x: gaugeX, z: gaugeZ },
    isInternal: d.isInternal,
  });
}

export const SEED_INSERTS: readonly InsertSpec[] = [
  makeInsert(
    'ins-cnmg-120408',
    'CNMG 120408',
    'GC4325 (P25)',
    'Carburo recubierto CVD TiCN+Al₂O₃',
    '#D4A94B',
    ['P', 'K', 'M'],
    'Inserto negativo de doble cara (8 filos) ideal para desbaste exterior y refrentado en acero.',
  ),
  makeInsert(
    'ins-ccmt-09t304',
    'CCMT 09T304',
    'GC4315 (P15/N15)',
    'Carburo recubierto PVD TiAlN',
    '#C8963E',
    ['P', 'N', 'M'],
    'Inserto positivo de 7° con bajo esfuerzo de corte; excelente para acabado exterior y mandrinado.',
  ),
  makeInsert(
    'ins-dnmg-150608',
    'DNMG 150608',
    'GC4325 (P25)',
    'Carburo recubierto CVD',
    '#D4A94B',
    ['P', 'M', 'K'],
    'Rómbico de 55° negativo con mayor accesibilidad que C80° para perfilado y desbaste.',
  ),
  makeInsert(
    'ins-dcmt-11t304',
    'DCMT 11T304',
    'H13A (N15)',
    'Carburo sin recubrir pulido',
    '#8B95A1',
    ['N', 'P'],
    'Rómbico positivo 55° ideal para acabado en aluminio y perfilados con escote.',
  ),
];

export const SEED_HOLDERS: readonly ToolHolderSpec[] = [
  makeHolder('hld-pclnr-2525m-12', 'PCLNR 2525M 12'),
  makeHolder('hld-sclcr-2020k-09', 'SCLCR 2020K 09'),
  makeHolder('hld-pdjnr-2525m-15', 'PDJNR 2525M 15'),
  makeHolder('hld-sdjcr-2020k-11', 'SDJCR 2020K 11'),
  makeHolder('hld-s16q-sclcr-09', 'S16Q-SCLCR 09'),
];

export const SEED_SPECIAL_TOOLS: readonly SpecialLatheToolSpec[] = [
  SpecialLatheToolSpecSchema.parse({
    id: 'spc-groove-3mm',
    name: 'Ranurado / Tronzado 3 mm',
    role: 'grooving',
    isoLabel: 'MGMN300-M',
    bladeWidthMm: 3.0,
    RE: 0.2,
    cuttingLengthMm: 18,
    OAL: 135,
    shankHeightMm: 20,
    shankWidthMm: 20,
    imaginaryTipQuadrant: 3,
    gaugeOffsets: { x: 0, z: 0 },
    coatingColorHex: '#CFA03D',
    notes: 'Cuchilla de ranurado exterior y tronzado con ancho de 3.0 mm (punta izquierda como referencia).',
  }),
  SpecialLatheToolSpecSchema.parse({
    id: 'spc-thread-60',
    name: 'Roscado exterior ISO 60°',
    role: 'threading',
    isoLabel: '16ER AG60',
    RE: 0.15,
    threadAngleDeg: 60,
    bladeWidthMm: 2.5,
    cuttingLengthMm: 8,
    OAL: 140,
    shankHeightMm: 20,
    shankWidthMm: 20,
    imaginaryTipQuadrant: 8,
    gaugeOffsets: { x: 0, z: 0 },
    coatingColorHex: '#B88933',
    notes: 'Inserto de perfil métrico ISO 60° para roscado exterior sincronizado (G32/G33).',
  }),
  SpecialLatheToolSpecSchema.parse({
    id: 'spc-drill-14mm',
    name: 'Broca helicoidal Ø14 mm (118°)',
    role: 'drilling',
    isoLabel: 'HSS-Co Ø14',
    DC: 14.0,
    RE: 0,
    pointAngleDeg: 118,
    cuttingLengthMm: 75,
    OAL: 145,
    shankHeightMm: 14,
    shankWidthMm: 14,
    imaginaryTipQuadrant: 7,
    gaugeOffsets: { x: 0, z: 0 },
    coatingColorHex: '#7A838D',
    notes: 'Broca axial con ángulo de punta estándar de 118° (Groover Ec. 21.10).',
  }),
];

export const DEFAULT_TURRET_SLOTS: readonly TurretSlot[] = [
  {
    station: 1,
    offsetNumber: 1,
    label: 'Desbaste Ext. CNMG 120408',
    role: 'external-turning',
    kind: 'iso-assembly',
    insertId: 'ins-cnmg-120408',
    holderId: 'hld-pclnr-2525m-12',
  },
  {
    station: 2,
    offsetNumber: 2,
    label: 'Acabado Ext. CCMT 09T304',
    role: 'finishing',
    kind: 'iso-assembly',
    insertId: 'ins-ccmt-09t304',
    holderId: 'hld-sclcr-2020k-09',
  },
  {
    station: 3,
    offsetNumber: 3,
    label: 'Ranurado Ext. 3 mm',
    role: 'grooving',
    kind: 'special',
    specialToolId: 'spc-groove-3mm',
  },
  {
    station: 4,
    offsetNumber: 4,
    label: 'Roscado ISO 60°',
    role: 'threading',
    kind: 'special',
    specialToolId: 'spc-thread-60',
  },
  {
    station: 5,
    offsetNumber: 5,
    label: 'Broca axial Ø14 mm',
    role: 'drilling',
    kind: 'special',
    specialToolId: 'spc-drill-14mm',
  },
  {
    station: 6,
    offsetNumber: 6,
    label: 'Mandrinado Int. S16Q-SCLCR 09',
    role: 'boring',
    kind: 'iso-assembly',
    insertId: 'ins-ccmt-09t304',
    holderId: 'hld-s16q-sclcr-09',
  },
].map((slot) => TurretSlotSchema.parse(slot));

export function resolveInsertById(id?: string): InsertSpec | undefined {
  return id ? SEED_INSERTS.find((i) => i.id === id) : undefined;
}

export function resolveHolderById(id?: string): ToolHolderSpec | undefined {
  return id ? SEED_HOLDERS.find((h) => h.id === id) : undefined;
}

export function resolveSpecialToolById(id?: string): SpecialLatheToolSpec | undefined {
  return id ? SEED_SPECIAL_TOOLS.find((s) => s.id === id) : undefined;
}
