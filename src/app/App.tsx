import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import {
  RightInspectorDrawer,
  type DrawerTabId,
} from '@/components/layout/RightInspectorDrawer';
import { TopBar } from '@/components/layout/TopBar';
import { ViewportCanvas } from '@/components/viewport/ViewportCanvas';
import type { ViewportVisibilityFlags } from '@/components/viewport/FloatingViewportControls';
import type { RenderQualityPreset } from '@/components/viewport/scene-look/studioEnvironment';
import type {
  ViewportController,
  ViewportInteractionTool,
  ViewportToolMotionState,
} from '@/components/viewport/ViewportController';
import {
  DEFAULT_TURRET_SLOTS,
  ISO_MATERIALS,
  LATHE_EXERCISES,
  MACHINE_PRESETS,
  resolveHolderById,
  resolveInsertById,
  resolveSpecialToolById,
} from '@/data';
import type { CylinderStockSpec } from '@/data/schemas/stock.schema';
import type { Diagnostic } from '@/engine/gcode-parser';
import type { LatheTurretSide, XProgrammingMode } from '@/engine/kinematics/frames';
import type { TailstockMode } from '@/engine/kinematics/latheRigDimensions';
import type { LatheProfilePayload } from '@/engine/material-removal/contracts';
import type { ManufacturingAnalytics } from '@/engine/simulation-controller';
import { MeasureCaliperDialog } from '@/features/analytics/MeasureCaliperDialog';
import { TelemetryPanel } from '@/features/analytics/TelemetryPanel';
import { ValidationPanel } from '@/features/analytics/ValidationPanel';
import { GcodeEditorPanel } from '@/features/cnc-editor/GcodeEditorPanel';
import { EquationDictionaryPanel } from '@/features/equation-dictionary/EquationDictionaryPanel';
import { MachineSelectorModal } from '@/features/machine-selector/MachineSelectorModal';
import { StockSetupDialog } from '@/features/stock-setup/StockSetupDialog';
import { ToolLibraryDialog } from '@/features/tool-library/ToolLibraryDialog';
import { useStrings } from '@/i18n';
import type { CompiledPlanSummary, WorkerRequest, WorkerResponse } from '@/workers/protocol';
import { loadWorkspaceState, saveWorkspaceState } from './persistence';
import { transientBridge } from './transientStore';

const DRAWER_WIDTH_KEY = 'cnc-sim-drawer-width';

function getInitialDrawerWidth(): number {
  if (typeof window === 'undefined') return 440;
  try {
    const raw = window.localStorage.getItem(DRAWER_WIDTH_KEY);
    if (raw) {
      const parsed = Number(raw);
      if (Number.isFinite(parsed) && parsed >= 280 && parsed <= 900) return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return 440;
}

export function App() {
  const s = useStrings();
  const baseLathe = useMemo(() => MACHINE_PRESETS.find((m) => m.id === 'lathe-cnc-2x')!, []);

  const [turretSide, setTurretSide] = useState<LatheTurretSide>(baseLathe.turretSide ?? 'rear');
  const [xProgrammingMode, setXProgrammingMode] = useState<XProgrammingMode>(baseLathe.xProgrammingMode ?? 'diameter');
  const [stock, setStock] = useState<CylinderStockSpec>(LATHE_EXERCISES[0].stock);
  const [gcode, setGcode] = useState<string>(LATHE_EXERCISES[0].gcode);
  const [turretSlots] = useState(DEFAULT_TURRET_SLOTS);
  const [axisFrame, setAxisFrame] = useState<'WCS' | 'MCS'>('WCS');

  const machine = useMemo(
    () => ({ ...baseLathe, turretSide, xProgrammingMode }),
    [baseLathe, turretSide, xProgrammingMode],
  );
  const material = useMemo(
    () => ISO_MATERIALS.find((m) => m.id === stock.materialId) ?? ISO_MATERIALS[0],
    [stock.materialId],
  );

  // Simulation Worker & direct imperative ViewportController handle
  const workerRef = useRef<Worker | null>(null);
  const viewportCtrlRef = useRef<ViewportController | null>(null);
  const reqIdRef = useRef(0);
  const latestAnalyticsRef = useRef<ManufacturingAnalytics | null>(null);
  const simTimeRef = useRef(0);
  const isPlayingRef = useRef(false);
  const inFlightAdvanceRef = useRef(false);
  const lastUiSyncRef = useRef(0);
  const stockRef = useRef(stock);
  const summaryRef = useRef<CompiledPlanSummary | null>(null);

  const [summary, setSummary] = useState<CompiledPlanSummary | null>(null);
  const [analytics, setAnalytics] = useState<ManufacturingAnalytics | null>(null);
  const [workpiece, setWorkpiece] = useState<LatheProfilePayload | null>(null);
  const [workerError, setWorkerError] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);

  stockRef.current = stock;
  summaryRef.current = summary;
  isPlayingRef.current = isPlaying;

  // Layout & Drawer state (VirtLabs-inspired viewport-first shell)
  const [drawerOpen, setDrawerOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true,
  );
  const [drawerFullscreen, setDrawerFullscreen] = useState(false);
  const [drawerWidthPx, setDrawerWidthPx] = useState<number>(getInitialDrawerWidth);
  const [drawerTab, setDrawerTab] = useState<DrawerTabId>('sequence');
  const [focusedFormulaId, setFocusedFormulaId] = useState<string | null>(null);

  const [interactionTool, setInteractionTool] = useState<ViewportInteractionTool>('orbit');
  const [quality, setQuality] = useState<RenderQualityPreset>('balanced');
  const [sectionEnabled, setSectionEnabled] = useState(false);
  const [tailstockMode, setTailstockMode] = useState<TailstockMode>('auto');
  const [autoCamera, setAutoCamera] = useState(false);
  const [fitSignal, setFitSignal] = useState(0);
  const [visibility, setVisibility] = useState<ViewportVisibilityFlags>({
    stock: true,
    toolpaths: true,
    materialRemoval: true,
    machine: true,
    cabinet: true,
    doorOpen: true,
    collisions: true,
    chips: true,
  });

  // Native <dialog> modals
  const [setupOpen, setSetupOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [measureOpen, setMeasureOpen] = useState(false);
  const [machineModalOpen, setMachineModalOpen] = useState(false);

  const analyticsToToolState = useCallback(
    (a: ManufacturingAnalytics | null, st: CylinderStockSpec): ViewportToolMotionState => ({
      xRadMm: a?.currentXRadMm ?? st.diameter / 2 + 12,
      zMm: a?.currentZMm ?? st.endAllowance + 20,
      station: a?.activeStation ?? 1,
      rpm: a?.rpm ?? 0,
      spindleOn: a?.spindleDir !== 'off' && (a?.rpm ?? 0) > 0,
      coolantOn: a?.coolantOn ?? false,
      isCutting: a?.isCutting ?? false,
      instantMrrCm3Min: a?.instantMrrCm3Min ?? 0,
      feedMmRev: a?.feedMmRev ?? 0,
      depthOfCutMm: a?.depthOfCutMm ?? 0,
      vcMMin: a?.vcMMin ?? 0,
      activeToolRole: a?.activeToolRole,
    }),
    [],
  );

  const postToWorker = useCallback((msg: WorkerRequest) => {
    workerRef.current?.postMessage(msg);
  }, []);

  const compileCurrent = useCallback(
    (nextGcode = gcode, nextMachine = machine, nextStock = stock, nextMaterial = material) => {
      isPlayingRef.current = false;
      setIsPlaying(false);
      setWorkerError(null);
      inFlightAdvanceRef.current = false;
      simTimeRef.current = 0;
      reqIdRef.current += 1;
      postToWorker({
        type: 'COMPILE',
        requestId: reqIdRef.current,
        payload: {
          gcode: nextGcode,
          machine: nextMachine,
          stock: nextStock,
          material: nextMaterial,
          turretSlots,
        },
      });
    },
    [gcode, machine, stock, material, turretSlots, postToWorker],
  );

  // Mount Web Worker once and hydrate IndexedDB if available
  useEffect(() => {
    const worker = new Worker(new URL('../workers/simulation.worker.ts', import.meta.url), {
      type: 'module',
    });
    workerRef.current = worker;

    worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const msg = event.data;
      if (msg.type === 'COMPILED') {
        inFlightAdvanceRef.current = false;
        simTimeRef.current = 0;
        latestAnalyticsRef.current = msg.analytics;
        summaryRef.current = msg.summary;
        transientBridge.push(msg.workpiece, msg.analytics, true);
        viewportCtrlRef.current?.setWorkpiecePayload(msg.workpiece);
        viewportCtrlRef.current?.setToolState(analyticsToToolState(msg.analytics, stockRef.current));
        setSummary(msg.summary);
        setAnalytics(msg.analytics);
        setWorkpiece(msg.workpiece);
      } else if (msg.type === 'STATE') {
        inFlightAdvanceRef.current = false;
        latestAnalyticsRef.current = msg.analytics;
        transientBridge.push(msg.workpiece, msg.analytics, !msg.continuous);

        // Zero-React-thrash direct imperative update straight to Three.js (30–60 Hz)
        viewportCtrlRef.current?.setWorkpiecePayload(msg.workpiece);
        viewportCtrlRef.current?.setToolState(analyticsToToolState(msg.analytics, stockRef.current));

        if (msg.continuous && isPlayingRef.current) {
          const now = performance.now();
          if (now - lastUiSyncRef.current >= 75) {
            lastUiSyncRef.current = now;
            setAnalytics(msg.analytics);
          }
          if (!msg.moved) {
            isPlayingRef.current = false;
            setIsPlaying(false);
            setAnalytics(msg.analytics);
            setWorkpiece(msg.workpiece);
          }
        } else {
          simTimeRef.current = msg.analytics.cycleTimeSec;
          setAnalytics(msg.analytics);
          setWorkpiece(msg.workpiece);
        }
      } else if (msg.type === 'ERROR') {
        inFlightAdvanceRef.current = false;
        setWorkerError(msg.message);
        isPlayingRef.current = false;
        setIsPlaying(false);
      }
    };

    void (async () => {
      const saved = await loadWorkspaceState();
      const initialGcode = saved?.gcode ?? LATHE_EXERCISES[0].gcode;
      const initialStock = saved?.stock ?? LATHE_EXERCISES[0].stock;
      const initialSide = saved?.turretSide ?? 'rear';
      const initialXMode = saved?.xProgrammingMode ?? 'diameter';
      const initialMat = ISO_MATERIALS.find((m) => m.id === initialStock.materialId) ?? ISO_MATERIALS[0];
      const initialMachine = { ...baseLathe, turretSide: initialSide, xProgrammingMode: initialXMode };

      if (saved) {
        setGcode(initialGcode);
        setStock(initialStock);
        setTurretSide(initialSide);
        setXProgrammingMode(initialXMode);
      }

      reqIdRef.current += 1;
      worker.postMessage({
        type: 'COMPILE',
        requestId: reqIdRef.current,
        payload: {
          gcode: initialGcode,
          machine: initialMachine,
          stock: initialStock,
          material: initialMat,
          turretSlots: DEFAULT_TURRET_SLOTS,
        },
      } satisfies WorkerRequest);
    })();

    return () => {
      worker.terminate();
      workerRef.current = null;
    };
  }, [baseLathe, analyticsToToolState]);

  // Persist workspace to IndexedDB (debounced)
  useEffect(() => {
    const t = window.setTimeout(() => {
      void saveWorkspaceState({
        gcode,
        stock,
        turretSlots,
        turretSide,
        xProgrammingMode,
        updatedAt: Date.now(),
      });
    }, 600);
    return () => window.clearTimeout(t);
  }, [gcode, stock, turretSlots, turretSide, xProgrammingMode]);

  // Persist drawer width preference
  useEffect(() => {
    try {
      window.localStorage.setItem(DRAWER_WIDTH_KEY, String(Math.round(drawerWidthPx)));
    } catch {
      // ignore storage errors
    }
  }, [drawerWidthPx]);

  // True continuous real-time rAF clock feeding ADVANCE_TIME to Web Worker (30–60 Hz progressive removal)
  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    let lastTs = performance.now();

    const totalDur = summaryRef.current?.totalDurationSec ?? 0;
    if (totalDur > 0 && simTimeRef.current >= totalDur - 0.01) {
      simTimeRef.current = 0;
      inFlightAdvanceRef.current = true;
      reqIdRef.current += 1;
      postToWorker({ type: 'RESET', requestId: reqIdRef.current });
    }

    const loop = (now: number) => {
      rafId = requestAnimationFrame(loop);
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;

      const maxDur = summaryRef.current?.totalDurationSec ?? 0;
      if (maxDur <= 0) return;

      simTimeRef.current = Math.min(maxDur, simTimeRef.current + dt * speed);

      if (!inFlightAdvanceRef.current) {
        inFlightAdvanceRef.current = true;
        reqIdRef.current += 1;
        postToWorker({
          type: 'ADVANCE_TIME',
          requestId: reqIdRef.current,
          timeSec: simTimeRef.current,
        });
      }
    };

    rafId = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(rafId);
      if (transientBridge.latestAnalytics) {
        setAnalytics(transientBridge.latestAnalytics);
      }
      if (transientBridge.latestWorkpiece) {
        setWorkpiece(transientBridge.latestWorkpiece);
      }
    };
  }, [isPlaying, speed, postToWorker]);

  const handleSelectExercise = (exerciseId: string) => {
    const ex = LATHE_EXERCISES.find((e) => e.id === exerciseId);
    if (!ex) return;
    const mat = ISO_MATERIALS.find((m) => m.id === ex.stock.materialId) ?? ISO_MATERIALS[0];
    setGcode(ex.gcode);
    setStock(ex.stock);
    compileCurrent(ex.gcode, machine, ex.stock, mat);
  };

  const handleApplySetup = (next: {
    stock: CylinderStockSpec;
    turretSide: LatheTurretSide;
    xProgrammingMode: XProgrammingMode;
  }) => {
    const mat = ISO_MATERIALS.find((m) => m.id === next.stock.materialId) ?? ISO_MATERIALS[0];
    const nextMachine = { ...baseLathe, turretSide: next.turretSide, xProgrammingMode: next.xProgrammingMode };
    setStock(next.stock);
    setTurretSide(next.turretSide);
    setXProgrammingMode(next.xProgrammingMode);
    compileCurrent(gcode, nextMachine, next.stock, mat);
  };

  const handleExplainFormula = (formulaId: string) => {
    setFocusedFormulaId(formulaId);
    setDrawerOpen(true);
    setDrawerTab('equations');
  };

  const handleStepForward = () => {
    isPlayingRef.current = false;
    setIsPlaying(false);
    inFlightAdvanceRef.current = false;
    reqIdRef.current += 1;
    postToWorker({ type: 'STEP_FORWARD', requestId: reqIdRef.current });
  };

  const handleStepBack = () => {
    isPlayingRef.current = false;
    setIsPlaying(false);
    inFlightAdvanceRef.current = false;
    reqIdRef.current += 1;
    postToWorker({ type: 'STEP_BACKWARD', requestId: reqIdRef.current });
  };

  const handleReset = () => {
    isPlayingRef.current = false;
    setIsPlaying(false);
    inFlightAdvanceRef.current = false;
    simTimeRef.current = 0;
    reqIdRef.current += 1;
    postToWorker({ type: 'RESET', requestId: reqIdRef.current });
  };

  const handleSeekSegment = (idx: number) => {
    isPlayingRef.current = false;
    setIsPlaying(false);
    inFlightAdvanceRef.current = false;
    reqIdRef.current += 1;
    postToWorker({ type: 'SEEK_SEGMENT', requestId: reqIdRef.current, segmentIndex: idx });
  };

  const handleSeekTime = (timeSec: number) => {
    isPlayingRef.current = false;
    setIsPlaying(false);
    inFlightAdvanceRef.current = false;
    simTimeRef.current = timeSec;
    reqIdRef.current += 1;
    postToWorker({ type: 'SEEK_TIME', requestId: reqIdRef.current, timeSec });
  };

  const handleToggleVisibility = useCallback((key: keyof ViewportVisibilityFlags) => {
    setVisibility((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  const activeToolSlot = turretSlots.find((sl) => sl.station === (analytics?.activeStation ?? 1)) ?? turretSlots[0];
  const activeToolMeta = useMemo(() => {
    if (activeToolSlot.kind === 'iso-assembly') {
      const ins = resolveInsertById(activeToolSlot.insertId);
      const hld = resolveHolderById(activeToolSlot.holderId);
      return {
        title: `T${String(activeToolSlot.station).padStart(2, '0')} · ${ins?.isoCode ?? activeToolSlot.label}`,
        subtitle: `${hld?.isoCode ?? ''} · RE ${ins?.RE ?? 0} mm · KAPR ${hld?.KAPR ?? 95}°`,
      };
    }
    const spc = resolveSpecialToolById(activeToolSlot.specialToolId);
    return {
      title: `T${String(activeToolSlot.station).padStart(2, '0')} · ${spc?.name ?? activeToolSlot.label}`,
      subtitle: spc?.isoLabel ?? activeToolSlot.role,
    };
  }, [activeToolSlot]);

  const activeToolState = useMemo<ViewportToolMotionState>(
    () => analyticsToToolState(analytics, stock),
    [analytics, stock, analyticsToToolState],
  );

  const diagnostics: readonly Diagnostic[] = summary?.diagnostics ?? [];
  const totalTime = Math.max(0.01, summary?.totalDurationSec ?? 0.01);
  const currentTime = analytics?.cycleTimeSec ?? 0;
  const wcsOffsetZ = 160;
  const issueCount =
    diagnostics.filter((d) => d.severity === 'error').length + (analytics?.collisionCount ?? 0);

  return (
    <div className="flex h-[100dvh] w-full flex-col overflow-hidden bg-[#f4f6f9] text-[#0f172a]">
      {/* 1. Uncluttered 50px TopBar */}
      <TopBar
        machineLabel={`${machine.shortCode} / G54`}
        quality={quality}
        drawerOpen={drawerOpen}
        issueCount={issueCount}
        onOpenMachineSelector={() => setMachineModalOpen(true)}
        onOpenSetup={() => setSetupOpen(true)}
        onOpenTools={() => setToolsOpen(true)}
        onOpenMeasure={() => setMeasureOpen(true)}
        onChangeQuality={setQuality}
        onToggleDrawer={() => {
          if (drawerOpen && drawerFullscreen) {
            setDrawerFullscreen(false);
          }
          setDrawerOpen((v) => !v);
        }}
      />

      {/* 2. Main row: dominant 3D Viewport + collapsible/resizable/fullscreen Right Drawer */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <main className="relative min-h-0 min-w-0 flex-1 overflow-hidden bg-[#f4f6f9]">
          <ViewportCanvas
            machine={machine}
            stock={stock}
            material={material}
            turretSlots={turretSlots}
            payload={workpiece}
            segments={summary?.segments ?? []}
            collisions={analytics?.collisions ?? []}
            activeToolState={activeToolState}
            isPlaying={isPlaying}
            quality={quality}
            interactionTool={interactionTool}
            sectionEnabled={sectionEnabled}
            autoCamera={autoCamera}
            tailstockMode={tailstockMode}
            axisFrame={axisFrame}
            wcsOffsetZ={wcsOffsetZ}
            activeToolTitle={activeToolMeta.title}
            visibility={visibility}
            onChangeTool={setInteractionTool}
            onFit={() => setFitSignal((n) => n + 1)}
            onToggleSection={() => setSectionEnabled((v) => !v)}
            onToggleVisibility={handleToggleVisibility}
            onChangeTailstockMode={setTailstockMode}
            onToggleAxisFrame={() => setAxisFrame((f) => (f === 'WCS' ? 'MCS' : 'WCS'))}
            onControllerReady={(ctrl) => {
              viewportCtrlRef.current = ctrl;
            }}
            fitSignal={fitSignal}
          />

          {workerError && (
            <div className="absolute top-14 left-1/2 z-10 -translate-x-1/2 rounded-lg border border-[#fecaca] bg-[#fef2f2] px-3 py-1.5 text-xs font-medium text-[#991b1b] shadow-sm">
              {workerError}
            </div>
          )}
        </main>

        <RightInspectorDrawer
          open={drawerOpen}
          fullscreen={drawerFullscreen}
          widthPx={drawerWidthPx}
          activeTab={drawerTab}
          issueCount={issueCount}
          onSelectTab={setDrawerTab}
          onResizeWidth={setDrawerWidthPx}
          onToggleFullscreen={() => setDrawerFullscreen((v) => !v)}
          onClose={() => {
            setDrawerFullscreen(false);
            setDrawerOpen(false);
          }}
        >
          {{
            sequence: (
              <div className="space-y-2.5">
                {(summary?.operations ?? []).length === 0 ? (
                  <p className="text-[11px] text-[#64748b]">{s.panels.sequence.empty}</p>
                ) : (
                  <div className="space-y-1.5">
                    {summary?.operations.map((op) => {
                      const active = analytics?.activeOperationLabel === op.label;
                      return (
                        <button
                          key={`${op.index}-${op.label}`}
                          type="button"
                          onClick={() => handleSeekTime(op.endTimeSec)}
                          className={`flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left text-[11px] transition-colors cursor-pointer ${
                            active
                              ? 'border-[#93c5fd] bg-[#eff6ff] text-[#1e3a8a]'
                              : 'border-[#e2e8f0] bg-[#f8fafc] text-[#334155] hover:bg-white'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="truncate font-semibold">{op.label}</div>
                            <div className="text-[10px] text-[#64748b] tabular-nums">
                              {op.startTimeSec.toFixed(1)}s → {op.endTimeSec.toFixed(1)}s
                            </div>
                          </div>
                          <span className="shrink-0 rounded bg-white px-1.5 py-0.5 text-[10px] font-semibold text-[#475569] ring-1 ring-[#e2e8f0]">
                            T{String(op.station).padStart(2, '0')}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => setDrawerTab('gcode')}
                  className="mt-1 w-full rounded-lg border border-dashed border-[#cbd5e1] py-2 text-[11px] font-medium text-[#475569] transition-colors hover:border-[#2563eb] hover:text-[#1d4ed8] cursor-pointer"
                >
                  {s.panels.sequence.openEditorButton}
                </button>
              </div>
            ),
            gcode: (
              <GcodeEditorPanel
                gcode={gcode}
                onChange={setGcode}
                onCompile={() => compileCurrent()}
                onSelectExercise={handleSelectExercise}
                activeLine={analytics?.activeLine ?? 1}
                diagnostics={diagnostics}
              />
            ),
            project: (
              <div className="space-y-4 text-xs">
                <div className="rounded-lg border border-[#e2e8f0] bg-[#f8fafc] p-3">
                  <div className="text-[10px] font-semibold tracking-wider text-[#64748b] uppercase">
                    {s.panels.project.setupSummaryTitle}
                  </div>
                  <div className="mt-2 space-y-1.5 text-[11px] text-[#334155]">
                    <div className="flex justify-between gap-2">
                      <span>{s.panels.project.machineLabel}:</span>
                      <span className="font-semibold">{machine.shortCode}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span>{s.panels.project.materialLabel}:</span>
                      <span className="truncate font-semibold">
                        ISO {material.isoGroup} · {material.name}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span>{s.panels.project.stockLabel}:</span>
                      <span className="font-semibold tabular-nums">
                        Ø{stock.diameter} × {stock.length} / {stock.clampedLength} mm
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span>{s.panels.project.turretLabel}:</span>
                      <span className="font-semibold">
                        {turretSide === 'front' ? s.leftPanel.frontShort : s.leftPanel.rearShort} ·{' '}
                        {xProgrammingMode === 'diameter' ? s.leftPanel.diameterMode : s.leftPanel.radiusMode}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSetupOpen(true)}
                    className="mt-3 w-full rounded-md border border-[#cbd5e1] bg-white py-1.5 text-[11px] font-medium text-[#0f172a] transition-colors hover:bg-[#eff6ff] hover:text-[#1d4ed8] cursor-pointer"
                  >
                    {s.panels.project.editSetupButton}
                  </button>
                </div>

                {/* Quick exercise cards */}
                <div>
                  <div className="mb-2 text-[10px] font-semibold tracking-wider text-[#64748b] uppercase">
                    {s.panels.project.exercisesTitle}
                  </div>
                  <div className="space-y-1.5">
                    {LATHE_EXERCISES.map((ex) => (
                      <button
                        key={ex.id}
                        type="button"
                        onClick={() => handleSelectExercise(ex.id)}
                        className="w-full rounded-lg border border-[#e2e8f0] bg-white p-2.5 text-left transition-colors hover:border-[#93c5fd] hover:bg-[#eff6ff] cursor-pointer"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-[11px] font-semibold text-[#0f172a]">{ex.title}</span>
                          <span className="shrink-0 rounded bg-[#f1f5f9] px-1.5 py-0.5 text-[9px] font-medium text-[#475569]">
                            {ex.difficulty}
                          </span>
                        </div>
                        <p className="mt-0.5 line-clamp-2 text-[10px] text-[#64748b]">{ex.summary}</p>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ),
            telemetry: (
              <TelemetryPanel analytics={analytics} onExplainFormula={handleExplainFormula} />
            ),
            equations: (
              <EquationDictionaryPanel
                analytics={analytics}
                focusedFormulaId={focusedFormulaId}
              />
            ),
            validation: (
              <ValidationPanel
                diagnostics={diagnostics}
                analytics={analytics}
                onJumpToSegment={handleSeekSegment}
              />
            ),
          }}
        </RightInspectorDrawer>
      </div>

      {/* 3. Always-visible 56px Bottom Playback Timeline */}
      <footer className="flex h-[var(--timeline-h)] w-full shrink-0 items-center gap-3 border-t border-[#e2e8f0] bg-white px-4">
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={handleReset}
            className="rounded-md p-1.5 text-[#475569] transition-colors hover:bg-[#f1f5f9] hover:text-[#0f172a] cursor-pointer"
            title={s.timeline.reset}
            aria-label={s.timeline.reset}
          >
            <RotateCcw className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={handleStepBack}
            className="rounded-md p-1.5 text-[#475569] transition-colors hover:bg-[#f1f5f9] hover:text-[#0f172a] cursor-pointer"
            title={s.timeline.stepBack}
            aria-label={s.timeline.stepBack}
          >
            <SkipBack className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setIsPlaying((p) => !p)}
            className="flex h-8 w-8 items-center justify-center rounded-full bg-[#2563eb] text-white shadow-xs transition-colors hover:bg-[#1d4ed8] cursor-pointer"
            title={isPlaying ? s.timeline.pause : s.timeline.play}
            aria-label={isPlaying ? s.timeline.pause : s.timeline.play}
          >
            {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="ml-0.5 h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={handleStepForward}
            className="rounded-md p-1.5 text-[#475569] transition-colors hover:bg-[#f1f5f9] hover:text-[#0f172a] cursor-pointer"
            title={s.timeline.stepForward}
            aria-label={s.timeline.stepForward}
          >
            <SkipForward className="h-4 w-4" />
          </button>
        </div>

        <span className="shrink-0 font-mono-code text-[11px] font-medium text-[#334155] tabular-nums">
          {currentTime.toFixed(1)}s / {totalTime.toFixed(1)}s
        </span>

        {/* Segmented operation timeline bar */}
        <div className="relative flex h-6 min-w-0 flex-1 items-center gap-0.5 overflow-hidden rounded-md bg-[#f1f5f9] px-0.5">
          {(summary?.operations ?? []).map((op) => {
            const leftPct = (op.startTimeSec / totalTime) * 100;
            const widthPct = Math.max(2, ((op.endTimeSec - op.startTimeSec) / totalTime) * 100);
            const active = currentTime >= op.startTimeSec && currentTime <= op.endTimeSec;
            return (
              <div
                key={`${op.index}-bar`}
                className={`absolute top-1 bottom-1 rounded-sm transition-colors ${
                  active ? 'bg-[#2563eb]' : 'bg-[#cbd5e1]'
                }`}
                style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                title={`${op.label} (${op.startTimeSec.toFixed(1)}–${op.endTimeSec.toFixed(1)} s)`}
              />
            );
          })}
          <input
            type="range"
            min={0}
            max={totalTime}
            step={0.01}
            value={currentTime}
            onChange={(e) => handleSeekTime(Number(e.target.value))}
            aria-label={s.timeline.scrubLabel}
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          />
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <label className="sr-only" htmlFor="playback-speed-select">
            {s.timeline.speedLabel}
          </label>
          <select
            id="playback-speed-select"
            value={speed}
            onChange={(e) => setSpeed(Number(e.target.value))}
            className="cursor-pointer rounded-md border border-[#e2e8f0] bg-[#f8fafc] px-2 py-1 text-[11px] font-medium text-[#334155] tabular-nums"
          >
            <option value={0.25}>0.25×</option>
            <option value={0.5}>0.5×</option>
            <option value={1}>1×</option>
            <option value={2}>2×</option>
            <option value={5}>5×</option>
            <option value={10}>10×</option>
          </select>

          <label className="hidden cursor-pointer items-center gap-1.5 text-[11px] font-medium text-[#475569] sm:flex">
            <input
              type="checkbox"
              checked={autoCamera}
              onChange={(e) => setAutoCamera(e.target.checked)}
              className="accent-[#2563eb]"
            />
            {s.timeline.autoCamera}
          </label>
        </div>
      </footer>

      {/* Native <dialog> Modals */}
      <StockSetupDialog
        open={setupOpen}
        stock={stock}
        turretSide={turretSide}
        xProgrammingMode={xProgrammingMode}
        onApply={handleApplySetup}
        onClose={() => setSetupOpen(false)}
      />
      <ToolLibraryDialog
        open={toolsOpen}
        turretSlots={turretSlots}
        onClose={() => setToolsOpen(false)}
      />
      <MeasureCaliperDialog
        open={measureOpen}
        payload={transientBridge.latestWorkpiece ?? workpiece}
        onClose={() => setMeasureOpen(false)}
      />
      <MachineSelectorModal
        open={machineModalOpen}
        activeMachineId={machine.id}
        onClose={() => setMachineModalOpen(false)}
      />
    </div>
  );
}
