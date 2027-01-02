import type { WorkpieceRenderPayload } from '@/engine/material-removal/contracts';
import type { ManufacturingAnalytics } from '@/engine/simulation-controller';

/**
 * Lightweight zero-thrash transient state bridge:
 * holds high-frequency references outside React state and emits throttled updates (~14 Hz)
 * when needed so the 3D viewport stays locked at 60 FPS.
 */
type Listener = () => void;

class TransientSimulationBridge {
  latestWorkpiece: WorkpieceRenderPayload | null = null;
  latestAnalytics: ManufacturingAnalytics | null = null;
  private listeners = new Set<Listener>();
  private lastEmit = 0;
  private pendingTimer: number | null = null;

  push(workpiece: WorkpieceRenderPayload, analytics: ManufacturingAnalytics, immediate = false): void {
    this.latestWorkpiece = workpiece;
    this.latestAnalytics = analytics;
    const now = performance.now();
    if (immediate || now - this.lastEmit >= 70) {
      this.emit();
    } else if (this.pendingTimer === null) {
      this.pendingTimer = window.setTimeout(() => {
        this.pendingTimer = null;
        this.emit();
      }, 70 - (now - this.lastEmit));
    }
  }

  private emit(): void {
    this.lastEmit = performance.now();
    this.listeners.forEach((fn) => fn());
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }
}

export const transientBridge = new TransientSimulationBridge();
