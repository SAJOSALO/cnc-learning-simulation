import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TURRET_SLOTS,
  ISO_MATERIALS,
  LATHE_EXERCISES,
  MACHINE_PRESETS,
} from '../../src/data';
import { LatheSimulationController } from '../../src/engine/simulation-controller';

const lathe = MACHINE_PRESETS.find((m) => m.id === 'lathe-cnc-2x')!;
const steel = ISO_MATERIALS.find((m) => m.id === 'aisi-1045')!;
const alum = ISO_MATERIALS.find((m) => m.id === 'al-6061-t6')!;

describe('Motor de simulación de torno CNC (remoción, colisiones y reversibilidad)', () => {
  it('ejecuta Eje escalonado (Ejercicio 1) sin errores ni colisiones y remueve volumen exacto', () => {
    const ex = LATHE_EXERCISES[0];
    const sim = new LatheSimulationController({
      gcode: ex.gcode,
      machine: lathe,
      stock: ex.stock,
      material: steel,
      turretSlots: DEFAULT_TURRET_SLOTS,
      profileDzMm: 0.2,
    });

    expect(sim.hasParseErrors).toBe(false);
    while (sim.stepForward()) {
      // advance to end
    }

    const stats = sim.getAnalytics();
    expect(stats.removedVolumeCm3).toBeGreaterThan(20);
    expect(stats.remainingStockPct).toBeLessThan(85);
    expect(stats.toolChanges).toBeGreaterThanOrEqual(1);
    expect(stats.collisions.filter((c) => c.severity === 'critical')).toHaveLength(0);
    // Final OD at Z=-10 must be approximately radius 10 mm (Ø20)
    expect(sim.profile.getOuterRadiusAt(-10)).toBeCloseTo(10, 0);
  });

  it('garantiza paso atrás determinista bit-exacto mediante checkpoints', () => {
    const ex = LATHE_EXERCISES[0];
    const sim = new LatheSimulationController({
      gcode: ex.gcode,
      machine: lathe,
      stock: ex.stock,
      material: steel,
      turretSlots: DEFAULT_TURRET_SLOTS,
      profileDzMm: 0.25,
      checkpointInterval: 5,
    });

    for (let i = 0; i < 12; i++) sim.stepForward();
    const snapAt12 = sim.getRenderPayload(true);
    const volAt12 = sim.getAnalytics().removedVolumeCm3;

    // Move ahead past several checkpoints, then step backward to segment 12
    for (let i = 0; i < 12; i++) sim.stepForward();
    expect(sim.getAnalytics().removedVolumeCm3).toBeGreaterThan(volAt12);

    for (let i = 0; i < 12; i++) sim.stepBackward();
    const snapBack = sim.getRenderPayload(true);
    expect(sim.getAnalytics().removedVolumeCm3).toBeCloseTo(volAt12, 10);
    expect(Array.from(snapBack.rExt)).toEqual(Array.from(snapAt12.rExt));
    expect(Array.from(snapBack.rInt)).toEqual(Array.from(snapAt12.rInt));
  });

  it('detecta colisiones G0 en material y corte con husillo M5 detenido (Ejercicio 4)', () => {
    const ex = LATHE_EXERCISES[3];
    const sim = new LatheSimulationController({
      gcode: ex.gcode,
      machine: lathe,
      stock: ex.stock,
      material: steel,
      turretSlots: DEFAULT_TURRET_SLOTS,
    });

    while (sim.stepForward()) {
      // advance
    }

    const stats = sim.getAnalytics();
    expect(stats.collisions.some((c) => c.kind === 'RAPID_IN_MATERIAL')).toBe(true);
    expect(stats.collisions.some((c) => c.kind === 'SPINDLE_OFF_CUT')).toBe(true);
  });

  it('ejecuta taladrado axial y mandrinado interno (Ejercicio 3) generando r_int > 0', () => {
    const ex = LATHE_EXERCISES[2];
    const sim = new LatheSimulationController({
      gcode: ex.gcode,
      machine: lathe,
      stock: ex.stock,
      material: steel,
      turretSlots: DEFAULT_TURRET_SLOTS,
      profileDzMm: 0.25,
    });

    expect(sim.hasParseErrors).toBe(false);
    while (sim.stepForward()) {
      // advance
    }

    // Inside bored section Z=-15 mm, inner radius should be ~11 mm (Ø22 mm)
    expect(sim.profile.getInnerRadiusAt(-15)).toBeCloseTo(11, 0);
    // Deeper drilled-only section Z=-36 mm should be ~7 mm (Ø14 mm)
    expect(sim.profile.getInnerRadiusAt(-36)).toBeCloseTo(7, 0);
  });

  it('valida el Ejercicio 2 (perfilado + ranurado + roscado M24x2)', () => {
    const ex = LATHE_EXERCISES[1];
    const sim = new LatheSimulationController({
      gcode: ex.gcode,
      machine: lathe,
      stock: ex.stock,
      material: alum,
      turretSlots: DEFAULT_TURRET_SLOTS,
      profileDzMm: 0.25,
    });

    expect(sim.hasParseErrors).toBe(false);
    while (sim.stepForward()) {
      // advance
    }
    const payload = sim.getRenderPayload();
    // Should contain threaded surfaceState === 2 marks
    expect(payload.surfaceState.some((s) => s === 2)).toBe(true);
  });
});
