# Guía de Usuario — CNC Learning & Simulation

Manual completo en español para operar las tres máquinas virtuales inspiradas en centros industriales Haas: **Torno CNC 2 Ejes (Haas ST-20)**, **Fresadora Vertical 3 Ejes (Haas VF-2)** y **Fresadora 5 Ejes Trunnion A/C (Haas UMC-750)**.

> **Honestidad física y normativa:** los dialectos implementados son subconjuntos explícitos (`rs274-ngc+lathe-iso v0.1` y `rs274-ngc+mill-iso v0.1`). No se declara conformidad universal con ISO 6983. Cualquier instrucción no soportada emite un diagnóstico explícito con número de línea; jamás se ignora en silencio. Solo se reportan magnitudes físicas calculables (sin fuerzas triaxiales `Fx/Fy/Fz`, temperatura `°C`, vibración FFT ni predicciones de IA).

---

## 1. Inicio rápido

1. **Seleccionar máquina**: pulsa la píldora superior izquierda (ej. `TORNO-CNC / G54`) para alternar entre las tres máquinas activas. Cada máquina conserva su propio programa G-code, bruto y montaje en `IndexedDB` (persistencia local del navegador).
2. **Elegir ejercicio o editar G-code**: abre el panel lateral derecho (`Panel`), entra en la pestaña **Proyecto** o **G-code**, carga uno de los ejercicios de referencia o modifica el código y pulsa **Compilar**.
3. **Reproducir y controlar el tiempo**: usa la barra inferior para `Reiniciar`, `Paso atrás`, `Reproducir / Pausar`, `Paso adelante`, la barra de progreso interactiva (*scrubbing*) y el selector de velocidad (`0.25×` a `10×`).
4. **Inspeccionar el proceso**: usa **Orbitar / Desplazar / Encuadrar**, **Sección**, las capas de visibilidad (**Bruto**, **Trayectorias**, **Remoción**, **Máquina**, **Cabina**, **Puerta abierta**, **Colisiones**, **Virutas**), el **ViewCube** superior derecho y las vistas rápidas (`General`, `Corte`, `Frontal`, `Superior`).
5. **Medir e interpretar la física**: abre **Medir 2D** para inspeccionar cotas con el calibrador específico de cada máquina y consulta **Telemetría**, **Ecuaciones** (con modo *What-If*) y **Validación**.

---

## 2. Las tres máquinas CNC

### 2.1 Torno CNC 2 Ejes (`TORNO-CNC` · estilo Haas ST-20)
- **Ejes y arquitectura**: bancada inclinada 35° con torreta BMT lateral de 12 estaciones (**trasera** por defecto; conmutable a **delantera** para comparación pedagógica tipo VirtLabs), programación `X` diametral o radial, husillo 30–4 500 RPM (11 kW, `η = 0.80`), rápidos 15 000 mm/min, contrapunto (`Auto` / `Aplicado` / `Retraído`) y transportador helicoidal de virutas (*chip auger*).
- **Remoción de material**: perfil axilsimétrico 2D continuo con actualización en tiempo real (`ADVANCE_TIME`).
- **Herramental (`T01`–`T06`)**:
  | Estación | Descripción | Código / Referencia ISO |
  | --- | --- | --- |
  | `T01` | Desbaste exterior | `CNMG 120408` |
  | `T02` | Acabado exterior | `CCMT 09T304` |
  | `T03` | Ranurado exterior 3 mm | Lama de ranurado |
  | `T04` | Roscado ISO 60° | `16ER AG60` |
  | `T05` | Broca axial Ø14 mm | Helicoidal bicolor |
  | `T06` | Mandrinado interior | `S16Q-SCLCR 09` |
- **Ejercicios incluidos**:
  - *Eje escalonado (Refrentado + Cilindrado)* — `AISI 1045`, `G96/G50`.
  - *Eje perfilado con ranurado y roscado M24x2* — `Al 6061-T6`, `G2/G3`, `T0303`, `G97 + G32`.
  - *Buje escalonado (Taladrado + Mandrinado)* — `T05`, `T06`.
  - *Diagnóstico de colisión (G0 en material)* — caso pedagógico de validación.

### 2.2 Fresadora CNC Vertical 3 Ejes (`VF-2 · 3X` · Haas VF-2)
- **Ejes y arquitectura**: centro de mecanizado vertical `X/Y/Z` con husillo `CAT40` directo (50–8 100 RPM, 22.4 kW, `η = 0.85`, rápidos 25 400 mm/min), cambiador lateral SMTC de 20 herramientas, mesa con ranuras en T, prensa **Kurt D688** y gabinete sellado con puertas corredizas.
- **Remoción de material**: mapa de alturas 2.5D (*heightfield*) continuo anti-tunneling y malla sólida estanca.
- **Origen `WCS G54`**: centro superior del bloque en `Z = 0`.
- **Herramental `CAT40` (`T01`–`T05`)**:
  | Estación | Descripción | Referencia ISO |
  | --- | --- | --- |
  | `T01` | Fresa de planear Ø50 mm (5 insertos APKT) | `R245-050Q22-12M` |
  | `T02` | Fresa plana carburo Ø12 mm (4 filos) | `VHM-E4-120-28` |
  | `T03` | Fresa plana acabado Ø8 mm (4 filos) | `VHM-E4-080-22` |
  | `T04` | Fresa punta esférica Ø10 mm (`R5`) | `VHM-BN2-100-R5` |
  | `T05` | Broca helicoidal HSS-Co Ø10 mm (118°) | `DIN338-HSSCo-100` |
- **Ejercicios incluidos**:
  - *Planeado, cajera escalonada y barrenos G83* (`Al 6061-T6`).
  - *Isla circular y ranura chavetero*.
  - *Acabado de canales con fresa esférica*.
- **Tip de inspección**: la vista rápida **Superior** (`4`) oculta temporalmente el cabezal para inspeccionar el relieve mecanizado sin obstrucciones.

### 2.3 Fresadora CNC 5 Ejes Trunnion A/C (`UMC-750 · 5X` · Haas UMC-750)
- **Ejes y arquitectura**: puente pórtico `X/Y/Z` sobre mesa **trunnion basculante/rotativa A/C** (`A: -35.5° a +111°`, `C: ±1440°` continuo), husillo `CAT40` (50–12 000 RPM, 22.4 kW, `η = 0.85`, rápidos 30 500 mm/min), prensa autocentrante elevada y TCPC (`G43.4`).
- **Remoción de material**: campo de distancia con signo 3D (**SDF**) en vóxeles cuantizados `Int16Array` (`1.6 mm`), sustracción volumétrica de cápsula/cilindro/cono 118° orientada y extracción de isosuperficie suave (*Surface Nets*).
- **Herramental**: comparte el catálogo `CAT40` (`T01`–`T05`) con `G43.4 Hxx`.
- **Ejercicios incluidos**:
  - *Indexado 3+2: cajera superior y 4 caras inclinadas* (`Al 6061-T6`).
  - *Contorneado simultáneo 5 ejes TCPC* (giro continuo `C 0°→360°`, `A 20°–38°`).
  - *Pirámide truncada 5 caras (3+2)* (`AISI 1045`).

---

## 3. Dialectos G-code soportados

Unidades internas canónicas: `mm`, `s`, `rpm`, `rad`. La conversión imperial `G20` (`1 in = 25.4 mm`) ocurre una sola vez al compilar.

### Torno — `rs274-ngc+lathe-iso v0.1`
- **Planos y modos**: `G18` (ZX), `G20/G21`, `G90/G91`, `G94/G95`, `G54`, `G40` (cancelación radio de nariz).
- **Velocidad de husillo**: `G96` (VCC constante con límite `G50 S...`), `G97` (RPM fijas), `M3/M4/M5`.
- **Movimiento y ciclos**: `G0` (rápido), `G1` (lineal), `G2/G3` (circular), `G32` (roscado sincronizado con paso `F`).
- **Herramientas y auxiliares**: `TxxYY` (estación y corrector), `M8/M9` (refrigerante), `M30` (fin).

### Fresado 3X y 5X — `rs274-ngc+mill-iso v0.1`
- **Planos y modos**: `G17` (XY), `G20/G21`, `G90/G94`, `G40`, `G54`.
- **Movimiento**: `G0`, `G1`, `G2/G3` (arcos `I/J`), ejes rotativos `A` y `C` en `UMC-750`.
- **Compensación y ciclos fijos**: `G43 Hxx` (3X), `G43.4 Hxx` (TCPC 5X), `G49`, `G80`, `G81` (taladrado simple), `G83` (picoteo).
- **Herramientas y auxiliares**: `M6 Txx`, `S... M3/M5`, `M8/M9`, `M30`.
- **Etiquetas de secuencia**: los comentarios `(OP1: ...)` antes de un cambio o bloque etiquetan la operación en el panel **Secuencia** y la línea de tiempo.

---

## 4. Calibradores de medición 2D (`Medir 2D`)

- **Torno (`ST-20`)**: perfil diametral/radial axial para verificar diámetros exteriores/interiores y longitudes de escalones.
- **Fresadora 3X (`VF-2`)**: mapa de alturas `Z` 2D para medir profundidades de cajera, islas y barrenos.
- **Fresadora 5X (`UMC-750`)**: corte horizontal **Z-slice** del campo SDF 3D con deslizador de altura `Z` para inspeccionar canales inclinados y cavidades internas.

---

## 5. Telemetría, ecuaciones y modo *What-If*

El diccionario integra **18 fórmulas registradas** (10 de torneado `turning.*` y 8 de fresado `milling.*`) con etiqueta explícita de `modelStatus`:

- **Exacta**: relaciones cinemáticas y geométricas exactas (`spindle_rpm`, `cutting_speed`, `feed_rate`, `feed_per_tooth`, `mrr_exact`, `cutting_time`).
- **Aproximada ideal**: modelos teóricos idealizados (`mrr_approx`, `surface_roughness_rmax`, `surface_roughness_ra`).
- **Referencia empírica**: estimaciones de potencia basadas en presión específica de corte `kcRefMpa` (Groover / Boothroyd: `cutting_power`, `motor_power`).

Haz clic en cualquier métrica de **Telemetría** para abrir su ecuación en **Ecuaciones** y activar el modo **What-If** para variar parámetros sin modificar el programa.

---

## 6. Panel de Validación y colisiones

El motor clasifica incidencias con severidad y línea de origen para saltar directamente al segmento problemático:

- **Diagnósticos del parser**: códigos no soportados, argumentos faltantes o sintaxis inválida.
- **Eventos de colisión**:
  - `AXIS_LIMIT_EXCEEDED`: límite de carrera lineal o rotativo (`A`/`C`) excedido.
  - `RAPID_IN_MATERIAL`: avance rápido `G0` atravesando bruto o pieza.
  - `SPINDLE_OFF_CUT`: corte con husillo apagado (`M5` o `S0`).
  - `VISE_COLLISION` / `TABLE_COLLISION`: contacto con prensa Kurt o mesa/plato rotativo.

---

## 7. Atajos de teclado

Los atajos se desactivan automáticamente cuando el foco está dentro de un campo de texto, editor G-code o lista desplegable (`input`, `textarea`, `select`).

| Tecla | Acción |
| --- | --- |
| `Espacio` | Reproducir / Pausar simulación |
| `←` | Paso atrás (bloque anterior) |
| `→` | Paso adelante (bloque siguiente) |
| `R` | Reiniciar simulación al inicio (`t = 0 s`) |
| `1` | Vista rápida **General** |
| `2` | Vista rápida **Corte** |
| `3` | Vista rápida **Frontal** |
| `4` | Vista rápida **Superior** (oculta cabezal en VF-2 / UMC-750) |
| `?` | Abrir / cerrar esta **Guía de usuario** |
| `Esc` | Cerrar el diálogo modal activo |
