import type { MachineProfile } from '../../data/schemas/machine.schema';
import type { ActiveLatheToolParams, LatheRadialProfile } from '../material-removal/latheRadialProfile';
import type { MotionSegment } from '../motion-planner';

export type CollisionKind =
  | 'RAPID_IN_MATERIAL'
  | 'SPINDLE_OFF_CUT'
  | 'CHUCK_COLLISION'
  | 'NON_CUTTING_BODY'
  | 'AXIS_LIMIT_EXCEEDED'
  | 'VISE_COLLISION'
  | 'TABLE_COLLISION';

export interface CollisionEvent {
  readonly id: string;
  readonly segmentIndex: number;
  readonly line: number;
  readonly timeSec: number;
  readonly kind: CollisionKind;
  readonly severity: 'critical' | 'warning';
  readonly positionWcs: { readonly x: number; readonly y?: number; readonly z: number };
  readonly message: string;
}

export function detectSegmentCollisions(
  segment: MotionSegment,
  profile: LatheRadialProfile,
  tool: ActiveLatheToolParams,
  machine: MachineProfile,
): readonly CollisionEvent[] {
  const events: CollisionEvent[] = [];
  if (segment.kind === 'dwell' || segment.kind === 'tool-change') return events;

  const pts = segment.pathPoints ?? [
    { x: segment.startX, z: segment.startZ },
    { x: segment.endX, z: segment.endZ },
  ];

  // 1. Axis limits check (MCS approx = WCS radial/axial for base offset)
  const xMin = machine.axisLimitsMm.x.min;
  const xMax = machine.axisLimitsMm.x.max;
  const zMinLim = machine.axisLimitsMm.z.min;
  const zMaxLim = machine.axisLimitsMm.z.max;
  if (
    segment.endX < xMin ||
    segment.endX > xMax ||
    segment.endZ < zMinLim ||
    segment.endZ > zMaxLim
  ) {
    events.push({
      id: `col-${segment.index}-limit`,
      segmentIndex: segment.index,
      line: segment.line,
      timeSec: segment.startTimeSec,
      kind: 'AXIS_LIMIT_EXCEEDED',
      severity: 'critical',
      positionWcs: { x: segment.endX, z: segment.endZ },
      message: `Línea ${segment.line}: posición fuera de límites de ejes (X=${segment.endX.toFixed(1)} r, Z=${segment.endZ.toFixed(1)} mm).`,
    });
  }

  // 2. Chuck & jaw zone collision
  const chuckFaceZ = profile.getExposedMinZ();
  const chuckOuterR = (machine.chuckOuterDiameterMm ?? 160) / 2;
  const chuckSafetyZ = chuckFaceZ + 1.5;

  let hitRapid = false;
  let hitSpindleOff = false;
  let hitChuck = false;
  let hitShank = false;

  for (let p = 0; p < pts.length - 1; p++) {
    const a = pts[p];
    const b = pts[p + 1];
    const dist = Math.hypot(b.x - a.x, b.z - a.z);
    const steps = Math.max(2, Math.ceil(dist / 0.5));

    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const r = a.x + (b.x - a.x) * t;
      const z = a.z + (b.z - a.z) * t;

      // Chuck envelope collision (skip if internal drill stays safely inside bore before chuck face)
      if (!hitChuck && z <= chuckSafetyZ && r <= chuckOuterR && r >= 0) {
        const insideStockAllowed = tool.isInternal || tool.role === 'drilling';
        if (!insideStockAllowed || z <= chuckFaceZ - 5) {
          hitChuck = true;
          events.push({
            id: `col-${segment.index}-chuck`,
            segmentIndex: segment.index,
            line: segment.line,
            timeSec: segment.startTimeSec + segment.durationSec * t,
            kind: 'CHUCK_COLLISION',
            severity: 'critical',
            positionWcs: { x: r, z },
            message: `Línea ${segment.line}: posible colisión con el plato/garras en Z=${z.toFixed(1)} mm (cara de garras en Z=${chuckFaceZ.toFixed(1)} mm).`,
          });
        }
      }

      // Check G0 rapid touching material
      if (segment.kind === 'rapid' && !hitRapid && profile.containsMaterial(r, z, 0.08)) {
        hitRapid = true;
        events.push({
          id: `col-${segment.index}-rapid`,
          segmentIndex: segment.index,
          line: segment.line,
          timeSec: segment.startTimeSec + segment.durationSec * t,
          kind: 'RAPID_IN_MATERIAL',
          severity: 'critical',
          positionWcs: { x: r, z },
          message: `Línea ${segment.line}: colisión en rápido G0 atravesando material (Ø${(r * 2).toFixed(1)} mm, Z=${z.toFixed(1)} mm).`,
        });
      }

      // Check cutting move (G1/G2/G3/G32) with spindle stopped
      if (
        (segment.kind === 'linear' || segment.kind === 'arc' || segment.kind === 'thread') &&
        (segment.spindleDir === 'off' || segment.rpm <= 0) &&
        !hitSpindleOff &&
        profile.containsMaterial(r, z, 0.08)
      ) {
        hitSpindleOff = true;
        events.push({
          id: `col-${segment.index}-spindle`,
          segmentIndex: segment.index,
          line: segment.line,
          timeSec: segment.startTimeSec + segment.durationSec * t,
          kind: 'SPINDLE_OFF_CUT',
          severity: 'critical',
          positionWcs: { x: r, z },
          message: `Línea ${segment.line}: herramienta tocando material con el husillo detenido (M5 / 0 RPM).`,
        });
      }

      // Check non-cutting shank body behind external insert tip colliding with higher shoulder
      if (
        !tool.isInternal &&
        tool.role !== 'drilling' &&
        tool.role !== 'grooving' &&
        !hitShank &&
        segment.kind === 'linear'
      ) {
        // Sample point on non-cutting shank offset slightly right (+Z) and radially up (+X)
        const shankZ = z + 9;
        const shankR = r + 6;
        if (profile.containsMaterial(shankR, shankZ, 0.4)) {
          hitShank = true;
          events.push({
            id: `col-${segment.index}-shank`,
            segmentIndex: segment.index,
            line: segment.line,
            timeSec: segment.startTimeSec + segment.durationSec * t,
            kind: 'NON_CUTTING_BODY',
            severity: 'warning',
            positionWcs: { x: shankR, z: shankZ },
            message: `Línea ${segment.line}: advertencia de interferencia del cuerpo no cortante (portaherramientas) en Z=${shankZ.toFixed(1)} mm.`,
          });
        }
      }
    }
  }

  return events;
}
