# AGENTS.md — CNC Learning & Simulation

Guía operativa obligatoria para todos los agentes que trabajan en este repositorio.

## Roles de agentes
- **Arquitecto**: define límites de módulos, ADRs, invariantes matemáticas y contratos de datos.
- **CNC Engineer**: parser G-code (`rs274-ngc+lathe-iso`), CNC-IR, ciclos, compensación `G41/G42`, validación `G32/G33`.
- **CAD/Geometry Engineer**: decodificadores ISO 1832 / ISO 5608, campos ISO 13399, perfiles 2D/3D, visor Three.js puro.
- **Simulation Engineer**: motor de remoción de material, detección de colisiones, event sourcing + checkpoints deterministas, Web Worker Transferables.
- **QA Engineer**: pruebas unitarias Vitest (Node puro), pruebas de frontera headless, Playwright E2E y auditoría visual en navegador.

## Invariantes inquebrantables
1. **Frontera headless estricta**: `src/engine/` y `src/data/` tienen **PROHIBIDO** importar `react`, `react-dom`, `three`, `@react-three/*`, `lucide-react`, `katex`, componentes UI o APIs del DOM (`window`, `document`, `HTMLElement`, `HTMLCanvasElement`, `navigator`, `localStorage`, `indexedDB`, `requestAnimationFrame`). Reforzado por `eslint.config.js` y `tests/unit/headless-boundary.test.ts`.
2. **Unidades canónicas internas**: `mm`, `s`, `rpm`, `rad`. La conversión `G20` (`1 in = 25.4 mm`) se realiza **una sola vez** en el parser antes de emitir `CNC-IR`.
3. **Rotaciones puras ISO → Three.js ($\det(M) = +1$)**:
   - Torno `rear` (default): $(x, y, z)_{\text{iso}} \mapsto (z, x, y)_{\text{three}}$
   - Torno `front` (comparación VirtLabs): $(x, y, z)_{\text{iso}} \mapsto (z, -x, -y)_{\text{three}}$
   - Fresado: $(x, y, z)_{\text{iso}} \mapsto (x, z, -y)_{\text{three}}$
   Solo en `src/components/viewport/` y `src/engine/kinematics/isoToThree.ts`.
4. **Honestidad normativa y física**:
   - NO declarar conformidad universal con ISO 6983 (dialecto explícito `rs274-ngc+lathe-iso` v0.1).
   - Instrucciones no soportadas emiten diagnóstico explícito con número de línea; jamás se ignoran en silencio.
   - NO mostrar métricas ficticias: fuerzas triaxiales (`Fx/Fy/Fz`), temperatura (`°C`), vibración FFT (`Hz`), deformaciones ni predicciones de IA.
   - Toda fórmula y dato empírico declara su `modelStatus`: `'exact' | 'approximate' | 'empirical-reference'`.
5. **Sin Tool camera (PiP)**: descartada explícitamente para ahorrar una pasada de render y despejar el visor.
6. **Three.js imperativo + 0 thrash en React**: usar Three.js puro en `ViewportController` sobre `<canvas ref>`; la telemetría en React se actualiza con suscripción throttled (~12–15 Hz) y `tabular-nums`.
7. **Idioma**: español principal con siglas CNC universales (`MCS`, `WCS`, `G54`, `MRR`, `Vc`, `RPM`, `ISO`), textos desacoplados en `src/i18n/`.

## Entorno Windows PowerShell
- `npm.ps1` está bloqueado por `ExecutionPolicy`. Usar siempre **`npm.cmd`** y **`npx.cmd`**:
  - `npm.cmd run lint`
  - `npx.cmd vitest run`
  - `npm.cmd run build`
  - `npm.cmd run dev`

## Estructura del repositorio
- `docs/` — Contexto maestro, `HANDOFF.md`, ADRs (`architecture/`), `reference/MATHEMATICAL_FOUNDATION.md`, `standards/`, `validation/`, `prompts/`.
- `src/app/` — Shell React, store Zustand, store transitorio de alta frecuencia y persistencia IndexedDB.
- `src/i18n/` — Diccionario de idioma (`es.ts` activo, preparado para `en`).
- `src/components/` — `viewport/` (Three.js puro + `scene-look/`), `controls/`, `panels/`, `common/`.
- `src/features/` — Módulos de producto (`machine-selector`, `stock-setup`, `tool-library`, `material-library`, `cnc-editor`, `equation-dictionary`, `simulation`, `analytics`).
- `src/machines/` — Configuraciones modulares (`lathe`, `mill-3-axis`, `mill-5-axis`).
- `src/engine/` — Núcleo headless puro (`kinematics`, `tool-geometry`, `formulas`, `gcode-parser`, `cnc-ir`, `motion-planner`, `material-removal`, `collision-detection`, `simulation-controller`).
- `src/data/` — Esquemas Zod y datos semilla (`schemas`, `machines`, `materials`, `tools`, `exercises`).
- `src/workers/` — Web Worker de simulación con `ArrayBuffer`/`Float32Array` Transferables.
- `tests/` — `unit/` (Vitest Node) y `e2e/` (Playwright).
- `public/models/` — Carcasas `.glb` estáticas opcionales (sin importación CAD del usuario).

## Despliegue (Google Cloud Run)
- Guía persistente obligatoria antes de redesplegar: `docs/DEPLOYMENT.md`.
- Destino activo (Starter Tier): proyecto `vital-spring-v4flp`, región `us-east1`, servicio `cnc-learning-sim`, URL `https://cnc-learning-sim-606741242552.us-east1.run.app`.
- Ejecutar siempre `npm run build` antes de `gcloud alpha run deploy --no-build --base-image=nodejs22 --run-upload`, pasar `--quiet` y `CLOUDSDK_CORE_INTERACTIVE_UX_STYLE=OFF`, y **no** ejecutar `gcloud services enable`.

