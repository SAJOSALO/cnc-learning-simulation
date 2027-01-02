import * as THREE from 'three';
import type { MachineProfile } from '@/data/schemas/machine.schema';
import type { BlockStockSpec } from '@/data/schemas/stock.schema';
import type { MillToolSpec } from '@/data/schemas/tooling.schema';
import { DEFAULT_MILL_TOOLS, resolveMillToolByStation } from '@/data/tools/millSeedTools';
import {
  computeTcpWorldPointThree,
  computeWcsAbovePivotMm,
  MILL_5X_RIG_SPEC,
} from '@/engine/kinematics/mill5xRigDimensions';
import { createIndustrialTextureSet } from './industrialTextures';
import { buildCat40ToolAssembly } from './millToolMeshBuilder';
import { disposeObjectTree } from './toolMeshBuilder';

export interface Mill5xMachineRig {
  readonly root: THREE.Group;
  readonly workpieceMountGroup: THREE.Group;
  readonly spindleRotor: THREE.Group;
  getNozzleTipPositions(): readonly [THREE.Vector3, THREE.Vector3];
  getTrayFloorY(): number;
  getTipWorldPosition(): THREE.Vector3;
  updateStockMount(stock: BlockStockSpec): void;
  setActiveTool(station: number, tools?: readonly MillToolSpec[]): void;
  setPoseWcs(xMm: number, yMm: number, zMm: number, aRad: number, cRad: number): void;
  setCabinetVisible(visible: boolean): void;
  setDoorOpen(open: boolean): void;
  setCutawayMode(cutaway: boolean): void;
  setHeadVisibleForTopView(visible: boolean): void;
  update(dt: number): void;
  dispose(): void;
}

function createUmc750LcdTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 768;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.save();
    ctx.scale(2, 2);
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, 512, 384);
    ctx.fillStyle = '#c81e24';
    ctx.fillRect(0, 0, 512, 42);
    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 22px monospace';
    ctx.fillText('UMC-750 · 5 EJES A/C · G43.4', 14, 28);

    ctx.fillStyle = '#1e293b';
    ctx.fillRect(16, 56, 480, 200);
    ctx.font = '700 28px monospace';
    ctx.fillStyle = '#f87171'; ctx.fillText('X    0.000', 34, 98);
    ctx.fillStyle = '#4ade80'; ctx.fillText('Y    0.000', 34, 134);
    ctx.fillStyle = '#60a5fa'; ctx.fillText('Z   48.000', 34, 170);
    ctx.fillStyle = '#fbbf24'; ctx.fillText('A    0.0°   C   0.0°', 34, 224);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '600 18px monospace';
    ctx.fillText('TRUNNION A/C · TCPC · 12K RPM', 20, 294);
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText('HAAS NGC · MPG · JOG', 20, 338);
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 4;
    ctx.strokeRect(4, 4, 504, 376);
    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

function buildBaseAugerMesh(length: number, brightMat: THREE.Material, darkMat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(6, 6, length, 16), darkMat);
  shaft.rotation.x = Math.PI / 2;
  g.add(shaft);
  const pts: THREE.Vector3[] = [];
  const half = length / 2;
  for (let i = 0; i <= 120; i++) {
    const t = i / 120;
    const z = -half + t * length;
    const ang = t * Math.PI * 2 * 14;
    pts.push(new THREE.Vector3(Math.cos(ang) * 10, Math.sin(ang) * 10, z));
  }
  const helix = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 140, 2.0, 8, false), brightMat);
  g.add(helix);
  return g;
}

/**
 * Grounded Haas UMC-750 5-Axis A/C Trunnion Machining Center rig:
 * - Exact G43.4 spindle-nose gauge-plane contract: zRamGroup local y = 0 is the spindle nose;
 *   spindleRotor sits at y = -activeToolOal; zRamGroup tracks tcp.y + activeToolOal so the CAT40
 *   V-flange is 0.000 mm flush at ALL poses and the 380 mm tall Z-ram stays deeply inside xCarriage.
 * - Grounded SMTC L-bracket + gusset + vertical stanchion + Haas double-arm swing arm + 20 CAT40 stubs.
 * - Gleaming ground steel Ø210 mm C-platter with precision pilot bore ring, T-slots & vise toe clamps.
 */
export function createMill5xMachineRig(
  _machine: MachineProfile,
  stock: BlockStockSpec,
  tools: readonly MillToolSpec[] = DEFAULT_MILL_TOOLS,
): Mill5xMachineRig {
  const root = new THREE.Group();
  root.name = 'haas-umc750-machine-rig';

  const textures = createIndustrialTextureSet();
  const lcdTex = createUmc750LcdTexture();
  const spec = MILL_5X_RIG_SPEC;

  const offWhiteMat = new THREE.MeshStandardMaterial({ color: '#e6e8ec', roughness: 0.4, metalness: 0.08 });
  const charcoalMat = new THREE.MeshStandardMaterial({ color: '#242a33', roughness: 0.58, metalness: 0.28 });
  const haasRedMat = new THREE.MeshStandardMaterial({ color: '#c81e24', roughness: 0.3, metalness: 0.25 });
  const brushedMat = new THREE.MeshStandardMaterial({
    color: '#d4dbe3',
    map: textures.brushedStainlessMap,
    roughnessMap: textures.brushedStainlessRoughness,
    bumpMap: textures.brushedStainlessBump,
    bumpScale: 0.2,
    roughness: 0.48,
    metalness: 0.78,
  });
  const castIronMat = new THREE.MeshStandardMaterial({
    color: '#1f252e',
    bumpMap: textures.castIronBump,
    bumpScale: 0.58,
    roughness: 0.68,
    metalness: 0.38,
  });
  const steelMat = new THREE.MeshPhysicalMaterial({
    color: '#dae2ec',
    roughness: 0.14,
    metalness: 0.96,
    clearcoat: 0.16,
    envMapIntensity: 1.45,
  });
  const chromeMat = new THREE.MeshPhysicalMaterial({
    color: '#eef3f8',
    roughness: 0.08,
    metalness: 0.98,
    clearcoat: 0.22,
    envMapIntensity: 1.55,
  });
  const darkSteelMat = new THREE.MeshPhysicalMaterial({
    color: '#3e4c5e',
    roughness: 0.28,
    metalness: 0.88,
    envMapIntensity: 1.3,
  });
  const blueLocLineMat = new THREE.MeshStandardMaterial({ color: '#1d4ed8', roughness: 0.3, metalness: 0.18 });
  const brassMat = new THREE.MeshPhysicalMaterial({ color: '#d4a644', roughness: 0.18, metalness: 0.92, envMapIntensity: 1.45 });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: '#dbeafe',
    transparent: true,
    opacity: 0.18,
    roughness: 0.06,
    metalness: 0.05,
    depthWrite: false,
  });
  const ledMat = new THREE.MeshStandardMaterial({
    color: '#f8fafc',
    emissive: '#ffffff',
    emissiveIntensity: 1.1,
    roughness: 0.18,
  });

  // --- 1. Grounded Cast-Iron Base, Chip Pan, Dual Augers & Twin Cycloidal Trunnion Towers ---
  const baseGroup = new THREE.Group();
  baseGroup.name = 'umc750-base-and-towers';
  root.add(baseGroup);

  const baseFoot = new THREE.Mesh(new THREE.BoxGeometry(640, 138, 500), castIronMat);
  baseFoot.position.set(0, -293, -30);
  baseFoot.receiveShadow = true;
  baseFoot.castShadow = true;
  baseGroup.add(baseFoot);

  const chipPan = new THREE.Mesh(new THREE.BoxGeometry(716, 12, 576), darkSteelMat);
  chipPan.position.set(0, spec.chamberBottomY, -20);
  chipPan.receiveShadow = true;
  baseGroup.add(chipPan);

  for (const ax of [-258, 258]) {
    const auger = buildBaseAugerMesh(480, steelMat, darkSteelMat);
    auger.position.set(ax, spec.chamberBottomY + 18, -10);
    baseGroup.add(auger);
  }

  for (const sx of [-1, 1]) {
    const tower = new THREE.Mesh(new THREE.BoxGeometry(66, 204, 152), castIronMat);
    tower.position.set(sx * spec.trunnionSpanHalfX, -124, 0);
    tower.castShadow = true;
    tower.receiveShadow = true;
    baseGroup.add(tower);

    const driveHousing = new THREE.Mesh(new THREE.CylinderGeometry(52, 56, 44, 40), darkSteelMat);
    driveHousing.rotation.z = Math.PI / 2;
    driveHousing.position.set(sx * (spec.trunnionSpanHalfX - 36), spec.pivotWorldY, 0);
    driveHousing.castShadow = true;
    baseGroup.add(driveHousing);

    const faceplate = new THREE.Mesh(new THREE.CylinderGeometry(46, 46, 6, 36), steelMat);
    faceplate.rotation.z = Math.PI / 2;
    faceplate.position.set(sx * (spec.trunnionSpanHalfX - 58), spec.pivotWorldY, 0);
    baseGroup.add(faceplate);

    const redAccentRing = new THREE.Mesh(new THREE.TorusGeometry(49, 3.6, 12, 48), haasRedMat);
    redAccentRing.rotation.y = Math.PI / 2;
    redAccentRing.position.set(sx * (spec.trunnionSpanHalfX - 60), spec.pivotWorldY, 0);
    baseGroup.add(redAccentRing);

    const encoderCap = new THREE.Mesh(new THREE.CylinderGeometry(28, 30, 18, 24), chromeMat);
    encoderCap.rotation.z = Math.PI / 2;
    encoderCap.position.set(sx * (spec.trunnionSpanHalfX + 38), spec.pivotWorldY, 0);
    baseGroup.add(encoderCap);
  }

  // --- 2. Tilting A-Axis Cradle & Gleaming Rotating C-Axis Rotary Platter ---
  const aCradleGroup = new THREE.Group();
  aCradleGroup.name = 'umc750-a-cradle';
  aCradleGroup.position.set(0, spec.pivotWorldY, 0);
  root.add(aCradleGroup);

  const cradleBeam = new THREE.Mesh(new THREE.BoxGeometry(276, 24, 174), castIronMat);
  cradleBeam.position.set(0, spec.platterTopOffsetFromPivot - 38, 0);
  cradleBeam.castShadow = true;
  cradleBeam.receiveShadow = true;
  aCradleGroup.add(cradleBeam);

  for (const sx of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(28, 68, 118), castIronMat);
    arm.position.set(sx * 124, spec.platterTopOffsetFromPivot - 14, 0);
    arm.castShadow = true;
    aCradleGroup.add(arm);

    const trunnionShaft = new THREE.Mesh(new THREE.CylinderGeometry(26, 26, 36, 32), chromeMat);
    trunnionShaft.rotation.z = Math.PI / 2;
    trunnionShaft.position.set(sx * 140, 0, 0);
    aCradleGroup.add(trunnionShaft);
  }

  const cPlatterGroup = new THREE.Group();
  cPlatterGroup.name = 'umc750-c-platter';
  aCradleGroup.add(cPlatterGroup);

  const platterBody = new THREE.Mesh(
    new THREE.CylinderGeometry(spec.platterRadiusMm, spec.platterRadiusMm, 28, 64),
    steelMat,
  );
  platterBody.position.set(0, spec.platterTopOffsetFromPivot - 14, 0);
  platterBody.castShadow = true;
  platterBody.receiveShadow = true;
  cPlatterGroup.add(platterBody);

  const cIndexRing = new THREE.Mesh(new THREE.TorusGeometry(spec.platterRadiusMm - 1.5, 2.6, 10, 64), haasRedMat);
  cIndexRing.rotation.x = Math.PI / 2;
  cIndexRing.position.set(0, spec.platterTopOffsetFromPivot - 16, 0);
  cPlatterGroup.add(cIndexRing);

  const pilotRing = new THREE.Mesh(new THREE.TorusGeometry(32, 1.8, 8, 40), chromeMat);
  pilotRing.rotation.x = Math.PI / 2;
  pilotRing.position.set(0, spec.platterTopOffsetFromPivot + 0.1, 0);
  cPlatterGroup.add(pilotRing);

  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI * 2) / 8;
    const tSlot = new THREE.Mesh(new THREE.BoxGeometry(spec.platterRadiusMm * 0.85, 2.4, 7), castIronMat);
    tSlot.position.set(
      Math.cos(a) * (spec.platterRadiusMm * 0.5),
      spec.platterTopOffsetFromPivot - 0.5,
      Math.sin(a) * (spec.platterRadiusMm * 0.5),
    );
    tSlot.rotation.y = -a;
    cPlatterGroup.add(tSlot);
  }

  // Self-centering 5-axis riser vise bolted down with 4 steel T-nut toe clamps
  const riserViseBase = new THREE.Mesh(new THREE.BoxGeometry(108, spec.riserViseHeightMm - 10, 108), darkSteelMat);
  riserViseBase.position.set(0, spec.platterTopOffsetFromPivot + (spec.riserViseHeightMm - 10) / 2, 0);
  riserViseBase.castShadow = true;
  cPlatterGroup.add(riserViseBase);

  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const clamp = new THREE.Mesh(new THREE.BoxGeometry(18, 12, 18), chromeMat);
      clamp.position.set(sx * 58, spec.platterTopOffsetFromPivot + 6, sz * 58);
      cPlatterGroup.add(clamp);
    }
  }

  const jawFixed = new THREE.Mesh(new THREE.BoxGeometry(92, 26, 18), castIronMat);
  const jawFront = new THREE.Mesh(new THREE.BoxGeometry(92, 26, 18), castIronMat);
  const riserPlate = new THREE.Mesh(new THREE.BoxGeometry(96, 10, 96), chromeMat);
  riserPlate.position.set(0, spec.platterTopOffsetFromPivot + spec.riserViseHeightMm - 5, 0);
  cPlatterGroup.add(riserPlate, jawFixed, jawFront);

  const workpieceMountGroup = new THREE.Group();
  workpieceMountGroup.name = 'umc750-workpiece-mount';
  cPlatterGroup.add(workpieceMountGroup);

  // --- 3. Overhead X/Y/Z Gantry Bridge + Grounded SMTC + Clamped Vertical Z-Ram ---
  const gantryStaticGroup = new THREE.Group();
  gantryStaticGroup.name = 'umc750-gantry-frame';
  root.add(gantryStaticGroup);

  for (const sx of [-1, 1]) {
    const gCol = new THREE.Mesh(new THREE.BoxGeometry(46, 560, 320), castIronMat);
    gCol.position.set(sx * 316, 48, -40);
    gCol.castShadow = true;
    gantryStaticGroup.add(gCol);

    const yRail = new THREE.Mesh(new THREE.BoxGeometry(16, 16, 420), chromeMat);
    yRail.position.set(sx * 290, spec.gantryRailY, -20);
    gantryStaticGroup.add(yRail);
  }

  // Grounded Left-side 20-pocket SMTC tool carousel embedded into left gantry column + stanchion!
  const smtcGroup = new THREE.Group();
  smtcGroup.position.set(-218, 175, -145);
  gantryStaticGroup.add(smtcGroup);

  const smtcBracket = new THREE.Mesh(new THREE.BoxGeometry(118, 52, 72), castIronMat);
  smtcBracket.position.set(-48, 0, -20);
  smtcBracket.castShadow = true;
  smtcGroup.add(smtcBracket);

  const smtcStanchion = new THREE.Mesh(new THREE.BoxGeometry(42, 400, 52), castIronMat);
  smtcStanchion.position.set(-72, -200, -18);
  smtcStanchion.castShadow = true;
  smtcGroup.add(smtcStanchion);

  const smtcHousing = new THREE.Mesh(new THREE.CylinderGeometry(68, 68, 28, 40), charcoalMat);
  smtcHousing.rotation.x = Math.PI / 2;
  smtcHousing.position.z = -14;
  smtcHousing.castShadow = true;
  smtcGroup.add(smtcHousing);

  const smtcRed = new THREE.Mesh(new THREE.TorusGeometry(64, 3.8, 12, 48), haasRedMat);
  smtcRed.position.z = 2;
  smtcGroup.add(smtcRed);

  const smtcDisc = new THREE.Group();
  smtcGroup.add(smtcDisc);
  for (let i = 0; i < 20; i++) {
    const a = (i * Math.PI * 2) / 20;
    const pocket = new THREE.Mesh(new THREE.CylinderGeometry(6.8, 8.2, 18, 12), darkSteelMat);
    pocket.rotation.z = a - Math.PI / 2;
    pocket.position.set(Math.cos(a) * 51, Math.sin(a) * 51, 8);
    smtcDisc.add(pocket);
    const stub = new THREE.Mesh(new THREE.CylinderGeometry(3.8, 5.5, 16, 10), i < 5 ? chromeMat : steelMat);
    stub.rotation.z = a - Math.PI / 2;
    stub.position.set(Math.cos(a) * 65, Math.sin(a) * 65, 8);
    smtcDisc.add(stub);
  }

  // Haas double-arm swing arm bolted via angled cast-iron bracket to SMTC housing
  const armBracket = new THREE.Mesh(new THREE.BoxGeometry(82, 30, 22), castIronMat);
  armBracket.position.set(25, -32, -14);
  armBracket.rotation.z = Math.atan2(-64, 50);
  armBracket.castShadow = true;
  smtcGroup.add(armBracket);
  const armHub = new THREE.Mesh(new THREE.CylinderGeometry(14, 16, 26, 20), darkSteelMat);
  armHub.rotation.x = Math.PI / 2;
  armHub.position.set(50, -64, -12);
  smtcGroup.add(armHub);
  const swingArm = new THREE.Mesh(new THREE.BoxGeometry(84, 12, 9), haasRedMat);
  swingArm.position.set(50, -64, 3);
  swingArm.rotation.z = 0.28;
  smtcGroup.add(swingArm);

  // Moving Y-bridge beam
  const yBridgeGroup = new THREE.Group();
  yBridgeGroup.name = 'umc750-y-bridge';
  root.add(yBridgeGroup);

  const bridgeBeam = new THREE.Mesh(new THREE.BoxGeometry(600, 56, 92), castIronMat);
  bridgeBeam.position.set(0, spec.gantryRailY + 24, 0);
  bridgeBeam.castShadow = true;
  yBridgeGroup.add(bridgeBeam);

  for (const ry of [spec.gantryRailY + 10, spec.gantryRailY + 38]) {
    const bridgeXRail = new THREE.Mesh(new THREE.BoxGeometry(560, 12, 14), chromeMat);
    bridgeXRail.position.set(0, ry, 46);
    yBridgeGroup.add(bridgeXRail);
  }

  // Heavy cast-iron X-carriage vertical guide housing (y ∈ [200, 355] — clamps Z-ram across full stroke!)
  const xCarriageGroup = new THREE.Group();
  xCarriageGroup.name = 'umc750-x-carriage';
  yBridgeGroup.add(xCarriageGroup);

  const xCarriageBody = new THREE.Mesh(new THREE.BoxGeometry(122, 155, 114), offWhiteMat);
  xCarriageBody.position.set(0, 277.5, 0);
  xCarriageBody.castShadow = true;
  xCarriageGroup.add(xCarriageBody);

  const xCarriageRed = new THREE.Mesh(new THREE.BoxGeometry(124, 12, 116), haasRedMat);
  xCarriageRed.position.set(0, 214, 0);
  xCarriageGroup.add(xCarriageRed);

  for (const bx of [-44, 44]) {
    const truck = new THREE.Mesh(new THREE.BoxGeometry(24, 48, 22), darkSteelMat);
    truck.position.set(bx, spec.gantryRailY + 24, 52);
    xCarriageGroup.add(truck);
  }

  const zServo = new THREE.Mesh(new THREE.CylinderGeometry(20, 20, 36, 20), charcoalMat);
  zServo.position.set(0, 372, -16);
  xCarriageGroup.add(zServo);
  const zServoCap = new THREE.Mesh(new THREE.CylinderGeometry(18, 18, 8, 20), haasRedMat);
  zServoCap.position.set(0, 392, -16);
  xCarriageGroup.add(zServoCap);

  // Moving vertical Z-ram: bottom spindle-nose gauge plane strictly at local y = 0!
  const zRamGroup = new THREE.Group();
  zRamGroup.name = 'umc750-z-ram';
  xCarriageGroup.add(zRamGroup);

  const spindleNose = new THREE.Mesh(new THREE.CylinderGeometry(34, 38, 12, 40), chromeMat);
  spindleNose.position.set(0, 6, 0);
  zRamGroup.add(spindleNose);

  const spindleCartridge = new THREE.Mesh(new THREE.CylinderGeometry(40, 44, 40, 40), darkSteelMat);
  spindleCartridge.position.set(0, 32, 0);
  spindleCartridge.castShadow = true;
  zRamGroup.add(spindleCartridge);

  // Heavy 380 mm tall Z-ram column (y_local ∈ [46, 426]) stays deeply clamped inside xCarriage at ALL poses!
  const zRamColumn = new THREE.Mesh(new THREE.BoxGeometry(82, 380, 82), darkSteelMat);
  zRamColumn.position.set(0, 236, 0);
  zRamColumn.castShadow = true;
  zRamGroup.add(zRamColumn);

  for (const sx of [-42, 42]) {
    const zRamRail = new THREE.Mesh(new THREE.BoxGeometry(8, 360, 12), chromeMat);
    zRamRail.position.set(sx, 236, 16);
    zRamGroup.add(zRamRail);
  }

  const spindleRotor = new THREE.Group();
  spindleRotor.name = 'umc750-spindle-rotor';
  zRamGroup.add(spindleRotor);

  const coolantHoseGroup = new THREE.Group();
  zRamGroup.add(coolantHoseGroup);
  const nozzleTips: [THREE.Vector3, THREE.Vector3] = [
    new THREE.Vector3(-22, 16, 12),
    new THREE.Vector3(22, 16, 12),
  ];

  const rebuildCoolantHoses = (toolOal: number) => {
    while (coolantHoseGroup.children.length > 0) {
      const ch = coolantHoseGroup.children[0];
      coolantHoseGroup.remove(ch);
      if (ch instanceof THREE.Mesh) ch.geometry.dispose();
    }
    const targetY = -toolOal + 16;
    for (const sx of [-1, 1]) {
      const curve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(sx * 42, 18, 16),
        new THREE.Vector3(sx * 38, -toolOal * 0.45, 22),
        new THREE.Vector3(sx * 22, targetY, 12),
      );
      coolantHoseGroup.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 14, 2.8, 10, false), blueLocLineMat));
      const tip = new THREE.Mesh(new THREE.CylinderGeometry(1.8, 3.0, 7, 12), brassMat);
      tip.position.set(sx * 21.5, targetY - 2, 11.5);
      tip.rotation.z = sx * -0.45;
      coolantHoseGroup.add(tip);
    }
  };

  // --- 4. Sealed Haas UMC-750 Off-White / Charcoal / Red Enclosure ---
  const cabinetGroup = new THREE.Group();
  cabinetGroup.name = 'umc750-enclosure';
  root.add(cabinetGroup);

  const interiorWalls = new THREE.Group();
  root.add(interiorWalls);
  const wallBack = new THREE.Mesh(new THREE.BoxGeometry(736, 600, 14), brushedMat);
  wallBack.position.set(0, 74, spec.chamberBackZ);
  wallBack.receiveShadow = true;
  interiorWalls.add(wallBack);

  const ledL = new THREE.Mesh(new THREE.BoxGeometry(18, 10, 340), ledMat);
  ledL.position.set(-300, spec.chamberTopY - 12, -20);
  const ledR = new THREE.Mesh(new THREE.BoxGeometry(18, 10, 340), ledMat);
  ledR.position.set(300, spec.chamberTopY - 12, -20);
  interiorWalls.add(ledL, ledR);

  const extShell = new THREE.Group();
  cabinetGroup.add(extShell);

  const rearLower = new THREE.Mesh(new THREE.BoxGeometry(780, 210, 22), charcoalMat);
  rearLower.position.set(0, -257, spec.chamberBackZ - 14);
  const rearUpper = new THREE.Mesh(new THREE.BoxGeometry(780, 542, 22), offWhiteMat);
  rearUpper.position.set(0, 119, spec.chamberBackZ - 14);
  extShell.add(rearLower, rearUpper);

  for (const sx of [-1, 1]) {
    const sLow = new THREE.Mesh(new THREE.BoxGeometry(22, 210, 600), charcoalMat);
    sLow.position.set(sx * (spec.chamberHalfX + 18), -257, -20);
    const sUp = new THREE.Mesh(new THREE.BoxGeometry(22, 542, 600), offWhiteMat);
    sUp.position.set(sx * (spec.chamberHalfX + 18), 119, -20);
    const sStripe = new THREE.Mesh(new THREE.BoxGeometry(24, 16, 556), haasRedMat);
    sStripe.position.set(sx * (spec.chamberHalfX + 18), 298, -24);
    extShell.add(sLow, sUp, sStripe);
  }

  const roof = new THREE.Mesh(new THREE.BoxGeometry(784, 24, 610), offWhiteMat);
  roof.position.set(0, spec.chamberTopY + 18, -20);
  extShell.add(roof);

  const frontApron = new THREE.Mesh(new THREE.BoxGeometry(784, 138, 22), charcoalMat);
  frontApron.position.set(0, -293, spec.chamberFrontZ);
  const frontHeader = new THREE.Mesh(new THREE.BoxGeometry(784, 92, 22), offWhiteMat);
  frontHeader.position.set(0, spec.chamberTopY - 22, spec.chamberFrontZ);
  const headerRed = new THREE.Mesh(new THREE.BoxGeometry(788, 16, 10), haasRedMat);
  headerRed.position.set(0, spec.chamberTopY - 56, spec.chamberFrontZ + 16);
  extShell.add(frontApron, frontHeader, headerRed);

  const doorLeft = new THREE.Group();
  const doorRight = new THREE.Group();
  for (const [dGrp, sx] of [[doorLeft, -1], [doorRight, 1]] as const) {
    const fTop = new THREE.Mesh(new THREE.BoxGeometry(220, 26, 12), charcoalMat);
    fTop.position.set(sx * 110, 260, spec.chamberFrontZ - 12);
    const fBot = new THREE.Mesh(new THREE.BoxGeometry(220, 96, 12), charcoalMat);
    fBot.position.set(sx * 110, -172, spec.chamberFrontZ - 12);
    const fOut = new THREE.Mesh(new THREE.BoxGeometry(22, 476, 12), charcoalMat);
    fOut.position.set(sx * 210, 46, spec.chamberFrontZ - 12);
    const pane = new THREE.Mesh(new THREE.BoxGeometry(196, 344, 5), glassMat);
    pane.position.set(sx * 100, 74, spec.chamberFrontZ - 12);
    const handle = new THREE.Mesh(new THREE.BoxGeometry(8, 108, 10), chromeMat);
    handle.position.set(sx * 18, 60, spec.chamberFrontZ - 2);
    dGrp.add(fTop, fBot, fOut, pane, handle);
    extShell.add(dGrp);
  }

  const pendantGroup = new THREE.Group();
  pendantGroup.position.set(spec.chamberHalfX + 98, 70, spec.chamberFrontZ + 18);
  pendantGroup.rotation.y = -0.18;
  extShell.add(pendantGroup);
  const pArm = new THREE.Mesh(new THREE.BoxGeometry(110, 26, 26), charcoalMat);
  pArm.position.set(-76, 76, -18);
  const pBox = new THREE.Mesh(new THREE.BoxGeometry(148, 232, 34), charcoalMat);
  const pScr = new THREE.Mesh(new THREE.PlaneGeometry(126, 94), new THREE.MeshBasicMaterial({ map: lcdTex }));
  pScr.position.set(0, 52, 18);
  const pRed = new THREE.Mesh(new THREE.BoxGeometry(148, 10, 36), haasRedMat);
  pRed.position.set(0, 112, 0);
  const mpg = new THREE.Mesh(new THREE.CylinderGeometry(20, 20, 8, 24), chromeMat);
  mpg.rotation.x = Math.PI / 2;
  mpg.position.set(36, -68, 22);
  pendantGroup.add(pArm, pBox, pScr, pRed, mpg);

  // --- Dynamic state ---
  let curStock = stock;
  let curStation = -1;
  let activeToolOal = tools[0]?.OAL ?? 92;
  let doorOpen = true;
  let doorSlide = 1;
  let cabinetVisible = true;
  let cutaway = false;
  const tipWorld = new THREE.Vector3(0, 48, 0);

  const applyDoorVisibility = () => {
    cabinetGroup.visible = cabinetVisible;
    extShell.visible = cabinetVisible && !cutaway;
    interiorWalls.visible = cabinetVisible;
  };

  const updateStockMount = (s: BlockStockSpec) => {
    curStock = s;
    const wcsY = computeWcsAbovePivotMm(s);
    workpieceMountGroup.position.set(0, wcsY, 0);
    const jawY = spec.platterTopOffsetFromPivot + spec.riserViseHeightMm + 11;
    jawFixed.position.set(0, jawY, -s.depth / 2 - 9);
    jawFront.position.set(0, jawY, s.depth / 2 + 9);
  };

  const setActiveTool = (station: number, nextTools: readonly MillToolSpec[] = tools) => {
    if (station === curStation) return;
    curStation = station;
    while (spindleRotor.children.length > 0) {
      const ch = spindleRotor.children[0];
      spindleRotor.remove(ch);
      disposeObjectTree(ch);
    }
    const specTool = resolveMillToolByStation(station, nextTools);
    activeToolOal = specTool.OAL;
    spindleRotor.position.y = -activeToolOal;
    zRamGroup.position.y = tipWorld.y + activeToolOal;
    spindleRotor.add(buildCat40ToolAssembly(specTool));
    rebuildCoolantHoses(activeToolOal);
  };

  const setPoseWcs = (xMm: number, yMm: number, zMm: number, aRad: number, cRad: number) => {
    aCradleGroup.rotation.x = aRad;
    cPlatterGroup.rotation.y = cRad;

    const tcp = computeTcpWorldPointThree(xMm, yMm, zMm, aRad, cRad, curStock);
    yBridgeGroup.position.z = tcp.z;
    xCarriageGroup.position.x = tcp.x;
    // Exact G43.4 gauge-plane offset: spindle nose sits strictly at tcp.y + activeToolOal
    zRamGroup.position.y = tcp.y + activeToolOal;
    tipWorld.set(tcp.x, tcp.y, tcp.z);
    nozzleTips[0].set(tcp.x - 22, tcp.y + 16, tcp.z + 12);
    nozzleTips[1].set(tcp.x + 22, tcp.y + 16, tcp.z + 12);
  };

  updateStockMount(stock);
  setActiveTool(1, tools);
  setPoseWcs(0, 0, 48, 0, 0);
  doorLeft.position.x = -doorSlide * 128;
  doorRight.position.x = doorSlide * 128;
  applyDoorVisibility();

  return {
    root,
    workpieceMountGroup,
    spindleRotor,
    getNozzleTipPositions: () => nozzleTips,
    getTrayFloorY: () => spec.chamberBottomY + 6,
    getTipWorldPosition: () => tipWorld,
    updateStockMount,
    setActiveTool,
    setPoseWcs,
    setCabinetVisible(v) {
      cabinetVisible = v;
      applyDoorVisibility();
    },
    setDoorOpen(open) {
      doorOpen = open;
    },
    setCutawayMode(c) {
      cutaway = c;
      applyDoorVisibility();
    },
    setHeadVisibleForTopView(visible) {
      yBridgeGroup.visible = visible;
    },
    update(dt) {
      const target = doorOpen ? 1 : 0;
      if (Math.abs(target - doorSlide) > 0.002) {
        doorSlide += (target - doorSlide) * Math.min(1, dt * 5.0);
        doorLeft.position.x = -doorSlide * 128;
        doorRight.position.x = doorSlide * 128;
      }
      smtcDisc.rotation.z = -((curStation - 1) * Math.PI * 2) / 20;
    },
    dispose() {
      disposeObjectTree(root);
      lcdTex.dispose();
      textures.dispose();
    },
  };
}
