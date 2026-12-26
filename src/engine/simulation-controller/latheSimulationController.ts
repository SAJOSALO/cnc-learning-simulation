import type { MachineProfile } from '../../data/schemas/machine.schema';
import type { MaterialISO } from '../../data/schemas/material.schema';
import type { CylinderStockSpec } from '../../data/schemas/stock.schema';
import {
  resolveHolderById,
  resolveInsertById,
  resolveSpecialToolById,
} from '../../data/tools/seedTools';
import type { TurretSlot } from '../../data/schemas/tooling.schema';
import { detectSegmentCollisions, type CollisionEvent } from '../collision-detection/latheCollision';
import { defaultFormulaRegistry } from '../formulas';
import { parseLatheGcode, type Diagnostic } from '../gcode-parser';
import {
  LatheRadialProfile,
  type ActiveLatheToolParams,
  type LatheProfileSnapshot,
} from '../material-removal/latheRadialProfile';
import type { LatheProfilePayload } from '../material-removal/contracts';
import { planLatheMotion, type MotionPlan, type MotionSegment } from '../motion-planner';
import type { ImaginaryTipQuadrant } from '../tool-geometry/types';

export interface ManufacturingAnalytics {
  readonly currentSegmentIndex: number;
  readonly totalSegments: number;
  readonly activeLine: number;
  readonly activeStation: number;
  readonly activeOperationLabel: string;
  readonly currentXRadMm: number;
  readonly currentZMm: number;
  readonly activeDiameterMm: number;
  readonly cycleTimeSec: number;
  readonly totalPlanTimeSec: number;
  readonly cuttingTimeSec: number;
  readonly rapidTimeSec: number;
  readonly removedVolumeCm3: number;
  readonly remainingStockPct: number;
  readonly instantMrrCm3Min: number;
  readonly avgMrrCm3Min: number;
  readonly vcMMin: number;
  readonly rpm: number;
  readonly feedMmRev: number;
  readonly feedRateMmMin: number;
  readonly depthOfCutMm: number;
  readonly noseRadiusMm: number;
  readonly coolantOn: boolean;
  readonly spindleDir: 'off' | 'cw' | 'ccw';
  readonly spindleMode: 'rpm' | 'css';
  readonly kcMpa: number;
  readonly machineEfficiency: number;
  readonly estimatedCuttingPowerKw: number;
  readonly estimatedMotorPowerKw: number;
  readonly idealRaUm: number;
  readonly idealRmaxUm: number;
  readonly toolChanges: number;
  readonly collisionCount: number;
  readonly collisions: readonly CollisionEvent[];
}

interface SimulationCheckpoint {
  readonly segmentIndex: number;
  readonly profile: LatheProfileSnapshot;
  readonly cuttingTimeSec: number;
  readonly rapidTimeSec: number;
  readonly toolChanges: number;
  readonly lastStation: number;
  readonly collisions: readonly CollisionEvent[];
}

export interface SimulationSessionConfig {
  readonly gcode: string;
  readonly machine: MachineProfile;
  readonly stock: CylinderStockSpec;
  readonly material: MaterialISO;
  readonly turretSlots: readonly TurretSlot[];
  readonly profileDzMm?: number;
  readonly checkpointInterval?: number;
}

/**
 * Deterministic CNC Lathe Simulation Controller using event sourcing + periodic checkpoints.
 * `stepBackward()` restores the nearest preceding checkpoint and deterministically replays
 * forward to `index - 1`, guaranteeing 100% bit-exact reversibility.
 */
export class LatheSimulationController {
  readonly config: SimulationSessionConfig;
  readonly diagnostics: readonly Diagnostic[];
  readonly hasParseErrors: boolean;
  readonly plan: MotionPlan;
  readonly profile: LatheRadialProfile;

  private readonly checkpointInterval: number;
  private readonly checkpoints: SimulationCheckpoint[] = [];
  private readonly toolMap = new Map<number, ActiveLatheToolParams>();
  private readonly toolNoseMap = new Map<number, { re: number; quadrant: ImaginaryTipQuadrant }>();

  private currentSegmentIndex = -1; // -1 = initial raw stock before segment 0
  private cuttingTimeSec = 0;
  private rapidTimeSec = 0;
  private toolChanges = 0;
  private lastStation = 1;
  private collisions: CollisionEvent[] = [];
  private lastInstantMrrCm3Min = 0;
  private lastDepthOfCutMm = 0;

  constructor(config: SimulationSessionConfig) {
    this.config = config;
    this.checkpointInterval = Math.max(4, config.checkpointInterval ?? 8);
    this.buildToolMaps(config.turretSlots);

    const parsed = parseLatheGcode(config.gcode, {
      xProgrammingMode: config.machine.xProgrammingMode ?? 'diameter',
      initialMaxRpm: config.machine.maxRpm,
      turretStations: config.machine.turretStations ?? 12,
      homePositionMm: { x: Math.max(config.stock.diameter * 0.75 + 25, 45), z: config.stock.endAllowance + 40 },
    });

    this.diagnostics = parsed.diagnostics;
    this.hasParseErrors = parsed.hasErrors;

    this.plan = planLatheMotion(parsed.program, {
      turretSide: config.machine.turretSide ?? 'rear',
      maxMachineRpm: config.machine.maxRpm,
      rapidSpeedMmMin: config.machine.maxRapidMmMin,
      homePositionMm: { x: Math.max(config.stock.diameter * 0.75 + 25, 45), z: config.stock.endAllowance + 40 },
      getToolNoseRadius: (st) => this.toolNoseMap.get(st) ?? { re: 0.4, quadrant: 3 },
    });

    this.profile = new LatheRadialProfile(config.stock, config.profileDzMm ?? 0.15);
    this.saveCheckpoint();
  }

  private buildToolMaps(slots: readonly TurretSlot[]): void {
    for (const slot of slots) {
      if (slot.kind === 'iso-assembly') {
        const ins = resolveInsertById(slot.insertId);
        const hld = resolveHolderById(slot.holderId);
        this.toolMap.set(slot.station, {
          role: slot.role,
          noseRadiusMm: ins?.RE ?? 0.4,
          isInternal: hld?.isInternal ?? slot.role === 'boring',
        });
        this.toolNoseMap.set(slot.station, {
          re: ins?.RE ?? 0.4,
          quadrant: (hld?.imaginaryTipQuadrant ?? 3) as ImaginaryTipQuadrant,
        });
      } else {
        const spc = resolveSpecialToolById(slot.specialToolId);
        this.toolMap.set(slot.station, {
          role: slot.role,
          noseRadiusMm: spc?.RE ?? 0.15,
          bladeWidthMm: spc?.bladeWidthMm,
          drillDiameterMm: spc?.DC,
          drillPointAngleDeg: spc?.pointAngleDeg,
          isInternal: slot.role === 'drilling' || slot.role === 'boring',
        });
        this.toolNoseMap.set(slot.station, {
          re: spc?.RE ?? 0.15,
          quadrant: (spc?.imaginaryTipQuadrant ?? 3) as ImaginaryTipQuadrant,
        });
      }
    }
  }

  private getActiveTool(station: number): ActiveLatheToolParams {
    return (
      this.toolMap.get(station) ?? {
        role: 'external-turning',
        noseRadiusMm: 0.4,
        isInternal: false,
      }
    );
  }

  private saveCheckpoint(): void {
    // Only keep checkpoints at ascending segment indices
    if (
      this.checkpoints.length > 0 &&
      this.checkpoints[this.checkpoints.length - 1].segmentIndex >= this.currentSegmentIndex
    ) {
      return;
    }
    this.checkpoints.push({
      segmentIndex: this.currentSegmentIndex,
      profile: this.profile.captureSnapshot(),
      cuttingTimeSec: this.cuttingTimeSec,
      rapidTimeSec: this.rapidTimeSec,
      toolChanges: this.toolChanges,
      lastStation: this.lastStation,
      collisions: [...this.collisions],
    });
  }

  private restoreCheckpoint(cp: SimulationCheckpoint): void {
    this.currentSegmentIndex = cp.segmentIndex;
    this.profile.restoreSnapshot(cp.profile);
    this.cuttingTimeSec = cp.cuttingTimeSec;
    this.rapidTimeSec = cp.rapidTimeSec;
    this.toolChanges = cp.toolChanges;
    this.lastStation = cp.lastStation;
    this.collisions = [...cp.collisions];
    this.lastInstantMrrCm3Min = 0;
    this.lastDepthOfCutMm = 0;
  }

  reset(): void {
    this.checkpoints.length = 0;
    this.profile.reset();
    this.currentSegmentIndex = -1;
    this.cuttingTimeSec = 0;
    this.rapidTimeSec = 0;
    this.toolChanges = 0;
    this.lastStation = 1;
    this.collisions = [];
    this.lastInstantMrrCm3Min = 0;
    this.lastDepthOfCutMm = 0;
    this.saveCheckpoint();
  }

  stepForward(): boolean {
    const nextIdx = this.currentSegmentIndex + 1;
    if (nextIdx >= this.plan.segments.length) return false;
    this.executeSegment(this.plan.segments[nextIdx]);
    this.currentSegmentIndex = nextIdx;
    if ((nextIdx + 1) % this.checkpointInterval === 0 || nextIdx === this.plan.segments.length - 1) {
      this.saveCheckpoint();
    }
    return true;
  }

  /**
   * Bit-exact deterministic step backward via checkpoint restore + forward replay.
   */
  stepBackward(): boolean {
    if (this.currentSegmentIndex < 0) return false;
    const targetIdx = this.currentSegmentIndex - 1;
    this.seekToSegment(targetIdx);
    return true;
  }

  seekToSegment(targetIdx: number): void {
    const clamped = Math.max(-1, Math.min(this.plan.segments.length - 1, targetIdx));
    if (clamped === this.currentSegmentIndex) return;

    if (clamped < this.currentSegmentIndex) {
      // Find nearest checkpoint <= clamped
      let chosen = this.checkpoints[0];
      for (const cp of this.checkpoints) {
        if (cp.segmentIndex <= clamped) {
          chosen = cp;
        } else {
          break;
        }
      }
      // Trim checkpoints past chosen so future seeks stay clean
      while (
        this.checkpoints.length > 0 &&
        this.checkpoints[this.checkpoints.length - 1].segmentIndex > chosen.segmentIndex
      ) {
        this.checkpoints.pop();
      }
      this.restoreCheckpoint(chosen);
    }

    while (this.currentSegmentIndex < clamped) {
      this.stepForward();
    }
  }

  seekToTime(timeSec: number): void {
    const clampedT = Math.max(0, Math.min(this.plan.totalDurationSec, timeSec));
    if (clampedT <= 0) {
      this.seekToSegment(-1);
      return;
    }
    let idx = -1;
    for (let i = 0; i < this.plan.segments.length; i++) {
      if (this.plan.segments[i].endTimeSec <= clampedT + 1e-6) {
        idx = i;
      } else {
        idx = i;
        break;
      }
    }
    this.seekToSegment(idx);
  }

  private executeSegment(seg: MotionSegment): void {
    const tool = this.getActiveTool(seg.station);

    if (seg.kind === 'tool-change') {
      if (seg.station !== this.lastStation) {
        this.toolChanges++;
        this.lastStation = seg.station;
      }
      this.lastInstantMrrCm3Min = 0;
      return;
    }

    // Detect collisions against BEFORE-cut profile
    const newCollisions = detectSegmentCollisions(seg, this.profile, tool, this.config.machine);
    if (newCollisions.length > 0) {
      this.collisions.push(...newCollisions);
    }

    if (seg.kind === 'rapid' || seg.kind === 'home') {
      this.rapidTimeSec += seg.durationSec;
      this.lastInstantMrrCm3Min = 0;
      this.lastDepthOfCutMm = 0;
      return;
    }

    if (seg.kind === 'linear' || seg.kind === 'arc' || seg.kind === 'thread') {
      this.cuttingTimeSec += seg.durationSec;
      if (seg.spindleDir !== 'off' && seg.rpm > 0) {
        const pts = seg.pathPoints ?? [
          { x: seg.startX, z: seg.startZ },
          { x: seg.endX, z: seg.endZ },
        ];
        const res = this.profile.applySweep(pts, tool, seg.feedMmRev, seg.kind === 'thread', false);
        const removedCm3 = res.removedVolumeMm3 / 1000;
        const durMin = seg.durationSec / 60;
        this.lastInstantMrrCm3Min = durMin > 1e-6 ? removedCm3 / durMin : 0;
        this.lastDepthOfCutMm = res.maxDepthOfCutMm;
      } else {
        this.lastInstantMrrCm3Min = 0;
        this.lastDepthOfCutMm = 0;
      }
    }
  }

  getCurrentSegment(): MotionSegment | undefined {
    return this.currentSegmentIndex >= 0 ? this.plan.segments[this.currentSegmentIndex] : undefined;
  }

  getAnalytics(): ManufacturingAnalytics {
    const seg = this.getCurrentSegment();
    const removedCm3 = this.profile.getRemovedVolumeMm3() / 1000;
    const initialCm3 = Math.max(this.profile.getInitialVolumeMm3() / 1000, 1e-6);
    const remainingPct = Math.max(0, Math.min(100, ((initialCm3 - removedCm3) / initialCm3) * 100));
    const activeLine = seg?.line ?? 1;
    const activeStation = seg?.station ?? 1;
    const tool = this.getActiveTool(activeStation);
    const activeX = seg?.endX ?? this.config.stock.diameter / 2 + 12;
    const activeZ = seg?.endZ ?? this.config.stock.endAllowance + 20;
    const activeDiameter = Math.max(0.5, activeX * 2);
    const vc = seg?.vcMMin ?? 0;
    const rpm = seg?.rpm ?? 0;
    const fRev = seg?.feedMmRev ?? 0;
    const vf = seg?.feedRateMmMin ?? 0;
    const cycleTimeSec = seg?.endTimeSec ?? 0;
    const avgMrr = this.cuttingTimeSec > 1e-6 ? removedCm3 / (this.cuttingTimeSec / 60) : 0;

    let pc = 0;
    let pm = 0;
    let ra = 0;
    let rmax = 0;
    if (seg && (seg.kind === 'linear' || seg.kind === 'arc' || seg.kind === 'thread') && this.lastDepthOfCutMm > 0) {
      pc = defaultFormulaRegistry.evaluate('turning.cutting_power', {
        ap: Math.max(0.05, this.lastDepthOfCutMm),
        f: Math.max(0.01, fRev),
        Vc: Math.max(0, vc),
        kc: this.config.material.kcRefMpa,
      }).value;
      pm = defaultFormulaRegistry.evaluate('turning.motor_power', {
        Pc: pc,
        eta: this.config.machine.efficiency,
      }).value;
    }
    if (fRev > 0 && tool.noseRadiusMm > 0) {
      ra = defaultFormulaRegistry.evaluate('turning.surface_roughness_ra', {
        f: fRev,
        re: tool.noseRadiusMm,
      }).value;
      rmax = defaultFormulaRegistry.evaluate('turning.surface_roughness_rmax', {
        f: fRev,
        re: tool.noseRadiusMm,
      }).value;
    }

    return {
      currentSegmentIndex: this.currentSegmentIndex,
      totalSegments: this.plan.segments.length,
      activeLine,
      activeStation,
      activeOperationLabel: seg?.operationLabel ?? 'Listo',
      currentXRadMm: activeX,
      currentZMm: activeZ,
      activeDiameterMm: activeDiameter,
      cycleTimeSec,
      totalPlanTimeSec: this.plan.totalDurationSec,
      cuttingTimeSec: this.cuttingTimeSec,
      rapidTimeSec: this.rapidTimeSec,
      removedVolumeCm3: removedCm3,
      remainingStockPct: remainingPct,
      instantMrrCm3Min: this.lastInstantMrrCm3Min,
      avgMrrCm3Min: avgMrr,
      vcMMin: vc,
      rpm,
      feedMmRev: fRev,
      feedRateMmMin: vf,
      depthOfCutMm: this.lastDepthOfCutMm,
      noseRadiusMm: tool.noseRadiusMm,
      coolantOn: seg?.coolantOn ?? false,
      spindleDir: seg?.spindleDir ?? 'off',
      spindleMode: seg?.spindleMode ?? 'rpm',
      kcMpa: this.config.material.kcRefMpa,
      machineEfficiency: this.config.machine.efficiency,
      estimatedCuttingPowerKw: pc,
      estimatedMotorPowerKw: pm,
      idealRaUm: ra,
      idealRmaxUm: rmax,
      toolChanges: this.toolChanges,
      collisionCount: this.collisions.length,
      collisions: [...this.collisions],
    };
  }

  getRenderPayload(cloneForTransfer = false): LatheProfilePayload {
    return this.profile.toRenderPayload(cloneForTransfer);
  }
}
