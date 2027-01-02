import type { MachineProfile } from '../../data/schemas/machine.schema';
import type { MaterialISO } from '../../data/schemas/material.schema';
import type { BlockStockSpec } from '../../data/schemas/stock.schema';
import type { MillToolSpec } from '../../data/schemas/tooling.schema';
import { DEFAULT_MILL_TOOLS, resolveMillToolByStation } from '../../data/tools/millSeedTools';
import { detectMillSegmentCollisions } from '../collision-detection/millCollision';
import type { CollisionEvent } from '../collision-detection/latheCollision';
import { defaultFormulaRegistry } from '../formulas';
import { parseMillGcode, type Diagnostic } from '../gcode-parser';
import type { HeightfieldChunksPayload } from '../material-removal/contracts';
import {
  MillHeightfieldProfile,
  type MillHeightfieldSnapshot,
  type Point3,
} from '../material-removal/millHeightfieldProfile';
import { planMillMotion, type MotionPlan, type MotionSegment } from '../motion-planner';
import type { ManufacturingAnalytics } from './latheSimulationController';

interface MillCheckpoint {
  readonly segmentIndex: number;
  readonly profile: MillHeightfieldSnapshot;
  readonly cuttingTimeSec: number;
  readonly rapidTimeSec: number;
  readonly toolChanges: number;
  readonly lastStation: number;
  readonly collisions: readonly CollisionEvent[];
}

export interface Mill3AxisSessionConfig {
  readonly gcode: string;
  readonly machine: MachineProfile;
  readonly stock: BlockStockSpec;
  readonly material: MaterialISO;
  readonly tools?: readonly MillToolSpec[];
  readonly cellSizeMm?: number;
  readonly checkpointInterval?: number;
}

function samplePolyline3d(pts: readonly Point3[], t: number): Point3 {
  if (pts.length === 0) return { x: 0, y: 0, z: 0 };
  if (pts.length === 1 || t <= 0) return pts[0];
  if (t >= 1) return pts[pts.length - 1];

  const cum: number[] = [0];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    total += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y, pts[i].z - pts[i - 1].z);
    cum.push(total);
  }
  if (total <= 1e-9) return pts[pts.length - 1];

  const target = t * total;
  for (let i = 1; i < pts.length; i++) {
    if (target <= cum[i] || i === pts.length - 1) {
      const span = Math.max(1e-9, cum[i] - cum[i - 1]);
      const localT = Math.max(0, Math.min(1, (target - cum[i - 1]) / span));
      return {
        x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * localT,
        y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * localT,
        z: pts[i - 1].z + (pts[i].z - pts[i - 1].z) * localT,
      };
    }
  }
  return pts[pts.length - 1];
}

function slicePolyline3d(pts: readonly Point3[], t0: number, t1: number): Point3[] {
  if (pts.length < 2 || t1 <= t0) return [];
  const cum: number[] = [0];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    total += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y, pts[i].z - pts[i - 1].z);
    cum.push(total);
  }
  if (total <= 1e-9) return [];

  const d0 = t0 * total;
  const d1 = t1 * total;
  const out: Point3[] = [samplePolyline3d(pts, t0)];
  for (let i = 1; i < pts.length - 1; i++) {
    if (cum[i] > d0 + 1e-6 && cum[i] < d1 - 1e-6) {
      out.push(pts[i]);
    }
  }
  out.push(samplePolyline3d(pts, t1));
  return out;
}

/**
 * Deterministic Haas VF-2 3-axis milling simulation controller with checkpoints,
 * exact stepBackward(), and smooth continuous fractional advanceToTime() carving.
 */
export class Mill3AxisSimulationController {
  readonly diagnostics: readonly Diagnostic[];
  readonly hasParseErrors: boolean;
  readonly plan: MotionPlan;

  private readonly machine: MachineProfile;
  private readonly stock: BlockStockSpec;
  private readonly material: MaterialISO;
  private readonly tools: readonly MillToolSpec[];
  private readonly profile: MillHeightfieldProfile;
  private readonly checkpointInterval: number;
  private readonly checkpoints = new Map<number, MillCheckpoint>();

  private currentSegmentIndex = -1;
  private currentTimeSec = 0;
  private partialSegIndex = -1;
  private partialSegFraction = 0;
  private cuttingTimeSec = 0;
  private rapidTimeSec = 0;
  private toolChanges = 0;
  private lastStation = 1;
  private lastTip: Point3 = { x: 0, y: 0, z: 60 };
  private lastInstantRemovedMm3 = 0;
  private lastInstantDurSec = 0.05;
  private collisions: CollisionEvent[] = [];

  constructor(config: Mill3AxisSessionConfig) {
    this.machine = config.machine;
    this.stock = config.stock;
    this.material = config.material;
    this.tools = config.tools ?? DEFAULT_MILL_TOOLS;
    this.checkpointInterval = Math.max(1, config.checkpointInterval ?? 8);
    this.profile = new MillHeightfieldProfile(config.stock, config.cellSizeMm ?? 0.75);

    const parsed = parseMillGcode(config.gcode, {
      allowRotaryAxes: false,
      initialMaxRpm: config.machine.maxRpm,
      toolCount: 20,
      homePositionMm: { x: 0, y: 0, z: 60 },
    });
    this.diagnostics = parsed.diagnostics;
    this.hasParseErrors = parsed.hasErrors;
    this.plan = planMillMotion(parsed.program, {
      maxMachineRpm: config.machine.maxRpm,
      rapidSpeedMmMin: config.machine.maxRapidMmMin,
      toolChangeSec: 1.8,
      homePositionMm: { x: 0, y: 0, z: 60 },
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

  private restoreCheckpoint(cp: MillCheckpoint): void {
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
      this.lastTip = { x: seg.endX, y: seg.endY ?? 0, z: seg.endZ };
    } else {
      this.currentTimeSec = 0;
      this.lastTip = { x: 0, y: 0, z: 60 };
    }
  }

  reset(): void {
    const base = this.checkpoints.get(-1);
    if (base) {
      this.restoreCheckpoint(base);
    } else {
      this.profile.reset();
      this.currentSegmentIndex = -1;
      this.currentTimeSec = 0;
      this.cuttingTimeSec = 0;
      this.rapidTimeSec = 0;
      this.toolChanges = 0;
      this.lastStation = 1;
      this.collisions = [];
      this.lastTip = { x: 0, y: 0, z: 60 };
    }
    this.partialSegIndex = -1;
    this.partialSegFraction = 0;
    this.lastInstantRemovedMm3 = 0;
  }

  private applySegmentSlice(seg: MotionSegment, f0: number, f1: number): number {
    if (seg.kind === 'dwell' || seg.kind === 'tool-change') return 0;
    const tool = resolveMillToolByStation(seg.station, this.tools);
    const pts = seg.pathPoints3d ?? [
      { x: seg.startX, y: seg.startY ?? 0, z: seg.startZ },
      { x: seg.endX, y: seg.endY ?? 0, z: seg.endZ },
    ];
    const sub = f0 <= 1e-6 && f1 >= 1 - 1e-6 ? pts : slicePolyline3d(pts, f0, f1);
    let removed = 0;
    if (seg.spindleDir !== 'off' && seg.rpm > 0) {
      for (let i = 0; i < sub.length - 1; i++) {
        removed += this.profile.applySweptCut(sub[i], sub[i + 1], tool);
      }
    }
    return removed;
  }

  private finalizePartialIfAny(): void {
    if (this.partialSegIndex < 0) return;
    const seg = this.plan.segments[this.partialSegIndex];
    if (seg) {
      this.applySegmentSlice(seg, this.partialSegFraction, 1);
      this.collisions.push(
        ...detectMillSegmentCollisions(seg, this.profile, resolveMillToolByStation(seg.station, this.tools), this.machine, this.stock),
      );
      if (seg.kind === 'linear' || seg.kind === 'arc') {
        this.cuttingTimeSec += seg.durationSec;
      } else if (seg.kind === 'rapid' || seg.kind === 'home') {
        this.rapidTimeSec += seg.durationSec;
      }
      this.currentSegmentIndex = this.partialSegIndex;
      this.currentTimeSec = seg.endTimeSec;
      this.lastTip = { x: seg.endX, y: seg.endY ?? 0, z: seg.endZ };
      if ((this.currentSegmentIndex + 1) % this.checkpointInterval === 0) {
        this.saveCheckpoint(this.currentSegmentIndex);
      }
    }
    this.partialSegIndex = -1;
    this.partialSegFraction = 0;
  }

  stepForward(): boolean {
    if (this.partialSegIndex >= 0) {
      this.finalizePartialIfAny();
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
      // Detect collisions BEFORE carving material so rapid-in-material is accurately caught!
      const cols = detectMillSegmentCollisions(seg, this.profile, tool, this.machine, this.stock);
      if (cols.length > 0) this.collisions.push(...cols);
      const removed = this.applySegmentSlice(seg, 0, 1);
      this.lastInstantRemovedMm3 = removed;
      this.lastInstantDurSec = Math.max(0.02, seg.durationSec);
      if (seg.kind === 'linear' || seg.kind === 'arc') {
        this.cuttingTimeSec += seg.durationSec;
      } else if (seg.kind === 'rapid' || seg.kind === 'home') {
        this.rapidTimeSec += seg.durationSec;
      }
    }

    this.currentSegmentIndex = nextIdx;
    this.currentTimeSec = seg.endTimeSec;
    this.lastTip = { x: seg.endX, y: seg.endY ?? 0, z: seg.endZ };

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
    if (cp) {
      this.restoreCheckpoint(cp);
    } else {
      this.reset();
    }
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
    // Find latest complete segment ending <= clamped
    let completeIdx = -1;
    for (let i = 0; i < this.plan.segments.length; i++) {
      if (this.plan.segments[i].endTimeSec <= clamped + 1e-6) {
        completeIdx = i;
      } else {
        break;
      }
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

    let totalRemovedDelta = 0;
    const prevTime = this.currentTimeSec;

    // 1. Finish any currently partial segment if targetTimeSec goes past it
    if (this.partialSegIndex >= 0) {
      const seg = this.plan.segments[this.partialSegIndex];
      if (clamped < seg.endTimeSec - 1e-6) {
        const nextFrac = Math.max(0, Math.min(1, (clamped - seg.startTimeSec) / Math.max(1e-6, seg.durationSec)));
        totalRemovedDelta += this.applySegmentSlice(seg, this.partialSegFraction, nextFrac);
        const pts = seg.pathPoints3d ?? [
          { x: seg.startX, y: seg.startY ?? 0, z: seg.startZ },
          { x: seg.endX, y: seg.endY ?? 0, z: seg.endZ },
        ];
        this.partialSegFraction = nextFrac;
        this.currentTimeSec = clamped;
        this.lastTip = samplePolyline3d(pts, nextFrac);
        this.lastInstantRemovedMm3 = totalRemovedDelta;
        this.lastInstantDurSec = Math.max(0.016, clamped - prevTime);
        return true;
      }
      // Finish partial segment cleanly
      totalRemovedDelta += this.applySegmentSlice(seg, this.partialSegFraction, 1);
      if (seg.kind === 'linear' || seg.kind === 'arc') this.cuttingTimeSec += seg.durationSec;
      else if (seg.kind === 'rapid' || seg.kind === 'home') this.rapidTimeSec += seg.durationSec;
      this.currentSegmentIndex = this.partialSegIndex;
      this.currentTimeSec = seg.endTimeSec;
      this.lastTip = { x: seg.endX, y: seg.endY ?? 0, z: seg.endZ };
      if ((this.currentSegmentIndex + 1) % this.checkpointInterval === 0) {
        this.saveCheckpoint(this.currentSegmentIndex);
      }
      this.partialSegIndex = -1;
      this.partialSegFraction = 0;
    }

    // 2. Step through full segments ending <= clamped
    while (this.currentSegmentIndex + 1 < this.plan.segments.length) {
      const nextIdx = this.currentSegmentIndex + 1;
      const seg = this.plan.segments[nextIdx];
      if (seg.endTimeSec <= clamped + 1e-6) {
        this.stepForward();
        totalRemovedDelta += this.lastInstantRemovedMm3;
      } else {
        // 3. Enter fractional slice of seg
        const frac = Math.max(0, Math.min(1, (clamped - seg.startTimeSec) / Math.max(1e-6, seg.durationSec)));
        const tool = resolveMillToolByStation(seg.station, this.tools);
        if (seg.kind === 'tool-change') {
          if (seg.station !== this.lastStation) {
            this.toolChanges += 1;
            this.lastStation = seg.station;
          }
        } else {
          // Check collisions once upon entering the segment against pre-cut material
          const cols = detectMillSegmentCollisions(seg, this.profile, tool, this.machine, this.stock);
          if (cols.length > 0) this.collisions.push(...cols);
          totalRemovedDelta += this.applySegmentSlice(seg, 0, frac);
        }
        const pts = seg.pathPoints3d ?? [
          { x: seg.startX, y: seg.startY ?? 0, z: seg.startZ },
          { x: seg.endX, y: seg.endY ?? 0, z: seg.endZ },
        ];
        this.partialSegIndex = nextIdx;
        this.partialSegFraction = frac;
        this.currentTimeSec = clamped;
        this.lastTip = samplePolyline3d(pts, frac);
        break;
      }
    }

    this.lastInstantRemovedMm3 = totalRemovedDelta;
    this.lastInstantDurSec = Math.max(0.016, clamped - prevTime);
    return this.currentTimeSec < this.plan.totalDurationSec - 1e-5;
  }

  getRenderPayload(cloneForTransfer = false): HeightfieldChunksPayload {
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
    const depthOfCutMm = Math.max(0, -this.lastTip.z);
    const isCutting =
      activeSeg !== null &&
      (activeSeg.kind === 'linear' || activeSeg.kind === 'arc') &&
      activeSeg.spindleDir !== 'off' &&
      this.lastInstantRemovedMm3 > 0.01;

    const instantMrrCm3Min =
      isCutting && this.lastInstantDurSec > 0
        ? (this.lastInstantRemovedMm3 / 1000) / (this.lastInstantDurSec / 60)
        : 0;
    const avgMrrCm3Min =
      this.cuttingTimeSec > 0.05 ? removedCm3 / (this.cuttingTimeSec / 60) : 0;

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
      machineKind: 'mill-3-axis',
      currentSegmentIndex: this.currentSegmentIndex,
      totalSegments: this.plan.segments.length,
      activeLine: activeSeg?.line ?? 1,
      activeStation: activeSeg?.station ?? this.lastStation,
      activeOperationLabel: activeSeg?.operationLabel ?? 'Inicio',
      currentXRadMm: this.lastTip.x,
      currentYMm: this.lastTip.y,
      currentZMm: this.lastTip.z,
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
      depthOfCutMm,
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
      segmentStartXRadMm: activeSeg?.startX ?? this.lastTip.x,
      segmentStartZMm: activeSeg?.startZ ?? this.lastTip.z,
      segmentDurationSec: activeSeg?.durationSec ?? 0,
      segmentKind: activeSeg ? (activeSeg.kind === 'dwell' || activeSeg.kind === 'tool-change' || activeSeg.kind === 'home' ? activeSeg.kind : activeSeg.kind) : 'idle',
      isCutting,
      isThreading: false,
      threadPitchMm: 0,
      activeIsoGroup: this.material.isoGroup,
      activeToolRole: tool.kind,
      pathPoints3d: activeSeg?.pathPoints3d,
    };
  }
}
