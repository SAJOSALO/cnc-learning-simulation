import type { MachineKind } from '../kinematics/frames';
import type { FormulaCategory, FormulaEntry, FormulaEvaluationResult } from './types';

export class FormulaRegistry {
  private readonly entries = new Map<string, FormulaEntry>();

  register(entry: FormulaEntry): this {
    if (this.entries.has(entry.id)) {
      throw new Error(`Fórmula duplicada en el registro: "${entry.id}".`);
    }
    this.entries.set(entry.id, entry);
    return this;
  }

  get(id: string): FormulaEntry | undefined {
    return this.entries.get(id);
  }

  require(id: string): FormulaEntry {
    const entry = this.entries.get(id);
    if (!entry) {
      throw new Error(`Fórmula no encontrada en el registro: "${id}".`);
    }
    return entry;
  }

  listAll(): readonly FormulaEntry[] {
    return Array.from(this.entries.values());
  }

  listByMachine(machine: MachineKind): readonly FormulaEntry[] {
    return this.listAll().filter((entry) => entry.machines.includes(machine));
  }

  listByCategory(category: FormulaCategory): readonly FormulaEntry[] {
    return this.listAll().filter((entry) => entry.category === category);
  }

  evaluate(id: string, inputs: Record<string, number>): FormulaEvaluationResult {
    const entry = this.require(id);
    const value = entry.evaluate(inputs);
    if (!Number.isFinite(value)) {
      throw new Error(`La fórmula "${id}" produjo un resultado no finito.`);
    }
    return {
      formulaId: entry.id,
      value,
      unit: entry.resultUnit,
      modelStatus: entry.modelStatus,
    };
  }
}
