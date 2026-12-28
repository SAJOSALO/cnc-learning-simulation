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

  it('remueve material de forma progresiva y continua en sincronía con el avance de la herramienta', () => {
    const ex = LATHE_EXERCISES[0];
    const sim = new LatheSimulationController({
      gcode: ex.gcode,
      machine: lathe,
      stock: ex.stock,
      material: steel,
      turretSlots: DEFAULT_TURRET_SLOTS,
      profileDzMm: 0.2,
      checkpointInterval: 6,
    });

    // Locate the first long external longitudinal turning pass (Z travel > 30 mm)
    const longPass = sim.plan.segments.find(
      (seg) =>
        seg.kind === 'linear' &&
        seg.spindleDir !== 'off' &&
        Math.abs(seg.endZ - seg.startZ) > 30,
    );
    expect(longPass).toBeDefined();
    const seg = longPass!;

    // Advance exactly to the start of the long pass
    sim.advanceToTime(seg.startTimeSec);
    const v0 = sim.getAnalytics().removedVolumeCm3;

    const sampleVol = (frac: number) => {
      const t = seg.startTimeSec + seg.durationSec * frac;
      sim.advanceToTime(t);
      const a = sim.getAnalytics();
      // Check raw stock ahead of current cutting tip (more negative Z than tip) remains untouched
      if (frac > 0.1 && frac < 0.9) {
        const aheadZ = a.currentZMm - 4;
        const behindZ = a.currentZMm + 4;
        expect(sim.profile.getOuterRadiusAt(aheadZ)).toBeCloseTo(ex.stock.diameter / 2, 1);
        expect(sim.profile.getOuterRadiusAt(behindZ)).toBeLessThan(ex.stock.diameter / 2 - 0.5);
      }
      return a.removedVolumeCm3;
    };

    const v25 = sampleVol(0.25);
    const v50 = sampleVol(0.5);
    const v75 = sampleVol(0.75);
    const v100 = sampleVol(1.0);

    expect(v25).toBeGreaterThan(v0);
    expect(v50).toBeGreaterThan(v25);
    expect(v75).toBeGreaterThan(v50);
    expect(v100).toBeGreaterThan(v75);
    expect(sim.getAnalytics().collisions.filter((c) => c.severity === 'critical')).toHaveLength(0);

    // Compare continuous end-of-segment profile against clean discrete stepForward replay
    const contSnap = Array.from(sim.getRenderPayload().rExt);
    const discrete = new LatheSimulationController({
      gcode: ex.gcode,
      machine: lathe,
      stock: ex.stock,
      material: steel,
      turretSlots: DEFAULT_TURRET_SLOTS,
      profileDzMm: 0.2,
      checkpointInterval: 6,
    });
    for (let i = 0; i <= seg.index; i++) discrete.stepForward();
    const discSnap = Array.from(discrete.getRenderPayload().rExt);
    expect(contSnap.length).toBe(discSnap.length);
    let maxDiffMm = 0;
    for (let i = 0; i < contSnap.length; i++) {
      maxDiffMm = Math.max(maxDiffMm, Math.abs(contSnap[i] - discSnap[i]));
    }
    expect(maxDiffMm).toBeLessThan(1e-3);

    // Backward fractional seekToTime must restore exact un-carved stock ahead of target Z
    const backT = seg.startTimeSec + seg.durationSec * 0.25;
    sim.seekToTime(backT);
    const backA = sim.getAnalytics();
    expect(backA.removedVolumeCm3).toBeCloseTo(v25, 6);
    expect(sim.profile.getOuterRadiusAt(backA.currentZMm - 4)).toBeCloseTo(ex.stock.diameter / 2, 1);
  });

  it('no duplica eventos de colisión al avanzar en múltiples sub-pasos fraccionarios', () => {
    const ex = LATHE_EXERCISES[3];
    const cont = new LatheSimulationController({
      gcode: ex.gcode,
      machine: lathe,
      stock: ex.stock,
      material: steel,
      turretSlots: DEFAULT_TURRET_SLOTS,
    });
    const steps = 60;
    const total = cont.plan.totalDurationSec;
    for (let i = 1; i <= steps; i++) {
      cont.advanceToTime((total * i) / steps);
    }

    const disc = new LatheSimulationController({
      gcode: ex.gcode,
      machine: lathe,
      stock: ex.stock,
      material: steel,
      turretSlots: DEFAULT_TURRET_SLOTS,
    });
    while (disc.stepForward()) {
      // advance
    }
    expect(cont.getAnalytics().collisionCount).toBe(disc.getAnalytics().collisionCount);
  });
});
