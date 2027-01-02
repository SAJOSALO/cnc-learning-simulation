import { useEffect, useRef, useState } from 'react';
import type { MachineProfile } from '@/data/schemas/machine.schema';
import type { MaterialISO } from '@/data/schemas/material.schema';
import type { StockSpec } from '@/data/schemas/stock.schema';
import type { MillToolSpec, TurretSlot } from '@/data/schemas/tooling.schema';
import type { CollisionEvent } from '@/engine/collision-detection/latheCollision';
import type { TailstockMode } from '@/engine/kinematics/latheRigDimensions';
import type { WorkpieceRenderPayload } from '@/engine/material-removal/contracts';
import type { MotionSegment } from '@/engine/motion-planner';
import { useStrings } from '@/i18n';
import { FloatingDroPill } from './FloatingDroPill';
import {
  FloatingViewportControls,
  type ViewportVisibilityFlags,
} from './FloatingViewportControls';
import type { RenderQualityPreset } from './scene-look/studioEnvironment';
import { ViewCube } from './ViewCube';
import {
  ViewportController,
  type QuickCameraView,
  type ViewportHudState,
  type ViewportInteractionTool,
  type ViewportToolMotionState,
} from './ViewportController';

export interface ViewportCanvasProps {
  machine: MachineProfile;
  stock: StockSpec;
  material: MaterialISO;
  turretSlots: readonly TurretSlot[];
  millTools?: readonly MillToolSpec[];
  payload: WorkpieceRenderPayload | null;
  segments: readonly MotionSegment[];
  collisions: readonly CollisionEvent[];
  activeToolState: ViewportToolMotionState;
  isPlaying?: boolean;
  interpolatedTipRef?: React.MutableRefObject<{ xRadMm: number; zMm: number } | null>;
  quality: RenderQualityPreset;
  interactionTool: ViewportInteractionTool;
  sectionEnabled: boolean;
  autoCamera: boolean;
  tailstockMode: TailstockMode;
  axisFrame: 'WCS' | 'MCS';
  wcsOffsetZ: number;
  activeToolTitle: string;
  visibility: ViewportVisibilityFlags;
  onChangeTool: (tool: ViewportInteractionTool) => void;
  onFit: () => void;
  onToggleSection: () => void;
  onToggleVisibility: (key: keyof ViewportVisibilityFlags) => void;
  onChangeTailstockMode: (mode: TailstockMode) => void;
  onToggleAxisFrame: () => void;
  onControllerReady?: (ctrl: ViewportController | null) => void;
  activeViewSignal?: { view: QuickCameraView; nonce: number } | null;
  fitSignal?: number;
}

export function ViewportCanvas(props: ViewportCanvasProps) {
  const s = useStrings();
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const controllerRef = useRef<ViewportController | null>(null);
  const [hud, setHud] = useState<ViewportHudState>({
    quaternion: [0, 0, 0, 1],
    tipScreenX: 0,
    tipScreenY: 0,
    tipVisible: false,
    mmPerPx: 0.4,
    tipXRadMm: props.activeToolState.xRadMm,
    tipYMm: props.activeToolState.yMm ?? 0,
    tipZMm: props.activeToolState.zMm,
  });

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const ctrl = new ViewportController(canvas, container, {
      machine: props.machine,
      stock: props.stock,
      material: props.material,
      turretSlots: props.turretSlots,
      millTools: props.millTools,
      quality: props.quality,
      onHudUpdate: (next) => setHud(next),
    });
    controllerRef.current = ctrl;
    props.onControllerReady?.(ctrl);
    if (props.payload) ctrl.setWorkpiecePayload(props.payload);
    ctrl.setToolpaths(props.segments);
    ctrl.setCollisions(props.collisions);
    ctrl.setVisibility(props.visibility);
    ctrl.setSectionEnabled(props.sectionEnabled);
    ctrl.setTailstockMode(props.tailstockMode);
    ctrl.setAutoCamera(props.autoCamera);

    return () => {
      props.onControllerReady?.(null);
      ctrl.dispose();
      controllerRef.current = null;
    };
    // Mount once; updates flow through dedicated effects below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    controllerRef.current?.updateConfig(
      props.machine,
      props.stock,
      props.material,
      props.turretSlots,
      props.millTools,
    );
  }, [props.machine, props.stock, props.material, props.turretSlots, props.millTools]);

  useEffect(() => {
    if (props.isPlaying) return;
    if (props.payload) controllerRef.current?.setWorkpiecePayload(props.payload);
  }, [props.payload, props.isPlaying]);

  useEffect(() => {
    controllerRef.current?.setToolpaths(props.segments);
  }, [props.segments]);

  useEffect(() => {
    controllerRef.current?.setCollisions(props.collisions);
  }, [props.collisions]);

  useEffect(() => {
    if (props.isPlaying) return;
    controllerRef.current?.setToolState(props.activeToolState);
  }, [props.activeToolState, props.isPlaying]);

  useEffect(() => {
    controllerRef.current?.setQuality(props.quality);
  }, [props.quality]);

  useEffect(() => {
    controllerRef.current?.setInteractionTool(props.interactionTool);
  }, [props.interactionTool]);

  useEffect(() => {
    controllerRef.current?.setSectionEnabled(props.sectionEnabled);
  }, [props.sectionEnabled]);

  useEffect(() => {
    controllerRef.current?.setTailstockMode(props.tailstockMode);
  }, [props.tailstockMode]);

  useEffect(() => {
    controllerRef.current?.setAutoCamera(props.autoCamera);
  }, [props.autoCamera]);

  useEffect(() => {
    controllerRef.current?.setVisibility(props.visibility);
  }, [props.visibility]);

  useEffect(() => {
    if (props.activeViewSignal) {
      controllerRef.current?.setQuickView(props.activeViewSignal.view);
    }
  }, [props.activeViewSignal]);

  useEffect(() => {
    if (props.fitSignal) controllerRef.current?.fitView();
  }, [props.fitSignal]);

  const rawMm = hud.mmPerPx * 72;
  const scaleMm = rawMm < 15 ? 10 : rawMm < 28 ? 20 : rawMm < 40 ? 25 : rawMm < 80 ? 50 : 100;
  const scaleBarPx = Math.max(36, Math.min(110, scaleMm / Math.max(hud.mmPerPx, 0.01)));

  const isLathe = props.machine.kind === 'lathe';
  const is5x = props.machine.kind === 'mill-5-axis';
  const liveTipX = props.isPlaying ? hud.tipXRadMm : props.activeToolState.xRadMm;
  const liveTipY = props.isPlaying ? (hud.tipYMm ?? 0) : (props.activeToolState.yMm ?? 0);
  const liveTipZ = props.isPlaying ? hud.tipZMm : props.activeToolState.zMm;
  const liveTipA = props.isPlaying ? (hud.tipADeg ?? 0) : (props.activeToolState.aDeg ?? 0);
  const liveTipC = props.isPlaying ? (hud.tipCDeg ?? 0) : (props.activeToolState.cDeg ?? 0);
  const tipBadgeText = isLathe
    ? `${props.machine.xProgrammingMode === 'diameter' ? `Ø${(liveTipX * 2).toFixed(2)}` : `X${liveTipX.toFixed(2)}`} Z${liveTipZ.toFixed(2)}`
    : is5x
      ? `X${liveTipX.toFixed(1)} Y${liveTipY.toFixed(1)} Z${liveTipZ.toFixed(1)} A${liveTipA.toFixed(1)}° C${liveTipC.toFixed(1)}°`
      : `X${liveTipX.toFixed(2)} Y${liveTipY.toFixed(2)} Z${liveTipZ.toFixed(2)}`;

  return (
    <div ref={containerRef} className="relative h-full w-full min-h-0 min-w-0 overflow-hidden bg-[#f4f6f9]">
      <canvas ref={canvasRef} className="h-full w-full outline-none" />

      {/* Top-left floating camera/layers bar + compact context note */}
      <div className="pointer-events-none absolute top-3 left-3 flex flex-col items-start gap-2">
        <FloatingViewportControls
          machineKind={props.machine.kind}
          interactionTool={props.interactionTool}
          sectionEnabled={props.sectionEnabled}
          visibility={props.visibility}
          tailstockMode={props.tailstockMode}
          onChangeTool={props.onChangeTool}
          onFit={props.onFit}
          onToggleSection={props.onToggleSection}
          onToggleVisibility={props.onToggleVisibility}
          onChangeTailstockMode={props.onChangeTailstockMode}
        />

        <div className="rounded-lg border border-[#e2e8f0]/85 bg-white/80 px-2.5 py-1 text-[11px] backdrop-blur-xs">
          <span className="font-semibold text-[#0f172a]">
            {isLathe ? (
              <>
                {props.machine.turretSide === 'front' ? s.leftPanel.frontShort : s.leftPanel.rearShort}
                {' · '}
                {props.machine.xProgrammingMode === 'diameter' ? s.leftPanel.diameterMode : s.leftPanel.radiusMode}
              </>
            ) : (
              props.machine.kind === 'mill-5-axis' ? '5X A/C · TCPC' : 'G17 · XY'
            )}
          </span>
          <span className="mx-1.5 text-[#cbd5e1]">|</span>
          <span className="text-[#475569] tabular-nums">
            ISO {props.material.isoGroup} · {props.material.name}
          </span>
        </div>
      </div>

      {/* Top-right ViewCube */}
      <div className="pointer-events-none absolute top-3 right-3">
        <ViewCube
          quaternion={hud.quaternion}
          onSelectView={(v) => controllerRef.current?.setQuickView(v)}
        />
      </div>

      {/* Discrete WCS coordinate tag at active tool tip */}
      {hud.tipVisible && (
        <div
          className="pointer-events-none absolute -translate-x-1/2 -translate-y-8 rounded-md border border-[#cbd5e1] bg-white/90 px-2 py-0.5 text-[10px] font-medium text-[#0f172a] shadow-xs tabular-nums"
          style={{ left: `${hud.tipScreenX}px`, top: `${hud.tipScreenY}px` }}
        >
          {tipBadgeText}
        </div>
      )}

      {/* Bottom-left floating DRO pill + subtle metric scale bar */}
      <div className="pointer-events-none absolute bottom-3 left-3 flex flex-col items-start gap-1.5">
        <FloatingDroPill
          machineKind={props.machine.kind}
          axisFrame={props.axisFrame}
          xProgrammingMode={props.machine.xProgrammingMode ?? 'diameter'}
          wcsOffsetZ={props.wcsOffsetZ}
          activeToolTitle={props.activeToolTitle}
          onToggleAxisFrame={props.onToggleAxisFrame}
        />
        <div
          className="flex items-center gap-2 rounded-md border border-[#e2e8f0]/80 bg-white/80 px-2 py-0.5 text-[10px] font-medium text-[#475569] tabular-nums backdrop-blur-xs"
          aria-label={s.viewport.scaleBarLabel}
        >
          <span>{scaleMm} mm</span>
          <div className="h-[2px] bg-[#334155]" style={{ width: `${scaleBarPx}px` }} />
        </div>
      </div>

      {/* Bottom-right quick views (avoids overlapping bottom-left DRO pill at narrow widths) */}
      <div
        className="absolute right-3 bottom-3 hidden items-center gap-0.5 rounded-lg border border-[#e2e8f0] bg-white/90 p-0.5 shadow-xs backdrop-blur-xs sm:flex"
        role="group"
        aria-label={s.viewport.quickViewsAriaLabel}
      >
        {(['general', 'cut', 'front', 'top'] as QuickCameraView[]).map((v) => (
          <button
            key={v}
            type="button"
            onClick={() => controllerRef.current?.setQuickView(v)}
            className="rounded-md px-2.5 py-1 text-[11px] font-medium text-[#475569] transition-colors hover:bg-[#eff6ff] hover:text-[#1d4ed8] cursor-pointer"
          >
            {s.views[v]}
          </button>
        ))}
      </div>
    </div>
  );
}
