# ADR-003 — Remoción de material, herramental paramétrico y reversibilidad

- **Estado**: Aceptado
- **Fase**: 1A (contratos), 2 (implementación torno)

## Contexto
Las mallas booleanas 3D generales (CSG) en el navegador son frágiles y lentas para simulación interactiva. Asimismo, definir manualmente decenas de insertos/portaherramientas en JSON duplica esfuerzo y desincroniza geometría visual y colisiones.

## Decisión
1. **Contrato común de remoción**: $W(n+1) = W(n) - S(T_n)$ sobre **barrido continuo** (submuestreo adaptativo a lo largo del segmento) para evitar *tunneling* en avances rápidos o cortes largos.
2. **Unión discriminada `WorkpieceRenderPayload`** (buffers `Float32Array`/`Uint8Array` transferibles por Web Worker):
   - Fase 2 (Torno): `lathe-profile` con perfil radial dual `r_ext(z)` y `r_int(z)` (`dz = 0.05–0.1 mm`), `isMachined`, `lastFeed` y marcas de rosca `threadMask`.
   - Fase 3 (Fresadora 3X): `heightfield-chunks` (Z-map / chunks dispersos, a decidir con benchmark).
   - Fase 4 (Fresadora 5X): `voxel-chunks` (SDF/vóxeles dispersos o multi-dexel).
3. **Herramental paramétrico ISO**:
   - Decodificadores puros `parseIso1832()` y `parseIso5608()` con nombres alineados a **ISO 13399** (`RE`, `IC`, `LE`, `S`, `KAPR`, `PSIR`, `OAL`, `HF`, `B`, `LF`, `WF`, `DC`) y conceptos ISO 3002 (Boothroyd Cap. 7.3).
   - `ToolHolderSpec` incluye `imaginaryTipQuadrant` (`1..9`, código `P` de torneado) y `gaugeOffsets` (`x`, `z`).
   - Separación física estricta: `cuttingZone` vs `nonCuttingBody`.
   - Geometría 2D (`profile2d.ts`) compartida entre detección de colisiones y `ExtrudeGeometry` 3D.
4. **Paso atrás determinista**: *event sourcing* + checkpoints periódicos del estado del perfil radial y analíticas cada $K$ segmentos. `stepBackward()` restaura el checkpoint previo más cercano y re-ejecuta de forma determinista hasta `i - 1` (cero inversión booleana inexacta).

## Consecuencias
- Coincidencia exacta 1:1 entre física/colisión y renderizado.
- Salto temporal y paso atrás bit-exacto en cualquier punto del programa.
