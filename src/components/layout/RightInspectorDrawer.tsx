import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import {
  Activity,
  Code2,
  FolderKanban,
  ListOrdered,
  Maximize2,
  Minimize2,
  PanelRightClose,
  ShieldAlert,
  Sigma,
} from 'lucide-react';
import { useStrings } from '@/i18n';

export type DrawerTabId =
  | 'sequence'
  | 'gcode'
  | 'project'
  | 'telemetry'
  | 'equations'
  | 'validation';

export interface RightInspectorDrawerProps {
  open: boolean;
  fullscreen: boolean;
  widthPx: number;
  activeTab: DrawerTabId;
  issueCount: number;
  onSelectTab: (tab: DrawerTabId) => void;
  onResizeWidth: (nextWidthPx: number) => void;
  onToggleFullscreen: () => void;
  onClose: () => void;
  children: Record<DrawerTabId, ReactNode>;
}

const MIN_WIDTH = 280;

export function RightInspectorDrawer({
  open,
  fullscreen,
  widthPx,
  activeTab,
  issueCount,
  onSelectTab,
  onResizeWidth,
  onToggleFullscreen,
  onClose,
  children,
}: RightInspectorDrawerProps) {
  const s = useStrings();
  const [dragging, setDragging] = useState(false);
  const tabRefs = useRef<Partial<Record<DrawerTabId, HTMLButtonElement | null>>>({});

  const tabs: { id: DrawerTabId; label: string; icon: typeof ListOrdered; badge?: number }[] = [
    { id: 'sequence', label: s.drawer.tabSequence, icon: ListOrdered },
    { id: 'gcode', label: s.drawer.tabGcode, icon: Code2 },
    { id: 'project', label: s.drawer.tabProject, icon: FolderKanban },
    { id: 'telemetry', label: s.drawer.tabTelemetry, icon: Activity },
    { id: 'equations', label: s.drawer.tabEquations, icon: Sigma },
    { id: 'validation', label: s.drawer.tabValidation, icon: ShieldAlert, badge: issueCount },
  ];

  // Scroll selected tab gently into view inside horizontal tablist only
  useEffect(() => {
    if (!open) return;
    tabRefs.current[activeTab]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [activeTab, open]);

  // Pointer-based smooth horizontal resizing
  useEffect(() => {
    if (!dragging) return;
    const onMove = (e: PointerEvent) => {
      const maxWidth = Math.max(MIN_WIDTH, Math.min(900, Math.round(window.innerWidth * 0.62)));
      const next = Math.max(MIN_WIDTH, Math.min(maxWidth, window.innerWidth - e.clientX));
      onResizeWidth(next);
    };
    const onUp = () => setDragging(false);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [dragging, onResizeWidth]);

  const handleTabKeyDown = (e: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    let nextIdx = idx;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % tabs.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = tabs.length - 1;
    else return;
    e.preventDefault();
    const nextTab = tabs[nextIdx].id;
    onSelectTab(nextTab);
    tabRefs.current[nextTab]?.focus();
  };

  if (!open) return null;

  return (
    <aside
      aria-label={s.drawer.label}
      className={
        fullscreen
          ? 'fixed inset-x-0 top-[var(--topbar-h)] bottom-[var(--timeline-h)] z-30 flex flex-col border-t border-[#e2e8f0] bg-white shadow-xl'
          : 'fixed inset-y-0 top-[var(--topbar-h)] bottom-[var(--timeline-h)] right-0 z-20 flex w-[min(92vw,400px)] flex-row border-l border-[#e2e8f0] bg-white shadow-xl lg:static lg:inset-auto lg:h-full lg:w-auto lg:shadow-none'
      }
      style={fullscreen ? undefined : { width: typeof window !== 'undefined' && window.innerWidth >= 1024 ? `${widthPx}px` : undefined }}
    >
      {/* Left drag handle on desktop non-fullscreen */}
      {!fullscreen && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label={s.drawer.resizeAriaLabel}
          tabIndex={0}
          data-dragging={dragging}
          onPointerDown={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft') onResizeWidth(Math.min(Math.round(window.innerWidth * 0.62), widthPx + 24));
            if (e.key === 'ArrowRight') onResizeWidth(Math.max(MIN_WIDTH, widthPx - 24));
          }}
          className="drawer-resize-handle hidden w-1.5 shrink-0 bg-[#f8fafc] transition-colors hover:bg-[#eff6ff] lg:block"
        />
      )}

      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-white">
        {/* Top drawer chrome: single-row scrollable tablist + fullscreen + collapse */}
        <div className="flex shrink-0 items-center justify-between gap-1 border-b border-[#e2e8f0] bg-white pr-1.5">
          <div
            role="tablist"
            aria-label={s.drawer.tabsAriaLabel}
            className="cad-tablist min-w-0 flex-1"
          >
            {tabs.map((tab, idx) => {
              const Icon = tab.icon;
              const selected = tab.id === activeTab;
              return (
                <button
                  key={tab.id}
                  ref={(el) => {
                    tabRefs.current[tab.id] = el;
                  }}
                  id={`drawer-tab-${tab.id}`}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => onSelectTab(tab.id)}
                  onKeyDown={(e) => handleTabKeyDown(e, idx)}
                  className={`cad-tab inline-flex items-center gap-1 px-2 py-2.5 text-[11px] font-medium transition-colors cursor-pointer ${
                    selected ? 'text-[#2563eb]' : 'text-[#64748b] hover:text-[#0f172a]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{tab.label}</span>
                  {tab.badge !== undefined && tab.badge > 0 && (
                    <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[#dc2626] px-1 text-[10px] font-semibold text-white tabular-nums">
                      {tab.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="flex shrink-0 items-center gap-0.5 border-l border-[#e2e8f0] pl-1">
            <button
              type="button"
              onClick={onToggleFullscreen}
              title={fullscreen ? s.drawer.exitFullscreen : s.drawer.expandFullscreen}
              aria-label={fullscreen ? s.drawer.exitFullscreen : s.drawer.expandFullscreen}
              className="rounded-md p-1.5 text-[#64748b] transition-colors hover:bg-[#f1f5f9] hover:text-[#0f172a] cursor-pointer"
            >
              {fullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            </button>
            <button
              type="button"
              onClick={onClose}
              title={s.drawer.collapse}
              aria-label={s.drawer.collapse}
              className="rounded-md p-1.5 text-[#64748b] transition-colors hover:bg-[#f1f5f9] hover:text-[#0f172a] cursor-pointer"
            >
              <PanelRightClose className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Tab panels */}
        <div className="relative min-h-0 flex-1 overflow-hidden">
          {tabs.map((tab) => {
            const selected = tab.id === activeTab;
            return (
              <div
                key={tab.id}
                role="tabpanel"
                aria-labelledby={`drawer-tab-${tab.id}`}
                hidden={!selected}
                className="cad-scroll h-full w-full"
              >
                <div className={fullscreen ? 'mx-auto max-w-5xl p-4' : 'p-3'}>
                  {children[tab.id]}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </aside>
  );
}
