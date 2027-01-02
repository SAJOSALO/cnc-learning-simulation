import { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, X, XCircle } from 'lucide-react';
import { SEED_HOLDERS, SEED_INSERTS, SEED_SPECIAL_TOOLS } from '@/data/tools/seedTools';
import { DEFAULT_MILL_TOOLS } from '@/data/tools/millSeedTools';
import type { MillToolSpec, TurretSlot } from '@/data/schemas/tooling.schema';
import type { MachineKind } from '@/engine/kinematics/frames';
import {
  buildLatheToolGeometry2D,
  parseIso1832,
  parseIso5608,
  validateInsertHolderCompatibility,
} from '@/engine/tool-geometry';

interface ToolLibraryDialogProps {
  open: boolean;
  onClose: () => void;
  machineKind?: MachineKind;
  turretSlots: readonly TurretSlot[];
  millTools?: readonly MillToolSpec[];
}

function MillToolProfileSvg({ tool }: { tool: MillToolSpec }) {
  const halfR = Math.min(34, Math.max(7, tool.DC * 0.72));
  const fluteH = Math.min(62, Math.max(20, tool.APMX * 1.4));
  const tipY = 128;
  const fluteTop = tipY - fluteH;
  const colletTop = 44;

  return (
    <svg viewBox="0 0 180 150" className="h-44 w-full rounded-md border border-[#e2e8f0] bg-white">
      <line x1="90" y1="8" x2="90" y2="142" stroke="#cbd5e1" strokeDasharray="4 3" strokeWidth={0.8} />
      {/* CAT40 flange */}
      <rect x="54" y="20" width="72" height="16" rx="2" fill="#334155" />
      <rect x="60" y="25" width="60" height="5" fill="#94a3b8" />
      <rect x="66" y="36" width="48" height={Math.max(10, colletTop - 22)} fill="#cbd5e1" stroke="#475569" strokeWidth={0.8} />
      {/* Shank */}
      <rect x={90 - halfR * 0.85} y={colletTop} width={halfR * 1.7} height={Math.max(12, fluteTop - colletTop)} fill="#94a3b8" stroke="#475569" strokeWidth={0.8} />
      {/* Cutting section */}
      {tool.kind === 'ball-endmill' ? (
        <>
          <rect x={90 - halfR} y={fluteTop} width={halfR * 2} height={Math.max(6, fluteH - halfR)} fill={tool.coatingColorHex} stroke="#1e293b" strokeWidth={1} />
          <circle cx="90" cy={tipY - halfR} r={halfR} fill={tool.coatingColorHex} stroke="#1e293b" strokeWidth={1} />
        </>
      ) : tool.kind === 'drill' ? (
        <>
          <rect x={90 - halfR} y={fluteTop} width={halfR * 2} height={Math.max(10, fluteH - halfR * 0.6)} fill="#334155" stroke="#1e293b" strokeWidth={1} />
          <polygon points={`${90 - halfR},${tipY - halfR * 0.6} ${90 + halfR},${tipY - halfR * 0.6} 90,${tipY}`} fill="#cbd5e1" stroke="#1e293b" strokeWidth={1} />
        </>
      ) : (
        <rect x={90 - halfR} y={fluteTop} width={halfR * 2} height={fluteH} fill={tool.coatingColorHex} stroke="#1e293b" strokeWidth={1} />
      )}
      <circle cx="90" cy={tipY} r="2.2" fill="#dc2626" />
      <text x="12" y="142" fontSize="9" fill="#475569">DC Ø{tool.DC} · APMX {tool.APMX} · OAL {tool.OAL} mm · Z={tool.Z}</text>
    </svg>
  );
}

export function ToolLibraryDialog({
  open,
  onClose,
  machineKind = 'lathe',
  turretSlots,
  millTools = DEFAULT_MILL_TOOLS,
}: ToolLibraryDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [insertCode, setInsertCode] = useState('CNMG 120408');
  const [holderCode, setHolderCode] = useState('PCLNR 2525M 12');
  const [selectedMillId, setSelectedMillId] = useState<string>(millTools[0]?.id ?? '');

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

  const activeMillTool = millTools.find((t) => t.id === selectedMillId) ?? millTools[0];
  const isMill = machineKind !== 'lathe';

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
            {isMill
              ? 'Cargador SMTC CAT40 y catálogo ISO 13399 (Fresado)'
              : 'Biblioteca paramétrica ISO 1832 / ISO 5608 y torreta (12 estaciones)'}
          </h1>
          <p className="text-[11px] text-[#64748b]">
            {isMill
              ? 'Herramientas portadas en cono CAT40 con geometría ISO 13399 (DC, APMX, OAL, Z, RE).'
              : 'Valida compatibilidad de forma, incidencia, sujeción y tamaño. Campos alineados con ISO 13399.'}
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

      {isMill && activeMillTool ? (
        <div className="grid grid-cols-1 gap-5 p-5 md:grid-cols-[1fr_1.1fr]">
          <div className="space-y-2">
            <h2 className="text-xs font-semibold text-[#334155]">Cargador SMTC montado (T01–T05)</h2>
            <ul className="space-y-1.5 text-xs">
              {millTools.map((tool) => {
                const sel = tool.id === activeMillTool.id;
                return (
                  <li key={tool.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedMillId(tool.id)}
                      className={`flex w-full items-center justify-between rounded-md border px-3 py-2 text-left transition-colors cursor-pointer ${
                        sel ? 'border-[#2563eb] bg-[#eff6ff]' : 'border-[#e2e8f0] bg-[#f8fafc] hover:bg-white'
                      }`}
                    >
                      <div>
                        <div className="font-semibold text-[#0f172a] tabular-nums">
                          T{String(tool.station).padStart(2, '0')} · {tool.name}
                        </div>
                        <div className="text-[10px] text-[#64748b]">{tool.isoLabel} · {tool.holderType}</div>
                      </div>
                      <span className="rounded bg-white px-1.5 py-0.5 text-[10px] font-medium text-[#475569] ring-1 ring-[#e2e8f0]">
                        Ø{tool.DC}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

          <div className="flex flex-col gap-3 rounded-lg border border-[#e2e8f0] bg-[#f8fafc] p-3.5 text-xs">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold text-[#0f172a]">{activeMillTool.name}</h2>
              <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-[#334155] ring-1 ring-[#cbd5e1]">
                {activeMillTool.holderType}
              </span>
            </div>
            <MillToolProfileSvg tool={activeMillTool} />
            <div className="grid grid-cols-3 gap-2 rounded-md border border-[#e2e8f0] bg-white p-2.5 text-[11px] tabular-nums">
              <div><span className="text-[#64748b]">DC:</span> <strong>Ø{activeMillTool.DC} mm</strong></div>
              <div><span className="text-[#64748b]">APMX:</span> <strong>{activeMillTool.APMX} mm</strong></div>
              <div><span className="text-[#64748b]">OAL:</span> <strong>{activeMillTool.OAL} mm</strong></div>
              <div><span className="text-[#64748b]">Filos Z:</span> <strong>{activeMillTool.Z}</strong></div>
              <div><span className="text-[#64748b]">RE:</span> <strong>{activeMillTool.RE} mm</strong></div>
              <div><span className="text-[#64748b]">Mango:</span> <strong>Ø{activeMillTool.shankDiameterMm}</strong></div>
            </div>
            <p className="text-[11px] leading-relaxed text-[#475569]">{activeMillTool.notes}</p>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 p-5 md:grid-cols-[1fr_1.15fr]">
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
      )}
    </dialog>
  );
}
