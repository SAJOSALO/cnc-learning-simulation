import * as THREE from 'three';
import type { MaterialISO } from '@/data/schemas/material.schema';
import type { VoxelChunksPayload } from '@/engine/material-removal/contracts';

const CUBE_CORNERS: readonly [number, number, number][] = [
  [0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0],
  [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1],
];

const CUBE_EDGES: readonly [number, number][] = [
  [0, 1], [2, 3], [4, 5], [6, 7],
  [0, 2], [1, 3], [4, 6], [5, 7],
  [0, 4], [1, 5], [2, 6], [3, 7],
];

/**
 * Smooth Surface Nets isosurface extractor for quantized Int16Array 3D SDF payloads.
 * Converts vertices via pure right-handed MILL_ISO_TO_THREE: (x, y, z)_iso -> (x, z, -y)_three.
 * Outward winding is derived analytically from sign-change direction for guaranteed FrontSide shading.
 */
export function buildVoxelSurfaceNetsGeometry(
  payload: VoxelChunksPayload,
  material: MaterialISO,
): THREE.BufferGeometry {
  const chunk = payload.chunks[0];
  const { nx, ny, nz, voxelSizeMm: v, originX, originY, originZ, sdfScale } = payload;
  const sdf = chunk.sdf;
  const state = chunk.surfaceState;
  const nxy = nx * ny;
  const cxN = nx - 1;
  const cyN = ny - 1;
  const czN = nz - 1;
  const invScale = 1 / sdfScale;

  // Map cell (ix, iy, iz) -> vertex index (-1 if cell has no sign change)
  const cellVert = new Int32Array(cxN * cyN * czN);
  cellVert.fill(-1);

  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const rawCol = new THREE.Color(material.colorHex);
  const cutCol = new THREE.Color(material.machinedColorHex);
  const drillCol = new THREE.Color(material.machinedColorHex).multiplyScalar(0.84);

  const vals = new Float32Array(8);

  // 1. Place one smooth averaged zero-crossing vertex inside every active sign-changing cell
  for (let iz = 0; iz < czN; iz++) {
    const zBase = iz * nxy;
    const cZBase = iz * cxN * cyN;
    for (let iy = 0; iy < cyN; iy++) {
      const cYBase = cZBase + iy * cxN;
      for (let ix = 0; ix < cxN; ix++) {
        let mask = 0;
        let maxState = 0;
        for (let c = 0; c < 8; c++) {
          const [ox, oy, oz] = CUBE_CORNERS[c];
          const idx = (iz + oz) * nxy + (iy + oy) * nx + (ix + ox);
          const d = sdf[idx] * invScale;
          vals[c] = d;
          if (d < 0) mask |= 1 << c;
          const st = state[idx];
          if (st > maxState) maxState = st;
        }
        if (mask === 0 || mask === 255) continue;

        let sx = 0;
        let sy = 0;
        let sz = 0;
        let crossings = 0;

        for (let e = 0; e < 12; e++) {
          const [a, b] = CUBE_EDGES[e];
          const da = vals[a];
          const db = vals[b];
          if ((da < 0) === (db < 0)) continue;
          const denom = da - db;
          const t = Math.abs(denom) < 1e-6 ? 0.5 : Math.max(0, Math.min(1, da / denom));
          const ca = CUBE_CORNERS[a];
          const cb = CUBE_CORNERS[b];
          sx += ca[0] + (cb[0] - ca[0]) * t;
          sy += ca[1] + (cb[1] - ca[1]) * t;
          sz += ca[2] + (cb[2] - ca[2]) * t;
          crossings++;
        }

        if (crossings === 0) continue;
        const isoX = originX + (ix + sx / crossings) * v;
        const isoY = originY + (iy + sy / crossings) * v;
        const isoZ = originZ + (iz + sz / crossings) * v;

        const vIdx = positions.length / 3;
        cellVert[cYBase + ix] = vIdx;
        // MILL_ISO_TO_THREE: (x, y, z)_iso -> (x, z, -y)_three
        positions.push(isoX, isoZ, -isoY);

        const col = maxState === 2 ? drillCol : maxState === 1 ? cutCol : rawCol;
        colors.push(col.r, col.g, col.b);
      }
    }
    void zBase;
  }

  const cIdx = (x: number, y: number, z: number) => cellVert[z * cxN * cyN + y * cxN + x];
  const emitQuad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (!flip) {
      indices.push(a, b, c, a, c, d);
    } else {
      indices.push(a, c, b, a, d, c);
    }
  };

  // 2. Emit outward-wound quads for all interior sign-changing edges along X, Y, Z
  // X-edges: between (ix, iy, iz) and (ix+1, iy, iz)
  for (let iz = 1; iz < nz - 1; iz++) {
    for (let iy = 1; iy < ny - 1; iy++) {
      for (let ix = 0; ix < cxN; ix++) {
        const s0 = sdf[iz * nxy + iy * nx + ix];
        const s1 = sdf[iz * nxy + iy * nx + ix + 1];
        if ((s0 < 0) === (s1 < 0)) continue;
        emitQuad(
          cIdx(ix, iy - 1, iz - 1),
          cIdx(ix, iy, iz - 1),
          cIdx(ix, iy, iz),
          cIdx(ix, iy - 1, iz),
          s0 >= 0,
        );
      }
    }
  }

  // Y-edges: between (ix, iy, iz) and (ix, iy+1, iz)
  for (let iz = 1; iz < nz - 1; iz++) {
    for (let iy = 0; iy < cyN; iy++) {
      for (let ix = 1; ix < nx - 1; ix++) {
        const s0 = sdf[iz * nxy + iy * nx + ix];
        const s1 = sdf[iz * nxy + (iy + 1) * nx + ix];
        if ((s0 < 0) === (s1 < 0)) continue;
        emitQuad(
          cIdx(ix - 1, iy, iz - 1),
          cIdx(ix - 1, iy, iz),
          cIdx(ix, iy, iz),
          cIdx(ix, iy, iz - 1),
          s0 >= 0,
        );
      }
    }
  }

  // Z-edges: between (ix, iy, iz) and (ix, iy, iz+1)
  for (let iz = 0; iz < czN; iz++) {
    for (let iy = 1; iy < ny - 1; iy++) {
      for (let ix = 1; ix < nx - 1; ix++) {
        const s0 = sdf[iz * nxy + iy * nx + ix];
        const s1 = sdf[(iz + 1) * nxy + iy * nx + ix];
        if ((s0 < 0) === (s1 < 0)) continue;
        emitQuad(
          cIdx(ix - 1, iy - 1, iz),
          cIdx(ix, iy - 1, iz),
          cIdx(ix, iy, iz),
          cIdx(ix - 1, iy, iz),
          s0 >= 0,
        );
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  // Assign triplanar-dominant UVs so procedural milled-metal bump/roughness maps render cleanly on every 5X face
  const posAttr = geo.attributes.position as THREE.BufferAttribute;
  const normAttr = geo.attributes.normal as THREE.BufferAttribute;
  const uvArr = new Float32Array(posAttr.count * 2);
  const uvScale = 1 / 38;
  for (let i = 0; i < posAttr.count; i++) {
    const px = posAttr.getX(i);
    const py = posAttr.getY(i);
    const pz = posAttr.getZ(i);
    const anx = Math.abs(normAttr.getX(i));
    const any = Math.abs(normAttr.getY(i));
    const anz = Math.abs(normAttr.getZ(i));
    if (any >= anx && any >= anz) {
      uvArr[i * 2] = px * uvScale;
      uvArr[i * 2 + 1] = pz * uvScale;
    } else if (anx >= anz) {
      uvArr[i * 2] = pz * uvScale;
      uvArr[i * 2 + 1] = py * uvScale;
    } else {
      uvArr[i * 2] = px * uvScale;
      uvArr[i * 2 + 1] = py * uvScale;
    }
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
  return geo;
}
