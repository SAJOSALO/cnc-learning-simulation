import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MILL_TOOLS,
  ISO_MATERIALS,
  MACHINE_PRESETS,
  MILL_3X_EXERCISES,
} from '../../src/data';
import {
  defaultFormulaRegistry,
  evaluateMill3xEnclosureBounds,
  Mill3AxisSimulationController,
  parseMillGcode,
} from '../../src/engine';

const vf2 = MACHINE_PRESETS.find((m) => m.id === 'mill-cnc-3x')!;

describe('Haas VF-2 3-Axis Milling Headless Core', () => {
  it('parses G20 inches, G2/G3 arcs, G83 peck drilling, M6 Txx, and rejects unsupported codes', () => {
    const parsed = parseMillGcode(
      [
        'G20 G17 G90 G54',
        'T02 M6',
        'S3000 M3',
        'G0 X1.0 Y0.0 Z0.5',
        'G1 Z-0.2 F10.0',
        'G3 X1.0 Y0.0 I-1.0 J0.0',
        'G83 X0.0 Y0.0 Z-0.6 R0.1 Q0.2 F8.0',
        'G80',
        'G84 X0.0 Y0.0 Z-0.4',
        '#100 = 5',
      ].join('\n'),
    );

    expect(parsed.hasErrors).toBe(true);
    expect(parsed.diagnostics.some((d) => d.code === 'UNSUPPORTED_G_CODE' && d.line === 9)).toBe(true);
    expect(parsed.diagnostics.some((d) => d.code === 'UNSUPPORTED_MACRO' && d.line === 10)).toBe(true);

    const rapid = parsed.program.instructions.find((i) => i.kind === 'rapid');
    expect(rapid && rapid.kind === 'rapid' ? rapid.targetX : 0).toBeCloseTo(25.4, 2);
    expect(parsed.program.instructions.some((i) => i.kind === 'tool-change')).toBe(true);
    expect(parsed.program.instructions.some((i) => i.kind === 'arc')).toBe(true);
    // G83 with 0.7 in depth and 0.2 in peck emits multiple linear plunge moves
    const linearMoves = parsed.program.instructions.filter((i) => i.kind === 'linear');
    expect(linearMoves.length).toBeGreaterThanOrEqual(4);
  });

  it('compiles and runs all 3 VF-2 exercises with zero errors, zero collisions, and substantial removal', () => {
    for (const ex of MILL_3X_EXERCISES) {
      const mat = ISO_MATERIALS.find((m) => m.id === ex.stock.materialId) ?? ISO_MATERIALS[0];
      const ctrl = new Mill3AxisSimulationController({
        gcode: ex.gcode,
        machine: vf2,
        stock: ex.stock,
        material: mat,
        tools: DEFAULT_MILL_TOOLS,
        cellSizeMm: 1.0,
      });

      expect(ctrl.hasParseErrors, `${ex.id} parse errors`).toBe(false);
      expect(ctrl.plan.segments.length).toBeGreaterThan(5);

      const midTime = ctrl.plan.totalDurationSec * 0.45;
      ctrl.advanceToTime(midTime);
      const midRemoved = ctrl.getAnalytics().removedVolumeCm3;
      expect(midRemoved).toBeGreaterThan(0.5);

      ctrl.seekToTime(ctrl.plan.totalDurationSec);
      const endAnalytics = ctrl.getAnalytics();
      expect(endAnalytics.collisionCount, `${ex.id} collisions`).toBe(0);
      expect(endAnalytics.removedVolumeCm3, `${ex.id} total removal`).toBeGreaterThan(5);
      expect(endAnalytics.removedVolumeCm3).toBeGreaterThan(midRemoved);
    }
  });

  it('restores exact removed volume on stepBackward()', () => {
    const ex = MILL_3X_EXERCISES[0];
    const mat = ISO_MATERIALS.find((m) => m.id === ex.stock.materialId) ?? ISO_MATERIALS[0];
    const ctrl = new Mill3AxisSimulationController({
      gcode: ex.gcode,
      machine: vf2,
      stock: ex.stock,
      material: mat,
      cellSizeMm: 1.2,
    });

    for (let i = 0; i < 12; i++) ctrl.stepForward();
    const vol12 = ctrl.getAnalytics().removedVolumeCm3;
    ctrl.stepForward();
    ctrl.stepForward();
    ctrl.stepBackward();
    ctrl.stepBackward();
    expect(ctrl.getAnalytics().removedVolumeCm3).toBeCloseTo(vol12, 6);
  });

  it('detects RAPID_IN_MATERIAL, SPINDLE_OFF_CUT, and VISE_COLLISION', () => {
    const ex = MILL_3X_EXERCISES[0];
    const mat = ISO_MATERIALS[0];
    const badCode = [
      'G21 G17 G90 G54',
      'T02 M6',
      'G0 Z25',
      'G0 X0 Y0 Z-5.0',
      'G1 X15 Y0 F500',
      'S3000 M3',
      'G1 Z-40.0 F300',
    ].join('\n');

    const ctrl = new Mill3AxisSimulationController({
      gcode: badCode,
      machine: vf2,
      stock: ex.stock,
      material: mat,
      cellSizeMm: 1.5,
    });
    ctrl.seekToTime(ctrl.plan.totalDurationSec);
    const kinds = new Set(ctrl.getAnalytics().collisions.map((c) => c.kind));
    expect(kinds.has('RAPID_IN_MATERIAL')).toBe(true);
    expect(kinds.has('SPINDLE_OFF_CUT')).toBe(true);
    expect(kinds.has('VISE_COLLISION')).toBe(true);
  });

  it('registers all 8 Groover/Boothroyd milling formulas for mill-3-axis', () => {
    const list = defaultFormulaRegistry.listByMachine('mill-3-axis');
    expect(list.length).toBe(8);
    expect(defaultFormulaRegistry.evaluate('milling.spindle_rpm', { Vc: 200, Dc: 50 }).value).toBeCloseTo(1273.24, 1);
    expect(defaultFormulaRegistry.evaluate('milling.mrr', { ap: 4, ae: 12, vf: 800 }).value).toBeCloseTo(38.4, 3);
    expect(defaultFormulaRegistry.evaluate('milling.motor_power', { Pc: 1.7, eta: 0.85 }).value).toBeCloseTo(2.0, 4);
  });

  it('evaluates Haas VF-2 enclosure bounds cleanly across working corners', () => {
    const stock = MILL_3X_EXERCISES[0].stock;
    expect(evaluateMill3xEnclosureBounds(vf2, stock, 0, 0, 25).inside).toBe(true);
    expect(evaluateMill3xEnclosureBounds(vf2, stock, -60, -40, 60).inside).toBe(true);
    expect(evaluateMill3xEnclosureBounds(vf2, stock, 60, 40, -10).inside).toBe(true);
    expect(evaluateMill3xEnclosureBounds(vf2, stock, 300, 0, 25).inside).toBe(false);
  });

  it('guarantees every DEFAULT_MILL_TOOLS entry has CAT40/ER32 gauge clearance (OAL > APMX + 24)', () => {
    for (const tool of DEFAULT_MILL_TOOLS) {
      expect(tool.OAL, `${tool.id} OAL clearance`).toBeGreaterThan(tool.APMX + 24);
    }
  });

  it('runs a high-resolution 0.45 mm cellSizeMm VF-2 smoke test with zero collisions', () => {
    const ex = MILL_3X_EXERCISES[0];
    const mat = ISO_MATERIALS.find((m) => m.id === ex.stock.materialId) ?? ISO_MATERIALS[0];
    const ctrl = new Mill3AxisSimulationController({
      gcode: ex.gcode,
      machine: vf2,
      stock: ex.stock,
      material: mat,
      tools: DEFAULT_MILL_TOOLS,
      cellSizeMm: 0.45,
    });
    expect(ctrl.hasParseErrors).toBe(false);
    ctrl.seekToTime(ctrl.plan.totalDurationSec);
    const analytics = ctrl.getAnalytics();
    expect(analytics.collisionCount).toBe(0);
    expect(analytics.removedVolumeCm3).toBeGreaterThan(5);
  });
});
