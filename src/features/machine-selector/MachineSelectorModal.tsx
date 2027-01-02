import { useEffect, useRef } from 'react';
import { CheckCircle2, X } from 'lucide-react';
import { MACHINE_PRESETS } from '@/data/machines/presets';

interface MachineSelectorModalProps {
  open: boolean;
  onClose: () => void;
  activeMachineId: string;
  onSelectMachine: (machineId: string) => void;
}

export function MachineSelectorModal({
  open,
  onClose,
  activeMachineId,
  onSelectMachine,
}: MachineSelectorModalProps) {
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
          const isActive = m.status === 'active';
          return (
            <button
              key={m.id}
              type="button"
              disabled={!isActive}
              onClick={() => {
                if (!isActive) return;
                onSelectMachine(m.id);
                onClose();
              }}
              className={`w-full rounded-lg border p-3.5 text-left transition-colors ${
                isCurrent
                  ? 'border-[#2563eb] bg-[#eff6ff]'
                  : isActive
                    ? 'border-[#cbd5e1] bg-white hover:border-[#60a5fa] hover:bg-[#f8fafc] cursor-pointer'
                    : 'cursor-not-allowed border-[#e2e8f0] bg-[#f8fafc] opacity-65'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-semibold text-[#0f172a]">
                  {isCurrent && <CheckCircle2 className="h-4 w-4 text-[#2563eb]" />}
                  <span>{m.name}</span>
                </div>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                    isCurrent
                      ? 'bg-[#2563eb] text-white'
                      : isActive
                        ? 'bg-[#d1fae5] text-[#047857]'
                        : 'bg-[#e2e8f0] text-[#475569]'
                  }`}
                >
                  {isCurrent ? 'Seleccionada' : isActive ? 'Activa' : 'Planificada'}
                </span>
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-[#475569]">{m.description}</p>
              <div className="mt-2 flex flex-wrap gap-3 text-[10px] text-[#64748b] tabular-nums">
                <span>Potencia: {m.spindlePowerKw} kW (η={m.efficiency})</span>
                <span>Máx. RPM: {m.maxRpm.toLocaleString('es-CO')}</span>
                <span>Rápidos: {m.maxRapidMmMin.toLocaleString('es-CO')} mm/min</span>
              </div>
            </button>
          );
        })}
      </div>
    </dialog>
  );
}
