import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MILL_TOOLS,
  ISO_MATERIALS,
  MACHINE_PRESETS,
  MILL_5X_EXERCISES,
} from '../../src/data';
import {
  computeToolAxisWcs,
  evaluateMill5xEnclosureBounds,
  Mill5AxisSimulationController,
  multiplyMat4,
  parseMillGcode,
  rotationXMat4,
  rotationZMat4,
  transformPoint,
} from '../../src/engine';

const umc750 = MACHINE_PRESETS.find((m) => m.id === 'mill-cnc-5x-ac')!;

describe('Haas UMC-750 5-Axis A/C Trunnion Headless Core', () => {
  it('computes exact tool axis unit vector satisfying RotX(A) * RotZ(C) * u_wcs === (0, 0, 1)', () => {
    const cases: [number, number][] = [
      [0, 0],
      [35, 0],
      [35, 90],
      [42, 180],
      [28, 270],
      [-25, 135],
    ];
    for (const [aDeg, cDeg] of cases) {
      const a = (aDeg * Math.PI) / 180;
      const c = (cDeg * Math.PI) / 180;
      const u = computeToolAxisWcs(a, c);
      const rot = multiplyMat4(rotationXMat4(a), rotationZMat4(c));
      const world = transformPoint(rot, u);
      expect(world.x).toBeCloseTo(0, 6);
      expect(world.y).toBeCloseTo(0, 6);
      expect(world.z).toBeCloseTo(1, 6);
    }
  });

  it('accepts G43.4, A, C when allowRotaryAxes is true and rejects them on 3-axis', () => {
    const code = 'G21 G17 G90 G54\nT04 M6\nG43.4 H04\nS6000 M3\nG0 X0 Y0 Z40 A35 C90\n';
    const ok5x = parseMillGcode(code, { allowRotaryAxes: true });
    expect(ok5x.hasErrors).toBe(false);

    const err3x = parseMillGcode(code, { allowRotaryAxes: false });
    expect(err3x.hasErrors).toBe(true);
    expect(err3x.diagnostics.some((d) => d.code === 'TCPC_NOT_ALLOWED')).toBe(true);
    expect(err3x.diagnostics.some((d) => d.code === 'ROTARY_AXIS_NOT_ALLOWED')).toBe(true);
  });

  it('compiles and runs all 3 UMC-750 5-axis exercises with zero errors, zero collisions, and progressive 3D removal', () => {
    for (const ex of MILL_5X_EXERCISES) {
      const mat = ISO_MATERIALS.find((m) => m.id === ex.stock.materialId) ?? ISO_MATERIALS[0];
      const ctrl = new Mill5AxisSimulationController({
        gcode: ex.gcode,
        machine: umc750,
        stock: ex.stock,
        material: mat,
        tools: DEFAULT_MILL_TOOLS,
        voxelSizeMm: 2.2,
      });
      expect(ctrl.hasParseErrors, `${ex.id} parse errors`).toBe(false);

      ctrl.advanceToTime(ctrl.plan.totalDurationSec * 0.45);
      const midVol = ctrl.getAnalytics().removedVolumeCm3;
      expect(midVol, `${ex.id} mid removal`).toBeGreaterThan(0.2);

      ctrl.seekToTime(ctrl.plan.totalDurationSec);
      const end = ctrl.getAnalytics();
      expect(end.collisionCount, `${ex.id} collisions`).toBe(0);
      expect(end.removedVolumeCm3, `${ex.id} total removal`).toBeGreaterThan(4);
      expect(end.removedVolumeCm3).toBeGreaterThan(midVol);
    }
  });

  it('restores exact removed volume on stepBackward()', () => {
    const ex = MILL_5X_EXERCISES[0];
    const ctrl = new Mill5AxisSimulationController({
      gcode: ex.gcode,
      machine: umc750,
      stock: ex.stock,
      material: ISO_MATERIALS[1],
      voxelSizeMm: 2.4,
    });
    for (let i = 0; i < 10; i++) ctrl.stepForward();
    const vol10 = ctrl.getAnalytics().removedVolumeCm3;
    ctrl.stepForward();
    ctrl.stepForward();
    ctrl.stepBackward();
    ctrl.stepBackward();
    expect(ctrl.getAnalytics().removedVolumeCm3).toBeCloseTo(vol10, 6);
  });

  it('detects RAPID_IN_MATERIAL, TABLE_COLLISION, and rotary AXIS_LIMIT_EXCEEDED', () => {
    const ex = MILL_5X_EXERCISES[0];
    const bad = [
      'G21 G17 G90 G54',
      'T02 M6',
      'G43.4 H02',
      'G0 Z40 A0 C0',
      'G0 X0 Y0 Z-10.0',
      'S4000 M3',
      'G1 Z-50.0 F300',
      'G0 Z40 A135.0',
    ].join('\n');
    const ctrl = new Mill5AxisSimulationController({
      gcode: bad,
      machine: umc750,
      stock: ex.stock,
      material: ISO_MATERIALS[1],
      voxelSizeMm: 2.4,
    });
    ctrl.seekToTime(ctrl.plan.totalDurationSec);
    const kinds = new Set(ctrl.getAnalytics().collisions.map((c) => c.kind));
    expect(kinds.has('RAPID_IN_MATERIAL')).toBe(true);
    expect(kinds.has('TABLE_COLLISION')).toBe(true);
    expect(kinds.has('AXIS_LIMIT_EXCEEDED')).toBe(true);
  });

  it('evaluates Haas UMC-750 enclosure bounds across tilted trunnion poses', () => {
    const st = MILL_5X_EXERCISES[0].stock;
    expect(evaluateMill5xEnclosureBounds(umc750, st, 0, 0, 35, 0, 0).inside).toBe(true);
    expect(evaluateMill5xEnclosureBounds(umc750, st, 0, 20, 20, (35 * Math.PI) / 180, Math.PI / 2).inside).toBe(true);
    expect(evaluateMill5xEnclosureBounds(umc750, st, 0, 0, 20, (140 * Math.PI) / 180, 0).inside).toBe(false);
  });

  it('runs a high-resolution 1.1 mm voxelSizeMm UMC-750 smoke test with zero collisions', () => {
    const ex = MILL_5X_EXERCISES[0];
    const mat = ISO_MATERIALS.find((m) => m.id === ex.stock.materialId) ?? ISO_MATERIALS[0];
    const ctrl = new Mill5AxisSimulationController({
      gcode: ex.gcode,
      machine: umc750,
      stock: ex.stock,
      material: mat,
      tools: DEFAULT_MILL_TOOLS,
      voxelSizeMm: 1.1,
    });
    expect(ctrl.hasParseErrors).toBe(false);
    ctrl.seekToTime(ctrl.plan.totalDurationSec);
    const analytics = ctrl.getAnalytics();
    expect(analytics.collisionCount).toBe(0);
    expect(analytics.removedVolumeCm3).toBeGreaterThan(4);
  });
});
