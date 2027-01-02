import type { MachineProfile } from '../../data/schemas/machine.schema';
import type { BlockStockSpec } from '../../data/schemas/stock.schema';
import type { MillToolSpec } from '../../data/schemas/tooling.schema';
import type { MillHeightfieldProfile } from '../material-removal/millHeightfieldProfile';
import type { MotionSegment } from '../motion-planner';
import type { CollisionEvent } from './latheCollision';

export function detectMillSegmentCollisions(
  segment: MotionSegment,
  profile: MillHeightfieldProfile,
  tool: MillToolSpec,
  machine: MachineProfile,
  stock: BlockStockSpec,
): readonly CollisionEvent[] {
  const events: CollisionEvent[] = [];
  if (segment.kind === 'dwell' || segment.kind === 'tool-change') return events;

  const endY = segment.endY ?? 0;

  // 1. Axis limits check
  const limX = machine.axisLimitsMm.x;
  const limY = machine.axisLimitsMm.y ?? { min: -300, max: 300 };
  const limZ = machine.axisLimitsMm.z;
  if (
    segment.endX < limX.min ||
    segment.endX > limX.max ||
    endY < limY.min ||
    endY > limY.max ||
    segment.endZ < limZ.min ||
    segment.endZ > limZ.max
  ) {
    events.push({
      id: `mill-col-${segment.index}-limit`,
      segmentIndex: segment.index,
      line: segment.line,
      timeSec: segment.startTimeSec,
      kind: 'AXIS_LIMIT_EXCEEDED',
      severity: 'critical',
      positionWcs: { x: segment.endX, y: endY, z: segment.endZ },
      message: `Línea ${segment.line}: posición fuera de límites de la máquina (X=${segment.endX.toFixed(1)}, Y=${endY.toFixed(1)}, Z=${segment.endZ.toFixed(1)} mm).`,
    });
  }

  const pts = segment.pathPoints3d ?? [
    { x: segment.startX, y: segment.startY ?? 0, z: segment.startZ },
    { x: segment.endX, y: endY, z: segment.endZ },
  ];

  const halfW = stock.width / 2;
  const halfD = stock.depth / 2;
  const stockBottomZ = -stock.height;
  const toolR = tool.DC / 2;

  let hitRapid = false;
  let hitSpindleOff = false;
  let hitVise = false;

  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const dist = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    const steps = Math.max(2, Math.ceil(dist / 1.5));

    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const x = a.x + (b.x - a.x) * t;
      const y = a.y + (b.y - a.y) * t;
      const z = a.z + (b.z - a.z) * t;

      // Vise / parallel collision check (below stock bottom or hitting steel jaws outside stock Y)
      if (!hitVise) {
        const hitParallels = z < stockBottomZ - 0.15;
        const outsideY = Math.abs(y) + toolR > halfD + 1.0 && Math.abs(y) - toolR < halfD + 28;
        const insideXJaw = Math.abs(x) - toolR < halfW + 12;
        const hitJaws = outsideY && insideXJaw && z < stockBottomZ + 6;
        if (hitParallels || hitJaws) {
          hitVise = true;
          events.push({
            id: `mill-col-${segment.index}-vise`,
            segmentIndex: segment.index,
            line: segment.line,
            timeSec: segment.startTimeSec + segment.durationSec * t,
            kind: 'VISE_COLLISION',
            severity: 'critical',
            positionWcs: { x, y, z },
            message: `Línea ${segment.line}: colisión de ${tool.name} contra ${hitParallels ? 'paralelas/base de prensa' : 'mordazas de la prensa'} (Z=${z.toFixed(1)} mm).`,
          });
        }
      }

      if (profile.intersectsMaterialAt(x, y, z, tool)) {
        if ((segment.kind === 'rapid' || segment.kind === 'home') && !hitRapid) {
          hitRapid = true;
          events.push({
            id: `mill-col-${segment.index}-rapid`,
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
            id: `mill-col-${segment.index}-spindle`,
            segmentIndex: segment.index,
            line: segment.line,
            timeSec: segment.startTimeSec + segment.durationSec * t,
            kind: 'SPINDLE_OFF_CUT',
            severity: 'critical',
            positionWcs: { x, y, z },
            message: `Línea ${segment.line}: corte programado con husillo detenido (M5/S0).`,
          });
        }
      }
    }
  }

  return events;
}
