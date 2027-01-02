import { MILLING_FORMULAS } from './milling';
import { FormulaRegistry } from './registry';
import { TURNING_FORMULAS } from './turning';

export * from './types';
export * from './registry';
export * from './turning';
export * from './milling';

export function createDefaultFormulaRegistry(): FormulaRegistry {
  const registry = new FormulaRegistry();
  for (const entry of TURNING_FORMULAS) {
    registry.register(entry);
  }
  for (const entry of MILLING_FORMULAS) {
    registry.register(entry);
  }
  return registry;
}

export const defaultFormulaRegistry = createDefaultFormulaRegistry();
