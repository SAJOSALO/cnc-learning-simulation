export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface Vec2 {
  readonly x: number;
  readonly y: number;
}

export type CoordinateFrameId = 'MCS' | 'WCS' | 'TCS';

export type WorkOffsetId = 'G54' | 'G55' | 'G56' | 'G57' | 'G58' | 'G59';

export type WorkOffsetTable = Record<WorkOffsetId, Vec3>;

export type MachineKind = 'lathe' | 'mill-3-axis' | 'mill-5-axis';

export type LatheTurretSide = 'rear' | 'front';

export type XProgrammingMode = 'diameter' | 'radius';

/**
 * Unified 6-axis machine pose in canonical units:
 * linear axes x, y, z in mm; rotary axes a, b, c in rad.
 */
export interface MachineAxesPose {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly a: number;
  readonly b: number;
  readonly c: number;
}

export const ZERO_VEC3: Vec3 = { x: 0, y: 0, z: 0 };

export const ZERO_POSE: MachineAxesPose = {
  x: 0,
  y: 0,
  z: 0,
  a: 0,
  b: 0,
  c: 0,
};

export const DEFAULT_WORK_OFFSETS: WorkOffsetTable = {
  G54: { x: 0, y: 0, z: 0 },
  G55: { x: 0, y: 0, z: 0 },
  G56: { x: 0, y: 0, z: 0 },
  G57: { x: 0, y: 0, z: 0 },
  G58: { x: 0, y: 0, z: 0 },
  G59: { x: 0, y: 0, z: 0 },
};

export function vec3(x: number, y: number, z: number): Vec3 {
  return { x, y, z };
}

export function addVec3(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

export function subVec3(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

export function scaleVec3(v: Vec3, s: number): Vec3 {
  return { x: v.x * s, y: v.y * s, z: v.z * s };
}

export function lengthVec3(v: Vec3): number {
  return Math.hypot(v.x, v.y, v.z);
}

export function distanceVec3(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}
