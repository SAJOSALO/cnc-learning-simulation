import type { CylinderStockSpec } from '../schemas/stock.schema';

export interface LatheExercise {
  readonly id: string;
  readonly title: string;
  readonly difficulty: 'Básico' | 'Intermedio' | 'Diagnóstico';
  readonly summary: string;
  readonly learningGoals: readonly string[];
  readonly stock: CylinderStockSpec;
  readonly gcode: string;
}

export const LATHE_EXERCISES: readonly LatheExercise[] = [
  {
    id: 'ex-stepped-shaft',
    title: 'Eje escalonado (Refrentado + Cilindrado)',
    difficulty: 'Básico',
    summary: 'Desbaste y acabado de eje escalonado Ø36 / Ø28 / Ø20 en acero AISI 1045 con G96/G50 y cambio de herramienta.',
    learningGoals: [
      'Uso de G96 (VCC) limitado por G50 S2500.',
      'Diferencia entre desbaste CNMG 120408 (T0101) y acabado CCMT 09T304 (T0202).',
      'Activación de refrigerante M8/M9.',
    ],
    stock: {
      kind: 'cylinder',
      materialId: 'aisi-1045',
      diameter: 40,
      length: 100,
      clampedLength: 24,
      endAllowance: 1,
      innerDiameter: 0,
    },
    gcode: `; Eje escalonado AISI 1045 - Dialecto rs274-ngc+lathe-iso v0.1
G21 G18 G40 G90 G95 G54
(Desbaste exterior CNMG 120408)
T0101
G50 S2500
G96 S180 M3
M8
G0 X44 Z2
(Refrentado frontal)
G0 Z0
G1 X-1 F0.18
G0 X44 Z2
(Cilindrado escalon 1 - D36)
G0 X36 Z2
G1 Z-62 F0.22
G0 X41 Z2
(Cilindrado escalon 2 - D32)
G0 X32 Z2
G1 Z-42 F0.22
G0 X41 Z2
(Cilindrado escalon 3 - D28)
G0 X28 Z2
G1 Z-42 F0.22
G0 X41 Z2
(Cilindrado escalon 4 - D24)
G0 X24 Z2
G1 Z-22 F0.22
G0 X41 Z2
(Cilindrado escalon 5 - D20)
G0 X20 Z2
G1 Z-22 F0.22
G0 X60 Z45
(Acabado fino CCMT 09T304)
T0202
G96 S220 M3
G0 X18 Z2
G1 Z0 F0.12
G1 X20 Z-1
G1 Z-22
G1 X28
G1 Z-42
G1 X36
G1 Z-62
G1 X42
M9
G0 X70 Z55
M5
M30`,
  },
  {
    id: 'ex-profile-groove-thread',
    title: 'Eje perfilado con ranurado y roscado M24x2',
    difficulty: 'Intermedio',
    summary: 'Aluminio 6061-T6 con cilindrado, ranura de alivio (T0303) y roscado exterior sincronizado G32 (T0404).',
    learningGoals: [
      'Interpolación circular G2/G3 en plano G18.',
      'Ranurado radial con cuchilla de 3 mm (T0303).',
      'Roscado sincronizado G97 + G32 con paso exacto F2.0.',
    ],
    stock: {
      kind: 'cylinder',
      materialId: 'al-6061-t6',
      diameter: 40,
      length: 105,
      clampedLength: 24,
      endAllowance: 0,
      innerDiameter: 0,
    },
    gcode: `; Eje perfilado y roscado M24x2 en Aluminio 6061-T6
G21 G18 G40 G90 G95 G54
(Desbaste exterior CNMG 120408)
T0101
G50 S3000
G96 S320 M3
M8
G0 X44 Z2
G0 X32 Z2
G1 Z-56 F0.25
G0 X42 Z2
G0 X28 Z2
G1 Z-30 F0.25
G0 X42 Z2
G0 X24 Z2
G1 Z-30 F0.25
G0 X42 Z2
(Perfil con arco R4)
G0 X24 Z-26
G2 X32 Z-30 R4 F0.15
G0 X60 Z45
(Ranura de alivio T0303)
T0303
G97 S900 M3
G0 X28 Z-25
G1 X19.5 F0.08
G0 X42
G0 X60 Z45
(Roscado M24x2 sincronizado G32)
T0404
G97 S600 M3
G0 X23.4 Z3
G32 Z-23 F2.0
G0 X28
G0 Z3
G0 X22.8 Z3
G32 Z-23 F2.0
G0 X28
G0 Z3
G0 X22.2 Z3
G32 Z-23 F2.0
G0 X28
M9
G0 X70 Z55
M5
M30`,
  },
  {
    id: 'ex-bored-bushing',
    title: 'Buje escalonado (Taladrado + Mandrinado)',
    difficulty: 'Intermedio',
    summary: 'Taladrado axial Ø14 mm (T0505) y mandrinado interno Ø22 mm (T0606). Ideal para inspeccionar con Sección 3D.',
    learningGoals: [
      'Taladrado axial respetando ángulo de punta de 118°.',
      'Mandrinado interior con barra S16Q-SCLCR 09.',
      'Uso del plano de corte (Sección) y calibrador 2D.',
    ],
    stock: {
      kind: 'cylinder',
      materialId: 'aisi-1045',
      diameter: 50,
      length: 80,
      clampedLength: 22,
      endAllowance: 0,
      innerDiameter: 0,
    },
    gcode: `; Buje escalonado AISI 1045 (Taladrado + Mandrinado)
G21 G18 G40 G90 G95 G54
(Refrentado y cilindrado exterior)
T0101
G50 S2200
G96 S160 M3
M8
G0 X54 Z2
G0 X46 Z2
G1 Z-46 F0.22
G0 X70 Z50
(Taladrado axial D14 mm)
T0505
G97 S750 M3
G0 X0 Z3
G1 Z-42 F0.12
G0 Z15
G0 X70 Z55
(Mandrinado interno D22 mm)
T0606
G96 S140 M3
G0 X18 Z2
G1 Z-30 F0.14
G0 X16 Z2
G0 X22 Z2
G1 Z-30 F0.12
G0 X16 Z2
M9
G0 X70 Z55
M5
M30`,
  },
  {
    id: 'ex-collision-demo',
    title: 'Diagnóstico de colisión (G0 en material)',
    difficulty: 'Diagnóstico',
    summary: 'Programa intencionalmente inseguro para demostrar la detección de colisiones en rápidos G0 y con husillo apagado.',
    learningGoals: [
      'Identificar colisiones G0 atravesando material sólido.',
      'Identificar alertas de movimiento de corte sin giro de husillo.',
      'Inspeccionar el punto de impacto en la pestaña Validación.',
    ],
    stock: {
      kind: 'cylinder',
      materialId: 'aisi-1045',
      diameter: 40,
      length: 90,
      clampedLength: 22,
      endAllowance: 0,
      innerDiameter: 0,
    },
    gcode: `; Caso educativo de colision (NO ejecutar en maquina real)
G21 G18 G40 G90 G95 G54
T0101
G97 S1000 M3
G0 X44 Z5
(ERROR: rapido G0 directo dentro del material!)
G0 X28 Z-25
G1 X28 Z-35 F0.2
(ERROR: husillo apagado durante avance de corte!)
M5
G1 X24 Z-45 F0.2
G0 X60 Z40
M30`,
  },
];
