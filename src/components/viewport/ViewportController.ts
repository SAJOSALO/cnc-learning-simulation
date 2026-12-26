import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { MachineProfile } from '@/data/schemas/machine.schema';
import type { MaterialISO } from '@/data/schemas/material.schema';
import type { CylinderStockSpec } from '@/data/schemas/stock.schema';
import type { TurretSlot } from '@/data/schemas/tooling.schema';
import type { CollisionEvent } from '@/engine/collision-detection/latheCollision';
import type { LatheProfilePayload } from '@/engine/material-removal/contracts';
import type { MotionSegment } from '@/engine/motion-planner';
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
  private readonly sectionPlane = new THREE.Plane(new THREE.Vector3(0, 0, -1), 0);
  private readonly wcsTriad: THREE.Group;
  private readonly resizeObserver: ResizeObserver;

  private workpieceMesh: THREE.Mesh | null = null;
  private rawGhostMesh: THREE.Mesh | null = null;
  private lastPayload: LatheProfilePayload | null = null;
  private currentMaterial: MaterialISO;
  private currentMachine: MachineProfile;
  private currentSlots: readonly TurretSlot[];
  private currentQuality: RenderQualityPreset;
  private onHudUpdate?: (hud: ViewportHudState) => void;

  private rafId = 0;
  private lastFrameTime = performance.now();
  private lastHudEmit = 0;
  private spindleRpm = 0;
  private spindleActive = false;
  private showStock = true;
  private showMaterialRemoval = true;
  private autoCamera = false;
  private sectionEnabled = false;
  private tipWorld = new THREE.Vector3(0, 20, 0);
  private disposed = false;

  constructor(canvas: HTMLCanvasElement, container: HTMLElement, options: ViewportSceneOptions) {
    this.container = container;
    this.currentMaterial = options.material;
    this.currentMachine = options.machine;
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
    this.camera = new THREE.PerspectiveCamera(34, width / height, 0.5, 4000);
    this.camera.position.set(115, 102, 225);

    this.renderer.setSize(width, height, false);
    this.env = setupStudioEnvironment(this.scene, this.renderer, options.quality);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.075;
    this.controls.target.set(-28, 6, 0);
    this.controls.minDistance = 28;
    this.controls.maxDistance = 900;
    this.controls.update();

    this.grid = createInfiniteCadGrid(-132);
    this.scene.add(this.grid);

    this.materialSet = createTurningMaterialSet();
    this.machineRig = createLatheMachineRig(options.machine, options.stock, options.turretSlots);
    this.scene.add(this.machineRig.root);

    this.toolpathOverlay = createToolpathOverlay();
    this.scene.add(this.toolpathOverlay.group);

    // Subtle WCS origin triad at datum Z=0 (X red, Y green, Z blue in ISO mapping)
    this.wcsTriad = this.buildWcsTriad();
    this.scene.add(this.wcsTriad);

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    this.startLoop();
  }

  private buildWcsTriad(): THREE.Group {
    const g = new THREE.Group();
    const makeArrow = (dir: THREE.Vector3, color: string) =>
      new THREE.ArrowHelper(dir.normalize(), new THREE.Vector3(0, 0, 0), 22, color, 5, 2.6);
    // Lathe rear: ISO +Z -> Three +X (blue), ISO +X -> Three +Y (red), ISO +Y -> Three +Z (green)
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

  updateConfig(machine: MachineProfile, stock: CylinderStockSpec, material: MaterialISO, slots: readonly TurretSlot[]): void {
    this.currentMachine = machine;
    this.currentMaterial = material;
    this.currentSlots = slots;
    this.machineRig.updateStockMount(stock);
    this.machineRig.updateTurretSide(machine.turretSide ?? 'rear');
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
      opacity: 0.14,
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
    this.workpieceMesh.visible = this.showMaterialRemoval;
  }

  setToolpaths(segments: readonly MotionSegment[]): void {
    this.toolpathOverlay.updatePaths(segments, this.currentMachine.turretSide ?? 'rear');
  }

  setCollisions(collisions: readonly CollisionEvent[]): void {
    this.toolpathOverlay.updateCollisions(collisions, this.currentMachine.turretSide ?? 'rear');
  }

  setToolState(xRadMm: number, zMm: number, station: number, rpm: number, spindleOn: boolean, coolantOn: boolean): void {
    const side = this.currentMachine.turretSide ?? 'rear';
    this.machineRig.setActiveTool(station, this.currentSlots);
    this.machineRig.setToolPositionWcs(xRadMm, zMm, side);
    this.machineRig.setCoolant(coolantOn);
    this.spindleRpm = rpm;
    this.spindleActive = spindleOn && rpm > 0;
    this.tipWorld.set(zMm, side === 'front' ? -xRadMm : xRadMm, 0);
  }

  setQuality(preset: RenderQualityPreset): void {
    this.currentQuality = preset;
    this.env.applyQuality(this.renderer, preset);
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
    if (this.workpieceMesh) {
      // Slightly rotate to show clean cutaway interior facing camera
      this.workpieceMesh.rotation.x = 0;
    }
  }

  setVisibility(flags: {
    stock?: boolean;
    toolpaths?: boolean;
    materialRemoval?: boolean;
    machine?: boolean;
    collisions?: boolean;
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
    if (flags.collisions !== undefined) this.toolpathOverlay.setShowCollisions(flags.collisions);
  }

  setAutoCamera(enabled: boolean): void {
    this.autoCamera = enabled;
  }

  setQuickView(view: QuickCameraView): void {
    switch (view) {
      case 'general':
        this.camera.position.set(115, 102, 225);
        this.controls.target.set(-28, 6, 0);
        break;
      case 'cut':
        this.camera.position.set(22, 34, 145);
        this.controls.target.set(-18, 12, 0);
        break;
      case 'front':
        this.camera.position.set(190, 26, 0);
        this.controls.target.set(-20, 4, 0);
        break;
      case 'top':
        this.camera.position.set(-20, 265, 12);
        this.controls.target.set(-20, 0, 0);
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

      const dt = Math.min(0.05, (now - this.lastFrameTime) / 1000);
      this.lastFrameTime = now;

      // Visual chuck & workpiece rotation proportional to spindle RPM (capped smoothly to avoid aliasing)
      if (this.spindleActive) {
        const visualRadPerSec = Math.min(14, (this.spindleRpm / 120) * Math.PI * 0.45);
        this.machineRig.chuckGroup.rotation.x += visualRadPerSec * dt;
        if (this.workpieceMesh && !this.sectionEnabled) {
          this.workpieceMesh.rotation.x += visualRadPerSec * dt;
        }
      }

      if (this.autoCamera) {
        const target = new THREE.Vector3(this.tipWorld.x - 10, this.tipWorld.y * 0.35 + 8, 0);
        this.controls.target.lerp(target, Math.min(1, dt * 3.0));
      }

      this.controls.update();
      this.renderer.render(this.scene, this.camera);

      // Throttled HUD projection sync (~20 Hz max)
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
    this.toolpathOverlay.dispose();
    this.env.dispose();
    this.renderer.dispose();
  }
}
