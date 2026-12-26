import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Box,
  Cpu,
  Hand,
  Layers,
  Maximize2,
  MousePointer2,
  Orbit,
  Pause,
  Play,
  RotateCcw,
  Ruler,
  Scissors,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Spline,
  Wrench,
} from 'lucide-react';
import { ViewportCanvas } from '@/components/viewport/ViewportCanvas';
import type { RenderQualityPreset } from '@/components/viewport/scene-look/studioEnvironment';
import type { ViewportInteractionTool } from '@/components/viewport/ViewportController';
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
import { es } from '@/i18n';
import type { CompiledPlanSummary, WorkerRequest, WorkerResponse } from '@/workers/protocol';
import { loadWorkspaceState, saveWorkspaceState } from './persistence';

type LeftTab = 'project' | 'gcode' | 'sequence';
type RightTab = 'telemetry' | 'equations' | 'validation';

export function App() {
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

  // Simulation Worker state
  const workerRef = useRef<Worker | null>(null);
  const reqIdRef = useRef(0);
  const [summary, setSummary] = useState<CompiledPlanSummary | null>(null);
  const [analytics, setAnalytics] = useState<ManufacturingAnalytics | null>(null);
  const [workpiece, setWorkpiece] = useState<LatheProfilePayload | null>(null);
  const [workerError, setWorkerError] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);

  // Layout & UI state
  const [leftTab, setLeftTab] = useState<LeftTab>('sequence');
  const [rightTab, setRightTab] = useState<RightTab>('telemetry');
  const [focusedFormulaId, setFocusedFormulaId] = useState<string | null>(null);
  const [interactionTool, setInteractionTool] = useState<ViewportInteractionTool>('orbit');
  const [quality, setQuality] = useState<RenderQualityPreset>('balanced');
  const [sectionEnabled, setSectionEnabled] = useState(false);
  const [autoCamera, setAutoCamera] = useState(false);
  const [fitSignal, setFitSignal] = useState(0);
  const [visibility, setVisibility] = useState({
    stock: true,
    toolpaths: true,
    materialRemoval: true,
    machine: true,
    collisions: true,
  });

  // Native <dialog> modals
  const [setupOpen, setSetupOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [measureOpen, setMeasureOpen] = useState(false);
  const [machineModalOpen, setMachineModalOpen] = useState(false);

  const postToWorker = useCallback((msg: WorkerRequest) => {
    workerRef.current?.postMessage(msg);
  }, []);

  const compileCurrent = useCallback(
    (nextGcode = gcode, nextMachine = machine, nextStock = stock, nextMaterial = material) => {
      setIsPlaying(false);
      setWorkerError(null);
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
        setSummary(msg.summary);
        setAnalytics(msg.analytics);
        setWorkpiece(msg.workpiece);
      } else if (msg.type === 'STATE') {
        setAnalytics(msg.analytics);
        setWorkpiece(msg.workpiece);
        if (!msg.moved) {
          setIsPlaying(false);
        }
      } else if (msg.type === 'ERROR') {
        setWorkerError(msg.message);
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
  }, [baseLathe]);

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

  // Playback timer advancing segments smoothly via Worker
  useEffect(() => {
    if (!isPlaying) return;
    const intervalMs = Math.max(45, Math.round(240 / speed));
    const timer = window.setInterval(() => {
      reqIdRef.current += 1;
      postToWorker({ type: 'STEP_FORWARD', requestId: reqIdRef.current });
    }, intervalMs);
    return () => window.clearInterval(timer);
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
    setRightTab('equations');
  };

  const handleStepForward = () => {
    setIsPlaying(false);
    reqIdRef.current += 1;
    postToWorker({ type: 'STEP_FORWARD', requestId: reqIdRef.current });
  };

  const handleStepBack = () => {
    setIsPlaying(false);
    reqIdRef.current += 1;
    postToWorker({ type: 'STEP_BACKWARD', requestId: reqIdRef.current });
  };

  const handleReset = () => {
    setIsPlaying(false);
    reqIdRef.current += 1;
    postToWorker({ type: 'RESET', requestId: reqIdRef.current });
  };

  const handleSeekSegment = (idx: number) => {
    setIsPlaying(false);
    reqIdRef.current += 1;
    postToWorker({ type: 'SEEK_SEGMENT', requestId: reqIdRef.current, segmentIndex: idx });
  };

  const handleSeekTime = (timeSec: number) => {
    setIsPlaying(false);
    reqIdRef.current += 1;
    postToWorker({ type: 'SEEK_TIME', requestId: reqIdRef.current, timeSec });
  };

  const activeToolSlot = turretSlots.find((s) => s.station === (analytics?.activeStation ?? 1)) ?? turretSlots[0];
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

  const diagnostics: readonly Diagnostic[] = summary?.diagnostics ?? [];
  const totalTime = Math.max(0.01, summary?.totalDurationSec ?? 0.01);
  const currentTime = analytics?.cycleTimeSec ?? 0;

  // MCS vs WCS readout
  const wcsOffsetZ = 160;
  const xDisplayed =
    (analytics?.currentXRadMm ?? 45) * (machine.xProgrammingMode === 'diameter' ? 2 : 1);
  const zDisplayed =
    axisFrame === 'MCS' ? (analytics?.currentZMm ?? 40) + wcsOffsetZ : (analytics?.currentZMm ?? 40);

  const toolBtnClass = (active: boolean) =>
    `flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
      active
        ? 'bg-[#eff6ff] text-[#1d4ed8] ring-1 ring-[#93c5fd]'
        : 'text-[#475569] hover:bg-[#f1f5f9] hover:text-[#0f172a]'
    }`;

  return (
    <div
      className="grid h-[100dvh] w-full overflow-hidden bg-[#f4f6f9] text-[#0f172a]"
      style={{
        gridTemplateRows: '44px minmax(0, 1fr) 56px',
        gridTemplateColumns: '292px minmax(0, 1fr) 310px',
        gridTemplateAreas: `
          "topbar topbar topbar"
          "left viewport right"
          "timeline timeline timeline"
        `,
      }}
    >
      {/* 1. TOP TOOLBAR */}
      <header
        style={{ gridArea: 'topbar' }}
        className="flex items-center justify-between gap-2 border-b border-[#e2e8f0] bg-white px-3"
      >
        <div className="flex items-center gap-1 overflow-x-auto">
          <span className="mr-2 shrink-0 text-[13px] font-semibold tracking-tight text-[#0f172a]">
            {es.appName}
          </span>

          <div className="mx-1 h-5 w-px bg-[#e2e8f0]" />

          <button type="button" onClick={() => setInteractionTool('select')} className={toolBtnClass(interactionTool === 'select')} title={es.toolbar.select}>
            <MousePointer2 className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">{es.toolbar.select}</span>
          </button>
          <button type="button" onClick={() => setInteractionTool('orbit')} className={toolBtnClass(interactionTool === 'orbit')} title={es.toolbar.orbit}>
            <Orbit className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">{es.toolbar.orbit}</span>
          </button>
          <button type="button" onClick={() => setInteractionTool('pan')} className={toolBtnClass(interactionTool === 'pan')} title={es.toolbar.pan}>
            <Hand className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">{es.toolbar.pan}</span>
          </button>
          <button type="button" onClick={() => setFitSignal((n) => n + 1)} className={toolBtnClass(false)} title={es.toolbar.fit}>
            <Maximize2 className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">{es.toolbar.fit}</span>
          </button>

          <div className="mx-1 h-5 w-px bg-[#e2e8f0]" />

          <button type="button" onClick={() => setSectionEnabled((v) => !v)} className={toolBtnClass(sectionEnabled)}>
            <Scissors className="h-3.5 w-3.5" />
            {es.toolbar.section}
          </button>
          <button type="button" onClick={() => setMeasureOpen(true)} className={toolBtnClass(false)}>
            <Ruler className="h-3.5 w-3.5" />
            {es.toolbar.measure}
          </button>

          <div className="mx-1 h-5 w-px bg-[#e2e8f0]" />

          <button type="button" onClick={() => setVisibility((v) => ({ ...v, stock: !v.stock }))} className={toolBtnClass(visibility.stock)}>
            <Box className="h-3.5 w-3.5" />
            {es.toolbar.stock}
          </button>
          <button type="button" onClick={() => setVisibility((v) => ({ ...v, toolpaths: !v.toolpaths }))} className={toolBtnClass(visibility.toolpaths)}>
            <Spline className="h-3.5 w-3.5" />
            {es.toolbar.toolpaths}
          </button>
          <button type="button" onClick={() => setVisibility((v) => ({ ...v, materialRemoval: !v.materialRemoval }))} className={toolBtnClass(visibility.materialRemoval)}>
            <Layers className="h-3.5 w-3.5" />
            {es.toolbar.materialRemoval}
          </button>
          <button type="button" onClick={() => setVisibility((v) => ({ ...v, machine: !v.machine }))} className={toolBtnClass(visibility.machine)}>
            <Cpu className="h-3.5 w-3.5" />
            {es.toolbar.machine}
          </button>
          <button type="button" onClick={() => setVisibility((v) => ({ ...v, collisions: !v.collisions }))} className={toolBtnClass(visibility.collisions)}>
            <AlertTriangle className="h-3.5 w-3.5" />
            {es.toolbar.collisions}
          </button>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button type="button" onClick={() => setSetupOpen(true)} className={toolBtnClass(false)}>
            <SlidersHorizontal className="h-3.5 w-3.5" />
            {es.toolbar.setupButton}
          </button>
          <button type="button" onClick={() => setToolsOpen(true)} className={toolBtnClass(false)}>
            <Wrench className="h-3.5 w-3.5" />
            {es.toolbar.toolsButton}
          </button>

          <select
            aria-label="Calidad de renderizado"
            value={quality}
            onChange={(e) => setQuality(e.target.value as RenderQualityPreset)}
            className="rounded-md border border-[#cbd5e1] bg-white px-2 py-1 text-[11px] font-medium text-[#334155]"
          >
            <option value="performance">{es.toolbar.qualityPerformance}</option>
            <option value="balanced">{es.toolbar.qualityBalanced}</option>
            <option value="studio">{es.toolbar.qualityStudio}</option>
          </select>

          <button
            type="button"
            onClick={() => setMachineModalOpen(true)}
            className="rounded-md border border-[#cbd5e1] bg-[#f8fafc] px-2.5 py-1 text-[11px] font-semibold text-[#0f172a] hover:bg-[#eff6ff] cursor-pointer tabular-nums"
          >
            {machine.shortCode} / G54
          </button>
        </div>
      </header>

      {/* 2. LEFT PANEL: Tabs + Pinned MACHINE AXES + ACTIVE TOOL */}
      <aside
        style={{ gridArea: 'left' }}
        className="flex min-h-0 flex-col border-r border-[#e2e8f0] bg-white"
      >
        <div className="grid grid-cols-3 border-b border-[#e2e8f0] text-[11px] font-medium">
          {(
            [
              ['project', es.leftPanel.tabProject],
              ['gcode', es.leftPanel.tabGcode],
              ['sequence', es.leftPanel.tabSequence],
            ] as [LeftTab, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setLeftTab(id)}
              className={`border-b-2 py-2.5 transition-colors cursor-pointer ${
                leftTab === id
                  ? 'border-[#2563eb] text-[#1d4ed8]'
                  : 'border-transparent text-[#64748b] hover:text-[#0f172a]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="cad-scroll min-h-0 flex-1">
          {leftTab === 'gcode' && (
            <GcodeEditorPanel
              gcode={gcode}
              onChange={setGcode}
              onCompile={() => compileCurrent()}
              onSelectExercise={handleSelectExercise}
              activeLine={analytics?.activeLine ?? 1}
              diagnostics={diagnostics}
            />
          )}

          {leftTab === 'project' && (
            <div className="space-y-3 p-3 text-xs">
              <section className="space-y-1.5 border-b border-[#e2e8f0] pb-3">
                <h2 className="text-[11px] font-semibold text-[#475569]">Resumen de montaje</h2>
                <div className="text-[11px] text-[#334155]">
                  <div><strong>Máquina:</strong> {machine.name}</div>
                  <div><strong>Material:</strong> ISO {material.isoGroup} · {material.name}</div>
                  <div className="tabular-nums">
                    <strong>Bruto:</strong> Ø{stock.diameter} × {stock.length} mm (L4={stock.clampedLength} mm)
                  </div>
                  <div><strong>Torreta:</strong> {turretSide === 'rear' ? 'Trasera (rear)' : 'Delantera (front)'}</div>
                </div>
                <button
                  type="button"
                  onClick={() => setSetupOpen(true)}
                  className="mt-1 rounded-md border border-[#cbd5e1] bg-[#f8fafc] px-2.5 py-1 text-[11px] font-medium text-[#1d4ed8] hover:bg-[#eff6ff] cursor-pointer"
                >
                  Editar montaje y WCS
                </button>
              </section>

              <section className="space-y-1.5">
                <h2 className="text-[11px] font-semibold text-[#475569]">Ejercicios rápidos</h2>
                <ul className="space-y-1.5">
                  {LATHE_EXERCISES.map((ex) => (
                    <li key={ex.id}>
                      <button
                        type="button"
                        onClick={() => handleSelectExercise(ex.id)}
                        className="w-full rounded-md border border-[#e2e8f0] bg-[#f8fafc] px-2.5 py-2 text-left transition-colors hover:border-[#93c5fd] hover:bg-[#eff6ff] cursor-pointer"
                      >
                        <div className="font-semibold text-[#0f172a]">{ex.title}</div>
                        <div className="mt-0.5 text-[10px] text-[#64748b]">{ex.difficulty} · {ex.summary}</div>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            </div>
          )}

          {leftTab === 'sequence' && (
            <div className="space-y-1.5 p-3 text-xs">
              <div className="mb-2 flex items-center justify-between">
                <h2 className="text-[11px] font-semibold text-[#475569]">Secuencia de mecanizado</h2>
                <span className="text-[10px] text-[#64748b] tabular-nums">
                  {(summary?.operations.length ?? 0)} ops
                </span>
              </div>
              {summary?.operations.map((op) => {
                const isActive = op.index === (summary.segments[analytics?.currentSegmentIndex ?? -1]?.operationIndex ?? 0);
                return (
                  <button
                    key={op.index}
                    type="button"
                    onClick={() => handleSeekTime(op.startTimeSec)}
                    className={`flex w-full items-center justify-between rounded-md border px-2.5 py-2 text-left text-[11px] transition-colors cursor-pointer ${
                      isActive
                        ? 'border-[#93c5fd] bg-[#eff6ff] font-medium text-[#1d4ed8]'
                        : 'border-[#e2e8f0] bg-[#f8fafc] text-[#334155] hover:bg-[#f1f5f9]'
                    }`}
                  >
                    <span className="truncate">
                      {String(op.index + 1).padStart(2, '0')} · {op.label}
                    </span>
                    <span className="ml-2 shrink-0 text-[10px] text-[#64748b] tabular-nums">
                      T{String(op.station).padStart(2, '0')}
                    </span>
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => setLeftTab('gcode')}
                className="mt-2 w-full rounded-md border border-dashed border-[#cbd5e1] py-1.5 text-[11px] font-medium text-[#475569] hover:bg-[#f8fafc] cursor-pointer"
              >
                Abrir editor G-code
              </button>
            </div>
          )}
        </div>

        {/* Pinned MACHINE AXES (DRO) */}
        <section className="border-t border-[#e2e8f0] bg-[#f8fafc] px-3 py-2.5 text-xs">
          <div className="mb-1.5 flex items-center justify-between">
            <h3 className="text-[10px] font-semibold uppercase tracking-wide text-[#475569]">
              {es.leftPanel.machineAxes}
            </h3>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setAxisFrame((f) => (f === 'WCS' ? 'MCS' : 'WCS'))}
                className="rounded border border-[#cbd5e1] bg-white px-1.5 py-0.5 text-[10px] font-semibold text-[#1d4ed8] cursor-pointer"
              >
                {axisFrame}
              </button>
              <span className="text-[10px] font-medium text-[#64748b]">
                {machine.xProgrammingMode === 'diameter' ? es.leftPanel.diameterMode : es.leftPanel.radiusMode}
              </span>
            </div>
          </div>
          <div className="space-y-1.5 tabular-nums">
            <div className="flex items-center gap-2">
              <span className="w-3 font-semibold text-[#ef4444]">X</span>
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#e2e8f0]">
                <div
                  className="h-full rounded-full bg-[#ef4444]"
                  style={{ width: `${Math.min(100, Math.max(4, ((analytics?.currentXRadMm ?? 45) / 100) * 100))}%` }}
                />
              </div>
              <span className="w-[78px] text-right font-semibold text-[#0f172a]">
                {xDisplayed.toFixed(3)} mm
              </span>
            </div>
            <div className="flex items-center gap-2">
              <span className="w-3 font-semibold text-[#3b82f6]">Z</span>
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#e2e8f0]">
                <div
                  className="h-full rounded-full bg-[#3b82f6]"
                  style={{ width: `${Math.min(100, Math.max(4, (((analytics?.currentZMm ?? 40) + 120) / 220) * 100))}%` }}
                />
              </div>
              <span className="w-[78px] text-right font-semibold text-[#0f172a]">
                {zDisplayed.toFixed(3)} mm
              </span>
            </div>
          </div>
        </section>

        {/* Pinned ACTIVE TOOL */}
        <section className="border-t border-[#e2e8f0] bg-white px-3 py-2.5 text-xs">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-[#475569]">
            {es.leftPanel.activeTool}
          </div>
          <div className="mt-1 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="truncate font-semibold text-[#0f172a]">{activeToolMeta.title}</div>
              <div className="truncate text-[10px] text-[#64748b]">{activeToolMeta.subtitle}</div>
            </div>
            <span
              className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                analytics?.spindleDir && analytics.spindleDir !== 'off'
                  ? 'bg-[#ecfdf5] text-[#059669]'
                  : 'bg-[#f1f5f9] text-[#64748b]'
              }`}
            >
              {analytics?.coolantOn ? 'M8 ON' : analytics?.spindleDir !== 'off' ? 'Girando' : 'Parado'}
            </span>
          </div>
        </section>
      </aside>

      {/* 3. CENTER 3D VIEWPORT */}
      <main style={{ gridArea: 'viewport' }} className="relative min-h-0 min-w-0">
        {workerError && (
          <div className="absolute top-14 left-1/2 z-20 -translate-x-1/2 rounded-md border border-[#fecaca] bg-[#fef2f2] px-3 py-1.5 text-xs font-medium text-[#991b1b] shadow-sm">
            Error de simulación: {workerError}
          </div>
        )}
        <ViewportCanvas
          machine={machine}
          stock={stock}
          material={material}
          turretSlots={turretSlots}
          payload={workpiece}
          segments={summary?.segments ?? []}
          collisions={analytics?.collisions ?? []}
          activeToolState={{
            xRadMm: analytics?.currentXRadMm ?? stock.diameter / 2 + 12,
            zMm: analytics?.currentZMm ?? stock.endAllowance + 20,
            station: analytics?.activeStation ?? 1,
            rpm: analytics?.rpm ?? 0,
            spindleOn: (analytics?.spindleDir ?? 'off') !== 'off',
            coolantOn: analytics?.coolantOn ?? false,
          }}
          quality={quality}
          interactionTool={interactionTool}
          sectionEnabled={sectionEnabled}
          autoCamera={autoCamera}
          visibility={visibility}
          fitSignal={fitSignal}
        />
      </main>

      {/* 4. RIGHT PANEL: Telemetría / Ecuaciones / Validación */}
      <aside
        style={{ gridArea: 'right' }}
        className="flex min-h-0 flex-col border-l border-[#e2e8f0] bg-white"
      >
        <div className="grid grid-cols-3 border-b border-[#e2e8f0] text-[11px] font-medium">
          {(
            [
              ['telemetry', es.rightPanel.tabTelemetry],
              ['equations', es.rightPanel.tabEquations],
              ['validation', es.rightPanel.tabValidation],
            ] as [RightTab, string][]
          ).map(([id, label]) => {
            const alertCount =
              id === 'validation'
                ? diagnostics.filter((d) => d.severity === 'error').length + (analytics?.collisionCount ?? 0)
                : 0;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setRightTab(id)}
                className={`border-b-2 py-2.5 transition-colors cursor-pointer ${
                  rightTab === id
                    ? 'border-[#2563eb] text-[#1d4ed8]'
                    : 'border-transparent text-[#64748b] hover:text-[#0f172a]'
                }`}
              >
                {label}
                {alertCount > 0 && (
                  <span className="ml-1 inline-block rounded bg-[#fef2f2] px-1 text-[10px] font-semibold text-[#dc2626] tabular-nums">
                    {alertCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="cad-scroll min-h-0 flex-1">
          {rightTab === 'telemetry' && (
            <TelemetryPanel analytics={analytics} onExplainFormula={handleExplainFormula} />
          )}
          {rightTab === 'equations' && (
            <EquationDictionaryPanel
              analytics={analytics}
              focusedFormulaId={focusedFormulaId}
            />
          )}
          {rightTab === 'validation' && (
            <ValidationPanel
              diagnostics={diagnostics}
              analytics={analytics}
              onJumpToSegment={handleSeekSegment}
            />
          )}
        </div>
      </aside>

      {/* 5. BOTTOM TIMELINE */}
      <footer
        style={{ gridArea: 'timeline' }}
        className="flex items-center gap-3 border-t border-[#e2e8f0] bg-white px-4"
      >
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={handleReset}
            aria-label={es.timeline.reset}
            title={es.timeline.reset}
            className="rounded-md p-1.5 text-[#475569] hover:bg-[#f1f5f9] hover:text-[#0f172a] cursor-pointer"
          >
            <RotateCcw className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={handleStepBack}
            aria-label={es.timeline.stepBack}
            title={es.timeline.stepBack}
            className="rounded-md p-1.5 text-[#475569] hover:bg-[#f1f5f9] hover:text-[#0f172a] cursor-pointer"
          >
            <SkipBack className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setIsPlaying((p) => !p)}
            aria-label={isPlaying ? es.timeline.pause : es.timeline.play}
            className="flex h-8 w-8 items-center justify-center rounded-md bg-[#2563eb] text-white hover:bg-[#1d4ed8] cursor-pointer"
          >
            {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={handleStepForward}
            aria-label={es.timeline.stepForward}
            title={es.timeline.stepForward}
            className="rounded-md p-1.5 text-[#475569] hover:bg-[#f1f5f9] hover:text-[#0f172a] cursor-pointer"
          >
            <SkipForward className="h-4 w-4" />
          </button>
        </div>

        <div className="w-24 shrink-0 text-[11px] font-medium text-[#334155] tabular-nums">
          {currentTime.toFixed(1)}s / {totalTime.toFixed(1)}s
        </div>

        {/* Segmented operation timeline */}
        <div className="relative flex min-w-0 flex-1 flex-col gap-1">
          <div className="relative flex h-5 w-full overflow-hidden rounded border border-[#e2e8f0] bg-[#f8fafc]">
            {summary?.operations.map((op) => {
              const leftPct = (op.startTimeSec / totalTime) * 100;
              const widthPct = Math.max(2, ((op.endTimeSec - op.startTimeSec) / totalTime) * 100);
              return (
                <button
                  key={op.index}
                  type="button"
                  onClick={() => handleSeekTime(op.startTimeSec)}
                  style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                  className="absolute top-0 bottom-0 truncate border-r border-[#cbd5e1] bg-[#eff6ff] px-1 text-left text-[9px] font-medium text-[#1d4ed8] hover:bg-[#dbeafe] cursor-pointer"
                  title={op.label}
                >
                  {op.label}
                </button>
              );
            })}
            <input
              type="range"
              min={-1}
              max={Math.max(0, (summary?.segments.length ?? 1) - 1)}
              step={1}
              value={analytics?.currentSegmentIndex ?? -1}
              onChange={(e) => handleSeekSegment(Number(e.target.value))}
              aria-label="Línea de tiempo de simulación"
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
            />
            <div
              className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-[#1d4ed8]"
              style={{ left: `${Math.min(100, (currentTime / totalTime) * 100)}%` }}
            />
          </div>
        </div>

        <select
          aria-label="Velocidad de reproducción"
          value={speed}
          onChange={(e) => setSpeed(Number(e.target.value))}
          className="rounded-md border border-[#cbd5e1] bg-white px-2 py-1 text-[11px] font-medium text-[#334155] tabular-nums"
        >
          <option value={0.5}>0.5×</option>
          <option value={1}>1×</option>
          <option value={2}>2×</option>
          <option value={5}>5×</option>
        </select>

        <button
          type="button"
          onClick={() => setAutoCamera((v) => !v)}
          className={toolBtnClass(autoCamera)}
        >
          {es.timeline.autoCamera}
        </button>
      </footer>

      {/* Native <dialog> Modals */}
      <StockSetupDialog
        open={setupOpen}
        onClose={() => setSetupOpen(false)}
        stock={stock}
        turretSide={turretSide}
        xProgrammingMode={xProgrammingMode}
        onApply={handleApplySetup}
      />
      <ToolLibraryDialog
        open={toolsOpen}
        onClose={() => setToolsOpen(false)}
        turretSlots={turretSlots}
      />
      <MeasureCaliperDialog
        open={measureOpen}
        onClose={() => setMeasureOpen(false)}
        payload={workpiece}
      />
      <MachineSelectorModal
        open={machineModalOpen}
        onClose={() => setMachineModalOpen(false)}
        activeMachineId={machine.id}
      />
    </div>
  );
}
