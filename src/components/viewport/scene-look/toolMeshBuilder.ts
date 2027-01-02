import * as THREE from 'three';
import type { TurretSlot } from '@/data/schemas/tooling.schema';
import {
  resolveHolderById,
  resolveInsertById,
  resolveSpecialToolById,
} from '@/data/tools/seedTools';
import { BMT_TURRET_SPEC, isAxialToolRole } from '@/engine/kinematics/latheRigDimensions';
import { buildLatheToolGeometry2D, parseIso1832, parseIso5608 } from '@/engine/tool-geometry';
import type { DecodedIso1832Insert, LatheToolGeometry2D } from '@/engine/tool-geometry/types';
import {
  createBoringBarScaleTexture,
  createLaserMarkingTexture,
  createMicroGroundSteelBump,
} from './toolTextures';

/** Shared disposal helper to avoid GPU memory leaks (geometries, materials, and owned CanvasTextures). */
export function disposeObjectTree(obj: THREE.Object3D): void {
  const disposedGeos = new Set<THREE.BufferGeometry>();
  const disposedMats = new Set<THREE.Material>();
  const disposedTexs = new Set<THREE.Texture>();

  const disposeOwnedTex = (tex: THREE.Texture | null | undefined) => {
    if (tex && tex.userData?.ownedByTool && !disposedTexs.has(tex)) {
      disposedTexs.add(tex);
      tex.dispose();
    }
  };

  obj.traverse((child) => {
    if (child instanceof THREE.Mesh || child instanceof THREE.Line || child instanceof THREE.InstancedMesh) {
      if (!disposedGeos.has(child.geometry)) {
        disposedGeos.add(child.geometry);
        child.geometry.dispose();
      }
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      for (const m of mats) {
        if (!disposedMats.has(m)) {
          disposedMats.add(m);
          if (m instanceof THREE.MeshStandardMaterial) {
            disposeOwnedTex(m.map);
            disposeOwnedTex(m.bumpMap);
            disposeOwnedTex(m.roughnessMap);
          }
          m.dispose();
        }
      }
    }
  });
}

function makeShapeFromPoints(points: readonly { x: number; y: number }[]): THREE.Shape {
  const shape = new THREE.Shape();
  points.forEach((pt, idx) => {
    if (idx === 0) shape.moveTo(pt.x, pt.y);
    else shape.lineTo(pt.x, pt.y);
  });
  shape.closePath();
  return shape;
}

function makeCircleHole(cx: number, cy: number, radius: number, segs = 28): THREE.Path {
  const hole = new THREE.Path();
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const x = cx + Math.cos(a) * radius;
    const y = cy + Math.sin(a) * radius;
    if (i === 0) hole.moveTo(x, y);
    else hole.lineTo(x, y);
  }
  return hole;
}

function scalePointsAround(
  points: readonly { x: number; y: number }[],
  cx: number,
  cy: number,
  factor: number,
): { x: number; y: number }[] {
  return points.map((pt) => ({
    x: cx + (pt.x - cx) * factor,
    y: cy + (pt.y - cy) * factor,
  }));
}

/**
 * Chamfered countersunk screw with an authentic 6-lobe Torx star recess.
 */
function buildTorxScrew(
  radius: number,
  height: number,
  mat: THREE.Material,
  recessMat: THREE.Material,
): THREE.Group {
  const screw = new THREE.Group();
  const head = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius * 0.72, height, 24), mat);
  head.rotation.x = Math.PI / 2;
  head.castShadow = true;
  screw.add(head);

  // Subtle chamfer rim collar around top of screw head
  const rim = new THREE.Mesh(new THREE.TorusGeometry(radius * 0.88, radius * 0.08, 8, 24), mat);
  rim.position.z = height * 0.45;
  screw.add(rim);

  // Real 6-lobe sinusoidal Torx star socket recess
  const star = new THREE.Shape();
  const lobes = 6;
  const samples = 48;
  const baseR = radius * 0.44;
  for (let i = 0; i <= samples; i++) {
    const a = (i / samples) * Math.PI * 2;
    const r = baseR * (0.78 + 0.22 * Math.cos(lobes * a));
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) star.moveTo(x, y);
    else star.lineTo(x, y);
  }
  const starGeo = new THREE.ExtrudeGeometry(star, { depth: 0.55, bevelEnabled: false });
  starGeo.translate(0, 0, height * 0.5 - 0.35);
  screw.add(new THREE.Mesh(starGeo, recessMat));
  return screw;
}

function buildSocketBolt(radius: number, mat: THREE.Material, recessMat: THREE.Material): THREE.Group {
  return buildTorxScrew(radius, 1.8, mat, recessMat);
}

/**
 * Adds a thin laser-etched ISO designation decal plate flush on a holder shank face.
 */
function buildLaserPlate(
  width: number,
  height: number,
  primaryCode: string,
  subCode: string,
): THREE.Mesh {
  const tex = createLaserMarkingTexture(primaryCode, subCode);
  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    roughness: 0.36,
    metalness: 0.52,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  return new THREE.Mesh(new THREE.PlaneGeometry(width, height), mat);
}

/**
 * Builds a realistic catalog-grade ISO 1832 indexable insert with:
 * - True circular through-hole (`Shape.holes`)
 * - Genuine flank clearance taper (`7°` positive on `CCMT`, `0°` negative on `CNMG`)
 * - Sculpted 3D concave chipbreaker trough + raised central boss island + chip-curling dimples
 * - Matching dark sintered through-hole carbide shim + pin ring
 */
function buildSculptedIsoInsert(
  ins: DecodedIso1832Insert,
  geom2d: LatheToolGeometry2D,
  insertMat: THREE.MeshStandardMaterial,
  chipbreakerMat: THREE.MeshStandardMaterial,
  shimMat: THREE.Material,
  recessMat: THREE.Material,
): { group: THREE.Group; thickness: number; shimThickness: number } {
  const group = new THREE.Group();
  const insThickness = Math.max(2.6, ins.S);
  const shimThickness = Math.max(1.6, insThickness * 0.48);
  const hc = geom2d.holeCenter;
  const holeR = Math.max(1.2, ins.IC * 0.21);

  const outerShape = makeShapeFromPoints(geom2d.cuttingZone);
  outerShape.holes.push(makeCircleHole(hc.x, hc.y, holeR, 28));

  const insGeo = new THREE.ExtrudeGeometry(outerShape, {
    depth: insThickness,
    bevelEnabled: true,
    bevelSize: 0.06,
    bevelThickness: 0.06,
    bevelSegments: 2,
  });
  insGeo.translate(0, 0, -insThickness * 0.5);

  // Apply genuine positive clearance flank taper (e.g. 7° on CCMT) keeping cutting edge at z >= 0 exact
  if (ins.clearanceAngleDeg > 0) {
    const pos = insGeo.attributes.position as THREE.BufferAttribute;
    const tanClear = Math.tan((ins.clearanceAngleDeg * Math.PI) / 180);
    const refRadius = Math.max(2.5, ins.IC * 0.52);
    for (let i = 0; i < pos.count; i++) {
      const z = pos.getZ(i);
      if (z < 0) {
        const depthT = Math.min(1, -z / (insThickness * 0.5 + 0.06));
        const shrink = 1 - Math.min(0.22, (depthT * insThickness * tanClear) / refRadius);
        const x = hc.x + (pos.getX(i) - hc.x) * shrink;
        const y = hc.y + (pos.getY(i) - hc.y) * shrink;
        pos.setXY(i, x, y);
      }
    }
    pos.needsUpdate = true;
    insGeo.computeVertexNormals();
  }

  const insMesh = new THREE.Mesh(insGeo, insertMat);
  insMesh.castShadow = true;
  insMesh.receiveShadow = true;
  group.add(insMesh);

  // Dark inner bore lining sleeve for deep realistic hole contrast
  const boreWall = new THREE.Mesh(
    new THREE.CylinderGeometry(holeR * 0.96, holeR * 0.96, insThickness * 0.96, 24, 1, true),
    recessMat,
  );
  boreWall.rotation.x = Math.PI / 2;
  boreWall.position.set(hc.x, hc.y, 0);
  group.add(boreWall);

  // Sculpted 3D concave chipbreaker valley + raised boss island on active rake face (and back for negative CNMG)
  if (ins.hasChipbreaker) {
    const faces = ins.doubleSided ? [1, -1] : [1];
    for (const sideSign of faces) {
      const cbOuter = makeShapeFromPoints(scalePointsAround(geom2d.cuttingZone, hc.x, hc.y, 0.85));
      cbOuter.holes.push(makeCircleHole(hc.x, hc.y, holeR * 1.48, 24));
      const cbGeo = new THREE.ExtrudeGeometry(cbOuter, {
        depth: 0.22,
        bevelEnabled: true,
        bevelSize: 0.08,
        bevelThickness: 0.05,
        bevelSegments: 2,
      });
      const zPos = sideSign > 0 ? insThickness * 0.5 - 0.14 : -insThickness * 0.5 - 0.08;
      cbGeo.translate(0, 0, zPos);
      group.add(new THREE.Mesh(cbGeo, chipbreakerMat));

      // Raised golden boss collar around central screw hole
      const bossShape = makeShapeFromPoints(scalePointsAround(geom2d.cuttingZone, hc.x, hc.y, 0.44));
      bossShape.holes.push(makeCircleHole(hc.x, hc.y, holeR * 1.01, 24));
      const bossGeo = new THREE.ExtrudeGeometry(bossShape, {
        depth: 0.2,
        bevelEnabled: true,
        bevelSize: 0.04,
        bevelThickness: 0.04,
        bevelSegments: 1,
      });
      bossGeo.translate(0, 0, sideSign > 0 ? insThickness * 0.5 - 0.06 : -insThickness * 0.5 - 0.14);
      group.add(new THREE.Mesh(bossGeo, insertMat));

      // 3 sculpted chip-curling dimples near the active nose corner RE for crisp close-up detail
      const dirX = hc.x;
      const dirY = hc.y;
      const len = Math.max(1e-3, Math.hypot(dirX, dirY));
      const ux = dirX / len;
      const uy = dirY / len;
      const px = -uy;
      const py = ux;
      const dimpleMat = chipbreakerMat;
      const offsets: [number, number, number][] = [
        [ux * len * 0.28, uy * len * 0.28, 0.42],
        [ux * len * 0.48 + px * (ins.IC * 0.14), uy * len * 0.48 + py * (ins.IC * 0.14), 0.34],
        [ux * len * 0.48 - px * (ins.IC * 0.14), uy * len * 0.48 - py * (ins.IC * 0.14), 0.34],
      ];
      for (const [ox, oy, rad] of offsets) {
        const dimple = new THREE.Mesh(new THREE.SphereGeometry(rad, 12, 10), dimpleMat);
        dimple.scale.set(1.2, 0.85, 0.45);
        dimple.position.set(ox, oy, sideSign * (insThickness * 0.5 + 0.03));
        group.add(dimple);
      }
    }
  }

  // Matching hollow dark sintered carbide shim seated beneath the insert
  const shimShape = makeShapeFromPoints(scalePointsAround(geom2d.cuttingZone, hc.x, hc.y, 0.96));
  shimShape.holes.push(makeCircleHole(hc.x, hc.y, holeR * 0.92, 24));
  const shimGeo = new THREE.ExtrudeGeometry(shimShape, {
    depth: shimThickness,
    bevelEnabled: true,
    bevelSize: 0.04,
    bevelThickness: 0.04,
    bevelSegments: 1,
  });
  shimGeo.translate(0, 0, -insThickness * 0.5 - shimThickness - 0.06);
  const shimMesh = new THREE.Mesh(shimGeo, shimMat);
  shimMesh.castShadow = true;
  group.add(shimMesh);

  return { group, thickness: insThickness, shimThickness };
}

/**
 * Builds a photorealistic 2-flute carved helical twist drill projecting left from an ER32 collet:
 * - Single custom parametric BufferGeometry with deep concave parabolic flutes, cylindrical margin lands,
 *   body clearance relief, 32° right-hand helix, smooth runout ramp, and 118° conical point w/ chisel edge.
 * - Two-tone vertex-colored precision finish: dark TiAlN/black-oxide flutes vs bright ground steel lands & lips.
 * - 6-slit steel ER32 collet + spanner-notched dark-oxide cylindrical ER32 clamping nut.
 * - Tip strictly at local (0, 0, 0), shank terminating cleanly inside the BMT axial block (+68 mm).
 */
function buildBmtAxialDrill(
  diameterMm: number,
  pointAngleDeg: number,
  darkOxideMat: THREE.Material,
  steelMat: THREE.Material,
  recessMat: THREE.Material,
): THREE.Group {
  const g = new THREE.Group();
  const r = Math.max(2.6, Math.min(9.5, diameterMm / 2));
  const halfAngleRad = ((Math.max(90, Math.min(160, pointAngleDeg)) / 2) * Math.PI) / 180;
  const coneLen = r / Math.tan(halfAngleRad);
  const totalReach = 68;
  const fluteLen = Math.max(28, totalReach - coneLen - 27);
  const runoutLen = 6.5;
  const helixRad = (32 * Math.PI) / 180;
  const twistPerMm = Math.tan(helixRad) / r;

  const coneRings = 14;
  const fluteRings = 56;
  const runoutRings = 14;
  const axialRings = coneRings + fluteRings + runoutRings;
  const radialSegs = 96;
  const ringVerts = radialSegs + 1;

  const totalVerts = (axialRings + 1) * ringVerts + 2; // + tip cap center + back cap center
  const positions = new Float32Array(totalVerts * 3);
  const colors = new Float32Array(totalVerts * 3);
  const triIndices = new Uint32Array(axialRings * radialSegs * 6 + radialSegs * 6);

  // Two-tone carbide/HSS-Co color palette
  const colMargin = new THREE.Color('#eef3f8'); // bright ground cylindrical margin land
  const colClear = new THREE.Color('#bcc7d6'); // slight body clearance steel
  const colFlute = new THREE.Color('#1d242f'); // dark TiAlN / black-oxide concave flute valley
  const colLip = new THREE.Color('#f8fafc'); // razor-bright ground cutting lip
  const colCone = new THREE.Color('#d8e1eb'); // bright ground conical flank
  const tmpCol = new THREE.Color();

  let vCursor = 0;

  for (let i = 0; i <= axialRings; i++) {
    let x = 0;
    let envR = r;
    let fluteDepthFactor = 1.0;
    let inCone = false;

    if (i <= coneRings) {
      const t = i / coneRings;
      x = t * coneLen;
      // Realistic chisel-edge core width at very tip (never zero-radius pinch)
      envR = r * (0.14 + 0.86 * t);
      fluteDepthFactor = 0.72 + 0.28 * t;
      inCone = true;
    } else if (i <= coneRings + fluteRings) {
      const t = (i - coneRings) / fluteRings;
      x = coneLen + t * (fluteLen - runoutLen);
      envR = r;
      fluteDepthFactor = 1.0;
    } else {
      const t = (i - coneRings - fluteRings) / runoutRings;
      x = coneLen + (fluteLen - runoutLen) + t * runoutLen;
      envR = r;
      // Smooth curved flute washout into cylindrical shank
      fluteDepthFactor = Math.max(0, 1 - t * t * (3 - 2 * t));
    }

    const twist = (x - coneLen) * twistPerMm;

    for (let j = 0; j < ringVerts; j++) {
      // Sample in helical coordinates so every column j follows the 32° helix strictly (zero sawtooth!)
      const localAng = (j / radialSegs) * Math.PI * 2;
      const u = localAng % Math.PI;
      const ang = localAng + twist;

      let rNorm = 1.0;
      if (u < 0.22) {
        // Cylindrical precision-ground margin land
        rNorm = 1.0;
        tmpCol.copy(inCone ? colCone : colMargin);
      } else if (u < 0.3) {
        // Sharp step drop to body clearance relief
        const t = (u - 0.22) / 0.08;
        rNorm = 1.0 - 0.065 * t;
        tmpCol.copy(inCone ? colCone : colMargin).lerp(colClear, t);
      } else if (u < 1.05) {
        // Body clearance surface
        rNorm = 0.935;
        tmpCol.copy(inCone ? colCone : colClear);
      } else if (u < 1.2) {
        // Smooth heel diving down into the flute valley
        const t = (u - 1.05) / 0.15;
        rNorm = 0.935 - 0.2 * (t * t);
        tmpCol.copy(colClear).lerp(colFlute, t);
      } else if (u < 2.74) {
        // Deep concave parabolic helical flute gullet reaching 0.30 R web core
        const v = (u - 1.2) / 1.54; // 0..1 across flute bottom
        const valley = Math.sin(v * Math.PI);
        rNorm = 0.735 - 0.435 * Math.pow(valley, 0.78);
        tmpCol.copy(colFlute);
      } else if (u < Math.PI - 0.08) {
        // Steep concave rake wall climbing crisply up toward cutting edge
        const t = (u - 2.74) / (Math.PI - 0.08 - 2.74);
        rNorm = 0.735 + 0.255 * Math.pow(t, 0.75);
        tmpCol.copy(colFlute).lerp(colLip, t * 0.85);
      } else {
        // Razor-sharp ground cutting lip / leading margin corner
        const t = (u - (Math.PI - 0.08)) / 0.08;
        rNorm = 0.99 + 0.01 * t;
        tmpCol.copy(colLip);
      }

      // Blend flute depth factor to 1.0 at runout exit into smooth shank
      const effRNorm = 1.0 - (1.0 - rNorm) * fluteDepthFactor;
      const effR = envR * effRNorm;
      // Smoothly blend vertex color back to bright polished shank during runout
      tmpCol.lerp(colMargin, Math.max(0, 1 - fluteDepthFactor) * 0.92);

      const p3 = vCursor * 3;
      positions[p3] = x;
      positions[p3 + 1] = Math.sin(ang) * effR;
      positions[p3 + 2] = Math.cos(ang) * effR;
      colors[p3] = tmpCol.r;
      colors[p3 + 1] = tmpCol.g;
      colors[p3 + 2] = tmpCol.b;
      vCursor++;
    }
  }

  let iCursor = 0;
  // Outward-wound main helical shell (verified against workpieceMeshBuilder convention)
  for (let i = 0; i < axialRings; i++) {
    const row0 = i * ringVerts;
    const row1 = (i + 1) * ringVerts;
    for (let j = 0; j < radialSegs; j++) {
      const a = row0 + j;
      const b = row0 + j + 1;
      const c = row1 + j;
      const d = row1 + j + 1;
      triIndices[iCursor++] = a;
      triIndices[iCursor++] = c;
      triIndices[iCursor++] = b;
      triIndices[iCursor++] = b;
      triIndices[iCursor++] = c;
      triIndices[iCursor++] = d;
    }
  }

  // Front chisel-edge tip cap at (0, 0, 0)
  const tipCenterIdx = vCursor++;
  positions[tipCenterIdx * 3] = 0;
  positions[tipCenterIdx * 3 + 1] = 0;
  positions[tipCenterIdx * 3 + 2] = 0;
  colors[tipCenterIdx * 3] = colLip.r;
  colors[tipCenterIdx * 3 + 1] = colLip.g;
  colors[tipCenterIdx * 3 + 2] = colLip.b;
  for (let j = 0; j < radialSegs; j++) {
    triIndices[iCursor++] = tipCenterIdx;
    triIndices[iCursor++] = j;
    triIndices[iCursor++] = j + 1;
  }

  // Back closing cap where helical flute merges into polished shank
  const backRow = axialRings * ringVerts;
  const backCenterIdx = vCursor++;
  positions[backCenterIdx * 3] = coneLen + fluteLen;
  positions[backCenterIdx * 3 + 1] = 0;
  positions[backCenterIdx * 3 + 2] = 0;
  colors[backCenterIdx * 3] = colMargin.r;
  colors[backCenterIdx * 3 + 1] = colMargin.g;
  colors[backCenterIdx * 3 + 2] = colMargin.b;
  for (let j = 0; j < radialSegs; j++) {
    triIndices[iCursor++] = backCenterIdx;
    triIndices[iCursor++] = backRow + j + 1;
    triIndices[iCursor++] = backRow + j;
  }

  const fluteGeo = new THREE.BufferGeometry();
  fluteGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  fluteGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  fluteGeo.setIndex(new THREE.BufferAttribute(triIndices, 1));
  fluteGeo.computeVertexNormals();
  fluteGeo.computeBoundingSphere();

  const fluteMat = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.14,
    metalness: 0.96,
    clearcoat: 0.22,
    clearcoatRoughness: 0.14,
    envMapIntensity: 1.5,
  });
  const drillBody = new THREE.Mesh(fluteGeo, fluteMat);
  drillBody.castShadow = true;
  drillBody.receiveShadow = true;
  g.add(drillBody);

  // Polished steel cylindrical shank running smoothly into ER32 collet
  const shankStart = coneLen + fluteLen - 0.5;
  const shankLen = Math.max(8, totalReach - shankStart);
  const shankGeo = new THREE.CylinderGeometry(r, r, shankLen, 32);
  shankGeo.rotateZ(Math.PI / 2);
  const shank = new THREE.Mesh(shankGeo, steelMat);
  shank.position.set(shankStart + shankLen * 0.5, 0, 0);
  shank.castShadow = true;
  g.add(shank);

  // 6-slit bright precision-ground steel ER32 spring collet nose (X ∈ [45, 53.5])
  const colletLen = 8.5;
  const colletOutR = Math.max(r + 2.6, 9.8);
  const colletInR = r + 0.15;
  const slits = 6;
  const arcSpan = (Math.PI * 2) / slits - 0.14;
  for (let s = 0; s < slits; s++) {
    const startA = s * ((Math.PI * 2) / slits) + 0.07;
    const jawShape = new THREE.Shape();
    jawShape.absarc(0, 0, colletOutR, startA, startA + arcSpan, false);
    jawShape.absarc(0, 0, colletInR, startA + arcSpan, startA, true);
    jawShape.closePath();
    const jawGeo = new THREE.ExtrudeGeometry(jawShape, {
      depth: colletLen,
      bevelEnabled: true,
      bevelSize: 0.22,
      bevelThickness: 0.22,
      bevelSegments: 1,
    });
    jawGeo.rotateY(Math.PI / 2);
    jawGeo.translate(45, 0, 0);
    const jaw = new THREE.Mesh(jawGeo, steelMat);
    jaw.castShadow = true;
    g.add(jaw);
  }

  // Dark inner recess inside collet slits for authentic shadow depth
  const colletCoreGeo = new THREE.CylinderGeometry(colletOutR * 0.9, colletOutR * 0.9, colletLen - 0.6, 20);
  colletCoreGeo.rotateZ(Math.PI / 2);
  const colletCore = new THREE.Mesh(colletCoreGeo, recessMat);
  colletCore.position.set(45 + colletLen * 0.5, 0, 0);
  g.add(colletCore);

  // Cylindrical black-oxide ER32 clamping nut with 6 radial spanner-wrench notches (X ∈ [52, 66])
  const nutR = Math.max(colletOutR + 4.8, 16.2);
  const nutShape = new THREE.Shape();
  const nutSamples = 72;
  for (let i = 0; i <= nutSamples; i++) {
    const a = (i / nutSamples) * Math.PI * 2;
    const notchPhase = ((a % (Math.PI / 3)) + Math.PI / 3) % (Math.PI / 3);
    const inNotch = notchPhase > 0.42 && notchPhase < 0.68;
    const rad = inNotch ? nutR - 1.9 : nutR;
    const x = Math.cos(a) * rad;
    const y = Math.sin(a) * rad;
    if (i === 0) nutShape.moveTo(x, y);
    else nutShape.lineTo(x, y);
  }
  nutShape.holes.push(makeCircleHole(0, 0, Math.max(r + 1.8, colletOutR * 0.85), 24));
  const nutGeo = new THREE.ExtrudeGeometry(nutShape, {
    depth: 14,
    bevelEnabled: true,
    bevelSize: 0.75,
    bevelThickness: 0.85,
    bevelSegments: 2,
  });
  nutGeo.rotateY(Math.PI / 2);
  nutGeo.translate(52, 0, 0);
  const nut = new THREE.Mesh(nutGeo, darkOxideMat);
  nut.castShadow = true;
  nut.receiveShadow = true;
  g.add(nut);

  // Subtle bright nose ring collar inside ER32 nut bevel
  const nutCollarGeo = new THREE.TorusGeometry(colletOutR + 0.9, 0.55, 8, 28);
  nutCollarGeo.rotateY(Math.PI / 2);
  const nutCollar = new THREE.Mesh(nutCollarGeo, steelMat);
  nutCollar.position.set(51.9, 0, 0);
  g.add(nutCollar);

  return g;
}

/**
 * Builds a precision ground cylindrical internal boring bar (`S16Q-SCLCR 09`) with:
 * - Sculpted positive 7° `CCMT 09T304` insert + hollow carbide shim + 6-lobe Torx screw at tip (0,0,0)
 * - Machined top & bottom clamping flats wrapped with laser-etched depth graduation rings (`10–50 mm`)
 * - Front through-coolant orifice hole near neck
 * - Split-clamp cylindrical BMT boring sleeve with longitudinal slot & 3 side Allen set screws
 */
function buildBmtAxialBoringBar(
  slot: TurretSlot,
  shankMat: THREE.Material,
  shimMat: THREE.Material,
  steelMat: THREE.Material,
  recessMat: THREE.Material,
  insertMat: THREE.MeshStandardMaterial,
  chipbreakerMat: THREE.MeshStandardMaterial,
): THREE.Group {
  const g = new THREE.Group();
  const insSpec = resolveInsertById(slot.insertId) ?? resolveInsertById('ins-ccmt-09t304')!;
  const hldSpec = resolveHolderById(slot.holderId) ?? resolveHolderById('hld-s16q-sclcr-09')!;
  const ins = parseIso1832(insSpec.isoCode);
  const hld = parseIso5608(hldSpec.isoCode);
  const geom2d = buildLatheToolGeometry2D(ins, hld);

  insertMat.color.set(insSpec.coatingColorHex);
  chipbreakerMat.color.set(insSpec.coatingColorHex).multiplyScalar(0.62);

  const builtIns = buildSculptedIsoInsert(ins, geom2d, insertMat, chipbreakerMat, shimMat, recessMat);
  g.add(builtIns.group);

  const screw = buildTorxScrew(Math.max(1.25, ins.IC * 0.17), 1.3, steelMat, recessMat);
  screw.position.set(geom2d.holeCenter.x, geom2d.holeCenter.y, builtIns.thickness * 0.5 + 0.42);
  g.add(screw);

  const barR = Math.max(5.8, Math.min(8.2, hld.HF * 0.46));
  const neckY = Math.min(-2.8, geom2d.holeCenter.y);
  const headX = Math.max(1.5, geom2d.holeCenter.x);
  const barZ = -builtIns.thickness * 0.46;

  // Contoured forged pocket head fairing seamlessly from cutting pocket (headX, neckY, barZ) to centered bar (0, 0)
  const pocketShape = new THREE.Shape();
  pocketShape.moveTo(headX - 1.2, neckY + barR * 0.58);
  pocketShape.lineTo(headX + 8.8, barR * 0.85);
  pocketShape.lineTo(headX + 8.8, -barR * 0.85);
  pocketShape.lineTo(headX - 0.5, neckY - barR * 0.72);
  pocketShape.quadraticCurveTo(headX - 2.4, neckY - 0.2, headX - 1.2, neckY + barR * 0.58);
  const pocketGeo = new THREE.ExtrudeGeometry(pocketShape, {
    depth: builtIns.thickness + barR * 0.9,
    bevelEnabled: true,
    bevelSize: 0.35,
    bevelThickness: 0.35,
    bevelSegments: 2,
  });
  pocketGeo.translate(0, 0, -barR * 0.55);
  const pocketHead = new THREE.Mesh(pocketGeo, shankMat);
  pocketHead.castShadow = true;
  g.add(pocketHead);

  // Recessed front through-coolant orifice hole near neck
  const coolantHole = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.05, 1.2, 16), recessMat);
  coolantHole.rotation.z = Math.PI / 2;
  coolantHole.position.set(headX - 1.35, neckY - 2.2, barZ + 1.0);
  g.add(coolantHole);

  const coolantRim = new THREE.Mesh(new THREE.TorusGeometry(1.08, 0.22, 6, 16), steelMat);
  coolantRim.rotation.y = Math.PI / 2;
  coolantRim.position.set(headX - 1.5, neckY - 2.2, barZ + 1.0);
  g.add(coolantRim);

  // Custom flatted cylindrical boring bar (top & bottom clamping flats at ±0.82 * barR)
  // centered strictly on (y=0, z=0) so it seats concentrically inside the axial BMT boss!
  const barStart = headX + 6.5;
  const barEnd = 70;
  const barLen = barEnd - barStart;
  const segs = 40;
  const flatY = barR * 0.82;
  const positions = new Float32Array((segs + 1) * 2 * 3);
  const uvs = new Float32Array((segs + 1) * 2 * 2);
  const indices = new Uint32Array(segs * 6);

  for (let j = 0; j <= segs; j++) {
    const u = j / segs;
    const ang = u * Math.PI * 2;
    const py = Math.max(-flatY, Math.min(flatY, Math.sin(ang) * barR));
    const pz = Math.cos(ang) * barR;

    const v0 = j * 2;
    positions[v0 * 3] = barStart;
    positions[v0 * 3 + 1] = py;
    positions[v0 * 3 + 2] = pz;
    uvs[v0 * 2] = u;
    uvs[v0 * 2 + 1] = 0;

    const v1 = v0 + 1;
    positions[v1 * 3] = barEnd;
    positions[v1 * 3 + 1] = py;
    positions[v1 * 3 + 2] = pz;
    uvs[v1 * 2] = u;
    uvs[v1 * 2 + 1] = 1;
  }

  for (let j = 0; j < segs; j++) {
    const a = j * 2;
    const b = a + 2;
    const c = a + 1;
    const d = b + 1;
    const k = j * 6;
    indices[k] = a;
    indices[k + 1] = c;
    indices[k + 2] = b;
    indices[k + 3] = b;
    indices[k + 4] = c;
    indices[k + 5] = d;
  }

  const barGeo = new THREE.BufferGeometry();
  barGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  barGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  barGeo.setIndex(new THREE.BufferAttribute(indices, 1));
  barGeo.computeVertexNormals();

  const scaleTex = createBoringBarScaleTexture();
  const barMat = new THREE.MeshPhysicalMaterial({
    map: scaleTex,
    roughness: 0.2,
    metalness: 0.9,
    clearcoat: 0.16,
    envMapIntensity: 1.4,
  });
  const barMesh = new THREE.Mesh(barGeo, barMat);
  barMesh.position.set(0, 0, 0);
  barMesh.castShadow = true;
  barMesh.receiveShadow = true;
  g.add(barMesh);

  // Split-clamp cylindrical BMT boring sleeve (X ∈ [54, 70]) concentric on (y=0, z=0)
  const sleeveShape = new THREE.Shape();
  const slOutR = barR + 4.8;
  const slInR = barR + 0.15;
  const gapHalf = 0.12;
  sleeveShape.absarc(0, 0, slOutR, Math.PI * 0.5 + gapHalf, Math.PI * 2.5 - gapHalf, false);
  sleeveShape.absarc(0, 0, slInR, Math.PI * 2.5 - gapHalf, Math.PI * 0.5 + gapHalf, true);
  sleeveShape.closePath();

  const sleeveGeo = new THREE.ExtrudeGeometry(sleeveShape, {
    depth: 15.5,
    bevelEnabled: true,
    bevelSize: 0.4,
    bevelThickness: 0.4,
    bevelSegments: 2,
  });
  sleeveGeo.rotateY(Math.PI / 2);
  sleeveGeo.translate(54, 0, 0);
  const sleeve = new THREE.Mesh(sleeveGeo, steelMat);
  sleeve.castShadow = true;
  g.add(sleeve);

  // 3 side Allen set screws along the front (+Z) side of the boring bar sleeve
  for (const sx of [57.5, 62.0, 66.5]) {
    const grub = buildSocketBolt(1.35, shankMat, recessMat);
    grub.position.set(sx, 0, slOutR + 0.25);
    g.add(grub);
  }

  void barLen;

  return g;
}

/**
 * Builds crisp catalog-grade radial OD cutting tools (ISO external turning, grooving, threading)
 * with tip strictly at local (0, 0, 0) and shank clamped cleanly inside the BMT block (Y ∈ [0, 54]).
 */
export function buildCrispToolMesh(slot: TurretSlot | undefined): THREE.Group {
  const g = new THREE.Group();

  const steelBump = createMicroGroundSteelBump();
  const shankMat = new THREE.MeshPhysicalMaterial({
    color: '#18202a',
    roughness: 0.28,
    metalness: 0.88,
    envMapIntensity: 1.25,
    bumpMap: steelBump,
    bumpScale: 0.08,
  });
  const shimMat = new THREE.MeshStandardMaterial({ color: '#111824', roughness: 0.42, metalness: 0.78 });
  const steelMat = new THREE.MeshPhysicalMaterial({
    color: '#e0e8f2',
    roughness: 0.12,
    metalness: 0.97,
    clearcoat: 0.2,
    clearcoatRoughness: 0.14,
    envMapIntensity: 1.5,
    bumpMap: steelBump,
    bumpScale: 0.03,
  });
  const satinSteelMat = new THREE.MeshPhysicalMaterial({
    color: '#aeb9c7',
    roughness: 0.2,
    metalness: 0.92,
    clearcoat: 0.14,
    envMapIntensity: 1.4,
    bumpMap: steelBump,
    bumpScale: 0.04,
  });
  const recessMat = new THREE.MeshStandardMaterial({ color: '#090d14', roughness: 0.7, metalness: 0.35 });
  const insertMat = new THREE.MeshPhysicalMaterial({
    color: '#ebb63a',
    roughness: 0.12,
    metalness: 0.96,
    clearcoat: 0.24,
    clearcoatRoughness: 0.12,
    envMapIntensity: 1.6,
  });
  const chipbreakerMat = new THREE.MeshPhysicalMaterial({
    color: '#9c7524',
    roughness: 0.28,
    metalness: 0.86,
    envMapIntensity: 1.35,
  });

  if (!slot || slot.kind === 'iso-assembly') {
    const insSpec = resolveInsertById(slot?.insertId) ?? resolveInsertById('ins-cnmg-120408')!;
    const hldSpec = resolveHolderById(slot?.holderId) ?? resolveHolderById('hld-pclnr-2525m-12')!;
    const ins = parseIso1832(insSpec.isoCode);
    const hld = parseIso5608(hldSpec.isoCode);
    if (hld.isInternal && slot) {
      return buildBmtAxialBoringBar(slot, shankMat, shimMat, steelMat, recessMat, insertMat, chipbreakerMat);
    }

    const geom2d = buildLatheToolGeometry2D(ins, hld);
    insertMat.color.set(insSpec.coatingColorHex);
    chipbreakerMat.color.set(insSpec.coatingColorHex).multiplyScalar(0.62);

    const builtIns = buildSculptedIsoInsert(ins, geom2d, insertMat, chipbreakerMat, shimMat, recessMat);
    g.add(builtIns.group);

    // Flush 6-lobe Torx screw (S-clamp) or pin-center screw beneath PCLNR clamp
    const screw = buildTorxScrew(Math.max(1.35, ins.IC * 0.17), 1.35, steelMat, recessMat);
    screw.position.set(geom2d.holeCenter.x, geom2d.holeCenter.y, builtIns.thickness * 0.5 + 0.45);
    g.add(screw);

    // Clamp shank height to 54 mm so it seats cleanly inside BMT radial block without poking into disc
    const maxShankY = 54;
    const clampedBody = geom2d.nonCuttingBody.map((pt) => ({ x: pt.x, y: Math.min(pt.y, maxShankY) }));
    const shankShape = makeShapeFromPoints(clampedBody);
    const shankDepth = Math.max(17, Math.min(22, hld.HF * 0.82));
    const shankGeo = new THREE.ExtrudeGeometry(shankShape, {
      depth: shankDepth,
      bevelEnabled: true,
      bevelSize: 0.45,
      bevelThickness: 0.45,
      bevelSegments: 2,
    });
    const insertBackZ = -builtIns.thickness * 0.5 - builtIns.shimThickness;
    shankGeo.translate(0, 0, insertBackZ - shankDepth * 0.56);
    const shankMesh = new THREE.Mesh(shankGeo, shankMat);
    shankMesh.castShadow = true;
    shankMesh.receiveShadow = true;
    g.add(shankMesh);

    // Exposed horizontal laser-etched ISO marking plate in Y ∈ [19, 24] right outside the BMT radial block (Y >= 27)
    const plateZ = insertBackZ + shankDepth * 0.44 + 0.53;
    const xs = clampedBody.map((p) => p.x);
    const shankMidX = (Math.min(...xs) + Math.max(...xs)) * 0.5 + 0.6;
    const plate = buildLaserPlate(15.5, 4.2, hld.code, ins.code);
    plate.position.set(shankMidX, 22.0, plateZ);
    g.add(plate);

    // PCLNR forged arched top-clamp bridge finger + Allen bolt + rear pivot pin (T01)
    if (hld.clampingCode === 'P' || hld.clampingCode === 'D' || hld.clampingCode === 'M') {
      const anchorX = geom2d.holeCenter.x + 8.0;
      const anchorY = geom2d.holeCenter.y + 13.0;
      const targetX = geom2d.holeCenter.x + 0.8;
      const targetY = geom2d.holeCenter.y + 1.4;
      const span = Math.hypot(targetX - anchorX, targetY - anchorY);
      const bridgeAngle = Math.atan2(targetY - anchorY, targetX - anchorX);

      const bridgeShape = new THREE.Shape();
      bridgeShape.moveTo(-1.2, -1.6);
      bridgeShape.lineTo(span + 0.6, -1.4);
      bridgeShape.lineTo(span + 0.8, 1.5);
      bridgeShape.lineTo(span * 0.65, 3.8);
      bridgeShape.lineTo(1.8, 3.4);
      bridgeShape.lineTo(-1.2, 1.2);
      bridgeShape.closePath();

      const bridgeGeo = new THREE.ExtrudeGeometry(bridgeShape, {
        depth: 3.6,
        bevelEnabled: true,
        bevelSize: 0.25,
        bevelThickness: 0.25,
        bevelSegments: 2,
      });
      bridgeGeo.translate(0, 0, -1.8);
      const bridge = new THREE.Mesh(bridgeGeo, satinSteelMat);
      bridge.rotation.z = bridgeAngle;
      bridge.castShadow = true;

      const clampGrp = new THREE.Group();
      clampGrp.add(bridge);
      clampGrp.position.set(anchorX, anchorY, builtIns.thickness * 0.5 + 2.05);
      g.add(clampGrp);

      // Vertical recessed Allen clamp bolt locking the bridge onto the holder shoulder
      const clampBolt = buildTorxScrew(2.2, 1.7, shankMat, recessMat);
      clampBolt.position.set(
        anchorX + (targetX - anchorX) * 0.32,
        anchorY + (targetY - anchorY) * 0.32,
        builtIns.thickness * 0.5 + 4.2,
      );
      g.add(clampBolt);

      // Small rear lock pivot pin seated behind clamp bridge
      const pin = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 3.2, 14), satinSteelMat);
      pin.rotation.x = Math.PI / 2;
      pin.position.set(anchorX + 1.8, anchorY + 2.8, builtIns.thickness * 0.5 + 0.65);
      g.add(pin);
    }

    return g;
  }

  const spc = resolveSpecialToolById(slot.specialToolId);
  if (spc?.role === 'drilling') {
    return buildBmtAxialDrill(spc.DC ?? 14, spc.pointAngleDeg ?? 118, shankMat, steelMat, recessMat);
  }

  if (spc?.role === 'grooving') {
    // CoroCut-style double-ended MGMN300-M grooving insert + flush-aligned slotted spring-clamp blade
    const w = spc.bladeWidthMm ?? 3.0;
    const re = Math.min(0.4, spc.RE ?? 0.2);

    const insShape = new THREE.Shape();
    insShape.moveTo(re, 0);
    insShape.lineTo(w - re, 0);
    insShape.quadraticCurveTo(w, 0, w, re);
    insShape.lineTo(w, 4.2);
    insShape.lineTo(w * 0.88, 6.2);
    insShape.lineTo(w * 0.88, 12.2);
    insShape.lineTo(w, 14.0);
    insShape.lineTo(w, 16.5 - re);
    insShape.quadraticCurveTo(w, 16.5, w - re, 16.5);
    insShape.lineTo(re, 16.5);
    insShape.quadraticCurveTo(0, 16.5, 0, 16.5 - re);
    insShape.lineTo(0, 14.0);
    insShape.lineTo(w * 0.12, 12.2);
    insShape.lineTo(w * 0.12, 6.2);
    insShape.lineTo(0, 4.2);
    insShape.lineTo(0, re);
    insShape.quadraticCurveTo(0, 0, re, 0);

    const tipGeo = new THREE.ExtrudeGeometry(insShape, {
      depth: 3.4,
      bevelEnabled: true,
      bevelSize: 0.05,
      bevelThickness: 0.05,
      bevelSegments: 2,
    });
    tipGeo.translate(-w * 0.04, 0, -1.7);
    const tip = new THREE.Mesh(tipGeo, insertMat);
    tip.castShadow = true;
    g.add(tip);

    // Concave top chipformer trough near active grooving edge
    const trough = new THREE.Mesh(new THREE.BoxGeometry(w * 0.68, 2.2, 0.35), chipbreakerMat);
    trough.position.set(w * 0.46, 1.8, 1.62);
    g.add(trough);

    // CoroCut-style contoured slotted spring-clamp satin steel blade flush with insert +Z face (+1.7)
    const jawShape = new THREE.Shape();
    jawShape.moveTo(w * 0.06, 10.5);
    jawShape.lineTo(w + 0.6, 10.5);
    jawShape.lineTo(w + 0.8, 19.5);
    jawShape.lineTo(w + 9.2, 23.5);
    jawShape.lineTo(w + 9.2, 29.0);
    jawShape.lineTo(0.2, 29.0);
    jawShape.lineTo(0.2, 17.5);
    // Curved upper spring-jaw relief slit entering from the front-right
    jawShape.lineTo(w + 1.8, 17.5);
    jawShape.lineTo(w + 3.6, 21.8);
    jawShape.lineTo(w + 4.3, 21.5);
    jawShape.lineTo(w + 2.4, 16.5);
    jawShape.lineTo(w * 0.06, 16.5);
    jawShape.closePath();

    // Circular stress-relief hole at end of spring slit
    jawShape.holes.push(makeCircleHole(w + 4.3, 22.2, 1.15, 20));

    const bladeGeo = new THREE.ExtrudeGeometry(jawShape, {
      depth: 14.5,
      bevelEnabled: true,
      bevelSize: 0.22,
      bevelThickness: 0.22,
      bevelSegments: 2,
    });
    // Span Z ∈ [-13.02, +1.92] (flush w/ insert +Z face!)
    bladeGeo.translate(0, 0, -12.8);
    const blade = new THREE.Mesh(bladeGeo, satinSteelMat);
    blade.castShadow = true;
    blade.receiveShadow = true;
    g.add(blade);

    // Dark recessed backing plate inside slit & stress-relief hole for unmistakable contrast
    const slitBacking = new THREE.Mesh(new THREE.BoxGeometry(w + 5.6, 7.6, 0.5), recessMat);
    slitBacking.position.set(w * 0.5 + 3.6, 19.8, 1.15);
    g.add(slitBacking);

    // Vertical Allen clamping bolt pressing flexible upper jaw onto insert
    const jawBolt = buildTorxScrew(2.2, 1.8, shankMat, recessMat);
    jawBolt.rotation.x = Math.PI / 2;
    jawBolt.position.set(w + 3.0, 29.4, -5.5);
    g.add(jawBolt);

    // Heavy black-oxide holder shank body (Y ∈ [27, 54], front face flush at Z = +1.7)
    const bodyGeo = new THREE.BoxGeometry(20, 27, 17);
    const body = new THREE.Mesh(bodyGeo, shankMat);
    body.position.set(w * 0.5 + 8.5, 40.5, -6.8);
    body.castShadow = true;
    g.add(body);

    // Exposed horizontal MGMN300-M marking plate cleanly above slit & below BMT radial block
    const plate = buildLaserPlate(10.6, 3.0, spc.isoLabel ?? 'MGMN300-M', 'GROOVE 3MM');
    plate.position.set(w * 0.5 + 4.8, 25.4, 2.02);
    g.add(plate);

    // Recessed front side-clamp bolt near upper jaw corner
    const sideBolt = buildTorxScrew(1.45, 1.1, steelMat, recessMat);
    sideBolt.position.set(w + 8.0, 25.4, 1.98);
    g.add(sideBolt);
    return g;
  }

  // T04: Genuine 3-corner equilateral laydown `16ER AG60` threading insert
  const side = 15.6;
  const hTri = (side * Math.sqrt(3)) / 2;
  const cy = (hTri * 2) / 3; // centroid directly above tip (0,0,0)
  const circumR = cy;
  const holeR = 2.15;

  // Build 3-corner equilateral triangle with protruding sharp 60° ground tooth crests at each vertex
  const triPts: { x: number; y: number }[] = [];
  for (let c = 0; c < 3; c++) {
    const cornerAng = -Math.PI / 2 + (c * Math.PI * 2) / 3; // corner 0 strictly downward at (0, 0)
    const tipX = Math.cos(cornerAng) * circumR;
    const tipY = cy + Math.sin(cornerAng) * circumR;
    const tangX = -Math.sin(cornerAng);
    const tangY = Math.cos(cornerAng);
    const inX = -Math.cos(cornerAng);
    const inY = -Math.sin(cornerAng);

    // Narrow 60° laydown tooth crest protruding cleanly at corner
    triPts.push({ x: tipX + inX * 2.1 - tangX * 1.45, y: tipY + inY * 2.1 - tangY * 1.45 });
    triPts.push({ x: tipX + inX * 0.14 - tangX * 0.14, y: tipY + inY * 0.14 - tangY * 0.14 });
    triPts.push({ x: tipX + inX * 0.14 + tangX * 0.14, y: tipY + inY * 0.14 + tangY * 0.14 });
    triPts.push({ x: tipX + inX * 2.1 + tangX * 1.45, y: tipY + inY * 2.1 + tangY * 1.45 });
  }

  const triShape = makeShapeFromPoints(triPts);
  triShape.holes.push(makeCircleHole(0, cy, holeR, 24));

  const triThickness = 3.5;
  const triGeo = new THREE.ExtrudeGeometry(triShape, {
    depth: triThickness,
    bevelEnabled: true,
    bevelSize: 0.05,
    bevelThickness: 0.05,
    bevelSegments: 2,
  });
  triGeo.translate(0, 0, -triThickness * 0.5);
  const triMesh = new THREE.Mesh(triGeo, insertMat);
  triMesh.castShadow = true;
  g.add(triMesh);

  // Dark bore wall inside central countersunk hole
  const bore = new THREE.Mesh(
    new THREE.CylinderGeometry(holeR * 0.96, holeR * 0.96, triThickness * 0.95, 20, 1, true),
    recessMat,
  );
  bore.rotation.x = Math.PI / 2;
  bore.position.set(0, cy, 0);
  g.add(bore);

  // Matching equilateral dark sintered carbide anvil shim underneath
  const anvilShape = makeShapeFromPoints(scalePointsAround(triPts, 0, cy, 0.94));
  anvilShape.holes.push(makeCircleHole(0, cy, holeR * 0.92, 20));
  const anvilGeo = new THREE.ExtrudeGeometry(anvilShape, {
    depth: 2.0,
    bevelEnabled: true,
    bevelSize: 0.04,
    bevelThickness: 0.04,
    bevelSegments: 1,
  });
  anvilGeo.translate(0, 0, -triThickness * 0.5 - 2.08);
  g.add(new THREE.Mesh(anvilGeo, shimMat));

  // Flush 6-lobe Torx clamping screw centered on insert
  const screw = buildTorxScrew(holeR * 0.92, 1.35, steelMat, recessMat);
  screw.position.set(0, cy, triThickness * 0.5 + 0.42);
  g.add(screw);

  // Contoured holder body strictly BEHIND anvil shim (clamped cleanly inside radial BMT block)
  const bodyShape = new THREE.Shape();
  bodyShape.moveTo(-1.0, 12.2);
  bodyShape.lineTo(19.0, 12.2);
  bodyShape.lineTo(19.0, 54);
  bodyShape.lineTo(-1.0, 54);
  bodyShape.closePath();

  const bodyGeo = new THREE.ExtrudeGeometry(bodyShape, {
    depth: 17,
    bevelEnabled: true,
    bevelSize: 0.4,
    bevelThickness: 0.4,
    bevelSegments: 2,
  });
  bodyGeo.translate(0, 0, -triThickness * 0.5 - 2.1 - 14.9);
  const bodyMesh = new THREE.Mesh(bodyGeo, shankMat);
  bodyMesh.castShadow = true;
  g.add(bodyMesh);

  // Exposed horizontal 16ER AG60 marking plate right outside the BMT radial block (Y = 21.5)
  const plate = buildLaserPlate(15.0, 4.0, spc?.isoLabel ?? '16ER AG60', 'ISO METRIC 60°');
  plate.position.set(3.8, 21.5, -triThickness * 0.5 - 2.1 + 0.48);
  g.add(plate);

  return g;
}

/** Adds a small chamfered brass/steel coolant jet nozzle fitting onto a BMT tool block. */
function buildCoolantPort(brassMat: THREE.Material, recessMat: THREE.Material): THREE.Group {
  const port = new THREE.Group();
  const hex = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, 2.4, 6), brassMat);
  hex.rotation.z = Math.PI / 2;
  port.add(hex);
  const tip = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.8, 3.2, 14), brassMat);
  tip.rotation.z = Math.PI / 2;
  tip.position.x = -2.6;
  port.add(tip);
  const hole = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.65, 1.0, 10), recessMat);
  hole.rotation.z = Math.PI / 2;
  hole.position.x = -3.9;
  port.add(hole);
  return port;
}

/**
 * Builds a complete BMT station mounted directly onto the perimeter of the 12-station steel disc
 * (disc radius = 82 mm, disc thickness = 44 mm -> X ∈ [-22, +22]).
 * Station sits at -Y bottom before rotating around X by ((station - 1) * 2π / 12).
 */
export function buildBmtStationAssembly(slot: TurretSlot | undefined): THREE.Group {
  const grp = new THREE.Group();
  const discR = BMT_TURRET_SPEC.discRadiusMm;

  const anodizedMat = new THREE.MeshPhysicalMaterial({
    color: '#2c3544',
    roughness: 0.30,
    metalness: 0.80,
    clearcoat: 0.14,
    envMapIntensity: 1.3,
  });
  const plateMat = new THREE.MeshStandardMaterial({
    color: '#475569',
    roughness: 0.34,
    metalness: 0.84,
  });
  const boltMat = new THREE.MeshPhysicalMaterial({
    color: '#dce4ee',
    roughness: 0.14,
    metalness: 0.94,
    clearcoat: 0.18,
    envMapIntensity: 1.5,
  });
  const brassMat = new THREE.MeshPhysicalMaterial({
    color: '#d4ac4e',
    roughness: 0.18,
    metalness: 0.92,
    clearcoat: 0.16,
    envMapIntensity: 1.45,
  });
  const recessMat = new THREE.MeshStandardMaterial({
    color: '#090d14',
    roughness: 0.65,
    metalness: 0.4,
  });

  // Blank cover plate for unused turret stations (T07..T12)
  if (!slot) {
    const cover = new THREE.Mesh(new THREE.BoxGeometry(36, 7, 26), plateMat);
    cover.position.set(0, -(discR + 3.5), 0);
    cover.castShadow = true;
    cover.receiveShadow = true;
    grp.add(cover);

    for (const bx of [-12, 12]) {
      for (const bz of [-8, 8]) {
        const bolt = buildSocketBolt(1.8, boltMat, recessMat);
        bolt.rotation.x = Math.PI / 2;
        bolt.position.set(bx, -(discR + 7.2), bz);
        grp.add(bolt);
      }
    }
    return grp;
  }

  const isAxial = isAxialToolRole(slot.role);

  if (isAxial) {
    // Heavy black anodized BMT axial block bolted flush onto disc rim + cylindrical front boss
    const block = new THREE.Mesh(new THREE.BoxGeometry(42, 34, 34), anodizedMat);
    block.position.set(-6, -(discR + 16), 0);
    block.castShadow = true;
    block.receiveShadow = true;
    grp.add(block);

    const bossGeo = new THREE.CylinderGeometry(16, 17, 14, 24);
    bossGeo.rotateZ(Math.PI / 2);
    const boss = new THREE.Mesh(bossGeo, anodizedMat);
    boss.position.set(-28, -BMT_TURRET_SPEC.axialSleeveRadiusMm, 0);
    boss.castShadow = true;
    grp.add(boss);

    // Coolant jet port aimed toward axial tool tip
    const port = buildCoolantPort(brassMat, recessMat);
    port.position.set(-27.8, -(discR + 8), 13.5);
    grp.add(port);

    // 4 mounting bolts on block front-bottom face
    for (const bx of [-18, 6]) {
      for (const bz of [-10, 10]) {
        const b = buildSocketBolt(2.0, boltMat, recessMat);
        b.rotation.x = Math.PI / 2;
        b.position.set(bx, -(discR + 33.4), bz);
        grp.add(b);
      }
    }

    const tool = buildCrispToolMesh(slot);
    // Exact axial tip lands at (-90, -104, 0) in turret disc local space!
    tool.position.set(
      -BMT_TURRET_SPEC.axialTipAxialOffsetMm,
      -BMT_TURRET_SPEC.axialSleeveRadiusMm,
      0,
    );
    grp.add(tool);
    return grp;
  }

  // Radial OD BMT block with clamping strip, coolant nozzle & 4 Allen bolts
  const block = new THREE.Mesh(new THREE.BoxGeometry(54, 34, 34), anodizedMat);
  block.position.set(-16, -(discR + 16), 0);
  block.castShadow = true;
  block.receiveShadow = true;
  grp.add(block);

  const clampStrip = new THREE.Mesh(new THREE.BoxGeometry(36, 6, 35), plateMat);
  clampStrip.position.set(-22, -(discR + 26), 0);
  grp.add(clampStrip);

  // Coolant nozzle port facing cutting zone
  const port = buildCoolantPort(brassMat, recessMat);
  port.position.set(-43.6, -(discR + 28), 11);
  port.rotation.z = 0.25;
  grp.add(port);

  for (const bx of [-34, -10]) {
    const boltA = buildSocketBolt(2.0, boltMat, recessMat);
    boltA.position.set(bx, -(discR + 15), 17.4);
    grp.add(boltA);
    const boltB = buildSocketBolt(2.0, boltMat, recessMat);
    boltB.rotation.x = Math.PI;
    boltB.position.set(bx, -(discR + 15), -17.4);
    grp.add(boltB);
  }

  const tool = buildCrispToolMesh(slot);
  // Exact radial OD tip lands at (-42, -142, 0) in turret disc local space!
  tool.position.set(
    -BMT_TURRET_SPEC.radialTipAxialOffsetMm,
    -BMT_TURRET_SPEC.radialTipRadiusMm,
    0,
  );
  grp.add(tool);
  return grp;
}
