import { describe, expect, it } from 'vitest';
import {
  buildLatheToolGeometry2D,
  parseIso1832,
  parseIso5608,
  validateInsertHolderCompatibility,
} from '../../src/engine/tool-geometry';

describe('Decodificadores ISO 1832 / ISO 5608 y validación de compatibilidad', () => {
  it('decodifica exactamente CNMG 120408 y CCMT 09T304', () => {
    const cnmg = parseIso1832('CNMG 120408');
    expect(cnmg.shapeCode).toBe('C');
    expect(cnmg.includedAngleDeg).toBe(80);
    expect(cnmg.clearanceCode).toBe('N');
    expect(cnmg.clearanceAngleDeg).toBe(0);
    expect(cnmg.polarity).toBe('negative');
    expect(cnmg.doubleSided).toBe(true);
    expect(cnmg.IC).toBeCloseTo(12.7, 3);
    expect(cnmg.S).toBeCloseTo(4.76, 3);
    expect(cnmg.RE).toBeCloseTo(0.8, 3);

    const ccmt = parseIso1832('CCMT 09T304');
    expect(ccmt.shapeCode).toBe('C');
    expect(ccmt.clearanceCode).toBe('C');
    expect(ccmt.clearanceAngleDeg).toBe(7);
    expect(ccmt.polarity).toBe('positive');
    expect(ccmt.doubleSided).toBe(false);
    expect(ccmt.IC).toBeCloseTo(9.525, 3);
    expect(ccmt.S).toBeCloseTo(3.97, 3);
    expect(ccmt.RE).toBeCloseTo(0.4, 3);
  });

  it('decodifica exactamente PCLNR 2525M 12, SCLCR 2020K 09 y barra S16Q-SCLCR 09', () => {
    const pclnr = parseIso5608('PCLNR 2525M 12');
    expect(pclnr.clampingCode).toBe('P');
    expect(pclnr.shapeCode).toBe('C');
    expect(pclnr.KAPR).toBe(95);
    expect(pclnr.clearanceCode).toBe('N');
    expect(pclnr.handCode).toBe('R');
    expect(pclnr.HF).toBe(25);
    expect(pclnr.B).toBe(25);
    expect(pclnr.OAL).toBe(150);
    expect(pclnr.sizeCode).toBe('12');

    const sclcr = parseIso5608('SCLCR 2020K 09');
    expect(sclcr.clampingCode).toBe('S');
    expect(sclcr.KAPR).toBe(95);
    expect(sclcr.clearanceCode).toBe('C');
    expect(sclcr.HF).toBe(20);
    expect(sclcr.B).toBe(20);
    expect(sclcr.OAL).toBe(125);
    expect(sclcr.sizeCode).toBe('09');

    const bar = parseIso5608('S16Q-SCLCR 09');
    expect(bar.isInternal).toBe(true);
    expect(bar.HF).toBe(16);
    expect(bar.OAL).toBe(180);
    expect(bar.defaultTipQuadrant).toBe(2);
  });

  it('acepta pares compatibles CNMG+PCLNR y CCMT+SCLCR', () => {
    expect(
      validateInsertHolderCompatibility(parseIso1832('CNMG 120408'), parseIso5608('PCLNR 2525M 12')),
    ).toEqual({ compatible: true, issues: [] });

    expect(
      validateInsertHolderCompatibility(parseIso1832('CCMT 09T304'), parseIso5608('SCLCR 2020K 09')),
    ).toEqual({ compatible: true, issues: [] });
  });

  it('rechaza incompatibilidades de forma, incidencia/polaridad, sujeción y tamaño con mensajes claros', () => {
    // 1. Forma incompatible (D vs C)
    const shapeMismatch = validateInsertHolderCompatibility(
      parseIso1832('DNMG 150608'),
      parseIso5608('PCLNR 2525M 12'),
    );
    expect(shapeMismatch.compatible).toBe(false);
    expect(shapeMismatch.issues.some((i) => i.kind === 'shape')).toBe(true);

    // 2. Incidencia/polaridad y sujeción incompatibles (CCMT positivo vs PCLNR negativo)
    const polarityMismatch = validateInsertHolderCompatibility(
      parseIso1832('CCMT 09T304'),
      parseIso5608('PCLNR 2525M 12'),
    );
    expect(polarityMismatch.compatible).toBe(false);
    expect(polarityMismatch.issues.some((i) => i.kind === 'clearance-polarity')).toBe(true);
    expect(polarityMismatch.issues.some((i) => i.kind === 'clamping-hole')).toBe(true);

    // 3. Tamaño incompatible (06 vs 09)
    const sizeMismatch = validateInsertHolderCompatibility(
      parseIso1832('CCMT 060204'),
      parseIso5608('SCLCR 2020K 09'),
    );
    expect(sizeMismatch.compatible).toBe(false);
    expect(sizeMismatch.issues.some((i) => i.kind === 'size')).toBe(true);
    expect(sizeMismatch.issues[0].message.length).toBeGreaterThan(20);
  });

  it('genera arco circular RE real y vástago con cajera sin atravesar el inserto', () => {
    const geom = buildLatheToolGeometry2D(
      parseIso1832('CNMG 120408'),
      parseIso5608('PCLNR 2525M 12'),
    );
    expect(geom.cuttingZone.length).toBeGreaterThan(10);
    expect(geom.nonCuttingBody.length).toBe(6);
    expect(geom.holeCenter.y).toBeGreaterThan(0);
    expect(geom.isInternal).toBe(false);
    // Theoretical sharp tip (0,0) must lie outside rounded nose radius RE
    const closestDist = Math.min(...geom.cuttingZone.map((pt) => Math.hypot(pt.x, pt.y)));
    expect(closestDist).toBeGreaterThan(0.1);
  });
});
