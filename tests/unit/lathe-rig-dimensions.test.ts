import { describe, expect, it } from 'vitest';
import { MACHINE_PRESETS } from '../../src/data/machines/presets';
import { DEFAULT_TURRET_SLOTS } from '../../src/data/tools/seedTools';
import { isoPointToThree } from '../../src/engine/kinematics/isoToThree';
import {
  applyLatheBedRoll,
  computeLatheMountGeometry,
  evaluateTurretClearance,
  evaluateTurretEnclosureBounds,
  LATHE_BED_SLANT_DEG,
  shouldAutoRetractTailstock,
} from '../../src/engine/kinematics/latheRigDimensions';
import { LatheRadialProfile } from '../../src/engine/material-removal/latheRadialProfile';

describe('computeLatheMountGeometry — acoplamiento exacto husillo/plato/mordazas/bancada', () => {
  const lathe = MACHINE_PRESETS.find((m) => m.id === 'lathe-cnc-2x')!;

  const stockCases = [
    { name: 'Estándar Ø40x100', kind: 'cylinder' as const, diameter: 40, length: 100, clampedLength: 24, endAllowance: 1, innerDiameter: 0, materialId: 'steel-1045' },
    { name: 'Barra corta Ø25x60', kind: 'cylinder' as const, diameter: 25, length: 60, clampedLength: 16, endAllowance: 0, innerDiameter: 0, materialId: 'steel-1045' },
    { name: 'Barra larga Ø65x180', kind: 'cylinder' as const, diameter: 65, length: 180, clampedLength: 32, endAllowance: 2, innerDiameter: 0, materialId: 'steel-1045' },
  ];

  for (const s of stockCases) {
    it(`garantiza 0 mm de aire en mordazas, datum alineado, husillo continuo y bancada completa (${s.name})`, () => {
      const m = computeLatheMountGeometry(lathe, s);
      const profile = new LatheRadialProfile(s, 0.25);

      expect(m.jawInnerRadiusMm).toBeCloseTo(s.diameter / 2, 5);
      expect(m.jawFrontZ).toBeCloseTo(profile.getExposedMinZ(), 5);
      expect(m.jawBackZ).toBeLessThan(m.chuckFrontZ);
      expect(m.spindleBridgeLengthMm).toBeGreaterThanOrEqual(20);
      expect(m.spindleBridgeStartZ).toBeCloseTo(m.headstockFrontZ, 5);
      expect(m.spindleBridgeEndZ).toBeCloseTo(m.chuckBackZ, 5);
      expect(m.bedMinZ).toBeLessThanOrEqual(m.headstockBackZ);
    });
  }

  it('auto-retrae contrapunto en mandrinado, taladrado o barra hueca', () => {
    const solid = { kind: 'cylinder' as const, diameter: 40, length: 100, clampedLength: 24, endAllowance: 1, innerDiameter: 0, materialId: 'steel-1045' };
    const hollow = { ...solid, innerDiameter: 16 };
    expect(shouldAutoRetractTailstock(solid, 'external-turning')).toBe(false);
    expect(shouldAutoRetractTailstock(solid, 'drilling')).toBe(true);
    expect(shouldAutoRetractTailstock(solid, 'boring')).toBe(true);
    expect(shouldAutoRetractTailstock(hollow, 'external-turning')).toBe(true);
  });
});

describe('applyLatheBedRoll — rotación pura derecha de bancada inclinada 35° / frontal horizontal', () => {
  it('conserva longitud euclidiana y proyecta +X_iso al costado trasero 35° (rear) y horizontal frontal (front)', () => {
    const ptIso = { x: 20, y: 0, z: -10 };
    const rearThree = isoPointToThree(ptIso, 'lathe', 'rear');
    const rearRolled = applyLatheBedRoll(rearThree, 'rear');
    expect(Math.hypot(rearRolled.x, rearRolled.y, rearRolled.z)).toBeCloseTo(
      Math.hypot(ptIso.x, ptIso.y, ptIso.z),
      8,
    );
    expect(rearRolled.x).toBeCloseTo(-10, 8);
    expect(rearRolled.z).toBeLessThan(0);
    expect(rearRolled.y).toBeGreaterThan(0);
    expect(Math.abs(rearRolled.z)).toBeGreaterThan(rearRolled.y);
    const angleDeg = (Math.atan2(rearRolled.y, -rearRolled.z) * 180) / Math.PI;
    expect(angleDeg).toBeCloseTo(LATHE_BED_SLANT_DEG, 6);

    const frontThree = isoPointToThree(ptIso, 'lathe', 'front');
    const frontRolled = applyLatheBedRoll(frontThree, 'front');
    expect(Math.hypot(frontRolled.x, frontRolled.y, frontRolled.z)).toBeCloseTo(
      Math.hypot(ptIso.x, ptIso.y, ptIso.z),
      8,
    );
    expect(frontRolled.x).toBeCloseTo(-10, 8);
    expect(frontRolled.y).toBeCloseTo(0, 8);
    expect(frontRolled.z).toBeCloseTo(20, 8);
  });
});

describe('evaluateTurretClearance — cero colisiones estructurales en torreta BMT de 12 estaciones', () => {
  const lathe = MACHINE_PRESETS.find((m) => m.id === 'lathe-cnc-2x')!;
  const stock = {
    kind: 'cylinder' as const,
    materialId: 'aisi-1045',
    diameter: 40,
    length: 100,
    clampedLength: 24,
    endAllowance: 1,
    innerDiameter: 0,
  };

  const criticalPoses = [
    { name: 'T01 Desbaste OD Z=-62', station: 1, x: 18, z: -62 },
    { name: 'T01 Refrentado X=0 Z=0', station: 1, x: 0, z: 0 },
    { name: 'T02 Acabado fino Z=-62', station: 2, x: 14, z: -62 },
    { name: 'T03 Ranurado Z=-30', station: 3, x: 12, z: -30 },
    { name: 'T04 Roscado Z=-40', station: 4, x: 13.5, z: -40 },
    { name: 'T05 Taladrado profundo Z=-50', station: 5, x: 0, z: -50 },
    { name: 'T06 Mandrinado interior Z=-40', station: 6, x: 10, z: -40 },
  ];

  for (const pose of criticalPoses) {
    it(`mantiene holgura positiva sin colisión de disco ni estaciones inactivas (${pose.name})`, () => {
      const report = evaluateTurretClearance(
        lathe,
        stock,
        pose.x,
        pose.z,
        pose.station,
        DEFAULT_TURRET_SLOTS,
      );
      expect(report.violations).toEqual([]);
      expect(report.clear).toBe(true);
      expect(report.minDiscClearanceMm).toBeGreaterThan(0);
    });
  }
});

describe('evaluateTurretEnclosureBounds — torreta y carro estrictamente dentro de la cabina Haas ST-20', () => {
  const lathe = MACHINE_PRESETS.find((m) => m.id === 'lathe-cnc-2x')!;
  const stdStock = {
    kind: 'cylinder' as const,
    materialId: 'aisi-1045',
    diameter: 40,
    length: 100,
    clampedLength: 24,
    endAllowance: 1,
    innerDiameter: 0,
  };
  const longStock = { ...stdStock, diameter: 65, length: 180, clampedLength: 32, endAllowance: 2 };
  const maxStock = { ...stdStock, diameter: 140, length: 260, clampedLength: 45, endAllowance: 2 };

  const poses = [
    { name: 'Estándar home radial', stock: stdStock, x: 55, z: 41, isAxial: false },
    { name: 'Estándar home axial', stock: stdStock, x: 55, z: 41, isAxial: true },
    { name: 'Estándar corte Z=-62', stock: stdStock, x: 18, z: -62, isAxial: false },
    { name: 'Estándar taladrado Z=-50', stock: stdStock, x: 0, z: -50, isAxial: true },
    { name: 'Estándar límite máx radial (X=110, Z=140)', stock: stdStock, x: 110, z: 140, isAxial: false },
    { name: 'Estándar límite máx axial (X=110, Z=140)', stock: stdStock, x: 110, z: 140, isAxial: true },
    { name: 'Larga home radial', stock: longStock, x: 74, z: 42, isAxial: false },
    { name: 'Larga home axial', stock: longStock, x: 74, z: 42, isAxial: true },
    { name: 'Máxima Ø140x260 radial', stock: maxStock, x: 82, z: 45, isAxial: false },
    { name: 'Máxima Ø140x260 límite Z=140 axial', stock: maxStock, x: 110, z: 140, isAxial: true },
  ];

  for (const p of poses) {
    it(`encierra completamente torreta/caja reductora/servo/carro (${p.name})`, () => {
      const report = evaluateTurretEnclosureBounds(lathe, p.stock, p.x, p.z, p.isAxial);
      expect(report.violations).toEqual([]);
      expect(report.inside).toBe(true);
    });
  }

  it('detecta violaciones si la torreta intenta salir por cualquier pared de la cabina', () => {
    const outRight = evaluateTurretEnclosureBounds(lathe, stdStock, 55, 220, true);
    expect(outRight.inside).toBe(false);
    expect(outRight.violations.length).toBeGreaterThan(0);

    const outLeft = evaluateTurretEnclosureBounds(lathe, stdStock, 0, -220, true);
    expect(outLeft.inside).toBe(false);
    expect(outLeft.violations.length).toBeGreaterThan(0);

    const outSaddle = evaluateTurretEnclosureBounds(lathe, stdStock, 180, 20, false);
    expect(outSaddle.inside).toBe(false);
    expect(outSaddle.violations.length).toBeGreaterThan(0);
  });
});
