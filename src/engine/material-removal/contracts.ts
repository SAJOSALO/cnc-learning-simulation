/**
 * Common material removal contracts shared across Phases 2 (Lathe), 3 (3-axis Mill), and 4 (5-axis Mill).
 * Designed for zero-copy Web Worker Transferable Objects (`ArrayBuffer`).
 */

export interface LatheProfilePayload {
  readonly kind: 'lathe-profile';
  /** Start Z in WCS (mm, usually -exposedLength - clampedLength) */
  readonly zMin: number;
  /** Uniform axial sample spacing (mm) */
  readonly dz: number;
  /** Number of axial stations */
  readonly count: number;
  /** Outer radius profile r_ext(z) in mm */
  readonly rExt: Float32Array;
  /** Inner bore radius profile r_int(z) in mm (0 = solid) */
  readonly rInt: Float32Array;
  /** Flag: 0 = raw stock, 1 = machined exterior/interior, 2 = machined thread surface */
  readonly surfaceState: Uint8Array;
  /** Last effective feed f (mm/rev) used to machine each axial station */
  readonly lastFeed: Float32Array;
  /** Current revision counter for dirty-checking in Three.js */
  readonly revision: number;
  /** Optional nominal pitch (mm/rev) from the latest G32/G33 threading pass */
  readonly activeThreadPitchMm?: number;
}

export interface HeightfieldChunksPayload {
  readonly kind: 'heightfield-chunks';
  readonly chunkSize: number;
  readonly cellSizeMm: number;
  readonly widthMm: number;
  readonly depthMm: number;
  readonly heightMm: number;
  readonly nx: number;
  readonly ny: number;
  readonly revision: number;
  readonly chunks: readonly {
    readonly cx: number;
    readonly cy: number;
    readonly heights: Float32Array;
    readonly surfaceState: Uint8Array;
  }[];
}

export interface VoxelChunksPayload {
  readonly kind: 'voxel-chunks';
  readonly chunkSize: number;
  readonly voxelSizeMm: number;
  readonly widthMm: number;
  readonly depthMm: number;
  readonly heightMm: number;
  readonly nx: number;
  readonly ny: number;
  readonly nz: number;
  readonly originX: number;
  readonly originY: number;
  readonly originZ: number;
  readonly sdfScale: number;
  readonly revision: number;
  readonly chunks: readonly {
    readonly cx: number;
    readonly cy: number;
    readonly cz: number;
    readonly sdf: Int16Array;
    readonly surfaceState: Uint8Array;
  }[];
}

export type WorkpieceRenderPayload =
  | LatheProfilePayload
  | HeightfieldChunksPayload
  | VoxelChunksPayload;

export interface MaterialRemovalEngine<TPayload extends WorkpieceRenderPayload = WorkpieceRenderPayload> {
  reset(): void;
  getRemovedVolumeMm3(): number;
  getInitialVolumeMm3(): number;
  toRenderPayload(cloneForTransfer?: boolean): TPayload;
}
