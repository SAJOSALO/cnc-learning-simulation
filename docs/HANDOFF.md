# HANDOFF — Estado del Proyecto CNC Learning & Simulation

> Última actualización: **Milestone 1 (Haas ST-20 Torno CNC)** y **Milestone 2 (Haas VF-2 Fresadora 3 Ejes)** completados, verificados visualmente en navegador y listos para producción. Siguen **Milestone 3 (Haas UMC-750 5 Ejes Trunnion A/C)** y **Milestone 4 (Guía de usuario, atajos, IndexedDB multimáquina y auditoría final)**.

## Hitos completados
- [x] **Milestone 1 — Torno CNC Haas ST-20 (`2594330`, Cloud Run `cnc-learning-sim-00004-md4`)**:
  - Cámara ampliada con invariante headless `evaluateTurretEnclosureBounds()`, bancada monolítica, guías Z/X, guardas telescópicas, carro Z, transportador helicoidal de virutas (*chip auger*) en mm reales, librea Haas ST-20, escala láser `T06` corregida.
- [x] **Milestone 2 — Fresadora CNC Vertical 3 Ejes Haas VF-2**:
  - Núcleo headless `rs274-ngc+mill-iso` v0.1 (`millIr.ts`, `millParser.ts` con `G20/G21`, `G17`, `G2/G3`, `G43`, `G80/G81/G83`, `M6 Txx`, conservación de nombres descriptivos `OP1/OP2/OP3`, diagnósticos explícitos).
  - Planificador 3D (`millMotionPlanner.ts`), remoción continua heightfield 2.5D (`MillHeightfieldProfile` anti-tunneling), colisiones (`VISE_COLLISION`, `RAPID_IN_MATERIAL`, `SPINDLE_OFF_CUT`, `AXIS_LIMIT_EXCEEDED`), `Mill3AxisSimulationController` con checkpoints y `advanceToTime()`.
  - 8 fórmulas de fresado Groover/Boothroyd (`milling.*`, total **18 fórmulas** registradas), 5 herramientas CAT40 (`T01`–`T05`), 3 ejercicios (`vf2-pocket-holes`, `vf2-island-contour`, `vf2-ballnose-channels`).
  - Mesher sólido watertight (`millHeightfieldMeshBuilder.ts` — asignación exacta de vértices de pared sin shards ni voladizos), herramental CAT40 realista (`millToolMeshBuilder.ts`: face mill 5 insertos APKT, fresas helicoidales plana/esférica, broca helicoidal bicolor), rig Haas VF-2 sellado con columna, SMTC 20 estaciones, mesa ranura T, prensa Kurt D688, puertas corredizas, panel NGC + MPG y vista `Superior` despejada.
  - Worker y UI multimáquina (`MachineSelectorModal` activo, `StockSetupDialog` bloque + prensa, `ToolLibraryDialog` CAT40 + SVG, `MeasureCaliperDialog` Z-map 2D, `TelemetryPanel`/`EquationDictionaryPanel` fresado, `FloatingDroPill` `X Y Z`).
  - Limpieza de `optionalGlbUrl` en `presets.ts` (eliminó 403/404 muertos).

## Resultados reales de verificación (Milestone 2)
- `npm run lint` → **0 errores**
- `npx vitest run` → **10/10 archivos, 57/57 pruebas en verde**
- `npm run build` → **0 errores** (`tsc -b && vite build`)
- QA visual navegador (7/7 checks en verde): **0 errores JS/WebGL**, 0 shards negros en `t=0`, gabinete sellado sin hueco ni z-fighting, `Corte` y `Superior` limpios, `Medir 2D` sin crestas residuales, etiquetas `OP1/OP2/OP3` correctas, ida y vuelta `ST-20 ↔ VF-2` limpia.

## Pendiente en ejecución autónoma (`/goal`)
- [ ] **Milestone 3 — Fresadora CNC 5 ejes A/C Trunnion (Haas UMC-750)**: SDF 3D `Int16Array` cuantizado + cápsula orientada, `G43.4` TCPC, Surface Nets por chunks, rig 3D Haas UMC-750 con torres trunnion / cuna A / plato C, 3 ejercicios, tests, QA visual, push GitHub y deploy Cloud Run.
- [ ] **Milestone 4 — Guía de usuario, atajos, persistencia por máquina y auditoría final**: `UserGuideModal.tsx`, `docs/USER_GUIDE.md`, atajos (`Space`, `←/→`, `R`, `1–4`, `?`), IndexedDB por máquina, auditoría visual 3 máquinas, push GitHub y deploy final.
