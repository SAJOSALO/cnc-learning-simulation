import type { BlockStockSpec } from '../../data/schemas/stock.schema';
import type { MillToolSpec } from '../../data/schemas/tooling.schema';
import { computeToolAxisWcs } from '../kinematics/mill5xRigDimensions';
import type { MaterialRemovalEngine, VoxelChunksPayload } from './contracts';

export interface Pose5Axis {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly a: number; // rad
  readonly c: number; // rad
}

export interface Mill5xVoxelSnapshot {
  readonly sdf: Int16Array;
  readonly surfaceState: Uint8Array;
  readonly removedVolumeMm3: number;
  readonly revision: number;
}

const SDF_SCALE = 100; // 0.01 mm per Int16 unit

function clampInt16(valMm: number): number {
  const scaled = Math.round(valMm * SDF_SCALE);
  return scaled > 32700 ? 32700 : scaled < -32700 ? -32700 : scaled;
}

/**
 * Quantized Int16Array 3D Signed Distance Field (SDF) engine for simultaneous 5-axis CNC milling.
 * Convention: d < 0 inside solid stock metal, d > 0 air, d = 0 zero-crossing surface.
 * WCS G54 sits at top-center of stock: X ∈ [-W/2, W/2], Y ∈ [-D/2, D/2], Z ∈ [-H, 0].
 */
export class Mill5AxisVoxelProfile implements MaterialRemovalEngine<VoxelChunksPayload> {
  readonly widthMm: number;
  readonly depthMm: number;
  readonly heightMm: number;
  readonly voxelSizeMm: number;
  readonly nx: number;
  readonly ny: number;
  readonly nz: number;
  readonly originX: number;
  readonly originY: number;
  readonly originZ: number;

  private sdf: Int16Array;
  private surfaceState: Uint8Array;
  private readonly initialVolumeMm3: number;
  private readonly voxelVolMm3: number;
  private removedVolumeMm3 = 0;
  private revision = 0;

  constructor(stock: BlockStockSpec, voxelSizeMm = 1.1) {
    this.widthMm = stock.width;
    this.depthMm = stock.depth;
    this.heightMm = stock.height;
    this.voxelSizeMm = Math.max(0.75, voxelSizeMm);

    const pad = this.voxelSizeMm * 2;
    this.originX = -stock.width / 2 - pad;
    this.originY = -stock.depth / 2 - pad;
    this.originZ = -stock.height - pad;

    this.nx = Math.ceil((stock.width + pad * 2) / this.voxelSizeMm) + 1;
    this.ny = Math.ceil((stock.depth + pad * 2) / this.voxelSizeMm) + 1;
    this.nz = Math.ceil((stock.height + pad * 2) / this.voxelSizeMm) + 1;

    this.voxelVolMm3 = this.voxelSizeMm ** 3;
    this.initialVolumeMm3 = stock.width * stock.depth * stock.height;

    const total = this.nx * this.ny * this.nz;
    this.sdf = new Int16Array(total);
    this.surfaceState = new Uint8Array(total);
    this.fillInitialBox();
  }

  private fillInitialBox(): void {
    const hw = this.widthMm / 2;
    const hd = this.depthMm / 2;
    const h = this.heightMm;
    const v = this.voxelSizeMm;
    const nxy = this.nx * this.ny;

    for (let iz = 0; iz < this.nz; iz++) {
      const z = this.originZ + iz * v;
      const dzTop = z; // > 0 above top Z=0
      const dzBot = -h - z; // > 0 below bottom Z=-H
      const dz = Math.max(dzTop, dzBot);
      const zOff = iz * nxy;

      for (let iy = 0; iy < this.ny; iy++) {
        const y = this.originY + iy * v;
        const dy = Math.abs(y) - hd;
        const rowOff = zOff + iy * this.nx;

        for (let ix = 0; ix < this.nx; ix++) {
          const x = this.originX + ix * v;
          const dx = Math.abs(x) - hw;
          // Exact signed box distance (Chebyshev interior / Euclidean exterior)
          const mx = Math.max(dx, 0);
          const my = Math.max(dy, 0);
          const mz = Math.max(dz, 0);
          const outside = Math.hypot(mx, my, mz);
          const inside = Math.min(Math.max(dx, dy, dz), 0);
          this.sdf[rowOff + ix] = clampInt16(outside + inside);
        }
      }
    }
    this.surfaceState.fill(0);
    this.removedVolumeMm3 = 0;
    this.revision += 1;
  }

  reset(): void {
    this.fillInitialBox();
  }

  getInitialVolumeMm3(): number {
    return this.initialVolumeMm3;
  }

  getRemovedVolumeMm3(): number {
    return this.removedVolumeMm3;
  }

  private toolSdfAt(
    qx: number,
    qy: number,
    qz: number,
    px: number,
    py: number,
    pz: number,
    ux: number,
    uy: number,
    uz: number,
    radius: number,
    apmx: number,
    tool: MillToolSpec,
  ): number {
    const vx = qx - px;
    const vy = qy - py;
    const vz = qz - pz;
    const h = vx * ux + vy * uy + vz * uz;
    const rSq = Math.max(0, vx * vx + vy * vy + vz * vz - h * h);
    const r = Math.sqrt(rSq);

    if (tool.kind === 'ball-endmill') {
      const re = Math.min(radius, tool.RE > 0 ? tool.RE : radius);
      const hc = Math.max(re, Math.min(apmx, h));
      return Math.hypot(r, h - hc) - re;
    }

    if (tool.kind === 'drill') {
      const halfAng = ((tool.pointAngleDeg ?? 118) * Math.PI) / 360;
      const tipH = Math.max(0.8, radius / Math.max(0.2, Math.tan(halfAng)));
      if (h < 0) {
        return Math.hypot(r, h);
      }
      if (h < tipH) {
        const coneR = (h / tipH) * radius;
        const dRad = (r - coneR) * Math.cos(halfAng);
        return Math.max(dRad, -h);
      }
      const dRad = r - radius;
      const dTop = h - apmx;
      const ox = Math.max(dRad, 0);
      const oy = Math.max(dTop, 0);
      return Math.hypot(ox, oy) + Math.min(Math.max(dRad, dTop), 0);
    }

    // Flat endmill / face mill exact cylinder [0, apmx]
    const dRad = r - radius;
    const dAx = Math.max(-h, h - apmx);
    const ox = Math.max(dRad, 0);
    const oy = Math.max(dAx, 0);
    return Math.hypot(ox, oy) + Math.min(Math.max(dRad, dAx), 0);
  }

  private stampOrientedTool(pose: Pose5Axis, tool: MillToolSpec): number {
    const r = tool.DC / 2;
    const apmx = Math.max(tool.APMX, 24);
    const u = computeToolAxisWcs(pose.a, pose.c);
    const topX = pose.x + u.x * apmx;
    const topY = pose.y + u.y * apmx;
    const topZ = pose.z + u.z * apmx;
    const pad = r + this.voxelSizeMm * 1.1;

    const minX = Math.min(pose.x, topX) - pad;
    const maxX = Math.max(pose.x, topX) + pad;
    const minY = Math.min(pose.y, topY) - pad;
    const maxY = Math.max(pose.y, topY) + pad;
    const minZ = Math.min(pose.z, topZ) - pad;
    const maxZ = Math.max(pose.z, topZ) + pad;

    const v = this.voxelSizeMm;
    const i0 = Math.max(1, Math.floor((minX - this.originX) / v));
    const i1 = Math.min(this.nx - 2, Math.ceil((maxX - this.originX) / v));
    const j0 = Math.max(1, Math.floor((minY - this.originY) / v));
    const j1 = Math.min(this.ny - 2, Math.ceil((maxY - this.originY) / v));
    const k0 = Math.max(1, Math.floor((minZ - this.originZ) / v));
    const k1 = Math.min(this.nz - 2, Math.ceil((maxZ - this.originZ) / v));
    if (i0 > i1 || j0 > j1 || k0 > k1) return 0;

    const nxy = this.nx * this.ny;
    const markState = tool.kind === 'drill' ? 2 : 1;
    let newlyRemovedVoxels = 0;

    for (let iz = k0; iz <= k1; iz++) {
      const qz = this.originZ + iz * v;
      const zOff = iz * nxy;
      for (let iy = j0; iy <= j1; iy++) {
        const qy = this.originY + iy * v;
        const rowOff = zOff + iy * this.nx;
        for (let ix = i0; ix <= i1; ix++) {
          const idx = rowOff + ix;
          const oldSdfInt = this.sdf[idx];
          const qx = this.originX + ix * v;
          const dToolMm = this.toolSdfAt(
            qx,
            qy,
            qz,
            pose.x,
            pose.y,
            pose.z,
            u.x,
            u.y,
            u.z,
            r,
            apmx,
            tool,
          );
          const negToolInt = clampInt16(-dToolMm);
          if (negToolInt > oldSdfInt) {
            this.sdf[idx] = negToolInt;
            if (oldSdfInt < 0 && negToolInt >= 0) {
              newlyRemovedVoxels += 1;
            }
            if (negToolInt > -SDF_SCALE * v * 1.6 && negToolInt < SDF_SCALE * v * 1.6) {
              this.surfaceState[idx] = markState;
            }
          }
        }
      }
    }

    if (newlyRemovedVoxels > 0) {
      const vol = newlyRemovedVoxels * this.voxelVolMm3;
      this.removedVolumeMm3 = Math.min(this.initialVolumeMm3, this.removedVolumeMm3 + vol);
      this.revision += 1;
      return vol;
    }
    return 0;
  }

  /** Swept anti-tunneling oriented 5-axis tool CSG subtraction from p0 -> p1. */
  applyOrientedSweptCut(p0: Pose5Axis, p1: Pose5Axis, tool: MillToolSpec): number {
    const linDist = Math.hypot(p1.x - p0.x, p1.y - p0.y, p1.z - p0.z);
    const rotDeg = Math.max(
      Math.abs(((p1.a - p0.a) * 180) / Math.PI),
      Math.abs(((p1.c - p0.c) * 180) / Math.PI),
    );
    const stepsLin = Math.ceil(linDist / Math.max(0.9, Math.min(this.voxelSizeMm * 0.75, tool.DC * 0.2)));
    const stepsRot = Math.ceil(rotDeg / 3.5);
    const steps = Math.max(1, Math.min(64, Math.max(stepsLin, stepsRot)));

    let totalRemoved = 0;
    for (let s = 0; s <= steps; s++) {
      const t = steps === 0 ? 1 : s / steps;
      totalRemoved += this.stampOrientedTool(
        {
          x: p0.x + (p1.x - p0.x) * t,
          y: p0.y + (p1.y - p0.y) * t,
          z: p0.z + (p1.z - p0.z) * t,
          a: p0.a + (p1.a - p0.a) * t,
          c: p0.c + (p1.c - p0.c) * t,
        },
        tool,
      );
    }
    return totalRemoved;
  }

  intersectsMaterialAt(pose: Pose5Axis, tool: MillToolSpec): boolean {
    const r = (tool.DC / 2) * 0.85;
    const u = computeToolAxisWcs(pose.a, pose.c);
    const apmx = Math.max(tool.APMX * 0.9, 10);
    const samples = [0.05, 0.45, 0.85];
    const v = this.voxelSizeMm;
    const nxy = this.nx * this.ny;

    for (const s of samples) {
      const px = pose.x + u.x * (s * apmx);
      const py = pose.y + u.y * (s * apmx);
      const pz = pose.z + u.z * (s * apmx);
      const ix = Math.round((px - this.originX) / v);
      const iy = Math.round((py - this.originY) / v);
      const iz = Math.round((pz - this.originZ) / v);
      if (ix < 0 || ix >= this.nx || iy < 0 || iy >= this.ny || iz < 0 || iz >= this.nz) continue;
      if (this.sdf[iz * nxy + iy * this.nx + ix] < -SDF_SCALE * (0.25 + (s === 0.05 ? 0 : r * 0.02))) {
        return true;
      }
    }
    return false;
  }

  cloneSnapshot(): Mill5xVoxelSnapshot {
    return {
      sdf: new Int16Array(this.sdf),
      surfaceState: new Uint8Array(this.surfaceState),
      removedVolumeMm3: this.removedVolumeMm3,
      revision: this.revision,
    };
  }

  restoreSnapshot(snap: Mill5xVoxelSnapshot): void {
    this.sdf.set(snap.sdf);
    this.surfaceState.set(snap.surfaceState);
    this.removedVolumeMm3 = snap.removedVolumeMm3;
    this.revision = snap.revision;
  }

  toRenderPayload(cloneForTransfer = false): VoxelChunksPayload {
    return {
      kind: 'voxel-chunks',
      chunkSize: Math.max(this.nx, this.ny, this.nz),
      voxelSizeMm: this.voxelSizeMm,
      widthMm: this.widthMm,
      depthMm: this.depthMm,
      heightMm: this.heightMm,
      nx: this.nx,
      ny: this.ny,
      nz: this.nz,
      originX: this.originX,
      originY: this.originY,
      originZ: this.originZ,
      sdfScale: SDF_SCALE,
      revision: this.revision,
      chunks: [
        {
          cx: 0,
          cy: 0,
          cz: 0,
          sdf: cloneForTransfer ? new Int16Array(this.sdf) : this.sdf,
          surfaceState: cloneForTransfer ? new Uint8Array(this.surfaceState) : this.surfaceState,
        },
      ],
    };
  }
}
