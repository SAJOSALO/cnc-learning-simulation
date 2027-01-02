import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type {
  HeightfieldChunksPayload,
  LatheProfilePayload,
  VoxelChunksPayload,
  WorkpieceRenderPayload,
} from '@/engine/material-removal/contracts';

interface MeasureCaliperDialogProps {
  open: boolean;
  onClose: () => void;
  payload: WorkpieceRenderPayload | null;
}

function MillDepthCaliper({ payload }: { payload: HeightfieldChunksPayload }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [hover, setHover] = useState<{ x: number; y: number; z: number } | null>(null);
  const [pinA, setPinA] = useState<{ x: number; y: number; z: number } | null>(null);
  const [pinB, setPinB] = useState<{ x: number; y: number; z: number } | null>(null);

  const chunk = payload.chunks[0];
  const { nx, ny, widthMm, depthMm, heightMm } = payload;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !chunk) return;
    canvas.width = nx;
    canvas.height = ny;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const img = ctx.createImageData(nx, ny);
    for (let iy = 0; iy < ny; iy++) {
      // Display +Y upward on screen
      const srcY = ny - 1 - iy;
      for (let ix = 0; ix < nx; ix++) {
        const h = chunk.heights[srcY * nx + ix]; // ∈ [-heightMm, 0]
        const norm = Math.max(0, Math.min(1, -h / Math.max(1, heightMm)));
        const off = (iy * nx + ix) * 4;
        // Clean CAD depth colormap: pale steel top (0) -> royal blue -> deep navy bottom
        img.data[off] = Math.round(218 - norm * 188);
        img.data[off + 1] = Math.round(226 - norm * 145);
        img.data[off + 2] = Math.round(236 - norm * 35);
        img.data[off + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }, [chunk, nx, ny, heightMm]);

  const eventToPt = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const u = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const v = Math.max(0, Math.min(1, 1 - (e.clientY - rect.top) / rect.height));
    const ix = Math.round(u * (nx - 1));
    const iy = Math.round(v * (ny - 1));
    const z = chunk.heights[iy * nx + ix];
    const x = -widthMm / 2 + u * widthMm;
    const y = -depthMm / 2 + v * depthMm;
    return { x, y, z };
  };

  const dx = pinA && pinB ? Math.abs(pinB.x - pinA.x) : null;
  const dy = pinA && pinB ? Math.abs(pinB.y - pinA.y) : null;
  const dz = pinA && pinB ? Math.abs(pinB.z - pinA.z) : null;
  const dxy = pinA && pinB ? Math.hypot(pinB.x - pinA.x, pinB.y - pinA.y) : null;

  return (
    <div className="p-5">
      <div className="flex justify-center rounded-lg border border-[#e2e8f0] bg-[#f8fafc] p-3">
        <canvas
          ref={canvasRef}
          className="h-[260px] w-auto cursor-crosshair rounded border border-[#94a3b8]"
          style={{ imageRendering: 'pixelated' }}
          onMouseMove={(e) => setHover(eventToPt(e))}
          onMouseLeave={() => setHover(null)}
          onClick={(e) => {
            const pt = eventToPt(e);
            if (!pinA || (pinA && pinB)) {
              setPinA(pt);
              setPinB(null);
            } else {
              setPinB(pt);
            }
          }}
        />
      </div>
      <div className="mt-4 grid grid-cols-4 gap-3 text-xs tabular-nums">
        <div className="rounded-md border border-[#e2e8f0] bg-white p-2.5">
          <div className="text-[10px] text-[#64748b]">Cursor X / Y</div>
          <div className="mt-0.5 font-semibold">
            {hover ? `${hover.x.toFixed(1)}, ${hover.y.toFixed(1)}` : '—'}
          </div>
        </div>
        <div className="rounded-md border border-[#e2e8f0] bg-white p-2.5">
          <div className="text-[10px] text-[#64748b]">Profundidad Z</div>
          <div className="mt-0.5 font-semibold text-[#1d4ed8]">
            {hover ? `${hover.z.toFixed(2)} mm` : '—'}
          </div>
        </div>
        <div className="rounded-md border border-[#e2e8f0] bg-white p-2.5">
          <div className="text-[10px] text-[#64748b]">Distancia ΔXY</div>
          <div className="mt-0.5 font-semibold text-[#059669]">
            {dxy !== null ? `${dxy.toFixed(2)} mm` : 'Clic ×2'}
          </div>
        </div>
        <div className="rounded-md border border-[#e2e8f0] bg-white p-2.5">
          <div className="text-[10px] text-[#64748b]">ΔX / ΔY / ΔZ</div>
          <div className="mt-0.5 text-[11px] font-semibold">
            {dx !== null && dy !== null && dz !== null
              ? `${dx.toFixed(1)} / ${dy.toFixed(1)} / ${dz.toFixed(2)}`
              : '—'}
          </div>
        </div>
      </div>
    </div>
  );
}

function LatheCaliper({ payload }: { payload: LatheProfilePayload }) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [pinA, setPinA] = useState<number | null>(null);
  const [pinB, setPinB] = useState<number | null>(null);

  const width = 680;
  const height = 270;
  const padX = 48;
  const padY = 34;
  const maxR = Math.max(12, ...Array.from(payload.rExt));
  const zMax = payload.zMin + (payload.count - 1) * payload.dz;
  const zSpan = Math.max(1, zMax - payload.zMin);

  const zToPx = (z: number) => padX + ((z - payload.zMin) / zSpan) * (width - padX * 2);
  const rToPx = (r: number) => height / 2 - (r / (maxR * 1.25)) * ((height - padY * 2) / 2);
  const negRToPx = (r: number) => height / 2 + (r / (maxR * 1.25)) * ((height - padY * 2) / 2);

  const stride = Math.max(1, Math.floor(payload.count / 180));
  const ptsIdx: number[] = [];
  for (let i = 0; i < payload.count; i += stride) ptsIdx.push(i);
  if (ptsIdx[ptsIdx.length - 1] !== payload.count - 1) ptsIdx.push(payload.count - 1);

  const upperPath = [
    ...ptsIdx.map((i, k) => `${k === 0 ? 'M' : 'L'} ${zToPx(payload.zMin + i * payload.dz).toFixed(1)} ${rToPx(payload.rExt[i]).toFixed(1)}`),
    ...[...ptsIdx].reverse().map((i) => `L ${zToPx(payload.zMin + i * payload.dz).toFixed(1)} ${rToPx(payload.rInt[i]).toFixed(1)}`),
    'Z',
  ].join(' ');

  const lowerPath = [
    ...ptsIdx.map((i, k) => `${k === 0 ? 'M' : 'L'} ${zToPx(payload.zMin + i * payload.dz).toFixed(1)} ${negRToPx(payload.rInt[i]).toFixed(1)}`),
    ...[...ptsIdx].reverse().map((i) => `L ${zToPx(payload.zMin + i * payload.dz).toFixed(1)} ${negRToPx(payload.rExt[i]).toFixed(1)}`),
    'Z',
  ].join(' ');

  const idxToInfo = (idx: number) => ({
    z: payload.zMin + idx * payload.dz,
    dExt: payload.rExt[idx] * 2,
    dInt: payload.rInt[idx] * 2,
  });

  const hoverInfo = hoverIdx !== null ? idxToInfo(hoverIdx) : null;
  const distZ = pinA !== null && pinB !== null ? Math.abs(pinA - pinB) * payload.dz : null;

  return (
    <div className="p-5">
      <div className="rounded-lg border border-[#e2e8f0] bg-[#f8fafc] p-2">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-auto w-full cursor-crosshair select-none"
          onMouseMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const sx = ((e.clientX - rect.left) / rect.width) * width;
            const norm = Math.max(0, Math.min(1, (sx - padX) / (width - padX * 2)));
            setHoverIdx(Math.round(norm * (payload.count - 1)));
          }}
          onMouseLeave={() => setHoverIdx(null)}
          onClick={() => {
            if (hoverIdx === null) return;
            if (pinA === null || (pinA !== null && pinB !== null)) {
              setPinA(hoverIdx);
              setPinB(null);
            } else {
              setPinB(hoverIdx);
            }
          }}
        >
          <line x1={padX - 16} y1={height / 2} x2={width - padX + 16} y2={height / 2} stroke="#94a3b8" strokeDasharray="6 4" strokeWidth={1} />
          <line x1={zToPx(0)} y1={16} x2={zToPx(0)} y2={height - 16} stroke="#3b82f6" strokeDasharray="3 3" strokeWidth={1} />
          <text x={zToPx(0) + 4} y={24} fontSize={10} fill="#2563eb" fontWeight={600}>Z=0 (WCS)</text>
          <path d={upperPath} fill="#cbd5e1" stroke="#334155" strokeWidth={1.3} />
          <path d={lowerPath} fill="#cbd5e1" stroke="#334155" strokeWidth={1.3} />
          {pinA !== null && (
            <line x1={zToPx(payload.zMin + pinA * payload.dz)} y1={20} x2={zToPx(payload.zMin + pinA * payload.dz)} y2={height - 20} stroke="#059669" strokeWidth={1.5} />
          )}
          {pinB !== null && (
            <>
              <line x1={zToPx(payload.zMin + pinB * payload.dz)} y1={20} x2={zToPx(payload.zMin + pinB * payload.dz)} y2={height - 20} stroke="#059669" strokeWidth={1.5} />
              <line x1={zToPx(payload.zMin + pinA! * payload.dz)} y1={28} x2={zToPx(payload.zMin + pinB * payload.dz)} y2={28} stroke="#059669" strokeWidth={2} />
            </>
          )}
          {hoverIdx !== null && (
            <line x1={zToPx(payload.zMin + hoverIdx * payload.dz)} y1={16} x2={zToPx(payload.zMin + hoverIdx * payload.dz)} y2={height - 16} stroke="#2563eb" strokeWidth={1.2} />
          )}
        </svg>
      </div>
      <div className="mt-4 grid grid-cols-4 gap-3 text-xs tabular-nums">
        <div className="rounded-md border border-[#e2e8f0] bg-white p-2.5">
          <div className="text-[10px] text-[#64748b]">Posición axial Z</div>
          <div className="mt-0.5 font-semibold">{hoverInfo ? `${hoverInfo.z.toFixed(2)} mm` : '—'}</div>
        </div>
        <div className="rounded-md border border-[#e2e8f0] bg-white p-2.5">
          <div className="text-[10px] text-[#64748b]">Ø Exterior</div>
          <div className="mt-0.5 font-semibold text-[#1d4ed8]">{hoverInfo ? `Ø ${hoverInfo.dExt.toFixed(2)} mm` : '—'}</div>
        </div>
        <div className="rounded-md border border-[#e2e8f0] bg-white p-2.5">
          <div className="text-[10px] text-[#64748b]">Ø Interior</div>
          <div className="mt-0.5 font-semibold">{hoverInfo ? `Ø ${hoverInfo.dInt.toFixed(2)} mm` : '—'}</div>
        </div>
        <div className="rounded-md border border-[#e2e8f0] bg-white p-2.5">
          <div className="text-[10px] text-[#64748b]">Longitud medida ΔZ</div>
          <div className="mt-0.5 font-semibold text-[#059669]">{distZ !== null ? `${distZ.toFixed(2)} mm` : 'Clic ×2'}</div>
        </div>
      </div>
    </div>
  );
}

function VoxelSliceCaliper({ payload }: { payload: VoxelChunksPayload }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [sliceZ, setSliceZ] = useState<number>(-6);
  const [hover, setHover] = useState<{ x: number; y: number; d: number } | null>(null);
  const chunk = payload.chunks[0];
  const { nx, ny, nz, voxelSizeMm, originX, originY, originZ, sdfScale, heightMm } = payload;

  const iz = Math.max(0, Math.min(nz - 1, Math.round((sliceZ - originZ) / voxelSizeMm)));

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !chunk) return;
    canvas.width = nx;
    canvas.height = ny;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const img = ctx.createImageData(nx, ny);
    const nxy = nx * ny;
    for (let iy = 0; iy < ny; iy++) {
      const srcY = ny - 1 - iy;
      for (let ix = 0; ix < nx; ix++) {
        const d = chunk.sdf[iz * nxy + srcY * nx + ix] / sdfScale;
        const off = (iy * nx + ix) * 4;
        if (d < 0) {
          img.data[off] = 59;
          img.data[off + 1] = 130;
          img.data[off + 2] = 246;
        } else {
          img.data[off] = 241;
          img.data[off + 1] = 245;
          img.data[off + 2] = 249;
        }
        img.data[off + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }, [chunk, nx, ny, iz, sdfScale]);

  return (
    <div className="p-5">
      <div className="mb-3 flex items-center gap-3 text-xs">
        <span className="font-medium text-[#334155]">Plano de corte Z:</span>
        <input
          type="range"
          min={-heightMm}
          max={0}
          step={0.5}
          value={sliceZ}
          onChange={(e) => setSliceZ(Number(e.target.value))}
          className="flex-1 accent-[#2563eb]"
        />
        <span className="w-16 text-right font-mono-code font-semibold tabular-nums">{sliceZ.toFixed(1)} mm</span>
      </div>
      <div className="flex justify-center rounded-lg border border-[#e2e8f0] bg-[#f8fafc] p-3">
        <canvas
          ref={canvasRef}
          className="h-[250px] w-auto cursor-crosshair rounded border border-[#94a3b8]"
          style={{ imageRendering: 'pixelated' }}
          onMouseMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const u = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
            const v = Math.max(0, Math.min(1, 1 - (e.clientY - rect.top) / rect.height));
            const ix = Math.round(u * (nx - 1));
            const iy = Math.round(v * (ny - 1));
            const d = chunk.sdf[iz * nx * ny + iy * nx + ix] / sdfScale;
            setHover({ x: originX + ix * voxelSizeMm, y: originY + iy * voxelSizeMm, d });
          }}
          onMouseLeave={() => setHover(null)}
        />
      </div>
      <div className="mt-3 grid grid-cols-3 gap-3 text-xs tabular-nums">
        <div className="rounded-md border border-[#e2e8f0] bg-white p-2.5">
          <div className="text-[10px] text-[#64748b]">Cursor X / Y</div>
          <div className="mt-0.5 font-semibold">{hover ? `${hover.x.toFixed(1)}, ${hover.y.toFixed(1)} mm` : '—'}</div>
        </div>
        <div className="rounded-md border border-[#e2e8f0] bg-white p-2.5">
          <div className="text-[10px] text-[#64748b]">Estado en corte Z={sliceZ.toFixed(1)}</div>
          <div className="mt-0.5 font-semibold text-[#1d4ed8]">
            {hover ? (hover.d < 0 ? 'Material sólido' : 'Cavidad / aire') : '—'}
          </div>
        </div>
        <div className="rounded-md border border-[#e2e8f0] bg-white p-2.5">
          <div className="text-[10px] text-[#64748b]">Resolución vóxel</div>
          <div className="mt-0.5 font-semibold">{voxelSizeMm.toFixed(1)} mm · SDF Int16</div>
        </div>
      </div>
    </div>
  );
}

export function MeasureCaliperDialog({ open, onClose, payload }: MeasureCaliperDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open && !dlg.open) dlg.showModal();
    if (!open && dlg.open) dlg.close();
  }, [open]);

  if (!payload) return null;
  const isMill = payload.kind === 'heightfield-chunks';
  const isVoxel = payload.kind === 'voxel-chunks';

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="caliper-title"
      onClose={onClose}
      className="w-[740px] max-w-[94dvw]"
    >
      <div className="flex items-center justify-between border-b border-[#e2e8f0] px-5 py-3.5">
        <div>
          <h1 id="caliper-title" className="text-sm font-semibold text-[#0f172a]">
            {isVoxel
              ? 'Inspector de cortes 3D SDF (Sección XY por altura Z)'
              : isMill
                ? 'Mapa de profundidades e inspección 2D (Planta XY)'
                : 'Calibrador e inspección dimensional 2D'}
          </h1>
          <p className="text-[11px] text-[#64748b]">
            {isVoxel
              ? 'Desliza la altura Z para inspeccionar cavidades inclinadas y barrenos angulados 5 ejes en el volumen SDF.'
              : isMill
                ? 'Pasa el cursor sobre el mapa Z-map para leer (X, Y, Z). Haz clic en dos puntos para medir ΔX, ΔY, ΔZ y ΔXY.'
                : 'Pasa el cursor sobre la sección longitudinal para leer Ø exterior / interior. Haz clic en dos puntos para medir ΔZ.'}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar calibrador"
          className="rounded-md p-1 text-[#64748b] hover:bg-[#f1f5f9] hover:text-[#0f172a] cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {payload.kind === 'lathe-profile' && <LatheCaliper payload={payload} />}
      {payload.kind === 'heightfield-chunks' && <MillDepthCaliper payload={payload} />}
      {payload.kind === 'voxel-chunks' && <VoxelSliceCaliper payload={payload} />}
    </dialog>
  );
}
