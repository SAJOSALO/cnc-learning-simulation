import type { BlockStockSpec } from '../../data/schemas/stock.schema';
import type { MillToolSpec } from '../../data/schemas/tooling.schema';
import type { HeightfieldChunksPayload, MaterialRemovalEngine } from './contracts';

export interface MillHeightfieldSnapshot {
  readonly heights: Float32Array;
  readonly surfaceState: Uint8Array;
  readonly removedVolumeMm3: number;
  readonly revision: number;
}

export interface Point3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/**
 * 2.5D Z-map continuous heightfield material removal engine for 3-axis CNC milling.
 * WCS G54 datum sits at top-center of stock: X ∈ [-W/2, W/2], Y ∈ [-D/2, D/2], Z ∈ [-H, 0].
 */
export class MillHeightfieldProfile implements MaterialRemovalEngine<HeightfieldChunksPayload> {
  readonly widthMm: number;
  readonly depthMm: number;
  readonly heightMm: number;
  readonly cellSizeMm: number;
  readonly nx: number;
  readonly ny: number;

  private heights: Float32Array;
  private surfaceState: Uint8Array;
  private removedVolumeMm3 = 0;
  private readonly initialVolumeMm3: number;
  private readonly cellAreaMm2: number;
  private revision = 0;

  constructor(stock: BlockStockSpec, cellSizeMm = 0.45) {
    this.widthMm = stock.width;
    this.depthMm = stock.depth;
    this.heightMm = stock.height;
    this.cellSizeMm = Math.max(0.35, cellSizeMm);
    this.nx = Math.max(16, Math.round(stock.width / this.cellSizeMm) + 1);
    this.ny = Math.max(16, Math.round(stock.depth / this.cellSizeMm) + 1);
    const dx = stock.width / (this.nx - 1);
    const dy = stock.depth / (this.ny - 1);
    this.cellAreaMm2 = dx * dy;
    this.initialVolumeMm3 = stock.width * stock.depth * stock.height;
    this.heights = new Float32Array(this.nx * this.ny);
    this.surfaceState = new Uint8Array(this.nx * this.ny);
  }

  reset(): void {
    this.heights.fill(0);
    this.surfaceState.fill(0);
    this.removedVolumeMm3 = 0;
    this.revision += 1;
  }

  getInitialVolumeMm3(): number {
    return this.initialVolumeMm3;
  }

  getRemovedVolumeMm3(): number {
    return this.removedVolumeMm3;
  }

  private indexToX(ix: number): number {
    return -this.widthMm / 2 + (ix / (this.nx - 1)) * this.widthMm;
  }

  private indexToY(iy: number): number {
    return -this.depthMm / 2 + (iy / (this.ny - 1)) * this.depthMm;
  }

  private xToFloatIndex(x: number): number {
    return ((x + this.widthMm / 2) / this.widthMm) * (this.nx - 1);
  }

  private yToFloatIndex(y: number): number {
    return ((y + this.depthMm / 2) / this.depthMm) * (this.ny - 1);
  }

  getHeightAt(x: number, y: number): number {
    if (Math.abs(x) > this.widthMm / 2 || Math.abs(y) > this.depthMm / 2) {
      return -this.heightMm;
    }
    const ix = Math.max(0, Math.min(this.nx - 1, Math.round(this.xToFloatIndex(x))));
    const iy = Math.max(0, Math.min(this.ny - 1, Math.round(this.yToFloatIndex(y))));
    return this.heights[iy * this.nx + ix];
  }

  /** Computes relative Z offset above tool tip at radial distance r from spindle axis. */
  private toolBottomProfileOffset(r: number, radius: number, tool: MillToolSpec): number {
    if (tool.kind === 'ball-endmill') {
      const re = Math.min(radius, tool.RE > 0 ? tool.RE : radius);
      const clamped = Math.min(r, re);
      return re - Math.sqrt(Math.max(0, re * re - clamped * clamped));
    }
    if (tool.kind === 'drill') {
      const halfAngleRad = ((tool.pointAngleDeg ?? 118) * Math.PI) / 360;
      const tanA = Math.max(0.2, Math.tan(halfAngleRad));
      return r / tanA;
    }
    // flat-endmill / face-mill / chamfer-mill with optional corner radius RE
    const re = Math.min(radius * 0.45, Math.max(0, tool.RE));
    if (re > 0 && r > radius - re) {
      const dr = r - (radius - re);
      return re - Math.sqrt(Math.max(0, re * re - dr * dr));
    }
    return 0;
  }

  /** Stamps the rotating tool at a single WCS position (x, y, zTip). Returns volume removed (mm³). */
  private stampTool(cx: number, cy: number, czTip: number, tool: MillToolSpec): number {
    const r = tool.DC / 2;
    const minIx = Math.max(0, Math.floor(this.xToFloatIndex(cx - r)));
    const maxIx = Math.min(this.nx - 1, Math.ceil(this.xToFloatIndex(cx + r)));
    const minIy = Math.max(0, Math.floor(this.yToFloatIndex(cy - r)));
    const maxIy = Math.min(this.ny - 1, Math.ceil(this.yToFloatIndex(cy + r)));
    if (minIx > maxIx || minIy > maxIy) return 0;

    const rSq = r * r;
    const floorZ = -this.heightMm;
    const markState = tool.kind === 'drill' ? 2 : 1;
    let removed = 0;

    for (let iy = minIy; iy <= maxIy; iy++) {
      const py = this.indexToY(iy);
      const dy = py - cy;
      const dySq = dy * dy;
      if (dySq > rSq) continue;
      const rowOffset = iy * this.nx;

      for (let ix = minIx; ix <= maxIx; ix++) {
        const px = this.indexToX(ix);
        const dx = px - cx;
        const distSq = dx * dx + dySq;
        if (distSq > rSq) continue;

        const idx = rowOffset + ix;
        const curH = this.heights[idx];
        const dist = Math.sqrt(distSq);
        const cutH = Math.max(floorZ, czTip + this.toolBottomProfileOffset(dist, r, tool));

        if (cutH < curH - 1e-5) {
          removed += (curH - cutH) * this.cellAreaMm2;
          this.heights[idx] = cutH;
          this.surfaceState[idx] = markState;
        }
      }
    }

    if (removed > 0) {
      this.removedVolumeMm3 = Math.min(this.initialVolumeMm3, this.removedVolumeMm3 + removed);
      this.revision += 1;
    }
    return removed;
  }

  /** Swept anti-tunneling material removal along segment p0 -> p1. Returns removed volume (mm³). */
  applySweptCut(p0: Point3, p1: Point3, tool: MillToolSpec): number {
    const r = tool.DC / 2;
    const minStockZ = -this.heightMm;
    // Quick vertical/XY AABB reject
    if (Math.min(p0.z, p1.z) > 0.05) return 0;
    if (Math.max(p0.x, p1.x) + r < -this.widthMm / 2 || Math.min(p0.x, p1.x) - r > this.widthMm / 2) return 0;
    if (Math.max(p0.y, p1.y) + r < -this.depthMm / 2 || Math.min(p0.y, p1.y) - r > this.depthMm / 2) return 0;
    if (Math.max(p0.z, p1.z) < minStockZ - tool.APMX - 40) return 0;

    const xyDist = Math.hypot(p1.x - p0.x, p1.y - p0.y);
    const stepMax = Math.max(0.35, Math.min(this.cellSizeMm * 0.65, tool.DC * 0.14));
    const steps = Math.max(1, Math.ceil(xyDist / stepMax));

    let totalRemoved = 0;
    for (let s = 0; s <= steps; s++) {
      const t = steps === 0 ? 1 : s / steps;
      totalRemoved += this.stampTool(
        p0.x + (p1.x - p0.x) * t,
        p0.y + (p1.y - p0.y) * t,
        p0.z + (p1.z - p0.z) * t,
        tool,
      );
    }
    return totalRemoved;
  }

  /** Checks whether a tool tip overlaps existing stock material without modifying the grid. */
  intersectsMaterialAt(x: number, y: number, zTip: number, tool: MillToolSpec): boolean {
    if (zTip > 0.02) return false;
    const r = tool.DC / 2;
    const minIx = Math.max(0, Math.floor(this.xToFloatIndex(x - r * 0.92)));
    const maxIx = Math.min(this.nx - 1, Math.ceil(this.xToFloatIndex(x + r * 0.92)));
    const minIy = Math.max(0, Math.floor(this.yToFloatIndex(y - r * 0.92)));
    const maxIy = Math.min(this.ny - 1, Math.ceil(this.yToFloatIndex(y + r * 0.92)));
    const rSq = (r * 0.92) ** 2;

    for (let iy = minIy; iy <= maxIy; iy++) {
      const dy = this.indexToY(iy) - y;
      const rowOffset = iy * this.nx;
      for (let ix = minIx; ix <= maxIx; ix++) {
        const dx = this.indexToX(ix) - x;
        const dSq = dx * dx + dy * dy;
        if (dSq > rSq) continue;
        const cutH = zTip + this.toolBottomProfileOffset(Math.sqrt(dSq), r, tool);
        if (cutH < this.heights[rowOffset + ix] - 0.15) return true;
      }
    }
    return false;
  }

  cloneSnapshot(): MillHeightfieldSnapshot {
    return {
      heights: new Float32Array(this.heights),
      surfaceState: new Uint8Array(this.surfaceState),
      removedVolumeMm3: this.removedVolumeMm3,
      revision: this.revision,
    };
  }

  restoreSnapshot(snap: MillHeightfieldSnapshot): void {
    this.heights.set(snap.heights);
    this.surfaceState.set(snap.surfaceState);
    this.removedVolumeMm3 = snap.removedVolumeMm3;
    this.revision = snap.revision;
  }

  toRenderPayload(cloneForTransfer = false): HeightfieldChunksPayload {
    return {
      kind: 'heightfield-chunks',
      chunkSize: Math.max(this.nx, this.ny),
      cellSizeMm: this.cellSizeMm,
      widthMm: this.widthMm,
      depthMm: this.depthMm,
      heightMm: this.heightMm,
      nx: this.nx,
      ny: this.ny,
      revision: this.revision,
      chunks: [
        {
          cx: 0,
          cy: 0,
          heights: cloneForTransfer ? new Float32Array(this.heights) : this.heights,
          surfaceState: cloneForTransfer ? new Uint8Array(this.surfaceState) : this.surfaceState,
        },
      ],
    };
  }
}
