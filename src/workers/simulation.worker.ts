/// <reference lib="webworker" />
import {
  LatheSimulationController,
  Mill3AxisSimulationController,
  Mill5AxisSimulationController,
} from '@/engine/simulation-controller';
import type { WorkpieceRenderPayload } from '@/engine/material-removal/contracts';
import type { WorkerRequest, WorkerResponse } from './protocol';

type AnySimController =
  | LatheSimulationController
  | Mill3AxisSimulationController
  | Mill5AxisSimulationController;

let controller: AnySimController | null = null;

function collectTransferables(workpiece: WorkpieceRenderPayload): Transferable[] {
  const out: Transferable[] = [];
  if (workpiece.kind === 'lathe-profile') {
    out.push(
      workpiece.rExt.buffer,
      workpiece.rInt.buffer,
      workpiece.surfaceState.buffer,
      workpiece.lastFeed.buffer,
    );
  } else if (workpiece.kind === 'heightfield-chunks') {
    for (const c of workpiece.chunks) {
      out.push(c.heights.buffer, c.surfaceState.buffer);
    }
  } else if (workpiece.kind === 'voxel-chunks') {
    for (const c of workpiece.chunks) {
      out.push(c.sdf.buffer, c.surfaceState.buffer);
    }
  }
  return out;
}

function postState(type: 'STATE', requestId: number, moved: boolean, continuous = false): void {
  if (!controller) return;
  const workpiece = controller.getRenderPayload(true);
  const analytics = controller.getAnalytics();
  const msg: WorkerResponse = { type, requestId, analytics, workpiece, moved, continuous };
  self.postMessage(msg, collectTransferables(workpiece));
}

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const req = event.data;
  try {
    switch (req.type) {
      case 'COMPILE': {
        const { machine, stock, gcode, material, turretSlots, millTools } = req.payload;
        if (machine.kind === 'mill-5-axis' && stock.kind === 'block') {
          controller = new Mill5AxisSimulationController({
            gcode,
            machine,
            stock,
            material,
            tools: millTools,
            voxelSizeMm: 1.1,
            checkpointInterval: 8,
          });
        } else if (machine.kind === 'mill-3-axis' && stock.kind === 'block') {
          controller = new Mill3AxisSimulationController({
            gcode,
            machine,
            stock,
            material,
            tools: millTools,
            cellSizeMm: 0.45,
            checkpointInterval: 8,
          });
        } else if (stock.kind === 'cylinder') {
          controller = new LatheSimulationController({
            gcode,
            machine,
            stock,
            material,
            turretSlots: turretSlots ?? [],
            profileDzMm: 0.10,
            checkpointInterval: 8,
          });
        } else {
          throw new Error(`Configuración incompatible: máquina ${machine.kind} con bruto ${stock.kind}.`);
        }

        const workpiece = controller.getRenderPayload(true);
        const msg: WorkerResponse = {
          type: 'COMPILED',
          requestId: req.requestId,
          summary: {
            diagnostics: controller.diagnostics,
            hasParseErrors: controller.hasParseErrors,
            segments: controller.plan.segments,
            totalDurationSec: controller.plan.totalDurationSec,
            operations: controller.plan.operations,
          },
          analytics: controller.getAnalytics(),
          workpiece,
        };
        self.postMessage(msg, collectTransferables(workpiece));
        break;
      }
      case 'STEP_FORWARD': {
        if (!controller) return;
        const moved = controller.stepForward();
        postState('STATE', req.requestId, moved, false);
        break;
      }
      case 'STEP_BACKWARD': {
        if (!controller) return;
        const moved = controller.stepBackward();
        postState('STATE', req.requestId, moved, false);
        break;
      }
      case 'SEEK_SEGMENT': {
        if (!controller) return;
        controller.seekToSegment(req.segmentIndex);
        postState('STATE', req.requestId, true, false);
        break;
      }
      case 'SEEK_TIME': {
        if (!controller) return;
        controller.seekToTime(req.timeSec);
        postState('STATE', req.requestId, true, false);
        break;
      }
      case 'ADVANCE_TIME': {
        if (!controller) return;
        const moved = controller.advanceToTime(req.timeSec);
        postState('STATE', req.requestId, moved, true);
        break;
      }
      case 'RESET': {
        if (!controller) return;
        controller.reset();
        postState('STATE', req.requestId, true, false);
        break;
      }
    }
  } catch (err) {
    const msg: WorkerResponse = {
      type: 'ERROR',
      requestId: req.requestId,
      message: err instanceof Error ? err.message : String(err),
    };
    self.postMessage(msg);
  }
};
