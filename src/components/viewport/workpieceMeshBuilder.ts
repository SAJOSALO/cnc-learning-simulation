import * as THREE from 'three';
import type { LatheProfilePayload } from '@/engine/material-removal/contracts';
import type { MaterialISO } from '@/data/schemas/material.schema';

/**
 * Rebuilds a high-speed watertight lathe revolution BufferGeometry from the dual radial profile:
 * - Outer revolved surface r_ext(z)
 * - Inner bore surface r_int(z) when bored/drilled
 * - Front/back annular end caps
 * - Per-vertex RGB distinguishing raw stock, machined finish, and parameterized thread surface
 *
 * Mapped in Lathe `rear` Three.js coords: Three.js +X = ISO +Z (spindle axis).
 */
export function buildWorkpieceGeometry(
  payload: LatheProfilePayload,
  material: MaterialISO,
  radialSegments = 72,
): THREE.BufferGeometry {
  const { zMin, dz, count, rExt, rInt, surfaceState } = payload;

  // Adaptive axial downsampling when count is very large so GPU stays 60 FPS effortlessly
  const stride = count > 340 ? Math.ceil(count / 300) : 1;
  const indices: number[] = [];
  for (let i = 0; i < count; i += stride) {
    indices.push(i);
  }
  if (indices[indices.length - 1] !== count - 1) indices.push(count - 1);

  const stations = indices.length;
  const ringVerts = radialSegments + 1;

  const rawCol = new THREE.Color(material.colorHex);
  const machCol = new THREE.Color(material.machinedColorHex);
  const threadCol = new THREE.Color('#c8d4e3');

  const hasBore = rInt.some((v) => v > 0.05);

  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const triIndices: number[] = [];

  const pushVertex = (x: number, y: number, z: number, u: number, v: number, c: THREE.Color) => {
    positions.push(x, y, z);
    uvs.push(u, v);
    colors.push(c.r, c.g, c.b);
  };

  // 1. Outer shell
  const outerOffset = 0;
  for (let s = 0; s < stations; s++) {
    const idx = indices[s];
    const axialX = zMin + idx * dz;
    const baseR = Math.max(0.0, rExt[idx]);
    const st = surfaceState[idx];
    const threadRipple = st === 2 ? Math.sin(axialX * Math.PI * 1.0) * 0.42 : 0;
    const r = Math.max(0, baseR + threadRipple);
    const col = st === 2 ? threadCol : st === 1 ? machCol : rawCol;
    const vCoord = s / Math.max(1, stations - 1);

    for (let j = 0; j < ringVerts; j++) {
      const ang = (j / radialSegments) * Math.PI * 2;
      pushVertex(axialX, Math.sin(ang) * r, Math.cos(ang) * r, j / radialSegments, vCoord, col);
    }
  }

  for (let s = 0; s < stations - 1; s++) {
    const r0 = outerOffset + s * ringVerts;
    const r1 = outerOffset + (s + 1) * ringVerts;
    for (let j = 0; j < radialSegments; j++) {
      const a = r0 + j;
      const b = r0 + j + 1;
      const c = r1 + j;
      const d = r1 + j + 1;
      triIndices.push(a, c, b, b, c, d);
    }
  }

  // 2. Inner bore shell (only built when drilling/boring produced r_int > 0)
  const innerOffset = positions.length / 3;
  if (hasBore) {
    for (let s = 0; s < stations; s++) {
      const idx = indices[s];
      const axialX = zMin + idx * dz;
      const r = Math.max(0.0, rInt[idx]);
      const col = surfaceState[idx] === 1 ? machCol : rawCol;
      const vCoord = s / Math.max(1, stations - 1);
      for (let j = 0; j < ringVerts; j++) {
        const ang = (j / radialSegments) * Math.PI * 2;
        pushVertex(axialX, Math.sin(ang) * r, Math.cos(ang) * r, j / radialSegments, vCoord, col);
      }
    }
    for (let s = 0; s < stations - 1; s++) {
      const r0 = innerOffset + s * ringVerts;
      const r1 = innerOffset + (s + 1) * ringVerts;
      for (let j = 0; j < radialSegments; j++) {
        const a = r0 + j;
        const b = r0 + j + 1;
        const c = r1 + j;
        const d = r1 + j + 1;
        // Reversed winding for inward-facing bore normals
        triIndices.push(a, b, c, b, d, c);
      }
    }
  }

  // 3. Back cap (zMin) and Front cap (zMax) connecting r_int <-> r_ext
  const buildCap = (stationIdx: number, facingPositiveX: boolean) => {
    const idx = indices[stationIdx];
    const axialX = zMin + idx * dz;
    const ro = Math.max(0, rExt[idx]);
    const ri = Math.max(0, rInt[idx]);
    const col = surfaceState[idx] === 1 ? machCol : rawCol;
    const capStart = positions.length / 3;

    for (let j = 0; j < ringVerts; j++) {
      const ang = (j / radialSegments) * Math.PI * 2;
      pushVertex(axialX, Math.sin(ang) * ri, Math.cos(ang) * ri, 0, 0, col);
      pushVertex(axialX, Math.sin(ang) * ro, Math.cos(ang) * ro, 1, 0, col);
    }

    for (let j = 0; j < radialSegments; j++) {
      const i0 = capStart + j * 2;
      const o0 = i0 + 1;
      const i1 = i0 + 2;
      const o1 = i0 + 3;
      if (facingPositiveX) {
        triIndices.push(i0, i1, o0, o0, i1, o1);
      } else {
        triIndices.push(i0, o0, i1, o0, o1, i1);
      }
    }
  };

  buildCap(0, false);
  buildCap(stations - 1, true);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(triIndices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}
