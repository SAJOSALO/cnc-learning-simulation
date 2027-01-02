import { MachineProfileSchema, type MachineProfile } from '../schemas/machine.schema';

const RAW_MACHINE_PRESETS: readonly MachineProfile[] = [
  {
    id: 'lathe-cnc-2x',
    name: 'Torno CNC 2 Ejes (Bancada Inclinada)',
    shortCode: 'TORNO-CNC',
    kind: 'lathe',
    status: 'active',
    description:
      'Torno CNC industrial de 2 ejes (X, Z) con bancada inclinada 35°, torreta trasera fija BMT-12 de 12 posiciones (estrictamente interior a la cabina) y programación X diametral.',
    spindlePowerKw: 11,
    efficiency: 0.8,
    minRpm: 30,
    maxRpm: 4500,
    maxRapidMmMin: 15000,
    axisLimitsMm: {
      x: { min: -10, max: 110 },
      z: { min: -200, max: 140 },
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
    name: 'Fresadora CNC 5 Ejes Trunnion A/C (Haas UMC-750)',
    shortCode: 'UMC-750 · 5X',
    kind: 'mill-5-axis',
    status: 'active',
    description:
      'Centro de mecanizado 5 ejes simultáneos con mesa trunnion basculante/rotativa A/C (-35.5°/+111°), TCPC G43.4 y remoción volumétrica 3D SDF en vóxeles cuantizados.',
    spindlePowerKw: 22.4,
    efficiency: 0.85,
    minRpm: 50,
    maxRpm: 12000,
    maxRapidMmMin: 30500,
    axisLimitsMm: {
      x: { min: -381, max: 381 },
      y: { min: -254, max: 254 },
      z: { min: -200, max: 300 },
    },
    axisLimitsRad: {
      a: { min: -0.62, max: 1.94 },
      c: { min: -Math.PI * 8, max: Math.PI * 8 },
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
