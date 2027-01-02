# HANDOFF — Estado del Proyecto CNC Learning & Simulation

> Última actualización: **Milestone 1 (Haas ST-20 Torno CNC)**, **Milestone 2 (Haas VF-2 Fresadora 3 Ejes)** y **Milestone 3 (Haas UMC-750 Fresadora 5 Ejes Trunnion A/C)** completados, verificados visualmente en navegador y listos para producción. Sigue **Milestone 4 (Guía de usuario en app, atajos de teclado, IndexedDB multimáquina y auditoría final)**.

## Hitos completados
- [x] **Milestone 1 — Torno CNC Haas ST-20 (`2594330`, Cloud Run `cnc-learning-sim-00004-md4`)**:
  - Cámara ampliada con invariante headless `evaluateTurretEnclosureBounds()`, bancada monolítica, guías Z/X, guardas telescópicas, carro Z, transportador helicoidal de virutas (*chip auger*) en mm reales, librea Haas ST-20, escala láser `T06` corregida.
- [x] **Milestone 2 — Fresadora CNC Vertical 3 Ejes Haas VF-2 (`e34aad7`, Cloud Run `cnc-learning-sim-00005-4vx`)**:
  - Núcleo headless `rs274-ngc+mill-iso` v0.1 (`millIr.ts`, `millParser.ts` con `G20/G21`, `G17`, `G2/G3`, `G43`, `G80/G81/G83`, `M6 Txx`, conservación de nombres descriptivos `OP1/OP2/OP3`, diagnósticos explícitos).
  - Planificador 3D (`millMotionPlanner.ts`), remoción continua heightfield 2.5D (`MillHeightfieldProfile` anti-tunneling), colisiones (`VISE_COLLISION`, `RAPID_IN_MATERIAL`, `SPINDLE_OFF_CUT`, `AXIS_LIMIT_EXCEEDED`), `Mill3AxisSimulationController` con checkpoints y `advanceToTime()`.
  - 8 fórmulas de fresado Groover/Boothroyd (`milling.*`, total **18 fórmulas** registradas), 5 herramientas CAT40 (`T01`–`T05`), 3 ejercicios (`vf2-pocket-holes`, `vf2-island-contour`, `vf2-ballnose-channels`).
  - Mesher sólido watertight (`millHeightfieldMeshBuilder.ts`), herramental CAT40 realista (`millToolMeshBuilder.ts`), rig Haas VF-2 sellado con columna, SMTC 20 estaciones, mesa ranura T, prensa Kurt D688, puertas corredizas, panel NGC + MPG y vista `Superior` despejada.
  - Worker y UI multimáquina (`MachineSelectorModal` activo, `StockSetupDialog` bloque + prensa, `ToolLibraryDialog` CAT40 + SVG, `MeasureCaliperDialog` Z-map 2D, `TelemetryPanel`/`EquationDictionaryPanel` fresado, `FloatingDroPill` `X Y Z`).
  - Limpieza de `optionalGlbUrl` en `presets.ts` (eliminó 403/404 muertos).
- [x] **Milestone 3 — Fresadora CNC 5 Ejes Trunnion A/C Haas UMC-750**:
  - Activación en `presets.ts` (`mill-cnc-5x-ac`, `A: [-0.62, 1.94]` rad, `C: [-8π, 8π]` rad, 12 000 RPM, 30 500 mm/min).
  - Cinemática exacta (`mill5xRigDimensions.ts`: `computeToolAxisWcs`, `computeTcpWorldPointThree`, `evaluateMill5xEnclosureBounds`), remoción volumétrica 3D SDF cuantizada (`Mill5AxisVoxelProfile`, `Int16Array` `sdfScale = 100`, cápsula/cilindro/cono 118° orientado anti-tunneling), colisiones (`mill5xCollision.ts`), `Mill5AxisSimulationController` con `G43.4` TCPC y checkpoints deterministas.
  - 3 ejercicios 5 ejes sin colisiones (`umc750-3plus2-multiface`, `umc750-5x-simultaneous`, `umc750-pyramid-frustum`), 6/6 pruebas unitarias (`tests/unit/mill5x-simulation.test.ts`).
  - Extractor de isosuperficie suave *Surface Nets* (`millVoxelMeshBuilder.ts`), rig 3D Haas UMC-750 (`mill5xMachineBuilder.ts`) con torres trunnion gemelas, cuna basculante A, plato rotativo Ø210 mm C, prensa elevada, pórtico X/Y/Z, carrusel SMTC con 12 cavidades/portaherramientas CAT40, gabinete sellado sin solapes coplanares y panel NGC `UMC-750 · 5 EJES A/C · G43.4`.
  - Worker con `ArrayBuffer` Transferables (`sdf.buffer`, `surfaceState.buffer`), `FloatingDroPill` `X Y Z A° C°` e inspector `VoxelSliceCaliper` con deslizador Z en `MeasureCaliperDialog`.

## Resultados reales de verificación (Milestone 3)
- `npm run lint` → **0 errores**
- `npx vitest run` → **11/11 archivos, 63/63 pruebas en verde**
- `npm run build` → **0 errores** (`tsc -b && vite build`, worker `169.14 kB`)
- QA visual navegador: **0 errores JS/WebGL**, gabinete sellado y torres grounded, SMTC con 12 estaciones CAT40, inclinación/rotación `OP2` (`A35.0° C90.0°`), `Validación` `0/0`, vista `Superior` limpia, `Medir 2D` Z-slice (`-6 mm` y `-25 mm`), ejercicio simultáneo 5X TCPC (`A22.4° C118.5°`), cambio limpio `UMC-750 → VF-2 → ST-20`.

## Pendiente en ejecución autónoma (`/goal`)
- [ ] **Milestone 4 — Guía de usuario, atajos, persistencia por máquina y auditoría final**: `UserGuideModal.tsx`, `docs/USER_GUIDE.md`, atajos (`Space`, `←/→`, `R`, `1–4`, `?`), IndexedDB por máquina, auditoría visual 3 máquinas (incluyendo verificación orbital trasera de la junta UMC-750), push GitHub y deploy final.
