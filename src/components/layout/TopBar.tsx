import {
  Cpu,
  HelpCircle,
  PanelRightClose,
  PanelRightOpen,
  Ruler,
  SlidersHorizontal,
  Wrench,
} from 'lucide-react';
import type { RenderQualityPreset } from '@/components/viewport/scene-look/studioEnvironment';
import { useStrings } from '@/i18n';

export interface TopBarProps {
  machineLabel: string;
  quality: RenderQualityPreset;
  drawerOpen: boolean;
  issueCount: number;
  onOpenMachineSelector: () => void;
  onOpenSetup: () => void;
  onOpenTools: () => void;
  onOpenMeasure: () => void;
  onOpenGuide: () => void;
  onChangeQuality: (preset: RenderQualityPreset) => void;
  onToggleDrawer: () => void;
}

export function TopBar({
  machineLabel,
  quality,
  drawerOpen,
  issueCount,
  onOpenMachineSelector,
  onOpenSetup,
  onOpenTools,
  onOpenMeasure,
  onOpenGuide,
  onChangeQuality,
  onToggleDrawer,
}: TopBarProps) {
  const s = useStrings();

  const btnClass =
    'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent px-2.5 py-1.5 text-xs font-medium text-[#334155] transition-colors hover:bg-[#f1f5f9] hover:text-[#0f172a] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#2563eb] cursor-pointer';

  return (
    <header className="flex h-[var(--topbar-h)] w-full shrink-0 items-center justify-between gap-3 border-b border-[#e2e8f0] bg-white px-3.5">
      {/* Left: Brand + Machine selector pill */}
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="truncate whitespace-nowrap text-[13px] font-semibold tracking-tight text-[#0f172a]">
          <span className="hidden sm:inline">{s.appName}</span>
          <span className="sm:hidden">{s.appShortName}</span>
        </span>
        <span className="hidden h-4 w-px shrink-0 bg-[#e2e8f0] md:block" aria-hidden="true" />
        <button
          type="button"
          onClick={onOpenMachineSelector}
          title={s.toolbar.machineSelectorTitle}
          className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-[#cbd5e1] bg-[#f8fafc] px-2.5 py-1 text-[11px] font-medium text-[#334155] transition-colors hover:border-[#93c5fd] hover:bg-[#eff6ff] hover:text-[#1d4ed8] cursor-pointer"
        >
          <Cpu className="h-3.5 w-3.5 text-[#2563eb]" />
          <span className="tabular-nums">{machineLabel}</span>
        </button>
      </div>

      {/* Right: Primary modal actions + Quality + Drawer toggle */}
      <div className="flex shrink-0 items-center gap-1.5">
        <button type="button" onClick={onOpenSetup} className={btnClass} title={s.toolbar.setupButton}>
          <SlidersHorizontal className="h-3.5 w-3.5 text-[#475569]" />
          <span className="hidden md:inline">{s.toolbar.setupButton}</span>
        </button>
        <button type="button" onClick={onOpenTools} className={btnClass} title={s.toolbar.toolsButton}>
          <Wrench className="h-3.5 w-3.5 text-[#475569]" />
          <span className="hidden md:inline">{s.toolbar.toolsButton}</span>
        </button>
        <button type="button" onClick={onOpenMeasure} className={btnClass} title={s.toolbar.measure}>
          <Ruler className="h-3.5 w-3.5 text-[#475569]" />
          <span className="hidden lg:inline">{s.toolbar.measure}</span>
        </button>
        <button
          type="button"
          onClick={onOpenGuide}
          className={btnClass}
          title={s.toolbar.guideTitle}
          aria-label={s.toolbar.guideTitle}
        >
          <HelpCircle className="h-3.5 w-3.5 text-[#475569]" />
          <span className="hidden lg:inline">{s.toolbar.guideButton}</span>
        </button>

        <span className="mx-1 hidden h-4 w-px shrink-0 bg-[#e2e8f0] sm:block" aria-hidden="true" />

        <label className="sr-only" htmlFor="render-quality-select">
          {s.toolbar.qualityLabel}
        </label>
        <select
          id="render-quality-select"
          value={quality}
          onChange={(e) => onChangeQuality(e.target.value as RenderQualityPreset)}
          className="hidden shrink-0 cursor-pointer rounded-md border border-[#e2e8f0] bg-[#f8fafc] px-2 py-1 text-[11px] font-medium text-[#334155] transition-colors hover:border-[#cbd5e1] focus-visible:outline-2 focus-visible:outline-[#2563eb] sm:block"
        >
          <option value="performance">{s.toolbar.qualityPerformance}</option>
          <option value="balanced">{s.toolbar.qualityBalanced}</option>
          <option value="studio">{s.toolbar.qualityStudio}</option>
        </select>

        <button
          type="button"
          onClick={onToggleDrawer}
          aria-expanded={drawerOpen}
          title={drawerOpen ? s.toolbar.panelClose : s.toolbar.panelOpen}
          className={`relative inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
            drawerOpen
              ? 'border-[#bfdbfe] bg-[#eff6ff] text-[#1d4ed8]'
              : 'border-[#cbd5e1] bg-white text-[#334155] hover:bg-[#f8fafc]'
          }`}
        >
          {drawerOpen ? (
            <PanelRightClose className="h-3.5 w-3.5" />
          ) : (
            <PanelRightOpen className="h-3.5 w-3.5" />
          )}
          <span className="hidden sm:inline">{s.toolbar.panelOpen}</span>
          {!drawerOpen && issueCount > 0 && (
            <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[#dc2626] px-1 text-[10px] font-semibold text-white tabular-nums">
              {issueCount}
            </span>
          )}
        </button>
      </div>
    </header>
  );
}
