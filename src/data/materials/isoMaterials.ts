import { MaterialISOSchema, type MaterialISO } from '../schemas/material.schema';

const DISCLAIMER =
  'Referencia educativa orientativa. Verifique siempre catálogos del fabricante de insertos y rigidez real del montaje.';

const RAW_MATERIALS: readonly MaterialISO[] = [
  {
    id: 'aisi-1045',
    name: 'Acero al carbono AISI 1045',
    isoGroup: 'P',
    hardnessHB: '170–210 HB',
    vcMin: 120,
    vcMax: 260,
    fMin: 0.08,
    fMax: 0.4,
    apMin: 0.25,
    apMax: 4.0,
    // Groover Table 20.2: carbon steel 150-200 HB => 1.6 J/mm³ (1600 MPa), 201-250 HB => 2.2 J/mm³ (2200 MPa)
    kcRefMpa: 2000,
    kienzle: { kc1_1: 1800, mc: 0.25 },
    coolantRecommended: true,
    colorHex: '#9BA6B2',
    machinedColorHex: '#D8E0E8',
    referenceSource: 'Groover (5.ª ed.), Tabla 20.2 (acero al carbono 150–250 HB: 1.6–2.2 J/mm³)',
    referenceDisclaimer: DISCLAIMER,
  },
  {
    id: 'al-6061-t6',
    name: 'Aluminio 6061-T6',
    isoGroup: 'N',
    hardnessHB: '90–100 HB',
    vcMin: 250,
    vcMax: 600,
    fMin: 0.08,
    fMax: 0.45,
    apMin: 0.25,
    apMax: 5.0,
    // Groover Table 20.2: aluminum alloys 100-150 HB => 0.8 J/mm³ (800 MPa); pure Al 0.7 J/mm³
    kcRefMpa: 750,
    kienzle: { kc1_1: 700, mc: 0.23 },
    coolantRecommended: true,
    colorHex: '#BCC6D1',
    machinedColorHex: '#EEF2F6',
    referenceSource: 'Groover (5.ª ed.), Tabla 20.2 (aluminio y aleaciones: 0.7–0.8 J/mm³)',
    referenceDisclaimer: DISCLAIMER,
  },
  {
    id: 'aisi-304',
    name: 'Acero inoxidable AISI 304',
    isoGroup: 'M',
    hardnessHB: '150–200 HB',
    vcMin: 90,
    vcMax: 190,
    fMin: 0.08,
    fMax: 0.3,
    apMin: 0.25,
    apMax: 3.0,
    kcRefMpa: 2800,
    kienzle: { kc1_1: 2100, mc: 0.25 },
    coolantRecommended: true,
    colorHex: '#A5B0BA',
    machinedColorHex: '#E2E8EE',
    referenceSource: 'Groover (5.ª ed.), Tabla 20.2 (acero inoxidable 150–250 HB: 2.8 J/mm³)',
    referenceDisclaimer: DISCLAIMER,
  },
  {
    id: 'gg25-cast-iron',
    name: 'Fundición gris GG25',
    isoGroup: 'K',
    hardnessHB: '175–220 HB',
    vcMin: 110,
    vcMax: 240,
    fMin: 0.1,
    fMax: 0.45,
    apMin: 0.3,
    apMax: 4.0,
    kcRefMpa: 1350,
    kienzle: { kc1_1: 1200, mc: 0.28 },
    coolantRecommended: false,
    colorHex: '#6F7780',
    machinedColorHex: '#A8B1B8',
    referenceSource: 'Groover (5.ª ed.), Tabla 20.2 (fundición gris 125–250 HB: 1.1–1.6 J/mm³)',
    referenceDisclaimer: DISCLAIMER,
  },
];

export const ISO_MATERIALS: readonly MaterialISO[] = RAW_MATERIALS.map((m) =>
  MaterialISOSchema.parse(m),
);

export function getMaterialById(id: string): MaterialISO | undefined {
  return ISO_MATERIALS.find((m) => m.id === id);
}
