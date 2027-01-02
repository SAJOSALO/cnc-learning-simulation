import * as THREE from 'three';
import type { MillToolSpec } from '@/data/schemas/tooling.schema';
import { createMicroGroundSteelBump } from './toolTextures';

function makeCircleHole(cx: number, cy: number, radius: number, segs = 24): THREE.Path {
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

/**
 * Builds a vertical 6-lobe Torx screw oriented along +Y (or rotated onto an insert pocket).
 */
function buildMiniTorxScrew(radius: number, mat: THREE.Material, recessMat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const head = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius * 0.72, 1.3, 18), mat);
  head.rotation.z = Math.PI / 2;
  g.add(head);
  const star = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.42, radius * 0.32, 0.45, 6), recessMat);
  star.rotation.z = Math.PI / 2;
  star.position.x = 0.52;
  g.add(star);
  return g;
}

/**
 * Single parametric helical-coordinate twist drill (`+Y` axis, tip strictly at `y = 0`):
 * - 118° conical point with realistic chisel edge
 * - Deep concave parabolic 32° right-hand helical flutes reaching 0.30 R web core
 * - Cylindrical margin lands + body clearance relief + smooth runout washout
 * - Two-tone vertex coloring: dark TiAlN/oxide flutes vs mirror-ground chrome margins & lips
 */
function buildCarvedHelicalDrillGeometry(
  r: number,
  fluteReach: number,
  pointAngleDeg: number,
): THREE.BufferGeometry {
  const halfAngleRad = ((Math.max(90, Math.min(160, pointAngleDeg)) / 2) * Math.PI) / 180;
  const coneLen = Math.max(1.6, r / Math.tan(halfAngleRad));
  const fluteLen = Math.max(22, fluteReach - coneLen);
  const runoutLen = Math.min(8, fluteLen * 0.2);
  const helixRad = (32 * Math.PI) / 180;
  const twistPerMm = Math.tan(helixRad) / r;

  const coneRings = 16;
  const fluteRings = 54;
  const runoutRings = 14;
  const axialRings = coneRings + fluteRings + runoutRings;
  const radialSegs = 96;
  const ringVerts = radialSegs + 1;

  const totalVerts = (axialRings + 1) * ringVerts + 2;
  const positions = new Float32Array(totalVerts * 3);
  const colors = new Float32Array(totalVerts * 3);
  const triIndices = new Uint32Array(axialRings * radialSegs * 6 + radialSegs * 6);

  const colMargin = new THREE.Color('#f4f8fc');
  const colClear = new THREE.Color('#b8c4d4');
  const colFlute = new THREE.Color('#1a222d');
  const colLip = new THREE.Color('#ffffff');
  const colCone = new THREE.Color('#dce4ee');
  const tmpCol = new THREE.Color();

  let vCursor = 0;
  for (let i = 0; i <= axialRings; i++) {
    let y = 0;
    let envR = r;
    let fluteDepthFactor = 1.0;
    let inCone = false;

    if (i <= coneRings) {
      const t = i / coneRings;
      y = t * coneLen;
      envR = r * (0.14 + 0.86 * t);
      fluteDepthFactor = 0.7 + 0.3 * t;
      inCone = true;
    } else if (i <= coneRings + fluteRings) {
      const t = (i - coneRings) / fluteRings;
      y = coneLen + t * (fluteLen - runoutLen);
      envR = r;
      fluteDepthFactor = 1.0;
    } else {
      const t = (i - coneRings - fluteRings) / runoutRings;
      y = coneLen + (fluteLen - runoutLen) + t * runoutLen;
      envR = r;
      fluteDepthFactor = Math.max(0, 1 - t * t * (3 - 2 * t));
    }

    const twist = (y - coneLen) * twistPerMm;
    for (let j = 0; j < ringVerts; j++) {
      const localAng = (j / radialSegs) * Math.PI * 2;
      const u = localAng % Math.PI;
      const ang = localAng + twist;

      let rNorm = 1.0;
      if (u < 0.22) {
        rNorm = 1.0;
        tmpCol.copy(inCone ? colCone : colMargin);
      } else if (u < 0.3) {
        const t = (u - 0.22) / 0.08;
        rNorm = 1.0 - 0.065 * t;
        tmpCol.copy(inCone ? colCone : colMargin).lerp(colClear, t);
      } else if (u < 1.05) {
        rNorm = 0.935;
        tmpCol.copy(inCone ? colCone : colClear);
      } else if (u < 1.2) {
        const t = (u - 1.05) / 0.15;
        rNorm = 0.935 - 0.2 * (t * t);
        tmpCol.copy(colClear).lerp(colFlute, t);
      } else if (u < 2.74) {
        const v = (u - 1.2) / 1.54;
        const valley = Math.sin(v * Math.PI);
        rNorm = 0.735 - 0.435 * Math.pow(valley, 0.78);
        tmpCol.copy(colFlute);
      } else if (u < Math.PI - 0.08) {
        const t = (u - 2.74) / (Math.PI - 0.08 - 2.74);
        rNorm = 0.735 + 0.255 * Math.pow(t, 0.75);
        tmpCol.copy(colFlute).lerp(colLip, t * 0.85);
      } else {
        const t = (u - (Math.PI - 0.08)) / 0.08;
        rNorm = 0.99 + 0.01 * t;
        tmpCol.copy(colLip);
      }

      const effRNorm = 1.0 - (1.0 - rNorm) * fluteDepthFactor;
      const effR = envR * effRNorm;
      tmpCol.lerp(colMargin, Math.max(0, 1 - fluteDepthFactor) * 0.92);

      const p3 = vCursor * 3;
      // +Y axis: x = sin(ang)*R, z = cos(ang)*R -> T_ang x T_y points strictly outward!
      positions[p3] = Math.sin(ang) * effR;
      positions[p3 + 1] = y;
      positions[p3 + 2] = Math.cos(ang) * effR;
      colors[p3] = tmpCol.r;
      colors[p3 + 1] = tmpCol.g;
      colors[p3 + 2] = tmpCol.b;
      vCursor++;
    }
  }

  let iCursor = 0;
  for (let i = 0; i < axialRings; i++) {
    const row0 = i * ringVerts;
    const row1 = (i + 1) * ringVerts;
    for (let j = 0; j < radialSegs; j++) {
      const a = row0 + j;
      const b = row0 + j + 1;
      const c = row1 + j;
      const d = row1 + j + 1;
      triIndices[iCursor++] = a;
      triIndices[iCursor++] = b;
      triIndices[iCursor++] = c;
      triIndices[iCursor++] = b;
      triIndices[iCursor++] = d;
      triIndices[iCursor++] = c;
    }
  }

  // Bottom tip cap at (0, 0, 0) (outward -Y)
  const tipCenterIdx = vCursor++;
  positions[tipCenterIdx * 3] = 0;
  positions[tipCenterIdx * 3 + 1] = 0;
  positions[tipCenterIdx * 3 + 2] = 0;
  colors[tipCenterIdx * 3] = colLip.r;
  colors[tipCenterIdx * 3 + 1] = colLip.g;
  colors[tipCenterIdx * 3 + 2] = colLip.b;
  for (let j = 0; j < radialSegs; j++) {
    triIndices[iCursor++] = tipCenterIdx;
    triIndices[iCursor++] = j + 1;
    triIndices[iCursor++] = j;
  }

  // Top closing cap merging into shank (outward +Y)
  const backRow = axialRings * ringVerts;
  const backCenterIdx = vCursor++;
  positions[backCenterIdx * 3] = 0;
  positions[backCenterIdx * 3 + 1] = coneLen + fluteLen;
  positions[backCenterIdx * 3 + 2] = 0;
  colors[backCenterIdx * 3] = colMargin.r;
  colors[backCenterIdx * 3 + 1] = colMargin.g;
  colors[backCenterIdx * 3 + 2] = colMargin.b;
  for (let j = 0; j < radialSegs; j++) {
    triIndices[iCursor++] = backCenterIdx;
    triIndices[iCursor++] = backRow + j;
    triIndices[iCursor++] = backRow + j + 1;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setIndex(new THREE.BufferAttribute(triIndices, 1));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Single parametric helical-coordinate solid-carbide endmill (4-flute flat OR 2-flute ball-nose).
 */
function buildCarvedHelicalEndmillGeometry(
  r: number,
  apmx: number,
  fluteCount: number,
  isBallNose: boolean,
  coatingHex: string,
): THREE.BufferGeometry {
  const helixDeg = isBallNose ? 30 : 38;
  const twistPerMm = Math.tan((helixDeg * Math.PI) / 180) / r;
  const ballRings = isBallNose ? 18 : 2;
  const fluteRings = isBallNose ? 42 : 52;
  const runoutRings = 12;
  const axialRings = ballRings + fluteRings + runoutRings;
  const radialSegs = 96;
  const ringVerts = radialSegs + 1;

  const totalVerts = (axialRings + 1) * ringVerts + 2;
  const positions = new Float32Array(totalVerts * 3);
  const colors = new Float32Array(totalVerts * 3);
  const triIndices = new Uint32Array(axialRings * radialSegs * 6 + radialSegs * 6);

  const colCoat = new THREE.Color(coatingHex);
  const colLand = colCoat.clone().lerp(new THREE.Color('#e2e8f0'), 0.45);
  const colGullet = colCoat.clone().multiplyScalar(0.32);
  const colShank = new THREE.Color('#cfd8e3');
  const tmpCol = new THREE.Color();

  const sector = (Math.PI * 2) / fluteCount;
  const runoutLen = Math.min(5.5, apmx * 0.22);
  const startLen = isBallNose ? r : 0.6;
  const mainFluteLen = Math.max(8, apmx - startLen - runoutLen);

  let vCursor = 0;
  for (let i = 0; i <= axialRings; i++) {
    let y = 0;
    let envR = r;
    let depthFactor = 1.0;

    if (i <= ballRings) {
      const t = i / ballRings;
      if (isBallNose) {
        y = t * r;
        const dy = r - y;
        envR = Math.max(r * 0.08, Math.sqrt(Math.max(0, r * r - dy * dy)));
        depthFactor = 0.4 + 0.6 * t;
      } else {
        y = t * 0.6;
        envR = r * (0.94 + 0.06 * t);
        depthFactor = 0.85 + 0.15 * t;
      }
    } else if (i <= ballRings + fluteRings) {
      const t = (i - ballRings) / fluteRings;
      y = startLen + t * mainFluteLen;
      envR = r;
      depthFactor = 1.0;
    } else {
      const t = (i - ballRings - fluteRings) / runoutRings;
      y = startLen + mainFluteLen + t * runoutLen;
      envR = r;
      depthFactor = Math.max(0, 1 - t * t * (3 - 2 * t));
    }

    const twist = y * twistPerMm;
    for (let j = 0; j < ringVerts; j++) {
      const localAng = (j / radialSegs) * Math.PI * 2;
      const p = (localAng % sector) / sector; // 0..1 within one flute sector
      const ang = localAng + twist;

      let rNorm = 1.0;
      if (p < 0.16) {
        // Sharp primary cylindrical land
        rNorm = 1.0;
        tmpCol.copy(colLand);
      } else if (p < 0.34) {
        // Relieved secondary flank
        const t = (p - 0.16) / 0.18;
        rNorm = 1.0 - 0.09 * t;
        tmpCol.copy(colLand).lerp(colCoat, t);
      } else if (p < 0.9) {
        // Deep concave helical chip gullet
        const v = (p - 0.34) / 0.56;
        const depth = Math.sin(v * Math.PI);
        const maxCut = fluteCount >= 4 ? 0.34 : 0.42;
        rNorm = 0.91 - maxCut * Math.pow(depth, 0.72);
        tmpCol.copy(colCoat).lerp(colGullet, Math.pow(depth, 0.65));
      } else {
        // Steep sharp rake face rising to cutting edge
        const t = (p - 0.9) / 0.1;
        rNorm = 0.91 + 0.09 * t;
        tmpCol.copy(colGullet).lerp(colLand, t);
      }

      const effR = envR * (1.0 - (1.0 - rNorm) * depthFactor);
      tmpCol.lerp(colShank, Math.max(0, 1 - depthFactor) * 0.92);

      const p3 = vCursor * 3;
      positions[p3] = Math.sin(ang) * effR;
      positions[p3 + 1] = y;
      positions[p3 + 2] = Math.cos(ang) * effR;
      colors[p3] = tmpCol.r;
      colors[p3 + 1] = tmpCol.g;
      colors[p3 + 2] = tmpCol.b;
      vCursor++;
    }
  }

  let iCursor = 0;
  for (let i = 0; i < axialRings; i++) {
    const row0 = i * ringVerts;
    const row1 = (i + 1) * ringVerts;
    for (let j = 0; j < radialSegs; j++) {
      const a = row0 + j;
      const b = row0 + j + 1;
      const c = row1 + j;
      const d = row1 + j + 1;
      triIndices[iCursor++] = a;
      triIndices[iCursor++] = b;
      triIndices[iCursor++] = c;
      triIndices[iCursor++] = b;
      triIndices[iCursor++] = d;
      triIndices[iCursor++] = c;
    }
  }

  // Bottom center cap (y = 0, outward -Y)
  const tipCenterIdx = vCursor++;
  positions[tipCenterIdx * 3] = 0;
  positions[tipCenterIdx * 3 + 1] = 0;
  positions[tipCenterIdx * 3 + 2] = 0;
  colors[tipCenterIdx * 3] = colLand.r;
  colors[tipCenterIdx * 3 + 1] = colLand.g;
  colors[tipCenterIdx * 3 + 2] = colLand.b;
  for (let j = 0; j < radialSegs; j++) {
    triIndices[iCursor++] = tipCenterIdx;
    triIndices[iCursor++] = j + 1;
    triIndices[iCursor++] = j;
  }

  // Top closing cap (outward +Y)
  const backRow = axialRings * ringVerts;
  const backCenterIdx = vCursor++;
  positions[backCenterIdx * 3] = 0;
  positions[backCenterIdx * 3 + 1] = startLen + mainFluteLen + runoutLen;
  positions[backCenterIdx * 3 + 2] = 0;
  colors[backCenterIdx * 3] = colShank.r;
  colors[backCenterIdx * 3 + 1] = colShank.g;
  colors[backCenterIdx * 3 + 2] = colShank.b;
  for (let j = 0; j < radialSegs; j++) {
    triIndices[iCursor++] = backCenterIdx;
    triIndices[iCursor++] = backRow + j;
    triIndices[iCursor++] = backRow + j + 1;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setIndex(new THREE.BufferAttribute(triIndices, 1));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Builds a vertical 6-slit precision-ground ER32 spring collet + cylindrical spanner-notched
 * black-oxide clamping nut along +Y (`nutBottomY` -> `nutBottomY + 14`).
 */
function addVerticalEr32ColletAndNut(
  grp: THREE.Group,
  toolR: number,
  nutBottomY: number,
  chromeSteelMat: THREE.Material,
  darkOxideMat: THREE.Material,
  recessMat: THREE.Material,
): void {
  const colletLen = 8.5;
  const colletOutR = Math.max(toolR + 2.8, 10.2);
  const colletInR = toolR + 0.15;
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
    jawGeo.rotateX(Math.PI / 2);
    jawGeo.translate(0, nutBottomY + 3.5, 0);
    const jaw = new THREE.Mesh(jawGeo, chromeSteelMat);
    jaw.castShadow = true;
    grp.add(jaw);
  }

  const colletCore = new THREE.Mesh(
    new THREE.CylinderGeometry(colletOutR * 0.9, colletOutR * 0.9, colletLen - 0.6, 20),
    recessMat,
  );
  colletCore.position.y = nutBottomY - 0.8;
  grp.add(colletCore);

  // Cylindrical black-oxide ER32 clamping nut with 6 radial spanner-wrench notches
  const nutR = Math.max(colletOutR + 5.2, 16.5);
  const nutShape = new THREE.Shape();
  const samples = 72;
  for (let i = 0; i <= samples; i++) {
    const a = (i / samples) * Math.PI * 2;
    const notchPhase = ((a % (Math.PI / 3)) + Math.PI / 3) % (Math.PI / 3);
    const inNotch = notchPhase > 0.42 && notchPhase < 0.68;
    const rad = inNotch ? nutR - 1.9 : nutR;
    const x = Math.cos(a) * rad;
    const y = Math.sin(a) * rad;
    if (i === 0) nutShape.moveTo(x, y);
    else nutShape.lineTo(x, y);
  }
  nutShape.holes.push(makeCircleHole(0, 0, Math.max(toolR + 1.8, colletOutR * 0.85), 24));
  const nutGeo = new THREE.ExtrudeGeometry(nutShape, {
    depth: 14,
    bevelEnabled: true,
    bevelSize: 0.7,
    bevelThickness: 0.8,
    bevelSegments: 2,
  });
  nutGeo.rotateX(-Math.PI / 2);
  nutGeo.translate(0, nutBottomY, 0);
  const nut = new THREE.Mesh(nutGeo, darkOxideMat);
  nut.castShadow = true;
  nut.receiveShadow = true;
  grp.add(nut);

  const collarRing = new THREE.Mesh(
    new THREE.TorusGeometry(colletOutR + 1.0, 0.55, 8, 28),
    chromeSteelMat,
  );
  collarRing.rotation.x = Math.PI / 2;
  collarRing.position.y = nutBottomY + 0.1;
  grp.add(collarRing);
}

/**
 * Builds a catalog-grade shiny CAT40 milling tool assembly with:
 * - Cutting tip STRICTLY at local `(0, 0, 0)`
 * - CAT40 V-flange top gauge plane STRICTLY at `y = tool.OAL`
 * - 7:24 taper + retention pull stud seated above gauge line (`[OAL, OAL + 26]`) inside spindle bore
 */
export function buildCat40ToolAssembly(tool: MillToolSpec): THREE.Group {
  const grp = new THREE.Group();
  grp.name = `cat40-tool-t${tool.station}-${tool.kind}`;

  const steelBump = createMicroGroundSteelBump();
  steelBump.userData = { ownedByTool: true };

  const chromeSteelMat = new THREE.MeshPhysicalMaterial({
    color: '#e6ecf2',
    roughness: 0.12,
    metalness: 0.97,
    clearcoat: 0.2,
    clearcoatRoughness: 0.14,
    envMapIntensity: 1.5,
    bumpMap: steelBump,
    bumpScale: 0.03,
  });
  const holderSteelMat = new THREE.MeshPhysicalMaterial({
    color: '#d4dce6',
    roughness: 0.16,
    metalness: 0.95,
    clearcoat: 0.18,
    envMapIntensity: 1.45,
    bumpMap: steelBump,
    bumpScale: 0.04,
  });
  const darkOxideMat = new THREE.MeshPhysicalMaterial({
    color: '#2b3444',
    roughness: 0.26,
    metalness: 0.88,
    clearcoat: 0.16,
    envMapIntensity: 1.35,
    bumpMap: steelBump,
    bumpScale: 0.05,
  });
  const insertGoldMat = new THREE.MeshPhysicalMaterial({
    color: '#eab338',
    roughness: 0.13,
    metalness: 0.96,
    clearcoat: 0.24,
    clearcoatRoughness: 0.12,
    envMapIntensity: 1.6,
  });
  const recessMat = new THREE.MeshStandardMaterial({
    color: '#0b0f17',
    roughness: 0.65,
    metalness: 0.35,
  });

  const dc = tool.DC;
  const r = dc / 2;
  const oal = tool.OAL;
  const apmx = Math.min(tool.APMX, oal - 30);

  // --- 1. CAT40 V-Flange Holder Body (top gauge plane strictly at y = oal) ---
  const flangeH = 15.9;
  const flangeY = oal - flangeH / 2;
  const flangeMain = new THREE.Mesh(
    new THREE.CylinderGeometry(31.75, 31.75, flangeH, 40),
    darkOxideMat,
  );
  flangeMain.position.y = flangeY;
  flangeMain.castShadow = true;
  flangeMain.receiveShadow = true;
  grp.add(flangeMain);

  // Ground V-groove ring cut into CAT40 flange
  const vGroove = new THREE.Mesh(
    new THREE.CylinderGeometry(28.0, 28.0, 4.8, 40),
    chromeSteelMat,
  );
  vGroove.position.y = flangeY;
  grp.add(vGroove);

  // Chamfered top & bottom bright ground flange rim collars
  for (const rimY of [oal - 0.6, oal - flangeH + 0.6]) {
    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(31.2, 0.7, 8, 40),
      chromeSteelMat,
    );
    rim.rotation.x = Math.PI / 2;
    rim.position.y = rimY;
    grp.add(rim);
  }

  // Dual ATC drive keyway lugs on sides
  for (const sx of [-1, 1]) {
    const lug = new THREE.Mesh(new THREE.BoxGeometry(8.2, 12.2, 16.0), holderSteelMat);
    lug.position.set(sx * 29.5, flangeY, 0);
    grp.add(lug);
  }

  // Precision 7:24 CAT40 taper + retention pull stud seating inside spindle nose bore
  const taper = new THREE.Mesh(
    new THREE.CylinderGeometry(16.0, 22.225, 22, 32),
    chromeSteelMat,
  );
  taper.position.y = oal + 11;
  grp.add(taper);
  const pullStud = new THREE.Mesh(
    new THREE.CylinderGeometry(7.2, 5.2, 6, 20),
    darkOxideMat,
  );
  pullStud.position.y = oal + 24;
  grp.add(pullStud);

  const flangeBottomY = oal - flangeH;

  if (tool.kind === 'face-mill') {
    // --- T01: Mirror-ground CAT40 shell arbor + 5-insert APKT TiN gold face mill ---
    const bodyH = Math.max(20, apmx + 13);
    const neckY = bodyH + 5;
    const arborH = Math.max(14, flangeBottomY - neckY + 4);

    const arbor = new THREE.Mesh(
      new THREE.CylinderGeometry(20.5, 22.5, arborH, 32),
      chromeSteelMat,
    );
    arbor.position.y = neckY + arborH / 2 - 2;
    arbor.castShadow = true;
    grp.add(arbor);

    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(r * 0.94, r * 0.96, bodyH, 40),
      darkOxideMat,
    );
    body.position.y = bodyH / 2 + 1.2;
    body.castShadow = true;
    body.receiveShadow = true;
    grp.add(body);

    const collarStep = new THREE.Mesh(
      new THREE.CylinderGeometry(r * 0.72, r * 0.93, 6.5, 36),
      holderSteelMat,
    );
    collarStep.position.y = bodyH + 3.2;
    grp.add(collarStep);

    // Recessed central hex arbor bolt + bright ground washer
    const washer = new THREE.Mesh(new THREE.CylinderGeometry(9.5, 9.5, 1.8, 24), chromeSteelMat);
    washer.position.y = 1.4;
    grp.add(washer);
    const centerBolt = new THREE.Mesh(new THREE.CylinderGeometry(6.2, 6.2, 3.6, 6), darkOxideMat);
    centerBolt.position.y = 2.0;
    grp.add(centerBolt);

    const numInserts = Math.max(3, tool.Z);
    for (let i = 0; i < numInserts; i++) {
      const ang = (i * Math.PI * 2) / numInserts;
      const pocket = new THREE.Group();
      pocket.rotation.y = ang;

      // Sculpted dark recessed chip gullet behind each insert
      const gullet = new THREE.Mesh(new THREE.BoxGeometry(8.5, 13.0, 7.2), recessMat);
      gullet.position.set(r - 5.2, 7.2, -3.6);
      pocket.add(gullet);

      // Gleaming gold TiN APKT parallelogram insert with through-hole
      const insShape = new THREE.Shape();
      insShape.moveTo(-2.6, -4.4);
      insShape.lineTo(2.4, -3.8);
      insShape.lineTo(3.0, 4.4);
      insShape.lineTo(-2.0, 4.0);
      insShape.closePath();
      insShape.holes.push(makeCircleHole(0.2, 0.0, 1.15, 16));
      const insGeo = new THREE.ExtrudeGeometry(insShape, {
        depth: 3.1,
        bevelEnabled: true,
        bevelSize: 0.14,
        bevelThickness: 0.14,
        bevelSegments: 2,
      });
      insGeo.rotateY(Math.PI / 2);
      insGeo.translate(-1.55, 0, 0);
      const ins = new THREE.Mesh(insGeo, insertGoldMat);
      ins.position.set(r - 1.5, 4.4, 1.1);
      ins.rotation.z = -0.16;
      ins.rotation.y = 0.22;
      ins.castShadow = true;
      pocket.add(ins);

      const screw = buildMiniTorxScrew(1.1, chromeSteelMat, recessMat);
      screw.position.set(r - 0.1, 4.4, 1.1);
      screw.rotation.y = 0.22;
      pocket.add(screw);

      grp.add(pocket);
    }
  } else {
    // --- ER32 Collet Chuck + Carved Helical Drill / Flat Endmill / Ball-Nose Endmill ---
    const nutBottomY = Math.max(apmx + 6, flangeBottomY - 34);
    const colletBodyH = Math.max(8, flangeBottomY - (nutBottomY + 13));
    const colletBody = new THREE.Mesh(
      new THREE.CylinderGeometry(20.5, 22.8, colletBodyH + 2, 32),
      holderSteelMat,
    );
    colletBody.position.y = nutBottomY + 13 + colletBodyH / 2;
    colletBody.castShadow = true;
    grp.add(colletBody);

    addVerticalEr32ColletAndNut(grp, r, nutBottomY, chromeSteelMat, darkOxideMat, recessMat);

    // Mirror-ground cylindrical shank rising cleanly into ER32 collet bore
    const shankH = Math.max(6, nutBottomY + 10 - apmx);
    const shank = new THREE.Mesh(
      new THREE.CylinderGeometry(tool.shankDiameterMm / 2, tool.shankDiameterMm / 2, shankH, 32),
      chromeSteelMat,
    );
    shank.position.y = apmx + shankH / 2 - 0.5;
    shank.castShadow = true;
    grp.add(shank);

    if (tool.kind === 'drill') {
      const drillGeo = buildCarvedHelicalDrillGeometry(r, apmx, tool.pointAngleDeg ?? 118);
      const drillMat = new THREE.MeshPhysicalMaterial({
        vertexColors: true,
        metalness: 0.96,
        roughness: 0.14,
        clearcoat: 0.22,
        clearcoatRoughness: 0.14,
        envMapIntensity: 1.5,
      });
      const drillMesh = new THREE.Mesh(drillGeo, drillMat);
      drillMesh.castShadow = true;
      drillMesh.receiveShadow = true;
      grp.add(drillMesh);
    } else if (tool.kind === 'ball-endmill') {
      const ballGeo = buildCarvedHelicalEndmillGeometry(
        r,
        apmx,
        Math.max(2, tool.Z),
        true,
        '#c78c43',
      );
      const ballMat = new THREE.MeshPhysicalMaterial({
        vertexColors: true,
        metalness: 0.95,
        roughness: 0.14,
        clearcoat: 0.22,
        clearcoatRoughness: 0.14,
        envMapIntensity: 1.5,
      });
      const ballMesh = new THREE.Mesh(ballGeo, ballMat);
      ballMesh.castShadow = true;
      ballMesh.receiveShadow = true;
      grp.add(ballMesh);
    } else {
      const emGeo = buildCarvedHelicalEndmillGeometry(
        r,
        apmx,
        Math.max(4, tool.Z),
        false,
        tool.coatingColorHex,
      );
      const emMat = new THREE.MeshPhysicalMaterial({
        vertexColors: true,
        metalness: 0.95,
        roughness: 0.15,
        clearcoat: 0.2,
        clearcoatRoughness: 0.14,
        envMapIntensity: 1.45,
      });
      const emMesh = new THREE.Mesh(emGeo, emMat);
      emMesh.castShadow = true;
      emMesh.receiveShadow = true;
      grp.add(emMesh);
    }
  }

  return grp;
}
