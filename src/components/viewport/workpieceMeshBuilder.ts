import * as THREE from 'three';
import type { LatheProfilePayload } from '@/engine/material-removal/contracts';
import type { MaterialISO } from '@/data/schemas/material.schema';

/**
 * Rebuilds a high-speed watertight lathe revolution BufferGeometry from the dual radial profile:
 * - Outer revolved surface r_ext(z)
 * - Inner bore surface r_int(z) when bored/drilled
 * - Front/back annular end caps
 * - Per-vertex RGB modulated by `lastFeed` (roughing vs fine finishing sheen contrast)
 * - True helical thread displacement matching the active `G32/G33` pitch `activeThreadPitchMm`
 *
 * Mapped in Lathe `rear` Three.js coords: Three.js +X = ISO +Z (spindle axis).
 */
export function buildWorkpieceGeometry(
  payload: LatheProfilePayload,
  material: MaterialISO,
  radialSegments = 72,
): THREE.BufferGeometry {
  const { zMin, dz, count, rExt, rInt, surfaceState, lastFeed } = payload;
  const threadPitch = Math.max(0.5, payload.activeThreadPitchMm ?? 2.0);

  // Preserve full axial resolution inside threaded zones to eliminate aliasing
  const stride = count > 660 ? Math.ceil(count / 640) : 1;
  const indices: number[] = [];
  for (let i = 0; i < count; i++) {
    const isThreadZone =
      surfaceState[i] === 2 ||
      (i > 0 && surfaceState[i - 1] === 2) ||
      (i < count - 1 && surfaceState[i + 1] === 2);
    if (isThreadZone || i % stride === 0 || i === count - 1) {
      indices.push(i);
    }
  }

  const stations = indices.length;
  const ringVerts = radialSegments + 1;

  const rawCol = new THREE.Color(material.colorHex);
  const machCol = new THREE.Color(material.machinedColorHex);
  const threadCrestCol = new THREE.Color('#dce6f2');
  const threadRootCol = new THREE.Color('#64748b');

  let hasBore = false;
  for (let i = 0; i < rInt.length; i++) {
    if (rInt[i] > 0.05) {
      hasBore = true;
      break;
    }
  }

  // Precompute angular LUT once per rebuild
  const ringSin = new Float32Array(ringVerts);
  const ringCos = new Float32Array(ringVerts);
  const ringU = new Float32Array(ringVerts);
  for (let j = 0; j < ringVerts; j++) {
    const u = j / radialSegments;
    const ang = u * Math.PI * 2;
    ringU[j] = u;
    ringSin[j] = Math.sin(ang);
    ringCos[j] = Math.cos(ang);
  }

  // Exact typed-array allocation (zero JS array push / GC churn at 30–60 Hz)
  const shellVerts = stations * ringVerts;
  const shellTris = Math.max(0, stations - 1) * radialSegments * 6;
  const capVerts = ringVerts * 2 * 2; // back + front cap
  const capTris = radialSegments * 6 * 2;
  const totalVerts = shellVerts * (hasBore ? 2 : 1) + capVerts;
  const totalIndices = shellTris * (hasBore ? 2 : 1) + capTris;

  const positions = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const colors = new Float32Array(totalVerts * 3);
  const triIndices = new Uint32Array(totalIndices);

  let vCursor = 0;
  let iCursor = 0;

  // 1. Outer shell
  const outerOffset = 0;
  for (let s = 0; s < stations; s++) {
    const idx = indices[s];
    const axialX = zMin + idx * dz;
    const baseR = Math.max(0.0, rExt[idx]);
    const st = surfaceState[idx];
    const feed = lastFeed[idx] ?? 0;

    // Modulate brightness/contrast subtly from real feed f (fine finish shines brighter than heavy roughing)
    const feedFactor = st === 1 ? Math.max(0.82, Math.min(1.12, 1.12 - (feed - 0.08) * 0.72)) : 1.0;
    const vCoord = (axialX - zMin) * 0.025;
    const baseCr = st === 1 ? machCol.r * feedFactor : rawCol.r;
    const baseCg = st === 1 ? machCol.g * feedFactor : rawCol.g;
    const baseCb = st === 1 ? machCol.b * feedFactor : rawCol.b;

    for (let j = 0; j < ringVerts; j++) {
      const u = ringU[j];
      let r = baseR;
      let cr = baseCr;
      let cg = baseCg;
      let cb = baseCb;

      if (st === 2) {
        // Authentic helical ISO metric thread profile (triangular wave phased by angle + axial position)
        const phase = ((axialX / threadPitch) + u) % 1;
        const norm = phase < 0 ? phase + 1 : phase;
        const tri = norm < 0.5 ? norm * 2 : (1 - norm) * 2; // 0 = root, 1 = crest
        const depth = Math.min(0.62 * threadPitch * 0.55, Math.max(0.28, baseR * 0.065));
        r = Math.max(0.05, baseR + (tri - 0.5) * depth);
        cr = threadRootCol.r + (threadCrestCol.r - threadRootCol.r) * tri;
        cg = threadRootCol.g + (threadCrestCol.g - threadRootCol.g) * tri;
        cb = threadRootCol.b + (threadCrestCol.b - threadRootCol.b) * tri;
      }

      const p3 = vCursor * 3;
      const p2 = vCursor * 2;
      positions[p3] = axialX;
      positions[p3 + 1] = ringSin[j] * r;
      positions[p3 + 2] = ringCos[j] * r;
      uvs[p2] = u;
      uvs[p2 + 1] = vCoord;
      colors[p3] = cr;
      colors[p3 + 1] = cg;
      colors[p3 + 2] = cb;
      vCursor++;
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
      triIndices[iCursor++] = a;
      triIndices[iCursor++] = c;
      triIndices[iCursor++] = b;
      triIndices[iCursor++] = b;
      triIndices[iCursor++] = c;
      triIndices[iCursor++] = d;
    }
  }

  // 2. Inner bore shell
  const innerOffset = vCursor;
  if (hasBore) {
    for (let s = 0; s < stations; s++) {
      const idx = indices[s];
      const axialX = zMin + idx * dz;
      const r = Math.max(0.0, rInt[idx]);
      const st = surfaceState[idx];
      const cr = st >= 1 ? machCol.r * 0.94 : rawCol.r;
      const cg = st >= 1 ? machCol.g * 0.94 : rawCol.g;
      const cb = st >= 1 ? machCol.b * 0.94 : rawCol.b;
      const vCoord = (axialX - zMin) * 0.025;
      for (let j = 0; j < ringVerts; j++) {
        const p3 = vCursor * 3;
        const p2 = vCursor * 2;
        positions[p3] = axialX;
        positions[p3 + 1] = ringSin[j] * r;
        positions[p3 + 2] = ringCos[j] * r;
        uvs[p2] = ringU[j];
        uvs[p2 + 1] = vCoord;
        colors[p3] = cr;
        colors[p3 + 1] = cg;
        colors[p3 + 2] = cb;
        vCursor++;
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
        triIndices[iCursor++] = a;
        triIndices[iCursor++] = b;
        triIndices[iCursor++] = c;
        triIndices[iCursor++] = b;
        triIndices[iCursor++] = d;
        triIndices[iCursor++] = c;
      }
    }
  }

  // 3. Back cap (zMin) and Front cap (zMax) connecting r_int <-> r_ext
  const buildCap = (stationIdx: number, facingPositiveX: boolean) => {
    const idx = indices[stationIdx];
    const axialX = zMin + idx * dz;
    const ro = Math.max(0, rExt[idx]);
    const ri = Math.max(0, rInt[idx]);
    const st = surfaceState[idx];
    const cr = st >= 1 ? machCol.r : rawCol.r;
    const cg = st >= 1 ? machCol.g : rawCol.g;
    const cb = st >= 1 ? machCol.b : rawCol.b;
    const capStart = vCursor;

    const maxCapR = Math.max(1, ro);
    for (let j = 0; j < ringVerts; j++) {
      const sAng = ringSin[j];
      const cAng = ringCos[j];
      const uVal = ringU[j];
      let p3 = vCursor * 3;
      let p2 = vCursor * 2;
      positions[p3] = axialX;
      positions[p3 + 1] = sAng * ri;
      positions[p3 + 2] = cAng * ri;
      uvs[p2] = uVal;
      uvs[p2 + 1] = (ri / maxCapR) * 2.5;
      colors[p3] = cr;
      colors[p3 + 1] = cg;
      colors[p3 + 2] = cb;
      vCursor++;

      p3 = vCursor * 3;
      p2 = vCursor * 2;
      positions[p3] = axialX;
      positions[p3 + 1] = sAng * ro;
      positions[p3 + 2] = cAng * ro;
      uvs[p2] = uVal;
      uvs[p2 + 1] = 2.5;
      colors[p3] = cr;
      colors[p3 + 1] = cg;
      colors[p3 + 2] = cb;
      vCursor++;
    }

    for (let j = 0; j < radialSegments; j++) {
      const i0 = capStart + j * 2;
      const o0 = i0 + 1;
      const i1 = i0 + 2;
      const o1 = i0 + 3;
      if (facingPositiveX) {
        triIndices[iCursor++] = i0;
        triIndices[iCursor++] = i1;
        triIndices[iCursor++] = o0;
        triIndices[iCursor++] = o0;
        triIndices[iCursor++] = i1;
        triIndices[iCursor++] = o1;
      } else {
        triIndices[iCursor++] = i0;
        triIndices[iCursor++] = o0;
        triIndices[iCursor++] = i1;
        triIndices[iCursor++] = o0;
        triIndices[iCursor++] = o1;
        triIndices[iCursor++] = i1;
      }
    }
  };

  buildCap(0, false);
  buildCap(stations - 1, true);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setIndex(new THREE.BufferAttribute(triIndices, 1));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}
