# Validación y QA

Criterios de validación del proyecto:
- Pruebas unitarias en Node (`npx.cmd vitest run`) bajo `tests/unit/`.
- Frontera headless verificada por ESLint y `tests/unit/headless-boundary.test.ts`.
- Pruebas E2E Playwright bajo `tests/e2e/` (se activarán tras instalar binarios en una fase posterior de QA automatizado).
- Verificación visual en Chrome real del entorno light CAD 60-30-10, remoción 3D, sección, calibrador 2D y ecuaciones KaTeX.
