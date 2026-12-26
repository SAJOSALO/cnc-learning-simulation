# ADR-001 — Sistemas de coordenadas, unidades canónicas y cadena cinemática

- **Estado**: Aceptado
- **Fase**: 1A (fundación)

## Contexto
Los simuladores CNC fallan con frecuencia al mezclar milímetros/pulgadas, modo diametral/radial, orientación de torreta (`rear` vs `front`) o convenciones de ejes de Three.js (`+Y` arriba) frente a ISO 841 (`+Z` husillo). Además, en fresadoras de 5 ejes con mesa *trunnion* (A/C), la pieza rota mientras la herramienta traslada.

## Decisión
1. **Unidades canónicas internas**: `mm` (longitud), `s` (tiempo), `rpm` (velocidad angular de husillo), `rad` (ángulos cinemáticos).
   - Conversión `G20` (`1 in = 25.4 mm`) **una sola vez** en el parser antes de emitir `CNC-IR`.
2. **Marcos explícitos**: `MCS` (Machine Coordinate System), `WCS` (`G54–G59`), `TCS` (Tool Coordinate System).
3. **Cadena cinemática dividida** (basada en Boothroyd & Knight, Fig. 1.2a/b — ISO 841; Groover Cap. 37.3):
   - Interfaz `KinematicModel` con dos ramas: `toolToMcs` y `workpieceToMcs`, más `toolInWcs = invertRigid(workpieceToMcs) * toolToMcs`.
   - En torno 2 ejes y fresadora 3 ejes, `workpieceToMcs` incorpora el offset `WCS`. En 5 ejes *trunnion* A/C, `workpieceToMcs` incorpora además las rotaciones de mesa `A` y `C`.
4. **Orientación de torreta del torno**:
   - Default `turretSide: 'rear'` (`+X_iso` radial hacia la torreta trasera / arriba en vista lateral estándar).
   - Soporte nativo `'front'` (`+X_iso` hacia abajo, equivalente al simulador VirtLabs) configurable en `MachineProfile`.
   - Regla de mano derecha siempre válida: $+Y_{\text{iso}} = Z_{\text{iso}} \times X_{\text{iso}}$.
   - Modo de programación `xProgrammingMode: 'diameter' | 'radius'` (default `'diameter'`).
5. **Mapeo puro ISO → Three.js** ($\det(M) = +1$, rotación derecha pura, sin espejado):
   - Torno `rear`: $(x, y, z)_{\text{iso}} \mapsto (z, x, y)_{\text{three}}$
   - Torno `front`: $(x, y, z)_{\text{iso}} \mapsto (z, -x, -y)_{\text{three}}$ (rotación 180° respecto al husillo $+Z_{\text{iso}}$)
   - Fresado: $(x, y, z)_{\text{iso}} \mapsto (x, z, -y)_{\text{three}}$

## Consecuencias
- Cero refactorización al pasar de Torno 2X → Fresadora 3X → Fresadora 5X A/C.
- Los arcos `G2/G3` en el plano `G18` conservan rigor geométrico tanto para torreta trasera como delantera.
