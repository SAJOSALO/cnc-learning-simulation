# ADR-002 — Dialecto G-code y alcance explícito

- **Estado**: Aceptado
- **Fase**: 1A (definición), 2 (implementación completa de torno)

## Contexto
No existe una implementación única universal de ISO 6983 en la industria (Fanuc, Sinumerik, Haas, LinuxCNC difieren en `G96`/`G50` vs `G96 D...`, selección de herramienta `T0101` vs `M6 T1`, etc.). Prometer "conformidad ISO 6983 total" induce errores pedagógicos.

## Decisión
- Definir explícitamente el dialecto inicial **`rs274-ngc+lathe-iso` (v0.1)**, basado en RS274/NGC con extensiones habituales de torno ISO/Fanuc.
- **Códigos soportados en Torno (Fase 2)**:
  - Movimiento: `G0`, `G1`, `G2`, `G3`, `G4` (`P` en segundos o `X`), `G28`.
  - Planos y unidades: `G18` (ZX torno), `G20` (pulgadas → convertidas una sola vez a `mm`), `G21` (mm).
  - Compensación de radio de punta: `G40`, `G41`, `G42` (usando `RE` + cuadrante `P1..P9`).
  - Husillo y velocidad: `G96` (VCC, `S` en `m/min`), `G97` (RPM fijas), **`G50 S...`** (límite máximo de RPM en torno; se documenta que en dialectos tipo Haas/LinuxCNC suele ser `G96 D...`).
  - Avance y coordenadas: `G54–G59`, `G90` (absoluto), `G91` (incremental, además de `U`/`W` incrementales en torno), `G94` (`mm/min`), `G95` (`mm/rev`).
  - Roscado básico: `G32`, `G33` (validación matemática exacta de sincronía paso/avance y estabilidad de husillo).
  - Misceláneos: `M0`, `M1`, `M2`, `M3`, `M4`, `M5`, `M8`, `M9`, `M30`.
  - Herramienta: **`Txxmm`** (estación `01–12` + corrector `01–12`). `M6 Txx` queda reservado para fresado (Fase 3+).
- **Fuera del primer corte (rechazados con diagnóstico explícito y número de línea)**: ciclos enlatados (`G70`, `G71`, `G72`, `G76`), macros/variables `#`, subprogramas `M98/M99` y cualquier código no reconocido.

## Consecuencias
- Nunca se ignora una instrucción en silencio; el estudiante recibe retroalimentación clara con número de línea y motivo.
