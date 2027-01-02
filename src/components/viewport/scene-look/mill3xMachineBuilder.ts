import * as THREE from 'three';
import type { MachineProfile } from '@/data/schemas/machine.schema';
import type { BlockStockSpec } from '@/data/schemas/stock.schema';
import type { MillToolSpec } from '@/data/schemas/tooling.schema';
import { DEFAULT_MILL_TOOLS, resolveMillToolByStation } from '@/data/tools/millSeedTools';
import {
  computeMill3xMountGeometry,
  MILL_3X_RIG_SPEC,
} from '@/engine/kinematics/millRigDimensions';
import { createIndustrialTextureSet } from './industrialTextures';
import { buildCat40ToolAssembly } from './millToolMeshBuilder';
import { disposeObjectTree } from './toolMeshBuilder';

export interface Mill3xMachineRig {
  readonly root: THREE.Group;
  readonly workpieceMountGroup: THREE.Group;
  readonly spindleRotor: THREE.Group;
  getNozzleTipPositions(): readonly [THREE.Vector3, THREE.Vector3];
  getTrayFloorY(): number;
  getTipWorldPosition(): THREE.Vector3;
  updateStockMount(stock: BlockStockSpec): void;
  setActiveTool(station: number, tools?: readonly MillToolSpec[]): void;
  setPoseWcs(xMm: number, yMm: number, zMm: number): void;
  setCabinetVisible(visible: boolean): void;
  setDoorOpen(open: boolean): void;
  setCutawayMode(cutaway: boolean): void;
  setHeadVisibleForTopView(visible: boolean): void;
  update(dt: number): void;
  dispose(): void;
}

function createVf2LcdTexture(): THREE.CanvasTexture {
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
    ctx.fillText('VF-2 · FRESADORA 3X · G54', 18, 28);

    ctx.fillStyle = '#1e293b';
    ctx.fillRect(16, 58, 480, 170);
    ctx.font = '700 34px monospace';
    ctx.fillStyle = '#f87171'; ctx.fillText('X    0.000', 36, 108);
    ctx.fillStyle = '#4ade80'; ctx.fillText('Y    0.000', 36, 158);
    ctx.fillStyle = '#60a5fa'; ctx.fillText('Z   25.000', 36, 208);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '600 18px monospace';
    ctx.fillText('CAT40 · 8,100 RPM · SMTC 20', 22, 268);
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText('HAAS NGC · MPG · JOG', 22, 316);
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

function buildChipAugerMesh(length: number, brightMat: THREE.Material, darkMat: THREE.Material): THREE.Group {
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
    pts.push(new THREE.Vector3(Math.cos(ang) * 10.5, Math.sin(ang) * 10.5, z));
  }
  const helix = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 140, 2.0, 8, false), brightMat);
  g.add(helix);
  return g;
}

/**
 * Grounded Haas VF-2 3-Axis Vertical Machining Center rig:
 * - Exact G43 spindle-nose gauge-plane contract: spindle collar bottom sits strictly at
 *   spindleHeadGroup local y = 0; spindleRotor sits at y = -activeToolOal; spindleHeadGroup
 *   tracks curZ + activeToolOal -> ZERO gap between CAT40 V-flange and spindle nose for ALL tools!
 * - Fully grounded 20-pocket SMTC (massive boom embedded into column + vertical stanchion down to base
 *   + Haas double-arm swing arm + safety hood).
 * - Gleaming MeshPhysicalMaterial machined steel/chrome/table/vise + dual base chip augers.
 */
export function createMill3xMachineRig(
  machine: MachineProfile,
  stock: BlockStockSpec,
  tools: readonly MillToolSpec[] = DEFAULT_MILL_TOOLS,
): Mill3xMachineRig {
  const root = new THREE.Group();
  root.name = 'haas-vf2-machine-rig';

  const textures = createIndustrialTextureSet();
  const lcdTex = createVf2LcdTexture();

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
    color: '#d6dee8',
    roughness: 0.16,
    metalness: 0.95,
    clearcoat: 0.14,
    envMapIntensity: 1.4,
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

  const spec = MILL_3X_RIG_SPEC;

  // --- 1. Grounded Cast-Iron Machine Base, Chip Pan & Dual Augers ---
  const structureGroup = new THREE.Group();
  structureGroup.name = 'vf2-castings';
  root.add(structureGroup);

  const baseFoot = new THREE.Mesh(new THREE.BoxGeometry(580, 148, 460), castIronMat);
  baseFoot.position.set(0, -288, -60);
  baseFoot.receiveShadow = true;
  baseFoot.castShadow = true;
  structureGroup.add(baseFoot);

  const chipPan = new THREE.Mesh(new THREE.BoxGeometry(668, 12, 540), darkSteelMat);
  chipPan.position.set(0, spec.chamberBottomY, -20);
  chipPan.receiveShadow = true;
  structureGroup.add(chipPan);

  for (const ax of [-225, 225]) {
    const auger = buildChipAugerMesh(440, steelMat, darkSteelMat);
    auger.position.set(ax, spec.chamberBottomY + 18, -10);
    structureGroup.add(auger);
  }

  // Grounded rear vertical column (X ∈ [-98, +98], Z ∈ [-280, -140])
  const columnBody = new THREE.Mesh(new THREE.BoxGeometry(196, 560, 140), castIronMat);
  columnBody.position.set(0, 68, -210);
  columnBody.castShadow = true;
  columnBody.receiveShadow = true;
  structureGroup.add(columnBody);

  // Twin vertical chrome Z-axis linear rails + ballscrew
  for (const rx of [-58, 58]) {
    const zRail = new THREE.Mesh(new THREE.BoxGeometry(16, 480, 14), chromeMat);
    zRail.position.set(rx, 108, -135);
    zRail.castShadow = true;
    structureGroup.add(zRail);
  }
  const zScrew = new THREE.Mesh(new THREE.CylinderGeometry(10, 10, 480, 20), chromeMat);
  zScrew.position.set(0, 108, -134);
  structureGroup.add(zScrew);

  const zServo = new THREE.Mesh(new THREE.CylinderGeometry(24, 24, 58, 24), charcoalMat);
  zServo.position.set(0, 366, -198);
  structureGroup.add(zServo);
  const zServoCap = new THREE.Mesh(new THREE.CylinderGeometry(22, 22, 10, 24), haasRedMat);
  zServoCap.position.set(0, 398, -198);
  structureGroup.add(zServoCap);

  // Dynamic telescoping stainless Z-way covers
  const zWayUpper = new THREE.Mesh(new THREE.BoxGeometry(158, 1, 10), brushedMat);
  const zWayLower = new THREE.Mesh(new THREE.BoxGeometry(158, 1, 10), brushedMat);
  structureGroup.add(zWayUpper, zWayLower);

  // --- 2. Grounded 20-Pocket Side-Mount Tool Changer (SMTC) + Stanchion + Double-Arm ---
  const smtcGroup = new THREE.Group();
  smtcGroup.name = 'vf2-smtc-carousel';
  smtcGroup.position.set(spec.smtcCenterX, spec.smtcCenterY, -135);
  root.add(smtcGroup);

  // Massive cast-iron mounting boom overlapping deeply into columnBody (x_world ∈ [-217, -61])
  const smtcBoom = new THREE.Mesh(new THREE.BoxGeometry(156, 64, 76), castIronMat);
  smtcBoom.position.set(76, 0, -48);
  smtcBoom.castShadow = true;
  smtcBoom.receiveShadow = true;
  smtcGroup.add(smtcBoom);

  // Solid vertical cast-iron support stanchion descending straight down to chip pan floor (y=-215)
  const smtcStanchion = new THREE.Mesh(new THREE.BoxGeometry(48, 405, 58), castIronMat);
  smtcStanchion.position.set(12, -197.5, -34);
  smtcStanchion.castShadow = true;
  smtcStanchion.receiveShadow = true;
  smtcGroup.add(smtcStanchion);

  // Gusset flange foot at chip pan base
  const smtcFoot = new THREE.Mesh(new THREE.BoxGeometry(74, 18, 84), darkSteelMat);
  smtcFoot.position.set(12, -391, -34);
  smtcGroup.add(smtcFoot);

  const smtcHousing = new THREE.Mesh(
    new THREE.CylinderGeometry(spec.smtcRadiusMm + 12, spec.smtcRadiusMm + 12, 34, 40),
    charcoalMat,
  );
  smtcHousing.rotation.x = Math.PI / 2;
  smtcHousing.position.z = -24;
  smtcHousing.castShadow = true;
  smtcGroup.add(smtcHousing);

  // Partial curved dark safety hood wrapping rear-left arc of SMTC drum
  const hoodGeo = new THREE.CylinderGeometry(
    spec.smtcRadiusMm + 22,
    spec.smtcRadiusMm + 22,
    46,
    24,
    1,
    true,
    Math.PI * 0.5,
    Math.PI * 1.15,
  );
  hoodGeo.rotateX(Math.PI / 2);
  const hood = new THREE.Mesh(hoodGeo, darkSteelMat);
  hood.position.z = -12;
  smtcGroup.add(hood);

  const smtcRedRing = new THREE.Mesh(
    new THREE.TorusGeometry(spec.smtcRadiusMm + 8, 4.5, 12, 48),
    haasRedMat,
  );
  smtcRedRing.position.z = -6;
  smtcGroup.add(smtcRedRing);

  // 20 pocket forks holding shiny mini CAT40 holders radiating outward
  const smtcDisc = new THREE.Group();
  smtcGroup.add(smtcDisc);
  for (let i = 0; i < 20; i++) {
    const a = (i * Math.PI * 2) / 20;
    const pocket = new THREE.Mesh(new THREE.CylinderGeometry(7.5, 9, 20, 14), darkSteelMat);
    pocket.rotation.z = a - Math.PI / 2;
    pocket.position.set(Math.cos(a) * (spec.smtcRadiusMm - 10), Math.sin(a) * (spec.smtcRadiusMm - 10), 4);
    smtcDisc.add(pocket);
    const stub = new THREE.Mesh(
      new THREE.CylinderGeometry(4.4, 6.2, 18, 12),
      i < 5 ? chromeMat : steelMat,
    );
    stub.rotation.z = a - Math.PI / 2;
    stub.position.set(Math.cos(a) * (spec.smtcRadiusMm + 6), Math.sin(a) * (spec.smtcRadiusMm + 6), 4);
    smtcDisc.add(stub);
  }

  // Haas double-arm swing-arm tool changer bolted via angled cast-iron bracket to SMTC housing
  const armBracket = new THREE.Mesh(new THREE.BoxGeometry(96, 36, 28), castIronMat);
  armBracket.position.set(31, -37, -24);
  armBracket.rotation.z = Math.atan2(-74, 62);
  armBracket.castShadow = true;
  smtcGroup.add(armBracket);
  const armGearbox = new THREE.Mesh(new THREE.CylinderGeometry(18, 22, 34, 24), darkSteelMat);
  armGearbox.rotation.x = Math.PI / 2;
  armGearbox.position.set(62, -74, -18);
  smtcGroup.add(armGearbox);
  const swingArm = new THREE.Mesh(new THREE.BoxGeometry(102, 14, 10), haasRedMat);
  swingArm.position.set(62, -74, 2);
  swingArm.rotation.z = 0.25;
  swingArm.castShadow = true;
  smtcGroup.add(swingArm);
  for (const sx of [-46, 46]) {
    const claw = new THREE.Mesh(new THREE.BoxGeometry(14, 20, 12), chromeMat);
    claw.position.set(sx, 0, 2);
    swingArm.add(claw);
  }

  // --- 3. Moving Z-Axis Spindle Head (spindle nose bottom face strictly at local y = 0!) ---
  const spindleHeadGroup = new THREE.Group();
  spindleHeadGroup.name = 'vf2-spindle-head';
  root.add(spindleHeadGroup);

  const spindleCollarRing = new THREE.Mesh(new THREE.CylinderGeometry(34, 36, 10, 40), chromeMat);
  spindleCollarRing.position.set(0, 5, 0);
  spindleHeadGroup.add(spindleCollarRing);

  const spindleCartridge = new THREE.Mesh(new THREE.CylinderGeometry(42, 46, 56, 40), darkSteelMat);
  spindleCartridge.position.set(0, 38, 0);
  spindleCartridge.castShadow = true;
  spindleHeadGroup.add(spindleCartridge);

  const headCasting = new THREE.Mesh(new THREE.BoxGeometry(148, 124, 152), charcoalMat);
  headCasting.position.set(0, 124, -56);
  headCasting.castShadow = true;
  headCasting.receiveShadow = true;
  spindleHeadGroup.add(headCasting);

  const headShroud = new THREE.Mesh(new THREE.BoxGeometry(152, 100, 98), offWhiteMat);
  headShroud.position.set(0, 134, -2);
  headShroud.castShadow = true;
  spindleHeadGroup.add(headShroud);

  const headRedStripe = new THREE.Mesh(new THREE.BoxGeometry(154, 14, 102), haasRedMat);
  headRedStripe.position.set(0, 96, -2);
  spindleHeadGroup.add(headRedStripe);

  // 4 bearing trucks clamping twin Z-rails
  for (const tx of [-58, 58]) {
    for (const ty of [80, 166]) {
      const truck = new THREE.Mesh(new THREE.BoxGeometry(30, 32, 24), darkSteelMat);
      truck.position.set(tx, ty, -124);
      spindleHeadGroup.add(truck);
    }
  }

  // Rotating CAT40 toolholder rotor (positioned at local y = -activeToolOal so flange seats flush at y = 0!)
  const spindleRotor = new THREE.Group();
  spindleRotor.name = 'vf2-spindle-rotor';
  spindleHeadGroup.add(spindleRotor);

  // Dynamic dual Loc-Line coolant hoses rebuilt to target active tool tip cleanly
  const coolantHoseGroup = new THREE.Group();
  spindleHeadGroup.add(coolantHoseGroup);
  const nozzleTips: [THREE.Vector3, THREE.Vector3] = [
    new THREE.Vector3(-24, 16, 14),
    new THREE.Vector3(24, 16, 14),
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
        new THREE.Vector3(sx * 44, 18, 18),
        new THREE.Vector3(sx * 40, -toolOal * 0.45, 24),
        new THREE.Vector3(sx * 22, targetY, 12),
      );
      coolantHoseGroup.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 14, 3.0, 10, false), blueLocLineMat));
      const tip = new THREE.Mesh(new THREE.CylinderGeometry(1.8, 3.2, 7, 12), brassMat);
      tip.position.set(sx * 21.5, targetY - 2, 11.5);
      tip.rotation.z = sx * -0.45;
      coolantHoseGroup.add(tip);
    }
  };

  // --- 4. Moving Y-Saddle + X T-Slot Table + Kurt D688 Vise + Toe Clamps ---
  const yWaysGroup = new THREE.Group();
  structureGroup.add(yWaysGroup);
  for (const rx of [-110, 110]) {
    const yRail = new THREE.Mesh(new THREE.BoxGeometry(16, 14, 390), chromeMat);
    yRail.position.set(rx, -198, -10);
    yWaysGroup.add(yRail);
  }
  const yScrew = new THREE.Mesh(new THREE.CylinderGeometry(9, 9, 390, 20), chromeMat);
  yScrew.rotation.x = Math.PI / 2;
  yScrew.position.set(0, -198, -10);
  yWaysGroup.add(yScrew);

  const yWayRear = new THREE.Mesh(new THREE.BoxGeometry(260, 8, 1), brushedMat);
  const yWayFront = new THREE.Mesh(new THREE.BoxGeometry(260, 8, 1), brushedMat);
  yWaysGroup.add(yWayRear, yWayFront);

  const ySaddleGroup = new THREE.Group();
  ySaddleGroup.name = 'vf2-y-saddle';
  root.add(ySaddleGroup);

  const saddleCasting = new THREE.Mesh(new THREE.BoxGeometry(310, 32, 182), castIronMat);
  saddleCasting.position.set(0, -178, 0);
  saddleCasting.castShadow = true;
  saddleCasting.receiveShadow = true;
  ySaddleGroup.add(saddleCasting);

  for (const rz of [-66, 66]) {
    const xRail = new THREE.Mesh(new THREE.BoxGeometry(300, 12, 14), chromeMat);
    xRail.position.set(0, -158, rz);
    ySaddleGroup.add(xRail);
  }

  const xTableGroup = new THREE.Group();
  xTableGroup.name = 'vf2-x-table';
  ySaddleGroup.add(xTableGroup);

  const tableMesh = new THREE.Mesh(
    new THREE.BoxGeometry(spec.tableWidthMm, spec.tableThicknessMm, spec.tableDepthMm),
    steelMat,
  );
  tableMesh.castShadow = true;
  tableMesh.receiveShadow = true;
  xTableGroup.add(tableMesh);

  const tSlotsGroup = new THREE.Group();
  xTableGroup.add(tSlotsGroup);
  for (let i = -2; i <= 2; i++) {
    const slot = new THREE.Mesh(new THREE.BoxGeometry(spec.tableWidthMm - 8, 3, 9), castIronMat);
    slot.position.set(0, spec.tableThicknessMm / 2 - 0.5, i * 36);
    tSlotsGroup.add(slot);
  }

  // Kurt D688 Precision Vise bolted down with 2 steel T-nut toe clamps
  const viseGroup = new THREE.Group();
  viseGroup.name = 'kurt-d688-vise';
  xTableGroup.add(viseGroup);

  const viseBase = new THREE.Mesh(new THREE.BoxGeometry(176, spec.viseBaseHeightMm, 198), darkSteelMat);
  viseBase.castShadow = true;
  viseBase.receiveShadow = true;
  viseGroup.add(viseBase);

  const toeClamps: THREE.Mesh[] = [];
  for (let i = 0; i < 2; i++) {
    const clamp = new THREE.Mesh(new THREE.BoxGeometry(22, 16, 46), chromeMat);
    clamp.castShadow = true;
    toeClamps.push(clamp);
    viseGroup.add(clamp);
  }

  const fixedJaw = new THREE.Mesh(new THREE.BoxGeometry(158, spec.jawHeightMm, 26), castIronMat);
  fixedJaw.castShadow = true;
  viseGroup.add(fixedJaw);

  const movableJaw = new THREE.Mesh(new THREE.BoxGeometry(158, spec.jawHeightMm, 26), castIronMat);
  movableJaw.castShadow = true;
  viseGroup.add(movableJaw);

  const viseScrew = new THREE.Mesh(new THREE.CylinderGeometry(11, 11, 34, 6), chromeMat);
  viseScrew.rotation.x = Math.PI / 2;
  viseGroup.add(viseScrew);

  const leftParallel = new THREE.Mesh(new THREE.BoxGeometry(150, spec.viseParallelHeightMm, 10), chromeMat);
  const rightParallel = new THREE.Mesh(new THREE.BoxGeometry(150, spec.viseParallelHeightMm, 10), chromeMat);
  viseGroup.add(leftParallel, rightParallel);

  const workpieceMountGroup = new THREE.Group();
  workpieceMountGroup.name = 'vf2-workpiece-mount';
  xTableGroup.add(workpieceMountGroup);

  // --- 5. Haas VF-2 Enclosure (White / Charcoal / Red + Sliding Doors + NGC Pendant) ---
  const cabinetGroup = new THREE.Group();
  cabinetGroup.name = 'vf2-enclosure';
  root.add(cabinetGroup);

  const interiorWalls = new THREE.Group();
  interiorWalls.name = 'vf2-interior-walls';
  root.add(interiorWalls);

  const wallBack = new THREE.Mesh(new THREE.BoxGeometry(690, 580, 14), brushedMat);
  wallBack.position.set(0, 72, spec.chamberBackZ);
  wallBack.receiveShadow = true;
  interiorWalls.add(wallBack);

  const ledLeft = new THREE.Mesh(new THREE.BoxGeometry(18, 10, 320), ledMat);
  ledLeft.position.set(-280, spec.chamberTopY - 12, -20);
  const ledRight = new THREE.Mesh(new THREE.BoxGeometry(18, 10, 320), ledMat);
  ledRight.position.set(280, spec.chamberTopY - 12, -20);
  interiorWalls.add(ledLeft, ledRight);

  const extShell = new THREE.Group();
  extShell.name = 'vf2-exterior-shell';
  cabinetGroup.add(extShell);

  const rearLower = new THREE.Mesh(new THREE.BoxGeometry(730, 210, 22), charcoalMat);
  rearLower.position.set(0, -257, spec.chamberBackZ - 14);
  const rearUpper = new THREE.Mesh(new THREE.BoxGeometry(730, 526, 22), offWhiteMat);
  rearUpper.position.set(0, 111, spec.chamberBackZ - 14);
  extShell.add(rearLower, rearUpper);

  for (const sx of [-1, 1]) {
    const sideLower = new THREE.Mesh(new THREE.BoxGeometry(22, 210, 560), charcoalMat);
    sideLower.position.set(sx * (spec.chamberHalfX + 18), -257, -20);
    const sideUpper = new THREE.Mesh(new THREE.BoxGeometry(22, 526, 560), offWhiteMat);
    sideUpper.position.set(sx * (spec.chamberHalfX + 18), 111, -20);
    const sideStripe = new THREE.Mesh(new THREE.BoxGeometry(24, 16, 536), haasRedMat);
    sideStripe.position.set(sx * (spec.chamberHalfX + 18), 286, -28);
    extShell.add(sideLower, sideUpper, sideStripe);
  }

  const roof = new THREE.Mesh(new THREE.BoxGeometry(734, 24, 570), offWhiteMat);
  roof.position.set(0, spec.chamberTopY + 18, -20);
  extShell.add(roof);

  const frontApron = new THREE.Mesh(new THREE.BoxGeometry(734, 148, 22), charcoalMat);
  frontApron.position.set(0, -288, spec.chamberFrontZ);
  const frontHeader = new THREE.Mesh(new THREE.BoxGeometry(734, 92, 22), offWhiteMat);
  frontHeader.position.set(0, spec.chamberTopY - 22, spec.chamberFrontZ);
  const headerRed = new THREE.Mesh(new THREE.BoxGeometry(738, 16, 10), haasRedMat);
  headerRed.position.set(0, spec.chamberTopY - 56, spec.chamberFrontZ + 16);
  extShell.add(frontApron, frontHeader, headerRed);

  const doorLeft = new THREE.Group();
  const doorRight = new THREE.Group();
  for (const [dGrp, sx] of [[doorLeft, -1], [doorRight, 1]] as const) {
    const frameTop = new THREE.Mesh(new THREE.BoxGeometry(200, 26, 12), charcoalMat);
    frameTop.position.set(sx * 100, 250, spec.chamberFrontZ - 12);
    const frameBot = new THREE.Mesh(new THREE.BoxGeometry(200, 96, 12), charcoalMat);
    frameBot.position.set(sx * 100, -166, spec.chamberFrontZ - 12);
    const frameOuter = new THREE.Mesh(new THREE.BoxGeometry(22, 460, 12), charcoalMat);
    frameOuter.position.set(sx * 190, 42, spec.chamberFrontZ - 12);
    const pane = new THREE.Mesh(new THREE.BoxGeometry(176, 330, 5), glassMat);
    pane.position.set(sx * 90, 72, spec.chamberFrontZ - 12);
    const handle = new THREE.Mesh(new THREE.BoxGeometry(8, 108, 10), chromeMat);
    handle.position.set(sx * 18, 60, spec.chamberFrontZ - 2);
    dGrp.add(frameTop, frameBot, frameOuter, pane, handle);
    extShell.add(dGrp);
  }

  const pendantGroup = new THREE.Group();
  pendantGroup.position.set(spec.chamberHalfX + 96, 70, spec.chamberFrontZ + 16);
  pendantGroup.rotation.y = -0.18;
  extShell.add(pendantGroup);

  const pendArm = new THREE.Mesh(new THREE.BoxGeometry(110, 26, 26), charcoalMat);
  pendArm.position.set(-76, 76, -18);
  const pendBox = new THREE.Mesh(new THREE.BoxGeometry(148, 232, 34), charcoalMat);
  const pendScreen = new THREE.Mesh(
    new THREE.PlaneGeometry(126, 94),
    new THREE.MeshBasicMaterial({ map: lcdTex }),
  );
  pendScreen.position.set(0, 52, 18);
  const pendRedBar = new THREE.Mesh(new THREE.BoxGeometry(148, 10, 36), haasRedMat);
  pendRedBar.position.set(0, 112, 0);
  const mpgWheel = new THREE.Mesh(new THREE.CylinderGeometry(20, 20, 8, 24), chromeMat);
  mpgWheel.rotation.x = Math.PI / 2;
  mpgWheel.position.set(36, -68, 22);
  pendantGroup.add(pendArm, pendBox, pendScreen, pendRedBar, mpgWheel);

  // --- Dynamic state ---
  let curStation = -1;
  let activeToolOal = tools[0]?.OAL ?? 92;
  let curX = 0;
  let curY = 0;
  let curZ = 25;
  let doorOpen = true;
  let doorSlide = 1;
  let cabinetVisible = true;
  let cutaway = false;
  const tipWorld = new THREE.Vector3(0, 25, 0);

  const syncAxes = () => {
    ySaddleGroup.position.z = curY;
    xTableGroup.position.x = -curX;
    // Exact G43 gauge-plane offset: spindle nose sits strictly at y = curZ + activeToolOal
    spindleHeadGroup.position.y = curZ + activeToolOal;

    tipWorld.set(0, curZ, 0);
    nozzleTips[0].set(-22, curZ + 16, 12);
    nozzleTips[1].set(22, curZ + 16, 12);

    const headTopY = curZ + activeToolOal + 186;
    const headBotY = curZ + activeToolOal + 28;
    const upSpan = Math.max(12, 344 - headTopY);
    zWayUpper.scale.set(1, upSpan, 1);
    zWayUpper.position.set(0, headTopY + upSpan / 2, -134);
    const lowSpan = Math.max(12, headBotY - (-186));
    zWayLower.scale.set(1, lowSpan, 1);
    zWayLower.position.set(0, -186 + lowSpan / 2, -134);

    const saddleRearZ = curY - 91;
    const saddleFrontZ = curY + 91;
    const rearSpan = Math.max(10, saddleRearZ - (-146));
    yWayRear.scale.set(1, 1, rearSpan);
    yWayRear.position.set(0, -192, -146 + rearSpan / 2);
    const frontSpan = Math.max(10, 224 - saddleFrontZ);
    yWayFront.scale.set(1, 1, frontSpan);
    yWayFront.position.set(0, -192, saddleFrontZ + frontSpan / 2);
  };

  const updateStockMount = (s: BlockStockSpec) => {
    const mount = computeMill3xMountGeometry(machine, s);
    tableMesh.position.set(0, (mount.tableTopY + mount.tableBottomY) / 2, 0);
    tSlotsGroup.position.set(0, (mount.tableTopY + mount.tableBottomY) / 2, 0);
    viseBase.position.set(0, (mount.tableTopY + mount.viseBaseTopY) / 2, 0);
    toeClamps[0].position.set(-96, mount.tableTopY + 8, 0);
    toeClamps[1].position.set(96, mount.tableTopY + 8, 0);

    const jawY = mount.viseBaseTopY + spec.jawHeightMm / 2;
    fixedJaw.position.set(0, jawY, -s.depth / 2 - 13);
    movableJaw.position.set(0, jawY, s.depth / 2 + 13);
    viseScrew.position.set(0, mount.viseBaseTopY + 18, s.depth / 2 + 40);

    const parY = (mount.viseBaseTopY + mount.parallelTopY) / 2;
    leftParallel.position.set(0, parY, -s.depth / 2 + 10);
    rightParallel.position.set(0, parY, s.depth / 2 - 10);
    syncAxes();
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
    spindleRotor.add(buildCat40ToolAssembly(specTool));
    rebuildCoolantHoses(activeToolOal);
    syncAxes();
  };

  const applyDoorVisibility = () => {
    cabinetGroup.visible = cabinetVisible;
    extShell.visible = cabinetVisible && !cutaway;
    interiorWalls.visible = cabinetVisible;
  };

  updateStockMount(stock);
  setActiveTool(1, tools);
  doorLeft.position.x = -doorSlide * 116;
  doorRight.position.x = doorSlide * 116;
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
    setPoseWcs(xMm, yMm, zMm) {
      curX = xMm;
      curY = yMm;
      curZ = zMm;
      syncAxes();
    },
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
      spindleHeadGroup.visible = visible;
    },
    update(dt) {
      const target = doorOpen ? 1 : 0;
      if (Math.abs(target - doorSlide) > 0.002) {
        doorSlide += (target - doorSlide) * Math.min(1, dt * 5.0);
        doorLeft.position.x = -doorSlide * 116;
        doorRight.position.x = doorSlide * 116;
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
