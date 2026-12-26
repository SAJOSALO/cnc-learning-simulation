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
    optionalGlbUrl: '/models/lathe-enclosure.glb',
  },
  {
    id: 'mill-cnc-3x',
    name: 'Fresadora CNC Vertical 3 Ejes',
    shortCode: 'VMC-3X',
    kind: 'mill-3-axis',
    status: 'planned',
    description: 'Centro de mecanizado vertical X/Y/Z planificado para la Fase 3 (planeado, ranurado, cajeras y taladrado).',
    spindlePowerKw: 15,
    efficiency: 0.85,
    minRpm: 50,
    maxRpm: 12000,
    maxRapidMmMin: 24000,
    axisLimitsMm: {
      x: { min: -300, max: 300 },
      y: { min: -200, max: 200 },
      z: { min: -250, max: 250 },
    },
    optionalGlbUrl: '/models/mill-3x-enclosure.glb',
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
    optionalGlbUrl: '/models/mill-5x-enclosure.glb',
  },
];

export const MACHINE_PRESETS: readonly MachineProfile[] = RAW_MACHINE_PRESETS.map((m) =>
  MachineProfileSchema.parse(m),
);

export function getMachineById(id: string): MachineProfile | undefined {
  return MACHINE_PRESETS.find((m) => m.id === id);
}
