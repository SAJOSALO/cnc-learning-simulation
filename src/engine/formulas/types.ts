import type { MachineKind } from '../kinematics/frames';

export type FormulaModelStatus = 'exact' | 'approximate' | 'empirical-reference';

export type FormulaCategory =
  | 'kinematics-cutting'
  | 'material-removal'
  | 'surface-finish'
  | 'time-economics'
  | 'power-energy';

export interface FormulaVariable {
  readonly key: string;
  readonly symbol: string;
  readonly label: string;
  readonly unit: string;
  readonly liveSource: string;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly defaultValue: number;
}

export interface FormulaEvaluationResult {
  readonly formulaId: string;
  readonly value: number;
  readonly unit: string;
  readonly modelStatus: FormulaModelStatus;
}

export interface FormulaEntry {
  readonly id: string;
  readonly category: FormulaCategory;
  readonly machines: readonly MachineKind[];
  readonly title: string;
  readonly latex: string;
  readonly modelStatus: FormulaModelStatus;
  readonly variables: readonly FormulaVariable[];
  readonly assumptions: readonly string[];
  readonly intuition: string;
  readonly resultUnit: string;
  readonly reference: string;
  evaluate(inputs: Record<string, number>): number;
}
