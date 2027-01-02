import { MachineProfileSchema, type MachineProfile } from '../schemas/machine.schema';

const RAW_MACHINE_PRESETS: readonly MachineProfile[] = [
  {
    id: 'lathe-cnc-2x',
    name: 'Torno CNC 2 Ejes (Bancada Inclinada)',
    shortCode: 'TORNO-CNC',
    kind: 'lathe',
    status: 'active',
    description:
      'Torno CNC industrial de 2 ejes (X, Z) con torreta trasera de 12 posiciones (configurable a delantera para comparar con VirtLabs) y programación X diametral.',
    spindlePowerKw: 11,
    efficiency: 0.8,
    minRpm: 30,
    maxRpm: 4500,
    maxRapidMmMin: 15000,
    axisLimitsMm: {
      x: { min: -20, max: 220 },
      z: { min: -160, max: 350 },
    },
    turretSide: 'rear',
    xProgrammingMode: 'diameter',
    turretStations: 12,
    chuckOuterDiameterMm: 160,
    chuckBodyLengthMm: 62,
  },
  {
    id: 'mill-cnc-3x',
    name: 'Fresadora CNC Vertical 3 Ejes (Haas VF-2)',
    shortCode: 'VF-2 · 3X',
    kind: 'mill-3-axis',
    status: 'active',
    description:
      'Centro de mecanizado vertical de 3 ejes (X/Y/Z) con husillo CAT40 directo, cambiador SMTC lateral de 20 herramientas, prensa Kurt y remoción heightfield 2.5D continua.',
    spindlePowerKw: 22.4,
    efficiency: 0.85,
    minRpm: 50,
    maxRpm: 8100,
    maxRapidMmMin: 25400,
    axisLimitsMm: {
      x: { min: -381, max: 381 },
      y: { min: -203, max: 203 },
      z: { min: -160, max: 350 },
    },
  },
  {
    id: 'mill-cnc-5x-ac',
    name: 'Fresadora CNC 5 Ejes (Mesa Trunnion A/C)',
    shortCode: 'AX-500',
    kind: 'mill-5-axis',
    status: 'planned',
    description: 'Centro de mecanizado 5 ejes simultáneos con mesa basculante/rotativa A/C planificado para la Fase 4.',
    spindlePowerKw: 22,
    efficiency: 0.85,
    minRpm: 50,
    maxRpm: 18000,
    maxRapidMmMin: 30000,
    axisLimitsMm: {
      x: { min: -250, max: 250 },
      y: { min: -250, max: 250 },
      z: { min: -150, max: 300 },
    },
    axisLimitsRad: {
      a: { min: -Math.PI * 0.65, max: Math.PI * 0.65 },
      c: { min: -Math.PI * 4, max: Math.PI * 4 },
    },
    rotaryArchitecture: 'trunnion-ac',
  },
];

export const MACHINE_PRESETS: readonly MachineProfile[] = RAW_MACHINE_PRESETS.map((m) =>
  MachineProfileSchema.parse(m),
);

export function getMachineById(id: string): MachineProfile | undefined {
  return MACHINE_PRESETS.find((m) => m.id === id);
}
