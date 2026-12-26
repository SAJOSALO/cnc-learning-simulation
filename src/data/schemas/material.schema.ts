import { z } from 'zod';

export const IsoMaterialGroupSchema = z.enum(['P', 'M', 'K', 'N', 'S', 'H']);

export const MaterialISOSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    isoGroup: IsoMaterialGroupSchema,
    hardnessHB: z.string().min(1),
    vcMin: z.number().positive(),
    vcMax: z.number().positive(),
    fMin: z.number().positive(),
    fMax: z.number().positive(),
    apMin: z.number().positive(),
    apMax: z.number().positive(),
    /** Empirical reference specific cutting force (MPa = N/mm² = 1000 * U [J/mm³]), Groover Table 20.2 */
    kcRefMpa: z.number().positive(),
    /** Optional Kienzle parameters reserved for Phase 5 refinement (Boothroyd Fig. 1.50) */
    kienzle: z
      .object({
        kc1_1: z.number().positive(),
        mc: z.number().positive().lt(1),
      })
      .optional(),
    coolantRecommended: z.boolean(),
    colorHex: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
    machinedColorHex: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
    referenceSource: z.string().min(1),
    referenceDisclaimer: z.string().min(1),
  })
  .refine((m) => m.vcMin <= m.vcMax, {
    message: 'vcMin no puede ser mayor que vcMax.',
    path: ['vcMin'],
  })
  .refine((m) => m.fMin <= m.fMax, {
    message: 'fMin no puede ser mayor que fMax.',
    path: ['fMin'],
  })
  .refine((m) => m.apMin <= m.apMax, {
    message: 'apMin no puede ser mayor que apMax.',
    path: ['apMin'],
  });

export type IsoMaterialGroup = z.infer<typeof IsoMaterialGroupSchema>;
export type MaterialISO = z.infer<typeof MaterialISOSchema>;
