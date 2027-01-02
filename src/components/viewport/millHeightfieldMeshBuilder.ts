import * as THREE from 'three';
import type { MaterialISO } from '@/data/schemas/material.schema';
import type { HeightfieldChunksPayload } from '@/engine/material-removal/contracts';

interface CachedHeightfieldBuffers {
  nx: number;
  ny: number;
  positions: Float32Array;
  colors: Float32Array;
  indices: Uint32Array;
}

let cachedBuf: CachedHeightfieldBuffers | null = null;

/**
 * Builds a watertight solid BufferGeometry from a 2.5D milling heightfield payload.
 * Uses pure right-handed MILL_ISO_TO_THREE: (x, y, z)_iso -> (x, z, -y)_three.
 * Top grid winding: (v00, v10, v11) and (v00, v11, v01) -> outward +Y_three normals!
 */
export function buildMillHeightfieldGeometry(
  payload: HeightfieldChunksPayload,
  material: MaterialISO,
): THREE.BufferGeometry {
  const chunk = payload.chunks[0];
  const { nx, ny, widthMm, depthMm, heightMm } = payload;
  const heights = chunk.heights;
  const surfaceState = chunk.surfaceState;

  const topVertCount = nx * ny;
  const wallSegCount = (nx - 1) * 2 + (ny - 1) * 2;
  const wallVertCount = wallSegCount * 4;
  const totalVerts = topVertCount + wallVertCount;

  const topTriCount = (nx - 1) * (ny - 1) * 2;
  const wallTriCount = wallSegCount * 2;
  const bottomTriCount = 2;
  const totalIndices = (topTriCount + wallTriCount + bottomTriCount) * 3;

  if (!cachedBuf || cachedBuf.nx !== nx || cachedBuf.ny !== ny) {
    cachedBuf = {
      nx,
      ny,
      positions: new Float32Array((totalVerts + 4) * 3),
      colors: new Float32Array((totalVerts + 4) * 3),
      indices: new Uint32Array(totalIndices),
    };
  }

  const { positions, colors, indices } = cachedBuf;
  const rawCol = new THREE.Color(material.colorHex);
  const cutCol = new THREE.Color(material.machinedColorHex);
  const drillCol = new THREE.Color(material.machinedColorHex).multiplyScalar(0.86);

  const halfW = widthMm / 2;
  const halfD = depthMm / 2;
  const dx = widthMm / (nx - 1);
  const dy = depthMm / (ny - 1);

  // 1. Top surface vertices: i -> +X_three, j -> -Z_three
  for (let iy = 0; iy < ny; iy++) {
    const zThree = -(-halfD + iy * dy); // MILL_ISO_TO_THREE: z_three = -y_iso
    const row = iy * nx;
    for (let ix = 0; ix < nx; ix++) {
      const idx = row + ix;
      const pOff = idx * 3;
      const xThree = -halfW + ix * dx;
      const yThree = heights[idx]; // z_iso -> y_three
      positions[pOff] = xThree;
      positions[pOff + 1] = yThree;
      positions[pOff + 2] = zThree;

      const st = surfaceState[idx];
      const c = st === 2 ? drillCol : st === 1 ? cutCol : rawCol;
      colors[pOff] = c.r;
      colors[pOff + 1] = c.g;
      colors[pOff + 2] = c.b;
    }
  }

  let idxPtr = 0;
  for (let iy = 0; iy < ny - 1; iy++) {
    for (let ix = 0; ix < nx - 1; ix++) {
      const v00 = iy * nx + ix;
      const v10 = v00 + 1;
      const v01 = v00 + nx;
      const v11 = v01 + 1;
      // Check cross((v10-v00), (v11-v00)): (+dx, 0, 0) × (+dx, 0, -dy) = (0, +dx*dy, 0) -> UP (+Y_three)!
      indices[idxPtr++] = v00;
      indices[idxPtr++] = v10;
      indices[idxPtr++] = v11;
      indices[idxPtr++] = v00;
      indices[idxPtr++] = v11;
      indices[idxPtr++] = v01;
    }
  }

  // 2. Four vertical perimeter walls (separate vertices for crisp hard-edge shading!)
  let vCursor = topVertCount;
  const pushWallQuad = (
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    bottomY: number,
    c: THREE.Color,
  ) => {
    const i0 = vCursor++;
    const i1 = vCursor++;
    const i2 = vCursor++;
    const i3 = vCursor++;

    positions[i0 * 3] = ax; positions[i0 * 3 + 1] = ay; positions[i0 * 3 + 2] = az;
    positions[i1 * 3] = bx; positions[i1 * 3 + 1] = by; positions[i1 * 3 + 2] = bz;
    positions[i2 * 3] = bx; positions[i2 * 3 + 1] = bottomY; positions[i2 * 3 + 2] = bz;
    positions[i3 * 3] = ax; positions[i3 * 3 + 1] = bottomY; positions[i3 * 3 + 2] = az;

    for (const k of [i0, i1, i2, i3]) {
      colors[k * 3] = c.r;
      colors[k * 3 + 1] = c.g;
      colors[k * 3 + 2] = c.b;
    }

    indices[idxPtr++] = i0;
    indices[idxPtr++] = i3;
    indices[idxPtr++] = i2;
    indices[idxPtr++] = i0;
    indices[idxPtr++] = i2;
    indices[idxPtr++] = i1;
  };

  const botY = -heightMm;
  // Front wall (iy = 0 -> zThree = +halfD, outward +Z_three): traverse left -> right (+X)
  for (let ix = 0; ix < nx - 1; ix++) {
    const x0 = -halfW + ix * dx;
    const x1 = x0 + dx;
    const h0 = heights[ix];
    const h1 = heights[ix + 1];
    pushWallQuad(x0, h0, halfD, x1, h1, halfD, botY, rawCol);
  }
  // Back wall (iy = ny-1 -> zThree = -halfD, outward -Z_three): traverse right -> left (-X)
  for (let ix = nx - 1; ix > 0; ix--) {
    const x0 = -halfW + ix * dx;
    const x1 = x0 - dx;
    const h0 = heights[(ny - 1) * nx + ix];
    const h1 = heights[(ny - 1) * nx + ix - 1];
    pushWallQuad(x0, h0, -halfD, x1, h1, -halfD, botY, rawCol);
  }
  // Right wall (ix = nx-1 -> xThree = +halfW, outward +X_three): traverse front -> back (-Z)
  for (let iy = 0; iy < ny - 1; iy++) {
    const z0 = halfD - iy * dy;
    const z1 = z0 - dy;
    const h0 = heights[iy * nx + (nx - 1)];
    const h1 = heights[(iy + 1) * nx + (nx - 1)];
    pushWallQuad(halfW, h0, z0, halfW, h1, z1, botY, rawCol);
  }
  // Left wall (ix = 0 -> xThree = -halfW, outward -X_three): traverse back -> front (+Z)
  for (let iy = ny - 1; iy > 0; iy--) {
    const z0 = halfD - iy * dy;
    const z1 = z0 + dy;
    const h0 = heights[iy * nx];
    const h1 = heights[(iy - 1) * nx];
    pushWallQuad(-halfW, h0, z0, -halfW, h1, z1, botY, rawCol);
  }

  // 3. Bottom cap (outward -Y_three)
  const b0 = vCursor++;
  const b1 = vCursor++;
  const b2 = vCursor++;
  const b3 = vCursor++;
  positions[b0 * 3] = -halfW; positions[b0 * 3 + 1] = botY; positions[b0 * 3 + 2] = halfD;
  positions[b1 * 3] = halfW; positions[b1 * 3 + 1] = botY; positions[b1 * 3 + 2] = halfD;
  positions[b2 * 3] = halfW; positions[b2 * 3 + 1] = botY; positions[b2 * 3 + 2] = -halfD;
  positions[b3 * 3] = -halfW; positions[b3 * 3 + 1] = botY; positions[b3 * 3 + 2] = -halfD;
  for (const k of [b0, b1, b2, b3]) {
    colors[k * 3] = rawCol.r;
    colors[k * 3 + 1] = rawCol.g;
    colors[k * 3 + 2] = rawCol.b;
  }
  indices[idxPtr++] = b0; indices[idxPtr++] = b2; indices[idxPtr++] = b1;
  indices[idxPtr++] = b0; indices[idxPtr++] = b3; indices[idxPtr++] = b2;

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions.slice(0, vCursor * 3), 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors.slice(0, vCursor * 3), 3));
  geo.setIndex(new THREE.BufferAttribute(indices.slice(0, idxPtr), 1));
  geo.computeVertexNormals();
  return geo;
}
