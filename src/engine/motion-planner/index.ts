import type { CncIrProgram, SpindleDirection, SpindleMode, ToolNoseCompMode } from '../cnc-ir';
import type { LatheTurretSide } from '../kinematics/frames';
import { g18ArcSenseSign } from '../kinematics/kinematicModel';
import type { ImaginaryTipQuadrant } from '../tool-geometry/types';

export type MotionSegmentKind = 'rapid' | 'linear' | 'arc' | 'thread' | 'dwell' | 'tool-change' | 'home';

export interface MotionSegment {
  readonly index: number;
  readonly kind: MotionSegmentKind;
  readonly line: number;
  readonly rawLine: string;
  readonly operationIndex: number;
  readonly operationLabel: string;
  readonly station: number;
  readonly startX: number; // radial mm (WCS)
  readonly startZ: number; // axial mm (WCS)
  readonly endX: number; // radial mm (WCS)
  readonly endZ: number; // axial mm (WCS)
  readonly startTimeSec: number;
  readonly durationSec: number;
  readonly endTimeSec: number;
  readonly distanceMm: number;
  readonly spindleDir: SpindleDirection;
  readonly spindleMode: SpindleMode;
  readonly rpm: number;
  readonly vcMMin: number;
  readonly feedMmRev: number;
  readonly feedRateMmMin: number;
  readonly coolantOn: boolean;
  readonly noseComp: ToolNoseCompMode;
  readonly threadLeadMm?: number;
  readonly maxRpmLimit?: number;
  /** Optional intermediate arc samples (radial X, axial Z) including start and end */
  readonly pathPoints?: readonly { readonly x: number; readonly z: number }[];
  // Optional 3-axis / 5-axis milling coordinates (WCS mm / rad)
  readonly startY?: number;
  readonly endY?: number;
  readonly startA?: number;
  readonly endA?: number;
  readonly startC?: number;
  readonly endC?: number;
  readonly pathPoints3d?: readonly {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly a?: number;
    readonly c?: number;
  }[];
}

export interface MotionPlanOptions {
  readonly turretSide?: LatheTurretSide;
  readonly maxMachineRpm?: number;
  readonly rapidSpeedMmMin?: number;
  readonly homePositionMm?: { readonly x: number; readonly z: number };
  readonly toolChangeSec?: number;
  readonly getToolNoseRadius?: (station: number) => { readonly re: number; readonly quadrant: ImaginaryTipQuadrant };
}

export interface MotionPlan {
  readonly segments: readonly MotionSegment[];
  readonly totalDurationSec: number;
  readonly operations: readonly {
    readonly index: number;
    readonly label: string;
    readonly station: number;
    readonly startTimeSec: number;
    readonly endTimeSec: number;
  }[];
  readonly warnings: readonly { readonly line: number; readonly message: string }[];
}

function computeRpm(
  mode: SpindleMode,
  dir: SpindleDirection,
  value: number,
  maxRpmLimit: number,
  maxMachineRpm: number,
  diameterMm: number,
): number {
  if (dir === 'off' || value <= 0) return 0;
  const ceiling = Math.min(maxRpmLimit, maxMachineRpm);
  if (mode === 'rpm') return Math.min(value, ceiling);
  const safeD = Math.max(diameterMm, 1.0);
  const rawRpm = (1000 * value) / (Math.PI * safeD);
  return Math.min(rawRpm, ceiling);
}

/**
 * Computes G41/G42 tool nose radius compensation offset (radial dX, axial dZ)
 * from the active insert RE and imaginary tip quadrant P1..P9.
 */
function noseCompVector(
  mode: ToolNoseCompMode,
  re: number,
  quadrant: ImaginaryTipQuadrant,
  turretSide: LatheTurretSide,
): { dx: number; dz: number } {
  if (mode === 'off' || re <= 0) return { dx: 0, dz: 0 };
  // Standard shift from imaginary tip P to nose center C in (Z, X)
  const dir = mode === 'right' ? 1 : -1;
  const sideFlip = turretSide === 'rear' ? 1 : -1;
  switch (quadrant) {
    case 3:
      return { dx: re * dir * sideFlip * 0.35, dz: re * dir * 0.35 };
    case 2:
      return { dx: -re * dir * sideFlip * 0.35, dz: re * dir * 0.35 };
    case 4:
      return { dx: re * dir * sideFlip * 0.35, dz: -re * dir * 0.35 };
    default:
      return { dx: 0, dz: 0 };
  }
}

export function planLatheMotion(program: CncIrProgram, options: MotionPlanOptions = {}): MotionPlan {
  const turretSide = options.turretSide ?? 'rear';
  const maxMachineRpm = options.maxMachineRpm ?? 4500;
  const rapidSpeedMmMin = options.rapidSpeedMmMin ?? 12000;
  const home = options.homePositionMm ?? { x: 80, z: 140 };
  const toolChangeSec = options.toolChangeSec ?? 1.2;

  const segments: MotionSegment[] = [];
  const warnings: { line: number; message: string }[] = [];

  let curX = home.x;
  let curZ = home.z;
  let curTime = 0;
  let station = 1;
  let spindleDir: SpindleDirection = 'off';
  let spindleMode: SpindleMode = 'rpm';
  let spindleValue = 0;
  let maxRpm = 3500;
  let coolantOn = false;
  let noseComp: ToolNoseCompMode = 'off';

  const opBounds = new Map<number, { index: number; label: string; station: number; start: number; end: number }>();

  const recordOpTime = (opIdx: number, label: string, st: number, tStart: number, tEnd: number): void => {
    const existing = opBounds.get(opIdx);
    if (!existing) {
      opBounds.set(opIdx, { index: opIdx, label, station: st, start: tStart, end: tEnd });
    } else {
      existing.end = Math.max(existing.end, tEnd);
    }
  };

  for (const ins of program.instructions) {
    switch (ins.kind) {
      case 'spindle': {
        spindleDir = ins.direction;
        spindleMode = ins.mode;
        spindleValue = ins.value;
        maxRpm = ins.maxRpm;
        break;
      }
      case 'coolant': {
        coolantOn = ins.enabled;
        break;
      }
      case 'nose-comp': {
        noseComp = ins.mode;
        break;
      }
      case 'tool-change': {
        station = ins.station;
        const dur = toolChangeSec;
        const seg: MotionSegment = {
          index: segments.length,
          kind: 'tool-change',
          line: ins.line,
          rawLine: ins.rawLine,
          operationIndex: ins.operationIndex,
          operationLabel: ins.operationLabel,
          station,
          startX: curX,
          startZ: curZ,
          endX: curX,
          endZ: curZ,
          startTimeSec: curTime,
          durationSec: dur,
          endTimeSec: curTime + dur,
          distanceMm: 0,
          spindleDir,
          spindleMode,
          rpm: computeRpm(spindleMode, spindleDir, spindleValue, maxRpm, maxMachineRpm, Math.abs(curX) * 2),
          vcMMin: 0,
          feedMmRev: 0,
          feedRateMmMin: 0,
          coolantOn,
          noseComp,
          maxRpmLimit: maxRpm,
        };
        segments.push(seg);
        recordOpTime(ins.operationIndex, ins.operationLabel, station, curTime, curTime + dur);
        curTime += dur;
        break;
      }
      case 'dwell': {
        const dur = ins.durationSec;
        segments.push({
          index: segments.length,
          kind: 'dwell',
          line: ins.line,
          rawLine: ins.rawLine,
          operationIndex: ins.operationIndex,
          operationLabel: ins.operationLabel,
          station,
          startX: curX,
          startZ: curZ,
          endX: curX,
          endZ: curZ,
          startTimeSec: curTime,
          durationSec: dur,
          endTimeSec: curTime + dur,
          distanceMm: 0,
          spindleDir,
          spindleMode,
          rpm: computeRpm(spindleMode, spindleDir, spindleValue, maxRpm, maxMachineRpm, Math.abs(curX) * 2),
          vcMMin: 0,
          feedMmRev: 0,
          feedRateMmMin: 0,
          coolantOn,
          noseComp,
          maxRpmLimit: maxRpm,
        });
        recordOpTime(ins.operationIndex, ins.operationLabel, station, curTime, curTime + dur);
        curTime += dur;
        break;
      }
      case 'rapid':
      case 'home': {
        const endX = ins.targetX;
        const endZ = ins.targetZ;
        const dist = Math.hypot(endX - curX, endZ - curZ);
        const dur = dist > 1e-6 ? (dist / rapidSpeedMmMin) * 60 : 0;
        const avgD = Math.max(Math.abs(curX) + Math.abs(endX), 0.1);
        const rpm = computeRpm(spindleMode, spindleDir, spindleValue, maxRpm, maxMachineRpm, avgD);
        const vc = (Math.PI * avgD * rpm) / 1000;
        segments.push({
          index: segments.length,
          kind: ins.kind,
          line: ins.line,
          rawLine: ins.rawLine,
          operationIndex: ins.operationIndex,
          operationLabel: ins.operationLabel,
          station,
          startX: curX,
          startZ: curZ,
          endX,
          endZ,
          startTimeSec: curTime,
          durationSec: dur,
          endTimeSec: curTime + dur,
          distanceMm: dist,
          spindleDir,
          spindleMode,
          rpm,
          vcMMin: vc,
          feedMmRev: 0,
          feedRateMmMin: rapidSpeedMmMin,
          coolantOn,
          noseComp,
          maxRpmLimit: maxRpm,
        });
        recordOpTime(ins.operationIndex, ins.operationLabel, station, curTime, curTime + dur);
        curX = endX;
        curZ = endZ;
        curTime += dur;
        break;
      }
      case 'linear': {
        const toolMeta = options.getToolNoseRadius?.(station) ?? { re: 0, quadrant: 3 };
        const comp = noseCompVector(noseComp, toolMeta.re, toolMeta.quadrant, turretSide);
        const endX = ins.targetX + comp.dx;
        const endZ = ins.targetZ + comp.dz;
        const dist = Math.hypot(endX - curX, endZ - curZ);
        const avgD = Math.max(Math.abs(curX) + Math.abs(endX), 0.5);
        const rpm = computeRpm(spindleMode, spindleDir, spindleValue, maxRpm, maxMachineRpm, avgD);
        const vc = (Math.PI * avgD * rpm) / 1000;
        const vf = ins.feedMode === 'mm-per-rev' ? ins.feed * Math.max(rpm, 60) : ins.feed;
        const fRev = ins.feedMode === 'mm-per-rev' ? ins.feed : rpm > 0 ? ins.feed / rpm : 0;
        const dur = dist > 1e-6 ? (dist / Math.max(vf, 1)) * 60 : 0;

        segments.push({
          index: segments.length,
          kind: 'linear',
          line: ins.line,
          rawLine: ins.rawLine,
          operationIndex: ins.operationIndex,
          operationLabel: ins.operationLabel,
          station,
          startX: curX,
          startZ: curZ,
          endX,
          endZ,
          startTimeSec: curTime,
          durationSec: dur,
          endTimeSec: curTime + dur,
          distanceMm: dist,
          spindleDir,
          spindleMode,
          rpm,
          vcMMin: vc,
          feedMmRev: fRev,
          feedRateMmMin: vf,
          coolantOn,
          noseComp,
          maxRpmLimit: maxRpm,
        });
        recordOpTime(ins.operationIndex, ins.operationLabel, station, curTime, curTime + dur);
        curX = endX;
        curZ = endZ;
        curTime += dur;
        break;
      }
      case 'arc': {
        const endX = ins.targetX;
        const endZ = ins.targetZ;
        const sense = g18ArcSenseSign(ins.direction === 'cw' ? 'G2' : 'G3', turretSide);

        // Compute arc center in (Z, X) plane
        let cZ = curZ + ins.kOffset;
        let cX = curX + ins.iOffset;
        let radius = Math.hypot(curX - cX, curZ - cZ);

        if (ins.radius !== undefined && Math.abs(ins.iOffset) < 1e-9 && Math.abs(ins.kOffset) < 1e-9) {
          const rAbs = Math.abs(ins.radius);
          const dZ = endZ - curZ;
          const dX = endX - curX;
          const chord = Math.hypot(dZ, dX);
          if (chord < 1e-6 || chord > 2 * rAbs + 1e-4) {
            warnings.push({ line: ins.line, message: `Radio R=${rAbs} mm incompatible con la cuerda del arco (${chord.toFixed(2)} mm); interpolado linealmente.` });
            radius = rAbs;
            cZ = (curZ + endZ) / 2;
            cX = (curX + endX) / 2;
          } else {
            const h = Math.sqrt(Math.max(0, rAbs * rAbs - (chord * chord) / 4));
            const midZ = (curZ + endZ) / 2;
            const midX = (curX + endX) / 2;
            const nx = -dX / chord;
            const nz = dZ / chord;
            const sign = (ins.radius >= 0 ? 1 : -1) * sense;
            cZ = midZ + nx * h * sign;
            cX = midX + nz * h * sign;
            radius = rAbs;
          }
        }

        const startAng = Math.atan2(curX - cX, curZ - cZ);
        const endAng = Math.atan2(endX - cX, endZ - cZ);
        let sweep = endAng - startAng;
        if (sense > 0) {
          while (sweep <= 0) sweep += Math.PI * 2;
        } else {
          while (sweep >= 0) sweep -= Math.PI * 2;
        }
        if (Math.abs(sweep) > Math.PI * 2 - 1e-5) sweep = 0;

        const arcLen = Math.max(Math.abs(sweep) * radius, Math.hypot(endX - curX, endZ - curZ));
        const steps = Math.max(10, Math.min(64, Math.ceil(arcLen / 0.5)));
        const pathPoints: { x: number; z: number }[] = [];
        for (let s = 0; s <= steps; s++) {
          const ang = startAng + (sweep * s) / steps;
          pathPoints.push({
            x: cX + Math.sin(ang) * radius,
            z: cZ + Math.cos(ang) * radius,
          });
        }
        // Guarantee exact endpoints
        pathPoints[0] = { x: curX, z: curZ };
        pathPoints[pathPoints.length - 1] = { x: endX, z: endZ };

        const avgD = Math.max(Math.abs(curX) + Math.abs(endX), 0.5);
        const rpm = computeRpm(spindleMode, spindleDir, spindleValue, maxRpm, maxMachineRpm, avgD);
        const vc = (Math.PI * avgD * rpm) / 1000;
        const vf = ins.feedMode === 'mm-per-rev' ? ins.feed * Math.max(rpm, 60) : ins.feed;
        const fRev = ins.feedMode === 'mm-per-rev' ? ins.feed : rpm > 0 ? ins.feed / rpm : 0;
        const dur = arcLen > 1e-6 ? (arcLen / Math.max(vf, 1)) * 60 : 0;

        segments.push({
          index: segments.length,
          kind: 'arc',
          line: ins.line,
          rawLine: ins.rawLine,
          operationIndex: ins.operationIndex,
          operationLabel: ins.operationLabel,
          station,
          startX: curX,
          startZ: curZ,
          endX,
          endZ,
          startTimeSec: curTime,
          durationSec: dur,
          endTimeSec: curTime + dur,
          distanceMm: arcLen,
          spindleDir,
          spindleMode,
          rpm,
          vcMMin: vc,
          feedMmRev: fRev,
          feedRateMmMin: vf,
          coolantOn,
          noseComp,
          maxRpmLimit: maxRpm,
          pathPoints,
        });
        recordOpTime(ins.operationIndex, ins.operationLabel, station, curTime, curTime + dur);
        curX = endX;
        curZ = endZ;
        curTime += dur;
        break;
      }
      case 'thread': {
        const endX = ins.targetX;
        const endZ = ins.targetZ;
        const dist = Math.hypot(endX - curX, endZ - curZ);
        const avgD = Math.max(Math.abs(curX) + Math.abs(endX), 0.5);
        const rpm = computeRpm(spindleMode, spindleDir, spindleValue, maxRpm, maxMachineRpm, avgD);
        const vc = (Math.PI * avgD * rpm) / 1000;
        const vf = ins.leadMmPerRev * Math.max(rpm, 60);
        const dur = dist > 1e-6 ? (dist / Math.max(vf, 1)) * 60 : 0;

        segments.push({
          index: segments.length,
          kind: 'thread',
          line: ins.line,
          rawLine: ins.rawLine,
          operationIndex: ins.operationIndex,
          operationLabel: ins.operationLabel,
          station,
          startX: curX,
          startZ: curZ,
          endX,
          endZ,
          startTimeSec: curTime,
          durationSec: dur,
          endTimeSec: curTime + dur,
          distanceMm: dist,
          spindleDir,
          spindleMode,
          rpm,
          vcMMin: vc,
          feedMmRev: ins.leadMmPerRev,
          feedRateMmMin: vf,
          coolantOn,
          noseComp,
          threadLeadMm: ins.leadMmPerRev,
          maxRpmLimit: maxRpm,
        });
        recordOpTime(ins.operationIndex, ins.operationLabel, station, curTime, curTime + dur);
        curX = endX;
        curZ = endZ;
        curTime += dur;
        break;
      }
      default:
        break;
    }
  }

  return {
    segments,
    totalDurationSec: curTime,
    operations: Array.from(opBounds.values()).map((o) => ({
      index: o.index,
      label: o.label,
      station: o.station,
      startTimeSec: o.start,
      endTimeSec: o.end,
    })),
    warnings,
  };
}

export * from './millMotionPlanner';
