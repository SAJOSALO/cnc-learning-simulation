import type { Vec2 } from '../kinematics/frames';
import { degToRad } from '../kinematics/units';
import type { DecodedIso1832Insert, DecodedIso5608Holder, LatheToolGeometry2D } from './types';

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
  const re = Math.max(0.05, insert.RE);
  const le = Math.min(insert.LE, insert.IC * 1.15);
  const kaprRad = degToRad(holder.KAPR);
  const includedRad = degToRad(Math.min(insert.includedAngleDeg, 120));

  // Leading cutting edge goes up-right (+Z, +X) or up-left depending on KAPR
  const dirLeadZ = -Math.cos(kaprRad);
  const dirLeadX = Math.sin(kaprRad);

  // Trailing edge offset by included angle
  const trailAngle = kaprRad + includedRad;
  const dirTrailZ = -Math.cos(trailAngle);
  const dirTrailX = Math.sin(trailAngle);

  const p0: Vec2 = { x: 0, y: 0 };
  const p1: Vec2 = { x: dirLeadZ * le, y: dirLeadX * le };
  const p3: Vec2 = { x: dirTrailZ * le, y: dirTrailX * le };
  const p2: Vec2 = { x: p1.x + p3.x, y: p1.y + p3.y };

  // Build non-cutting shank body extending along +X (external) or -Z (internal boring bar)
  let nonCuttingBody: Vec2[];
  if (holder.isInternal) {
    const barDia = holder.HF;
    const barLen = Math.min(holder.OAL, 110);
    nonCuttingBody = [
      { x: 3, y: -2 },
      { x: barLen, y: -2 },
      { x: barLen, y: -barDia - 2 },
      { x: 3, y: -barDia - 2 },
    ];
  } else {
    const shankW = holder.B;
    const shankLen = Math.min(holder.OAL, 100);
    const startX = Math.max(4, p1.y * 0.55);
    nonCuttingBody = [
      { x: -shankW * 0.15, y: startX },
      { x: shankW * 0.85, y: startX },
      { x: shankW * 0.85, y: shankLen },
      { x: -shankW * 0.15, y: shankLen },
    ];
  }

  return {
    cuttingZone: [p0, p1, p2, p3],
    nonCuttingBody,
    noseRadiusCenter: { x: re, y: re },
    RE: re,
  };
}
