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
  canvas.width = 512;
  canvas.height = 384;
  const ctx = canvas.getContext('2d');
  if (ctx) {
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
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Grounded Haas VF-2 3-Axis Vertical Machining Center rig:
 * - Fixed column + Z spindle head (spindle centerline strictly at world X=0, Z=0).
 * - Moving Y-saddle (+yIso along +Z_three) and X T-slot table (-xIso along X_three).
 * - Bolted Kurt D688 precision vise + parallels supporting BlockStockSpec bottom at -height.
 * - Side-Mount Tool Changer (SMTC 20-pocket disc) anchored rigidly to column left side.
 * - Toggleable Haas off-white / matte charcoal / red enclosure with sliding twin glass doors.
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

  const offWhiteMat = new THREE.MeshStandardMaterial({ color: '#e6e8ec', roughness: 0.44, metalness: 0.08 });
  const charcoalMat = new THREE.MeshStandardMaterial({ color: '#2b313a', roughness: 0.62, metalness: 0.25 });
  const haasRedMat = new THREE.MeshStandardMaterial({ color: '#c81e24', roughness: 0.34, metalness: 0.22 });
  const brushedMat = new THREE.MeshStandardMaterial({
    color: '#d4dbe3',
    map: textures.brushedStainlessMap,
    roughnessMap: textures.brushedStainlessRoughness,
    bumpMap: textures.brushedStainlessBump,
    bumpScale: 0.22,
    roughness: 0.58,
    metalness: 0.72,
  });
  const castIronMat = new THREE.MeshStandardMaterial({
    color: '#252b34',
    bumpMap: textures.castIronBump,
    bumpScale: 0.6,
    roughness: 0.72,
    metalness: 0.35,
  });
  const steelMat = new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.22, metalness: 0.92 });
  const chromeMat = new THREE.MeshStandardMaterial({ color: '#e5ebf2', roughness: 0.12, metalness: 0.96 });
  const darkSteelMat = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.36, metalness: 0.82 });
  const blueLocLineMat = new THREE.MeshStandardMaterial({ color: '#1d4ed8', roughness: 0.34, metalness: 0.15 });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: '#dbeafe',
    transparent: true,
    opacity: 0.22,
    roughness: 0.08,
    metalness: 0.05,
    depthWrite: false,
  });
  const ledMat = new THREE.MeshStandardMaterial({
    color: '#f8fafc',
    emissive: '#f1f5f9',
    emissiveIntensity: 0.95,
    roughness: 0.2,
  });

  const spec = MILL_3X_RIG_SPEC;

  // --- 1. Grounded Cast-Iron Machine Base & Lower Coolant Pan ---
  const structureGroup = new THREE.Group();
  structureGroup.name = 'vf2-castings';
  root.add(structureGroup);

  const baseFoot = new THREE.Mesh(new THREE.BoxGeometry(580, 148, 460), castIronMat);
  baseFoot.position.set(0, -288, -60);
  baseFoot.receiveShadow = true;
  baseFoot.castShadow = true;
  structureGroup.add(baseFoot);

  // Interior chip pan floor at Y = -215
  const chipPan = new THREE.Mesh(new THREE.BoxGeometry(668, 12, 540), darkSteelMat);
  chipPan.position.set(0, spec.chamberBottomY, -20);
  chipPan.receiveShadow = true;
  structureGroup.add(chipPan);

  // Grounded rear vertical column (Z ∈ [-280, -140], resting firmly on base!)
  const columnBody = new THREE.Mesh(new THREE.BoxGeometry(196, 560, 140), castIronMat);
  columnBody.position.set(0, 68, -210);
  columnBody.castShadow = true;
  columnBody.receiveShadow = true;
  structureGroup.add(columnBody);

  // Twin vertical chrome Z-axis linear rails + ballscrew mounted on front face of column
  for (const rx of [-58, 58]) {
    const zRail = new THREE.Mesh(new THREE.BoxGeometry(16, 460, 14), chromeMat);
    zRail.position.set(rx, 108, -135);
    zRail.castShadow = true;
    structureGroup.add(zRail);
  }
  const zScrew = new THREE.Mesh(new THREE.CylinderGeometry(10, 10, 460, 18), chromeMat);
  zScrew.position.set(0, 108, -134);
  structureGroup.add(zScrew);

  // Z-axis servo motor perched atop column with Haas red endcap
  const zServo = new THREE.Mesh(new THREE.CylinderGeometry(24, 24, 58, 20), charcoalMat);
  zServo.position.set(0, 366, -198);
  structureGroup.add(zServo);
  const zServoCap = new THREE.Mesh(new THREE.CylinderGeometry(22, 22, 10, 20), haasRedMat);
  zServoCap.position.set(0, 398, -198);
  structureGroup.add(zServoCap);

  // Dynamic telescoping stainless Z-way covers
  const zWayUpper = new THREE.Mesh(new THREE.BoxGeometry(158, 1, 10), brushedMat);
  const zWayLower = new THREE.Mesh(new THREE.BoxGeometry(158, 1, 10), brushedMat);
  structureGroup.add(zWayUpper, zWayLower);

  // --- 2. 20-Pocket Side-Mount Tool Changer (SMTC) bolted rigidly to left side of column ---
  const smtcGroup = new THREE.Group();
  smtcGroup.name = 'vf2-smtc-carousel';
  smtcGroup.position.set(spec.smtcCenterX, spec.smtcCenterY, spec.smtcCenterZ);
  root.add(smtcGroup);

  const smtcBracket = new THREE.Mesh(new THREE.BoxGeometry(120, 48, 92), castIronMat);
  smtcBracket.position.set(82, 0, -90);
  smtcBracket.castShadow = true;
  smtcGroup.add(smtcBracket);

  const smtcHousing = new THREE.Mesh(new THREE.CylinderGeometry(spec.smtcRadiusMm + 12, spec.smtcRadiusMm + 12, 34, 32), charcoalMat);
  smtcHousing.rotation.x = Math.PI / 2;
  smtcHousing.position.z = -24;
  smtcHousing.castShadow = true;
  smtcGroup.add(smtcHousing);

  const smtcRedRing = new THREE.Mesh(new THREE.TorusGeometry(spec.smtcRadiusMm + 8, 4.5, 10, 36), haasRedMat);
  smtcRedRing.position.z = -6;
  smtcGroup.add(smtcRedRing);

  const smtcDisc = new THREE.Group();
  smtcGroup.add(smtcDisc);
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI * 2) / 12;
    const pocket = new THREE.Mesh(new THREE.CylinderGeometry(11, 13, 28, 14), darkSteelMat);
    pocket.rotation.z = a;
    pocket.position.set(Math.cos(a) * (spec.smtcRadiusMm - 10), Math.sin(a) * (spec.smtcRadiusMm - 10), 4);
    smtcDisc.add(pocket);
    const stub = new THREE.Mesh(new THREE.CylinderGeometry(6, 8, 22, 10), i < 5 ? steelMat : charcoalMat);
    stub.rotation.z = a;
    stub.position.set(Math.cos(a) * (spec.smtcRadiusMm + 10), Math.sin(a) * (spec.smtcRadiusMm + 10), 4);
    smtcDisc.add(stub);
  }

  // --- 3. Moving Z-Axis Spindle Head (fixed X=0, Z=0 above workpiece!) ---
  const spindleHeadGroup = new THREE.Group();
  spindleHeadGroup.name = 'vf2-spindle-head';
  root.add(spindleHeadGroup);

  const headCasting = new THREE.Mesh(new THREE.BoxGeometry(148, 168, 152), charcoalMat);
  headCasting.position.set(0, 198, -56);
  headCasting.castShadow = true;
  headCasting.receiveShadow = true;
  spindleHeadGroup.add(headCasting);

  // Off-white Haas front shroud + signature red stripe
  const headShroud = new THREE.Mesh(new THREE.BoxGeometry(152, 136, 98), offWhiteMat);
  headShroud.position.set(0, 212, -2);
  headShroud.castShadow = true;
  spindleHeadGroup.add(headShroud);

  const headRedStripe = new THREE.Mesh(new THREE.BoxGeometry(154, 14, 102), haasRedMat);
  headRedStripe.position.set(0, 162, -2);
  spindleHeadGroup.add(headRedStripe);

  // 4 bearing trucks on Z-rails
  for (const tx of [-58, 58]) {
    for (const ty of [136, 250]) {
      const truck = new THREE.Mesh(new THREE.BoxGeometry(30, 32, 24), darkSteelMat);
      truck.position.set(tx, ty, -124);
      spindleHeadGroup.add(truck);
    }
  }

  // Heavy cylindrical spindle cartridge nose
  const spindleCartridge = new THREE.Mesh(new THREE.CylinderGeometry(42, 46, 56, 32), darkSteelMat);
  spindleCartridge.position.set(0, 120, 0);
  spindleCartridge.castShadow = true;
  spindleHeadGroup.add(spindleCartridge);

  const spindleCollarRing = new THREE.Mesh(new THREE.CylinderGeometry(36, 38, 10, 32), steelMat);
  spindleCollarRing.position.set(0, 88, 0);
  spindleHeadGroup.add(spindleCollarRing);

  // Rotating CAT40 toolholder rotor (active tool tip sits strictly at local (0, 0, 0)!)
  const spindleRotor = new THREE.Group();
  spindleRotor.name = 'vf2-spindle-rotor';
  spindleHeadGroup.add(spindleRotor);

  // Dual blue Loc-Line coolant nozzles targeting active tool tip
  const nozzleTips: [THREE.Vector3, THREE.Vector3] = [
    new THREE.Vector3(-42, 110, 24),
    new THREE.Vector3(42, 110, 24),
  ];
  for (const sx of [-1, 1]) {
    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(sx * 48, 108, 22),
      new THREE.Vector3(sx * 42, 58, 26),
      new THREE.Vector3(sx * 24, 18, 14),
    );
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 14, 3.2, 8, false), blueLocLineMat);
    spindleHeadGroup.add(tube);
  }

  // --- 4. Moving Y-Saddle + X T-Slot Table + Kurt D688 Vise + Workpiece Mount ---
  const yWaysGroup = new THREE.Group();
  structureGroup.add(yWaysGroup);
  for (const rx of [-110, 110]) {
    const yRail = new THREE.Mesh(new THREE.BoxGeometry(16, 14, 390), chromeMat);
    yRail.position.set(rx, -198, -10);
    yWaysGroup.add(yRail);
  }
  const yScrew = new THREE.Mesh(new THREE.CylinderGeometry(9, 9, 390, 16), chromeMat);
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

  // 5 dark machined T-slots across table top
  const tSlotsGroup = new THREE.Group();
  xTableGroup.add(tSlotsGroup);
  for (let i = -2; i <= 2; i++) {
    const slot = new THREE.Mesh(new THREE.BoxGeometry(spec.tableWidthMm - 8, 3, 9), castIronMat);
    slot.position.set(0, spec.tableThicknessMm / 2 - 0.5, i * 36);
    tSlotsGroup.add(slot);
  }

  // Kurt D688 Precision Vise anchored cleanly atop T-slot table
  const viseGroup = new THREE.Group();
  viseGroup.name = 'kurt-d688-vise';
  xTableGroup.add(viseGroup);

  const viseBase = new THREE.Mesh(new THREE.BoxGeometry(176, spec.viseBaseHeightMm, 198), darkSteelMat);
  viseBase.castShadow = true;
  viseBase.receiveShadow = true;
  viseGroup.add(viseBase);

  const fixedJaw = new THREE.Mesh(new THREE.BoxGeometry(158, spec.jawHeightMm, 26), castIronMat);
  fixedJaw.castShadow = true;
  viseGroup.add(fixedJaw);

  const movableJaw = new THREE.Mesh(new THREE.BoxGeometry(158, spec.jawHeightMm, 26), castIronMat);
  movableJaw.castShadow = true;
  viseGroup.add(movableJaw);

  const viseScrew = new THREE.Mesh(new THREE.CylinderGeometry(11, 11, 34, 6), steelMat);
  viseScrew.rotation.x = Math.PI / 2;
  viseGroup.add(viseScrew);

  const leftParallel = new THREE.Mesh(new THREE.BoxGeometry(150, spec.viseParallelHeightMm, 10), steelMat);
  const rightParallel = new THREE.Mesh(new THREE.BoxGeometry(150, spec.viseParallelHeightMm, 10), steelMat);
  viseGroup.add(leftParallel, rightParallel);

  // Workpiece mount group at WCS G54 origin (top-center of stock = (0, 0, 0)!)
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

  // Exterior shell panels hidden during cutaway mode
  const extShell = new THREE.Group();
  extShell.name = 'vf2-exterior-shell';
  cabinetGroup.add(extShell);

  const rearLower = new THREE.Mesh(new THREE.BoxGeometry(730, 210, 22), charcoalMat);
  rearLower.position.set(0, -257, spec.chamberBackZ - 14);
  const rearUpper = new THREE.Mesh(new THREE.BoxGeometry(730, 532, 22), offWhiteMat);
  rearUpper.position.set(0, 108, spec.chamberBackZ - 14);
  extShell.add(rearLower, rearUpper);

  for (const sx of [-1, 1]) {
    const sideLower = new THREE.Mesh(new THREE.BoxGeometry(22, 210, 560), charcoalMat);
    sideLower.position.set(sx * (spec.chamberHalfX + 18), -257, -20);
    const sideUpper = new THREE.Mesh(new THREE.BoxGeometry(22, 532, 560), offWhiteMat);
    sideUpper.position.set(sx * (spec.chamberHalfX + 18), 108, -20);
    const sideStripe = new THREE.Mesh(new THREE.BoxGeometry(24, 16, 540), haasRedMat);
    sideStripe.position.set(sx * (spec.chamberHalfX + 18), 286, -28);
    extShell.add(sideLower, sideUpper, sideStripe);
  }

  // Sealed roof deck
  const roof = new THREE.Mesh(new THREE.BoxGeometry(734, 24, 570), offWhiteMat);
  roof.position.set(0, spec.chamberTopY + 18, -20);
  extShell.add(roof);

  // Front lower apron + upper header w/ Haas red stripe (offset clear of frontHeader to avoid z-fighting)
  const frontApron = new THREE.Mesh(new THREE.BoxGeometry(734, 148, 22), charcoalMat);
  frontApron.position.set(0, -288, spec.chamberFrontZ);
  const frontHeader = new THREE.Mesh(new THREE.BoxGeometry(734, 92, 22), offWhiteMat);
  frontHeader.position.set(0, spec.chamberTopY - 22, spec.chamberFrontZ);
  const headerRed = new THREE.Mesh(new THREE.BoxGeometry(738, 16, 10), haasRedMat);
  headerRed.position.set(0, spec.chamberTopY - 56, spec.chamberFrontZ + 16);
  extShell.add(frontApron, frontHeader, headerRed);

  // Twin animated sliding glass front doors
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
    const handle = new THREE.Mesh(new THREE.BoxGeometry(8, 108, 10), steelMat);
    handle.position.set(sx * 18, 60, spec.chamberFrontZ - 2);
    dGrp.add(frameTop, frameBot, frameOuter, pane, handle);
    extShell.add(dGrp);
  }

  // Right-side Haas NGC Operator Pendant + LCD + 3D MPG Handwheel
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
  const mpgWheel = new THREE.Mesh(new THREE.CylinderGeometry(20, 20, 8, 24), steelMat);
  mpgWheel.rotation.x = Math.PI / 2;
  mpgWheel.position.set(36, -68, 22);
  pendantGroup.add(pendArm, pendBox, pendScreen, pendRedBar, mpgWheel);

  // --- Dynamic state ---
  let curStation = -1;
  let curX = 0;
  let curY = 0;
  let curZ = 25;
  let doorOpen = true;
  let doorSlide = 1;
  let cabinetVisible = true;
  let cutaway = false;
  const tipWorld = new THREE.Vector3(0, 25, 0);

  const syncAxes = () => {
    // Workpiece translates opposite to WCS X/Y so active cut is ALWAYS under world spindle (0, z, 0)
    ySaddleGroup.position.z = curY;
    xTableGroup.position.x = -curX;
    spindleHeadGroup.position.y = curZ;

    tipWorld.set(0, curZ, 0);
    nozzleTips[0].set(-24, curZ + 18, 14);
    nozzleTips[1].set(24, curZ + 18, 14);

    // Dynamic Z-axis telescoping stainless way covers above & below spindle head
    const headTopY = curZ + 282;
    const headBotY = curZ + 114;
    const upSpan = Math.max(12, 342 - headTopY);
    zWayUpper.scale.set(1, upSpan, 1);
    zWayUpper.position.set(0, headTopY + upSpan / 2, -134);
    const lowSpan = Math.max(12, headBotY - (-186));
    zWayLower.scale.set(1, lowSpan, 1);
    zWayLower.position.set(0, -186 + lowSpan / 2, -134);

    // Dynamic Y-axis telescoping stainless way covers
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
    spindleRotor.add(buildCat40ToolAssembly(specTool));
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
      // Subtle idle rotation on SMTC indicator only when tool changed? Keep grounded & crisp.
      smtcDisc.rotation.z = -((curStation - 1) * Math.PI * 2) / 12;
    },
    dispose() {
      disposeObjectTree(root);
      lcdTex.dispose();
      textures.dispose();
    },
  };
}
