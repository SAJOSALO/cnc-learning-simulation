# HANDOFF — Estado del Proyecto CNC Learning & Simulation

> Última actualización: **Los 4 milestones completados** — Torno CNC **Haas ST-20** (`2594330`), Fresadora 3 Ejes **Haas VF-2** (`e34aad7`), Fresadora 5 Ejes Trunnion A/C **Haas UMC-750** (`60d4ead`) y **Milestone 4** (Guía de usuario en app + `docs/USER_GUIDE.md`, atajos de teclado, persistencia `IndexedDB` por máquina y auditoría visual multimáquina).

## Hitos completados
- [x] **Milestone 1 — Torno CNC Haas ST-20 (`2594330`, Cloud Run `cnc-learning-sim-00004-md4`)**:
  - Cámara ampliada con invariante headless `evaluateTurretEnclosureBounds()`, bancada monolítica, guías Z/X, guardas telescópicas, carro Z, transportador helicoidal de virutas (*chip auger*) en mm reales, librea Haas ST-20 y escala láser `T06` corregida.
- [x] **Milestone 2 — Fresadora CNC Vertical 3 Ejes Haas VF-2 (`e34aad7`, Cloud Run `cnc-learning-sim-00005-4vx`)**:
  - Núcleo headless `rs274-ngc+mill-iso` v0.1 (`millIr.ts`, `millParser.ts` con `G20/G21`, `G17`, `G2/G3`, `G43`, `G80/G81/G83`, `M6 Txx`, conservación de nombres descriptivos `OP1/OP2/OP3`, diagnósticos explícitos).
  - Planificador 3D (`millMotionPlanner.ts`), remoción continua heightfield 2.5D (`MillHeightfieldProfile` anti-tunneling), colisiones (`VISE_COLLISION`, `RAPID_IN_MATERIAL`, `SPINDLE_OFF_CUT`, `AXIS_LIMIT_EXCEEDED`), `Mill3AxisSimulationController` con checkpoints y `advanceToTime()`.
  - 8 fórmulas de fresado Groover/Boothroyd (`milling.*`, total **18 fórmulas** registradas), 5 herramientas CAT40 (`T01`–`T05`), 3 ejercicios (`vf2-pocket-holes`, `vf2-island-contour`, `vf2-ballnose-channels`).
  - Mesher sólido watertight (`millHeightfieldMeshBuilder.ts`), herramental CAT40 realista (`millToolMeshBuilder.ts`), rig Haas VF-2 sellado con columna, SMTC 20 estaciones, mesa ranura T, prensa Kurt D688, puertas corredizas, panel NGC + MPG y vista `Superior` despejada.
  - Worker y UI multimáquina (`MachineSelectorModal` activo, `StockSetupDialog` bloque + prensa, `ToolLibraryDialog` CAT40 + SVG, `MeasureCaliperDialog` Z-map 2D, `TelemetryPanel`/`EquationDictionaryPanel` fresado, `FloatingDroPill` `X Y Z`).
  - Limpieza de `optionalGlbUrl` en `presets.ts` (eliminó 403/404 muertos).
- [x] **Milestone 3 — Fresadora CNC 5 Ejes Trunnion A/C Haas UMC-750 (`60d4ead`, Cloud Run `cnc-learning-sim-00006-z2h`)**:
  - Activación en `presets.ts` (`mill-cnc-5x-ac`, `A: [-0.62, 1.94]` rad, `C: [-8π, 8π]` rad, 12 000 RPM, 30 500 mm/min).
  - Cinemática exacta (`mill5xRigDimensions.ts`: `computeToolAxisWcs`, `computeTcpWorldPointThree`, `evaluateMill5xEnclosureBounds`), remoción volumétrica 3D SDF cuantizada (`Mill5AxisVoxelProfile`, `Int16Array` `sdfScale = 100`, cápsula/cilindro/cono 118° orientado anti-tunneling), colisiones (`mill5xCollision.ts`), `Mill5AxisSimulationController` con `G43.4` TCPC y checkpoints deterministas.
  - 3 ejercicios 5 ejes sin colisiones (`umc750-3plus2-multiface`, `umc750-5x-simultaneous`, `umc750-pyramid-frustum`), 6/6 pruebas unitarias (`tests/unit/mill5x-simulation.test.ts`).
  - Extractor de isosuperficie suave *Surface Nets* (`millVoxelMeshBuilder.ts`), rig 3D Haas UMC-750 (`mill5xMachineBuilder.ts`) con torres trunnion gemelas, cuna basculante A, plato rotativo Ø210 mm C, prensa elevada, pórtico X/Y/Z, carrusel SMTC con 12 cavidades/portaherramientas CAT40, gabinete sellado sin solapes coplanares y panel NGC `UMC-750 · 5 EJES A/C · G43.4`.
  - Worker con `ArrayBuffer` Transferables (`sdf.buffer`, `surfaceState.buffer`), `FloatingDroPill` `X Y Z A° C°` e inspector `VoxelSliceCaliper` con deslizador Z en `MeasureCaliperDialog`.
- [x] **Milestone 4 — Guía de usuario, atajos de teclado, persistencia por máquina y auditoría final (`e34634c`, Cloud Run `cnc-learning-sim-00007-lzt`)**:
  - Modal accesible `src/features/user-guide/UserGuideModal.tsx` (`<dialog closedby="any">` con fallback, 5 pestañas en fila única `.cad-tablist`: *Inicio rápido*, *Máquinas*, *G-code e ISO*, *Ecuaciones y Medir 2D*, *Atajos*) + botón `Guía` (`HelpCircle`) en `TopBar.tsx` + textos en `src/i18n/es.ts`.
  - Manual completo en repositorio: `docs/USER_GUIDE.md`.
  - Atajos globales en `src/app/App.tsx` (desactivados dentro de inputs/selects/textarea y otros modales): `Space`, `←/→`, `R`, `1–4` (`activeViewSignal`), `?` (`UserGuideModal`).
  - Persistencia independiente en `IndexedDB` (`src/app/persistence.ts`): claves `latest-lathe-state`, `latest-mill3x-state`, `latest-mill5x-state`, validación defensiva e hidratación paralela protegida con `hydratedRef`.

## Resultados reales de verificación (Final)
- `npm run lint` → **0 errores**
- `npx vitest run` → **11/11 archivos, 63/63 pruebas en verde**
- `npm run build` → **0 errores** (`tsc -b && vite build`, worker `169.14 kB`)
- Auditoría visual en navegador (`ST-20`, `VF-2`, `UMC-750` + `UserGuideModal` + atajos `4`/`1`/`Space`/`R`/`Esc`): **0 errores JS/WebGL**, TopBar limpio con botón `Guía`, las 3 máquinas operativas y consistentes.
