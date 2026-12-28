# CNC Learning & Simulation

Aplicación web de simulación y aprendizaje CNC con rigor de ingeniería industrial y diseño de estudio CAD claro (60-30-10).

## Capacidades actuales (Fases 1A, 1B y 2 — Torno CNC)
- **Núcleo headless puro** (`src/engine/`, `src/data/`): desacoplado de React, Three.js y APIs del DOM (reforzado con ESLint + Vitest).
- **Cinemática y coordenadas (ADR-001)**: unidades canónicas `mm, s, rpm, rad`, conversión `G20` única en parser, `MCS`/`WCS`/`TCS`, torreta trasera (`rear`) y delantera (`front` para comparar con VirtLabs), modo `X Ø` / `X r`, rotaciones puras $\det(M) = +1$, cadena de doble rama lista para 5 ejes A/C.
- **Herramental paramétrico ISO**: decodificadores `parseIso1832()` y `parseIso5608()`, campos alineados a ISO 13399 (`RE`, `IC`, `LE`, `S`, `KAPR`, `OAL`, `HF`, `B`, `LF`, `WF`, `DC`), validación de compatibilidad forma/incidencia/sujeción/tamaño y geometría 2D compartida entre colisiones y extrusión 3D.
- **Motor de Torno CNC**: parser `rs274-ngc+lathe-iso` v0.1 con diagnósticos explícitos por línea, `CNC-IR`, planificador (`G96`/`G50`/`G97`, `G94`/`G95`, arcos `G18`, roscado sincronizado `G32`/`G33`), remoción radial dual `r_ext(z)` / `r_int(z)` continua, detección de colisiones y paso atrás determinista por *event sourcing + checkpoints*.
- **Diccionario de ecuaciones en vivo (KaTeX)**: 10 ecuaciones de torneado verificadas con Groover (5.ª ed.) y Boothroyd & Knight (2.ª ed.), sustitución en tiempo real y laboratorio interactivo *What-If*.
- **Visor 3D Three.js puro + Web Worker Transferables**: iluminación PBR `RoomEnvironment`, grilla métrica infinita `fwidth()`, plano de sección 3D, calibrador ortográfico 2D (`Medir 2D`), `ViewCube` y 4 ejercicios predefinidos.

## Desarrollo local
```bash
npm install
npm run dev
```

## Validación
```bash
npm run lint
npx vitest run
npm run build
```

## Despliegue (Google Cloud Run)
- **URL en vivo:** https://cnc-learning-sim-606741242552.us-east1.run.app
- **Proyecto / región / servicio:** `vital-spring-v4flp` · `us-east1` · `cnc-learning-sim` (Starter Tier, Node.js 22 + [`server.mjs`](server.mjs))
- **Guía completa y comandos de redespliegue/rollback:** [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md)

