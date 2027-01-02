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
  QuickCameraView,
  ViewportController,
  ViewportInteractionTool,
  ViewportToolMotionState,
} from '@/components/viewport/ViewportController';
import {
  DEFAULT_MILL_TOOLS,
  DEFAULT_TURRET_SLOTS,
  ISO_MATERIALS,
  LATHE_EXERCISES,
  MACHINE_PRESETS,
  MILL_3X_EXERCISES,
  MILL_5X_EXERCISES,
  resolveHolderById,
  resolveInsertById,
  resolveMillToolByStation,
  resolveSpecialToolById,
} from '@/data';
import type { BlockStockSpec, CylinderStockSpec, StockSpec } from '@/data/schemas/stock.schema';
import type { Diagnostic } from '@/engine/gcode-parser';
import type { LatheTurretSide, XProgrammingMode } from '@/engine/kinematics/frames';
import type { TailstockMode } from '@/engine/kinematics/latheRigDimensions';
import type { WorkpieceRenderPayload } from '@/engine/material-removal/contracts';
import type { ManufacturingAnalytics } from '@/engine/simulation-controller';
import { MeasureCaliperDialog } from '@/features/analytics/MeasureCaliperDialog';
import { TelemetryPanel } from '@/features/analytics/TelemetryPanel';
import { ValidationPanel } from '@/features/analytics/ValidationPanel';
import { GcodeEditorPanel } from '@/features/cnc-editor/GcodeEditorPanel';
import { EquationDictionaryPanel } from '@/features/equation-dictionary/EquationDictionaryPanel';
import { MachineSelectorModal } from '@/features/machine-selector/MachineSelectorModal';
import { StockSetupDialog } from '@/features/stock-setup/StockSetupDialog';
import { ToolLibraryDialog } from '@/features/tool-library/ToolLibraryDialog';
import { UserGuideModal } from '@/features/user-guide/UserGuideModal';
import { useStrings } from '@/i18n';
import type { CompiledPlanSummary, WorkerRequest, WorkerResponse } from '@/workers/protocol';
import {
  loadMillWorkspaceState,
  loadWorkspaceState,
  saveMillWorkspaceState,
  saveWorkspaceState,
} from './persistence';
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
  const baseMill3x = useMemo(() => MACHINE_PRESETS.find((m) => m.id === 'mill-cnc-3x')!, []);
  const baseMill5x = useMemo(() => MACHINE_PRESETS.find((m) => m.id === 'mill-cnc-5x-ac')!, []);

  const [activeMachineId, setActiveMachineId] = useState<'lathe-cnc-2x' | 'mill-cnc-3x' | 'mill-cnc-5x-ac'>('lathe-cnc-2x');

  // Per-machine preserved states in memory
  const [turretSide, setTurretSide] = useState<LatheTurretSide>(baseLathe.turretSide ?? 'rear');
  const [xProgrammingMode, setXProgrammingMode] = useState<XProgrammingMode>(baseLathe.xProgrammingMode ?? 'diameter');
  const [latheStock, setLatheStock] = useState<CylinderStockSpec>(LATHE_EXERCISES[0].stock);
  const [latheGcode, setLatheGcode] = useState<string>(LATHE_EXERCISES[0].gcode);
  const [latheExerciseId, setLatheExerciseId] = useState<string>(LATHE_EXERCISES[0].id);

  const [mill3xStock, setMill3xStock] = useState<BlockStockSpec>(MILL_3X_EXERCISES[0].stock);
  const [mill3xGcode, setMill3xGcode] = useState<string>(MILL_3X_EXERCISES[0].gcode);
  const [mill3xExerciseId, setMill3xExerciseId] = useState<string>(MILL_3X_EXERCISES[0].id);

  const [mill5xStock, setMill5xStock] = useState<BlockStockSpec>(MILL_5X_EXERCISES[0].stock);
  const [mill5xGcode, setMill5xGcode] = useState<string>(MILL_5X_EXERCISES[0].gcode);
  const [mill5xExerciseId, setMill5xExerciseId] = useState<string>(MILL_5X_EXERCISES[0].id);

  const [turretSlots] = useState(DEFAULT_TURRET_SLOTS);
  const [millTools] = useState(DEFAULT_MILL_TOOLS);
  const [axisFrame, setAxisFrame] = useState<'WCS' | 'MCS'>('WCS');

  const isMill3x = activeMachineId === 'mill-cnc-3x';
  const isMill5x = activeMachineId === 'mill-cnc-5x-ac';
  const isMill = isMill3x || isMill5x;
  const machine = useMemo(
    () =>
      isMill5x
        ? baseMill5x
        : isMill3x
          ? baseMill3x
          : { ...baseLathe, turretSide, xProgrammingMode },
    [isMill5x, isMill3x, baseMill5x, baseMill3x, baseLathe, turretSide, xProgrammingMode],
  );
  const stock: StockSpec = isMill5x ? mill5xStock : isMill3x ? mill3xStock : latheStock;
  const gcode = isMill5x ? mill5xGcode : isMill3x ? mill3xGcode : latheGcode;
  const selectedExerciseId = isMill5x ? mill5xExerciseId : isMill3x ? mill3xExerciseId : latheExerciseId;
  const activeExercises = isMill5x ? MILL_5X_EXERCISES : isMill3x ? MILL_3X_EXERCISES : LATHE_EXERCISES;
  const activeDialectTag = isMill5x
    ? 'rs274-ngc+mill-iso v0.1 (5X G43.4)'
    : isMill3x
      ? 'rs274-ngc+mill-iso v0.1'
      : s.dialectTag;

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
  const stockRef = useRef<StockSpec>(stock);
  const summaryRef = useRef<CompiledPlanSummary | null>(null);

  const [summary, setSummary] = useState<CompiledPlanSummary | null>(null);
  const [analytics, setAnalytics] = useState<ManufacturingAnalytics | null>(null);
  const [workpiece, setWorkpiece] = useState<WorkpieceRenderPayload | null>(null);
  const [workerError, setWorkerError] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);

  stockRef.current = stock;
  summaryRef.current = summary;
  isPlayingRef.current = isPlaying;

  // Layout & Drawer state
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
  const [activeViewSignal, setActiveViewSignal] = useState<{ view: QuickCameraView; nonce: number } | null>(null);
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
  const [guideOpen, setGuideOpen] = useState(false);
  const hydratedRef = useRef(false);

  const analyticsToToolState = useCallback(
    (a: ManufacturingAnalytics | null, st: StockSpec): ViewportToolMotionState => ({
      xRadMm: a?.currentXRadMm ?? (st.kind === 'cylinder' ? st.diameter / 2 + 12 : 0),
      yMm: a?.currentYMm ?? 0,
      zMm: a?.currentZMm ?? (st.kind === 'cylinder' ? st.endAllowance + 20 : 48),
      aDeg: a?.currentADeg ?? 0,
      cDeg: a?.currentCDeg ?? 0,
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
          millTools,
        },
      });
    },
    [gcode, machine, stock, material, turretSlots, millTools, postToWorker],
  );

  // Mount Web Worker once and hydrate IndexedDB lathe state if available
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
      const [savedLathe, savedMill3x, savedMill5x] = await Promise.all([
        loadWorkspaceState(),
        loadMillWorkspaceState('mill-3-axis'),
        loadMillWorkspaceState('mill-5-axis'),
      ]);
      const initialGcode = savedLathe?.gcode ?? LATHE_EXERCISES[0].gcode;
      const initialStock = savedLathe?.stock ?? LATHE_EXERCISES[0].stock;
      const initialSide = savedLathe?.turretSide ?? 'rear';
      const initialXMode = savedLathe?.xProgrammingMode ?? 'diameter';
      const initialMat = ISO_MATERIALS.find((m) => m.id === initialStock.materialId) ?? ISO_MATERIALS[0];
      const initialMachine = { ...baseLathe, turretSide: initialSide, xProgrammingMode: initialXMode };

      if (savedLathe) {
        setLatheGcode(initialGcode);
        setLatheStock(initialStock);
        setTurretSide(initialSide);
        setXProgrammingMode(initialXMode);
        if (savedLathe.exerciseId) setLatheExerciseId(savedLathe.exerciseId);
      }
      if (savedMill3x) {
        setMill3xGcode(savedMill3x.gcode);
        setMill3xStock(savedMill3x.stock);
        if (savedMill3x.exerciseId) setMill3xExerciseId(savedMill3x.exerciseId);
      }
      if (savedMill5x) {
        setMill5xGcode(savedMill5x.gcode);
        setMill5xStock(savedMill5x.stock);
        if (savedMill5x.exerciseId) setMill5xExerciseId(savedMill5x.exerciseId);
      }
      hydratedRef.current = true;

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
          millTools: DEFAULT_MILL_TOOLS,
        },
      } satisfies WorkerRequest);
    })();

    return () => {
      worker.terminate();
      workerRef.current = null;
    };
  }, [baseLathe, analyticsToToolState]);

  // Persist lathe workspace to IndexedDB (debounced)
  useEffect(() => {
    if (!hydratedRef.current) return;
    const t = window.setTimeout(() => {
      void saveWorkspaceState({
        gcode: latheGcode,
        stock: latheStock,
        turretSlots,
        turretSide,
        xProgrammingMode,
        exerciseId: latheExerciseId,
        updatedAt: Date.now(),
      });
    }, 600);
    return () => window.clearTimeout(t);
  }, [latheGcode, latheStock, turretSlots, turretSide, xProgrammingMode, latheExerciseId]);

  // Persist VF-2 3-axis workspace to IndexedDB (debounced)
  useEffect(() => {
    if (!hydratedRef.current) return;
    const t = window.setTimeout(() => {
      void saveMillWorkspaceState('mill-3-axis', {
        gcode: mill3xGcode,
        stock: mill3xStock,
        exerciseId: mill3xExerciseId,
        updatedAt: Date.now(),
      });
    }, 600);
    return () => window.clearTimeout(t);
  }, [mill3xGcode, mill3xStock, mill3xExerciseId]);

  // Persist UMC-750 5-axis workspace to IndexedDB (debounced)
  useEffect(() => {
    if (!hydratedRef.current) return;
    const t = window.setTimeout(() => {
      void saveMillWorkspaceState('mill-5-axis', {
        gcode: mill5xGcode,
        stock: mill5xStock,
        exerciseId: mill5xExerciseId,
        updatedAt: Date.now(),
      });
    }, 600);
    return () => window.clearTimeout(t);
  }, [mill5xGcode, mill5xStock, mill5xExerciseId]);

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

  const handleSelectMachine = (nextId: string) => {
    if (nextId !== 'lathe-cnc-2x' && nextId !== 'mill-cnc-3x' && nextId !== 'mill-cnc-5x-ac') return;
    if (nextId === activeMachineId) return;

    setFocusedFormulaId(null);
    setActiveMachineId(nextId);

    const targetMachine =
      nextId === 'mill-cnc-5x-ac'
        ? baseMill5x
        : nextId === 'mill-cnc-3x'
          ? baseMill3x
          : { ...baseLathe, turretSide, xProgrammingMode };
    const targetStock: StockSpec =
      nextId === 'mill-cnc-5x-ac' ? mill5xStock : nextId === 'mill-cnc-3x' ? mill3xStock : latheStock;
    const targetGcode =
      nextId === 'mill-cnc-5x-ac' ? mill5xGcode : nextId === 'mill-cnc-3x' ? mill3xGcode : latheGcode;
    const targetMat = ISO_MATERIALS.find((m) => m.id === targetStock.materialId) ?? ISO_MATERIALS[0];
    setWorkpiece(null);
    compileCurrent(targetGcode, targetMachine, targetStock, targetMat);
  };

  const handleChangeGcode = (next: string) => {
    if (isMill5x) setMill5xGcode(next);
    else if (isMill3x) setMill3xGcode(next);
    else setLatheGcode(next);
  };

  const handleSelectExercise = (exerciseId: string) => {
    if (isMill5x) {
      const ex = MILL_5X_EXERCISES.find((e) => e.id === exerciseId);
      if (!ex) return;
      const mat = ISO_MATERIALS.find((m) => m.id === ex.stock.materialId) ?? ISO_MATERIALS[0];
      setMill5xExerciseId(ex.id);
      setMill5xGcode(ex.gcode);
      setMill5xStock(ex.stock);
      compileCurrent(ex.gcode, machine, ex.stock, mat);
    } else if (isMill3x) {
      const ex = MILL_3X_EXERCISES.find((e) => e.id === exerciseId);
      if (!ex) return;
      const mat = ISO_MATERIALS.find((m) => m.id === ex.stock.materialId) ?? ISO_MATERIALS[0];
      setMill3xExerciseId(ex.id);
      setMill3xGcode(ex.gcode);
      setMill3xStock(ex.stock);
      compileCurrent(ex.gcode, machine, ex.stock, mat);
    } else {
      const ex = LATHE_EXERCISES.find((e) => e.id === exerciseId);
      if (!ex) return;
      const mat = ISO_MATERIALS.find((m) => m.id === ex.stock.materialId) ?? ISO_MATERIALS[0];
      setLatheExerciseId(ex.id);
      setLatheGcode(ex.gcode);
      setLatheStock(ex.stock);
      compileCurrent(ex.gcode, machine, ex.stock, mat);
    }
  };

  const handleApplySetup = (next: {
    stock: StockSpec;
    turretSide: LatheTurretSide;
    xProgrammingMode: XProgrammingMode;
  }) => {
    const mat = ISO_MATERIALS.find((m) => m.id === next.stock.materialId) ?? ISO_MATERIALS[0];
    if (next.stock.kind === 'block') {
      if (isMill5x) {
        setMill5xStock(next.stock);
        compileCurrent(mill5xGcode, baseMill5x, next.stock, mat);
      } else {
        setMill3xStock(next.stock);
        compileCurrent(mill3xGcode, baseMill3x, next.stock, mat);
      }
    } else {
      const nextMachine = { ...baseLathe, turretSide: next.turretSide, xProgrammingMode: next.xProgrammingMode };
      setLatheStock(next.stock);
      setTurretSide(next.turretSide);
      setXProgrammingMode(next.xProgrammingMode);
      compileCurrent(latheGcode, nextMachine, next.stock, mat);
    }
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

  const handleReset = useCallback(() => {
    isPlayingRef.current = false;
    setIsPlaying(false);
    inFlightAdvanceRef.current = false;
    simTimeRef.current = 0;
    reqIdRef.current += 1;
    postToWorker({ type: 'RESET', requestId: reqIdRef.current });
  }, [postToWorker]);

  // Global keyboard shortcuts (disabled inside editable fields or other open modal dialogs)
  useEffect(() => {
    const isEditable = (target: EventTarget | null): boolean => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (isEditable(e.target)) return;

      const openDialog = document.querySelector('dialog[open]');
      const isGuideDialog = openDialog?.id === 'user-guide-dialog';
      if (openDialog && !isGuideDialog) return;

      if (e.key === '?' || (e.shiftKey && e.key === '/')) {
        e.preventDefault();
        setGuideOpen((v) => !v);
        return;
      }

      if (openDialog) return;

      if (e.key === ' ') {
        e.preventDefault();
        setIsPlaying((p) => !p);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        isPlayingRef.current = false;
        setIsPlaying(false);
        inFlightAdvanceRef.current = false;
        reqIdRef.current += 1;
        postToWorker({ type: 'STEP_BACKWARD', requestId: reqIdRef.current });
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        isPlayingRef.current = false;
        setIsPlaying(false);
        inFlightAdvanceRef.current = false;
        reqIdRef.current += 1;
        postToWorker({ type: 'STEP_FORWARD', requestId: reqIdRef.current });
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        handleReset();
      } else if (e.key === '1') {
        setActiveViewSignal({ view: 'general', nonce: Date.now() });
      } else if (e.key === '2') {
        setActiveViewSignal({ view: 'cut', nonce: Date.now() });
      } else if (e.key === '3') {
        setActiveViewSignal({ view: 'front', nonce: Date.now() });
      } else if (e.key === '4') {
        setActiveViewSignal({ view: 'top', nonce: Date.now() });
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleReset, postToWorker]);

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

  const activeToolMeta = useMemo(() => {
    const stNum = analytics?.activeStation ?? 1;
    if (isMill) {
      const tool = resolveMillToolByStation(stNum, millTools);
      return {
        title: `T${String(tool.station).padStart(2, '0')} · ${tool.name}`,
        subtitle: `${tool.isoLabel} · ${tool.holderType}`,
      };
    }
    const activeToolSlot = turretSlots.find((sl) => sl.station === stNum) ?? turretSlots[0];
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
  }, [analytics?.activeStation, isMill, millTools, turretSlots]);

  const activeToolState = useMemo<ViewportToolMotionState>(
    () => analyticsToToolState(analytics, stock),
    [analytics, stock, analyticsToToolState],
  );

  const diagnostics: readonly Diagnostic[] = summary?.diagnostics ?? [];
  const totalTime = Math.max(0.01, summary?.totalDurationSec ?? 0.01);
  const currentTime = analytics?.cycleTimeSec ?? 0;
  const wcsOffsetZ = isMill ? 0 : 160;
  const issueCount =
    diagnostics.filter((d) => d.severity === 'error').length + (analytics?.collisionCount ?? 0);

  return (
    <div className="flex h-[100dvh] w-full flex-col overflow-hidden bg-[#f4f6f9] text-[#0f172a]">
      <TopBar
        machineLabel={`${machine.shortCode} / G54`}
        quality={quality}
        drawerOpen={drawerOpen}
        issueCount={issueCount}
        onOpenMachineSelector={() => setMachineModalOpen(true)}
        onOpenSetup={() => setSetupOpen(true)}
        onOpenTools={() => setToolsOpen(true)}
        onOpenMeasure={() => setMeasureOpen(true)}
        onOpenGuide={() => setGuideOpen(true)}
        onChangeQuality={setQuality}
        onToggleDrawer={() => {
          if (drawerOpen && drawerFullscreen) {
            setDrawerFullscreen(false);
          }
          setDrawerOpen((v) => !v);
        }}
      />

      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <main className="relative min-h-0 min-w-0 flex-1 overflow-hidden bg-[#f4f6f9]">
          <ViewportCanvas
            machine={machine}
            stock={stock}
            material={material}
            turretSlots={turretSlots}
            millTools={millTools}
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
            activeViewSignal={activeViewSignal}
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
                onChange={handleChangeGcode}
                onCompile={() => compileCurrent()}
                onSelectExercise={handleSelectExercise}
                exercises={activeExercises}
                selectedExerciseId={selectedExerciseId}
                dialectTag={activeDialectTag}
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
                        {stock.kind === 'block'
                          ? `${stock.width} × ${stock.depth} × ${stock.height} mm`
                          : `Ø${stock.diameter} × ${stock.length} / ${stock.clampedLength} mm`}
                      </span>
                    </div>
                    {!isMill && (
                      <div className="flex justify-between gap-2">
                        <span>{s.panels.project.turretLabel}:</span>
                        <span className="font-semibold">
                          {turretSide === 'front' ? s.leftPanel.frontShort : s.leftPanel.rearShort} ·{' '}
                          {xProgrammingMode === 'diameter' ? s.leftPanel.diameterMode : s.leftPanel.radiusMode}
                        </span>
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setSetupOpen(true)}
                    className="mt-3 w-full rounded-md border border-[#cbd5e1] bg-white py-1.5 text-[11px] font-medium text-[#0f172a] transition-colors hover:bg-[#eff6ff] hover:text-[#1d4ed8] cursor-pointer"
                  >
                    {s.panels.project.editSetupButton}
                  </button>
                </div>

                <div>
                  <div className="mb-2 text-[10px] font-semibold tracking-wider text-[#64748b] uppercase">
                    {s.panels.project.exercisesTitle}
                  </div>
                  <div className="space-y-1.5">
                    {activeExercises.map((ex) => (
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
              <TelemetryPanel
                machineKind={machine.kind}
                analytics={analytics}
                onExplainFormula={handleExplainFormula}
              />
            ),
            equations: (
              <EquationDictionaryPanel
                machineKind={machine.kind}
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
        machineKind={machine.kind}
        turretSlots={turretSlots}
        millTools={millTools}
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
        onSelectMachine={handleSelectMachine}
        onClose={() => setMachineModalOpen(false)}
      />
      <UserGuideModal open={guideOpen} onClose={() => setGuideOpen(false)} />
    </div>
  );
}
