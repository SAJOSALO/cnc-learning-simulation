# HANDOFF — Estado del Proyecto CNC Learning & Simulation

> Última actualización: **Milestone 1 (Fase 1A), Milestone 2 (Fase 1B) y Milestone 3 (Fase 2 Torno CNC)** completados y verificados en lint, Vitest y build de producción.

## Hitos completados
- [x] **Milestone 1 — Fase 1, Entrega A (Fundación Headless)**:
  - Extractos de libros cortados y guardados en `Libros/extractos/` (12 PDFs, `Libros/` en `.gitignore`).
  - Documentación persistente: `AGENTS.md`, `docs/CONTEXTO_MAESTRO.md`, `docs/architecture/ADR-001`..`ADR-005`, `docs/reference/MATHEMATICAL_FOUNDATION.md`.
  - Frontera headless estricta reforzada en `eslint.config.js` y `tests/unit/headless-boundary.test.ts`.
  - Cinemática con doble rama (`toolToMcs`/`workpieceToMcs` lista para 5 ejes A/C), rotaciones puras $\det(M) = +1$ para torno `rear`/`front` y fresado.
  - Decodificadores ISO 1832 / ISO 5608 + campos ISO 13399 + `validateInsertHolderCompatibility()` + `profile2d.ts`.
  - Esquemas Zod + datos semilla (`MACHINE_PRESETS`, `ISO_MATERIALS`, `SEED_INSERTS`, `SEED_HOLDERS`, `SEED_SPECIAL_TOOLS`).
- [x] **Milestone 2 — Fase 1, Entrega B (Visor 3D de estudio CAD + Web Worker + Layout 4 zonas)**:
  - Three.js puro imperativo (`ViewportController`), `RoomEnvironment` + `PMREMGenerator` + `ACESFilmicToneMapping`, grilla infinita procedural `fwidth()`, textura procedural de metal torneado, plato de 3 garras, torreta 12 estaciones, boquillas Loc-Line ligadas a `M8/M9`, `ViewCube`, barra de escala métrica, planos de corte (`Sección`).
  - Sin `Tool camera` (PiP) y sin métricas ficticias (`Fx/Fy/Fz`, `°C`, FFT, IA).
  - Web Worker tipado (`src/workers/simulation.worker.ts`) transfiriendo buffers `Float32Array`/`Uint8Array` sin copia.
  - Shell 4 zonas + línea de tiempo (`100dvh`, estética clara CAD 60-30-10, español con siglas CNC universales en `src/i18n/es.ts`).
- [x] **Milestone 3 — Fase 2 Completa (Torno CNC)**:
  - Parser `rs274-ngc+lathe-iso` v0.1 con conversión única `G20`, validación `G32/G33`, y diagnósticos explícitos con número de línea en códigos no soportados (`G71`, `M6`, macros `#`, etc.).
  - `CNC-IR` + `motion-planner` (`G96`/`G50 S...`/`G97`, `G94`/`G95`, arcos `G18` con signo según `turretSide: 'rear' | 'front'`, `G41/G42`).
  - Remoción dual radial `r_ext(z)`/`r_int(z)` continua (anti-tunneling) con volumen exacto y marcas de rosca.
  - Detección de colisiones (`RAPID_IN_MATERIAL`, `SPINDLE_OFF_CUT`, `CHUCK_COLLISION`, `NON_CUTTING_BODY`, `AXIS_LIMIT_EXCEEDED`).
  - Controlador determinista con *event sourcing* + checkpoints (`stepBackward()` bit-exacto).
  - 10 ecuaciones ejecutables de torneado (`src/engine/formulas/turning.ts`) trazadas a Groover (5.ª ed.) y Boothroyd & Knight (2.ª ed.) con UI **KaTeX** + laboratorio **What-If**.
  - Modales nativos `<dialog>`: `Montaje / WCS` (SVG *Main Sizes* + `rear`/`front` + `X Ø`/`X r`), `Herramientas ISO` (decodificador + validador + polígono 2D), `Medir 2D` (calibrador ortográfico interactivo), `Máquinas`.
  - 4 ejercicios predefinidos (`src/data/exercises/latheExercises.ts`) y persistencia local IndexedDB (`src/app/persistence.ts`).

## Resultados reales de verificación
- `npm.cmd run lint` → **0 errores** (frontera headless verificada).
- `npx.cmd vitest run` → **7/7 suites, 27/27 pruebas en verde** (1.28 s):
  - `headless-boundary.test.ts` (1/1)
  - `kinematics.test.ts` (6/6)
  - `tooling-iso.test.ts` (4/4)
  - `schemas.test.ts` (3/3)
  - `formulas.test.ts` (5/5)
  - `gcode-parser.test.ts` (3/3)
  - `lathe-simulation.test.ts` (5/5)
- `npm.cmd run build` → **0 errores** (`tsc -b && vite build`, worker empaquetado como chunk ES independiente `simulation.worker-*.js`).
- **Pendiente de inspección manual en Chrome**: la verificación automatizada con el subagente `browser` no pudo conectarse porque Chrome no tenía depuración remota activa (`DevToolsActivePort` ausente). Ejecutar `npm.cmd run dev` y revisar visualmente `http://localhost:5173`.

## Calculado y probado vs. Pendiente Fases 3–7
- **Calculado y probado (Fases 1A, 1B y 2)**: núcleo headless completo de torno CNC, ISO 1832/5608/13399, cinemática 2X/3X/5X (`toolToMcs`/`workpieceToMcs`), 10 ecuaciones Groover/Boothroyd, remoción radial dual OD/ID, colisiones, reversibilidad determinista, Web Worker Transferables, UI 4 zonas + modales `<dialog>` + KaTeX + IndexedDB.
- **Pendiente (Fases 3–7)**:
  - Fase 3: Fresadora CNC 3 ejes (benchmark Z-map vs sparse chunks + `M6 Txx`).
  - Fase 4: Fresadora CNC 5 ejes A/C (*trunnion*, vóxeles dispersos/SDF o multi-dexel).
  - Fase 5: Biblioteca avanzada de herramientas, Kienzle (`kc1_1`, `mc`) y operaciones.
  - Fase 6: Modo aprendizaje guiado paso a paso, evaluación automática y optimización económica (Gilbert/Taylor).
  - Fase 7: Exploración STEP-NC (ISO 14649 / AP238).
