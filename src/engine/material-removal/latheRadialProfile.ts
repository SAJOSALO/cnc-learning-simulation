import type { CylinderStockSpec } from '../../data/schemas/stock.schema';
import type { LatheProfilePayload, MaterialRemovalEngine } from './contracts';

export interface ActiveLatheToolParams {
  readonly role:
    | 'external-turning'
    | 'finishing'
    | 'profiling'
    | 'grooving'
    | 'threading'
    | 'boring'
    | 'drilling';
  readonly noseRadiusMm: number;
  readonly bladeWidthMm?: number;
  readonly drillDiameterMm?: number;
  readonly drillPointAngleDeg?: number;
  readonly isInternal: boolean;
}

export interface SweepRemovalResult {
  readonly removedVolumeMm3: number;
  readonly contactedMaterial: boolean;
  readonly minRadialContactMm: number;
  readonly maxDepthOfCutMm: number;
}

export interface LatheProfileSnapshot {
  readonly rExt: Float32Array;
  readonly rInt: Float32Array;
  readonly surfaceState: Uint8Array;
  readonly lastFeed: Float32Array;
  readonly removedVolumeMm3: number;
  readonly revision: number;
}

/**
 * Dual radial profile material removal engine for CNC lathe turning:
 *   r_ext(z) >= r_int(z) >= 0, axial spacing dz = 0.1 mm (configurable 0.05..0.2 mm).
 *
 * Uses continuous swept sub-sampling along every motion segment to eliminate tunneling.
 * In WCS:
 *   - Z = 0 is the front datum face of the finished workpiece (after endAllowance).
 *   - Raw stock spans [zMin, zMax] where:
 *       zMax = stock.endAllowance
 *       zMin = -(stock.length - stock.endAllowance)
 *   - Chuck jaws grip z in [zMin, zMin + stock.clampedLength].
 */
export class LatheRadialProfile implements MaterialRemovalEngine<LatheProfilePayload> {
  readonly zMin: number;
  readonly zMax: number;
  readonly dz: number;
  readonly count: number;
  readonly stock: CylinderStockSpec;
  readonly initialVolumeMm3: number;

  private rExt: Float32Array;
  private rInt: Float32Array;
  /** 0 = raw stock, 1 = machined, 2 = threaded */
  private surfaceState: Uint8Array;
  private lastFeed: Float32Array;
  private removedVolumeMm3 = 0;
  private revision = 1;

  constructor(stock: CylinderStockSpec, dz = 0.1) {
    this.stock = stock;
    this.dz = Math.max(0.05, Math.min(0.5, dz));
    this.zMax = stock.endAllowance;
    this.zMin = -(stock.length - stock.endAllowance);
    this.count = Math.max(2, Math.round((this.zMax - this.zMin) / this.dz) + 1);

    this.rExt = new Float32Array(this.count);
    this.rInt = new Float32Array(this.count);
    this.surfaceState = new Uint8Array(this.count);
    this.lastFeed = new Float32Array(this.count);

    const outerR = stock.diameter / 2;
    const innerR = stock.innerDiameter / 2;
    this.initialVolumeMm3 = Math.PI * (outerR * outerR - innerR * innerR) * stock.length;
    this.reset();
  }

  reset(): void {
    const outerR = this.stock.diameter / 2;
    const innerR = this.stock.innerDiameter / 2;
    this.rExt.fill(outerR);
    this.rInt.fill(innerR);
    this.surfaceState.fill(0);
    this.lastFeed.fill(0);
    this.removedVolumeMm3 = 0;
    this.revision++;
  }

  getRemovedVolumeMm3(): number {
    return this.removedVolumeMm3;
  }

  getInitialVolumeMm3(): number {
    return this.initialVolumeMm3;
  }

  getExposedMinZ(): number {
    return this.zMin + this.stock.clampedLength;
  }

  getOuterRadiusAt(z: number): number {
    const idx = this.zToIndex(z);
    if (idx < 0 || idx >= this.count) return 0;
    return this.rExt[idx];
  }

  getInnerRadiusAt(z: number): number {
    const idx = this.zToIndex(z);
    if (idx < 0 || idx >= this.count) return 0;
    return this.rInt[idx];
  }

  private zToIndex(z: number): number {
    return Math.round((z - this.zMin) / this.dz);
  }

  /**
   * Probes whether a single (r, z) point currently intersects solid stock (for G0/M5 collision checks).
   */
  containsMaterial(r: number, z: number, radialTolerance = 0.05): boolean {
    if (r < 0 || z < this.zMin - 0.01 || z > this.zMax + 0.01) return false;
    const idx = Math.max(0, Math.min(this.count - 1, this.zToIndex(z)));
    const ext = this.rExt[idx];
    const intr = this.rInt[idx];
    if (ext <= intr + 1e-4) return false;
    return r >= intr + radialTolerance && r <= ext - radialTolerance;
  }

  /**
   * Continuous swept material subtraction along a path segment or polyline.
   * When `dryRun` is true, reports contact without mutating the profile.
   */
  applySweep(
    points: readonly { readonly x: number; readonly z: number }[],
    tool: ActiveLatheToolParams,
    feedMmRev: number,
    isThreadPass: boolean,
    dryRun = false,
  ): SweepRemovalResult {
    let removedVol = 0;
    let contacted = false;
    let minRadial = Infinity;
    let maxAp = 0;

    for (let p = 0; p < points.length - 1; p++) {
      const a = points[p];
      const b = points[p + 1];
      const segLen = Math.hypot(b.x - a.x, b.z - a.z);
      const steps = Math.max(1, Math.ceil(segLen / (this.dz * 0.6)));

      for (let s = 0; s <= steps; s++) {
        const t = steps === 0 ? 1 : s / steps;
        const rTip = Math.max(0, a.x + (b.x - a.x) * t);
        const zTip = a.z + (b.z - a.z) * t;

        if (tool.role === 'drilling') {
          const drillR = (tool.drillDiameterMm ?? 14) / 2;
          const halfAngleRad = (((tool.drillPointAngleDeg ?? 118) / 2) * Math.PI) / 180;
          const coneLen = drillR / Math.tan(halfAngleRad);
          const idxStart = Math.max(0, Math.floor((zTip - this.zMin) / this.dz));
          const idxEnd = Math.min(this.count - 1, Math.ceil((this.zMax - this.zMin) / this.dz));

          for (let i = idxStart; i <= idxEnd; i++) {
            const z = this.zMin + i * this.dz;
            if (z < zTip) continue;
            const localDist = z - zTip;
            const cutR = localDist >= coneLen ? drillR : localDist * Math.tan(halfAngleRad);
            if (cutR > this.rInt[i] + 1e-4 && this.rExt[i] > this.rInt[i] + 1e-4) {
              const newInt = Math.min(this.rExt[i], cutR);
              const oldInt = this.rInt[i];
              const delta = Math.PI * (newInt * newInt - oldInt * oldInt) * this.dz;
              if (delta > 0) {
                contacted = true;
                maxAp = Math.max(maxAp, newInt - oldInt);
                minRadial = Math.min(minRadial, newInt);
                removedVol += delta;
                if (!dryRun) {
                  this.rInt[i] = newInt;
                  this.surfaceState[i] = 1;
                  this.lastFeed[i] = feedMmRev;
                }
              }
            }
          }
          continue;
        }

        if (tool.isInternal || tool.role === 'boring') {
          // Internal boring enlarges r_int(z) up to rTip
          const re = Math.max(0.05, tool.noseRadiusMm);
          const span = Math.ceil(re / this.dz) + 1;
          const idxC = this.zToIndex(zTip);
          for (let k = -span; k <= span; k++) {
            const i = idxC + k;
            if (i < 0 || i >= this.count) continue;
            const dzLocal = (i - idxC) * this.dz;
            if (dzLocal < -re * 0.25 && Math.abs(dzLocal) > re) continue;
            // Nose profile envelope
            const effR = Math.abs(dzLocal) <= re
              ? rTip - (re - Math.sqrt(Math.max(0, re * re - dzLocal * dzLocal)))
              : rTip;
            if (effR > this.rInt[i] + 1e-4 && this.rExt[i] > this.rInt[i] + 1e-4) {
              const newInt = Math.min(this.rExt[i], effR);
              const oldInt = this.rInt[i];
              const delta = Math.PI * (newInt * newInt - oldInt * oldInt) * this.dz;
              if (delta > 0) {
                contacted = true;
                maxAp = Math.max(maxAp, newInt - oldInt);
                minRadial = Math.min(minRadial, newInt);
                removedVol += delta;
                if (!dryRun) {
                  this.rInt[i] = newInt;
                  this.surfaceState[i] = isThreadPass ? 2 : 1;
                  this.lastFeed[i] = feedMmRev;
                }
              }
            }
          }
          continue;
        }

        if (tool.role === 'grooving') {
          const width = tool.bladeWidthMm ?? 3.0;
          const idxStart = Math.max(0, this.zToIndex(zTip));
          const idxEnd = Math.min(this.count - 1, this.zToIndex(zTip + width));
          for (let i = idxStart; i <= idxEnd; i++) {
            const oldExt = this.rExt[i];
            if (rTip < oldExt - 1e-4 && oldExt > this.rInt[i] + 1e-4) {
              const newExt = Math.max(this.rInt[i], rTip);
              const delta = Math.PI * (oldExt * oldExt - newExt * newExt) * this.dz;
              if (delta > 0) {
                contacted = true;
                maxAp = Math.max(maxAp, oldExt - newExt);
                minRadial = Math.min(minRadial, newExt);
                removedVol += delta;
                if (!dryRun) {
                  this.rExt[i] = newExt;
                  this.surfaceState[i] = 1;
                  this.lastFeed[i] = feedMmRev;
                }
              }
            }
          }
          continue;
        }

        // External turning / facing / profiling / threading
        const isFacingEnd = zTip <= this.zMax && Math.abs(a.x - b.x) > Math.abs(a.z - b.z) * 2 && rTip <= this.stock.diameter / 2 + 0.5;
        if (isFacingEnd && zTip < this.zMax - 1e-4) {
          // Facing pass slices stock to the right of zTip when rTip sweeps down
          const idxEnd = this.count - 1;
          const idxZ = Math.max(0, this.zToIndex(zTip));
          for (let i = idxZ; i <= idxEnd; i++) {
            const oldExt = this.rExt[i];
            if (rTip <= oldExt - 1e-4) {
              // Remove material above rTip in facing slice (if facing down to center X0, cylinder end disappears!)
              const newExt = Math.max(this.rInt[i], rTip);
              const delta = Math.PI * (oldExt * oldExt - newExt * newExt) * this.dz;
              if (delta > 0) {
                contacted = true;
                maxAp = Math.max(maxAp, oldExt - newExt);
                minRadial = Math.min(minRadial, newExt);
                removedVol += delta;
                if (!dryRun) {
                  this.rExt[i] = newExt;
                  this.surfaceState[i] = 1;
                  this.lastFeed[i] = feedMmRev;
                }
              }
            }
          }
          continue;
        }

        const re = Math.max(0.05, isThreadPass ? 0.2 : tool.noseRadiusMm);
        const halfSpan = Math.max(1, Math.ceil(re / this.dz));
        const idxC = this.zToIndex(zTip);
        for (let k = -halfSpan; k <= halfSpan; k++) {
          const i = idxC + k;
          if (i < 0 || i >= this.count) continue;
          const z = this.zMin + i * this.dz;
          const d = z - zTip;
          // Exact circular nose tip envelope for turning / smooth shoulders
          const envelopeR = Math.abs(d) <= re
            ? rTip + (re - Math.sqrt(Math.max(0, re * re - d * d)))
            : rTip;
          const oldExt = this.rExt[i];
          if (envelopeR < oldExt - 1e-4 && oldExt > this.rInt[i] + 1e-4) {
            const newExt = Math.max(this.rInt[i], envelopeR);
            const delta = Math.PI * (oldExt * oldExt - newExt * newExt) * this.dz;
            if (delta > 0) {
              contacted = true;
              maxAp = Math.max(maxAp, oldExt - newExt);
              minRadial = Math.min(minRadial, newExt);
              removedVol += delta;
              if (!dryRun) {
                this.rExt[i] = newExt;
                this.surfaceState[i] = isThreadPass ? 2 : 1;
                this.lastFeed[i] = feedMmRev;
              }
            }
          }
        }
      }
    }

    if (!dryRun && removedVol > 0) {
      this.removedVolumeMm3 += removedVol;
      this.revision++;
    }

    return {
      removedVolumeMm3: removedVol,
      contactedMaterial: contacted,
      minRadialContactMm: Number.isFinite(minRadial) ? minRadial : 0,
      maxDepthOfCutMm: maxAp,
    };
  }

  captureSnapshot(): LatheProfileSnapshot {
    return {
      rExt: new Float32Array(this.rExt),
      rInt: new Float32Array(this.rInt),
      surfaceState: new Uint8Array(this.surfaceState),
      lastFeed: new Float32Array(this.lastFeed),
      removedVolumeMm3: this.removedVolumeMm3,
      revision: this.revision,
    };
  }

  restoreSnapshot(snap: LatheProfileSnapshot): void {
    this.rExt = new Float32Array(snap.rExt);
    this.rInt = new Float32Array(snap.rInt);
    this.surfaceState = new Uint8Array(snap.surfaceState);
    this.lastFeed = new Float32Array(snap.lastFeed);
    this.removedVolumeMm3 = snap.removedVolumeMm3;
    this.revision = snap.revision;
  }

  toRenderPayload(cloneForTransfer = false): LatheProfilePayload {
    return {
      kind: 'lathe-profile',
      zMin: this.zMin,
      dz: this.dz,
      count: this.count,
      rExt: cloneForTransfer ? new Float32Array(this.rExt) : this.rExt,
      rInt: cloneForTransfer ? new Float32Array(this.rInt) : this.rInt,
      surfaceState: cloneForTransfer ? new Uint8Array(this.surfaceState) : this.surfaceState,
      lastFeed: cloneForTransfer ? new Float32Array(this.lastFeed) : this.lastFeed,
      revision: this.revision,
    };
  }
}
