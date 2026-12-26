import { describe, expect, it } from 'vitest';
import { parseLatheGcode } from '../../src/engine/gcode-parser';

describe('Parser G-code rs274-ngc+lathe-iso v0.1', () => {
  it('convierte G20 pulgadas -> mm canónico una sola vez antes de CNC-IR', () => {
    const src = `
      G20 G90 G95 G18
      T0101
      G97 S1000 M3
      G0 X2.0 Z0.5
      G1 Z-1.0 F0.01
      M30
    `;
    const res = parseLatheGcode(src, { xProgrammingMode: 'diameter' });
    expect(res.hasErrors).toBe(false);
    expect(res.program.units).toBe('mm');

    const rapid = res.program.instructions.find((i) => i.kind === 'rapid');
    expect(rapid?.kind).toBe('rapid');
    if (rapid?.kind === 'rapid') {
      // X2.0 diameter in inches = 50.8 mm diameter = 25.4 mm radius
      expect(rapid.targetX).toBeCloseTo(25.4, 4);
      expect(rapid.targetZ).toBeCloseTo(12.7, 4);
    }

    const lin = res.program.instructions.find((i) => i.kind === 'linear');
    if (lin?.kind === 'linear') {
      expect(lin.targetZ).toBeCloseTo(-25.4, 4);
      expect(lin.feed).toBeCloseTo(0.254, 4);
    }
  });

  it('valida roscado G32/G33 exigiendo husillo activo y paso positivo', () => {
    const bad = `
      G21 G18 G90 G95
      T0404
      G0 X24 Z2
      G32 Z-20 F2.0
    `;
    const resBad = parseLatheGcode(bad);
    expect(resBad.hasErrors).toBe(true);
    expect(resBad.diagnostics.some((d) => d.code === 'THREAD_WITHOUT_SPINDLE')).toBe(true);

    const good = `
      G21 G18 G90 G95
      T0404
      G97 S600 M3
      G0 X23.4 Z2
      G32 Z-20 F2.0
    `;
    const resGood = parseLatheGcode(good);
    expect(resGood.hasErrors).toBe(false);
    expect(resGood.program.instructions.some((i) => i.kind === 'thread')).toBe(true);
  });

  it('emite diagnóstico explícito con número de línea en códigos no soportados (G71, M6, macros)', () => {
    const src = `G21 G18
G71 U2 R0.5
M6 T1
#100 = 25
G99 X10`;
    const res = parseLatheGcode(src);
    expect(res.hasErrors).toBe(true);
    expect(res.diagnostics.some((d) => d.line === 2 && d.code === 'UNSUPPORTED_G71')).toBe(true);
    expect(res.diagnostics.some((d) => d.line === 3 && d.code === 'MILL_ONLY_M6')).toBe(true);
    expect(res.diagnostics.some((d) => d.line === 4 && d.code === 'UNSUPPORTED_MACRO')).toBe(true);
    expect(res.diagnostics.some((d) => d.line === 5 && d.code === 'UNKNOWN_G99')).toBe(true);
  });
});
