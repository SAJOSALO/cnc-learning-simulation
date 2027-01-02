import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { ISO_MATERIALS } from '@/data/materials/isoMaterials';
import type { LatheTurretSide, XProgrammingMode } from '@/engine/kinematics/frames';
import type { BlockStockSpec, CylinderStockSpec, StockSpec } from '@/data/schemas/stock.schema';

interface StockSetupDialogProps {
  open: boolean;
  onClose: () => void;
  stock: StockSpec;
  turretSide: LatheTurretSide;
  xProgrammingMode: XProgrammingMode;
  onApply: (next: {
    stock: StockSpec;
    turretSide: LatheTurretSide;
    xProgrammingMode: XProgrammingMode;
  }) => void;
}

export function StockSetupDialog({
  open,
  onClose,
  stock,
  turretSide,
  xProgrammingMode,
  onApply,
}: StockSetupDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState<StockSpec>(stock);
  const [side, setSide] = useState<LatheTurretSide>(turretSide);
  const [xMode, setXMode] = useState<XProgrammingMode>(xProgrammingMode);

  useEffect(() => {
    if (open) {
      setDraft(stock);
      setSide(turretSide);
      setXMode(xProgrammingMode);
    }
  }, [open, stock, turretSide, xProgrammingMode]);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open && !dlg.open) dlg.showModal();
    if (!open && dlg.open) dlg.close();
  }, [open]);

  const isBlock = draft.kind === 'block';
  const cyl = draft.kind === 'cylinder' ? draft : null;
  const blk = draft.kind === 'block' ? draft : null;

  const invalidClamp = cyl ? cyl.clampedLength >= cyl.length : false;
  const exposed = cyl ? Math.max(0, cyl.length - cyl.clampedLength) : 0;
  const mat = ISO_MATERIALS.find((m) => m.id === draft.materialId) ?? ISO_MATERIALS[0];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (cyl && (invalidClamp || cyl.diameter <= 0 || cyl.length <= 0)) return;
    if (blk && (blk.width <= 0 || blk.depth <= 0 || blk.height <= 0)) return;
    onApply({ stock: draft, turretSide: side, xProgrammingMode: xMode });
    onClose();
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="stock-setup-title"
      onClose={onClose}
      className="w-[820px] max-w-[95dvw]"
    >
      <div className="flex items-center justify-between border-b border-[#e2e8f0] px-5 py-3.5">
        <div>
          <h1 id="stock-setup-title" className="text-sm font-semibold text-[#0f172a]">
            {isBlock
              ? 'Dimensiones del bloque, material y origen G54 (Fresado)'
              : 'Dimensiones principales, material y sistema de coordenadas (G54)'}
          </h1>
          <p className="text-[11px] text-[#64748b]">
            {isBlock
              ? 'Configura el tocho rectangular sujeto en prensa Kurt con origen G54 en el centro superior (Z=0).'
              : 'Configura barra bruta, longitud de sujeción L4, orientación de torreta y modo diametral/radial.'}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar montaje"
          className="rounded-md p-1 text-[#64748b] hover:bg-[#f1f5f9] hover:text-[#0f172a] cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="grid grid-cols-1 gap-5 p-5 md:grid-cols-[1.15fr_1fr]">
        {/* Live SVG Blueprint */}
        <div className="flex flex-col gap-3 rounded-lg border border-[#e2e8f0] bg-[#f8fafc] p-3">
          {blk ? (
            <svg viewBox="0 0 420 230" className="h-auto w-full select-none">
              {/* Vise jaws framing block top-down */}
              <rect x="85" y="28" width="250" height="24" rx="3" fill="#334155" />
              <rect x="85" y="164" width="250" height="24" rx="3" fill="#334155" />
              <text x="158" y="20" fontSize="10" fill="#475569" fontWeight={600}>Mordaza fija (Y+)</text>
              {/* Block billet */}
              <rect
                x={210 - Math.min(130, blk.width * 0.9)}
                y={108 - Math.min(54, blk.depth * 0.5)}
                width={Math.min(260, blk.width * 1.8)}
                height={Math.min(108, blk.depth * 1.0)}
                fill={mat.colorHex}
                stroke="#1e293b"
                strokeWidth={1.4}
              />
              {/* Center axes */}
              <line x1="60" y1="108" x2="360" y2="108" stroke="#64748b" strokeDasharray="6 4" strokeWidth={1} />
              <line x1="210" y1="44" x2="210" y2="172" stroke="#64748b" strokeDasharray="6 4" strokeWidth={1} />
              {/* G54 datum + XY arrows */}
              <line x1="210" y1="108" x2="258" y2="108" stroke="#ef4444" strokeWidth={2.2} />
              <text x="263" y="112" fontSize="10" fill="#dc2626" fontWeight={700}>+X</text>
              <line x1="210" y1="108" x2="210" y2="62" stroke="#16a34a" strokeWidth={2.2} />
              <text x="215" y="68" fontSize="10" fill="#15803d" fontWeight={700}>+Y</text>
              <circle cx="210" cy="108" r="5" fill="#2563eb" />
              <text x="150" y="99" fontSize="10" fill="#2563eb" fontWeight={700}>G54 (Z=0 sup.)</text>
              <text x="58" y="214" fontSize="11" fill="#334155" fontWeight={600}>
                Ancho X={blk.width} mm · Fondo Y={blk.depth} mm · Alto Z={blk.height} mm
              </text>
            </svg>
          ) : cyl ? (
            <svg viewBox="0 0 420 230" className="h-auto w-full select-none">
              <rect x="28" y="42" width="68" height="146" rx="4" fill="#334155" />
              <rect x="96" y="64" width="24" height="24" fill="#475569" />
              <rect x="96" y="142" width="24" height="24" fill="#475569" />
              <rect
                x="96"
                y={115 - Math.min(48, cyl.diameter * 0.9)}
                width={Math.min(240, Math.max(90, cyl.length * 1.9))}
                height={Math.min(96, cyl.diameter * 1.8)}
                fill={mat.colorHex}
                stroke="#1e293b"
                strokeWidth={1.2}
              />
              <rect
                x="96"
                y={115 - Math.min(48, cyl.diameter * 0.9)}
                width={Math.min(180, cyl.clampedLength * 1.9)}
                height={Math.min(96, cyl.diameter * 1.8)}
                fill="#0f172a"
                opacity={0.14}
              />
              <line x1="16" y1="115" x2="395" y2="115" stroke="#64748b" strokeDasharray="7 4" strokeWidth={1} />
              {(() => {
                const barRight = 96 + Math.min(240, Math.max(90, cyl.length * 1.9));
                const datumX = barRight - cyl.endAllowance * 1.9;
                return (
                  <g>
                    <line x1={datumX} y1="28" x2={datumX} y2="195" stroke="#2563eb" strokeDasharray="3 3" strokeWidth={1} />
                    <circle cx={datumX} cy="115" r="5" fill="#2563eb" />
                    <text x={datumX - 20} y="24" fontSize="10" fill="#2563eb" fontWeight={700}>W1 / G54</text>
                    <line x1={datumX} y1="115" x2={datumX + 34} y2="115" stroke="#3b82f6" strokeWidth={2} />
                    <text x={datumX + 37} y="118" fontSize="10" fill="#2563eb" fontWeight={700}>+Z</text>
                    <line
                      x1={datumX}
                      y1="115"
                      x2={datumX}
                      y2={side === 'rear' ? 68 : 162}
                      stroke="#ef4444"
                      strokeWidth={2}
                    />
                    <text
                      x={datumX + 5}
                      y={side === 'rear' ? 76 : 162}
                      fontSize="10"
                      fill="#dc2626"
                      fontWeight={700}
                    >
                      +X ({side === 'rear' ? 'rear' : 'front'})
                    </text>
                  </g>
                );
              })()}
              <text x="28" y="214" fontSize="11" fill="#334155" fontWeight={600}>
                L={cyl.length} mm · Ø{cyl.diameter} mm · L4={cyl.clampedLength} mm · Voladizo L3={exposed.toFixed(1)} mm · L5={cyl.endAllowance} mm
              </text>
            </svg>
          ) : null}

          <p className="text-[10px] leading-relaxed text-[#64748b]">
            {isBlock ? (
              <>
                <strong>Nota ISO 841 (Fresado G17):</strong> El origen WCS <code>G54</code> se fija en el centro de la cara superior (<code>Z=0</code>), por lo que todas las profundidades de corte son negativas (<code>-Z</code>).
              </>
            ) : (
              <>
                <strong>Nota ISO 841:</strong> En torno de torreta trasera (<code>rear</code>, estándar industrial), +X apunta hacia arriba/atrás. Puedes cambiar a <code>front</code> (+X hacia abajo) para comparar con VirtLabs.
              </>
            )}
          </p>
        </div>

        {/* Form Controls */}
        <div className="flex flex-col gap-3 text-xs">
          <label className="flex flex-col gap-1">
            <span className="font-medium text-[#334155]">Material ISO</span>
            <select
              value={draft.materialId}
              onChange={(e) => setDraft({ ...draft, materialId: e.target.value })}
              className="rounded-md border border-[#cbd5e1] bg-white px-2.5 py-1.5 text-xs"
            >
              {ISO_MATERIALS.map((m) => (
                <option key={m.id} value={m.id}>
                  ISO {m.isoGroup} · {m.name} ({m.hardnessHB})
                </option>
              ))}
            </select>
          </label>

          {blk ? (
            <div className="grid grid-cols-3 gap-2.5">
              <label className="flex flex-col gap-1">
                <span className="font-medium text-[#334155]">Ancho X (mm)</span>
                <input
                  type="number"
                  min={40}
                  max={260}
                  step={5}
                  value={blk.width}
                  onChange={(e) => setDraft({ ...blk, width: Number(e.target.value) } as BlockStockSpec)}
                  className="rounded-md border border-[#cbd5e1] px-2.5 py-1.5 tabular-nums"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-medium text-[#334155]">Fondo Y (mm)</span>
                <input
                  type="number"
                  min={40}
                  max={160}
                  step={5}
                  value={blk.depth}
                  onChange={(e) => setDraft({ ...blk, depth: Number(e.target.value) } as BlockStockSpec)}
                  className="rounded-md border border-[#cbd5e1] px-2.5 py-1.5 tabular-nums"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-medium text-[#334155]">Alto Z (mm)</span>
                <input
                  type="number"
                  min={15}
                  max={90}
                  step={1}
                  value={blk.height}
                  onChange={(e) => setDraft({ ...blk, height: Number(e.target.value) } as BlockStockSpec)}
                  className="rounded-md border border-[#cbd5e1] px-2.5 py-1.5 tabular-nums"
                />
              </label>
            </div>
          ) : cyl ? (
            <>
              <div className="grid grid-cols-2 gap-2.5">
                <label className="flex flex-col gap-1">
                  <span className="font-medium text-[#334155]">Diámetro D (mm)</span>
                  <input
                    type="number"
                    min={8}
                    max={140}
                    step={1}
                    value={cyl.diameter}
                    onChange={(e) => setDraft({ ...cyl, diameter: Number(e.target.value) } as CylinderStockSpec)}
                    className="rounded-md border border-[#cbd5e1] px-2.5 py-1.5 tabular-nums"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-medium text-[#334155]">Longitud L (mm)</span>
                  <input
                    type="number"
                    min={20}
                    max={260}
                    step={1}
                    value={cyl.length}
                    onChange={(e) => setDraft({ ...cyl, length: Number(e.target.value) } as CylinderStockSpec)}
                    className="rounded-md border border-[#cbd5e1] px-2.5 py-1.5 tabular-nums"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-medium text-[#334155]">Sujeción L4 (mm)</span>
                  <input
                    type="number"
                    min={5}
                    max={120}
                    step={1}
                    value={cyl.clampedLength}
                    onChange={(e) => setDraft({ ...cyl, clampedLength: Number(e.target.value) } as CylinderStockSpec)}
                    className="rounded-md border border-[#cbd5e1] px-2.5 py-1.5 tabular-nums"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-medium text-[#334155]">Refrentado L5 (mm)</span>
                  <input
                    type="number"
                    min={0}
                    max={10}
                    step={0.5}
                    value={cyl.endAllowance}
                    onChange={(e) => setDraft({ ...cyl, endAllowance: Number(e.target.value) } as CylinderStockSpec)}
                    className="rounded-md border border-[#cbd5e1] px-2.5 py-1.5 tabular-nums"
                  />
                </label>
              </div>

              {invalidClamp && (
                <p className="rounded border border-[#fecaca] bg-[#fef2f2] px-2.5 py-1.5 text-[11px] text-[#991b1b]">
                  La longitud de sujeción (L4) debe ser estrictamente menor que la longitud total (L).
                </p>
              )}

              <div className="grid grid-cols-2 gap-2.5 border-t border-[#e2e8f0] pt-3">
                <label className="flex flex-col gap-1">
                  <span className="font-medium text-[#334155]">Orientación torreta</span>
                  <select
                    value={side}
                    onChange={(e) => setSide(e.target.value as LatheTurretSide)}
                    className="rounded-md border border-[#cbd5e1] bg-white px-2 py-1.5 text-xs"
                  >
                    <option value="rear">Trasera (rear, default)</option>
                    <option value="front">Delantera (front, VirtLabs)</option>
                  </select>
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-medium text-[#334155]">Programación eje X</span>
                  <select
                    value={xMode}
                    onChange={(e) => setXMode(e.target.value as XProgrammingMode)}
                    className="rounded-md border border-[#cbd5e1] bg-white px-2 py-1.5 text-xs"
                  >
                    <option value="diameter">Diámetro (X Ø)</option>
                    <option value="radius">Radio (X r)</option>
                  </select>
                </label>
              </div>
            </>
          ) : null}

          <p className="rounded-md bg-[#f8fafc] px-2.5 py-2 text-[10px] text-[#64748b]">
            <strong>{mat.name}:</strong> Vc {mat.vcMin}–{mat.vcMax} m/min · kc≈{mat.kcRefMpa} MPa ({mat.referenceSource}).
          </p>

          <div className="mt-auto flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-[#cbd5e1] px-3 py-1.5 text-xs font-medium text-[#334155] hover:bg-[#f1f5f9] cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={invalidClamp}
              className="rounded-md bg-[#2563eb] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#1d4ed8] disabled:opacity-50 cursor-pointer"
            >
              Aplicar montaje
            </button>
          </div>
        </div>
      </form>
    </dialog>
  );
}
