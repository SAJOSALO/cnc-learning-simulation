import { describe, expect, it } from 'vitest';
import {
  createKinematicModel,
  degToRad,
  determinant3x3,
  g18ArcSenseSign,
  inchToMm,
  isoPointToThree,
  isoToThreeMatrix,
  latheProgramXToRadius,
  mcsToWcs,
  mmToInch,
  radiusToLatheProgramX,
  threePointToIso,
  wcsToMcs,
} from '../../src/engine/kinematics';

const EPS = 1e-6;

describe('Cinemática, unidades canónicas y mapeo ISO <-> Three.js', () => {
  it('convierte pulgadas (G20) <-> mm con exactitud 25.4', () => {
    expect(inchToMm(1)).toBeCloseTo(25.4, 12);
    expect(mmToInch(inchToMm(3.125))).toBeCloseTo(3.125, 12);
  });

  it('mantiene det(M) = +1 (rotación pura derecha) en torno rear, torno front y fresado', () => {
    expect(determinant3x3(isoToThreeMatrix('lathe', 'rear'))).toBeCloseTo(1, 12);
    expect(determinant3x3(isoToThreeMatrix('lathe', 'front'))).toBeCloseTo(1, 12);
    expect(determinant3x3(isoToThreeMatrix('mill-3-axis'))).toBeCloseTo(1, 12);
    expect(determinant3x3(isoToThreeMatrix('mill-5-axis'))).toBeCloseTo(1, 12);
  });

  it('cumple ida y vuelta MCS <-> WCS <-> Three.js con tolerancia < 1e-6 mm', () => {
    const samplePoints = [
      { x: 0, y: 0, z: 0 },
      { x: 25.4, y: -12.7, z: 110.5 },
      { x: -18.25, y: 44.9, z: -63.1 },
    ];
    const wcsOffset = { x: 12.5, y: -3.2, z: 162.0 };

    const configs: Array<{ kind: 'lathe' | 'mill-3-axis' | 'mill-5-axis'; side?: 'rear' | 'front' }> = [
      { kind: 'lathe', side: 'rear' },
      { kind: 'lathe', side: 'front' },
      { kind: 'mill-3-axis' },
      { kind: 'mill-5-axis' },
    ];

    for (const cfg of configs) {
      for (const pWcs of samplePoints) {
        const pMcs = wcsToMcs(pWcs, wcsOffset);
        const pThree = isoPointToThree(pMcs, cfg.kind, cfg.side);
        const pMcsBack = threePointToIso(pThree, cfg.kind, cfg.side);
        const pWcsBack = mcsToWcs(pMcsBack, wcsOffset);

        expect(Math.abs(pWcsBack.x - pWcs.x)).toBeLessThan(EPS);
        expect(Math.abs(pWcsBack.y - pWcs.y)).toBeLessThan(EPS);
        expect(Math.abs(pWcsBack.z - pWcs.z)).toBeLessThan(EPS);
      }
    }
  });

  it('mapea coordenadas exactas según convención de ADR-001', () => {
    const p = { x: 10, y: 20, z: 30 };
    expect(isoPointToThree(p, 'lathe', 'rear')).toEqual({ x: 30, y: 10, z: 20 });
    expect(isoPointToThree(p, 'lathe', 'front')).toEqual({ x: 30, y: -10, z: -20 });
    expect(isoPointToThree(p, 'mill-3-axis')).toEqual({ x: 10, y: 30, z: -20 });
  });

  it('convierte X diametral vs radial e invierte signo de arcos G18 entre rear y front', () => {
    expect(latheProgramXToRadius(40, 'diameter')).toBe(20);
    expect(radiusToLatheProgramX(20, 'diameter')).toBe(40);
    expect(latheProgramXToRadius(20, 'radius')).toBe(20);
    expect(g18ArcSenseSign('G2', 'rear')).toBe(-g18ArcSenseSign('G2', 'front'));
    expect(g18ArcSenseSign('G3', 'rear')).toBe(-g18ArcSenseSign('G3', 'front'));
  });

  it('evalúa cadena cinemática de doble rama en 5 ejes trunnion A/C (rotación pieza)', () => {
    const model = createKinematicModel('mill-5-axis');
    const result = model.evaluate(
      { x: 0, y: 50, z: 100, a: degToRad(90), b: 0, c: 0 },
      { x: 0, y: 0, z: 0 },
    );
    // Rotating workpiece +90° around X rotates +Y -> +Z, so MCS (0,50,100) expressed in WCS is (0,100,-50)
    expect(result.tipInWcs.x).toBeCloseTo(0, 6);
    expect(result.tipInWcs.y).toBeCloseTo(100, 6);
    expect(result.tipInWcs.z).toBeCloseTo(-50, 6);
  });
});
