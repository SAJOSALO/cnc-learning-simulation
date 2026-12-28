import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { MachineProfile } from '@/data/schemas/machine.schema';
import type { MaterialISO } from '@/data/schemas/material.schema';
import type { CylinderStockSpec } from '@/data/schemas/stock.schema';
import type { TurretSlot } from '@/data/schemas/tooling.schema';
import type { CollisionEvent } from '@/engine/collision-detection/latheCollision';
import { isoPointToThree } from '@/engine/kinematics/isoToThree';
import {
  applyLatheBedRoll,
  getCuttingPlaneGroupRotationX,
  shouldAutoRetractTailstock,
  type TailstockMode,
} from '@/engine/kinematics/latheRigDimensions';
import { computeChipVisualParams } from '@/engine/material-removal/chipModel';
import type { LatheProfilePayload } from '@/engine/material-removal/contracts';
import type { MotionSegment } from '@/engine/motion-planner';
import { createChipParticleSystem, type ChipParticleSystemHandle } from './chipParticleSystem';
import { createCoolantStreamSystem, type CoolantStreamHandle } from './scene-look/coolantStreamSystem';
import { createInfiniteCadGrid } from './scene-look/infiniteGrid';
import { createLatheMachineRig, type LatheMachineRig } from './scene-look/latheMachineBuilder';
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
  readonly tipZMm: number;
}

export interface ViewportToolMotionState {
  readonly xRadMm: number;
  readonly zMm: number;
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
  readonly stock: CylinderStockSpec;
  readonly material: MaterialISO;
  readonly turretSlots: readonly TurretSlot[];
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
  private readonly machineRig: LatheMachineRig;
  private readonly toolpathOverlay: ToolpathOverlayHandle;
  private readonly chipSystem: ChipParticleSystemHandle;
  private readonly coolantSystem: CoolantStreamHandle;
  private readonly sectionPlane = new THREE.Plane(new THREE.Vector3(0, 0, -1), 0);
  private readonly wcsTriad: THREE.Group;
  private readonly resizeObserver: ResizeObserver;

  private workpieceMesh: THREE.Mesh | null = null;
  private rawGhostMesh: THREE.Mesh | null = null;
  private lastPayload: LatheProfilePayload | null = null;
  private currentMaterial: MaterialISO;
  private currentMachine: MachineProfile;
  private currentStock: CylinderStockSpec;
  private currentSlots: readonly TurretSlot[];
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
  private showChips = true;
  private tailstockMode: TailstockMode = 'auto';
  private autoCamera = false;
  private sectionEnabled = false;
  private tipWorld = new THREE.Vector3(0, 12, -16);
  private lastToolState: ViewportToolMotionState = {
    xRadMm: 32,
    zMm: 21,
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
    // Initial 'general' showcase view framing Photo 2 full CNC lathe cabinet
    this.camera.position.set(360, 145, 1020);

    this.renderer.setSize(width, height, false);
    this.env = setupStudioEnvironment(this.scene, this.renderer, options.quality);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.075;
    this.controls.target.set(-75, -70, -15);
    this.controls.minDistance = 24;
    this.controls.maxDistance = 2200;
    this.controls.update();

    this.grid = createInfiniteCadGrid(-362);
    this.scene.add(this.grid);

    this.materialSet = createTurningMaterialSet();
    this.machineRig = createLatheMachineRig(options.machine, options.stock, options.turretSlots);
    this.scene.add(this.machineRig.root);

    this.coolantSystem = createCoolantStreamSystem();
    this.scene.add(this.coolantSystem.group);

    this.chipSystem = createChipParticleSystem(QUALITY_CONFIGS[options.quality].maxChips);
    this.scene.add(this.chipSystem.group);

    this.toolpathOverlay = createToolpathOverlay();
    this.scene.add(this.toolpathOverlay.group);

    this.wcsTriad = this.buildWcsTriad();
    this.wcsTriad.rotation.x = getCuttingPlaneGroupRotationX(options.machine.turretSide ?? 'rear');
    this.scene.add(this.wcsTriad);

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    this.startLoop();
  }

  private buildWcsTriad(): THREE.Group {
    const g = new THREE.Group();
    const makeArrow = (dir: THREE.Vector3, color: string) =>
      new THREE.ArrowHelper(dir.normalize(), new THREE.Vector3(0, 0, 0), 22, color, 5, 2.6);
    // In cuttingPlaneGroup local coords: ISO +Z -> +X (blue), ISO +X -> +Y (red), ISO +Y -> +Z (green)
    g.add(makeArrow(new THREE.Vector3(1, 0, 0), '#3b82f6'));
    g.add(makeArrow(new THREE.Vector3(0, 1, 0), '#ef4444'));
    g.add(makeArrow(new THREE.Vector3(0, 0, 1), '#22c55e'));
    return g;
  }

  private handleResize(): void {
    if (this.disposed) return;
    const width = Math.max(this.container.clientWidth, 1);
    const height = Math.max(this.container.clientHeight, 1);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  }

  private computeTipWorld(xRadMm: number, zMm: number, side: 'rear' | 'front'): THREE.Vector3 {
    const rolled = applyLatheBedRoll(isoPointToThree({ x: xRadMm, y: 0, z: zMm }, 'lathe', side), side);
    return new THREE.Vector3(rolled.x, rolled.y, rolled.z);
  }

  updateConfig(
    machine: MachineProfile,
    stock: CylinderStockSpec,
    material: MaterialISO,
    slots: readonly TurretSlot[],
  ): void {
    const side = machine.turretSide ?? 'rear';
    this.currentMachine = machine;
    this.currentStock = stock;
    this.currentMaterial = material;
    this.currentSlots = slots;
    this.machineRig.updateStockMount(stock);
    this.machineRig.updateTurretSide(side);
    this.wcsTriad.rotation.x = getCuttingPlaneGroupRotationX(side);
    this.chipSystem.reset();
    this.rebuildRawGhost(stock);
    if (this.lastPayload) {
      this.setWorkpiecePayload(this.lastPayload);
    }
  }

  private rebuildRawGhost(stock: CylinderStockSpec): void {
    if (this.rawGhostMesh) {
      this.scene.remove(this.rawGhostMesh);
      this.rawGhostMesh.geometry.dispose();
      (this.rawGhostMesh.material as THREE.Material).dispose();
      this.rawGhostMesh = null;
    }
    const geo = new THREE.CylinderGeometry(stock.diameter / 2, stock.diameter / 2, stock.length, 40, 1, true);
    geo.rotateZ(Math.PI / 2);
    const centerZ = stock.endAllowance - stock.length / 2;
    geo.translate(centerZ, 0, 0);
    const mat = new THREE.MeshBasicMaterial({
      color: '#64748b',
      wireframe: true,
      transparent: true,
      opacity: 0.12,
      depthWrite: false,
    });
    this.rawGhostMesh = new THREE.Mesh(geo, mat);
    this.rawGhostMesh.visible = this.showStock;
    this.scene.add(this.rawGhostMesh);
  }

  setWorkpiecePayload(payload: LatheProfilePayload): void {
    this.lastPayload = payload;
    const segs = QUALITY_CONFIGS[this.currentQuality].radialSegments;
    const geo = buildWorkpieceGeometry(payload, this.currentMaterial, segs);

    if (!this.workpieceMesh) {
      this.workpieceMesh = new THREE.Mesh(geo, this.materialSet.workpieceMaterial);
      this.workpieceMesh.castShadow = true;
      this.workpieceMesh.receiveShadow = true;
      this.workpieceMesh.name = 'lathe-workpiece';
      this.scene.add(this.workpieceMesh);
    } else {
      this.workpieceMesh.geometry.dispose();
      this.workpieceMesh.geometry = geo;
    }
    this.workpieceMesh.rotation.x = this.sectionEnabled ? 0 : this.spindleAngle;
    this.workpieceMesh.visible = this.showMaterialRemoval;
  }

  setToolpaths(segments: readonly MotionSegment[]): void {
    this.toolpathOverlay.updatePaths(segments, this.currentMachine.turretSide ?? 'rear');
  }

  setCollisions(collisions: readonly CollisionEvent[]): void {
    this.toolpathOverlay.updateCollisions(collisions, this.currentMachine.turretSide ?? 'rear');
  }

  setToolState(state: ViewportToolMotionState): void {
    this.lastToolState = state;
    const side = this.currentMachine.turretSide ?? 'rear';
    this.machineRig.setActiveTool(state.station, this.currentSlots);
    this.machineRig.setToolPositionWcs(state.xRadMm, state.zMm, side);
    this.spindleRpm = state.rpm;
    this.spindleActive = state.spindleOn && state.rpm > 0;
    this.coolantActive = state.coolantOn;

    this.tipWorld.copy(this.computeTipWorld(state.xRadMm, state.zMm, side));

    const autoRetract = shouldAutoRetractTailstock(this.currentStock, state.activeToolRole);
    this.machineRig.setTailstockTarget(!autoRetract, this.tailstockMode);
  }

  /** Direct zero-React-render position update used during smooth rAF playback interpolation. */
  setInterpolatedTip(xRadMm: number, zMm: number): void {
    const side = this.currentMachine.turretSide ?? 'rear';
    this.machineRig.setToolPositionWcs(xRadMm, zMm, side);
    this.tipWorld.copy(this.computeTipWorld(xRadMm, zMm, side));
  }

  setTailstockMode(mode: TailstockMode): void {
    this.tailstockMode = mode;
    const autoRetract = shouldAutoRetractTailstock(this.currentStock, this.lastToolState.activeToolRole);
    this.machineRig.setTailstockTarget(!autoRetract, mode);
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
    if (tool === 'pan') {
      this.controls.mouseButtons.LEFT = THREE.MOUSE.PAN;
    } else {
      this.controls.mouseButtons.LEFT = THREE.MOUSE.ROTATE;
    }
  }

  setSectionEnabled(enabled: boolean): void {
    this.sectionEnabled = enabled;
    const planes = enabled ? [this.sectionPlane] : [];
    this.materialSet.setClippingPlanes(planes);
    if (enabled) {
      this.machineRig.chuckGroup.rotation.x = 0;
      if (this.workpieceMesh) this.workpieceMesh.rotation.x = 0;
    } else {
      this.machineRig.chuckGroup.rotation.x = this.spindleAngle;
      if (this.workpieceMesh) this.workpieceMesh.rotation.x = this.spindleAngle;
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
    if (flags.machine !== undefined) this.machineRig.root.visible = flags.machine;
    if (flags.cabinet !== undefined) this.machineRig.setCabinetVisible(flags.cabinet);
    if (flags.doorOpen !== undefined) this.machineRig.setDoorOpen(flags.doorOpen);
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
    switch (view) {
      case 'general':
        this.machineRig.setCutawayMode(false);
        this.camera.position.set(360, 145, 1020);
        this.controls.target.set(-75, -70, -15);
        break;
      case 'cut':
        // Photo 1 exact straight-on machining chamber view framing probe, chuck, BMT turret, and tailstock
        this.machineRig.setCutawayMode(true);
        this.camera.position.set(14, 34, 435);
        this.controls.target.set(-40, 18, -28);
        break;
      case 'front':
        // Elevated axial view clearing foreground tailstock to inspect 35° slant plane down spindle
        this.machineRig.setCutawayMode(true);
        this.camera.position.set(275, 142, 42);
        this.controls.target.set(-35, 12, -26);
        break;
      case 'top':
        this.machineRig.setCutawayMode(true);
        this.camera.position.set(-15, 420, 45);
        this.controls.target.set(-15, 0, -35);
        break;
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

      if (this.spindleActive && !this.sectionEnabled) {
        const visualRadPerSec = Math.min(14, (this.spindleRpm / 120) * Math.PI * 0.45);
        this.spindleAngle += visualRadPerSec * dt;
        this.machineRig.chuckGroup.rotation.x = this.spindleAngle;
        if (this.workpieceMesh) {
          this.workpieceMesh.rotation.x = this.spindleAngle;
        }
      }

      this.machineRig.update(dt);

      this.coolantSystem.update(
        dt,
        this.coolantActive && this.machineRig.root.visible,
        this.machineRig.getNozzleTipPositions(),
        this.tipWorld,
        this.spindleActive,
      );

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
        this.machineRig.getTrayFloorY(),
        this.showChips,
      );

      if (this.autoCamera) {
        const target = new THREE.Vector3(this.tipWorld.x - 10, this.tipWorld.y * 0.35 + 8, this.tipWorld.z * 0.35);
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
          tipZMm: this.lastToolState.zMm,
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
    if (this.workpieceMesh) {
      this.workpieceMesh.geometry.dispose();
    }
    if (this.rawGhostMesh) {
      this.rawGhostMesh.geometry.dispose();
      (this.rawGhostMesh.material as THREE.Material).dispose();
    }
    this.grid.geometry.dispose();
    (this.grid.material as THREE.Material).dispose();
    this.materialSet.dispose();
    this.machineRig.dispose();
    this.coolantSystem.dispose();
    this.chipSystem.dispose();
    this.toolpathOverlay.dispose();
    this.env.dispose();
    this.renderer.dispose();
  }
}
