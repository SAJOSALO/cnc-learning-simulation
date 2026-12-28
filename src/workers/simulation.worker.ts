/// <reference lib="webworker" />
import { LatheSimulationController } from '@/engine/simulation-controller';
import type { WorkerRequest, WorkerResponse } from './protocol';

let controller: LatheSimulationController | null = null;

function postState(type: 'STATE', requestId: number, moved: boolean, continuous = false): void {
  if (!controller) return;
  const workpiece = controller.getRenderPayload(true);
  const analytics = controller.getAnalytics();
  const msg: WorkerResponse = { type, requestId, analytics, workpiece, moved, continuous };
  self.postMessage(msg, [
    workpiece.rExt.buffer,
    workpiece.rInt.buffer,
    workpiece.surfaceState.buffer,
    workpiece.lastFeed.buffer,
  ]);
}

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const req = event.data;
  try {
    switch (req.type) {
      case 'COMPILE': {
        controller = new LatheSimulationController({
          gcode: req.payload.gcode,
          machine: req.payload.machine,
          stock: req.payload.stock,
          material: req.payload.material,
          turretSlots: req.payload.turretSlots,
          profileDzMm: 0.15,
          checkpointInterval: 8,
        });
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
        self.postMessage(msg, [
          workpiece.rExt.buffer,
          workpiece.rInt.buffer,
          workpiece.surfaceState.buffer,
          workpiece.lastFeed.buffer,
        ]);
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
