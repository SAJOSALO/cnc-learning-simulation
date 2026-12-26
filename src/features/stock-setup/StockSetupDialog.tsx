import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { ISO_MATERIALS } from '@/data/materials/isoMaterials';
import type { LatheTurretSide, XProgrammingMode } from '@/engine/kinematics/frames';
import type { CylinderStockSpec } from '@/data/schemas/stock.schema';

interface StockSetupDialogProps {
  open: boolean;
  onClose: () => void;
  stock: CylinderStockSpec;
  turretSide: LatheTurretSide;
  xProgrammingMode: XProgrammingMode;
  onApply: (next: {
    stock: CylinderStockSpec;
    turretSide: LatheTurretSide;
    xProgrammingMode: XProgrammingMode;
  }) => void;
}

/**
 * Native <dialog> "Main Sizes" Stock & WCS Setup inspired by VirtLabs Image 4.
 * Features a live parametric SVG blueprint showing L, D, L4 (clamped), L5 (allowance),
 * W1/G54 datum, turret side ('rear' | 'front'), and X programming mode ('diameter' | 'radius').
 */
export function StockSetupDialog({
  open,
  onClose,
  stock,
  turretSide,
  xProgrammingMode,
  onApply,
}: StockSetupDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState<CylinderStockSpec>(stock);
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

  const invalidClamp = draft.clampedLength >= draft.length;
  const exposed = Math.max(0, draft.length - draft.clampedLength);
  const mat = ISO_MATERIALS.find((m) => m.id === draft.materialId) ?? ISO_MATERIALS[0];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (invalidClamp || draft.diameter <= 0 || draft.length <= 0) return;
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
            Dimensiones principales, material y sistema de coordenadas (G54)
          </h1>
          <p className="text-[11px] text-[#64748b]">
            Configura barra bruta, longitud de sujeción L4, orientación de torreta y modo diametral/radial.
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
          <svg viewBox="0 0 420 230" className="h-auto w-full select-none">
            {/* Chuck body */}
            <rect x="28" y="42" width="68" height="146" rx="4" fill="#334155" />
            <rect x="96" y="64" width="24" height="24" fill="#475569" />
            <rect x="96" y="142" width="24" height="24" fill="#475569" />

            {/* Stock cylinder */}
            <rect
              x="96"
              y={115 - Math.min(48, draft.diameter * 0.9)}
              width={Math.min(240, Math.max(90, draft.length * 1.9))}
              height={Math.min(96, draft.diameter * 1.8)}
              fill={mat.colorHex}
              stroke="#1e293b"
              strokeWidth={1.2}
            />

            {/* Clamped hatch highlight */}
            <rect
              x="96"
              y={115 - Math.min(48, draft.diameter * 0.9)}
              width={Math.min(180, draft.clampedLength * 1.9)}
              height={Math.min(96, draft.diameter * 1.8)}
              fill="#0f172a"
              opacity={0.14}
            />

            {/* Centerline */}
            <line x1="16" y1="115" x2="395" y2="115" stroke="#64748b" strokeDasharray="7 4" strokeWidth={1} />

            {/* W1 / G54 origin dot */}
            {(() => {
              const barRight = 96 + Math.min(240, Math.max(90, draft.length * 1.9));
              const datumX = barRight - draft.endAllowance * 1.9;
              return (
                <g>
                  <line x1={datumX} y1="28" x2={datumX} y2="195" stroke="#2563eb" strokeDasharray="3 3" strokeWidth={1} />
                  <circle cx={datumX} cy="115" r="5" fill="#2563eb" />
                  <text x={datumX - 20} y="24" fontSize="10" fill="#2563eb" fontWeight={700}>W1 / G54</text>
                  {/* +Z arrow */}
                  <line x1={datumX} y1="115" x2={datumX + 34} y2="115" stroke="#3b82f6" strokeWidth={2} />
                  <text x={datumX + 37} y="118" fontSize="10" fill="#2563eb" fontWeight={700}>+Z</text>
                  {/* +X arrow flips rear vs front */}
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

            {/* Dimensions summary labels */}
            <text x="28" y="214" fontSize="11" fill="#334155" fontWeight={600}>
              L={draft.length} mm · Ø{draft.diameter} mm · L4={draft.clampedLength} mm · Voladizo L3={exposed.toFixed(1)} mm · L5={draft.endAllowance} mm
            </text>
          </svg>
          <p className="text-[10px] leading-relaxed text-[#64748b]">
            <strong>Nota ISO 841:</strong> En torno de torreta trasera (<code>rear</code>, estándar industrial), +X apunta hacia arriba/atrás.
            Puedes cambiar a <code>front</code> (+X hacia abajo) para comparar exactamente con el simulador ruso VirtLabs.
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

          <div className="grid grid-cols-2 gap-2.5">
            <label className="flex flex-col gap-1">
              <span className="font-medium text-[#334155]">Diámetro D (mm)</span>
              <input
                type="number"
                min={8}
                max={140}
                step={1}
                value={draft.diameter}
                onChange={(e) => setDraft({ ...draft, diameter: Number(e.target.value) })}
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
                value={draft.length}
                onChange={(e) => setDraft({ ...draft, length: Number(e.target.value) })}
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
                value={draft.clampedLength}
                onChange={(e) => setDraft({ ...draft, clampedLength: Number(e.target.value) })}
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
                value={draft.endAllowance}
                onChange={(e) => setDraft({ ...draft, endAllowance: Number(e.target.value) })}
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

          <p className="rounded-md bg-[#f8fafc] px-2.5 py-2 text-[10px] text-[#64748b]">
            <strong>{mat.name}:</strong> Vc {mat.vcMin}–{mat.vcMax} m/min · f {mat.fMin}–{mat.fMax} mm/rev · kc≈{mat.kcRefMpa} MPa ({mat.referenceSource}).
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
