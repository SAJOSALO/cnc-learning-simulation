import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { MACHINE_PRESETS } from '@/data/machines/presets';

interface MachineSelectorModalProps {
  open: boolean;
  onClose: () => void;
  activeMachineId: string;
}

export function MachineSelectorModal({ open, onClose, activeMachineId }: MachineSelectorModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open && !dlg.open) dlg.showModal();
    if (!open && dlg.open) dlg.close();
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="machine-sel-title"
      onClose={onClose}
      className="w-[620px] max-w-[94dvw]"
    >
      <div className="flex items-center justify-between border-b border-[#e2e8f0] px-5 py-3.5">
        <h1 id="machine-sel-title" className="text-sm font-semibold text-[#0f172a]">
          Selector de máquina CNC
        </h1>
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar selector de máquina"
          className="rounded-md p-1 text-[#64748b] hover:bg-[#f1f5f9] hover:text-[#0f172a] cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="space-y-2.5 p-5 text-xs">
        {MACHINE_PRESETS.map((m) => {
          const isCurrent = m.id === activeMachineId;
          return (
            <div
              key={m.id}
              className={`rounded-lg border p-3.5 ${
                isCurrent ? 'border-[#2563eb] bg-[#eff6ff]' : 'border-[#e2e8f0] bg-[#f8fafc]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="font-semibold text-[#0f172a]">{m.name}</div>
                <span className="text-[10px] font-semibold text-[#475569]">
                  {m.status === 'active' ? 'Activa' : 'Planificada'}
                </span>
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-[#475569]">{m.description}</p>
              <div className="mt-2 flex flex-wrap gap-3 text-[10px] text-[#64748b] tabular-nums">
                <span>Potencia: {m.spindlePowerKw} kW (η={m.efficiency})</span>
                <span>Máx. RPM: {m.maxRpm.toLocaleString('es-CO')}</span>
                <span>Rápidos: {m.maxRapidMmMin.toLocaleString('es-CO')} mm/min</span>
              </div>
            </div>
          );
        })}
      </div>
    </dialog>
  );
}
