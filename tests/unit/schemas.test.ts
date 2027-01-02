import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TURRET_SLOTS,
  ISO_MATERIALS,
  MACHINE_PRESETS,
  MaterialISOSchema,
  SEED_HOLDERS,
  SEED_INSERTS,
  SEED_SPECIAL_TOOLS,
  StockSpecSchema,
} from '../../src/data';

describe('Esquemas Zod y datos semilla', () => {
  it('valida todos los perfiles semilla de máquinas, materiales y herramientas', () => {
    expect(MACHINE_PRESETS).toHaveLength(3);
    const lathe = MACHINE_PRESETS.find((m) => m.kind === 'lathe');
    expect(lathe?.status).toBe('active');
    expect(lathe?.turretSide).toBe('rear');
    expect(lathe?.xProgrammingMode).toBe('diameter');
    expect(MACHINE_PRESETS.find((m) => m.kind === 'mill-3-axis')?.status).toBe('active');
    expect(MACHINE_PRESETS.find((m) => m.kind === 'mill-5-axis')?.status).toBe('active');
    expect(MACHINE_PRESETS.filter((m) => m.status === 'planned')).toHaveLength(0);

    expect(ISO_MATERIALS.length).toBeGreaterThanOrEqual(2);
    expect(SEED_INSERTS.length).toBeGreaterThanOrEqual(2);
    expect(SEED_HOLDERS.length).toBeGreaterThanOrEqual(2);
    expect(SEED_SPECIAL_TOOLS.length).toBeGreaterThanOrEqual(2);
    expect(DEFAULT_TURRET_SLOTS.length).toBeGreaterThanOrEqual(4);
  });

  it('rechaza valores fuera de rango en StockSpec (diámetro negativo o sujeción >= longitud)', () => {
    expect(() =>
      StockSpecSchema.parse({
        kind: 'cylinder',
        materialId: 'aisi-1045',
        diameter: -40,
        length: 100,
        clampedLength: 20,
      }),
    ).toThrow();

    expect(() =>
      StockSpecSchema.parse({
        kind: 'cylinder',
        materialId: 'aisi-1045',
        diameter: 40,
        length: 100,
        clampedLength: 100,
      }),
    ).toThrow();
  });

  it('rechaza vcMin > vcMax o kcRefMpa <= 0 en MaterialISO', () => {
    const base = ISO_MATERIALS[0];
    expect(() =>
      MaterialISOSchema.parse({ ...base, vcMin: 300, vcMax: 100 }),
    ).toThrow();

    expect(() =>
      MaterialISOSchema.parse({ ...base, kcRefMpa: 0 }),
    ).toThrow();
  });
});
