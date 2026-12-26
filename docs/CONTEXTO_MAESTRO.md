# CONTEXTO MAESTRO — CNC Learning & Simulation

## 1. Origen y contexto
- Estudiante de Ingeniería Industrial, Universidad Nacional de Colombia (sede Bogotá).
- Curso detonante: Taller de Procesos Metalmecánicos.
- Referencia previa de clase: *CNC Simulator. Lathe Machine. Ver. 2.2.2 [LITE]* (VirtLabs Software, 2019). Limitaciones: pocas herramientas/insertos y solo torno.
- Filosofía dual: rigor de software industrial + enfoque educativo (explicaciones, recomendaciones, diccionario de ecuaciones en vivo y ejercicios evaluables).

## 2. Alcance definitivo y exclusiones iniciales
- **NO implementar inicialmente**: importación CAD/STEP por el usuario, Open CASCADE en navegador, constructor de máquinas desde cero, backend complejo, microservicios, simulación física completa (`Fx/Fy/Fz`, temperatura `°C`, FFT `Hz`, deformaciones), predicciones de IA ni STEP-NC completo.
- **NO implementar ventana flotante "Tool camera" (PiP)**.
- **En su lugar**: generador paramétrico de materia prima, piezas predefinidas, 3 máquinas modulares (torno activo, fresadora 3 ejes y 5 ejes A/C planificadas) y carcasas `.glb` estáticas opcionales.

## 3. Decisiones cerradas en `/grill-me`
1. **Orientación de torreta del torno**: default `turretSide: 'rear'` (`+X_iso` hacia arriba/atrás, bancada inclinada industrial), con soporte nativo `'rear' | 'front'` en `MachineProfile` y `src/engine/kinematics/` (gobernando el signo de arcos `G2`/`G3` en `G18` y la vista, permitiendo comparar con VirtLabs).
2. **Contratos headless preparados a futuro**: `KinematicModel` con doble rama (`toolToMcs` + `workpieceToMcs`) para 5 ejes A/C, `imaginaryTipQuadrant` (`1..9`) y `gaugeOffsets` en `ToolHolderSpec`, `kcRefMpa` (Groover Tabla 20.2) + parámetros Kienzle opcionales (`kc1_1`, `mc`) en `MaterialISO`, y unión discriminada `WorkpieceRenderPayload` lista para Web Worker Transferables.
3. **Motor 3D (Entrega B+)**: **Three.js puro imperativo** (`ViewportController` sobre `<canvas ref>`), 0 reconciliación de React a 60 FPS, `RoomEnvironment` + `PMREMGenerator` + `ACESFilmicToneMapping`, grilla procedural `fwidth()` en shader, textura/shader de marcas de avance según `lastFeed`, sin PiP `Tool camera`.
4. **Idioma**: español principal con siglas técnicas CNC universales (`MCS`, `WCS`, `G54`, `MRR`, `Vc`, `RPM`, `ISO`), textos desacoplados en `src/i18n/es.ts` listo para activar `en`.
5. **Sustento bibliográfico**: capítulos cortados de Groover (5.ª ed.) y Boothroyd & Knight (2.ª ed.) almacenados localmente en `Libros/extractos/` (`Libros/` en `.gitignore`), consolidados en `docs/reference/MATHEMATICAL_FOUNDATION.md`.

## 4. Máquinas (orden incremental)
1. **Torno CNC (Fase 2 — PRIMERA máquina activa)**: `turretSide: 'rear'` (configurable a `'front'`), `xProgrammingMode: 'diameter'` (configurable a `'radius'`), ejes X y Z, husillo, plato de 3 garras, torreta 12 posiciones animada, contrapunto opcional, refrigeración `M8`/`M9`. Operaciones: cilindrado ext/int, refrentado, ranurado, roscado (`G32`/`G33` validado + visualización parametrizada), taladrado axial, tronzado, mandrinado y perfilado.
2. **Fresadora CNC 3 ejes (Fase 3)**: X, Y, Z, husillo, mesa, herramientas intercambiables.
3. **Fresadora CNC 5 ejes (Fase 4)**: mesa rotativa A/C (`trunnion`), extensible a cabezal orientable, TCP, 3+2 y simultáneo.

## 5. Biblioteca paramétrica de herramientas e insertos
- Decodificadores puros: `parseIso1832()` y `parseIso5608()`.
- Campos internos alineados con ISO 13399 (`RE`, `IC`, `LE`, `S`, `KAPR`, `PSIR`, `OAL`, `HF`, `B`, `LF`, `WF`, `DC`).
- `validateInsertHolderCompatibility(insert, holder)` validando forma, incidencia/polaridad, sistema de sujeción/agujero y tamaño.
- Geometría 2D/3D generada desde esos mismos parámetros (`profile2d.ts` → `ExtrudeGeometry`) para coincidencia exacta entre cálculo y render.
- Separación física obligatoria: `cuttingZone` (corte permitido solo en `G1/G2/G3/G32` con husillo girando) vs `nonCuttingBody` (siempre colisión).

## 6. Materiales ISO
- Grupos ISO: `P`, `M`, `K`, `N`, `S`, `H`.
- Rangos marcados siempre como referencia educativa orientativa, con `kcRefMpa` trazado a Groover (5.ª ed.) Tabla 20.2.

## 7. Programación CNC y G-code
- Dialecto explícito inicial: `rs274-ngc+lathe-iso` (v0.1), basado en RS274/NGC con extensiones de torno (referencia ISO 6983 sin promesa de conformidad universal).
- Códigos: `G0, G1, G2, G3, G4, G17, G18, G19, G20, G21, G28, G40, G41, G42, G43, G50 S..., G54–G59, G90, G91, G94, G95, G96, G97, G32, G33, M0, M1, M2, M3, M4, M5, M6, M8, M9, M30`.
- Selección de herramienta: `Txxmm` en torno; `M6 Txx` reservado para fresado.
- Ciclos enlatados (`G70, G71, G72, G76`), macros y subprogramas complejos quedan fuera del primer corte y deben emitir diagnóstico explícito con número de línea.

## 8. Estándares seguidos (sin falsas promesas de conformidad)
ISO 6983, ISO 841, ISO 1832, ISO 3002, ISO 5608, ISO 13399, y a futuro (Fase 7) ISO 14649 (-10/-11/-12) e ISO 10303-238 (AP238).

## 9. Fases
1. **Fase 1A**: Fundación headless, ADRs, sustento matemático, esquemas Zod, decodificadores ISO, ecuaciones semilla y pruebas Vitest.
2. **Fase 1B**: Visor 3D de estudio CAD (Three.js puro) + Web Worker Transferables + layout 4 zonas + línea de tiempo.
3. **Fase 2**: Torno CNC completo (parser, IR, motion planner, remoción radial dual, colisiones, step forward/backward determinista, 10 ecuaciones KaTeX, setup Main Sizes, librería ISO, calibrador 2D y ejercicios).
4. **Fase 3**: Fresadora 3 ejes (benchmark Z-map vs sparse chunks).
5. **Fase 4**: Fresadora 5 ejes A/C (*trunnion*, vóxeles dispersos/SDF o multi-dexel).
6. **Fase 5**: Biblioteca avanzada de herramientas, materiales y operaciones.
7. **Fase 6**: Modo aprendizaje guiado, evaluación y optimización económica (Gilbert/Taylor).
8. **Fase 7**: Exploración STEP-NC futuro.
