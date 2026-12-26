import type { FormulaEntry } from './types';

function requirePositive(value: number | undefined, name: string, formulaId: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    throw new Error(`[${formulaId}] Parámetro inválido: "${name}" debe ser un número finito > 0 (recibido: ${String(value)}).`);
  }
  return value;
}

function requireNonNegative(value: number | undefined, name: string, formulaId: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new Error(`[${formulaId}] Parámetro inválido: "${name}" debe ser un número finito >= 0 (recibido: ${String(value)}).`);
  }
  return value;
}

export const TURNING_FORMULAS: readonly FormulaEntry[] = [
  {
    id: 'turning.spindle_rpm',
    category: 'kinematics-cutting',
    machines: ['lathe'],
    title: 'Velocidad de husillo (RPM)',
    latex: 'n = \\frac{1000 \\cdot V_c}{\\pi \\cdot D}',
    modelStatus: 'exact',
    variables: [
      { key: 'Vc', symbol: 'V_c', label: 'Velocidad de corte', unit: 'm/min', liveSource: 'telemetry.vcMMin', min: 10, max: 600, step: 5, defaultValue: 180 },
      { key: 'D', symbol: 'D', label: 'Diámetro instantáneo', unit: 'mm', liveSource: 'telemetry.activeDiameterMm', min: 2, max: 200, step: 1, defaultValue: 40 },
    ],
    assumptions: [
      'Diámetro de corte instantáneo D > 0 en mm.',
      'No considera el límite de husillo G50 Smax ni el límite mecánico de la máquina.',
    ],
    intuition: 'Para mantener constante la velocidad periférica Vc, al disminuir el diámetro D el husillo debe girar más rápido (en torno CNC con G96).',
    resultUnit: 'rpm',
    reference: 'Groover (5.ª ed.), Ec. (21.1); Boothroyd & Knight (2.ª ed.), Sec. 1.3.',
    evaluate(inputs) {
      const Vc = requireNonNegative(inputs.Vc, 'Vc', 'turning.spindle_rpm');
      const D = requirePositive(inputs.D, 'D', 'turning.spindle_rpm');
      return (1000 * Vc) / (Math.PI * D);
    },
  },
  {
    id: 'turning.cutting_speed',
    category: 'kinematics-cutting',
    machines: ['lathe'],
    title: 'Velocidad de corte (Vc)',
    latex: 'V_c = \\frac{\\pi \\cdot D \\cdot n}{1000}',
    modelStatus: 'exact',
    variables: [
      { key: 'D', symbol: 'D', label: 'Diámetro de pieza', unit: 'mm', liveSource: 'telemetry.activeDiameterMm', min: 2, max: 200, step: 1, defaultValue: 40 },
      { key: 'n', symbol: 'n', label: 'Velocidad de husillo', unit: 'rpm', liveSource: 'telemetry.rpm', min: 50, max: 4500, step: 50, defaultValue: 1432 },
    ],
    assumptions: [
      'Relación cinemática exacta de cuerpo rígido sobre el diámetro D > 0.',
      'Desprecia el ángulo de hélice de avance (f << pi * D).',
    ],
    intuition: 'Mide qué tan rápido pasa la superficie metálica frente al filo del inserto. Controla directamente la temperatura en la zona de corte y el desgaste.',
    resultUnit: 'm/min',
    reference: 'Groover (5.ª ed.), Ec. (21.1); Boothroyd & Knight (2.ª ed.), Sec. 1.3.',
    evaluate(inputs) {
      const D = requirePositive(inputs.D, 'D', 'turning.cutting_speed');
      const n = requireNonNegative(inputs.n, 'n', 'turning.cutting_speed');
      return (Math.PI * D * n) / 1000;
    },
  },
  {
    id: 'turning.feed_rate',
    category: 'kinematics-cutting',
    machines: ['lathe'],
    title: 'Velocidad de avance lineal (vf)',
    latex: 'v_f = f \\cdot n',
    modelStatus: 'exact',
    variables: [
      { key: 'f', symbol: 'f', label: 'Avance por revolución', unit: 'mm/rev', liveSource: 'telemetry.feedMmRev', min: 0.02, max: 1.0, step: 0.02, defaultValue: 0.2 },
      { key: 'n', symbol: 'n', label: 'Velocidad de husillo', unit: 'rpm', liveSource: 'telemetry.rpm', min: 50, max: 4500, step: 50, defaultValue: 1200 },
    ],
    assumptions: [
      'Válida en modo G95 (avance sincronizado mm/rev).',
      'Velocidad en régimen permanente sin considerar rampa de aceleración.',
    ],
    intuition: 'Es la velocidad lineal en mm/min a la que se desplaza el carro durante el corte.',
    resultUnit: 'mm/min',
    reference: 'Groover (5.ª ed.), Ec. (21.3).',
    evaluate(inputs) {
      const f = requireNonNegative(inputs.f, 'f', 'turning.feed_rate');
      const n = requireNonNegative(inputs.n, 'n', 'turning.feed_rate');
      return f * n;
    },
  },
  {
    id: 'turning.mrr_exact',
    category: 'material-removal',
    machines: ['lathe'],
    title: 'Tasa de remoción exacta (Q exacto)',
    latex: 'Q_{\\text{exact}} = \\frac{\\pi}{4}(D_0^2 - D_f^2) \\cdot \\frac{v_f}{1000}',
    modelStatus: 'exact',
    variables: [
      { key: 'D0', symbol: 'D_0', label: 'Diámetro inicial', unit: 'mm', liveSource: 'telemetry.d0Mm', min: 2, max: 200, step: 1, defaultValue: 40 },
      { key: 'Df', symbol: 'D_f', label: 'Diámetro final', unit: 'mm', liveSource: 'telemetry.dfMm', min: 0, max: 200, step: 1, defaultValue: 36 },
      { key: 'vf', symbol: 'v_f', label: 'Velocidad de avance', unit: 'mm/min', liveSource: 'telemetry.feedRateMmMin', min: 10, max: 1500, step: 10, defaultValue: 240 },
    ],
    assumptions: [
      'Cilindrado recto exterior: D0 >= Df.',
      'Equivale exactamente a pi * f * ap * n * (dm + ap) de Boothroyd Tabla 1.4.',
    ],
    intuition: 'Calcula el área real del anillo removido multiplicada por la velocidad de avance lineal, sin aproximar el diámetro medio.',
    resultUnit: 'cm³/min',
    reference: 'Boothroyd & Knight (2.ª ed.), Tabla 1.4.',
    evaluate(inputs) {
      const D0 = requirePositive(inputs.D0, 'D0', 'turning.mrr_exact');
      const Df = requireNonNegative(inputs.Df, 'Df', 'turning.mrr_exact');
      const vf = requireNonNegative(inputs.vf, 'vf', 'turning.mrr_exact');
      if (D0 < Df) {
        throw new Error(`[turning.mrr_exact] En cilindrado exterior debe cumplirse D0 >= Df (${D0} < ${Df}).`);
      }
      return ((Math.PI / 4) * (D0 * D0 - Df * Df) * vf) / 1000;
    },
  },
  {
    id: 'turning.mrr_approx',
    category: 'material-removal',
    machines: ['lathe'],
    title: 'Tasa de remoción aproximada (Q aprox.)',
    latex: 'Q_{\\text{approx}} \\approx V_c \\cdot a_p \\cdot f',
    modelStatus: 'approximate',
    variables: [
      { key: 'Vc', symbol: 'V_c', label: 'Velocidad de corte', unit: 'm/min', liveSource: 'telemetry.vcMMin', min: 10, max: 600, step: 5, defaultValue: 180 },
      { key: 'ap', symbol: 'a_p', label: 'Profundidad de pasada radial', unit: 'mm', liveSource: 'telemetry.depthOfCutMm', min: 0.1, max: 10, step: 0.1, defaultValue: 2 },
      { key: 'f', symbol: 'f', label: 'Avance por revolución', unit: 'mm/rev', liveSource: 'telemetry.feedMmRev', min: 0.02, max: 1.0, step: 0.02, defaultValue: 0.2 },
    ],
    assumptions: [
      'Aproximación válida cuando la profundidad radial ap es pequeña frente al diámetro D0.',
      'El factor 1000 de m->mm cancela exactamente 1000 de mm³->cm³.',
    ],
    intuition: 'Regla rápida de taller: volumen removido = velocidad de corte × profundidad radial × avance.',
    resultUnit: 'cm³/min',
    reference: 'Groover (5.ª ed.), Ec. (21.6).',
    evaluate(inputs) {
      const Vc = requireNonNegative(inputs.Vc, 'Vc', 'turning.mrr_approx');
      const ap = requireNonNegative(inputs.ap, 'ap', 'turning.mrr_approx');
      const f = requireNonNegative(inputs.f, 'f', 'turning.mrr_approx');
      return Vc * ap * f;
    },
  },
  {
    id: 'turning.surface_roughness_rmax',
    category: 'surface-finish',
    machines: ['lathe'],
    title: 'Rugosidad máxima teórica (Rmax)',
    latex: 'R_{\\max} \\approx \\frac{f^2}{8 \\cdot r_\\varepsilon} \\cdot 1000',
    modelStatus: 'approximate',
    variables: [
      { key: 'f', symbol: 'f', label: 'Avance por revolución', unit: 'mm/rev', liveSource: 'telemetry.feedMmRev', min: 0.02, max: 0.8, step: 0.02, defaultValue: 0.15 },
      { key: 're', symbol: 'r_\\varepsilon', label: 'Radio de punta del inserto', unit: 'mm', liveSource: 'telemetry.noseRadiusMm', min: 0.1, max: 2.4, step: 0.1, defaultValue: 0.4 },
    ],
    assumptions: [
      'Geometría ideal de herramienta rígida con radio circular perfecto (sin filo recrecido ni vibración).',
      'Válida cuando el avance f es pequeño frente a rε.',
    ],
    intuition: 'Duplicar el avance cuadruplica la altura de los picos superficiales; aumentar el radio de punta suaviza los surcos.',
    resultUnit: 'µm',
    reference: 'Groover (5.ª ed.), Sec. 23.2.2; Boothroyd & Knight (2.ª ed.), Sec. 5.5.',
    evaluate(inputs) {
      const f = requireNonNegative(inputs.f, 'f', 'turning.surface_roughness_rmax');
      const re = requirePositive(inputs.re, 're', 'turning.surface_roughness_rmax');
      return ((f * f) / (8 * re)) * 1000;
    },
  },
  {
    id: 'turning.surface_roughness_ra',
    category: 'surface-finish',
    machines: ['lathe'],
    title: 'Rugosidad media teórica (Ra)',
    latex: 'R_a \\approx \\frac{f^2}{32 \\cdot r_\\varepsilon} \\cdot 1000',
    modelStatus: 'approximate',
    variables: [
      { key: 'f', symbol: 'f', label: 'Avance por revolución', unit: 'mm/rev', liveSource: 'telemetry.feedMmRev', min: 0.02, max: 0.8, step: 0.02, defaultValue: 0.15 },
      { key: 're', symbol: 'r_\\varepsilon', label: 'Radio de punta del inserto', unit: 'mm', liveSource: 'telemetry.noseRadiusMm', min: 0.1, max: 2.4, step: 0.1, defaultValue: 0.4 },
    ],
    assumptions: [
      'Aproximación parabólica ideal de Groover (1/32 = 0.03125). Boothroyd Ec. (5.6) reporta 0.0321 (~2.7% mayor por integración de arco exacto).',
      'No incluye el factor empírico de filo recrecido rai (Groover Fig. 23.2).',
    ],
    intuition: 'Estima el acabado superficial ideal en µm antes de considerar vibraciones, desgaste o adherencia de viruta.',
    resultUnit: 'µm',
    reference: 'Groover (5.ª ed.), Ec. (23.1); Boothroyd & Knight (2.ª ed.), Ec. (5.6) y Tabla 5.5.',
    evaluate(inputs) {
      const f = requireNonNegative(inputs.f, 'f', 'turning.surface_roughness_ra');
      const re = requirePositive(inputs.re, 're', 'turning.surface_roughness_ra');
      return ((f * f) / (32 * re)) * 1000;
    },
  },
  {
    id: 'turning.cutting_time',
    category: 'time-economics',
    machines: ['lathe'],
    title: 'Tiempo de pasada recta (tc)',
    latex: 't_c = \\frac{L_c}{v_f}',
    modelStatus: 'exact',
    variables: [
      { key: 'Lc', symbol: 'L_c', label: 'Longitud de corte', unit: 'mm', liveSource: 'telemetry.cutLengthMm', min: 1, max: 500, step: 1, defaultValue: 60 },
      { key: 'vf', symbol: 'v_f', label: 'Velocidad de avance', unit: 'mm/min', liveSource: 'telemetry.feedRateMmMin', min: 10, max: 1500, step: 10, defaultValue: 240 },
    ],
    assumptions: [
      'Pasada lineal a avance vf constante (sin incluir aproximaciones rápidas ni cambios de herramienta).',
    ],
    intuition: 'Divide la distancia total en contacto con el material entre la velocidad lineal de avance.',
    resultUnit: 'min',
    reference: 'Groover (5.ª ed.), Ec. (21.4).',
    evaluate(inputs) {
      const Lc = requireNonNegative(inputs.Lc, 'Lc', 'turning.cutting_time');
      const vf = requirePositive(inputs.vf, 'vf', 'turning.cutting_time');
      return Lc / vf;
    },
  },
  {
    id: 'turning.cutting_power',
    category: 'power-energy',
    machines: ['lathe'],
    title: 'Potencia de corte estimada (Pc)',
    latex: 'P_c \\approx \\frac{a_p \\cdot f \\cdot V_c \\cdot k_c}{60000}',
    modelStatus: 'empirical-reference',
    variables: [
      { key: 'ap', symbol: 'a_p', label: 'Profundidad radial', unit: 'mm', liveSource: 'telemetry.depthOfCutMm', min: 0.1, max: 10, step: 0.1, defaultValue: 2 },
      { key: 'f', symbol: 'f', label: 'Avance por revolución', unit: 'mm/rev', liveSource: 'telemetry.feedMmRev', min: 0.02, max: 1.0, step: 0.02, defaultValue: 0.2 },
      { key: 'Vc', symbol: 'V_c', label: 'Velocidad de corte', unit: 'm/min', liveSource: 'telemetry.vcMMin', min: 10, max: 600, step: 5, defaultValue: 180 },
      { key: 'kc', symbol: 'k_c', label: 'Fuerza específica orientativa', unit: 'MPa', liveSource: 'telemetry.kcMpa', min: 400, max: 4500, step: 50, defaultValue: 2000 },
    ],
    assumptions: [
      'kc es una referencia empírica educativa (Groover Tabla 20.2 a t0 = 0.25 mm, herramienta aguda).',
      'No sustituye un modelo dinámico de fuerzas triaxiales ni considera desgaste extremo.',
    ],
    intuition: 'Estima la potencia mecánica neta entregada al corte a partir del MRR y la energía específica del material.',
    resultUnit: 'kW',
    reference: 'Groover (5.ª ed.), Ec. (20.17)–(20.21) y Tabla 20.2.',
    evaluate(inputs) {
      const ap = requireNonNegative(inputs.ap, 'ap', 'turning.cutting_power');
      const f = requireNonNegative(inputs.f, 'f', 'turning.cutting_power');
      const Vc = requireNonNegative(inputs.Vc, 'Vc', 'turning.cutting_power');
      const kc = requirePositive(inputs.kc, 'kc', 'turning.cutting_power');
      return (ap * f * Vc * kc) / 60000;
    },
  },
  {
    id: 'turning.motor_power',
    category: 'power-energy',
    machines: ['lathe'],
    title: 'Potencia requerida en motor (Pmotor)',
    latex: 'P_{\\text{motor}} = \\frac{P_c}{\\eta}',
    modelStatus: 'empirical-reference',
    variables: [
      { key: 'Pc', symbol: 'P_c', label: 'Potencia neta de corte', unit: 'kW', liveSource: 'telemetry.estimatedCuttingPowerKw', min: 0, max: 30, step: 0.1, defaultValue: 2.4 },
      { key: 'eta', symbol: '\\eta', label: 'Eficiencia de transmisión', unit: '—', liveSource: 'telemetry.machineEfficiency', min: 0.4, max: 1.0, step: 0.05, defaultValue: 0.8 },
    ],
    assumptions: [
      'Eficiencia global típica de tren de transmisión entre 0.70 y 0.90.',
    ],
    intuition: 'Considera las pérdidas mecánicas y eléctricas entre el motor del husillo y el punto de corte.',
    resultUnit: 'kW',
    reference: 'Groover (5.ª ed.), Ec. (20.19); Boothroyd & Knight (2.ª ed.), Ec. (1.46) y Tabla 1.1.',
    evaluate(inputs) {
      const Pc = requireNonNegative(inputs.Pc, 'Pc', 'turning.motor_power');
      const eta = requirePositive(inputs.eta, 'eta', 'turning.motor_power');
      if (eta > 1) {
        throw new Error(`[turning.motor_power] La eficiencia η no puede ser > 1 (recibido: ${eta}).`);
      }
      return Pc / eta;
    },
  },
];
