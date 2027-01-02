import type { FormulaEntry } from './types';

function requirePositive(value: number | undefined, name: string, formulaId: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    throw new Error(`[${formulaId}] Parámetro inválido: "${name}" debe ser > 0 (recibido: ${String(value)}).`);
  }
  return value;
}

function requireNonNegative(value: number | undefined, name: string, formulaId: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new Error(`[${formulaId}] Parámetro inválido: "${name}" debe ser >= 0 (recibido: ${String(value)}).`);
  }
  return value;
}

export const MILLING_FORMULAS: readonly FormulaEntry[] = [
  {
    id: 'milling.spindle_rpm',
    category: 'kinematics-cutting',
    machines: ['mill-3-axis', 'mill-5-axis'],
    title: 'Velocidad de husillo en fresado (RPM)',
    latex: 'n = \\frac{1000 \\cdot V_c}{\\pi \\cdot D_c}',
    modelStatus: 'exact',
    variables: [
      { key: 'Vc', symbol: 'V_c', label: 'Velocidad de corte', unit: 'm/min', liveSource: 'telemetry.vcMMin', min: 15, max: 900, step: 10, defaultValue: 200 },
      { key: 'Dc', symbol: 'D_c', label: 'Diámetro de fresa', unit: 'mm', liveSource: 'telemetry.activeDiameterMm', min: 2, max: 125, step: 1, defaultValue: 12 },
    ],
    assumptions: [
      'Diámetro efectivo de corte Dc > 0 en mm.',
      'No considera el límite máximo de RPM del husillo.',
    ],
    intuition: 'Fresas más pequeñas requieren muchas más RPM para alcanzar la misma velocidad periférica Vc en el filo.',
    resultUnit: 'rpm',
    reference: 'Groover (5.ª ed.), Ec. (21.9); Boothroyd & Knight (2.ª ed.), Sec. 1.4.',
    evaluate(inputs) {
      const Vc = requireNonNegative(inputs.Vc, 'Vc', 'milling.spindle_rpm');
      const Dc = requirePositive(inputs.Dc, 'Dc', 'milling.spindle_rpm');
      return (1000 * Vc) / (Math.PI * Dc);
    },
  },
  {
    id: 'milling.cutting_speed',
    category: 'kinematics-cutting',
    machines: ['mill-3-axis', 'mill-5-axis'],
    title: 'Velocidad de corte en fresado (Vc)',
    latex: 'V_c = \\frac{\\pi \\cdot D_c \\cdot n}{1000}',
    modelStatus: 'exact',
    variables: [
      { key: 'Dc', symbol: 'D_c', label: 'Diámetro de fresa', unit: 'mm', liveSource: 'telemetry.activeDiameterMm', min: 2, max: 125, step: 1, defaultValue: 50 },
      { key: 'n', symbol: 'n', label: 'Velocidad de husillo', unit: 'rpm', liveSource: 'telemetry.rpm', min: 50, max: 18000, step: 100, defaultValue: 2200 },
    ],
    assumptions: [
      'Cinemática exacta de cuerpo rígido en el diámetro exterior Dc.',
      'En fresas esféricas con inclinación 0°, el diámetro efectivo en la punta es menor que Dc.',
    ],
    intuition: 'Controla directamente la carga térmica y la vida útil del recubrimiento PVD/CVD de la fresa.',
    resultUnit: 'm/min',
    reference: 'Groover (5.ª ed.), Ec. (21.9).',
    evaluate(inputs) {
      const Dc = requirePositive(inputs.Dc, 'Dc', 'milling.cutting_speed');
      const n = requireNonNegative(inputs.n, 'n', 'milling.cutting_speed');
      return (Math.PI * Dc * n) / 1000;
    },
  },
  {
    id: 'milling.feed_rate',
    category: 'kinematics-cutting',
    machines: ['mill-3-axis', 'mill-5-axis'],
    title: 'Avance de mesa (vf)',
    latex: 'v_f = f_z \\cdot z \\cdot n',
    modelStatus: 'exact',
    variables: [
      { key: 'fz', symbol: 'f_z', label: 'Avance por diente', unit: 'mm/diente', liveSource: 'telemetry.feedPerToothMm', min: 0.01, max: 0.5, step: 0.01, defaultValue: 0.08 },
      { key: 'z', symbol: 'z', label: 'Número de filos', unit: 'filos', liveSource: 'telemetry.fluteCount', min: 1, max: 12, step: 1, defaultValue: 4 },
      { key: 'n', symbol: 'n', label: 'Velocidad de husillo', unit: 'rpm', liveSource: 'telemetry.rpm', min: 50, max: 18000, step: 100, defaultValue: 3200 },
    ],
    assumptions: [
      'Modo G94 (avance lineal mm/min) en régimen permanente.',
      'Todos los filos comparten equitativamente la carga (runout despreciable).',
    ],
    intuition: 'Incrementar el número de filos z permite avanzar la mesa más rápido sin sobrecargar cada arista de corte.',
    resultUnit: 'mm/min',
    reference: 'Groover (5.ª ed.), Ec. (21.10).',
    evaluate(inputs) {
      const fz = requireNonNegative(inputs.fz, 'fz', 'milling.feed_rate');
      const z = requirePositive(inputs.z, 'z', 'milling.feed_rate');
      const n = requireNonNegative(inputs.n, 'n', 'milling.feed_rate');
      return fz * z * n;
    },
  },
  {
    id: 'milling.feed_per_tooth',
    category: 'kinematics-cutting',
    machines: ['mill-3-axis', 'mill-5-axis'],
    title: 'Avance por diente / carga de viruta (fz)',
    latex: 'f_z = \\frac{v_f}{z \\cdot n}',
    modelStatus: 'exact',
    variables: [
      { key: 'vf', symbol: 'v_f', label: 'Avance de mesa', unit: 'mm/min', liveSource: 'telemetry.feedRateMmMin', min: 10, max: 6000, step: 20, defaultValue: 820 },
      { key: 'z', symbol: 'z', label: 'Número de filos', unit: 'filos', liveSource: 'telemetry.fluteCount', min: 1, max: 12, step: 1, defaultValue: 4 },
      { key: 'n', symbol: 'n', label: 'Velocidad de husillo', unit: 'rpm', liveSource: 'telemetry.rpm', min: 50, max: 18000, step: 100, defaultValue: 4200 },
    ],
    assumptions: [
      'Válida cuando z >= 1 y n > 0.',
      'Representa el espesor nominal antes del efecto de adelgazamiento radial (RCT).',
    ],
    intuition: 'Es el parámetro más importante para evitar tanto el roce/endurecimiento (fz demasiado bajo) como la fractura del filo (fz excesivo).',
    resultUnit: 'mm/diente',
    reference: 'Groover (5.ª ed.), Ec. (21.10); Boothroyd & Knight (2.ª ed.), Sec. 1.4.',
    evaluate(inputs) {
      const vf = requireNonNegative(inputs.vf, 'vf', 'milling.feed_per_tooth');
      const z = requirePositive(inputs.z, 'z', 'milling.feed_per_tooth');
      const n = requirePositive(inputs.n, 'n', 'milling.feed_per_tooth');
      return vf / (z * n);
    },
  },
  {
    id: 'milling.mrr',
    category: 'material-removal',
    machines: ['mill-3-axis', 'mill-5-axis'],
    title: 'Tasa de remoción de material (MRR / Q)',
    latex: 'Q = \\frac{a_p \\cdot a_e \\cdot v_f}{1000}',
    modelStatus: 'exact',
    variables: [
      { key: 'ap', symbol: 'a_p', label: 'Profundidad axial', unit: 'mm', liveSource: 'telemetry.depthOfCutMm', min: 0.1, max: 40, step: 0.2, defaultValue: 4.5 },
      { key: 'ae', symbol: 'a_e', label: 'Compromiso radial', unit: 'mm', liveSource: 'telemetry.radialEngagementMm', min: 0.5, max: 100, step: 0.5, defaultValue: 12 },
      { key: 'vf', symbol: 'v_f', label: 'Avance de mesa', unit: 'mm/min', liveSource: 'telemetry.feedRateMmMin', min: 10, max: 6000, step: 20, defaultValue: 820 },
    ],
    assumptions: [
      'Sección rectangular de corte uniforme ap × ae.',
      'El factor 1/1000 convierte mm³/min a cm³/min.',
    ],
    intuition: 'Productividad volumétrica directa: el producto de profundidad axial, ancho radial y avance de mesa.',
    resultUnit: 'cm³/min',
    reference: 'Groover (5.ª ed.), Ec. (21.11).',
    evaluate(inputs) {
      const ap = requireNonNegative(inputs.ap, 'ap', 'milling.mrr');
      const ae = requireNonNegative(inputs.ae, 'ae', 'milling.mrr');
      const vf = requireNonNegative(inputs.vf, 'vf', 'milling.mrr');
      return (ap * ae * vf) / 1000;
    },
  },
  {
    id: 'milling.cutting_time',
    category: 'time-economics',
    machines: ['mill-3-axis', 'mill-5-axis'],
    title: 'Tiempo de pasada de fresado (tm)',
    latex: 't_m = \\frac{L}{v_f} \\cdot 60',
    modelStatus: 'exact',
    variables: [
      { key: 'L', symbol: 'L', label: 'Longitud de corte', unit: 'mm', liveSource: 'telemetry.cutLengthMm', min: 1, max: 1000, step: 5, defaultValue: 180 },
      { key: 'vf', symbol: 'v_f', label: 'Avance de mesa', unit: 'mm/min', liveSource: 'telemetry.feedRateMmMin', min: 10, max: 6000, step: 20, defaultValue: 900 },
    ],
    assumptions: [
      'Velocidad de avance constante vf sin aceleraciones ni desaceleraciones en esquinas.',
      'El factor 60 convierte minutos a segundos.',
    ],
    intuition: 'Relación cinemática distancia entre velocidad que estima el tiempo efectivo de mecanizado de un tramo.',
    resultUnit: 's',
    reference: 'Groover (5.ª ed.), Ec. (21.12).',
    evaluate(inputs) {
      const L = requireNonNegative(inputs.L, 'L', 'milling.cutting_time');
      const vf = requirePositive(inputs.vf, 'vf', 'milling.cutting_time');
      return (L / vf) * 60;
    },
  },
  {
    id: 'milling.cutting_power',
    category: 'power-energy',
    machines: ['mill-3-axis', 'mill-5-axis'],
    title: 'Potencia estimada en corte (Pc)',
    latex: 'P_c = \\frac{k_c \\cdot Q}{60\\,000}',
    modelStatus: 'empirical-reference',
    variables: [
      { key: 'kc', symbol: 'k_c', label: 'Energía específica kc', unit: 'MPa', liveSource: 'telemetry.kcMpa', min: 400, max: 4500, step: 50, defaultValue: 800 },
      { key: 'Q', symbol: 'Q', label: 'MRR', unit: 'cm³/min', liveSource: 'telemetry.instantMrrCm3Min', min: 0.1, max: 250, step: 0.5, defaultValue: 44 },
    ],
    assumptions: [
      'Referencia empírica basada en presión específica media kc por grupo ISO.',
      'No sustituye el efecto de ángulo de desprendimiento, desgaste de filo ni espesor medio de viruta hm.',
    ],
    intuition: 'Cuantifica la potencia mecánica que absorbe el husillo al arrancar un volumen Q de un material de tenacidad kc.',
    resultUnit: 'kW',
    reference: 'Groover (5.ª ed.), Sec. 21.4; Sandvik Coromant — Fórmula de potencia neta en fresado.',
    evaluate(inputs) {
      const kc = requireNonNegative(inputs.kc, 'kc', 'milling.cutting_power');
      const Q = requireNonNegative(inputs.Q, 'Q', 'milling.cutting_power');
      return (kc * Q) / 60000;
    },
  },
  {
    id: 'milling.motor_power',
    category: 'power-energy',
    machines: ['mill-3-axis', 'mill-5-axis'],
    title: 'Potencia requerida en motor (Pm)',
    latex: 'P_m = \\frac{P_c}{\\eta}',
    modelStatus: 'empirical-reference',
    variables: [
      { key: 'Pc', symbol: 'P_c', label: 'Potencia de corte', unit: 'kW', liveSource: 'telemetry.estimatedCuttingPowerKw', min: 0.05, max: 60, step: 0.2, defaultValue: 2.5 },
      { key: 'eta', symbol: '\\eta', label: 'Eficiencia transmisión', unit: '-', liveSource: 'telemetry.machineEfficiency', min: 0.4, max: 1.0, step: 0.02, defaultValue: 0.85 },
    ],
    assumptions: [
      'Eficiencia electromecánica global constante (0.85 típica en husillo directo Haas).',
      'No modela la curva de par constante vs potencia constante del variador.',
    ],
    intuition: 'La potencia eléctrica/motora siempre supera a Pc debido a pérdidas por rodamientos, correas y calor en el husillo.',
    resultUnit: 'kW',
    reference: 'Groover (5.ª ed.), Ec. (20.12).',
    evaluate(inputs) {
      const Pc = requireNonNegative(inputs.Pc, 'Pc', 'milling.motor_power');
      const eta = requirePositive(inputs.eta, 'eta', 'milling.motor_power');
      return Pc / eta;
    },
  },
];
