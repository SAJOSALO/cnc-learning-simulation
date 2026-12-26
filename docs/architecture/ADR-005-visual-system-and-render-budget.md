# ADR-005 — Sistema visual CAD claro y presupuesto de renderizado

- **Estado**: Aceptado
- **Fase**: 1B (implementación del visor y shell)

## Contexto
El simulador debe alcanzar estética industrial limpia tipo estudio CAD claro manteniendo 30–60 FPS estables en portátiles estándar mientras actualiza geometría mutada desde un Web Worker.

## Decisión
1. **Motor 3D**: **Three.js puro imperativo** (`ViewportController` montado en `<canvas ref>`), sin React Three Fiber, para control directo de `BufferGeometry` mutables desde `Transferable Objects` y cero reconciliación de React a 60 FPS.
2. **Estética 60-30-10 modo claro CAD**:
   - 60% fondo estudio `#F4F6F9`, 30% paneles `#FFFFFF` con divisores `1px solid #E2E8F0`, 10% acento azul precisión `#2563EB`.
   - Colores semánticos de ejes consistentes: `X` `#EF4444`, `Y` `#22C55E`, `Z` `#3B82F6`.
   - Tipografía limpia con `font-variant-numeric: tabular-nums` en coordenadas, DRO y KPIs.
3. **Iluminación y shaders ligeros**:
   - `RoomEnvironment` + `PMREMGenerator` + `ACESFilmicToneMapping` (`SRGBColorSpace`).
   - Piso de grilla métrica infinita en `ShaderMaterial` con derivadas `fwidth()` (1 solo quad, doble escala 10 mm / 50 mm, desvanecimiento radial).
   - Diferenciación visual bruto vs mecanizado con rugosidad/color por vértice + textura procedural de marcas de torneado modulada por `lastFeed`.
4. **Presupuesto de rendimiento**:
   - Presets: `Rendimiento` (DPR 1, sin sombras), `Balanceado` (DPR ≤ 1.5, sombras 1024), `Estudio` (DPR ≤ 2, sombras 2048).
   - Telemetría React actualizada vía suscripción throttled (~12–15 Hz).
   - Carcasas `.glb` estáticas opcionales desde `public/models/`; zona de corte (barra, mordazas, inserto) siempre paramétrica desde el motor.
5. **Exclusiones explícitas**: NO existe ventana flotante `Tool camera` (PiP); tampoco paneles ficticios de sensores/IA.
6. **Idioma**: español principal con siglas técnicas universales, respaldado por `src/i18n/es.ts`.

## Consecuencias
- Calidad visual de nivel estudio CAD con costo de GPU/CPU mínimo y código fácilmente extensible.
