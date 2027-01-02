import type { MachineProfile } from '../../data/schemas/machine.schema';
import type { BlockStockSpec } from '../../data/schemas/stock.schema';
import type { MillToolSpec } from '../../data/schemas/tooling.schema';
import type { Mill5AxisVoxelProfile } from '../material-removal/mill5xVoxelProfile';
import type { MotionSegment } from '../motion-planner';
import type { CollisionEvent } from './latheCollision';

export function detectMill5xSegmentCollisions(
  segment: MotionSegment,
  profile: Mill5AxisVoxelProfile,
  tool: MillToolSpec,
  machine: MachineProfile,
  stock: BlockStockSpec,
): readonly CollisionEvent[] {
  const events: CollisionEvent[] = [];
  if (segment.kind === 'dwell' || segment.kind === 'tool-change') return events;

  const endY = segment.endY ?? 0;
  const endA = segment.endA ?? 0;
  const endC = segment.endC ?? 0;

  // 1. Linear & rotary axis limit checks
  const lx = machine.axisLimitsMm.x;
  const ly = machine.axisLimitsMm.y ?? { min: -300, max: 300 };
  const lz = machine.axisLimitsMm.z;
  const la = machine.axisLimitsRad?.a;
  const lc = machine.axisLimitsRad?.c;

  const outLinear =
    segment.endX < lx.min ||
    segment.endX > lx.max ||
    endY < ly.min ||
    endY > ly.max ||
    segment.endZ < lz.min ||
    segment.endZ > lz.max;
  const outRotary =
    (la && (endA < la.min - 1e-4 || endA > la.max + 1e-4)) ||
    (lc && (endC < lc.min - 1e-4 || endC > lc.max + 1e-4));

  if (outLinear || outRotary) {
    events.push({
      id: `m5-col-${segment.index}-limit`,
      segmentIndex: segment.index,
      line: segment.line,
      timeSec: segment.startTimeSec,
      kind: 'AXIS_LIMIT_EXCEEDED',
      severity: 'critical',
      positionWcs: { x: segment.endX, y: endY, z: segment.endZ },
      message: `Línea ${segment.line}: límite de eje excedido (A=${((endA * 180) / Math.PI).toFixed(1)}°, C=${((endC * 180) / Math.PI).toFixed(1)}°).`,
    });
  }

  const pts = segment.pathPoints3d ?? [
    { x: segOr(segment.startX), y: segOr(segment.startY), z: segOr(segment.startZ), a: segOr(segment.startA), c: segOr(segment.startC) },
    { x: segment.endX, y: endY, z: segment.endZ, a: endA, c: endC },
  ];

  let hitRapid = false;
  let hitSpindleOff = false;
  let hitTable = false;

  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const dist = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    const steps = Math.max(2, Math.ceil(dist / 3.0));

    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const x = a.x + (b.x - a.x) * t;
      const y = a.y + (b.y - a.y) * t;
      const z = a.z + (b.z - a.z) * t;
      const aRad = (a.a ?? 0) + ((b.a ?? 0) - (a.a ?? 0)) * t;
      const cRad = (a.c ?? 0) + ((b.c ?? 0) - (a.c ?? 0)) * t;

      if (!hitTable && z < -stock.height - 0.5) {
        hitTable = true;
        events.push({
          id: `m5-col-${segment.index}-table`,
          segmentIndex: segment.index,
          line: segment.line,
          timeSec: segment.startTimeSec + segment.durationSec * t,
          kind: 'TABLE_COLLISION',
          severity: 'critical',
          positionWcs: { x, y, z },
          message: `Línea ${segment.line}: colisión contra prensa elevadora o plato trunnion C (Z=${z.toFixed(1)} mm).`,
        });
      }

      if (profile.intersectsMaterialAt({ x, y, z, a: aRad, c: cRad }, tool)) {
        if ((segment.kind === 'rapid' || segment.kind === 'home') && !hitRapid) {
          hitRapid = true;
          events.push({
            id: `m5-col-${segment.index}-rapid`,
            segmentIndex: segment.index,
            line: segment.line,
            timeSec: segment.startTimeSec + segment.durationSec * t,
            kind: 'RAPID_IN_MATERIAL',
            severity: 'critical',
            positionWcs: { x, y, z },
            message: `Línea ${segment.line}: movimiento rápido G0 dentro del material en (${x.toFixed(1)}, ${y.toFixed(1)}, ${z.toFixed(1)} mm).`,
          });
        } else if (
          segment.kind !== 'rapid' &&
          segment.kind !== 'home' &&
          (segment.spindleDir === 'off' || segment.rpm <= 0) &&
          !hitSpindleOff
        ) {
          hitSpindleOff = true;
          events.push({
            id: `m5-col-${segment.index}-spindle`,
            segmentIndex: segment.index,
            line: segment.line,
            timeSec: segment.startTimeSec + segment.durationSec * t,
            kind: 'SPINDLE_OFF_CUT',
            severity: 'critical',
            positionWcs: { x, y, z },
            message: `Línea ${segment.line}: corte 5 ejes con husillo detenido (M5/S0).`,
          });
        }
      }
    }
  }

  return events;
}

function segOr(v: number | undefined): number {
  return v ?? 0;
}
