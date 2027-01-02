# HANDOFF — Estado del Proyecto CNC Learning & Simulation

> Última actualización: **Milestone 1 (Torno Haas ST-20 — grounding, librea y barrenado T06)** completado y verificado visualmente en navegador. Siguen **Milestones 2 (Haas VF-2 3 ejes)**, **3 (Haas UMC-750 5 ejes A/C)** y **4 (Guía de usuario, atajos y auditoría final)**.

## Hitos completados
- [x] **Fundación Headless & Visor 3D CAD (Fases 1A–2)**:
  - Frontera headless estricta (`eslint.config.js` + `headless-boundary.test.ts`).
  - Cinemática `toolToMcs`/`workpieceToMcs` lista para 2X/3X/5X A/C (`src/engine/kinematics/kinematicModel.ts`).
  - Rotaciones puras $\det(M)=+1$ en `src/engine/kinematics/isoToThree.ts` (torno `rear`/`front`, fresado).
  - Parser `rs274-ngc+lathe-iso` v0.1, `CNC-IR`, `motion-planner`, remoción dual `r_ext(z)`/`r_int(z)` continua y progresiva (`ADVANCE_TIME` en Web Worker Transferables), colisiones, checkpoints deterministas, 10 ecuaciones Groover/Boothroyd con KaTeX y laboratorio What-If.
  - UI tipo VirtLabs (`TopBar`, `RightInspectorDrawer`, `FloatingViewportControls`, `FloatingDroPill`), español con siglas CNC universales en `src/i18n/es.ts`.
  - Documentación persistente de despliegue Google Cloud Run (`docs/DEPLOYMENT.md`).
- [x] **Milestone 1 — Torno CNC Haas ST-20 (grounding físico, librea y utilería T01–T06)**:
  - Cámara ampliada (`chamberBackZ = -385`, `chamberRightZ >= 390`, `chamberTopY = 300`, `slantRailYLocal = 335`) con invariante headless `evaluateTurretEnclosureBounds()` (`latheRigDimensions.ts`, 18/18 tests).
  - Librea Haas ST-20 en gabinete y LCD (`ST-20 · TORNO CNC · G54`, franjas rojas `#c81e24`, techo sellado, volante `MPG · JOG`, luces LED interiores cálidas).
  - Cero piezas flotantes: bancada monolítica de fundición (`rearMonolith` / `frontBedPedestal`), guías lineales Z + husillo a bolas siempre visibles, guardas telescópicas Z/X dinámicas, carro Z (`zSaddleGroup`) con 4 patines y servomotor X, placa X empernada al cabezal BMT.
  - Transportador helicoidal de virutas (*chip auger*) en mm reales (`520 mm` base, escala proporcional sin deformar el radio del tubo) alojado limpiamente dentro del canal inferior.
  - Escala láser y graduaciones `10–50 mm` / `S16Q-SCLCR 09` en barra de mandrinar `T06` corregidas (fila única derecha, sin solapamiento, relación de aspecto cilíndrica corregida).
  - Verificación en navegador: **0 errores JS/WebGL**, gabinete trasero/lateral 100 % sellado, auger contenido en canal, `T06` legible.

## Resultados reales de verificación (Milestone 1)
- `npm run lint` → **0 errores**
- `npx vitest run` → **9/9 archivos, 51/51 pruebas en verde**
- `npm run build` → **0 errores** (`tsc -b && vite build`)
- Despliegue activo Cloud Run: `https://cnc-learning-sim-606741242552.us-east1.run.app` (proyecto `vital-spring-v4flp`, región `us-east1`, Starter Tier).

## Pendiente en ejecución autónoma (`/goal`)
- [ ] **Milestone 2 — Fresadora CNC 3 ejes (Haas VF-2)**: parser `rs274-ngc+mill-iso`, remoción heightfield 2.5D continua, colisiones, fórmulas `milling.*`, 5 herramientas CAT40, 3 ejercicios, rig 3D Haas VF-2, worker/UI multimáquina, tests, QA visual, push GitHub y deploy Cloud Run.
- [ ] **Milestone 3 — Fresadora CNC 5 ejes A/C Trunnion (Haas UMC-750)**: SDF 3D `Int16Array` cuantizado + cápsula orientada, `G43.4` TCPC, Surface Nets por chunks, rig 3D Haas UMC-750 con trunnion basculante A/C, 3 ejercicios, tests, QA visual, push GitHub y deploy Cloud Run.
- [ ] **Milestone 4 — Guía de usuario, atajos, persistencia por máquina y auditoría final**: `UserGuideModal.tsx`, `docs/USER_GUIDE.md`, atajos (`Space`, `←/→`, `R`, `1–4`, `?`), IndexedDB por máquina, auditoría visual 3 máquinas, push GitHub y deploy final.
