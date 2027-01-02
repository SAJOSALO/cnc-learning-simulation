import { z } from 'zod';

export const ToolRoleSchema = z.enum([
  'external-turning',
  'finishing',
  'profiling',
  'grooving',
  'threading',
  'boring',
  'drilling',
]);

export const ImaginaryTipQuadrantSchema = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
  z.literal(5),
  z.literal(6),
  z.literal(7),
  z.literal(8),
  z.literal(9),
]);

export const InsertSpecSchema = z.object({
  id: z.string().min(1),
  isoCode: z.string().min(6),
  shapeCode: z.enum(['C', 'D', 'V', 'S', 'T', 'W', 'R']),
  clearanceCode: z.enum(['N', 'B', 'C', 'P', 'E', 'G']),
  fixingCode: z.enum(['A', 'F', 'G', 'M', 'N', 'T', 'W']),
  sizeCode: z.string().min(2),
  IC: z.number().positive(),
  LE: z.number().positive(),
  S: z.number().positive(),
  RE: z.number().nonnegative(),
  gradeName: z.string().min(1),
  substrate: z.string().min(1),
  coatingColorHex: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
  recommendedGroups: z.array(z.enum(['P', 'M', 'K', 'N', 'S', 'H'])).min(1),
  notes: z.string().default(''),
});

export const ToolHolderSpecSchema = z.object({
  id: z.string().min(1),
  isoCode: z.string().min(6),
  clampingCode: z.enum(['P', 'M', 'D', 'C', 'S']),
  shapeCode: z.enum(['C', 'D', 'V', 'S', 'T', 'W', 'R']),
  clearanceCode: z.enum(['N', 'B', 'C', 'P', 'E', 'G']),
  handCode: z.enum(['R', 'L', 'N']),
  sizeCode: z.string().min(2),
  KAPR: z.number().positive().lte(180),
  HF: z.number().positive(),
  B: z.number().positive(),
  OAL: z.number().positive(),
  LF: z.number().positive(),
  WF: z.number().positive(),
  imaginaryTipQuadrant: ImaginaryTipQuadrantSchema,
  gaugeOffsets: z.object({
    x: z.number().finite(),
    z: z.number().finite(),
  }),
  isInternal: z.boolean().default(false),
});

export const SpecialLatheToolSpecSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  role: ToolRoleSchema,
  isoLabel: z.string().min(1),
  /** Cutting width for grooving/parting, pitch max for threading, or diameter DC for drills */
  DC: z.number().positive().optional(),
  bladeWidthMm: z.number().positive().optional(),
  RE: z.number().nonnegative().default(0.2),
  threadAngleDeg: z.number().positive().optional(),
  pointAngleDeg: z.number().positive().optional(),
  cuttingLengthMm: z.number().positive(),
  OAL: z.number().positive(),
  shankHeightMm: z.number().positive(),
  shankWidthMm: z.number().positive(),
  imaginaryTipQuadrant: ImaginaryTipQuadrantSchema,
  gaugeOffsets: z.object({
    x: z.number().finite(),
    z: z.number().finite(),
  }),
  coatingColorHex: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
  notes: z.string().default(''),
});

export const TurretSlotSchema = z.object({
  station: z.number().int().min(1).max(12),
  offsetNumber: z.number().int().min(1).max(12),
  label: z.string().min(1),
  role: ToolRoleSchema,
  kind: z.enum(['iso-assembly', 'special']),
  insertId: z.string().optional(),
  holderId: z.string().optional(),
  specialToolId: z.string().optional(),
});

export const MillToolKindSchema = z.enum([
  'face-mill',
  'flat-endmill',
  'ball-endmill',
  'drill',
  'chamfer-mill',
]);

export const MillToolSpecSchema = z.object({
  id: z.string().min(1),
  station: z.number().int().min(1).max(20),
  name: z.string().min(1),
  isoLabel: z.string().min(1),
  kind: MillToolKindSchema,
  /** Cutting diameter (mm) — ISO 13399 DC */
  DC: z.number().positive(),
  /** Maximum depth of cut / flute length (mm) — ISO 13399 APMX */
  APMX: z.number().positive(),
  /** Projection length from CAT40 gauge line to tool tip (mm) */
  OAL: z.number().positive(),
  /** Flute / insert count — ISO 13399 Z */
  Z: z.number().int().min(1).max(16),
  /** Corner radius (mm) — ISO 13399 RE */
  RE: z.number().nonnegative().default(0),
  /** Drill point angle in degrees (e.g. 118°) */
  pointAngleDeg: z.number().positive().max(180).optional(),
  /** Shank / arbor diameter (mm) */
  shankDiameterMm: z.number().positive(),
  holderType: z.literal('CAT40'),
  coatingColorHex: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
  notes: z.string().default(''),
});

export type InsertSpec = z.infer<typeof InsertSpecSchema>;
export type ToolHolderSpec = z.infer<typeof ToolHolderSpecSchema>;
export type SpecialLatheToolSpec = z.infer<typeof SpecialLatheToolSpecSchema>;
export type TurretSlot = z.infer<typeof TurretSlotSchema>;
export type MillToolKind = z.infer<typeof MillToolKindSchema>;
export type MillToolSpec = z.infer<typeof MillToolSpecSchema>;
