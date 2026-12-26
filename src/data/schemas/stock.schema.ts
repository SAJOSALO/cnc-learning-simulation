import { z } from 'zod';

export const CylinderStockSchema = z.object({
  kind: z.literal('cylinder'),
  materialId: z.string().min(1),
  diameter: z.number().positive('El diámetro de la barra debe ser > 0 mm.'),
  length: z.number().positive('La longitud de la barra debe ser > 0 mm.'),
  clampedLength: z.number().nonnegative('La longitud de sujeción no puede ser negativa.'),
  endAllowance: z.number().nonnegative('La sobrematerial de refrentado no puede ser negativa.').default(0),
  innerDiameter: z.number().nonnegative().default(0),
});

export const BlockStockSchema = z.object({
  kind: z.literal('block'),
  materialId: z.string().min(1),
  width: z.number().positive(),
  depth: z.number().positive(),
  height: z.number().positive(),
});

export const StockSpecSchema = z
  .discriminatedUnion('kind', [CylinderStockSchema, BlockStockSchema])
  .superRefine((s, ctx) => {
    if (s.kind === 'cylinder') {
      if (s.clampedLength >= s.length) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'La longitud de sujeción (L4) debe ser menor que la longitud total (L).',
          path: ['clampedLength'],
        });
      }
      if (s.innerDiameter >= s.diameter) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'El diámetro interior inicial debe ser menor que el diámetro exterior.',
          path: ['innerDiameter'],
        });
      }
    }
  });

export type CylinderStockSpec = z.infer<typeof CylinderStockSchema>;
export type BlockStockSpec = z.infer<typeof BlockStockSchema>;
export type StockSpec = z.infer<typeof StockSpecSchema>;
