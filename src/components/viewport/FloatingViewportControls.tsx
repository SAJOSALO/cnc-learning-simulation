import { useRef, useState } from 'react';
import {
  AlertTriangle,
  Box,
  Cpu,
  DoorOpen,
  Hand,
  Layers,
  Maximize2,
  Orbit,
  PanelTop,
  Scissors,
  Sparkles,
  Spline,
} from 'lucide-react';
import type { ViewportInteractionTool } from './ViewportController';
import type { TailstockMode } from '@/engine/kinematics/latheRigDimensions';
import { useStrings } from '@/i18n';

export interface ViewportVisibilityFlags {
  stock: boolean;
  toolpaths: boolean;
  materialRemoval: boolean;
  machine: boolean;
  cabinet: boolean;
  doorOpen: boolean;
  collisions: boolean;
  chips: boolean;
}

export interface FloatingViewportControlsProps {
  machineKind?: 'lathe' | 'mill-3-axis' | 'mill-5-axis';
  interactionTool: ViewportInteractionTool;
  sectionEnabled: boolean;
  visibility: ViewportVisibilityFlags;
  tailstockMode: TailstockMode;
  onChangeTool: (tool: ViewportInteractionTool) => void;
  onFit: () => void;
  onToggleSection: () => void;
  onToggleVisibility: (key: keyof ViewportVisibilityFlags) => void;
  onChangeTailstockMode: (mode: TailstockMode) => void;
}

export function FloatingViewportControls({
  machineKind = 'lathe',
  interactionTool,
  sectionEnabled,
  visibility,
  tailstockMode,
  onChangeTool,
  onFit,
  onToggleSection,
  onToggleVisibility,
  onChangeTailstockMode,
}: FloatingViewportControlsProps) {
  const s = useStrings();
  const popoverId = 'viewport-layers-popover';
  const layersBtnRef = useRef<HTMLButtonElement>(null);
  const [popPos, setPopPos] = useState<{ top: number; left: number }>({ top: 96, left: 16 });

  const syncPopoverPosition = () => {
    const rect = layersBtnRef.current?.getBoundingClientRect();
    if (!rect) return;
    const left = Math.max(12, Math.min(window.innerWidth - 236, rect.left));
    setPopPos({ top: rect.bottom + 6, left });
  };

  const btnBase =
    'inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer';

  const layerItems: { key: keyof ViewportVisibilityFlags; label: string; icon: typeof Box }[] = [
    { key: 'stock', label: s.toolbar.stock, icon: Box },
    { key: 'toolpaths', label: s.toolbar.toolpaths, icon: Spline },
    { key: 'materialRemoval', label: s.toolbar.materialRemoval, icon: Layers },
    { key: 'machine', label: s.toolbar.machine, icon: Cpu },
    { key: 'cabinet', label: s.toolbar.cabinet, icon: PanelTop },
    { key: 'doorOpen', label: s.toolbar.doorOpen, icon: DoorOpen },
    { key: 'chips', label: s.toolbar.chips, icon: Sparkles },
    { key: 'collisions', label: s.toolbar.collisions, icon: AlertTriangle },
  ];

  return (
    <div
      className="pointer-events-auto relative flex items-center gap-0.5 rounded-lg border border-[#e2e8f0]/90 bg-white/90 p-0.5 shadow-xs backdrop-blur-xs"
      role="toolbar"
      aria-label={s.viewport.controlsAriaLabel}
    >
      <button
        type="button"
        onClick={() => onChangeTool('orbit')}
        title={s.toolbar.orbit}
        className={`${btnBase} ${interactionTool === 'orbit' ? 'bg-[#eff6ff] text-[#1d4ed8]' : 'text-[#475569] hover:bg-[#f1f5f9]'}`}
      >
        <Orbit className="h-3.5 w-3.5" />
        <span className="hidden xl:inline">{s.toolbar.orbit}</span>
      </button>
      <button
        type="button"
        onClick={() => onChangeTool('pan')}
        title={s.toolbar.pan}
        className={`${btnBase} ${interactionTool === 'pan' ? 'bg-[#eff6ff] text-[#1d4ed8]' : 'text-[#475569] hover:bg-[#f1f5f9]'}`}
      >
        <Hand className="h-3.5 w-3.5" />
        <span className="hidden xl:inline">{s.toolbar.pan}</span>
      </button>
      <button
        type="button"
        onClick={onFit}
        title={s.toolbar.fit}
        className={`${btnBase} text-[#475569] hover:bg-[#f1f5f9]`}
      >
        <Maximize2 className="h-3.5 w-3.5" />
        <span className="hidden xl:inline">{s.toolbar.fit}</span>
      </button>

      <span className="mx-0.5 h-4 w-px bg-[#e2e8f0]" aria-hidden="true" />

      <button
        type="button"
        onClick={onToggleSection}
        title={s.toolbar.section}
        aria-pressed={sectionEnabled}
        className={`${btnBase} ${sectionEnabled ? 'bg-[#eff6ff] text-[#1d4ed8]' : 'text-[#475569] hover:bg-[#f1f5f9]'}`}
      >
        <Scissors className="h-3.5 w-3.5" />
        <span>{s.toolbar.section}</span>
      </button>

      <button
        ref={layersBtnRef}
        type="button"
        onClick={syncPopoverPosition}
        {...({ popovertarget: popoverId } as Record<string, string>)}
        className={`${btnBase} text-[#475569] hover:bg-[#f1f5f9]`}
      >
        <Layers className="h-3.5 w-3.5" />
        <span>{s.toolbar.layers}</span>
      </button>

      <div
        id={popoverId}
        {...({ popover: 'auto' } as Record<string, string>)}
        className="cad-popover fixed w-56 p-2.5"
        style={{ top: `${popPos.top}px`, left: `${popPos.left}px` }}
      >
        <div className="mb-1.5 px-1 text-[10px] font-semibold tracking-wider text-[#64748b] uppercase">
          {s.toolbar.layers}
        </div>
        <div className="flex flex-col gap-0.5">
          {layerItems.map(({ key, label, icon: Icon }) => {
            const active = visibility[key];
            return (
              <button
                key={key}
                type="button"
                role="menuitemcheckbox"
                aria-checked={active}
                onClick={() => onToggleVisibility(key)}
                className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-xs text-[#0f172a] transition-colors hover:bg-[#f1f5f9] cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  <Icon className="h-3.5 w-3.5 text-[#64748b]" />
                  {label}
                </span>
                <span
                  className={`h-2.5 w-2.5 rounded-full border ${
                    active ? 'border-[#2563eb] bg-[#2563eb]' : 'border-[#cbd5e1] bg-white'
                  }`}
                />
              </button>
            );
          })}
        </div>

        {machineKind === 'lathe' && (
          <div className="mt-2 border-t border-[#e2e8f0] pt-2">
            <div className="mb-1 px-1 text-[10px] font-semibold tracking-wider text-[#64748b] uppercase">
              {s.toolbar.tailstock}
            </div>
            <div className="grid grid-cols-3 gap-1">
              {([
                ['auto', s.toolbar.tailstockAuto],
                ['engaged', s.toolbar.tailstockEngaged],
                ['retracted', s.toolbar.tailstockRetracted],
              ] as const).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => onChangeTailstockMode(mode)}
                  className={`rounded-md px-1.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                    tailstockMode === mode
                      ? 'bg-[#eff6ff] text-[#1d4ed8] ring-1 ring-[#bfdbfe]'
                      : 'bg-[#f8fafc] text-[#475569] hover:bg-[#f1f5f9]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
