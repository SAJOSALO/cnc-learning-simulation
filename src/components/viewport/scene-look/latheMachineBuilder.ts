import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { CylinderStockSpec } from '@/data/schemas/stock.schema';
import type { MachineProfile } from '@/data/schemas/machine.schema';
import type { TurretSlot } from '@/data/schemas/tooling.schema';
import {
  resolveHolderById,
  resolveInsertById,
  resolveSpecialToolById,
} from '@/data/tools/seedTools';
import { buildLatheToolGeometry2D, parseIso1832, parseIso5608 } from '@/engine/tool-geometry';

export interface LatheMachineRig {
  readonly root: THREE.Group;
  readonly chuckGroup: THREE.Group;
  readonly turretCarriage: THREE.Group;
  readonly turretDrum: THREE.Group;
  readonly coolantJetGroup: THREE.Group;
  readonly toolTipMarker: THREE.Group;
  readonly jaws: readonly THREE.Mesh[];
  updateStockMount(stock: CylinderStockSpec): void;
  updateTurretSide(side: 'rear' | 'front'): void;
  setActiveTool(station: number, slots: readonly TurretSlot[]): void;
  setToolPositionWcs(xRadMm: number, zMm: number, side: 'rear' | 'front'): void;
  setCoolant(enabled: boolean): void;
  dispose(): void;
}

/**
 * Attempts to load an optional lightweight static .glb enclosure from public/models/.
 * Falls back silently to the parametric CAD machine housing when absent.
 */
export async function loadOptionalMachineGlb(
  url: string,
  targetGroup: THREE.Group,
): Promise<boolean> {
  try {
    const res = await fetch(url, { method: 'HEAD' });
    if (!res.ok) return false;
    const loader = new GLTFLoader();
    const gltf = await loader.loadAsync(url);
    targetGroup.add(gltf.scene);
    return true;
  } catch {
    return false;
  }
}

function buildSegmentedLocLineNozzle(
  origin: THREE.Vector3,
  target: THREE.Vector3,
  segments = 7,
): THREE.Group {
  const grp = new THREE.Group();
  const blueMat = new THREE.MeshStandardMaterial({
    color: '#1d4ed8',
    roughness: 0.35,
    metalness: 0.15,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: '#c9a24b',
    roughness: 0.25,
    metalness: 0.85,
  });

  const curve = new THREE.QuadraticBezierCurve3(
    origin,
    new THREE.Vector3((origin.x + target.x) * 0.5, Math.max(origin.y, target.y) + 22, (origin.z + target.z) * 0.5),
    target,
  );

  for (let i = 0; i < segments; i++) {
    const t0 = i / segments;
    const t1 = (i + 1) / segments;
    const p0 = curve.getPoint(t0);
    const p1 = curve.getPoint(t1);
    const dir = new THREE.Vector3().subVectors(p1, p0);
    const len = dir.length();
    const isTip = i === segments - 1;
    const rTop = isTip ? 2.1 : 4.2;
    const rBot = isTip ? 3.8 : 4.8;
    const segGeo = new THREE.CylinderGeometry(rTop, rBot, len * 0.92, 16);
    const segMesh = new THREE.Mesh(segGeo, isTip ? brassMat : blueMat);
    segMesh.position.copy(p0).add(p1).multiplyScalar(0.5);
    segMesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    segMesh.castShadow = true;
    grp.add(segMesh);
  }

  return grp;
}

function buildParametricToolMesh(slot: TurretSlot | undefined): THREE.Group {
  const g = new THREE.Group();
  const shankMat = new THREE.MeshStandardMaterial({
    color: '#2b3441',
    roughness: 0.42,
    metalness: 0.78,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: '#d4a94b',
    roughness: 0.22,
    metalness: 0.9,
  });
  const clampMat = new THREE.MeshStandardMaterial({
    color: '#64748b',
    roughness: 0.3,
    metalness: 0.85,
  });

  if (!slot || slot.kind === 'iso-assembly') {
    const insSpec = resolveInsertById(slot?.insertId) ?? resolveInsertById('ins-cnmg-120408')!;
    const hldSpec = resolveHolderById(slot?.holderId) ?? resolveHolderById('hld-pclnr-2525m-12')!;
    const ins = parseIso1832(insSpec.isoCode);
    const hld = parseIso5608(hldSpec.isoCode);
    const geom2d = buildLatheToolGeometry2D(ins, hld);

    accentMat.color.set(insSpec.coatingColorHex);

    if (hld.isInternal) {
      // Internal boring bar extending along +Z (Three.js +X)
      const barGeo = new THREE.CylinderGeometry(hld.HF * 0.45, hld.HF * 0.45, 78, 20);
      barGeo.rotateZ(Math.PI / 2);
      const bar = new THREE.Mesh(barGeo, shankMat);
      bar.position.set(42, -hld.HF * 0.35, 0);
      bar.castShadow = true;
      g.add(bar);

      const insShape = new THREE.Shape();
      insShape.moveTo(0, 0);
      insShape.lineTo(8, 2.2);
      insShape.lineTo(10, -4.5);
      insShape.lineTo(2.5, -5.5);
      insShape.closePath();
      const insGeo = new THREE.ExtrudeGeometry(insShape, { depth: Math.max(2.5, ins.S), bevelEnabled: true, bevelSize: 0.15, bevelThickness: 0.15, bevelSegments: 1 });
      insGeo.translate(0, 0, -ins.S * 0.5);
      const insMesh = new THREE.Mesh(insGeo, accentMat);
      insMesh.castShadow = true;
      g.add(insMesh);
      return g;
    }

    // External insert from exact 2D polygon shared with headless collision math!
    const insShape = new THREE.Shape();
    geom2d.cuttingZone.forEach((pt, idx) => {
      if (idx === 0) insShape.moveTo(pt.x, pt.y);
      else insShape.lineTo(pt.x, pt.y);
    });
    insShape.closePath();

    const insGeo = new THREE.ExtrudeGeometry(insShape, {
      depth: Math.max(3.2, ins.S),
      bevelEnabled: true,
      bevelSize: 0.18,
      bevelThickness: 0.18,
      bevelSegments: 2,
    });
    insGeo.translate(0, 0, -ins.S * 0.5);
    const insMesh = new THREE.Mesh(insGeo, accentMat);
    insMesh.castShadow = true;
    g.add(insMesh);

    // Center clamp pin/screw visual
    const pin = new THREE.Mesh(new THREE.CylinderGeometry(1.8, 1.8, ins.S + 1.2, 12), clampMat);
    pin.rotation.x = Math.PI / 2;
    pin.position.set(geom2d.cuttingZone[2].x * 0.5, geom2d.cuttingZone[2].y * 0.5, 0);
    g.add(pin);

    // Holder shank from exact nonCuttingBody polygon
    const shankShape = new THREE.Shape();
    geom2d.nonCuttingBody.forEach((pt, idx) => {
      if (idx === 0) shankShape.moveTo(pt.x, pt.y);
      else shankShape.lineTo(pt.x, pt.y);
    });
    shankShape.closePath();
    const shankGeo = new THREE.ExtrudeGeometry(shankShape, {
      depth: hld.HF * 0.72,
      bevelEnabled: true,
      bevelSize: 0.6,
      bevelThickness: 0.6,
      bevelSegments: 2,
    });
    shankGeo.translate(0, 0, -hld.HF * 0.36);
    const shankMesh = new THREE.Mesh(shankGeo, shankMat);
    shankMesh.castShadow = true;
    shankMesh.receiveShadow = true;
    g.add(shankMesh);
    return g;
  }

  // Special tool (grooving, threading, drilling)
  const spc = resolveSpecialToolById(slot.specialToolId);
  if (spc?.role === 'drilling') {
    const r = (spc.DC ?? 14) / 2;
    const drillMat = new THREE.MeshStandardMaterial({ color: '#6b7280', roughness: 0.28, metalness: 0.9 });
    // Conical tip at origin pointing toward -X (Three.js -X = ISO -Z)
    const tip = new THREE.Mesh(new THREE.ConeGeometry(r, r * 0.62, 24), drillMat);
    tip.rotation.z = Math.PI / 2;
    tip.position.set(r * 0.31, 0, 0);
    tip.castShadow = true;
    g.add(tip);

    const body = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 72, 24), drillMat);
    body.rotation.z = Math.PI / 2;
    body.position.set(r * 0.62 + 36, 0, 0);
    body.castShadow = true;
    g.add(body);

    const collet = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.65, r * 1.5, 22, 20), shankMat);
    collet.rotation.z = Math.PI / 2;
    collet.position.set(82, 0, 0);
    g.add(collet);
    return g;
  }

  if (spc?.role === 'grooving') {
    const w = spc.bladeWidthMm ?? 3.0;
    const tip = new THREE.Mesh(new THREE.BoxGeometry(w, 18, 4.5), accentMat);
    tip.position.set(w * 0.5, 9, 0);
    tip.castShadow = true;
    g.add(tip);
    const body = new THREE.Mesh(new THREE.BoxGeometry(20, 74, 16), shankMat);
    body.position.set(w * 0.5 + 8.5, 52, 0);
    body.castShadow = true;
    g.add(body);
    return g;
  }

  // Threading 60° tool
  const tri = new THREE.Shape();
  tri.moveTo(0, 0);
  tri.lineTo(-4.5, 9);
  tri.lineTo(4.5, 9);
  tri.closePath();
  const triGeo = new THREE.ExtrudeGeometry(tri, { depth: 3.8, bevelEnabled: false });
  triGeo.translate(0, 0, -1.9);
  const triMesh = new THREE.Mesh(triGeo, accentMat);
  triMesh.castShadow = true;
  g.add(triMesh);
  const body = new THREE.Mesh(new THREE.BoxGeometry(18, 72, 16), shankMat);
  body.position.set(4, 45, 0);
  body.castShadow = true;
  g.add(body);
  return g;
}

/**
 * Builds a clean, studio-CAD parametric CNC slant-bed lathe rig in Three.js coordinates:
 * - Lathe `rear` ISO->Three: (x_iso, y_iso, z_iso) -> (z_iso, x_iso, y_iso)
 *   Spindle axis lies along Three.js X axis!
 *   Positive Z_iso (toward tailstock) = Three.js +X.
 *   Positive X_iso (toward rear turret) = Three.js +Y.
 */
export function createLatheMachineRig(
  machine: MachineProfile,
  stock: CylinderStockSpec,
  slots: readonly TurretSlot[],
): LatheMachineRig {
  const root = new THREE.Group();
  root.name = 'lathe-machine-rig';

  const bodyPaintMat = new THREE.MeshStandardMaterial({
    color: '#e8edf3',
    roughness: 0.45,
    metalness: 0.18,
  });
  const slateTrimMat = new THREE.MeshStandardMaterial({
    color: '#334155',
    roughness: 0.38,
    metalness: 0.55,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    color: '#cbd5e1',
    roughness: 0.24,
    metalness: 0.9,
  });
  const darkSteelMat = new THREE.MeshStandardMaterial({
    color: '#475569',
    roughness: 0.32,
    metalness: 0.85,
  });

  // 1. Slant bed & linear guideways (underneath the spindle axis)
  const bed = new THREE.Mesh(new THREE.BoxGeometry(420, 42, 180), slateTrimMat);
  bed.position.set(20, -112, -26);
  bed.receiveShadow = true;
  root.add(bed);

  const railGeo = new THREE.BoxGeometry(340, 8, 12);
  const rail1 = new THREE.Mesh(railGeo, steelMat);
  rail1.position.set(40, -88, -58);
  const rail2 = new THREE.Mesh(railGeo, steelMat);
  rail2.position.set(40, -88, 6);
  root.add(rail1, rail2);

  // 2. Headstock housing (left side, Three.js -X)
  const headstockGroup = new THREE.Group();
  const housing = new THREE.Mesh(new THREE.BoxGeometry(118, 178, 176), bodyPaintMat);
  housing.position.set(-205, -2, -16);
  housing.receiveShadow = true;
  housing.castShadow = true;
  headstockGroup.add(housing);

  const collar = new THREE.Mesh(new THREE.CylinderGeometry(72, 76, 18, 40), slateTrimMat);
  collar.rotation.z = Math.PI / 2;
  collar.position.set(-140, 0, 0);
  headstockGroup.add(collar);
  root.add(headstockGroup);

  // Accent blue trim strip matching studio CAD reference
  const trimStrip = new THREE.Mesh(
    new THREE.BoxGeometry(118, 8, 178),
    new THREE.MeshStandardMaterial({ color: '#2563eb', roughness: 0.35, metalness: 0.25 }),
  );
  trimStrip.position.set(-205, 86, -16);
  root.add(trimStrip);

  // 3. Rotating 3-jaw self-centering chuck
  const chuckGroup = new THREE.Group();
  chuckGroup.name = 'lathe-chuck';
  const chuckR = (machine.chuckOuterDiameterMm ?? 160) / 2;
  const chuckLen = machine.chuckBodyLengthMm ?? 62;
  const chuckBody = new THREE.Mesh(new THREE.CylinderGeometry(chuckR, chuckR, chuckLen, 48), steelMat);
  chuckBody.rotation.z = Math.PI / 2;
  chuckBody.castShadow = true;
  chuckBody.receiveShadow = true;
  chuckGroup.add(chuckBody);

  // Center chuck backplate step
  const chuckRing = new THREE.Mesh(new THREE.CylinderGeometry(chuckR * 0.72, chuckR * 0.72, chuckLen + 4, 32), darkSteelMat);
  chuckRing.rotation.z = Math.PI / 2;
  chuckGroup.add(chuckRing);

  // 3 jaws
  const jaws: THREE.Mesh[] = [];
  for (let i = 0; i < 3; i++) {
    const jawGeo = new THREE.BoxGeometry(28, 30, 18);
    const jaw = new THREE.Mesh(jawGeo, darkSteelMat);
    jaw.castShadow = true;
    jaw.receiveShadow = true;
    chuckGroup.add(jaw);
    jaws.push(jaw);
  }
  root.add(chuckGroup);

  // 4. Coolant nozzles (Loc-Line articulated blue + brass tips)
  const nozzle1 = buildSegmentedLocLineNozzle(new THREE.Vector3(-126, 72, -62), new THREE.Vector3(-12, 48, -28));
  const nozzle2 = buildSegmentedLocLineNozzle(new THREE.Vector3(-126, 72, 62), new THREE.Vector3(-12, 48, 28));
  root.add(nozzle1, nozzle2);

  // Translucent coolant jet streams (visible only on M8)
  const coolantJetGroup = new THREE.Group();
  const jetMat = new THREE.MeshBasicMaterial({
    color: '#60a5fa',
    transparent: true,
    opacity: 0.38,
    depthWrite: false,
  });
  const jet1 = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 2.2, 42, 10), jetMat);
  jet1.position.set(-2, 31, -18);
  jet1.rotation.set(0.45, 0, -0.35);
  const jet2 = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 2.2, 42, 10), jetMat);
  jet2.position.set(-2, 31, 18);
  jet2.rotation.set(-0.45, 0, -0.35);
  coolantJetGroup.add(jet1, jet2);
  coolantJetGroup.visible = false;
  root.add(coolantJetGroup);

  // 5. Turret carriage + 12-station drum
  const turretCarriage = new THREE.Group();
  turretCarriage.name = 'lathe-turret-carriage';

  const turretDrum = new THREE.Group();
  const drumMesh = new THREE.Mesh(new THREE.CylinderGeometry(58, 58, 34, 12), slateTrimMat);
  drumMesh.rotation.z = Math.PI / 2;
  drumMesh.position.set(16, 86, 0);
  drumMesh.castShadow = true;
  turretDrum.add(drumMesh);

  // Decorative bolt face ring on turret
  const turretCap = new THREE.Mesh(new THREE.CylinderGeometry(42, 42, 36, 24), steelMat);
  turretCap.rotation.z = Math.PI / 2;
  turretCap.position.set(16, 86, 0);
  turretDrum.add(turretCap);

  // Active tool mounted relative to tip (0,0,0) inside turretCarriage!
  const toolContainer = new THREE.Group();
  toolContainer.name = 'active-tool-holder';
  turretCarriage.add(toolContainer);
  turretCarriage.add(turretDrum);

  // Subtle glowing tip sphere indicator (TCS point)
  const toolTipMarker = new THREE.Group();
  const tipDot = new THREE.Mesh(
    new THREE.SphereGeometry(1.1, 16, 16),
    new THREE.MeshBasicMaterial({ color: '#2563eb' }),
  );
  toolTipMarker.add(tipDot);
  turretCarriage.add(toolTipMarker);

  root.add(turretCarriage);

  const updateStockMount = (s: CylinderStockSpec): void => {
    const exposedMinZ = -(s.length - s.endAllowance) + s.clampedLength;
    // Chuck front face aligns right at exposedMinZ
    chuckGroup.position.set(exposedMinZ - chuckLen / 2 - 14, 0, 0);
    const barR = s.diameter / 2;
    jaws.forEach((jaw, idx) => {
      const ang = (idx * Math.PI * 2) / 3;
      const radialCenter = barR + 15;
      jaw.position.set(chuckLen / 2 + 10, Math.sin(ang) * radialCenter, Math.cos(ang) * radialCenter);
      jaw.rotation.x = -ang;
    });
  };

  let currentStation = -1;
  const setActiveTool = (station: number, turretSlots: readonly TurretSlot[]): void => {
    if (station === currentStation && toolContainer.children.length > 0) return;
    currentStation = station;
    while (toolContainer.children.length > 0) {
      const child = toolContainer.children[0];
      toolContainer.remove(child);
    }
    const slot = turretSlots.find((sl) => sl.station === station);
    toolContainer.add(buildParametricToolMesh(slot));
  };

  const updateTurretSide = (side: 'rear' | 'front'): void => {
    if (side === 'front') {
      turretCarriage.scale.set(1, -1, -1);
    } else {
      turretCarriage.scale.set(1, 1, 1);
    }
  };

  const setToolPositionWcs = (xRadMm: number, zMm: number, side: 'rear' | 'front'): void => {
    if (side === 'front') {
      turretCarriage.position.set(zMm, -xRadMm, 0);
    } else {
      turretCarriage.position.set(zMm, xRadMm, 0);
    }
  };

  const setCoolant = (enabled: boolean): void => {
    coolantJetGroup.visible = enabled;
  };

  updateStockMount(stock);
  updateTurretSide(machine.turretSide ?? 'rear');
  setActiveTool(1, slots);

  // Attempt optional GLB enclosure load in background
  if (machine.optionalGlbUrl) {
    void loadOptionalMachineGlb(machine.optionalGlbUrl, headstockGroup);
  }

  return {
    root,
    chuckGroup,
    turretCarriage,
    turretDrum,
    coolantJetGroup,
    toolTipMarker,
    jaws,
    updateStockMount,
    updateTurretSide,
    setActiveTool,
    setToolPositionWcs,
    setCoolant,
    dispose() {
      root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material.dispose();
        }
      });
    },
  };
}
