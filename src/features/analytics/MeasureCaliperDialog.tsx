import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { LatheProfilePayload } from '@/engine/material-removal/contracts';

interface MeasureCaliperDialogProps {
  open: boolean;
  onClose: () => void;
  payload: LatheProfilePayload | null;
}

/**
 * Native <dialog> 2D orthographic caliper/inspection tool (inspired by VirtLabs Image 6).
 * Lets the user hover across the machined cross-section r_ext(z)/r_int(z) to inspect
 * exact diameters and click two points to measure axial distance ΔZ.
 */
export function MeasureCaliperDialog({ open, onClose, payload }: MeasureCaliperDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [pinA, setPinA] = useState<number | null>(null);
  const [pinB, setPinB] = useState<number | null>(null);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open && !dlg.open) dlg.showModal();
    if (!open && dlg.open) dlg.close();
  }, [open]);

  if (!payload) return null;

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

  // Build SVG polygon paths for upper/lower solid section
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

  const idxToInfo = (idx: number) => {
    const z = payload.zMin + idx * payload.dz;
    const dExt = payload.rExt[idx] * 2;
    const dInt = payload.rInt[idx] * 2;
    return { z, dExt, dInt };
  };

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = ((e.clientX - rect.left) / rect.width) * width;
    const norm = Math.max(0, Math.min(1, (sx - padX) / (width - padX * 2)));
    setHoverIdx(Math.round(norm * (payload.count - 1)));
  };

  const handleClick = () => {
    if (hoverIdx === null) return;
    if (pinA === null || (pinA !== null && pinB !== null)) {
      setPinA(hoverIdx);
      setPinB(null);
    } else {
      setPinB(hoverIdx);
    }
  };

  const hoverInfo = hoverIdx !== null ? idxToInfo(hoverIdx) : null;
  const distZ = pinA !== null && pinB !== null ? Math.abs(pinA - pinB) * payload.dz : null;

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
            Calibrador e inspección dimensional 2D
          </h1>
          <p className="text-[11px] text-[#64748b]">
            Pasa el cursor sobre la sección longitudinal para leer Ø exterior / interior. Haz clic en dos puntos para medir ΔZ.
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

      <div className="p-5">
        <div className="rounded-lg border border-[#e2e8f0] bg-[#f8fafc] p-2">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="h-auto w-full cursor-crosshair select-none"
            onMouseMove={handleMouseMove}
            onMouseLeave={() => setHoverIdx(null)}
            onClick={handleClick}
          >
            {/* Centerline */}
            <line x1={padX - 16} y1={height / 2} x2={width - padX + 16} y2={height / 2} stroke="#94a3b8" strokeDasharray="6 4" strokeWidth={1} />
            {/* Z=0 datum line */}
            <line x1={zToPx(0)} y1={16} x2={zToPx(0)} y2={height - 16} stroke="#3b82f6" strokeDasharray="3 3" strokeWidth={1} />
            <text x={zToPx(0) + 4} y={24} fontSize={10} fill="#2563eb" fontWeight={600}>Z=0 (WCS)</text>

            {/* Cross section walls */}
            <path d={upperPath} fill="#cbd5e1" stroke="#334155" strokeWidth={1.3} />
            <path d={lowerPath} fill="#cbd5e1" stroke="#334155" strokeWidth={1.3} />

            {/* Pinned measurement lines */}
            {pinA !== null && (
              <line x1={zToPx(payload.zMin + pinA * payload.dz)} y1={20} x2={zToPx(payload.zMin + pinA * payload.dz)} y2={height - 20} stroke="#059669" strokeWidth={1.5} />
            )}
            {pinB !== null && (
              <>
                <line x1={zToPx(payload.zMin + pinB * payload.dz)} y1={20} x2={zToPx(payload.zMin + pinB * payload.dz)} y2={height - 20} stroke="#059669" strokeWidth={1.5} />
                <line
                  x1={zToPx(payload.zMin + pinA! * payload.dz)}
                  y1={28}
                  x2={zToPx(payload.zMin + pinB * payload.dz)}
                  y2={28}
                  stroke="#059669"
                  strokeWidth={2}
                />
              </>
            )}

            {/* Hover crosshair */}
            {hoverIdx !== null && (
              <line
                x1={zToPx(payload.zMin + hoverIdx * payload.dz)}
                y1={16}
                x2={zToPx(payload.zMin + hoverIdx * payload.dz)}
                y2={height - 16}
                stroke="#2563eb"
                strokeWidth={1.2}
              />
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
    </dialog>
  );
}
