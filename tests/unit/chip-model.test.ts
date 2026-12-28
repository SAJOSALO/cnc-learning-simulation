import { describe, expect, it } from 'vitest';
import { computeChipVisualParams } from '../../src/engine/material-removal/chipModel';

describe('computeChipVisualParams — virutas físicas sin datos ficticios', () => {
  it('permanece inactivo en rápidos o husillo apagado', () => {
    expect(
      computeChipVisualParams({
        isCutting: false,
        spindleActive: true,
        instantMrrCm3Min: 12,
        feedMmRev: 0.25,
        depthOfCutMm: 1.5,
        vcMMin: 180,
        coolantOn: false,
        isoGroup: 'P',
        machinedColorHex: '#cbd5e1',
      }).active,
    ).toBe(false);

    expect(
      computeChipVisualParams({
        isCutting: true,
        spindleActive: false,
        instantMrrCm3Min: 12,
        feedMmRev: 0.25,
        depthOfCutMm: 1.5,
        vcMMin: 180,
        coolantOn: false,
        isoGroup: 'P',
        machinedColorHex: '#cbd5e1',
      }).active,
    ).toBe(false);
  });

  it('usa rizos continuos en ISO P/M/N y viruta corta en ISO K/H', () => {
    const steel = computeChipVisualParams({
      isCutting: true,
      spindleActive: true,
      instantMrrCm3Min: 15,
      feedMmRev: 0.25,
      depthOfCutMm: 2,
      vcMMin: 200,
      coolantOn: false,
      isoGroup: 'P',
      machinedColorHex: '#cbd5e1',
    });
    const castIron = computeChipVisualParams({
      isCutting: true,
      spindleActive: true,
      instantMrrCm3Min: 15,
      feedMmRev: 0.25,
      depthOfCutMm: 2,
      vcMMin: 160,
      coolantOn: true,
      isoGroup: 'K',
      machinedColorHex: '#64748b',
    });

    expect(steel.active).toBe(true);
    expect(steel.shape).toBe('curled-ribbon');
    expect(steel.heatTintFactor).toBeGreaterThan(0);

    expect(castIron.active).toBe(true);
    expect(castIron.shape).toBe('short-arc');
    expect(castIron.heatTintFactor).toBe(0);
  });

  it('escala la tasa de emisión monotónicamente con MRR', () => {
    const low = computeChipVisualParams({
      isCutting: true,
      spindleActive: true,
      instantMrrCm3Min: 2,
      feedMmRev: 0.1,
      depthOfCutMm: 0.5,
      vcMMin: 140,
      coolantOn: true,
      isoGroup: 'N',
      machinedColorHex: '#e2e8f0',
    });
    const high = computeChipVisualParams({
      isCutting: true,
      spindleActive: true,
      instantMrrCm3Min: 35,
      feedMmRev: 0.3,
      depthOfCutMm: 2.5,
      vcMMin: 220,
      coolantOn: true,
      isoGroup: 'N',
      machinedColorHex: '#e2e8f0',
    });
    expect(high.emitRatePerSec).toBeGreaterThan(low.emitRatePerSec);
    expect(high.sizeScale).toBeGreaterThan(low.sizeScale);
  });
});
