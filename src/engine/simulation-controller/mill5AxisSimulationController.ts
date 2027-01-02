import type { MachineProfile } from '../../data/schemas/machine.schema';
import type { MaterialISO } from '../../data/schemas/material.schema';
import type { BlockStockSpec } from '../../data/schemas/stock.schema';
import type { MillToolSpec } from '../../data/schemas/tooling.schema';
import { DEFAULT_MILL_TOOLS, resolveMillToolByStation } from '../../data/tools/millSeedTools';
import type { CollisionEvent } from '../collision-detection/latheCollision';
import { detectMill5xSegmentCollisions } from '../collision-detection/mill5xCollision';
import { defaultFormulaRegistry } from '../formulas';
import { parseMillGcode, type Diagnostic } from '../gcode-parser';
import type { VoxelChunksPayload } from '../material-removal/contracts';
import {
  Mill5AxisVoxelProfile,
  type Mill5xVoxelSnapshot,
  type Pose5Axis,
} from '../material-removal/mill5xVoxelProfile';
import { planMillMotion, type MotionPlan, type MotionSegment } from '../motion-planner';
import type { ManufacturingAnalytics } from './latheSimulationController';

interface Mill5xCheckpoint {
  readonly segmentIndex: number;
  readonly profile: Mill5xVoxelSnapshot;
  readonly cuttingTimeSec: number;
  readonly rapidTimeSec: number;
  readonly toolChanges: number;
  readonly lastStation: number;
  readonly collisions: readonly CollisionEvent[];
}

export interface Mill5AxisSessionConfig {
  readonly gcode: string;
  readonly machine: MachineProfile;
  readonly stock: BlockStockSpec;
  readonly material: MaterialISO;
  readonly tools?: readonly MillToolSpec[];
  readonly voxelSizeMm?: number;
  readonly checkpointInterval?: number;
}

function interpPose(a: Pose5Axis, b: Pose5Axis, t: number): Pose5Axis {
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t,
    a: a.a + (b.a - a.a) * t,
    c: a.c + (b.c - a.c) * t,
  };
}

function segEndpoints(seg: MotionSegment): [Pose5Axis, Pose5Axis] {
  return [
    { x: seg.startX, y: seg.startY ?? 0, z: seg.startZ, a: seg.startA ?? 0, c: seg.startC ?? 0 },
    { x: seg.endX, y: seg.endY ?? 0, z: seg.endZ, a: seg.endA ?? 0, c: seg.endC ?? 0 },
  ];
}

/**
 * Deterministic Haas UMC-750 5-axis A/C trunnion simulation controller with quantized
 * 3D SDF voxels, TCPC G43.4 rotary interpolation, checkpoints, and progressive carving.
 */
export class Mill5AxisSimulationController {
  readonly diagnostics: readonly Diagnostic[];
  readonly hasParseErrors: boolean;
  readonly plan: MotionPlan;

  private readonly machine: MachineProfile;
  private readonly stock: BlockStockSpec;
  private readonly material: MaterialISO;
  private readonly tools: readonly MillToolSpec[];
  private readonly profile: Mill5AxisVoxelProfile;
  private readonly checkpointInterval: number;
  private readonly checkpoints = new Map<number, Mill5xCheckpoint>();

  private currentSegmentIndex = -1;
  private currentTimeSec = 0;
  private partialSegIndex = -1;
  private partialSegFraction = 0;
  private cuttingTimeSec = 0;
  private rapidTimeSec = 0;
  private toolChanges = 0;
  private lastStation = 1;
  private lastPose: Pose5Axis = { x: 0, y: 0, z: 48, a: 0, c: 0 };
  private lastInstantRemovedMm3 = 0;
  private lastInstantDurSec = 0.05;
  private collisions: CollisionEvent[] = [];

  constructor(config: Mill5AxisSessionConfig) {
    this.machine = config.machine;
    this.stock = config.stock;
    this.material = config.material;
    this.tools = config.tools ?? DEFAULT_MILL_TOOLS;
    this.checkpointInterval = Math.max(1, config.checkpointInterval ?? 8);
    this.profile = new Mill5AxisVoxelProfile(config.stock, config.voxelSizeMm ?? 1.6);

    const parsed = parseMillGcode(config.gcode, {
      allowRotaryAxes: true,
      initialMaxRpm: config.machine.maxRpm,
      toolCount: 20,
      homePositionMm: { x: 0, y: 0, z: 48 },
    });
    this.diagnostics = parsed.diagnostics;
    this.hasParseErrors = parsed.hasErrors;
    this.plan = planMillMotion(parsed.program, {
      maxMachineRpm: config.machine.maxRpm,
      rapidSpeedMmMin: config.machine.maxRapidMmMin,
      toolChangeSec: 1.8,
      homePositionMm: { x: 0, y: 0, z: 48 },
      getToolDiameterMm: (st) => resolveMillToolByStation(st, this.tools).DC,
    });

    this.saveCheckpoint(-1);
  }

  private saveCheckpoint(segIndex: number): void {
    if (this.checkpoints.has(segIndex)) return;
    this.checkpoints.set(segIndex, {
      segmentIndex: segIndex,
      profile: this.profile.cloneSnapshot(),
      cuttingTimeSec: this.cuttingTimeSec,
      rapidTimeSec: this.rapidTimeSec,
      toolChanges: this.toolChanges,
      lastStation: this.lastStation,
      collisions: [...this.collisions],
    });
  }

  private restoreCheckpoint(cp: Mill5xCheckpoint): void {
    this.profile.restoreSnapshot(cp.profile);
    this.currentSegmentIndex = cp.segmentIndex;
    this.cuttingTimeSec = cp.cuttingTimeSec;
    this.rapidTimeSec = cp.rapidTimeSec;
    this.toolChanges = cp.toolChanges;
    this.lastStation = cp.lastStation;
    this.collisions = [...cp.collisions];
    this.partialSegIndex = -1;
    this.partialSegFraction = 0;

    if (cp.segmentIndex >= 0) {
      const seg = this.plan.segments[cp.segmentIndex];
      this.currentTimeSec = seg.endTimeSec;
      this.lastPose = segEndpoints(seg)[1];
    } else {
      this.currentTimeSec = 0;
      this.lastPose = { x: 0, y: 0, z: 48, a: 0, c: 0 };
    }
  }

  reset(): void {
    const base = this.checkpoints.get(-1);
    if (base) this.restoreCheckpoint(base);
    this.lastInstantRemovedMm3 = 0;
  }

  private applySlice(seg: MotionSegment, f0: number, f1: number): number {
    if (seg.kind === 'dwell' || seg.kind === 'tool-change') return 0;
    if (seg.spindleDir === 'off' || seg.rpm <= 0) return 0;
    const tool = resolveMillToolByStation(seg.station, this.tools);
    const [pA, pB] = segEndpoints(seg);
    return this.profile.applyOrientedSweptCut(interpPose(pA, pB, f0), interpPose(pA, pB, f1), tool);
  }

  stepForward(): boolean {
    if (this.partialSegIndex >= 0) {
      const seg = this.plan.segments[this.partialSegIndex];
      if (seg) {
        this.applySlice(seg, this.partialSegFraction, 1);
        if (seg.kind === 'linear' || seg.kind === 'arc') this.cuttingTimeSec += seg.durationSec;
        else if (seg.kind === 'rapid' || seg.kind === 'home') this.rapidTimeSec += seg.durationSec;
        this.currentSegmentIndex = this.partialSegIndex;
        this.currentTimeSec = seg.endTimeSec;
        this.lastPose = segEndpoints(seg)[1];
        if ((this.currentSegmentIndex + 1) % this.checkpointInterval === 0) {
          this.saveCheckpoint(this.currentSegmentIndex);
        }
      }
      this.partialSegIndex = -1;
      this.partialSegFraction = 0;
      return true;
    }

    const nextIdx = this.currentSegmentIndex + 1;
    if (nextIdx >= this.plan.segments.length) return false;
    const seg = this.plan.segments[nextIdx];
    const tool = resolveMillToolByStation(seg.station, this.tools);

    if (seg.kind === 'tool-change') {
      if (seg.station !== this.lastStation) {
        this.toolChanges += 1;
        this.lastStation = seg.station;
      }
      this.lastInstantRemovedMm3 = 0;
    } else {
      const cols = detectMill5xSegmentCollisions(seg, this.profile, tool, this.machine, this.stock);
      if (cols.length > 0) this.collisions.push(...cols);
      this.lastInstantRemovedMm3 = this.applySlice(seg, 0, 1);
      this.lastInstantDurSec = Math.max(0.02, seg.durationSec);
      if (seg.kind === 'linear' || seg.kind === 'arc') this.cuttingTimeSec += seg.durationSec;
      else if (seg.kind === 'rapid' || seg.kind === 'home') this.rapidTimeSec += seg.durationSec;
    }

    this.currentSegmentIndex = nextIdx;
    this.currentTimeSec = seg.endTimeSec;
    this.lastPose = segEndpoints(seg)[1];
    if ((nextIdx + 1) % this.checkpointInterval === 0) {
      this.saveCheckpoint(nextIdx);
    }
    return true;
  }

  stepBackward(): boolean {
    const target = this.partialSegIndex >= 0 ? this.currentSegmentIndex : this.currentSegmentIndex - 1;
    if (target < -1) return false;
    this.seekToSegment(target);
    return true;
  }

  seekToSegment(targetIdx: number): void {
    const clamped = Math.max(-1, Math.min(this.plan.segments.length - 1, targetIdx));
    let bestCpIdx = -1;
    for (const k of this.checkpoints.keys()) {
      if (k <= clamped && k > bestCpIdx) bestCpIdx = k;
    }
    const cp = this.checkpoints.get(bestCpIdx);
    if (cp) this.restoreCheckpoint(cp);
    else this.reset();
    while (this.currentSegmentIndex < clamped) {
      if (!this.stepForward()) break;
    }
  }

  seekToTime(timeSec: number): void {
    const clamped = Math.max(0, Math.min(this.plan.totalDurationSec, timeSec));
    if (clamped <= 1e-6) {
      this.reset();
      return;
    }
    let completeIdx = -1;
    for (let i = 0; i < this.plan.segments.length; i++) {
      if (this.plan.segments[i].endTimeSec <= clamped + 1e-6) completeIdx = i;
      else break;
    }
    this.seekToSegment(completeIdx);
    if (clamped > this.currentTimeSec + 1e-6) {
      this.advanceToTime(clamped);
    }
  }

  advanceToTime(targetTimeSec: number): boolean {
    const clamped = Math.max(0, Math.min(this.plan.totalDurationSec, targetTimeSec));
    if (clamped < this.currentTimeSec - 1e-5) {
      this.seekToTime(clamped);
      return true;
    }
    if (Math.abs(clamped - this.currentTimeSec) < 1e-5) {
      return clamped < this.plan.totalDurationSec - 1e-5;
    }

    const prevTime = this.currentTimeSec;
    let deltaRemoved = 0;

    if (this.partialSegIndex >= 0) {
      const seg = this.plan.segments[this.partialSegIndex];
      const [pA, pB] = segEndpoints(seg);
      if (clamped < seg.endTimeSec - 1e-6) {
        const nextFrac = Math.max(0, Math.min(1, (clamped - seg.startTimeSec) / Math.max(1e-6, seg.durationSec)));
        deltaRemoved += this.applySlice(seg, this.partialSegFraction, nextFrac);
        this.partialSegFraction = nextFrac;
        this.currentTimeSec = clamped;
        this.lastPose = interpPose(pA, pB, nextFrac);
        this.lastInstantRemovedMm3 = deltaRemoved;
        this.lastInstantDurSec = Math.max(0.016, clamped - prevTime);
        return true;
      }
      deltaRemoved += this.applySlice(seg, this.partialSegFraction, 1);
      if (seg.kind === 'linear' || seg.kind === 'arc') this.cuttingTimeSec += seg.durationSec;
      else if (seg.kind === 'rapid' || seg.kind === 'home') this.rapidTimeSec += seg.durationSec;
      this.currentSegmentIndex = this.partialSegIndex;
      this.currentTimeSec = seg.endTimeSec;
      this.lastPose = pB;
      if ((this.currentSegmentIndex + 1) % this.checkpointInterval === 0) {
        this.saveCheckpoint(this.currentSegmentIndex);
      }
      this.partialSegIndex = -1;
      this.partialSegFraction = 0;
    }

    while (this.currentSegmentIndex + 1 < this.plan.segments.length) {
      const nextIdx = this.currentSegmentIndex + 1;
      const seg = this.plan.segments[nextIdx];
      if (seg.endTimeSec <= clamped + 1e-6) {
        this.stepForward();
        deltaRemoved += this.lastInstantRemovedMm3;
      } else {
        const frac = Math.max(0, Math.min(1, (clamped - seg.startTimeSec) / Math.max(1e-6, seg.durationSec)));
        const tool = resolveMillToolByStation(seg.station, this.tools);
        if (seg.kind === 'tool-change') {
          if (seg.station !== this.lastStation) {
            this.toolChanges += 1;
            this.lastStation = seg.station;
          }
        } else {
          const cols = detectMill5xSegmentCollisions(seg, this.profile, tool, this.machine, this.stock);
          if (cols.length > 0) this.collisions.push(...cols);
          deltaRemoved += this.applySlice(seg, 0, frac);
        }
        const [pA, pB] = segEndpoints(seg);
        this.partialSegIndex = nextIdx;
        this.partialSegFraction = frac;
        this.currentTimeSec = clamped;
        this.lastPose = interpPose(pA, pB, frac);
        break;
      }
    }

    this.lastInstantRemovedMm3 = deltaRemoved;
    this.lastInstantDurSec = Math.max(0.016, clamped - prevTime);
    return this.currentTimeSec < this.plan.totalDurationSec - 1e-5;
  }

  getRenderPayload(cloneForTransfer = false): VoxelChunksPayload {
    return this.profile.toRenderPayload(cloneForTransfer);
  }

  getAnalytics(): ManufacturingAnalytics {
    const segIdx = this.partialSegIndex >= 0 ? this.partialSegIndex : this.currentSegmentIndex;
    const activeSeg = segIdx >= 0 ? this.plan.segments[segIdx] : null;
    const tool = resolveMillToolByStation(activeSeg?.station ?? this.lastStation, this.tools);
    const removedMm3 = this.profile.getRemovedVolumeMm3();
    const initialMm3 = this.profile.getInitialVolumeMm3();
    const removedCm3 = removedMm3 / 1000;
    const remainingPct = Math.max(0, Math.min(100, ((initialMm3 - removedMm3) / Math.max(1, initialMm3)) * 100));

    const rpm = activeSeg?.rpm ?? 0;
    const feedRateMmMin = activeSeg?.feedRateMmMin ?? 0;
    const vcMMin = rpm > 0 ? (Math.PI * tool.DC * rpm) / 1000 : 0;
    const fz = rpm > 0 && tool.Z > 0 ? feedRateMmMin / (tool.Z * rpm) : 0;
    const isCutting =
      activeSeg !== null &&
      (activeSeg.kind === 'linear' || activeSeg.kind === 'arc') &&
      activeSeg.spindleDir !== 'off' &&
      this.lastInstantRemovedMm3 > 0.01;

    const instantMrrCm3Min =
      isCutting && this.lastInstantDurSec > 0
        ? (this.lastInstantRemovedMm3 / 1000) / (this.lastInstantDurSec / 60)
        : 0;
    const avgMrrCm3Min = this.cuttingTimeSec > 0.05 ? removedCm3 / (this.cuttingTimeSec / 60) : 0;

    const kcMpa = this.material.kcRefMpa;
    const pcKw = defaultFormulaRegistry.evaluate('milling.cutting_power', {
      kc: kcMpa,
      Q: Math.max(0, instantMrrCm3Min),
    }).value;
    const pmKw = defaultFormulaRegistry.evaluate('milling.motor_power', {
      Pc: pcKw,
      eta: this.machine.efficiency,
    }).value;

    return {
      machineKind: 'mill-5-axis',
      currentSegmentIndex: this.currentSegmentIndex,
      totalSegments: this.plan.segments.length,
      activeLine: activeSeg?.line ?? 1,
      activeStation: activeSeg?.station ?? this.lastStation,
      activeOperationLabel: activeSeg?.operationLabel ?? 'Inicio',
      currentXRadMm: this.lastPose.x,
      currentYMm: this.lastPose.y,
      currentZMm: this.lastPose.z,
      currentADeg: (this.lastPose.a * 180) / Math.PI,
      currentCDeg: (this.lastPose.c * 180) / Math.PI,
      activeDiameterMm: tool.DC,
      cycleTimeSec: this.currentTimeSec,
      totalPlanTimeSec: this.plan.totalDurationSec,
      cuttingTimeSec: this.cuttingTimeSec,
      rapidTimeSec: this.rapidTimeSec,
      removedVolumeCm3: removedCm3,
      remainingStockPct: remainingPct,
      instantMrrCm3Min,
      avgMrrCm3Min,
      vcMMin,
      rpm,
      feedMmRev: rpm > 0 ? feedRateMmMin / rpm : 0,
      feedRateMmMin,
      feedPerToothMm: fz,
      radialEngagementMm: tool.DC,
      fluteCount: tool.Z,
      cutLengthMm: activeSeg?.distanceMm ?? 0,
      depthOfCutMm: Math.max(0, -this.lastPose.z),
      noseRadiusMm: tool.RE,
      coolantOn: activeSeg?.coolantOn ?? false,
      spindleDir: activeSeg?.spindleDir ?? 'off',
      spindleMode: 'rpm',
      kcMpa,
      machineEfficiency: this.machine.efficiency,
      estimatedCuttingPowerKw: pcKw,
      estimatedMotorPowerKw: pmKw,
      idealRaUm: 0,
      idealRmaxUm: 0,
      toolChanges: this.toolChanges,
      collisionCount: this.collisions.length,
      collisions: [...this.collisions],
      segmentStartXRadMm: activeSeg?.startX ?? this.lastPose.x,
      segmentStartZMm: activeSeg?.startZ ?? this.lastPose.z,
      segmentDurationSec: activeSeg?.durationSec ?? 0,
      segmentKind: activeSeg ? activeSeg.kind : 'idle',
      isCutting,
      isThreading: false,
      threadPitchMm: 0,
      activeIsoGroup: this.material.isoGroup,
      activeToolRole: tool.kind,
      pathPoints3d: activeSeg?.pathPoints3d,
    };
  }
}
