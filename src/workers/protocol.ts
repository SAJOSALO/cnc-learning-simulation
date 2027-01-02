import type { MachineProfile } from '@/data/schemas/machine.schema';
import type { MaterialISO } from '@/data/schemas/material.schema';
import type { StockSpec } from '@/data/schemas/stock.schema';
import type { MillToolSpec, TurretSlot } from '@/data/schemas/tooling.schema';
import type { Diagnostic } from '@/engine/gcode-parser';
import type { WorkpieceRenderPayload } from '@/engine/material-removal/contracts';
import type { MotionSegment } from '@/engine/motion-planner';
import type { ManufacturingAnalytics } from '@/engine/simulation-controller';

export interface SimulationCompilePayload {
  readonly gcode: string;
  readonly machine: MachineProfile;
  readonly stock: StockSpec;
  readonly material: MaterialISO;
  readonly turretSlots?: readonly TurretSlot[];
  readonly millTools?: readonly MillToolSpec[];
}

export type WorkerRequest =
  | { readonly type: 'COMPILE'; readonly requestId: number; readonly payload: SimulationCompilePayload }
  | { readonly type: 'STEP_FORWARD'; readonly requestId: number }
  | { readonly type: 'STEP_BACKWARD'; readonly requestId: number }
  | { readonly type: 'SEEK_SEGMENT'; readonly requestId: number; readonly segmentIndex: number }
  | { readonly type: 'SEEK_TIME'; readonly requestId: number; readonly timeSec: number }
  | { readonly type: 'ADVANCE_TIME'; readonly requestId: number; readonly timeSec: number }
  | { readonly type: 'RESET'; readonly requestId: number };

export interface CompiledPlanSummary {
  readonly diagnostics: readonly Diagnostic[];
  readonly hasParseErrors: boolean;
  readonly segments: readonly MotionSegment[];
  readonly totalDurationSec: number;
  readonly operations: readonly {
    readonly index: number;
    readonly label: string;
    readonly station: number;
    readonly startTimeSec: number;
    readonly endTimeSec: number;
  }[];
}

export type WorkerResponse =
  | {
      readonly type: 'COMPILED';
      readonly requestId: number;
      readonly summary: CompiledPlanSummary;
      readonly analytics: ManufacturingAnalytics;
      readonly workpiece: WorkpieceRenderPayload;
    }
  | {
      readonly type: 'STATE';
      readonly requestId: number;
      readonly analytics: ManufacturingAnalytics;
      readonly workpiece: WorkpieceRenderPayload;
      readonly moved: boolean;
      readonly continuous?: boolean;
    }
  | {
      readonly type: 'ERROR';
      readonly requestId: number;
      readonly message: string;
    };
