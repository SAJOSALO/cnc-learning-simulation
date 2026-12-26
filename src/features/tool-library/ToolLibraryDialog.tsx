import { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, X, XCircle } from 'lucide-react';
import { SEED_HOLDERS, SEED_INSERTS, SEED_SPECIAL_TOOLS } from '@/data/tools/seedTools';
import type { TurretSlot } from '@/data/schemas/tooling.schema';
import {
  buildLatheToolGeometry2D,
  parseIso1832,
  parseIso5608,
  validateInsertHolderCompatibility,
} from '@/engine/tool-geometry';

interface ToolLibraryDialogProps {
  open: boolean;
  onClose: () => void;
  turretSlots: readonly TurretSlot[];
}

/**
 * Native <dialog> ISO 1832 / ISO 5608 Parametric Tool & Turret Manager.
 * Tests real-time insert + holder compatibility and renders the exact 2D polygon shared with collisions.
 */
export function ToolLibraryDialog({ open, onClose, turretSlots }: ToolLibraryDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [insertCode, setInsertCode] = useState('CNMG 120408');
  const [holderCode, setHolderCode] = useState('PCLNR 2525M 12');

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open && !dlg.open) dlg.showModal();
    if (!open && dlg.open) dlg.close();
  }, [open]);

  const analysis = useMemo(() => {
    try {
      const ins = parseIso1832(insertCode);
      const hld = parseIso5608(holderCode);
      const compat = validateInsertHolderCompatibility(ins, hld);
      const geom = buildLatheToolGeometry2D(ins, hld);
      return { ins, hld, compat, geom, error: null as string | null };
    } catch (e) {
      return { ins: null, hld: null, compat: null, geom: null, error: e instanceof Error ? e.message : String(e) };
    }
  }, [insertCode, holderCode]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="tool-lib-title"
      onClose={onClose}
      className="w-[880px] max-w-[95dvw]"
    >
      <div className="flex items-center justify-between border-b border-[#e2e8f0] px-5 py-3.5">
        <div>
          <h1 id="tool-lib-title" className="text-sm font-semibold text-[#0f172a]">
            Biblioteca paramétrica ISO 1832 / ISO 5608 y torreta (12 estaciones)
          </h1>
          <p className="text-[11px] text-[#64748b]">
            Valida compatibilidad de forma, incidencia, sujeción y tamaño. Campos alineados con ISO 13399.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar biblioteca de herramientas"
          className="rounded-md p-1 text-[#64748b] hover:bg-[#f1f5f9] hover:text-[#0f172a] cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="grid grid-cols-1 gap-5 p-5 md:grid-cols-[1fr_1.15fr]">
        {/* Left: Active Turret Map */}
        <div className="space-y-2">
          <h2 className="text-xs font-semibold text-[#334155]">Torreta montada (Txxmm)</h2>
          <ul className="space-y-1.5 text-xs">
            {turretSlots.map((slot) => (
              <li
                key={slot.station}
                className="flex items-center justify-between rounded-md border border-[#e2e8f0] bg-[#f8fafc] px-2.5 py-2"
              >
                <div>
                  <div className="font-semibold text-[#0f172a] tabular-nums">
                    T{String(slot.station).padStart(2, '0')}
                    {String(slot.offsetNumber).padStart(2, '0')} · {slot.label}
                  </div>
                  <div className="text-[10px] text-[#64748b]">{slot.role}</div>
                </div>
                <span className="text-[10px] font-medium text-[#475569]">
                  {slot.kind === 'iso-assembly' ? 'ISO' : 'Esp.'}
                </span>
              </li>
            ))}
          </ul>
          <p className="pt-1 text-[10px] text-[#64748b]">
            Seed: {SEED_INSERTS.length} insertos ISO, {SEED_HOLDERS.length} portaherramientas y {SEED_SPECIAL_TOOLS.length} herramientas especiales.
          </p>
        </div>

        {/* Right: Live ISO Compatibility Tester */}
        <div className="flex flex-col gap-3 rounded-lg border border-[#e2e8f0] bg-[#f8fafc] p-3.5 text-xs">
          <h2 className="text-xs font-semibold text-[#0f172a]">Decodificador y validador ISO en vivo</h2>
          <div className="grid grid-cols-2 gap-2.5">
            <label className="flex flex-col gap-1">
              <span className="text-[11px] font-medium text-[#475569]">Inserto (ISO 1832)</span>
              <input
                type="text"
                value={insertCode}
                onChange={(e) => setInsertCode(e.target.value)}
                className="font-mono-code rounded-md border border-[#cbd5e1] bg-white px-2.5 py-1.5 text-xs uppercase"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[11px] font-medium text-[#475569]">Portaherramientas (ISO 5608)</span>
              <input
                type="text"
                value={holderCode}
                onChange={(e) => setHolderCode(e.target.value)}
                className="font-mono-code rounded-md border border-[#cbd5e1] bg-white px-2.5 py-1.5 text-xs uppercase"
              />
            </label>
          </div>

          {/* Quick test presets */}
          <div className="flex flex-wrap gap-1.5 text-[10px]">
            {[
              { label: 'CNMG + PCLNR ✓', i: 'CNMG 120408', h: 'PCLNR 2525M 12' },
              { label: 'CCMT + SCLCR ✓', i: 'CCMT 09T304', h: 'SCLCR 2020K 09' },
              { label: 'Error forma ✗', i: 'DNMG 150608', h: 'PCLNR 2525M 12' },
              { label: 'Error polaridad ✗', i: 'CCMT 09T304', h: 'PCLNR 2525M 12' },
              { label: 'Error tamaño ✗', i: 'CCMT 060204', h: 'SCLCR 2020K 09' },
            ].map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => { setInsertCode(p.i); setHolderCode(p.h); }}
                className="rounded border border-[#cbd5e1] bg-white px-2 py-0.5 font-medium text-[#334155] hover:bg-[#eff6ff] cursor-pointer"
              >
                {p.label}
              </button>
            ))}
          </div>

          {analysis.error && (
            <div className="rounded-md border border-[#fecaca] bg-[#fef2f2] px-3 py-2 text-[11px] text-[#991b1b]">
              {analysis.error}
            </div>
          )}

          {analysis.compat && analysis.ins && analysis.hld && (
            <>
              <div
                className={`flex items-start gap-2 rounded-md border px-3 py-2 text-[11px] ${
                  analysis.compat.compatible
                    ? 'border-[#a7f3d0] bg-[#ecfdf5] text-[#065f46]'
                    : 'border-[#fecaca] bg-[#fef2f2] text-[#991b1b]'
                }`}
              >
                {analysis.compat.compatible ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                ) : (
                  <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
                )}
                <div>
                  {analysis.compat.compatible ? (
                    <span>Combinación compatible: {analysis.ins.code} montado en {analysis.hld.code}.</span>
                  ) : (
                    <ul className="list-disc space-y-0.5 pl-4">
                      {analysis.compat.issues.map((iss, idx) => (
                        <li key={idx}>{iss.message}</li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 rounded-md border border-[#e2e8f0] bg-white p-2.5 text-[11px] tabular-nums">
                <div><span className="text-[#64748b]">IC:</span> <strong>{analysis.ins.IC} mm</strong></div>
                <div><span className="text-[#64748b]">S:</span> <strong>{analysis.ins.S} mm</strong></div>
                <div><span className="text-[#64748b]">RE (rε):</span> <strong>{analysis.ins.RE} mm</strong></div>
                <div><span className="text-[#64748b]">KAPR (κr):</span> <strong>{analysis.hld.KAPR}°</strong></div>
                <div><span className="text-[#64748b]">OAL:</span> <strong>{analysis.hld.OAL} mm</strong></div>
                <div><span className="text-[#64748b]">Punta P:</span> <strong>P{analysis.hld.defaultTipQuadrant}</strong></div>
              </div>

              {/* 2D Polygon Preview shared with collision math */}
              {analysis.geom && (
                <svg viewBox="-26 -68 58 78" className="h-32 w-full rounded-md border border-[#e2e8f0] bg-white">
                  <line x1="-24" y1="0" x2="30" y2="0" stroke="#e2e8f0" strokeWidth={0.5} />
                  <line x1="0" y1="-64" x2="0" y2="8" stroke="#e2e8f0" strokeWidth={0.5} />
                  <polygon
                    points={analysis.geom.nonCuttingBody.map((p) => `${p.x.toFixed(1)},${(-p.y).toFixed(1)}`).join(' ')}
                    fill="#334155"
                    opacity={0.75}
                  />
                  <polygon
                    points={analysis.geom.cuttingZone.map((p) => `${p.x.toFixed(1)},${(-p.y).toFixed(1)}`).join(' ')}
                    fill="#d4a94b"
                    stroke="#92400e"
                    strokeWidth={0.6}
                  />
                  <circle cx="0" cy="0" r="1.4" fill="#dc2626" />
                </svg>
              )}
            </>
          )}
        </div>
      </div>
    </dialog>
  );
}
