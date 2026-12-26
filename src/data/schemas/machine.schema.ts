import { z } from 'zod';

export const MachineKindSchema = z.enum(['lathe', 'mill-3-axis', 'mill-5-axis']);
export const MachineStatusSchema = z.enum(['active', 'planned']);
export const LatheTurretSideSchema = z.enum(['rear', 'front']);
export const XProgrammingModeSchema = z.enum(['diameter', 'radius']);

export const AxisLimitSchema = z
  .object({
    min: z.number().finite(),
    max: z.number().finite(),
  })
  .refine((v) => v.min < v.max, {
    message: 'El límite mínimo del eje debe ser estrictamente menor que el máximo.',
  });

export const MachineProfileSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  shortCode: z.string().min(1),
  kind: MachineKindSchema,
  status: MachineStatusSchema,
  description: z.string(),
  spindlePowerKw: z.number().positive(),
  efficiency: z.number().gt(0).lte(1),
  minRpm: z.number().nonnegative(),
  maxRpm: z.number().positive(),
  maxRapidMmMin: z.number().positive(),
  axisLimitsMm: z.object({
    x: AxisLimitSchema,
    y: AxisLimitSchema.optional(),
    z: AxisLimitSchema,
  }),
  axisLimitsRad: z
    .object({
      a: AxisLimitSchema.optional(),
      c: AxisLimitSchema.optional(),
    })
    .optional(),
  // Lathe-specific settings (ADR-001)
  turretSide: LatheTurretSideSchema.optional(),
  xProgrammingMode: XProgrammingModeSchema.optional(),
  turretStations: z.number().int().positive().max(24).optional(),
  chuckOuterDiameterMm: z.number().positive().optional(),
  chuckBodyLengthMm: z.number().positive().optional(),
  // Milling 5-axis rotary architecture
  rotaryArchitecture: z.enum(['trunnion-ac', 'tilting-head']).optional(),
  // Optional static .glb enclosure path under public/models/
  optionalGlbUrl: z.string().optional(),
});

export type MachineProfile = z.infer<typeof MachineProfileSchema>;
