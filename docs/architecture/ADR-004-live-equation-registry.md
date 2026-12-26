# ADR-004 — Registro ejecutable de ecuaciones en vivo (Live Equation Registry)

- **Estado**: Aceptado
- **Fase**: 1A (contrato + 2 semilla), 2 (10 ecuaciones de torno + UI KaTeX)

## Contexto
Un simulador educativo pierde rigor cuando las fórmulas mostradas en la documentación o en la UI se desvían de las realmente ejecutadas por el motor.

## Decisión
- Crear `src/engine/formulas/` como **única fuente de verdad ejecutable**, compartida por el motor de simulación y la UI (renderizada con **KaTeX**).
- Cada `FormulaEntry` obliga a declarar:
  - `id`, `category`, `machines`, `title`, `latex`, `resultUnit`.
  - `modelStatus`: `'exact' | 'approximate' | 'empirical-reference'`.
  - `variables`: lista con `symbol`, `label`, `unit`, `liveSource`, `min`, `max`, `defaultValue`.
  - `assumptions`, `intuition`, `reference` (cita exacta de Groover 5.ª ed. o Boothroyd & Knight 2.ª ed.).
  - `evaluate(inputs)`: función pura con validación explícita de dominio (p. ej. `D <= 0` lanza error controlado).
- **Interacciones educativas**: click-to-explain desde KPIs de telemetría, sustitución numérica en vivo a baja frecuencia (~12–15 Hz) y modo laboratorio *What-If* con deslizadores independientes sin alterar el G-code.

## Consecuencias
- Garantía de cero desfase entre teoría explicada y número simulado.
- Honestidad científica explícita entre relaciones geométricas exactas, idealizadas y correlaciones empíricas.
