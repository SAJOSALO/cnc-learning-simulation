import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { MachineProfile } from '@/data/schemas/machine.schema';
import type { MaterialISO } from '@/data/schemas/material.schema';
import type { CylinderStockSpec, StockSpec } from '@/data/schemas/stock.schema';
import type { MillToolSpec, TurretSlot } from '@/data/schemas/tooling.schema';
import { DEFAULT_MILL_TOOLS } from '@/data/tools/millSeedTools';
import type { CollisionEvent } from '@/engine/collision-detection/latheCollision';
import { isoPointToThree } from '@/engine/kinematics/isoToThree';
import {
  applyLatheBedRoll,
  getCuttingPlaneGroupRotationX,
  shouldAutoRetractTailstock,
  type TailstockMode,
} from '@/engine/kinematics/latheRigDimensions';
import { computeChipVisualParams } from '@/engine/material-removal/chipModel';
import type { WorkpieceRenderPayload } from '@/engine/material-removal/contracts';
import type { MotionSegment } from '@/engine/motion-planner';
import { createChipParticleSystem, type ChipParticleSystemHandle } from './chipParticleSystem';
import { buildMillHeightfieldGeometry } from './millHeightfieldMeshBuilder';
import { buildVoxelSurfaceNetsGeometry } from './millVoxelMeshBuilder';
import { createCoolantStreamSystem, type CoolantStreamHandle } from './scene-look/coolantStreamSystem';
import { createInfiniteCadGrid } from './scene-look/infiniteGrid';
import { createLatheMachineRig, type LatheMachineRig } from './scene-look/latheMachineBuilder';
import { createMill3xMachineRig, type Mill3xMachineRig } from './scene-look/mill3xMachineBuilder';
import { createMill5xMachineRig, type Mill5xMachineRig } from './scene-look/mill5xMachineBuilder';
import {
  QUALITY_CONFIGS,
  setupStudioEnvironment,
  type RenderQualityPreset,
  type StudioEnvironmentHandle,
} from './scene-look/studioEnvironment';
import { createTurningMaterialSet, type TurningMaterialSet } from './scene-look/turningMaterial';
import { createToolpathOverlay, type ToolpathOverlayHandle } from './toolpathOverlay';
import { buildWorkpieceGeometry } from './workpieceMeshBuilder';

export type QuickCameraView = 'general' | 'cut' | 'front' | 'top';
export type ViewportInteractionTool = 'select' | 'orbit' | 'pan';

export interface ViewportHudState {
  readonly quaternion: [number, number, number, number];
  readonly tipScreenX: number;
  readonly tipScreenY: number;
  readonly tipVisible: boolean;
  readonly mmPerPx: number;
  readonly tipXRadMm: number;
  readonly tipYMm?: number;
  readonly tipZMm: number;
  readonly tipADeg?: number;
  readonly tipCDeg?: number;
}

export interface ViewportToolMotionState {
  readonly xRadMm: number;
  readonly yMm?: number;
  readonly zMm: number;
  readonly aDeg?: number;
  readonly cDeg?: number;
  readonly station: number;
  readonly rpm: number;
  readonly spindleOn: boolean;
  readonly coolantOn: boolean;
  readonly isCutting: boolean;
  readonly instantMrrCm3Min: number;
  readonly feedMmRev: number;
  readonly depthOfCutMm: number;
  readonly vcMMin: number;
  readonly activeToolRole?: string;
}

export interface ViewportSceneOptions {
  readonly machine: MachineProfile;
  readonly stock: StockSpec;
  readonly material: MaterialISO;
  readonly turretSlots: readonly TurretSlot[];
  readonly millTools?: readonly MillToolSpec[];
  readonly quality: RenderQualityPreset;
  onHudUpdate?: (hud: ViewportHudState) => void;
}

export class ViewportController {
  private readonly container: HTMLElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly controls: OrbitControls;
  private readonly env: StudioEnvironmentHandle;
  private readonly grid: THREE.Mesh;
  private readonly materialSet: TurningMaterialSet;
  private readonly millWorkpieceMaterial: THREE.MeshStandardMaterial;
  private readonly toolpathOverlay: ToolpathOverlayHandle;
  private readonly chipSystem: ChipParticleSystemHandle;
  private readonly coolantSystem: CoolantStreamHandle;
  private readonly sectionPlane = new THREE.Plane(new THREE.Vector3(0, 0, -1), 0);
  private readonly wcsTriad: THREE.Group;
  private readonly resizeObserver: ResizeObserver;

  private latheRig: LatheMachineRig | null = null;
  private mill3xRig: Mill3xMachineRig | null = null;
  private mill5xRig: Mill5xMachineRig | null = null;
  private workpieceMesh: THREE.Mesh | null = null;
  private rawGhostMesh: THREE.Mesh | null = null;
  private lastPayload: WorkpieceRenderPayload | null = null;
  private currentMaterial: MaterialISO;
  private currentMachine: MachineProfile;
  private currentStock: StockSpec;
  private currentSlots: readonly TurretSlot[];
  private currentMillTools: readonly MillToolSpec[];
  private currentQuality: RenderQualityPreset;
  private onHudUpdate?: (hud: ViewportHudState) => void;

  private rafId = 0;
  private lastFrameTime = performance.now();
  private lastHudEmit = 0;
  private spindleAngle = 0;
  private spindleRpm = 0;
  private spindleActive = false;
  private coolantActive = false;
  private showStock = true;
  private showMaterialRemoval = true;
  private showMachine = true;
  private showCabinet = true;
  private showDoorOpen = true;
  private showChips = true;
  private tailstockMode: TailstockMode = 'auto';
  private autoCamera = false;
  private sectionEnabled = false;
  private tipWorld = new THREE.Vector3(0, 12, -16);
  private lastToolState: ViewportToolMotionState = {
    xRadMm: 32,
    yMm: 0,
    zMm: 21,
    aDeg: 0,
    cDeg: 0,
    station: 1,
    rpm: 0,
    spindleOn: false,
    coolantOn: false,
    isCutting: false,
    instantMrrCm3Min: 0,
    feedMmRev: 0,
    depthOfCutMm: 0,
    vcMMin: 0,
  };
  private disposed = false;

  constructor(canvas: HTMLCanvasElement, container: HTMLElement, options: ViewportSceneOptions) {
    this.container = container;
    this.currentMaterial = options.material;
    this.currentMachine = options.machine;
    this.currentStock = options.stock;
    this.currentSlots = options.turretSlots;
    this.currentMillTools = options.millTools ?? DEFAULT_MILL_TOOLS;
    this.currentQuality = options.quality;
    this.onHudUpdate = options.onHudUpdate;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });

    this.scene = new THREE.Scene();
    const width = Math.max(container.clientWidth, 1);
    const height = Math.max(container.clientHeight, 1);
    this.camera = new THREE.PerspectiveCamera(34, width / height, 0.5, 5000);

    this.renderer.setSize(width, height, false);
    this.env = setupStudioEnvironment(this.scene, this.renderer, options.quality);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.075;
    this.controls.minDistance = 24;
    this.controls.maxDistance = 2500;

    this.grid = createInfiniteCadGrid(-362);
    this.scene.add(this.grid);

    this.materialSet = createTurningMaterialSet();
    this.millWorkpieceMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      metalness: 0.84,
      roughness: 0.34,
      side: THREE.FrontSide,
      clipShadows: true,
    });

    this.coolantSystem = createCoolantStreamSystem();
    this.scene.add(this.coolantSystem.group);

    this.chipSystem = createChipParticleSystem(QUALITY_CONFIGS[options.quality].maxChips);
    this.scene.add(this.chipSystem.group);

    this.toolpathOverlay = createToolpathOverlay();
    this.wcsTriad = this.buildWcsTriad();

    this.mountRigForMachine(options.machine, options.stock);
    this.setQuickView('general');

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    this.startLoop();
  }

  private getActiveMountParent(): THREE.Object3D {
    if (this.currentMachine.kind === 'mill-5-axis' && this.mill5xRig) {
      return this.mill5xRig.workpieceMountGroup;
    }
    if (this.currentMachine.kind === 'mill-3-axis' && this.mill3xRig) {
      return this.mill3xRig.workpieceMountGroup;
    }
    return this.scene;
  }

  private attachMountedObjects(parent: THREE.Object3D): void {
    parent.add(this.toolpathOverlay.group);
    parent.add(this.wcsTriad);
    if (this.rawGhostMesh) parent.add(this.rawGhostMesh);
    if (this.workpieceMesh) parent.add(this.workpieceMesh);
  }

  private disposeActiveRigs(): void {
    this.scene.add(this.toolpathOverlay.group);
    this.scene.add(this.wcsTriad);
    if (this.rawGhostMesh) this.scene.add(this.rawGhostMesh);
    if (this.workpieceMesh) this.scene.add(this.workpieceMesh);

    if (this.latheRig) {
      this.scene.remove(this.latheRig.root);
      this.latheRig.dispose();
      this.latheRig = null;
    }
    if (this.mill3xRig) {
      this.scene.remove(this.mill3xRig.root);
      this.mill3xRig.dispose();
      this.mill3xRig = null;
    }
    if (this.mill5xRig) {
      this.scene.remove(this.mill5xRig.root);
      this.mill5xRig.dispose();
      this.mill5xRig = null;
    }
  }

  private mountRigForMachine(machine: MachineProfile, stock: StockSpec): void {
    this.disposeActiveRigs();
    this.currentMachine = machine;
    this.currentStock = stock;

    if (machine.kind === 'mill-5-axis' && stock.kind === 'block') {
      this.mill5xRig = createMill5xMachineRig(machine, stock, this.currentMillTools);
      this.mill5xRig.root.visible = this.showMachine;
      this.mill5xRig.setCabinetVisible(this.showCabinet);
      this.mill5xRig.setDoorOpen(this.showDoorOpen);
      this.scene.add(this.mill5xRig.root);
      this.wcsTriad.rotation.set(0, 0, 0);
      this.refreshWcsTriadArrows('mill-5-axis');
    } else if (machine.kind === 'mill-3-axis' && stock.kind === 'block') {
      this.mill3xRig = createMill3xMachineRig(machine, stock, this.currentMillTools);
      this.mill3xRig.root.visible = this.showMachine;
      this.mill3xRig.setCabinetVisible(this.showCabinet);
      this.mill3xRig.setDoorOpen(this.showDoorOpen);
      this.scene.add(this.mill3xRig.root);
      this.wcsTriad.rotation.set(0, 0, 0);
      this.refreshWcsTriadArrows('mill-3-axis');
    } else {
      const cylStock: CylinderStockSpec =
        stock.kind === 'cylinder'
          ? stock
          : { kind: 'cylinder', materialId: stock.materialId, diameter: 40, length: 100, clampedLength: 30, endAllowance: 1, innerDiameter: 0 };
      this.latheRig = createLatheMachineRig(machine, cylStock, this.currentSlots);
      this.latheRig.root.visible = this.showMachine;
      this.latheRig.setCabinetVisible(this.showCabinet);
      this.latheRig.setDoorOpen(this.showDoorOpen);
      this.scene.add(this.latheRig.root);
      this.wcsTriad.rotation.x = getCuttingPlaneGroupRotationX(machine.turretSide ?? 'rear');
      this.refreshWcsTriadArrows('lathe');
    }

    this.attachMountedObjects(this.getActiveMountParent());
    this.rebuildRawGhost(stock);
  }

  private buildWcsTriad(): THREE.Group {
    const g = new THREE.Group();
    g.name = 'wcs-triad';
    return g;
  }

  private refreshWcsTriadArrows(kind: 'lathe' | 'mill-3-axis' | 'mill-5-axis'): void {
    this.wcsTriad.clear();
    const makeArrow = (dir: THREE.Vector3, color: string) =>
      new THREE.ArrowHelper(dir.normalize(), new THREE.Vector3(0, 0, 0), 22, color, 5, 2.6);
    if (kind === 'lathe') {
      this.wcsTriad.add(makeArrow(new THREE.Vector3(1, 0, 0), '#3b82f6'));
      this.wcsTriad.add(makeArrow(new THREE.Vector3(0, 1, 0), '#ef4444'));
      this.wcsTriad.add(makeArrow(new THREE.Vector3(0, 0, 1), '#22c55e'));
    } else {
      this.wcsTriad.add(makeArrow(new THREE.Vector3(1, 0, 0), '#ef4444'));
      this.wcsTriad.add(makeArrow(new THREE.Vector3(0, 0, -1), '#22c55e'));
      this.wcsTriad.add(makeArrow(new THREE.Vector3(0, 1, 0), '#3b82f6'));
    }
  }

  private handleResize(): void {
    if (this.disposed) return;
    const width = Math.max(this.container.clientWidth, 1);
    const height = Math.max(this.container.clientHeight, 1);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  }

  private computeTipWorld(xMm: number, yMm: number, zMm: number): THREE.Vector3 {
    if (this.currentMachine.kind === 'mill-5-axis' && this.mill5xRig) {
      return this.mill5xRig.getTipWorldPosition().clone();
    }
    if (this.currentMachine.kind === 'mill-3-axis') {
      return new THREE.Vector3(0, zMm, 0);
    }
    const side = this.currentMachine.turretSide ?? 'rear';
    const rolled = applyLatheBedRoll(isoPointToThree({ x: xMm, y: yMm, z: zMm }, 'lathe', side), side);
    return new THREE.Vector3(rolled.x, rolled.y, rolled.z);
  }

  updateConfig(
    machine: MachineProfile,
    stock: StockSpec,
    material: MaterialISO,
    slots: readonly TurretSlot[],
    millTools?: readonly MillToolSpec[],
  ): void {
    const machineChanged = machine.kind !== this.currentMachine.kind || machine.id !== this.currentMachine.id;
    this.currentMaterial = material;
    this.currentSlots = slots;
    if (millTools) this.currentMillTools = millTools;
    this.chipSystem.reset();

    if (machineChanged) {
      this.lastPayload = null;
      if (this.workpieceMesh) {
        this.workpieceMesh.parent?.remove(this.workpieceMesh);
        this.workpieceMesh.geometry.dispose();
        this.workpieceMesh = null;
      }
      this.mountRigForMachine(machine, stock);
      this.setQuickView('general');
      return;
    }

    this.currentMachine = machine;
    this.currentStock = stock;
    if (machine.kind === 'lathe' && stock.kind === 'cylinder' && this.latheRig) {
      const side = machine.turretSide ?? 'rear';
      this.latheRig.updateStockMount(stock);
      this.latheRig.updateTurretSide(side);
      this.wcsTriad.rotation.x = getCuttingPlaneGroupRotationX(side);
    } else if (machine.kind === 'mill-3-axis' && stock.kind === 'block' && this.mill3xRig) {
      this.mill3xRig.updateStockMount(stock);
    } else if (machine.kind === 'mill-5-axis' && stock.kind === 'block' && this.mill5xRig) {
      this.mill5xRig.updateStockMount(stock);
    }

    this.rebuildRawGhost(stock);
    if (this.lastPayload) {
      this.setWorkpiecePayload(this.lastPayload);
    }
  }

  private rebuildRawGhost(stock: StockSpec): void {
    if (this.rawGhostMesh) {
      this.rawGhostMesh.parent?.remove(this.rawGhostMesh);
      this.rawGhostMesh.geometry.dispose();
      (this.rawGhostMesh.material as THREE.Material).dispose();
      this.rawGhostMesh = null;
    }

    let geo: THREE.BufferGeometry;
    if (stock.kind === 'block') {
      geo = new THREE.BoxGeometry(stock.width, stock.height, stock.depth);
      geo.translate(0, -stock.height / 2, 0);
    } else {
      geo = new THREE.CylinderGeometry(stock.diameter / 2, stock.diameter / 2, stock.length, 40, 1, true);
      geo.rotateZ(Math.PI / 2);
      const centerZ = stock.endAllowance - stock.length / 2;
      geo.translate(centerZ, 0, 0);
    }

    const mat = new THREE.MeshBasicMaterial({
      color: '#64748b',
      wireframe: true,
      transparent: true,
      opacity: 0.14,
      depthWrite: false,
    });
    this.rawGhostMesh = new THREE.Mesh(geo, mat);
    this.rawGhostMesh.visible = this.showStock;
    this.getActiveMountParent().add(this.rawGhostMesh);
  }

  setWorkpiecePayload(payload: WorkpieceRenderPayload): void {
    if (payload.kind === 'lathe-profile' && this.currentMachine.kind !== 'lathe') return;
    if (payload.kind === 'heightfield-chunks' && this.currentMachine.kind !== 'mill-3-axis') return;
    if (payload.kind === 'voxel-chunks' && this.currentMachine.kind !== 'mill-5-axis') return;
    this.lastPayload = payload;

    let geo: THREE.BufferGeometry;
    let targetMat: THREE.Material;
    if (payload.kind === 'lathe-profile') {
      const segs = QUALITY_CONFIGS[this.currentQuality].radialSegments;
      geo = buildWorkpieceGeometry(payload, this.currentMaterial, segs);
      targetMat = this.materialSet.workpieceMaterial;
    } else if (payload.kind === 'heightfield-chunks') {
      geo = buildMillHeightfieldGeometry(payload, this.currentMaterial);
      targetMat = this.millWorkpieceMaterial;
    } else {
      geo = buildVoxelSurfaceNetsGeometry(payload, this.currentMaterial);
      targetMat = this.millWorkpieceMaterial;
    }

    if (!this.workpieceMesh) {
      this.workpieceMesh = new THREE.Mesh(geo, targetMat);
      this.workpieceMesh.castShadow = true;
      this.workpieceMesh.receiveShadow = true;
      this.workpieceMesh.name = 'cnc-workpiece';
      this.getActiveMountParent().add(this.workpieceMesh);
    } else {
      this.workpieceMesh.geometry.dispose();
      this.workpieceMesh.geometry = geo;
      this.workpieceMesh.material = targetMat;
      if (this.workpieceMesh.parent !== this.getActiveMountParent()) {
        this.getActiveMountParent().add(this.workpieceMesh);
      }
    }

    if (this.currentMachine.kind === 'lathe') {
      this.workpieceMesh.rotation.x = this.sectionEnabled ? 0 : this.spindleAngle;
    } else {
      this.workpieceMesh.rotation.set(0, 0, 0);
    }
    this.workpieceMesh.visible = this.showMaterialRemoval;
  }

  setToolpaths(segments: readonly MotionSegment[]): void {
    this.toolpathOverlay.updatePaths(segments, this.currentMachine.turretSide ?? 'rear', this.currentMachine.kind);
  }

  setCollisions(collisions: readonly CollisionEvent[]): void {
    this.toolpathOverlay.updateCollisions(collisions, this.currentMachine.turretSide ?? 'rear', this.currentMachine.kind);
  }

  setToolState(state: ViewportToolMotionState): void {
    this.lastToolState = state;
    this.spindleRpm = state.rpm;
    this.spindleActive = state.spindleOn && state.rpm > 0;
    this.coolantActive = state.coolantOn;

    if (this.currentMachine.kind === 'mill-5-axis' && this.mill5xRig) {
      const y = state.yMm ?? 0;
      const aRad = ((state.aDeg ?? 0) * Math.PI) / 180;
      const cRad = ((state.cDeg ?? 0) * Math.PI) / 180;
      this.mill5xRig.setActiveTool(state.station, this.currentMillTools);
      this.mill5xRig.setPoseWcs(state.xRadMm, y, state.zMm, aRad, cRad);
      this.tipWorld.copy(this.mill5xRig.getTipWorldPosition());
    } else if (this.currentMachine.kind === 'mill-3-axis' && this.mill3xRig) {
      const y = state.yMm ?? 0;
      this.mill3xRig.setActiveTool(state.station, this.currentMillTools);
      this.mill3xRig.setPoseWcs(state.xRadMm, y, state.zMm);
      this.tipWorld.copy(this.computeTipWorld(state.xRadMm, y, state.zMm));
    } else if (this.latheRig && this.currentStock.kind === 'cylinder') {
      const side = this.currentMachine.turretSide ?? 'rear';
      this.latheRig.setActiveTool(state.station, this.currentSlots);
      this.latheRig.setToolPositionWcs(state.xRadMm, state.zMm, side);
      this.tipWorld.copy(this.computeTipWorld(state.xRadMm, 0, state.zMm));
      const autoRetract = shouldAutoRetractTailstock(this.currentStock, state.activeToolRole);
      this.latheRig.setTailstockTarget(!autoRetract, this.tailstockMode);
    }
  }

  setTailstockMode(mode: TailstockMode): void {
    this.tailstockMode = mode;
    if (this.latheRig && this.currentStock.kind === 'cylinder') {
      const autoRetract = shouldAutoRetractTailstock(this.currentStock, this.lastToolState.activeToolRole);
      this.latheRig.setTailstockTarget(!autoRetract, mode);
    }
  }

  setQuality(preset: RenderQualityPreset): void {
    this.currentQuality = preset;
    this.env.applyQuality(this.renderer, preset);
    this.chipSystem.setCapacity(QUALITY_CONFIGS[preset].maxChips);
    if (this.lastPayload) {
      this.setWorkpiecePayload(this.lastPayload);
    }
  }

  setInteractionTool(tool: ViewportInteractionTool): void {
    this.controls.mouseButtons.LEFT = tool === 'pan' ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE;
  }

  setSectionEnabled(enabled: boolean): void {
    this.sectionEnabled = enabled;
    const planes = enabled ? [this.sectionPlane] : [];
    this.materialSet.setClippingPlanes(planes);
    this.millWorkpieceMaterial.clippingPlanes = planes;
    this.millWorkpieceMaterial.needsUpdate = true;
    if (this.latheRig) {
      this.latheRig.chuckGroup.rotation.x = enabled ? 0 : this.spindleAngle;
      if (this.workpieceMesh) this.workpieceMesh.rotation.x = enabled ? 0 : this.spindleAngle;
    }
  }

  setVisibility(flags: {
    stock?: boolean;
    toolpaths?: boolean;
    materialRemoval?: boolean;
    machine?: boolean;
    cabinet?: boolean;
    doorOpen?: boolean;
    collisions?: boolean;
    chips?: boolean;
  }): void {
    if (flags.stock !== undefined) {
      this.showStock = flags.stock;
      if (this.rawGhostMesh) this.rawGhostMesh.visible = flags.stock;
    }
    if (flags.toolpaths !== undefined) this.toolpathOverlay.setShowPaths(flags.toolpaths);
    if (flags.materialRemoval !== undefined) {
      this.showMaterialRemoval = flags.materialRemoval;
      if (this.workpieceMesh) this.workpieceMesh.visible = flags.materialRemoval;
    }
    if (flags.machine !== undefined) {
      this.showMachine = flags.machine;
      if (this.latheRig) this.latheRig.root.visible = flags.machine;
      if (this.mill3xRig) this.mill3xRig.root.visible = flags.machine;
      if (this.mill5xRig) this.mill5xRig.root.visible = flags.machine;
    }
    if (flags.cabinet !== undefined) {
      this.showCabinet = flags.cabinet;
      this.latheRig?.setCabinetVisible(flags.cabinet);
      this.mill3xRig?.setCabinetVisible(flags.cabinet);
      this.mill5xRig?.setCabinetVisible(flags.cabinet);
    }
    if (flags.doorOpen !== undefined) {
      this.showDoorOpen = flags.doorOpen;
      this.latheRig?.setDoorOpen(flags.doorOpen);
      this.mill3xRig?.setDoorOpen(flags.doorOpen);
      this.mill5xRig?.setDoorOpen(flags.doorOpen);
    }
    if (flags.collisions !== undefined) this.toolpathOverlay.setShowCollisions(flags.collisions);
    if (flags.chips !== undefined) {
      this.showChips = flags.chips;
      if (!flags.chips) this.chipSystem.reset();
    }
  }

  setAutoCamera(enabled: boolean): void {
    this.autoCamera = enabled;
  }

  setQuickView(view: QuickCameraView): void {
    if (this.currentMachine.kind === 'mill-5-axis' && this.mill5xRig) {
      switch (view) {
        case 'general':
          this.mill5xRig.setCutawayMode(false);
          this.mill5xRig.setHeadVisibleForTopView(true);
          this.camera.position.set(600, 260, 1140);
          this.controls.target.set(0, -20, -20);
          break;
        case 'cut':
          this.mill5xRig.setCutawayMode(true);
          this.mill5xRig.setHeadVisibleForTopView(true);
          this.camera.position.set(340, 210, 560);
          this.controls.target.set(-10, -20, -10);
          break;
        case 'front':
          this.mill5xRig.setCutawayMode(true);
          this.mill5xRig.setHeadVisibleForTopView(true);
          this.camera.position.set(0, 40, 450);
          this.controls.target.set(0, -30, 0);
          break;
        case 'top':
          this.mill5xRig.setCutawayMode(true);
          this.mill5xRig.setHeadVisibleForTopView(false);
          this.camera.position.set(0, 290, 22);
          this.controls.target.set(0, -35, 0);
          break;
      }
      this.controls.update();
      return;
    }

    if (this.currentMachine.kind === 'mill-3-axis' && this.mill3xRig) {
      switch (view) {
        case 'general':
          this.mill3xRig.setCutawayMode(false);
          this.mill3xRig.setHeadVisibleForTopView(true);
          this.camera.position.set(560, 260, 1080);
          this.controls.target.set(0, -20, -40);
          break;
        case 'cut':
          this.mill3xRig.setCutawayMode(true);
          this.mill3xRig.setHeadVisibleForTopView(true);
          this.camera.position.set(320, 220, 560);
          this.controls.target.set(-30, 35, -45);
          break;
        case 'front':
          this.mill3xRig.setCutawayMode(true);
          this.mill3xRig.setHeadVisibleForTopView(true);
          this.camera.position.set(0, 60, 420);
          this.controls.target.set(0, 0, -10);
          break;
        case 'top':
          this.mill3xRig.setCutawayMode(true);
          this.mill3xRig.setHeadVisibleForTopView(false);
          this.camera.position.set(0, 280, 18);
          this.controls.target.set(0, -15, 0);
          break;
      }
      this.controls.update();
      return;
    }

    if (this.latheRig) {
      switch (view) {
        case 'general':
          this.latheRig.setCutawayMode(false);
          this.camera.position.set(420, 175, 1180);
          this.controls.target.set(-45, -55, -50);
          break;
        case 'cut':
          this.latheRig.setCutawayMode(true);
          this.camera.position.set(25, 38, 460);
          this.controls.target.set(-30, 18, -35);
          break;
        case 'front':
          this.latheRig.setCutawayMode(true);
          this.camera.position.set(320, 165, 58);
          this.controls.target.set(-20, 18, -38);
          break;
        case 'top':
          this.latheRig.setCutawayMode(true);
          this.camera.position.set(0, 520, 90);
          this.controls.target.set(0, 0, -65);
          break;
      }
    }
    this.controls.update();
  }

  fitView(): void {
    this.setQuickView('general');
  }

  private startLoop(): void {
    const tick = (now: number) => {
      if (this.disposed) return;
      this.rafId = requestAnimationFrame(tick);

      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameTime) / 1000));
      this.lastFrameTime = now;

      if (this.spindleActive) {
        const visualRadPerSec = Math.min(18, (this.spindleRpm / 140) * Math.PI * 0.45);
        this.spindleAngle += visualRadPerSec * dt;
        if (this.latheRig && !this.sectionEnabled) {
          this.latheRig.chuckGroup.rotation.x = this.spindleAngle;
          if (this.workpieceMesh) this.workpieceMesh.rotation.x = this.spindleAngle;
        }
        if (this.mill3xRig) this.mill3xRig.spindleRotor.rotation.y = this.spindleAngle;
        if (this.mill5xRig) this.mill5xRig.spindleRotor.rotation.y = this.spindleAngle;
      }

      this.latheRig?.update(dt);
      this.mill3xRig?.update(dt);
      this.mill5xRig?.update(dt);

      const activeVisible = this.latheRig
        ? this.latheRig.root.visible
        : this.mill3xRig
          ? this.mill3xRig.root.visible
          : (this.mill5xRig?.root.visible ?? false);
      const nozzles = this.latheRig
        ? this.latheRig.getNozzleTipPositions()
        : this.mill3xRig
          ? this.mill3xRig.getNozzleTipPositions()
          : this.mill5xRig?.getNozzleTipPositions();
      const trayY = this.latheRig
        ? this.latheRig.getTrayFloorY()
        : this.mill3xRig
          ? this.mill3xRig.getTrayFloorY()
          : (this.mill5xRig?.getTrayFloorY() ?? -215);

      if (nozzles) {
        this.coolantSystem.update(
          dt,
          this.coolantActive && activeVisible,
          nozzles,
          this.tipWorld,
          this.spindleActive,
        );
      }

      const chipParams = computeChipVisualParams({
        isCutting: this.lastToolState.isCutting,
        spindleActive: this.spindleActive,
        instantMrrCm3Min: this.lastToolState.instantMrrCm3Min,
        feedMmRev: this.lastToolState.feedMmRev,
        depthOfCutMm: this.lastToolState.depthOfCutMm,
        vcMMin: this.lastToolState.vcMMin,
        coolantOn: this.coolantActive,
        isoGroup: this.currentMaterial.isoGroup,
        machinedColorHex: this.currentMaterial.machinedColorHex,
      });
      this.chipSystem.update(
        dt,
        chipParams,
        this.tipWorld,
        this.currentMachine.turretSide ?? 'rear',
        trayY,
        this.showChips,
        this.currentMachine.kind,
      );

      if (this.autoCamera) {
        const target =
          this.currentMachine.kind === 'lathe'
            ? new THREE.Vector3(this.tipWorld.x - 10, this.tipWorld.y * 0.35 + 8, this.tipWorld.z * 0.35)
            : new THREE.Vector3(this.tipWorld.x * 0.3, this.tipWorld.y * 0.3, this.tipWorld.z * 0.3);
        this.controls.target.lerp(target, Math.min(1, dt * 3.0));
      }

      this.controls.update();
      this.renderer.render(this.scene, this.camera);

      if (this.onHudUpdate && now - this.lastHudEmit > 50) {
        this.lastHudEmit = now;
        const proj = this.tipWorld.clone().project(this.camera);
        const w = this.container.clientWidth || 1;
        const h = this.container.clientHeight || 1;
        const dist = this.camera.position.distanceTo(this.controls.target);
        const vFov = (this.camera.fov * Math.PI) / 180;
        const visibleHeightMm = 2 * Math.tan(vFov / 2) * dist;
        const mmPerPx = visibleHeightMm / h;

        this.onHudUpdate({
          quaternion: [
            this.camera.quaternion.x,
            this.camera.quaternion.y,
            this.camera.quaternion.z,
            this.camera.quaternion.w,
          ],
          tipScreenX: (proj.x * 0.5 + 0.5) * w,
          tipScreenY: (-proj.y * 0.5 + 0.5) * h,
          tipVisible: proj.z >= -1 && proj.z <= 1,
          mmPerPx,
          tipXRadMm: this.lastToolState.xRadMm,
          tipYMm: this.lastToolState.yMm,
          tipZMm: this.lastToolState.zMm,
          tipADeg: this.lastToolState.aDeg,
          tipCDeg: this.lastToolState.cDeg,
        });
      }
    };
    this.rafId = requestAnimationFrame(tick);
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    this.resizeObserver.disconnect();
    this.controls.dispose();
    if (this.workpieceMesh) this.workpieceMesh.geometry.dispose();
    if (this.rawGhostMesh) {
      this.rawGhostMesh.geometry.dispose();
      (this.rawGhostMesh.material as THREE.Material).dispose();
    }
    this.grid.geometry.dispose();
    (this.grid.material as THREE.Material).dispose();
    this.materialSet.dispose();
    this.millWorkpieceMaterial.dispose();
    this.disposeActiveRigs();
    this.coolantSystem.dispose();
    this.chipSystem.dispose();
    this.toolpathOverlay.dispose();
    this.env.dispose();
    this.renderer.dispose();
  }
}
