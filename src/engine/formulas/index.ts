import { FormulaRegistry } from './registry';
import { TURNING_FORMULAS } from './turning';

export * from './types';
export * from './registry';
export * from './turning';

export function createDefaultFormulaRegistry(): FormulaRegistry {
  const registry = new FormulaRegistry();
  for (const entry of TURNING_FORMULAS) {
    registry.register(entry);
  }
  return registry;
}

export const defaultFormulaRegistry = createDefaultFormulaRegistry();
