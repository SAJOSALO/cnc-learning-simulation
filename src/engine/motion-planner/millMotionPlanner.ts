import type { MillIrProgram, SpindleDirection } from '../cnc-ir';
import type { MotionPlan, MotionSegment } from './index';

export interface MillMotionPlanOptions {
  readonly maxMachineRpm?: number;
  readonly rapidSpeedMmMin?: number;
  readonly toolChangeSec?: number;
  readonly homePositionMm?: { readonly x: number; readonly y: number; readonly z: number };
  readonly getToolDiameterMm?: (station: number) => number;
}

function discretizeXyArc(
  startX: number,
  startY: number,
  startZ: number,
  endX: number,
  endY: number,
  endZ: number,
  iOffset: number,
  jOffset: number,
  radius: number | undefined,
  direction: 'cw' | 'ccw',
  aVal?: number,
  cVal?: number,
): { x: number; y: number; z: number; a?: number; c?: number }[] {
  let cx = startX + iOffset;
  let cy = startY + jOffset;

  if (iOffset === 0 && jOffset === 0 && radius !== undefined && Math.abs(radius) > 1e-6) {
    const dx = endX - startX;
    const dy = endY - startY;
    const chord = Math.hypot(dx, dy);
    const rAbs = Math.abs(radius);
    if (chord > 1e-6 && chord <= rAbs * 2 + 1e-4) {
      const mx = (startX + endX) / 2;
      const my = (startY + endY) / 2;
      const h = Math.sqrt(Math.max(0, rAbs * rAbs - (chord / 2) ** 2));
      const nx = -dy / chord;
      const ny = dx / chord;
      const sign = (direction === 'ccw' ? 1 : -1) * (radius >= 0 ? 1 : -1);
      cx = mx + nx * h * sign;
      cy = my + ny * h * sign;
    }
  }

  const r = Math.hypot(startX - cx, startY - cy);
  if (r < 1e-4) {
    return [
      { x: startX, y: startY, z: startZ, a: aVal, c: cVal },
      { x: endX, y: endY, z: endZ, a: aVal, c: cVal },
    ];
  }

  const startAng = Math.atan2(startY - cy, startX - cx);
  const endAng = Math.atan2(endY - cy, endX - cx);
  let sweep = endAng - startAng;

  const isFullCircle = Math.hypot(endX - startX, endY - startY) < 1e-4;
  if (isFullCircle) {
    sweep = direction === 'ccw' ? Math.PI * 2 : -Math.PI * 2;
  } else if (direction === 'ccw') {
    while (sweep <= 1e-6) sweep += Math.PI * 2;
  } else {
    while (sweep >= -1e-6) sweep -= Math.PI * 2;
  }

  const arcLen = Math.abs(sweep) * r;
  const stepsByLen = Math.ceil(arcLen / 1.0);
  const stepsByDeg = Math.ceil((Math.abs(sweep) * 180) / Math.PI / 6);
  const steps = Math.max(8, Math.min(240, Math.max(stepsByLen, stepsByDeg)));

  const pts: { x: number; y: number; z: number; a?: number; c?: number }[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const ang = startAng + sweep * t;
    pts.push({
      x: cx + Math.cos(ang) * r,
      y: cy + Math.sin(ang) * r,
      z: startZ + (endZ - startZ) * t,
      a: aVal,
      c: cVal,
    });
  }
  pts[0] = { x: startX, y: startY, z: startZ, a: aVal, c: cVal };
  pts[pts.length - 1] = { x: endX, y: endY, z: endZ, a: aVal, c: cVal };
  return pts;
}

export function planMillMotion(
  program: MillIrProgram,
  options: MillMotionPlanOptions = {},
): MotionPlan {
  const maxMachineRpm = options.maxMachineRpm ?? 12000;
  const rapidSpeed = options.rapidSpeedMmMin ?? 20000;
  const toolChangeSec = options.toolChangeSec ?? 1.8;
  const home = options.homePositionMm ?? { x: 0, y: 0, z: 60 };
  const getToolDia = options.getToolDiameterMm ?? (() => 12);

  const segments: MotionSegment[] = [];
  const warnings: { line: number; message: string }[] = [];

  let curX = home.x;
  let curY = home.y;
  let curZ = home.z;
  let curA = 0;
  let curC = 0;
  let curTime = 0;
  let station = 1;
  let spindleDir: SpindleDirection = 'off';
  let rpm = 0;
  let coolantOn = false;

  const opRanges = new Map<number, { label: string; station: number; start: number; end: number }>();
  const touchOp = (opIdx: number, label: string, st: number, t0: number, t1: number) => {
    const existing = opRanges.get(opIdx);
    if (!existing) {
      opRanges.set(opIdx, { label, station: st, start: t0, end: t1 });
    } else {
      existing.end = Math.max(existing.end, t1);
      existing.station = st;
    }
  };

  for (const inst of program.instructions) {
    if (inst.kind === 'spindle') {
      spindleDir = inst.direction;
      rpm = spindleDir === 'off' ? 0 : Math.min(maxMachineRpm, inst.rpm);
      continue;
    }
    if (inst.kind === 'coolant') {
      coolantOn = inst.enabled;
      continue;
    }
    if (
      inst.kind === 'length-comp' ||
      inst.kind === 'radius-comp' ||
      inst.kind === 'work-offset' ||
      inst.kind === 'stop'
    ) {
      continue;
    }

    const dc = getToolDia(station);
    const vcMMin = spindleDir === 'off' || rpm <= 0 ? 0 : (Math.PI * dc * rpm) / 1000;

    if (inst.kind === 'tool-change') {
      station = inst.station;
      const startT = curTime;
      const endT = startT + toolChangeSec;
      segments.push({
        index: segments.length,
        kind: 'tool-change',
        line: inst.line,
        rawLine: inst.rawLine,
        operationIndex: inst.operationIndex,
        operationLabel: inst.operationLabel,
        station,
        startX: curX,
        startY: curY,
        startZ: curZ,
        endX: curX,
        endY: curY,
        endZ: curZ,
        startA: curA,
        endA: curA,
        startC: curC,
        endC: curC,
        startTimeSec: startT,
        durationSec: toolChangeSec,
        endTimeSec: endT,
        distanceMm: 0,
        spindleDir,
        spindleMode: 'rpm',
        rpm: 0,
        vcMMin: 0,
        feedMmRev: 0,
        feedRateMmMin: 0,
        coolantOn,
        noseComp: 'off',
      });
      touchOp(inst.operationIndex, inst.operationLabel, station, startT, endT);
      curTime = endT;
      continue;
    }

    if (inst.kind === 'dwell') {
      const startT = curTime;
      const endT = startT + inst.durationSec;
      segments.push({
        index: segments.length,
        kind: 'dwell',
        line: inst.line,
        rawLine: inst.rawLine,
        operationIndex: inst.operationIndex,
        operationLabel: inst.operationLabel,
        station,
        startX: curX,
        startY: curY,
        startZ: curZ,
        endX: curX,
        endY: curY,
        endZ: curZ,
        startA: curA,
        endA: curA,
        startC: curC,
        endC: curC,
        startTimeSec: startT,
        durationSec: inst.durationSec,
        endTimeSec: endT,
        distanceMm: 0,
        spindleDir,
        spindleMode: 'rpm',
        rpm,
        vcMMin,
        feedMmRev: 0,
        feedRateMmMin: 0,
        coolantOn,
        noseComp: 'off',
      });
      touchOp(inst.operationIndex, inst.operationLabel, station, startT, endT);
      curTime = endT;
      continue;
    }

    if (inst.kind === 'arc') {
      const pts3 = discretizeXyArc(
        curX,
        curY,
        curZ,
        inst.targetX,
        inst.targetY,
        inst.targetZ,
        inst.iOffset,
        inst.jOffset,
        inst.radius,
        inst.direction,
        curA,
        curC,
      );
      let dist = 0;
      for (let i = 1; i < pts3.length; i++) {
        dist += Math.hypot(pts3[i].x - pts3[i - 1].x, pts3[i].y - pts3[i - 1].y, pts3[i].z - pts3[i - 1].z);
      }
      const feedMmMin = Math.max(10, inst.feedMmMin);
      const dur = Math.max(0.02, (dist / feedMmMin) * 60);
      const startT = curTime;
      const endT = startT + dur;
      segments.push({
        index: segments.length,
        kind: 'arc',
        line: inst.line,
        rawLine: inst.rawLine,
        operationIndex: inst.operationIndex,
        operationLabel: inst.operationLabel,
        station,
        startX: curX,
        startY: curY,
        startZ: curZ,
        endX: inst.targetX,
        endY: inst.targetY,
        endZ: inst.targetZ,
        startA: curA,
        endA: curA,
        startC: curC,
        endC: curC,
        startTimeSec: startT,
        durationSec: dur,
        endTimeSec: endT,
        distanceMm: dist,
        spindleDir,
        spindleMode: 'rpm',
        rpm,
        vcMMin,
        feedMmRev: rpm > 0 ? feedMmMin / rpm : 0,
        feedRateMmMin: feedMmMin,
        coolantOn,
        noseComp: 'off',
        pathPoints3d: pts3,
      });
      touchOp(inst.operationIndex, inst.operationLabel, station, startT, endT);
      curX = inst.targetX;
      curY = inst.targetY;
      curZ = inst.targetZ;
      curTime = endT;
      continue;
    }

    // rapid / linear / home
    const nextA = inst.targetA ?? curA;
    const nextC = inst.targetC ?? curC;
    const distLin = Math.hypot(inst.targetX - curX, inst.targetY - curY, inst.targetZ - curZ);
    const distRotDeg = Math.hypot(((nextA - curA) * 180) / Math.PI, ((nextC - curC) * 180) / Math.PI);
    const effectiveDist = Math.max(distLin, distRotDeg * 0.8);
    if (effectiveDist < 1e-4) continue;

    const isRapid = inst.kind === 'rapid' || inst.kind === 'home';
    const feedMmMin = isRapid ? rapidSpeed : Math.max(10, inst.feedMmMin);
    const dur = Math.max(0.02, (effectiveDist / feedMmMin) * 60);
    const startT = curTime;
    const endT = startT + dur;

    segments.push({
      index: segments.length,
      kind: inst.kind === 'home' ? 'home' : inst.kind === 'rapid' ? 'rapid' : 'linear',
      line: inst.line,
      rawLine: inst.rawLine,
      operationIndex: inst.operationIndex,
      operationLabel: inst.operationLabel,
      station,
      startX: curX,
      startY: curY,
      startZ: curZ,
      endX: inst.targetX,
      endY: inst.targetY,
      endZ: inst.targetZ,
      startA: curA,
      endA: nextA,
      startC: curC,
      endC: nextC,
      startTimeSec: startT,
      durationSec: dur,
      endTimeSec: endT,
      distanceMm: distLin,
      spindleDir,
      spindleMode: 'rpm',
      rpm,
      vcMMin,
      feedMmRev: rpm > 0 ? feedMmMin / rpm : 0,
      feedRateMmMin: feedMmMin,
      coolantOn,
      noseComp: 'off',
      pathPoints3d: [
        { x: curX, y: curY, z: curZ, a: curA, c: curC },
        { x: inst.targetX, y: inst.targetY, z: inst.targetZ, a: nextA, c: nextC },
      ],
    });
    touchOp(inst.operationIndex, inst.operationLabel, station, startT, endT);
    curX = inst.targetX;
    curY = inst.targetY;
    curZ = inst.targetZ;
    curA = nextA;
    curC = nextC;
    curTime = endT;
  }

  const operations = Array.from(opRanges.entries()).map(([index, r]) => ({
    index,
    label: r.label,
    station: r.station,
    startTimeSec: r.start,
    endTimeSec: r.end,
  }));

  return {
    segments,
    totalDurationSec: curTime,
    operations,
    warnings,
  };
}
