import { useEffect, useState } from 'react';
import { transientBridge } from '@/app/transientStore';
import type { MachineKind, XProgrammingMode } from '@/engine/kinematics/frames';
import type { ManufacturingAnalytics } from '@/engine/simulation-controller';
import { useStrings } from '@/i18n';

export interface FloatingDroPillProps {
  machineKind?: MachineKind;
  axisFrame: 'WCS' | 'MCS';
  xProgrammingMode: XProgrammingMode;
  wcsOffsetZ: number;
  activeToolTitle: string;
  onToggleAxisFrame: () => void;
}

export function FloatingDroPill({
  machineKind = 'lathe',
  axisFrame,
  xProgrammingMode,
  wcsOffsetZ,
  activeToolTitle,
  onToggleAxisFrame,
}: FloatingDroPillProps) {
  const s = useStrings();
  const [snap, setSnap] = useState<ManufacturingAnalytics | null>(transientBridge.latestAnalytics);

  useEffect(() => {
    setSnap(transientBridge.latestAnalytics);
    return transientBridge.subscribe(() => {
      setSnap(transientBridge.latestAnalytics);
    });
  }, []);

  const isLathe = machineKind === 'lathe';
  const is5x = machineKind === 'mill-5-axis';
  const rawX = snap?.currentXRadMm ?? 0;
  const rawY = snap?.currentYMm ?? 0;
  const rawZ = snap?.currentZMm ?? 0;
  const rawA = snap?.currentADeg ?? 0;
  const rawC = snap?.currentCDeg ?? 0;
  const dispX = isLathe && xProgrammingMode === 'diameter' ? rawX * 2 : rawX;
  const dispZ = axisFrame === 'MCS' ? rawZ + wcsOffsetZ : rawZ;
  const rpm = snap?.rpm ?? 0;
  const spinning = snap?.spindleDir !== 'off' && rpm > 0;
  const coolantOn = snap?.coolantOn ?? false;

  return (
    <div
      className="pointer-events-auto flex flex-wrap items-center gap-2 rounded-lg border border-[#e2e8f0]/90 bg-white/92 px-2.5 py-1.5 shadow-xs backdrop-blur-xs"
      aria-label={s.viewport.droAriaLabel}
    >
      <button
        type="button"
        onClick={onToggleAxisFrame}
        className="rounded border border-[#cbd5e1] bg-[#f8fafc] px-1.5 py-0.5 text-[10px] font-semibold text-[#334155] transition-colors hover:border-[#93c5fd] hover:text-[#1d4ed8] cursor-pointer"
      >
        {axisFrame === 'WCS' ? s.leftPanel.wcsLabel : s.leftPanel.mcsLabel}
      </button>

      <div className="flex items-center gap-2 text-[11px] tabular-nums">
        <span className="inline-flex items-baseline gap-1">
          <span className="font-semibold text-[#ef4444]">
            {isLathe ? (xProgrammingMode === 'diameter' ? s.leftPanel.diameterMode : s.leftPanel.radiusMode) : 'X'}
          </span>
          <span className="font-mono-code font-medium text-[#0f172a]">{dispX.toFixed(3)}</span>
        </span>
        {!isLathe && (
          <span className="inline-flex items-baseline gap-1">
            <span className="font-semibold text-[#16a34a]">Y</span>
            <span className="font-mono-code font-medium text-[#0f172a]">{rawY.toFixed(3)}</span>
          </span>
        )}
        <span className="inline-flex items-baseline gap-1">
          <span className="font-semibold text-[#3b82f6]">Z</span>
          <span className="font-mono-code font-medium text-[#0f172a]">{dispZ.toFixed(3)}</span>
        </span>
        {is5x && (
          <>
            <span className="inline-flex items-baseline gap-0.5">
              <span className="font-semibold text-[#d97706]">A</span>
              <span className="font-mono-code font-medium text-[#0f172a]">{rawA.toFixed(1)}°</span>
            </span>
            <span className="inline-flex items-baseline gap-0.5">
              <span className="font-semibold text-[#7c3aed]">C</span>
              <span className="font-mono-code font-medium text-[#0f172a]">{rawC.toFixed(1)}°</span>
            </span>
          </>
        )}
      </div>

      <span className="hidden h-3.5 w-px bg-[#e2e8f0] sm:block" aria-hidden="true" />

      <div className="hidden items-center gap-1.5 text-[11px] tabular-nums sm:flex">
        <span className="font-mono-code text-[#475569]">{Math.round(rpm)} RPM</span>
        <span
          className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
            coolantOn
              ? 'bg-[#dbeafe] text-[#1d4ed8]'
              : spinning
                ? 'bg-[#d1fae5] text-[#047857]'
                : 'bg-[#f1f5f9] text-[#64748b]'
          }`}
        >
          {coolantOn ? s.leftPanel.coolantOn : spinning ? s.leftPanel.spindleRunning : s.leftPanel.spindleStopped}
        </span>
      </div>

      <span className="hidden h-3.5 w-px bg-[#e2e8f0] md:block" aria-hidden="true" />

      <span className="hidden max-w-[165px] truncate text-[11px] font-medium text-[#334155] md:inline" title={activeToolTitle}>
        {activeToolTitle}
      </span>
    </div>
  );
}
