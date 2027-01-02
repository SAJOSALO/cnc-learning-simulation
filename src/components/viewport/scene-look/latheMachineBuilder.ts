import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { CylinderStockSpec } from '@/data/schemas/stock.schema';
import type { MachineProfile } from '@/data/schemas/machine.schema';
import type { TurretSlot } from '@/data/schemas/tooling.schema';
import {
  BMT_TURRET_SPEC,
  computeLatheMountGeometry,
  computeTurretDrumCenter,
  getCuttingPlaneGroupRotationX,
  isAxialToolRole,
  type LatheMountGeometry,
  type TailstockMode,
} from '@/engine/kinematics/latheRigDimensions';
import { createIndustrialTextureSet } from './industrialTextures';
import { createLatheCabinet } from './latheCabinetBuilder';
import { buildBmtStationAssembly, disposeObjectTree } from './toolMeshBuilder';

export interface LatheMachineRig {
  readonly root: THREE.Group;
  readonly chuckGroup: THREE.Group;
  readonly cuttingPlaneGroup: THREE.Group;
  readonly turretCarriage: THREE.Group;
  readonly turretDrum: THREE.Group;
  readonly toolTipMarker: THREE.Group;
  readonly jaws: readonly THREE.Group[];
  getMountGeometry(): LatheMountGeometry;
  getNozzleTipPositions(): readonly [THREE.Vector3, THREE.Vector3];
  getTrayFloorY(): number;
  updateStockMount(stock: CylinderStockSpec): void;
  updateTurretSide(side: 'rear' | 'front'): void;
  setActiveTool(station: number, slots: readonly TurretSlot[]): void;
  setToolPositionWcs(xRadMm: number, zMm: number, side: 'rear' | 'front'): void;
  setTailstockTarget(engaged: boolean, mode: TailstockMode): void;
  setCabinetVisible(visible: boolean): void;
  setDoorOpen(open: boolean): void;
  setCutawayMode(cutaway: boolean): void;
  setShowToolTipMarker?(visible: boolean): void;
  update(dt: number): void;
  dispose(): void;
}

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
  segments = 8,
): { group: THREE.Group; tip: THREE.Vector3 } {
  const grp = new THREE.Group();
  const blueMat = new THREE.MeshStandardMaterial({ color: '#1d4ed8', roughness: 0.34, metalness: 0.16 });
  const brassMat = new THREE.MeshStandardMaterial({ color: '#c9a24b', roughness: 0.24, metalness: 0.88 });
  const darkMat = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.4, metalness: 0.75 });

  const flange = new THREE.Mesh(new THREE.CylinderGeometry(6.5, 7.5, 6, 16), darkMat);
  flange.rotation.z = Math.PI / 2;
  flange.position.copy(origin).add(new THREE.Vector3(2, 0, 0));
  flange.castShadow = true;
  grp.add(flange);

  const curve = new THREE.QuadraticBezierCurve3(
    origin.clone().add(new THREE.Vector3(4, 0, 0)),
    new THREE.Vector3(
      (origin.x + target.x) * 0.5,
      Math.max(origin.y, target.y) + 14,
      (origin.z + target.z) * 0.5,
    ),
    target,
  );

  for (let i = 0; i < segments; i++) {
    const p0 = curve.getPoint(i / segments);
    const p1 = curve.getPoint((i + 1) / segments);
    const dir = new THREE.Vector3().subVectors(p1, p0);
    const len = dir.length();
    const isTip = i === segments - 1;
    const segGeo = new THREE.CylinderGeometry(isTip ? 2.0 : 3.6, isTip ? 3.5 : 4.4, len * 0.94, 14);
    const segMesh = new THREE.Mesh(segGeo, isTip ? brassMat : blueMat);
    segMesh.position.copy(p0).add(p1).multiplyScalar(0.5);
    segMesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    segMesh.castShadow = true;
    grp.add(segMesh);
  }

  return { group: grp, tip: target.clone() };
}

function buildHollowChuckGeometry(outerR: number, boreR: number, length: number): THREE.BufferGeometry {
  const halfL = length / 2;
  const ch = 3.5;
  const pts = [
    new THREE.Vector2(boreR, -halfL),
    new THREE.Vector2(outerR - ch, -halfL),
    new THREE.Vector2(outerR, -halfL + ch),
    new THREE.Vector2(outerR, halfL - ch),
    new THREE.Vector2(outerR - ch, halfL),
    new THREE.Vector2(boreR + 2.5, halfL),
    new THREE.Vector2(boreR, halfL - 2.5),
    new THREE.Vector2(boreR, -halfL),
  ];
  const geo = new THREE.LatheGeometry(pts, 56);
  geo.rotateZ(-Math.PI / 2);
  return geo;
}

function buildSteppedJawMesh(
  length: number,
  radialDepth: number,
  tangentialW: number,
  jawMat: THREE.Material,
  boltMat: THREE.Material,
): THREE.Group {
  const grp = new THREE.Group();
  const s = new THREE.Shape();
  const step1X = -length * 0.42;
  const step1Y = radialDepth * 0.56;
  const step2X = -length * 0.72;
  const step2Y = radialDepth * 0.82;
  s.moveTo(-length, 0);
  s.lineTo(-1.0, 0);
  s.lineTo(0, 1.2);
  s.lineTo(0, step1Y * 0.85);
  s.lineTo(step1X, step1Y * 0.85);
  s.lineTo(step1X, step2Y * 0.92);
  s.lineTo(step2X, step2Y * 0.92);
  s.lineTo(step2X, radialDepth);
  s.lineTo(-length, radialDepth);
  s.closePath();

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: tangentialW,
    bevelEnabled: true,
    bevelSize: 0.45,
    bevelThickness: 0.45,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -tangentialW / 2);
  const body = new THREE.Mesh(geo, jawMat);
  body.castShadow = true;
  body.receiveShadow = true;
  grp.add(body);

  const bolt = new THREE.Mesh(new THREE.CylinderGeometry(2.8, 2.8, 2.0, 6), boltMat);
  bolt.position.set(-length * 0.56, step1Y * 0.85 + 1.0, 0);
  grp.add(bolt);
  const bolt2 = new THREE.Mesh(new THREE.CylinderGeometry(2.8, 2.8, 2.0, 6), boltMat);
  bolt2.position.set(-length * 0.84, radialDepth + 0.6, 0);
  grp.add(bolt2);

  return grp;
}

/**
 * Rebuilt 35° slant-bed CNC lathe rig matching Reference Photo 1 (interior craft)
 * wrapped in toggleable Reference Photo 2 CNC cabinet (`latheCabinetBuilder`):
 *
 * - Spindle axis strictly along Three.js X axis (+X = +Z_iso).
 * - Turret & slant ways live inside `cuttingPlaneGroup` rotated by pure right-handed
 *   Rx(θ) (det = +1):
 *     - `rear` (default): θ = -55° -> tools arrive from the rear-side at 35° slant!
 *     - `front` (VirtLabs): θ = +90° -> tools arrive horizontally from the front side (+Z).
 * - ALL 12 BMT stations (6 real tools + 6 blank cover plates) mount directly onto the
 *   rotating R=82 mm steel disc with zero overlap with workpiece, chuck, or tailstock.
 * - Heavy speckled matte cast-iron tailstock rides independently on lower-front chrome rails.
 */
export function createLatheMachineRig(
  machine: MachineProfile,
  stock: CylinderStockSpec,
  slots: readonly TurretSlot[],
): LatheMachineRig {
  const root = new THREE.Group();
  root.name = 'lathe-machine-rig';

  const textures = createIndustrialTextureSet();
  const cabinet = createLatheCabinet(textures);
  root.add(cabinet.root);

  const brushedWallMat = new THREE.MeshStandardMaterial({
    color: '#d4dbe3',
    map: textures.brushedStainlessMap,
    roughnessMap: textures.brushedStainlessRoughness,
    bumpMap: textures.brushedStainlessBump,
    bumpScale: 0.25,
    roughness: 0.62,
    metalness: 0.72,
  });
  const castIronTexturedMat = new THREE.MeshStandardMaterial({
    color: '#252b34',
    bumpMap: textures.castIronBump,
    bumpScale: 0.65,
    roughness: 0.72,
    metalness: 0.36,
  });
  const darkSlateMat = new THREE.MeshStandardMaterial({
    color: '#2d3542',
    roughness: 0.42,
    metalness: 0.62,
  });
  const brightSteelMat = new THREE.MeshPhysicalMaterial({
    color: '#e0e7f0',
    roughness: 0.14,
    metalness: 0.96,
    clearcoat: 0.18,
    envMapIntensity: 1.45,
  });
  const chromeMat = new THREE.MeshPhysicalMaterial({
    color: '#eef3f8',
    roughness: 0.08,
    metalness: 0.98,
    clearcoat: 0.24,
    envMapIntensity: 1.55,
  });
  const darkSteelMat = new THREE.MeshPhysicalMaterial({
    color: '#3e4c5e',
    roughness: 0.26,
    metalness: 0.88,
    envMapIntensity: 1.32,
  });
  const accentBlueMat = new THREE.MeshStandardMaterial({
    color: '#2563eb',
    roughness: 0.32,
    metalness: 0.28,
  });

  const accentRedMat = new THREE.MeshStandardMaterial({
    color: '#c81e24',
    roughness: 0.32,
    metalness: 0.24,
  });
  const ledStripMat = new THREE.MeshStandardMaterial({
    color: '#f8fafc',
    emissive: '#f1f5f9',
    emissiveIntensity: 0.95,
    roughness: 0.2,
    metalness: 0.05,
  });

  let mount = computeLatheMountGeometry(machine, stock);
  const TRAY_FLOOR_Y = -124;

  // --- 1. Haas ST-20 Brushed Stainless Interior Machining Chamber ---
  const interiorGroup = new THREE.Group();
  interiorGroup.name = 'lathe-interior-chamber';
  root.add(interiorGroup);

  const wallH = mount.chamberTopY - TRAY_FLOOR_Y; // 424 mm
  const wallDepthZ = 152 - mount.chamberBackZ; // 537 mm

  const backWallMesh = new THREE.Mesh(new THREE.BoxGeometry(1, wallH, 12), brushedWallMat);
  backWallMesh.receiveShadow = true;
  interiorGroup.add(backWallMesh);

  const leftBulkheadMesh = new THREE.Mesh(new THREE.BoxGeometry(14, wallH, wallDepthZ), brushedWallMat);
  leftBulkheadMesh.receiveShadow = true;
  interiorGroup.add(leftBulkheadMesh);

  const rightBulkheadMesh = new THREE.Mesh(new THREE.BoxGeometry(14, wallH, wallDepthZ), brushedWallMat);
  rightBulkheadMesh.receiveShadow = true;
  interiorGroup.add(rightBulkheadMesh);

  // Sloped lower stainless chip chute leading down toward spiral auger & chip tray
  const chuteMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 10, 310), brushedWallMat);
  chuteMesh.rotation.x = 0.24;
  chuteMesh.receiveShadow = true;
  interiorGroup.add(chuteMesh);

  // Lower dark chip pan tray floor at Y = -124
  const trayFloor = new THREE.Mesh(new THREE.BoxGeometry(1, 10, wallDepthZ), darkSlateMat);
  trayFloor.receiveShadow = true;
  interiorGroup.add(trayFloor);

  // Interior warm-white LED worklight bars mounted high on left & rear wall
  const ledBarLeft = new THREE.Mesh(new THREE.BoxGeometry(16, 8, 170), ledStripMat);
  const ledBarBack = new THREE.Mesh(new THREE.BoxGeometry(1, 8, 14), ledStripMat);
  interiorGroup.add(ledBarLeft, ledBarBack);

  // Lower spiral chip auger trough along chip chute floor
  const augerGroup = new THREE.Group();
  augerGroup.name = 'lathe-chip-auger';
  const augerShaft = new THREE.Mesh(new THREE.CylinderGeometry(8, 8, 1, 16), darkSteelMat);
  augerShaft.rotation.z = Math.PI / 2;
  augerGroup.add(augerShaft);
  const augerPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 160; i++) {
    const t = i / 160;
    const x = -260 + t * 520;
    const ang = t * Math.PI * 2 * 16;
    augerPts.push(new THREE.Vector3(x, Math.sin(ang) * 13, Math.cos(ang) * 13));
  }
  const augerHelix = new THREE.Mesh(
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(augerPts), 180, 2.4, 8, false),
    brightSteelMat,
  );
  augerGroup.add(augerHelix);
  interiorGroup.add(augerGroup);

  // Recessed spindle nose collar ring on left bulkhead
  const spindleWallRing = new THREE.Mesh(new THREE.CylinderGeometry(86, 92, 16, 48), darkSteelMat);
  spindleWallRing.rotation.z = Math.PI / 2;
  spindleWallRing.receiveShadow = true;
  interiorGroup.add(spindleWallRing);

  // Grounded structural cast-iron bed monolith supporting rear 35° slant ways down to chip tray floor
  const rearMonolith = new THREE.Mesh(new THREE.BoxGeometry(1, 360, 156), castIronTexturedMat);
  rearMonolith.castShadow = true;
  rearMonolith.receiveShadow = true;
  interiorGroup.add(rearMonolith);

  // Headstock body hidden behind left bulkhead (optional GLB hook)
  const headstockGroup = new THREE.Group();
  headstockGroup.name = 'lathe-headstock';
  root.add(headstockGroup);

  // Telescoping spindle collar bridging left bulkhead -> chuck back flange (zero gap!)
  const spindleBridgeGroup = new THREE.Group();
  root.add(spindleBridgeGroup);

  const spindleCollar = new THREE.Mesh(new THREE.CylinderGeometry(64, 70, 1, 40), darkSteelMat);
  spindleCollar.rotation.z = Math.PI / 2;
  spindleCollar.castShadow = true;
  spindleCollar.receiveShadow = true;
  spindleBridgeGroup.add(spindleCollar);

  const spindleFlange = new THREE.Mesh(new THREE.CylinderGeometry(74, 74, 10, 40), brightSteelMat);
  spindleFlange.rotation.z = Math.PI / 2;
  spindleFlange.castShadow = true;
  spindleBridgeGroup.add(spindleFlange);

  // --- 2. Rotating Hollow 3-Jaw Self-Centering Chuck + Stepped Jaws ---
  const chuckGroup = new THREE.Group();
  chuckGroup.name = 'lathe-chuck';
  root.add(chuckGroup);

  const chuckBodyMesh = new THREE.Mesh(
    buildHollowChuckGeometry(mount.chuckOuterRadiusMm, mount.chuckBoreRadiusMm, mount.chuckBodyLengthMm),
    brightSteelMat,
  );
  chuckBodyMesh.castShadow = true;
  chuckBodyMesh.receiveShadow = true;
  chuckGroup.add(chuckBodyMesh);

  const faceRingGeo = new THREE.RingGeometry(mount.chuckBoreRadiusMm + 2, mount.chuckOuterRadiusMm - 6, 48);
  faceRingGeo.rotateY(Math.PI / 2);
  const faceRing = new THREE.Mesh(faceRingGeo, darkSteelMat);
  faceRing.position.set(mount.chuckBodyLengthMm / 2 + 0.15, 0, 0);
  chuckGroup.add(faceRing);

  for (let i = 0; i < 3; i++) {
    const ang = (i * Math.PI * 2) / 3;
    const slotLen = mount.chuckOuterRadiusMm - mount.chuckBoreRadiusMm - 2;
    const slotMesh = new THREE.Mesh(new THREE.BoxGeometry(1.8, slotLen, 14), castIronTexturedMat);
    const slotR = mount.chuckBoreRadiusMm + slotLen / 2;
    slotMesh.position.set(mount.chuckBodyLengthMm / 2 - 0.1, Math.sin(ang) * slotR, Math.cos(ang) * slotR);
    slotMesh.rotation.x = -ang;
    chuckGroup.add(slotMesh);

    for (const off of [-0.34, 0.34]) {
      const boltAng = ang + off;
      const bR = mount.chuckOuterRadiusMm * 0.72;
      const bolt = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.4, 2.2, 6), castIronTexturedMat);
      bolt.rotation.z = Math.PI / 2;
      bolt.position.set(mount.chuckBodyLengthMm / 2 + 0.4, Math.sin(boltAng) * bR, Math.cos(boltAng) * bR);
      chuckGroup.add(bolt);
    }

    const keyAng = ang + Math.PI / 3;
    const keyMesh = new THREE.Mesh(new THREE.BoxGeometry(8, 8, 5), castIronTexturedMat);
    keyMesh.position.set(
      0,
      Math.sin(keyAng) * (mount.chuckOuterRadiusMm - 1.5),
      Math.cos(keyAng) * (mount.chuckOuterRadiusMm - 1.5),
    );
    keyMesh.rotation.x = -keyAng;
    chuckGroup.add(keyMesh);
  }

  const jaws: THREE.Group[] = [];
  const jawGroup = new THREE.Group();
  chuckGroup.add(jawGroup);

  // --- 3. Parked Left Tool-Setter Probe Arm (bolted flush onto left bulkhead at local X=0) ---
  const probeGroup = new THREE.Group();
  probeGroup.name = 'lathe-tool-setter-probe';
  root.add(probeGroup);

  const probePlate = new THREE.Mesh(new THREE.BoxGeometry(10, 56, 56), darkSteelMat);
  probePlate.position.set(5, -78, 82);
  probePlate.castShadow = true;
  probePlate.receiveShadow = true;
  probeGroup.add(probePlate);

  for (const dy of [-20, 20]) {
    for (const dz of [-20, 20]) {
      const pBolt = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.2, 4, 6), brightSteelMat);
      pBolt.rotation.z = Math.PI / 2;
      pBolt.position.set(11.5, -78 + dy, 82 + dz);
      probeGroup.add(pBolt);
    }
  }

  const probeBaseCyl = new THREE.Mesh(new THREE.CylinderGeometry(20, 22, 46, 20), castIronTexturedMat);
  probeBaseCyl.rotation.z = Math.PI / 2;
  probeBaseCyl.position.set(18, -78, 82);
  probeBaseCyl.castShadow = true;
  probeGroup.add(probeBaseCyl);

  const probeCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(26, -76, 82),
    new THREE.Vector3(20, -32, 92),
    new THREE.Vector3(18, 22, 92),
    new THREE.Vector3(20, 62, 64),
  ]);
  const probeArm = new THREE.Mesh(new THREE.TubeGeometry(probeCurve, 24, 6.2, 12, false), brightSteelMat);
  probeArm.castShadow = true;
  probeGroup.add(probeArm);

  const probeHead = new THREE.Mesh(new THREE.BoxGeometry(20, 20, 20), castIronTexturedMat);
  probeHead.position.set(18, 66, 62);
  probeHead.castShadow = true;
  probeGroup.add(probeHead);

  // --- 4. Articulated Loc-Line Coolant Nozzles (anchored high on left bulkhead) ---
  const nozzleGroup = new THREE.Group();
  root.add(nozzleGroup);
  const nozzleTips: [THREE.Vector3, THREE.Vector3] = [
    new THREE.Vector3(-42, 62, -32),
    new THREE.Vector3(-42, 62, 32),
  ];

  // --- 5. Cutting Plane Group (pure right-handed Rx(θ) det = +1: 35° slant rear / horizontal front) ---
  const cuttingPlaneGroup = new THREE.Group();
  cuttingPlaneGroup.name = 'lathe-cutting-plane';
  root.add(cuttingPlaneGroup);

  const discR = BMT_TURRET_SPEC.discRadiusMm;
  const discW = BMT_TURRET_SPEC.discThicknessMm;
  const gbCenterX = discW / 2 + BMT_TURRET_SPEC.gearboxLengthMm / 2; // 76 mm strictly behind disc

  // Z-axis linear ways & ballscrew (ALWAYS visible in both rear & front modes -> ZERO floating!)
  const slantWaysGroup = new THREE.Group();
  slantWaysGroup.name = 'lathe-slant-ways';
  cuttingPlaneGroup.add(slantWaysGroup);

  const slantBedBacking = new THREE.Mesh(new THREE.BoxGeometry(1, 52, 144), castIronTexturedMat);
  slantBedBacking.receiveShadow = true;
  slantBedBacking.castShadow = true;
  slantWaysGroup.add(slantBedBacking);

  const slantRailA = new THREE.Mesh(new THREE.BoxGeometry(1, 12, 16), chromeMat);
  const slantRailB = new THREE.Mesh(new THREE.BoxGeometry(1, 12, 16), chromeMat);
  const zBallscrew = new THREE.Mesh(new THREE.CylinderGeometry(8.5, 8.5, 1, 20), chromeMat);
  zBallscrew.rotation.z = Math.PI / 2;
  slantWaysGroup.add(slantRailA, slantRailB, zBallscrew);

  // Dynamic telescoping stainless Z-axis way covers flanking the Z-saddle
  const zWayCoverLeft = new THREE.Mesh(new THREE.BoxGeometry(1, 10, 138), brushedWallMat);
  const zWayCoverRight = new THREE.Mesh(new THREE.BoxGeometry(1, 10, 138), brushedWallMat);
  zWayCoverLeft.receiveShadow = true;
  zWayCoverRight.receiveShadow = true;
  slantWaysGroup.add(zWayCoverLeft, zWayCoverRight);

  // Grounded Cast-Iron Z-Axis Saddle + X-Axis Cross-Slide Rails + Ballscrew + Servo Motor
  const zSaddleGroup = new THREE.Group();
  zSaddleGroup.name = 'lathe-z-saddle';
  cuttingPlaneGroup.add(zSaddleGroup);

  const zSaddleBody = new THREE.Mesh(new THREE.BoxGeometry(122, 30, 136), castIronTexturedMat);
  zSaddleBody.position.set(gbCenterX, -10, 0);
  zSaddleBody.castShadow = true;
  zSaddleBody.receiveShadow = true;
  zSaddleGroup.add(zSaddleBody);

  // 4 machined linear bearing trucks clamping onto twin chrome Z-rails
  for (const tx of [gbCenterX - 40, gbCenterX + 40]) {
    for (const tz of [-46, 46]) {
      const truck = new THREE.Mesh(new THREE.BoxGeometry(28, 16, 26), darkSteelMat);
      truck.position.set(tx, 6, tz);
      truck.castShadow = true;
      zSaddleGroup.add(truck);
    }
  }

  // X-axis servo motor perched behind saddle casting
  const xServo = new THREE.Mesh(new THREE.CylinderGeometry(18, 18, 44, 18), darkSlateMat);
  xServo.position.set(gbCenterX, 34, 0);
  xServo.castShadow = true;
  zSaddleGroup.add(xServo);
  const xServoCap = new THREE.Mesh(new THREE.CylinderGeometry(16, 16, 8, 16), accentRedMat);
  xServoCap.position.set(gbCenterX, 58, 0);
  zSaddleGroup.add(xServoCap);

  // Twin vertical/slant chrome X-axis cross-slide rails + central X-ballscrew (dynamically span to gearbox!)
  const xRailA = new THREE.Mesh(new THREE.BoxGeometry(14, 1, 14), chromeMat);
  const xRailB = new THREE.Mesh(new THREE.BoxGeometry(14, 1, 14), chromeMat);
  const xBallscrew = new THREE.Mesh(new THREE.CylinderGeometry(7.5, 7.5, 1, 18), chromeMat);
  xRailA.castShadow = true;
  xRailB.castShadow = true;
  zSaddleGroup.add(xRailA, xRailB, xBallscrew);

  // Telescopic stainless X-way cover spanning cleanly between turret gearbox & Z-saddle
  const xWayCover = new THREE.Mesh(new THREE.BoxGeometry(118, 1, 114), brushedWallMat);
  xWayCover.castShadow = true;
  xWayCover.receiveShadow = true;
  cuttingPlaneGroup.add(xWayCover);

  // Turret Carriage (centered at BMT disc center `computeTurretDrumCenter(xRad, zMm, isAxial)`!)
  const turretCarriage = new THREE.Group();
  turretCarriage.name = 'lathe-turret-carriage';
  cuttingPlaneGroup.add(turretCarriage);

  // Heavy speckled matte cast-iron turret gearbox tucked strictly BEHIND disc rear face (+X_local)
  const gearboxGroup = new THREE.Group();
  gearboxGroup.name = 'bmt-turret-gearbox';
  const gbMain = new THREE.Mesh(
    new THREE.BoxGeometry(BMT_TURRET_SPEC.gearboxLengthMm, 116, 118),
    castIronTexturedMat,
  );
  gbMain.position.set(gbCenterX, 16, 0);
  gbMain.castShadow = true;
  gbMain.receiveShadow = true;
  gearboxGroup.add(gbMain);

  // Heavy X-carriage backing plate & linear bearing clamps gripping twin chrome X-rails
  const xCarriagePlate = new THREE.Mesh(new THREE.BoxGeometry(116, 98, 126), darkSteelMat);
  xCarriagePlate.position.set(gbCenterX, 24, 0);
  xCarriagePlate.castShadow = true;
  xCarriagePlate.receiveShadow = true;
  gearboxGroup.add(xCarriagePlate);

  // Stepped bevel cap on top/back of gearbox with subtle Haas red badge band
  const gbStep = new THREE.Mesh(new THREE.BoxGeometry(72, 36, 98), castIronTexturedMat);
  gbStep.position.set(discW / 2 + 58, 66, 0);
  gbStep.castShadow = true;
  gearboxGroup.add(gbStep);
  const gbStripe = new THREE.Mesh(new THREE.BoxGeometry(74, 6, 100), accentRedMat);
  gbStripe.position.set(discW / 2 + 58, 52, 0);
  gearboxGroup.add(gbStripe);

  // Precision bright steel indexing adapter ring between disc and gearbox
  const adapterRingGeo = new THREE.CylinderGeometry(72, 76, 20, 36);
  adapterRingGeo.rotateZ(Math.PI / 2);
  const adapterRing = new THREE.Mesh(adapterRingGeo, brightSteelMat);
  adapterRing.position.set(discW / 2 + 10, 0, 0);
  adapterRing.castShadow = true;
  gearboxGroup.add(adapterRing);

  // Rear BMT indexer servo drive motor bolted onto the +X face of the gearbox housing
  const gbRearX = discW / 2 + BMT_TURRET_SPEC.gearboxLengthMm;
  const indexerFlangeGeo = new THREE.CylinderGeometry(32, 34, 8, 24);
  indexerFlangeGeo.rotateZ(Math.PI / 2);
  const indexerFlange = new THREE.Mesh(indexerFlangeGeo, darkSteelMat);
  indexerFlange.position.set(gbRearX + 4, 0, 0);
  indexerFlange.castShadow = true;
  gearboxGroup.add(indexerFlange);

  const indexerMotorGeo = new THREE.CylinderGeometry(25, 25, 34, 24);
  indexerMotorGeo.rotateZ(Math.PI / 2);
  const indexerMotor = new THREE.Mesh(indexerMotorGeo, darkSlateMat);
  indexerMotor.position.set(gbRearX + 22, 0, 0);
  indexerMotor.castShadow = true;
  gearboxGroup.add(indexerMotor);

  const indexerCapGeo = new THREE.CylinderGeometry(23, 24, 9, 24);
  indexerCapGeo.rotateZ(Math.PI / 2);
  const indexerCap = new THREE.Mesh(indexerCapGeo, accentRedMat);
  indexerCap.position.set(gbRearX + 41, 0, 0);
  indexerCap.castShadow = true;
  gearboxGroup.add(indexerCap);

  turretCarriage.add(gearboxGroup);

  // Rotating 12-station bright machined steel BMT disc (centered at (0, 0, 0))
  const turretDrum = new THREE.Group();
  turretDrum.name = 'lathe-turret-drum';
  turretCarriage.add(turretDrum);

  const drumBody = new THREE.Mesh(new THREE.CylinderGeometry(discR, discR, discW, 12), brightSteelMat);
  drumBody.rotation.z = Math.PI / 2;
  drumBody.castShadow = true;
  drumBody.receiveShadow = true;
  turretDrum.add(drumBody);

  // Chamfered front face hub & bolt circle
  const drumFrontCap = new THREE.Mesh(new THREE.CylinderGeometry(58, 64, 10, 24), darkSteelMat);
  drumFrontCap.rotation.z = Math.PI / 2;
  drumFrontCap.position.set(-discW / 2 - 4, 0, 0);
  drumFrontCap.castShadow = true;
  turretDrum.add(drumFrontCap);

  const drumCenterHub = new THREE.Mesh(new THREE.CylinderGeometry(20, 24, 14, 16), accentRedMat);
  drumCenterHub.rotation.z = Math.PI / 2;
  drumCenterHub.position.set(-discW / 2 - 6, 0, 0);
  turretDrum.add(drumCenterHub);

  // 12 front perimeter Allen bolts on steel disc
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI * 2) / 12;
    const b = new THREE.Mesh(new THREE.CylinderGeometry(3.0, 3.0, 2.5, 6), castIronTexturedMat);
    b.rotation.z = Math.PI / 2;
    b.position.set(-discW / 2 - 9.2, Math.sin(a) * 44, Math.cos(a) * 44);
    turretDrum.add(b);
  }

  // Group containing ALL 12 mounted BMT stations (6 real tools + 6 blank cover plates)
  const stationsContainer = new THREE.Group();
  stationsContainer.name = 'bmt-12-stations';
  turretDrum.add(stationsContainer);

  // Subtle glowing tip marker dot inside cuttingPlaneGroup at exact WCS tip position
  const toolTipMarker = new THREE.Group();
  const tipDot = new THREE.Mesh(
    new THREE.SphereGeometry(1.0, 16, 16),
    new THREE.MeshBasicMaterial({ color: '#2563eb' }),
  );
  toolTipMarker.add(tipDot);
  cuttingPlaneGroup.add(toolTipMarker);

  // --- 6. Front-Rail Textured Cast-Iron Tailstock (independent of rear slant turret!) ---
  const frontRailBaseGroup = new THREE.Group();
  frontRailBaseGroup.name = 'tailstock-front-rails';
  root.add(frontRailBaseGroup);

  const frontRailBed = new THREE.Mesh(new THREE.BoxGeometry(1, 22, 76), castIronTexturedMat);
  frontRailBed.receiveShadow = true;
  frontRailBaseGroup.add(frontRailBed);

  const tsRailFront = new THREE.Mesh(new THREE.BoxGeometry(1, 9, 11), chromeMat);
  const tsRailBack = new THREE.Mesh(new THREE.BoxGeometry(1, 9, 11), chromeMat);
  tsRailFront.castShadow = true;
  tsRailBack.castShadow = true;
  frontRailBaseGroup.add(tsRailFront, tsRailBack);

  const tailstockGroup = new THREE.Group();
  tailstockGroup.name = 'lathe-tailstock';
  root.add(tailstockGroup);

  // Heavy lower saddle clamping onto both front chrome rails (Z ∈ [+8, +74])
  const tsSaddle = new THREE.Mesh(new THREE.BoxGeometry(102, 22, 72), darkSteelMat);
  tsSaddle.position.set(76, -80, 41);
  tsSaddle.castShadow = true;
  tsSaddle.receiveShadow = true;
  tailstockGroup.add(tsSaddle);

  for (const bx of [44, 108]) {
    for (const bz of [20, 62]) {
      const bolt = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.2, 6, 6), castIronTexturedMat);
      bolt.position.set(bx, -66, bz);
      tailstockGroup.add(bolt);
    }
  }

  // Angled chamfered matte cast-iron tailstock body sweeping back from front rails to spindle axis (Z=0, Y=0)
  const tsSideShape = new THREE.Shape();
  tsSideShape.moveTo(14, -70);
  tsSideShape.lineTo(126, -70);
  tsSideShape.lineTo(126, 22);
  tsSideShape.lineTo(66, 22);
  tsSideShape.lineTo(14, -18);
  tsSideShape.closePath();

  const tsBodyGeo = new THREE.ExtrudeGeometry(tsSideShape, {
    depth: 74,
    bevelEnabled: true,
    bevelSize: 2.5,
    bevelThickness: 2.5,
    bevelSegments: 2,
  });
  tsBodyGeo.translate(0, 0, -10);
  const tsBody = new THREE.Mesh(tsBodyGeo, castIronTexturedMat);
  tsBody.castShadow = true;
  tsBody.receiveShadow = true;
  tailstockGroup.add(tsBody);

  // Symmetric cylindrical cast-iron barrel housing bridging seamlessly into tsBody (eliminates rear sleeve overhang)
  const tsBarrel = new THREE.Mesh(new THREE.CylinderGeometry(31, 31, 94, 28), castIronTexturedMat);
  tsBarrel.rotation.z = Math.PI / 2;
  tsBarrel.position.set(81, 0, 0);
  tsBarrel.castShadow = true;
  tsBarrel.receiveShadow = true;
  tailstockGroup.add(tsBarrel);

  // Coaxial machined steel quill sleeve & 60° live center strictly on (Y=0, Z=0), tip at local X=0
  const tsSleeve = new THREE.Mesh(new THREE.CylinderGeometry(20, 26, 48, 28), brightSteelMat);
  tsSleeve.rotation.z = Math.PI / 2;
  tsSleeve.position.set(52, 0, 0);
  tsSleeve.castShadow = true;
  tailstockGroup.add(tsSleeve);

  const tsQuill = new THREE.Mesh(new THREE.CylinderGeometry(12, 16, 24, 24), chromeMat);
  tsQuill.rotation.z = Math.PI / 2;
  tsQuill.position.set(22, 0, 0);
  tsQuill.castShadow = true;
  tailstockGroup.add(tsQuill);

  const tsPoint = new THREE.Mesh(new THREE.ConeGeometry(10, 16, 24), brightSteelMat);
  tsPoint.rotation.z = Math.PI / 2;
  tsPoint.position.set(8, 0, 0);
  tsPoint.castShadow = true;
  tailstockGroup.add(tsPoint);

  // Handwheel shaft, hub, crossed spokes, and rim anchored into barrel rear face
  const wheelShaft = new THREE.Mesh(new THREE.CylinderGeometry(5.5, 5.5, 14, 14), chromeMat);
  wheelShaft.rotation.z = Math.PI / 2;
  wheelShaft.position.set(129, 0, 0);
  tailstockGroup.add(wheelShaft);

  const wheelHub = new THREE.Mesh(new THREE.CylinderGeometry(8.5, 8.5, 6, 16), darkSteelMat);
  wheelHub.rotation.z = Math.PI / 2;
  wheelHub.position.set(134, 0, 0);
  tailstockGroup.add(wheelHub);

  const spokeV = new THREE.Mesh(new THREE.BoxGeometry(3.2, 38, 4.2), darkSteelMat);
  spokeV.position.set(134, 0, 0);
  const spokeH = new THREE.Mesh(new THREE.BoxGeometry(3.2, 4.2, 38), darkSteelMat);
  spokeH.position.set(134, 0, 0);
  tailstockGroup.add(spokeV, spokeH);

  const wheelRim = new THREE.Mesh(new THREE.TorusGeometry(20, 2.8, 10, 28), darkSteelMat);
  wheelRim.rotation.y = Math.PI / 2;
  wheelRim.position.set(134, 0, 0);
  tailstockGroup.add(wheelRim);

  // --- Dynamic state & update helpers ---
  let currentStation = -1;
  let currentSlotsSignature = '';
  let currentTurretSide: 'rear' | 'front' = machine.turretSide ?? 'rear';
  let currentDrumAngle = 0;
  let targetDrumAngle = 0;
  let currentTailstockX = mount.tailstockRetractedZ;
  let targetTailstockX = mount.tailstockRetractedZ;
  let lastToolXRad = stock.diameter / 2 + 12;
  let lastToolZ = stock.endAllowance + 20;
  let activeToolRole = slots.find((sl) => sl.station === 1)?.role ?? 'external-turning';

  const initialDrum = computeTurretDrumCenter(lastToolXRad, lastToolZ, isAxialToolRole(activeToolRole));
  let curOffsetX = initialDrum.x - lastToolZ;
  let curOffsetY = initialDrum.y - lastToolXRad;
  let targetOffsetX = curOffsetX;
  let targetOffsetY = curOffsetY;

  const rebuildAll12Stations = (turretSlots: readonly TurretSlot[]) => {
    while (stationsContainer.children.length > 0) {
      const ch = stationsContainer.children[0];
      stationsContainer.remove(ch);
      disposeObjectTree(ch);
    }
    for (let st = 1; st <= 12; st++) {
      const slot = turretSlots.find((sl) => sl.station === st);
      const stationNode = new THREE.Group();
      stationNode.name = `bmt-station-${st}`;
      stationNode.rotation.x = ((st - 1) * Math.PI * 2) / 12;
      stationNode.add(buildBmtStationAssembly(slot));
      stationsContainer.add(stationNode);
    }
  };

  const syncCarriageAndWays = () => {
    const minDrumX = mount.headstockFrontZ + BMT_TURRET_SPEC.axialTipAxialOffsetMm + 6;
    const maxDrumX =
      mount.chamberRightZ -
      (BMT_TURRET_SPEC.discThicknessMm / 2 +
        BMT_TURRET_SPEC.gearboxLengthMm +
        BMT_TURRET_SPEC.indexerServoExtensionMm +
        6);
    const minDrumY = BMT_TURRET_SPEC.axialSleeveRadiusMm - 10;
    const maxDrumY = mount.slantRailYLocal - 86;

    const drumX = Math.max(minDrumX, Math.min(maxDrumX, lastToolZ + curOffsetX));
    const drumY = Math.max(minDrumY, Math.min(maxDrumY, lastToolXRad + curOffsetY));
    const slantY = mount.slantRailYLocal;

    turretCarriage.position.set(drumX, drumY, 0);
    zSaddleGroup.position.set(drumX, slantY, 0);
    toolTipMarker.position.set(lastToolZ, lastToolXRad, 0);

    // Dynamic Z-axis telescoping stainless way covers between bulkheads & Z-saddle
    const saddleLeftX = drumX + gbCenterX - 61;
    const saddleRightX = drumX + gbCenterX + 61;
    const leftSpan = Math.max(8, saddleLeftX - mount.headstockFrontZ);
    const rightSpan = Math.max(8, mount.chamberRightZ - saddleRightX);
    zWayCoverLeft.scale.set(leftSpan, 1, 1);
    zWayCoverLeft.position.set(mount.headstockFrontZ + leftSpan / 2, slantY + 4, 0);
    zWayCoverRight.scale.set(rightSpan, 1, 1);
    zWayCoverRight.position.set(saddleRightX + rightSpan / 2, slantY + 4, 0);

    // X-axis rails & ballscrew strictly connecting Z-saddle down to gearbox carriage plate
    const xRailSpan = Math.max(24, slantY - (drumY + 8));
    const xRailCenterY = -xRailSpan / 2;
    xRailA.scale.set(1, xRailSpan, 1);
    xRailA.position.set(gbCenterX, xRailCenterY, -38);
    xRailB.scale.set(1, xRailSpan, 1);
    xRailB.position.set(gbCenterX, xRailCenterY, 38);
    xBallscrew.scale.set(1, xRailSpan, 1);
    xBallscrew.position.set(gbCenterX, xRailCenterY, 0);

    // Telescoping stainless X-way cover spanning cleanly between gearbox top & Z-saddle lip (never inverts!)
    const coverBottomY = drumY + 62;
    const coverTopY = slantY - 18;
    const coverH = Math.max(12, coverTopY - coverBottomY);
    xWayCover.scale.set(1, coverH, 1);
    xWayCover.position.set(drumX + gbCenterX, coverBottomY + coverH / 2, 10);
  };

  const updateStockMount = (s: CylinderStockSpec): void => {
    mount = computeLatheMountGeometry(machine, s);
    cabinet.updateMount(mount);

    const bayW = mount.chamberRightZ - mount.headstockFrontZ;
    const bayCenterX = (mount.chamberRightZ + mount.headstockFrontZ) / 2;
    const curWallH = mount.chamberTopY - TRAY_FLOOR_Y;
    const curWallCenterY = (mount.chamberTopY + TRAY_FLOOR_Y) / 2;
    const curWallCenterZ = (152 + mount.chamberBackZ) / 2;

    // 1. Interior brushed stainless chamber walls, ceiling LEDs, chip chute & spiral auger
    backWallMesh.scale.set(bayW, curWallH / wallH, 1);
    backWallMesh.position.set(bayCenterX, curWallCenterY, mount.chamberBackZ);
    leftBulkheadMesh.position.set(mount.headstockFrontZ - 7, curWallCenterY, curWallCenterZ);
    rightBulkheadMesh.position.set(mount.chamberRightZ + 7, curWallCenterY, curWallCenterZ);
    chuteMesh.scale.set(bayW, 1, 1);
    chuteMesh.position.set(bayCenterX, -106, -138);
    trayFloor.scale.set(bayW + 20, 1, 1);
    trayFloor.position.set(bayCenterX, TRAY_FLOOR_Y - 5, curWallCenterZ);
    spindleWallRing.position.set(mount.headstockFrontZ + 4, 0, 0);

    ledBarLeft.position.set(mount.headstockFrontZ + 12, mount.chamberTopY - 12, -32);
    ledBarBack.scale.set(bayW * 0.72, 1, 1);
    ledBarBack.position.set(bayCenterX, mount.chamberTopY - 12, mount.chamberBackZ + 28);

    augerShaft.scale.set(1, bayW - 24, 1);
    augerHelix.scale.set((bayW - 24) / 520, 1, 1);
    augerGroup.position.set(bayCenterX, TRAY_FLOOR_Y + 16, -58);

    // Grounded structural cast-iron bed monolith supporting rear 35° slant ways inside enlarged chamber
    rearMonolith.scale.set(bayW + 8, 1, 1);
    rearMonolith.position.set(bayCenterX, 54, -330);

    // 2. Telescoping spindle bridge (headstock bulkhead -> chuck back flange, zero gap!)
    const bridgeLen = Math.max(8, mount.spindleBridgeLengthMm + 4);
    spindleCollar.scale.set(1, bridgeLen, 1);
    spindleCollar.position.set((mount.spindleBridgeStartZ + mount.spindleBridgeEndZ) / 2, 0, 0);
    spindleFlange.position.set(mount.chuckBackZ - 3, 0, 0);

    // 3. Rotating hollow 3-jaw chuck & zero-gap stepped jaws
    chuckGroup.position.set((mount.chuckFrontZ + mount.chuckBackZ) / 2, 0, 0);

    jawGroup.traverse((child) => {
      if (child instanceof THREE.Mesh) child.geometry.dispose();
    });
    jawGroup.clear();
    jaws.length = 0;

    const jawLocalFrontX = mount.jawFrontZ - chuckGroup.position.x;
    for (let i = 0; i < 3; i++) {
      const pivot = new THREE.Group();
      pivot.rotation.x = (i * Math.PI * 2) / 3;
      const jawMesh = buildSteppedJawMesh(
        mount.jawLengthMm,
        mount.jawRadialDepthMm,
        mount.jawTangentialWidthMm,
        darkSteelMat,
        brightSteelMat,
      );
      jawMesh.position.set(jawLocalFrontX, mount.jawInnerRadiusMm, 0);
      pivot.add(jawMesh);
      jawGroup.add(pivot);
      jaws.push(pivot);
    }

    // 4. Parked tool-setter probe anchored flush against left bulkhead
    probeGroup.position.set(mount.headstockFrontZ, 0, 0);

    // 5. Rear/Front Z-axis linear ways & ballscrew inside cuttingPlaneGroup
    const slantLen = bayW + 16;
    const slantY = mount.slantRailYLocal;
    slantBedBacking.scale.set(slantLen, 1, 1);
    slantBedBacking.position.set(bayCenterX, slantY + 38, 0);
    slantRailA.scale.set(slantLen, 1, 1);
    slantRailA.position.set(bayCenterX, slantY + 6, -46);
    slantRailB.scale.set(slantLen, 1, 1);
    slantRailB.position.set(bayCenterX, slantY + 6, 46);
    zBallscrew.scale.set(1, slantLen, 1);
    zBallscrew.position.set(bayCenterX, slantY + 6, 0);

    // 6. Front chrome rails supporting independent tailstock
    const tsRailLen = Math.max(260, mount.chamberRightZ - Math.max(-40, mount.exposedMinZ + 40));
    const tsRailCenterX = mount.chamberRightZ - tsRailLen / 2;
    frontRailBed.scale.set(tsRailLen, 1, 1);
    frontRailBed.position.set(tsRailCenterX, -104, 41);
    tsRailFront.scale.set(tsRailLen, 1, 1);
    tsRailFront.position.set(tsRailCenterX, -89, mount.frontRailZPositions[1]);
    tsRailBack.scale.set(tsRailLen, 1, 1);
    tsRailBack.position.set(tsRailCenterX, -89, mount.frontRailZPositions[0]);

    // 7. Re-anchor Loc-Line coolant nozzles on upper-left interior wall
    while (nozzleGroup.children.length > 0) {
      const ch = nozzleGroup.children[0];
      nozzleGroup.remove(ch);
      disposeObjectTree(ch);
    }
    const tipX = Math.max(-55, mount.exposedMinZ * 0.45);
    const n1 = buildSegmentedLocLineNozzle(
      new THREE.Vector3(mount.nozzleAnchorZ, 96, -58),
      new THREE.Vector3(tipX, mount.barRadiusMm + 48, -36),
    );
    const n2 = buildSegmentedLocLineNozzle(
      new THREE.Vector3(mount.nozzleAnchorZ, 96, 42),
      new THREE.Vector3(tipX, mount.barRadiusMm + 48, 28),
    );
    nozzleTips[0].copy(n1.tip);
    nozzleTips[1].copy(n2.tip);
    nozzleGroup.add(n1.group, n2.group);

    // 8. Initialize tailstock position cleanly on front rails
    targetTailstockX = mount.tailstockRetractedZ;
    currentTailstockX = targetTailstockX;
    tailstockGroup.position.set(currentTailstockX, 0, 0);

    syncCarriageAndWays();
  };

  const setActiveTool = (station: number, turretSlots: readonly TurretSlot[]): void => {
    const sig = turretSlots.map((sl) => `${sl.station}:${sl.kind}:${sl.insertId ?? sl.specialToolId ?? ''}`).join('|');
    if (sig !== currentSlotsSignature) {
      currentSlotsSignature = sig;
      rebuildAll12Stations(turretSlots);
    }

    if (station === currentStation) return;
    currentStation = station;

    const slot = turretSlots.find((sl) => sl.station === station);
    activeToolRole = slot?.role ?? 'external-turning';
    const isAxial = isAxialToolRole(activeToolRole);

    targetOffsetX = isAxial ? BMT_TURRET_SPEC.axialTipAxialOffsetMm : BMT_TURRET_SPEC.radialTipAxialOffsetMm;
    targetOffsetY = isAxial ? BMT_TURRET_SPEC.axialSleeveRadiusMm : BMT_TURRET_SPEC.radialTipRadiusMm;

    // Shortest-path angular index for smooth 12-station BMT disc rotation
    const rawTarget = -(((station - 1) * Math.PI * 2) / 12);
    let delta = rawTarget - currentDrumAngle;
    while (delta > Math.PI) delta -= Math.PI * 2;
    while (delta < -Math.PI) delta += Math.PI * 2;
    targetDrumAngle = currentDrumAngle + delta;
  };

  const updateTurretSide = (_side: 'rear' | 'front'): void => {
    currentTurretSide = 'rear';
    cuttingPlaneGroup.rotation.set(getCuttingPlaneGroupRotationX('rear'), 0, 0);
    // Physical Haas ST-20 rig is strictly fixed rear 35° slant-bed inside the enclosure
    slantWaysGroup.visible = true;
    rearMonolith.visible = true;
    syncCarriageAndWays();
  };

  const setToolPositionWcs = (xRadMm: number, zMm: number, _side: 'rear' | 'front'): void => {
    lastToolXRad = xRadMm;
    lastToolZ = zMm;
    if (currentTurretSide !== 'rear') {
      updateTurretSide('rear');
      return;
    }
    syncCarriageAndWays();
  };

  const setTailstockTarget = (engaged: boolean, mode: TailstockMode): void => {
    const shouldEngage = mode === 'engaged' ? true : mode === 'retracted' ? false : engaged;
    targetTailstockX = shouldEngage ? mount.tailstockCenterXEngagedZ : mount.tailstockRetractedZ;
  };

  const update = (dt: number): void => {
    cabinet.update(dt);

    // Smooth shortest-path turret indexing
    const diff = targetDrumAngle - currentDrumAngle;
    if (Math.abs(diff) > 0.001) {
      currentDrumAngle += diff * Math.min(1, dt * 8.5);
      turretDrum.rotation.x = currentDrumAngle;
    }

    // Smooth radial <-> axial turret gauge offset glide
    const dx = targetOffsetX - curOffsetX;
    const dy = targetOffsetY - curOffsetY;
    if (Math.abs(dx) > 0.05 || Math.abs(dy) > 0.05) {
      const k = Math.min(1, dt * 9.0);
      curOffsetX += dx * k;
      curOffsetY += dy * k;
      syncCarriageAndWays();
    }

    // Smooth tailstock slide along front rails
    const tsDiff = targetTailstockX - currentTailstockX;
    if (Math.abs(tsDiff) > 0.05) {
      currentTailstockX += tsDiff * Math.min(1, dt * 6.0);
      tailstockGroup.position.x = currentTailstockX;
    }
  };

  updateStockMount(stock);
  updateTurretSide(machine.turretSide ?? 'rear');
  setActiveTool(1, slots);

  if (machine.optionalGlbUrl) {
    void loadOptionalMachineGlb(machine.optionalGlbUrl, headstockGroup);
  }

  return {
    root,
    chuckGroup,
    cuttingPlaneGroup,
    turretCarriage,
    turretDrum,
    toolTipMarker,
    jaws,
    getMountGeometry: () => mount,
    getNozzleTipPositions: () => nozzleTips,
    getTrayFloorY: () => TRAY_FLOOR_Y,
    updateStockMount,
    updateTurretSide,
    setActiveTool,
    setToolPositionWcs,
    setTailstockTarget,
    setCabinetVisible: (v) => cabinet.setCabinetVisible(v),
    setDoorOpen: (open) => cabinet.setDoorOpen(open),
    setCutawayMode: (cutaway) => cabinet.setCutawayMode(cutaway),
    setShowToolTipMarker: (visible) => {
      toolTipMarker.visible = visible;
    },
    update,
    dispose() {
      cabinet.dispose();
      const disposeGeos = (grp: THREE.Object3D) => {
        const geos = new Set<THREE.BufferGeometry>();
        grp.traverse((child) => {
          if (child instanceof THREE.Mesh || child instanceof THREE.Line) {
            if (!geos.has(child.geometry)) {
              geos.add(child.geometry);
              child.geometry.dispose();
            }
          }
        });
      };
      disposeGeos(interiorGroup);
      disposeGeos(headstockGroup);
      disposeGeos(spindleBridgeGroup);
      disposeGeos(chuckGroup);
      disposeGeos(probeGroup);
      disposeObjectTree(nozzleGroup);
      disposeGeos(frontRailBaseGroup);
      disposeGeos(tailstockGroup);
      disposeObjectTree(stationsContainer);
      disposeGeos(cuttingPlaneGroup);
      brushedWallMat.dispose();
      castIronTexturedMat.dispose();
      darkSlateMat.dispose();
      brightSteelMat.dispose();
      chromeMat.dispose();
      darkSteelMat.dispose();
      accentBlueMat.dispose();
      accentRedMat.dispose();
      ledStripMat.dispose();
      textures.dispose();
    },
  };
}
