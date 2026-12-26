/**
 * Canonical internal units for CNC Learning & Simulation:
 * - Length: mm
 * - Time: s
 * - Spindle angular speed: rpm
 * - Kinematic angle: rad
 *
 * G20 inch conversion happens ONCE in the G-code parser before emitting CNC-IR.
 */

export const MM_PER_INCH = 25.4;
export const TWO_PI = Math.PI * 2;
export const HALF_PI = Math.PI / 2;

export function inchToMm(inches: number): number {
  return inches * MM_PER_INCH;
}

export function mmToInch(mm: number): number {
  return mm / MM_PER_INCH;
}

export function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function radToDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

export function rpmToRadPerSec(rpm: number): number {
  return (rpm * TWO_PI) / 60;
}

export function radPerSecToRpm(radPerSec: number): number {
  return (radPerSec * 60) / TWO_PI;
}

export function mPerMinToMmPerSec(mPerMin: number): number {
  return (mPerMin * 1000) / 60;
}

export function mmPerSecToMPerMin(mmPerSec: number): number {
  return (mmPerSec * 60) / 1000;
}

export function mmPerMinToMmPerSec(mmPerMin: number): number {
  return mmPerMin / 60;
}

export function mmPerSecToMmPerMin(mmPerSec: number): number {
  return mmPerSec * 60;
}
