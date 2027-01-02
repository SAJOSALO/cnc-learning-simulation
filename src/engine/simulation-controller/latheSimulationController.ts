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
  readonly segmentStartXRadMm: number;
  readonly segmentStartZMm: number;
  readonly segmentDurationSec: number;
  readonly segmentKind: 'idle' | 'rapid' | 'linear' | 'arc' | 'thread' | 'dwell' | 'tool-change' | 'home';
  readonly isCutting: boolean;
  readonly isThreading: boolean;
  readonly threadPitchMm: number;
  readonly activeIsoGroup: 'P' | 'M' | 'K' | 'N' | 'S' | 'H';
  readonly activeToolRole: string;
  readonly pathPoints?: readonly { readonly x: number; readonly z: number }[];
  // Optional milling / 5-axis extensions (backwards compatible with lathe)
  readonly machineKind?: 'lathe' | 'mill-3-axis' | 'mill-5-axis';
  readonly currentYMm?: number;
  readonly currentADeg?: number;
  readonly currentCDeg?: number;
  readonly feedPerToothMm?: number;
  readonly radialEngagementMm?: number;
  readonly fluteCount?: number;
  readonly cutLengthMm?: number;
  readonly pathPoints3d?: readonly {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly a?: number;
    readonly c?: number;
  }[];
}

interface SimulationCheckpoint {
  readonly segmentIndex: number;
  readonly profile: LatheProfileSnapshot;
  readonly cuttingTimeSec: number;
  readonly rapidTimeSec: number;
  readonly toolChanges: number;
  readonly lastStation: number;
  readonly collisions: readonly CollisionEvent[];
  readonly lastThreadPitchMm: number;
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
 * Computes cumulative arc-length distances along a 2D (X, Z) polyline.
 */
function buildCumulativeLengths(points: readonly { readonly x: number; readonly z: number }[]): number[] {
  const cum: number[] = [0];
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z);
    cum.push(total);
  }
  return cum;
}

/**
 * Samples an exact interpolated (x, z) point at normalized arc-length fraction t ∈ [0, 1].
 */
function samplePolylineAt(
  points: readonly { readonly x: number; readonly z: number }[],
  t: number,
): { x: number; z: number } {
  if (points.length === 0) return { x: 0, z: 0 };
  if (points.length === 1 || t <= 0) return { x: points[0].x, z: points[0].z };
  const last = points[points.length - 1];
  if (t >= 1) return { x: last.x, z: last.z };

  const cum = buildCumulativeLengths(points);
  const total = cum[cum.length - 1];
  if (total <= 1e-9) return { x: last.x, z: last.z };

  const targetDist = t * total;
  for (let i = 1; i < points.length; i++) {
    if (cum[i] >= targetDist - 1e-12) {
      const span = cum[i] - cum[i - 1];
      const localT = span > 1e-12 ? Math.max(0, Math.min(1, (targetDist - cum[i - 1]) / span)) : 0;
      return {
        x: points[i - 1].x + (points[i].x - points[i - 1].x) * localT,
        z: points[i - 1].z + (points[i].z - points[i - 1].z) * localT,
      };
    }
  }
  return { x: last.x, z: last.z };
}

/**
 * Slices a polyline between normalized arc-length fractions [t0, t1] ⊆ [0, 1].
 * Preserves exact intermediate vertices for G2/G3 arcs and facing direction for G1 lines.
 */
function slicePolyline(
  points: readonly { readonly x: number; readonly z: number }[],
  t0: number,
  t1: number,
): { x: number; z: number }[] {
  if (points.length < 2) return points.map((p) => ({ x: p.x, z: p.z }));
  const c0 = Math.max(0, Math.min(1, t0));
  const c1 = Math.max(c0, Math.min(1, t1));
  if (c0 <= 1e-9 && c1 >= 1 - 1e-9) {
    return points.map((p) => ({ x: p.x, z: p.z }));
  }

  const cum = buildCumulativeLengths(points);
  const total = cum[cum.length - 1];
  if (total <= 1e-9) {
    return [
      { x: points[0].x, z: points[0].z },
      { x: points[points.length - 1].x, z: points[points.length - 1].z },
    ];
  }

  const d0 = c0 * total;
  const d1 = c1 * total;
  const startPt = samplePolylineAt(points, c0);
  const endPt = samplePolylineAt(points, c1);
  const result: { x: number; z: number }[] = [startPt];

  for (let i = 1; i < points.length - 1; i++) {
    if (cum[i] > d0 + 1e-9 && cum[i] < d1 - 1e-9) {
      result.push({ x: points[i].x, z: points[i].z });
    }
  }
  result.push(endPt);
  return result;
}

/**
 * Deterministic CNC Lathe Simulation Controller using event sourcing + periodic checkpoints.
 * Supports both bit-exact discrete stepping (`stepForward`/`stepBackward`) and continuous
 * fractional-time progressive material removal (`advanceToTime`/`seekToTime`).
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
  private currentTimeSec = 0;
  private segmentProgress = 1; // 1 = completed whole segment (or initial -1 state); <1 = mid-segment
  private activeSegmentEntered = false;
  private cuttingTimeSec = 0;
  private rapidTimeSec = 0;
  private toolChanges = 0;
  private lastStation = 1;
  private collisions: CollisionEvent[] = [];
  private lastInstantMrrCm3Min = 0;
  private lastDepthOfCutMm = 0;
  private lastThreadPitchMm = 0;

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
      toolChangeSec: 0.9,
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

  private getSegmentPathPoints(seg: MotionSegment): readonly { readonly x: number; readonly z: number }[] {
    return (
      seg.pathPoints ?? [
        { x: seg.startX, z: seg.startZ },
        { x: seg.endX, z: seg.endZ },
      ]
    );
  }

  private saveCheckpoint(): void {
    // Checkpoints store strictly completed whole-segment states (segmentProgress === 1)
    if (this.segmentProgress < 1 - 1e-9) return;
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
      lastThreadPitchMm: this.lastThreadPitchMm,
    });
  }

  private restoreCheckpoint(cp: SimulationCheckpoint): void {
    this.currentSegmentIndex = cp.segmentIndex;
    this.segmentProgress = 1;
    this.activeSegmentEntered = cp.segmentIndex >= 0;
    this.currentTimeSec = cp.segmentIndex >= 0 ? this.plan.segments[cp.segmentIndex].endTimeSec : 0;
    this.profile.restoreSnapshot(cp.profile);
    this.cuttingTimeSec = cp.cuttingTimeSec;
    this.rapidTimeSec = cp.rapidTimeSec;
    this.toolChanges = cp.toolChanges;
    this.lastStation = cp.lastStation;
    this.collisions = [...cp.collisions];
    this.lastThreadPitchMm = cp.lastThreadPitchMm;
    this.lastInstantMrrCm3Min = 0;
    this.lastDepthOfCutMm = 0;
  }

  reset(): void {
    this.checkpoints.length = 0;
    this.profile.reset();
    this.currentSegmentIndex = -1;
    this.currentTimeSec = 0;
    this.segmentProgress = 1;
    this.activeSegmentEntered = false;
    this.cuttingTimeSec = 0;
    this.rapidTimeSec = 0;
    this.toolChanges = 0;
    this.lastStation = 1;
    this.collisions = [];
    this.lastInstantMrrCm3Min = 0;
    this.lastDepthOfCutMm = 0;
    this.lastThreadPitchMm = 0;
    this.saveCheckpoint();
  }

  /**
   * Completes the current partial segment (if any), or executes the next whole segment deterministically.
   */
  stepForward(): boolean {
    if (this.currentSegmentIndex >= 0 && this.segmentProgress < 1 - 1e-9) {
      const seg = this.plan.segments[this.currentSegmentIndex];
      this.executeSegmentSlice(seg, this.segmentProgress, 1);
      this.segmentProgress = 1;
      this.currentTimeSec = seg.endTimeSec;
      if (
        (this.currentSegmentIndex + 1) % this.checkpointInterval === 0 ||
        this.currentSegmentIndex === this.plan.segments.length - 1
      ) {
        this.saveCheckpoint();
      }
      return true;
    }

    const nextIdx = this.currentSegmentIndex + 1;
    if (nextIdx >= this.plan.segments.length) return false;
    this.currentSegmentIndex = nextIdx;
    this.segmentProgress = 0;
    this.activeSegmentEntered = false;

    const seg = this.plan.segments[nextIdx];
    this.executeSegmentSlice(seg, 0, 1);
    this.segmentProgress = 1;
    this.currentTimeSec = seg.endTimeSec;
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
    if (clamped === this.currentSegmentIndex && this.segmentProgress >= 1 - 1e-9) return;

    if (clamped === this.currentSegmentIndex && this.segmentProgress < 1 - 1e-9) {
      this.stepForward();
      return;
    }

    if (clamped < this.currentSegmentIndex) {
      // Find nearest completed-segment checkpoint <= clamped
      let chosen = this.checkpoints[0];
      for (const cp of this.checkpoints) {
        if (cp.segmentIndex <= clamped) {
          chosen = cp;
        } else {
          break;
        }
      }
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

  /**
   * Incrementally advances simulation time forward to `targetTimeSec`, sweeping only the exact
   * fractional sub-segment `[t_prev -> t_curr]` inside the radial profile (O(dt)).
   * If `targetTimeSec` is earlier than the current clock, transparently delegates to `seekToTime`.
   */
  advanceToTime(targetTimeSec: number): boolean {
    const target = Math.max(0, Math.min(this.plan.totalDurationSec, targetTimeSec));
    if (target < this.currentTimeSec - 1e-9) {
      this.seekToTime(target);
      return true;
    }
    if (this.plan.segments.length === 0) return false;

    const lastIdx = this.plan.segments.length - 1;
    if (
      this.currentSegmentIndex === lastIdx &&
      this.segmentProgress >= 1 - 1e-9 &&
      target >= this.plan.totalDurationSec - 1e-9
    ) {
      return false;
    }

    if (this.currentSegmentIndex < 0) {
      if (target <= 1e-9) return false;
      this.currentSegmentIndex = 0;
      this.segmentProgress = 0;
      this.activeSegmentEntered = false;
    } else if (this.segmentProgress >= 1 - 1e-9 && this.currentSegmentIndex < lastIdx) {
      this.currentSegmentIndex += 1;
      this.segmentProgress = 0;
      this.activeSegmentEntered = false;
    }

    while (this.currentSegmentIndex < this.plan.segments.length) {
      const seg = this.plan.segments[this.currentSegmentIndex];
      if (target >= seg.endTimeSec - 1e-9) {
        this.executeSegmentSlice(seg, this.segmentProgress, 1);
        this.segmentProgress = 1;
        this.currentTimeSec = seg.endTimeSec;
        if (
          (this.currentSegmentIndex + 1) % this.checkpointInterval === 0 ||
          this.currentSegmentIndex === lastIdx
        ) {
          this.saveCheckpoint();
        }
        if (this.currentSegmentIndex < lastIdx && target > seg.endTimeSec + 1e-9) {
          this.currentSegmentIndex += 1;
          this.segmentProgress = 0;
          this.activeSegmentEntered = false;
        } else {
          break;
        }
      } else {
        const nextProg =
          seg.durationSec > 1e-9
            ? Math.max(this.segmentProgress, Math.min(1, (target - seg.startTimeSec) / seg.durationSec))
            : 1;
        this.executeSegmentSlice(seg, this.segmentProgress, nextProg);
        this.segmentProgress = nextProg;
        this.currentTimeSec = target;
        break;
      }
    }

    return true;
  }

  /**
   * Seeks to an exact fractional simulation time, restoring checkpoints on backward scrubs
   * and sweeping `[0 -> t]` inside the target segment so scrubbing continuously carves/restores stock.
   */
  seekToTime(timeSec: number): void {
    const clampedT = Math.max(0, Math.min(this.plan.totalDurationSec, timeSec));
    if (clampedT <= 1e-9) {
      this.seekToSegment(-1);
      return;
    }
    if (clampedT >= this.currentTimeSec - 1e-9) {
      this.advanceToTime(clampedT);
      return;
    }

    let idx = this.plan.segments.length - 1;
    for (let i = 0; i < this.plan.segments.length; i++) {
      if (clampedT <= this.plan.segments[i].endTimeSec + 1e-9) {
        idx = i;
        break;
      }
    }

    this.seekToSegment(idx - 1);
    this.advanceToTime(clampedT);
  }

  private enterSegment(seg: MotionSegment): void {
    if (this.activeSegmentEntered) return;
    this.activeSegmentEntered = true;
    this.lastInstantMrrCm3Min = 0;
    this.lastDepthOfCutMm = 0;

    if (seg.kind === 'tool-change') {
      if (seg.station !== this.lastStation) {
        this.toolChanges++;
        this.lastStation = seg.station;
      }
      return;
    }

    // Detect collisions ONCE per segment against the pre-cut profile
    const tool = this.getActiveTool(seg.station);
    const newCollisions = detectSegmentCollisions(seg, this.profile, tool, this.config.machine);
    if (newCollisions.length > 0) {
      this.collisions.push(...newCollisions);
    }

    if (seg.kind === 'thread' && (seg.threadLeadMm ?? seg.feedMmRev) > 0.05) {
      this.lastThreadPitchMm = seg.threadLeadMm ?? seg.feedMmRev;
    }
  }

  private executeSegmentSlice(seg: MotionSegment, t0: number, t1: number): void {
    this.enterSegment(seg);

    const c0 = Math.max(0, Math.min(1, t0));
    const c1 = Math.max(c0, Math.min(1, t1));
    const isWholeSegment = c0 <= 1e-9 && c1 >= 1 - 1e-9;
    if (c1 <= c0 + 1e-9 && !isWholeSegment) return;

    const dtSeg = (c1 - c0) * seg.durationSec;

    if (seg.kind === 'tool-change' || seg.kind === 'dwell') {
      this.lastInstantMrrCm3Min = 0;
      this.lastDepthOfCutMm = 0;
      return;
    }

    if (seg.kind === 'rapid' || seg.kind === 'home') {
      this.rapidTimeSec += dtSeg;
      this.lastInstantMrrCm3Min = 0;
      this.lastDepthOfCutMm = 0;
      return;
    }

    if (seg.kind === 'linear' || seg.kind === 'arc' || seg.kind === 'thread') {
      this.cuttingTimeSec += dtSeg;
      if (seg.spindleDir !== 'off' && seg.rpm > 0) {
        const tool = this.getActiveTool(seg.station);
        const pts = this.getSegmentPathPoints(seg);
        const subPts = isWholeSegment ? pts : slicePolyline(pts, c0, c1);
        const res = this.profile.applySweep(subPts, tool, seg.feedMmRev, seg.kind === 'thread', false);
        const removedCm3 = res.removedVolumeMm3 / 1000;
        const durMin = dtSeg / 60;
        if (isWholeSegment) {
          this.lastInstantMrrCm3Min = durMin > 1e-6 ? removedCm3 / durMin : 0;
          this.lastDepthOfCutMm = res.maxDepthOfCutMm;
        } else if (res.contactedMaterial && durMin > 1e-7) {
          const rawMrr = removedCm3 / durMin;
          this.lastInstantMrrCm3Min =
            this.lastInstantMrrCm3Min > 0 ? this.lastInstantMrrCm3Min * 0.65 + rawMrr * 0.35 : rawMrr;
          this.lastDepthOfCutMm = Math.max(this.lastDepthOfCutMm, res.maxDepthOfCutMm);
        }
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

    let activeX = this.config.stock.diameter / 2 + 12;
    let activeZ = this.config.stock.endAllowance + 20;
    if (seg) {
      if (this.segmentProgress >= 1 - 1e-9 || seg.kind === 'tool-change' || seg.kind === 'dwell') {
        activeX = seg.endX;
        activeZ = seg.endZ;
      } else {
        const pt = samplePolylineAt(this.getSegmentPathPoints(seg), this.segmentProgress);
        activeX = pt.x;
        activeZ = pt.z;
      }
    }

    const startX = seg?.startX ?? activeX;
    const startZ = seg?.startZ ?? activeZ;
    const activeDiameter = Math.max(0.5, Math.abs(activeX) * 2);

    let rpm = seg?.rpm ?? 0;
    let vc = seg?.vcMMin ?? 0;
    if (seg && seg.spindleDir !== 'off' && seg.spindleMode === 'css' && seg.vcMMin > 0) {
      const ceiling = Math.min(seg.maxRpmLimit ?? this.config.machine.maxRpm, this.config.machine.maxRpm);
      rpm = Math.min(ceiling, (1000 * seg.vcMMin) / (Math.PI * Math.max(activeDiameter, 1.0)));
      vc = (Math.PI * activeDiameter * rpm) / 1000;
    }

    const fRev = seg?.feedMmRev ?? 0;
    const vf = seg?.feedRateMmMin ?? 0;
    const cycleTimeSec = this.currentTimeSec;
    const avgMrr = this.cuttingTimeSec > 1e-6 ? removedCm3 / (this.cuttingTimeSec / 60) : 0;
    const isCuttingSeg = seg?.kind === 'linear' || seg?.kind === 'arc' || seg?.kind === 'thread';

    let pc = 0;
    let pm = 0;
    let ra = 0;
    let rmax = 0;
    if (isCuttingSeg && this.lastDepthOfCutMm > 0) {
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
      segmentStartXRadMm: startX,
      segmentStartZMm: startZ,
      segmentDurationSec: seg?.durationSec ?? 0,
      segmentKind: seg?.kind ?? 'idle',
      isCutting: Boolean(isCuttingSeg && seg?.spindleDir !== 'off' && rpm > 0),
      isThreading: seg?.kind === 'thread',
      threadPitchMm: this.lastThreadPitchMm || (seg?.threadLeadMm ?? 0),
      activeIsoGroup: this.config.material.isoGroup,
      activeToolRole: tool.role,
      pathPoints: seg?.pathPoints,
    };
  }

  getRenderPayload(cloneForTransfer = false): LatheProfilePayload {
    const base = this.profile.toRenderPayload(cloneForTransfer);
    return this.lastThreadPitchMm > 0
      ? { ...base, activeThreadPitchMm: this.lastThreadPitchMm }
      : base;
  }
}
