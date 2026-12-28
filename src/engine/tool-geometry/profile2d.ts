import type { Vec2 } from '../kinematics/frames';
import { degToRad } from '../kinematics/units';
import type { DecodedIso1832Insert, DecodedIso5608Holder, LatheToolGeometry2D } from './types';

function normalizeVec2(v: Vec2): Vec2 {
  const len = Math.hypot(v.x, v.y);
  return len > 1e-9 ? { x: v.x / len, y: v.y / len } : { x: 0, y: 1 };
}

function buildRoundedCornerPolygon(
  p0: Vec2,
  p1: Vec2,
  p2: Vec2,
  p3: Vec2,
  cornerRadius: number,
  arcSamples = 8,
): { poly: Vec2[]; noseCenter: Vec2 } {
  // Edges from cutting tip p0
  const uLead = normalizeVec2({ x: p1.x - p0.x, y: p1.y - p0.y });
  const uTrail = normalizeVec2({ x: p3.x - p0.x, y: p3.y - p0.y });
  const edgeLeadLen = Math.hypot(p1.x - p0.x, p1.y - p0.y);
  const edgeTrailLen = Math.hypot(p3.x - p0.x, p3.y - p0.y);

  const cosIncluded = Math.max(-0.98, Math.min(0.98, uLead.x * uTrail.x + uLead.y * uTrail.y));
  const included = Math.acos(cosIncluded);
  const halfAngle = Math.max(0.18, included / 2);

  // Clamp nose radius so tangency points never pass 40% of the edge
  const maxTang = Math.min(edgeLeadLen, edgeTrailLen) * 0.4;
  const maxRe = maxTang * Math.tan(halfAngle);
  const re = Math.max(0.08, Math.min(cornerRadius, maxRe));
  const tangDist = re / Math.tan(halfAngle);
  const centerDist = re / Math.sin(halfAngle);

  const bisector = normalizeVec2({ x: uLead.x + uTrail.x, y: uLead.y + uTrail.y });
  const noseCenter: Vec2 = {
    x: p0.x + bisector.x * centerDist,
    y: p0.y + bisector.y * centerDist,
  };

  const tLead: Vec2 = { x: p0.x + uLead.x * tangDist, y: p0.y + uLead.y * tangDist };
  const tTrail: Vec2 = { x: p0.x + uTrail.x * tangDist, y: p0.y + uTrail.y * tangDist };

  const aLead = Math.atan2(tLead.y - noseCenter.y, tLead.x - noseCenter.x);
  const aTrail = Math.atan2(tTrail.y - noseCenter.y, tTrail.x - noseCenter.x);
  let sweep = aTrail - aLead;
  while (sweep > Math.PI) sweep -= Math.PI * 2;
  while (sweep < -Math.PI) sweep += Math.PI * 2;

  const poly: Vec2[] = [];
  for (let i = 0; i <= arcSamples; i++) {
    const a = aLead + (sweep * i) / arcSamples;
    poly.push({
      x: noseCenter.x + Math.cos(a) * re,
      y: noseCenter.y + Math.sin(a) * re,
    });
  }

  // Slight chamfer rounding on the other three insert corners for crispness
  const cornerRound = Math.min(0.45, re * 0.65);
  const pushRounded = (prev: Vec2, cur: Vec2, next: Vec2) => {
    const dPrev = normalizeVec2({ x: prev.x - cur.x, y: prev.y - cur.y });
    const dNext = normalizeVec2({ x: next.x - cur.x, y: next.y - cur.y });
    poly.push(
      { x: cur.x + dPrev.x * cornerRound, y: cur.y + dPrev.y * cornerRound },
      { x: cur.x + dNext.x * cornerRound, y: cur.y + dNext.y * cornerRound },
    );
  };
  pushRounded(p0, p3, p2);
  pushRounded(p3, p2, p1);
  pushRounded(p2, p1, p0);

  return { poly, noseCenter };
}

/**
 * Generates pure 2D cutting/non-cutting polygons in the lathe (Z, X) plane
 * relative to the theoretical sharp tip (0, 0), shared by BOTH collision checks
 * and Three.js ExtrudeGeometry so math and rendered visuals match 1:1.
 *
 * Convention for external right-hand tool (rear turret, +X up/radial, +Z right):
 *   x_local = Z offset from tip (mm)
 *   y_local = X radial offset from tip (mm, positive away from centerline)
 */
export function buildLatheToolGeometry2D(
  insert: DecodedIso1832Insert,
  holder: DecodedIso5608Holder,
): LatheToolGeometry2D {
  const re = Math.max(0.15, insert.RE);
  const le = Math.min(insert.LE, insert.IC * 1.12);
  const includedRad = degToRad(Math.min(insert.includedAngleDeg, 120));

  if (holder.isInternal) {
    // Internal boring bar: theoretical tip at (0, 0), facing chuck (-Z), cutting inward wall (+X down -> bar hangs at -X/+Z)
    const kaprRad = degToRad(Math.max(85, Math.min(100, holder.KAPR)));
    const p0: Vec2 = { x: 0, y: 0 };
    const leadAngle = -kaprRad;
    const trailAngle = leadAngle - includedRad * 0.92;
    const p1: Vec2 = { x: -Math.cos(leadAngle) * le * 0.78, y: Math.sin(leadAngle) * le * 0.78 };
    const p3: Vec2 = { x: -Math.cos(trailAngle) * le * 0.78, y: Math.sin(trailAngle) * le * 0.78 };
    const p2: Vec2 = { x: p1.x + p3.x, y: p1.y + p3.y };

    const { poly, noseCenter } = buildRoundedCornerPolygon(p0, p1, p2, p3, re, 8);
    const holeCenter: Vec2 = { x: (p0.x + p2.x) * 0.5, y: (p0.y + p2.y) * 0.5 };
    const barDia = holder.HF;
    const barLen = Math.min(holder.OAL, 108);
    const barStartZ = Math.max(p2.x - 1.5, 4);
    const nonCuttingBody: Vec2[] = [
      { x: barStartZ, y: Math.min(p2.y, -1.5) },
      { x: barLen, y: Math.min(p2.y, -1.5) },
      { x: barLen, y: Math.min(p2.y, -1.5) - barDia },
      { x: barStartZ, y: Math.min(p2.y, -1.5) - barDia },
    ];
    return {
      cuttingZone: poly,
      nonCuttingBody,
      noseRadiusCenter: noseCenter,
      holeCenter,
      RE: re,
      LE: le,
      isInternal: true,
    };
  }

  // External right-hand tool (rear turret)
  const kaprRad = degToRad(holder.KAPR);
  const dirLeadZ = -Math.cos(kaprRad);
  const dirLeadX = Math.sin(kaprRad);
  const trailAngle = kaprRad + includedRad;
  const dirTrailZ = -Math.cos(trailAngle);
  const dirTrailX = Math.sin(trailAngle);

  const p0: Vec2 = { x: 0, y: 0 };
  const p1: Vec2 = { x: dirLeadZ * le, y: dirLeadX * le };
  const p3: Vec2 = { x: dirTrailZ * le, y: dirTrailX * le };
  const p2: Vec2 = { x: p1.x + p3.x, y: p1.y + p3.y };

  const { poly, noseCenter } = buildRoundedCornerPolygon(p0, p1, p2, p3, re, 10);
  const holeCenter: Vec2 = { x: (p0.x + p2.x) * 0.5, y: (p0.y + p2.y) * 0.5 };

  // Pocketed L-shaped shank body that seats the insert from behind (p1 -> p2 -> p3)
  // without ever piercing through the insert body.
  const shankW = holder.B;
  const shankLen = Math.min(holder.OAL, 100);
  const pocketBackX = Math.max(p2.x, p3.x) + 0.6;
  const pocketTopY = Math.max(p1.y, p2.y) + 0.6;
  const rightEdgeX = Math.max(pocketBackX + shankW * 0.55, shankW * 0.92);
  const leftEdgeX = Math.min(p1.x - 1.2, -2.0);
  const shoulderLowY = Math.max(p3.y + 0.8, 3.2);

  const nonCuttingBody: Vec2[] = [
    { x: pocketBackX, y: shoulderLowY },
    { x: rightEdgeX, y: shoulderLowY + 4.5 },
    { x: rightEdgeX, y: shankLen },
    { x: leftEdgeX, y: shankLen },
    { x: leftEdgeX, y: pocketTopY },
    { x: pocketBackX, y: pocketTopY },
  ];

  return {
    cuttingZone: poly,
    nonCuttingBody,
    noseRadiusCenter: noseCenter,
    holeCenter,
    RE: re,
    LE: le,
    isInternal: false,
  };
}
