import type { WorkOffsetId } from '../kinematics/frames';
import type { SpindleDirection } from './index';

export interface MillIrBaseInstruction {
  readonly index: number;
  readonly line: number;
  readonly rawLine: string;
  readonly operationIndex: number;
  readonly operationLabel: string;
}

export interface MillIrRapid extends MillIrBaseInstruction {
  readonly kind: 'rapid';
  readonly targetX: number;
  readonly targetY: number;
  readonly targetZ: number;
  readonly targetA?: number;
  readonly targetC?: number;
}

export interface MillIrLinear extends MillIrBaseInstruction {
  readonly kind: 'linear';
  readonly targetX: number;
  readonly targetY: number;
  readonly targetZ: number;
  readonly targetA?: number;
  readonly targetC?: number;
  readonly feedMmMin: number;
}

export interface MillIrArc extends MillIrBaseInstruction {
  readonly kind: 'arc';
  readonly direction: 'cw' | 'ccw';
  readonly targetX: number;
  readonly targetY: number;
  readonly targetZ: number;
  readonly iOffset: number;
  readonly jOffset: number;
  readonly radius?: number;
  readonly feedMmMin: number;
}

export interface MillIrDwell extends MillIrBaseInstruction {
  readonly kind: 'dwell';
  readonly durationSec: number;
}

export interface MillIrToolChange extends MillIrBaseInstruction {
  readonly kind: 'tool-change';
  readonly station: number;
}

export interface MillIrSpindle extends MillIrBaseInstruction {
  readonly kind: 'spindle';
  readonly direction: SpindleDirection;
  readonly rpm: number;
}

export interface MillIrCoolant extends MillIrBaseInstruction {
  readonly kind: 'coolant';
  readonly enabled: boolean;
}

export interface MillIrLengthComp extends MillIrBaseInstruction {
  readonly kind: 'length-comp';
  readonly mode: 'off' | 'on' | 'tcpc';
  readonly hOffset?: number;
}

export interface MillIrRadiusComp extends MillIrBaseInstruction {
  readonly kind: 'radius-comp';
  readonly mode: 'off' | 'left' | 'right';
}

export interface MillIrWorkOffset extends MillIrBaseInstruction {
  readonly kind: 'work-offset';
  readonly offsetId: WorkOffsetId;
}

export interface MillIrHome extends MillIrBaseInstruction {
  readonly kind: 'home';
  readonly targetX: number;
  readonly targetY: number;
  readonly targetZ: number;
  readonly targetA?: number;
  readonly targetC?: number;
}

export interface MillIrStop extends MillIrBaseInstruction {
  readonly kind: 'stop';
  readonly code: 'M0' | 'M1' | 'M2' | 'M30';
}

export type MillIrInstruction =
  | MillIrRapid
  | MillIrLinear
  | MillIrArc
  | MillIrDwell
  | MillIrToolChange
  | MillIrSpindle
  | MillIrCoolant
  | MillIrLengthComp
  | MillIrRadiusComp
  | MillIrWorkOffset
  | MillIrHome
  | MillIrStop;

export interface MillIrProgram {
  readonly dialect: 'rs274-ngc+mill-iso';
  readonly dialectVersion: '0.1';
  readonly units: 'mm';
  readonly instructions: readonly MillIrInstruction[];
  readonly operations: readonly {
    readonly index: number;
    readonly label: string;
    readonly startLine: number;
    readonly station: number;
  }[];
}
