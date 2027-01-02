import * as THREE from 'three';
import type { MillToolSpec } from '@/data/schemas/tooling.schema';

/**
 * Builds a realistic catalog-grade CAT40 milling tool assembly with cutting tip at local (0, 0, 0)
 * extending vertically along +Y up to the CAT40 gauge line / spindle taper (+OAL).
 */
export function buildCat40ToolAssembly(tool: MillToolSpec): THREE.Group {
  const grp = new THREE.Group();
  grp.name = `cat40-tool-t${tool.station}-${tool.kind}`;

  const holderSteelMat = new THREE.MeshStandardMaterial({
    color: '#d4dce6',
    roughness: 0.22,
    metalness: 0.94,
  });
  const darkOxideMat = new THREE.MeshStandardMaterial({
    color: '#252d3a',
    roughness: 0.36,
    metalness: 0.84,
  });
  const shankCarbideMat = new THREE.MeshStandardMaterial({
    color: '#c9d2de',
    roughness: 0.16,
    metalness: 0.96,
  });
  const coatingMat = new THREE.MeshStandardMaterial({
    color: tool.coatingColorHex,
    roughness: 0.28,
    metalness: 0.82,
  });
  const insertGoldMat = new THREE.MeshStandardMaterial({
    color: '#d9a441',
    roughness: 0.24,
    metalness: 0.9,
  });
  const boltMat = new THREE.MeshStandardMaterial({
    color: '#1e242e',
    roughness: 0.45,
    metalness: 0.78,
  });

  const dc = tool.DC;
  const r = dc / 2;
  const oal = tool.OAL;
  const apmx = Math.min(tool.APMX, oal - 24);
  const holderGaugeY = oal;

  // --- 1. CAT40 V-Flange Holder Body (upper section reaching gauge line +OAL) ---
  const flangeH = 15.9;
  const flangeY = holderGaugeY - flangeH / 2 - 4;
  const flangeMain = new THREE.Mesh(new THREE.CylinderGeometry(31.75, 31.75, flangeH, 32), darkOxideMat);
  flangeMain.position.y = flangeY;
  flangeMain.castShadow = true;
  grp.add(flangeMain);

  // V-groove ring cut into CAT40 flange
  const vGroove = new THREE.Mesh(new THREE.CylinderGeometry(28.2, 28.2, 4.6, 32), holderSteelMat);
  vGroove.position.y = flangeY;
  grp.add(vGroove);

  // Drive keyway lugs on sides
  for (const sx of [-1, 1]) {
    const lug = new THREE.Mesh(new THREE.BoxGeometry(8, 12, 16), holderSteelMat);
    lug.position.set(sx * 29.5, flangeY, 0);
    grp.add(lug);
  }

  // Taper stub sitting inside spindle nose (+Y above flange)
  const taper = new THREE.Mesh(new THREE.CylinderGeometry(16, 22.2, 24, 28), holderSteelMat);
  taper.position.y = holderGaugeY + 8;
  grp.add(taper);

  const holderNoseBottomY = tool.kind === 'face-mill' ? Math.max(apmx + 12, 28) : Math.max(apmx + 14, 34);
  const colletH = Math.max(14, flangeY - flangeH / 2 - holderNoseBottomY);

  if (tool.kind === 'face-mill') {
    // --- Face Mill Arbor + 5-Insert APKT Shell Cutter ---
    const arbor = new THREE.Mesh(
      new THREE.CylinderGeometry(20, 22, colletH + 4, 24),
      holderSteelMat,
    );
    arbor.position.y = holderNoseBottomY + colletH / 2;
    arbor.castShadow = true;
    grp.add(arbor);

    const bodyH = Math.max(20, apmx + 12);
    const body = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.94, r * 0.96, bodyH, 32), darkOxideMat);
    body.position.y = bodyH / 2 + 1.5;
    body.castShadow = true;
    grp.add(body);

    const collarStep = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.72, r * 0.92, 6, 28), holderSteelMat);
    collarStep.position.y = bodyH + 3.5;
    grp.add(collarStep);

    // Central arbor retention bolt
    const centerBolt = new THREE.Mesh(new THREE.CylinderGeometry(7, 7, 4, 16), holderSteelMat);
    centerBolt.position.y = 2.0;
    grp.add(centerBolt);

    const numInserts = Math.max(3, tool.Z);
    for (let i = 0; i < numInserts; i++) {
      const ang = (i * Math.PI * 2) / numInserts;
      const pocket = new THREE.Group();
      pocket.rotation.y = ang;

      const ins = new THREE.Mesh(new THREE.BoxGeometry(4.2, 8.5, 6.2), insertGoldMat);
      ins.position.set(r - 1.8, 4.2, 0.8);
      ins.rotation.z = -0.18;
      ins.rotation.y = 0.22;
      ins.castShadow = true;
      pocket.add(ins);

      const screw = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 2.2, 8), boltMat);
      screw.rotation.z = Math.PI / 2;
      screw.position.set(r - 0.5, 4.2, 0.8);
      pocket.add(screw);

      // Chip gullet recess behind insert
      const flute = new THREE.Mesh(new THREE.BoxGeometry(7.5, 11, 5.5), boltMat);
      flute.position.set(r - 4.5, 6.5, -4.0);
      pocket.add(flute);

      grp.add(pocket);
    }
  } else {
    // --- ER32 Collet Chuck + Spanner-Notched Nut ---
    const colletBody = new THREE.Mesh(
      new THREE.CylinderGeometry(20, 23, Math.max(8, colletH - 12), 28),
      holderSteelMat,
    );
    colletBody.position.y = holderNoseBottomY + 12 + Math.max(8, colletH - 12) / 2;
    colletBody.castShadow = true;
    grp.add(colletBody);

    const erNut = new THREE.Mesh(new THREE.CylinderGeometry(21, 17, 13, 6), darkOxideMat);
    erNut.position.y = holderNoseBottomY + 6.5;
    erNut.castShadow = true;
    grp.add(erNut);

    // Tapered ER32 collet nose ring
    const colletNose = new THREE.Mesh(
      new THREE.CylinderGeometry(r + 2.2, r + 0.6, 5.5, 20),
      holderSteelMat,
    );
    colletNose.position.y = holderNoseBottomY - 2.0;
    grp.add(colletNose);

    // Smooth ground shank extending from flutes up into ER32 collet
    const shankBottomY = tool.kind === 'ball-endmill' ? Math.max(r, apmx) : apmx;
    const shankH = Math.max(4, holderNoseBottomY - shankBottomY + 2);
    const shank = new THREE.Mesh(
      new THREE.CylinderGeometry(tool.shankDiameterMm / 2, tool.shankDiameterMm / 2, shankH, 24),
      shankCarbideMat,
    );
    shank.position.y = shankBottomY + shankH / 2;
    shank.castShadow = true;
    grp.add(shank);

    if (tool.kind === 'ball-endmill') {
      // Hemispherical ball nose at tip (center at y = r -> lowest point at y = 0!)
      const ball = new THREE.Mesh(new THREE.SphereGeometry(r, 24, 16), coatingMat);
      ball.position.y = r;
      ball.castShadow = true;
      grp.add(ball);

      const coreH = Math.max(6, apmx - r);
      const core = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.72, r * 0.72, coreH, 16), darkOxideMat);
      core.position.y = r + coreH / 2;
      grp.add(core);

      const flutes = Math.max(2, tool.Z);
      for (let f = 0; f < flutes; f++) {
        const phase = (f * Math.PI * 2) / flutes;
        const pts: THREE.Vector3[] = [];
        for (let k = 0; k <= 20; k++) {
          const t = k / 20;
          const y = r * 0.35 + t * (apmx - r * 0.35);
          const ang = phase + t * Math.PI * 1.45;
          const rad = y < r ? Math.sqrt(Math.max(0.1, r * r - (r - y) ** 2)) : r * 0.88;
          pts.push(new THREE.Vector3(Math.cos(ang) * rad, y, Math.sin(ang) * rad));
        }
        const helix = new THREE.Mesh(
          new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, r * 0.24, 6, false),
          coatingMat,
        );
        helix.castShadow = true;
        grp.add(helix);
      }
    } else if (tool.kind === 'drill') {
      // 118° conical point tip (tip strictly at y = 0)
      const halfAngRad = ((tool.pointAngleDeg ?? 118) * Math.PI) / 360;
      const tipH = Math.max(1.8, r / Math.tan(halfAngRad));
      const cone = new THREE.Mesh(new THREE.ConeGeometry(r, tipH, 24), shankCarbideMat);
      cone.rotation.x = Math.PI; // point straight downward (-Y)
      cone.position.y = tipH / 2;
      cone.castShadow = true;
      grp.add(cone);

      const bodyH = Math.max(8, apmx - tipH);
      const web = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.68, r * 0.68, bodyH, 16), darkOxideMat);
      web.position.y = tipH + bodyH / 2;
      grp.add(web);

      // Two-tone helical twist lands
      for (let f = 0; f < 2; f++) {
        const phase = f * Math.PI;
        const pts: THREE.Vector3[] = [];
        const turns = Math.max(1.8, bodyH / (dc * 1.8));
        for (let k = 0; k <= 32; k++) {
          const t = k / 32;
          const y = tipH + t * bodyH;
          const ang = phase + t * Math.PI * 2 * turns;
          pts.push(new THREE.Vector3(Math.cos(ang) * (r * 0.8), y, Math.sin(ang) * (r * 0.8)));
        }
        const land = new THREE.Mesh(
          new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 36, r * 0.29, 7, false),
          shankCarbideMat,
        );
        land.castShadow = true;
        grp.add(land);
      }
    } else {
      // Flat endmill: helical coated flutes + dark core + crisp bottom end-cutting teeth
      const core = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.72, r * 0.72, apmx, 18), darkOxideMat);
      core.position.y = apmx / 2;
      core.castShadow = true;
      grp.add(core);

      const flutes = Math.max(2, tool.Z);
      for (let f = 0; f < flutes; f++) {
        const phase = (f * Math.PI * 2) / flutes;
        const pts: THREE.Vector3[] = [];
        for (let k = 0; k <= 24; k++) {
          const t = k / 24;
          const y = 0.8 + t * (apmx - 0.8);
          const ang = phase + t * Math.PI * 1.35;
          pts.push(new THREE.Vector3(Math.cos(ang) * (r * 0.84), y, Math.sin(ang) * (r * 0.84)));
        }
        const fluteMesh = new THREE.Mesh(
          new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 28, r * (flutes >= 4 ? 0.22 : 0.3), 6, false),
          coatingMat,
        );
        fluteMesh.castShadow = true;
        grp.add(fluteMesh);

        // Radial bottom center-cutting edge bar
        const endEdge = new THREE.Mesh(new THREE.BoxGeometry(r * 0.96, 1.4, r * 0.28), coatingMat);
        endEdge.position.set(Math.cos(phase) * (r * 0.48), 0.7, Math.sin(phase) * (r * 0.48));
        endEdge.rotation.y = -phase;
        grp.add(endEdge);
      }
    }
  }

  return grp;
}
