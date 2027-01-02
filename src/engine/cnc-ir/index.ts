import type { WorkOffsetId } from '../kinematics/frames';

export type SpindleDirection = 'off' | 'cw' | 'ccw';
export type SpindleMode = 'rpm' | 'css'; // G97 vs G96
export type FeedMode = 'mm-per-min' | 'mm-per-rev'; // G94 vs G95
export type ToolNoseCompMode = 'off' | 'left' | 'right'; // G40 / G41 / G42

export interface CncIrBaseInstruction {
  readonly index: number;
  readonly line: number;
  readonly rawLine: string;
  readonly operationIndex: number;
  readonly operationLabel: string;
}

export interface CncIrRapid extends CncIrBaseInstruction {
  readonly kind: 'rapid';
  readonly targetX: number; // radial mm in WCS
  readonly targetZ: number; // axial mm in WCS
}

export interface CncIrLinear extends CncIrBaseInstruction {
  readonly kind: 'linear';
  readonly targetX: number; // radial mm in WCS
  readonly targetZ: number; // axial mm in WCS
  readonly feed: number; // mm/rev if G95, mm/min if G94
  readonly feedMode: FeedMode;
}

export interface CncIrArc extends CncIrBaseInstruction {
  readonly kind: 'arc';
  readonly direction: 'cw' | 'ccw'; // G2 / G3
  readonly targetX: number; // radial mm in WCS
  readonly targetZ: number; // axial mm in WCS
  /** Center offset in radial X (mm) from start point */
  readonly iOffset: number;
  /** Center offset in Z (mm) from start point */
  readonly kOffset: number;
  /** Optional R value in mm */
  readonly radius?: number;
  readonly feed: number;
  readonly feedMode: FeedMode;
}

export interface CncIrThread extends CncIrBaseInstruction {
  readonly kind: 'thread';
  readonly targetX: number; // radial mm in WCS
  readonly targetZ: number; // axial mm in WCS
  /** Thread lead / pitch in mm/rev */
  readonly leadMmPerRev: number;
  readonly code: 'G32' | 'G33';
}

export interface CncIrDwell extends CncIrBaseInstruction {
  readonly kind: 'dwell';
  readonly durationSec: number;
}

export interface CncIrToolChange extends CncIrBaseInstruction {
  readonly kind: 'tool-change';
  readonly station: number;
  readonly offsetNumber: number;
}

export interface CncIrSpindle extends CncIrBaseInstruction {
  readonly kind: 'spindle';
  readonly direction: SpindleDirection;
  readonly mode: SpindleMode;
  readonly value: number; // rpm (G97) or m/min (G96)
  readonly maxRpm: number; // G50 S...
}

export interface CncIrCoolant extends CncIrBaseInstruction {
  readonly kind: 'coolant';
  readonly enabled: boolean;
}

export interface CncIrCompChange extends CncIrBaseInstruction {
  readonly kind: 'nose-comp';
  readonly mode: ToolNoseCompMode;
}

export interface CncIrWorkOffset extends CncIrBaseInstruction {
  readonly kind: 'work-offset';
  readonly offsetId: WorkOffsetId;
}

export interface CncIrHome extends CncIrBaseInstruction {
  readonly kind: 'home';
  readonly targetX: number;
  readonly targetZ: number;
}

export interface CncIrStop extends CncIrBaseInstruction {
  readonly kind: 'stop';
  readonly code: 'M0' | 'M1' | 'M2' | 'M30';
}

export type CncIrInstruction =
  | CncIrRapid
  | CncIrLinear
  | CncIrArc
  | CncIrThread
  | CncIrDwell
  | CncIrToolChange
  | CncIrSpindle
  | CncIrCoolant
  | CncIrCompChange
  | CncIrWorkOffset
  | CncIrHome
  | CncIrStop;

export interface CncIrProgram {
  readonly dialect: 'rs274-ngc+lathe-iso';
  readonly dialectVersion: '0.1';
  /** Canonical unit guaranteed after lowering */
  readonly units: 'mm';
  readonly instructions: readonly CncIrInstruction[];
  readonly operations: readonly {
    readonly index: number;
    readonly label: string;
    readonly startLine: number;
    readonly station: number;
  }[];
}

export * from './millIr';
