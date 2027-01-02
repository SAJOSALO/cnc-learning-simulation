import { describe, expect, it } from 'vitest';
import { defaultFormulaRegistry } from '../../src/engine/formulas';

describe('Registro ejecutable de ecuaciones de torneado (Groover / Boothroyd)', () => {
  it('verifica turning.spindle_rpm y turning.cutting_speed contra valores exactos e ida y vuelta', () => {
    const rpmRes = defaultFormulaRegistry.evaluate('turning.spindle_rpm', { Vc: 200, D: 50 });
    // n = (1000 * 200) / (pi * 50) = 4000 / pi ≈ 1273.2395 rpm
    expect(rpmRes.value).toBeCloseTo(4000 / Math.PI, 4);
    expect(rpmRes.unit).toBe('rpm');
    expect(rpmRes.modelStatus).toBe('exact');

    const vcBack = defaultFormulaRegistry.evaluate('turning.cutting_speed', { D: 50, n: rpmRes.value });
    expect(vcBack.value).toBeCloseTo(200, 6);
    expect(vcBack.unit).toBe('m/min');

    // Groover Example 21.1 reference: D=120mm, v=2.0 m/s (120 m/min) -> n ≈ 318.3099 rpm
    const ex21 = defaultFormulaRegistry.evaluate('turning.spindle_rpm', { Vc: 120, D: 120 });
    expect(ex21.value).toBeCloseTo(1000 / Math.PI, 4);
  });

  it('lanza error explícito cuando D <= 0 o parámetros negativos', () => {
    expect(() => defaultFormulaRegistry.evaluate('turning.spindle_rpm', { Vc: 180, D: 0 })).toThrow();
    expect(() => defaultFormulaRegistry.evaluate('turning.spindle_rpm', { Vc: 180, D: -10 })).toThrow();
    expect(() => defaultFormulaRegistry.evaluate('turning.cutting_speed', { D: 0, n: 1000 })).toThrow();
    expect(() => defaultFormulaRegistry.evaluate('turning.surface_roughness_ra', { f: 0.2, re: 0 })).toThrow();
  });

  it('verifica consistencia de MRR exacto (Boothroyd Tabla 1.4) vs aproximado (Groover Ec. 21.6)', () => {
    const D0 = 40;
    const ap = 2;
    const Df = D0 - 2 * ap; // 36
    const f = 0.2;
    const n = 1200;
    const Vc = defaultFormulaRegistry.evaluate('turning.cutting_speed', { D: D0, n }).value;
    const vf = defaultFormulaRegistry.evaluate('turning.feed_rate', { f, n }).value;

    const qExact = defaultFormulaRegistry.evaluate('turning.mrr_exact', { D0, Df, vf }).value;
    const qBoothroyd = (Math.PI * f * ap * n * ((Df + D0) / 2)) / 1000;
    expect(qExact).toBeCloseTo(qBoothroyd, 6);

    const qApprox = defaultFormulaRegistry.evaluate('turning.mrr_approx', { Vc, ap, f }).value;
    // Exact uses dm = 38 mm while approx uses D0 = 40 mm -> ratio is 38/40 = 0.95
    expect(qExact / qApprox).toBeCloseTo(38 / 40, 6);
  });

  it('verifica rugosidad Ra/Rmax, tiempo de corte, potencia Pc y Pmotor', () => {
    // Groover Example 23.2: f = 0.25 mm/rev, rε = 1.2 mm -> Ri ≈ 1.6276 µm
    const ra = defaultFormulaRegistry.evaluate('turning.surface_roughness_ra', { f: 0.25, re: 1.2 });
    const rmax = defaultFormulaRegistry.evaluate('turning.surface_roughness_rmax', { f: 0.25, re: 1.2 });
    expect(ra.value).toBeCloseTo(1.6276, 3);
    expect(rmax.value).toBeCloseTo(ra.value * 4, 6);

    // Groover Example 21.1 scaled: Lc=100mm, vf=250mm/min -> 0.4 min
    const tc = defaultFormulaRegistry.evaluate('turning.cutting_time', { Lc: 100, vf: 250 });
    expect(tc.value).toBeCloseTo(0.4, 6);

    // Power: ap=2mm, f=0.2mm/rev, Vc=180m/min, kc=2000MPa -> 2.4 kW; eta=0.8 -> 3.0 kW
    const pc = defaultFormulaRegistry.evaluate('turning.cutting_power', { ap: 2, f: 0.2, Vc: 180, kc: 2000 });
    expect(pc.value).toBeCloseTo(2.4, 6);
    expect(pc.modelStatus).toBe('empirical-reference');

    const pm = defaultFormulaRegistry.evaluate('turning.motor_power', { Pc: pc.value, eta: 0.8 });
    expect(pm.value).toBeCloseTo(3.0, 6);
  });

  it('todas las fórmulas registradas tienen metadatos obligatorios completos', () => {
    const all = defaultFormulaRegistry.listAll();
    expect(all.length).toBe(18);
    for (const f of all) {
      expect(f.latex.length).toBeGreaterThan(3);
      expect(f.reference.length).toBeGreaterThan(5);
      expect(f.assumptions.length).toBeGreaterThan(0);
      expect(f.variables.length).toBeGreaterThan(0);
    }
  });
});
