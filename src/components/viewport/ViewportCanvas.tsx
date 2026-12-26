import { useEffect, useRef, useState } from 'react';
import type { MachineProfile } from '@/data/schemas/machine.schema';
import type { MaterialISO } from '@/data/schemas/material.schema';
import type { CylinderStockSpec } from '@/data/schemas/stock.schema';
import type { TurretSlot } from '@/data/schemas/tooling.schema';
import type { CollisionEvent } from '@/engine/collision-detection/latheCollision';
import type { LatheProfilePayload } from '@/engine/material-removal/contracts';
import type { MotionSegment } from '@/engine/motion-planner';
import { es } from '@/i18n';
import type { RenderQualityPreset } from './scene-look/studioEnvironment';
import { ViewCube } from './ViewCube';
import {
  ViewportController,
  type QuickCameraView,
  type ViewportHudState,
  type ViewportInteractionTool,
} from './ViewportController';

export interface ViewportCanvasProps {
  machine: MachineProfile;
  stock: CylinderStockSpec;
  material: MaterialISO;
  turretSlots: readonly TurretSlot[];
  payload: LatheProfilePayload | null;
  segments: readonly MotionSegment[];
  collisions: readonly CollisionEvent[];
  activeToolState: {
    xRadMm: number;
    zMm: number;
    station: number;
    rpm: number;
    spindleOn: boolean;
    coolantOn: boolean;
  };
  quality: RenderQualityPreset;
  interactionTool: ViewportInteractionTool;
  sectionEnabled: boolean;
  autoCamera: boolean;
  visibility: {
    stock: boolean;
    toolpaths: boolean;
    materialRemoval: boolean;
    machine: boolean;
    collisions: boolean;
  };
  activeViewSignal?: { view: QuickCameraView; nonce: number } | null;
  fitSignal?: number;
}

export function ViewportCanvas(props: ViewportCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const controllerRef = useRef<ViewportController | null>(null);
  const [hud, setHud] = useState<ViewportHudState>({
    quaternion: [0, 0, 0, 1],
    tipScreenX: 0,
    tipScreenY: 0,
    tipVisible: false,
    mmPerPx: 0.4,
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
      quality: props.quality,
      onHudUpdate: (next) => setHud(next),
    });
    controllerRef.current = ctrl;
    ctrl.updateConfig(props.machine, props.stock, props.material, props.turretSlots);
    if (props.payload) ctrl.setWorkpiecePayload(props.payload);
    ctrl.setToolpaths(props.segments);
    ctrl.setCollisions(props.collisions);
    ctrl.setVisibility(props.visibility);
    ctrl.setSectionEnabled(props.sectionEnabled);
    ctrl.setAutoCamera(props.autoCamera);

    return () => {
      ctrl.dispose();
      controllerRef.current = null;
    };
    // Mount once; updates flow through dedicated effects below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    controllerRef.current?.updateConfig(props.machine, props.stock, props.material, props.turretSlots);
  }, [props.machine, props.stock, props.material, props.turretSlots]);

  useEffect(() => {
    if (props.payload) controllerRef.current?.setWorkpiecePayload(props.payload);
  }, [props.payload]);

  useEffect(() => {
    controllerRef.current?.setToolpaths(props.segments);
  }, [props.segments]);

  useEffect(() => {
    controllerRef.current?.setCollisions(props.collisions);
  }, [props.collisions]);

  useEffect(() => {
    const s = props.activeToolState;
    controllerRef.current?.setToolState(s.xRadMm, s.zMm, s.station, s.rpm, s.spindleOn, s.coolantOn);
  }, [props.activeToolState]);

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

  // Metric scale bar rounded nicely (10, 20, 25, 50, 100 mm)
  const rawMm = hud.mmPerPx * 72;
  const scaleMm = rawMm < 15 ? 10 : rawMm < 28 ? 20 : rawMm < 40 ? 25 : rawMm < 80 ? 50 : 100;
  const scaleBarPx = Math.max(36, Math.min(110, scaleMm / Math.max(hud.mmPerPx, 0.01)));

  const xLabel =
    props.machine.xProgrammingMode === 'diameter'
      ? `Ø${(props.activeToolState.xRadMm * 2).toFixed(2)}`
      : `X${props.activeToolState.xRadMm.toFixed(2)}`;

  return (
    <div ref={containerRef} className="relative h-full w-full min-h-0 min-w-0 overflow-hidden bg-[#f4f6f9]">
      <canvas ref={canvasRef} className="h-full w-full outline-none" />

      {/* Top-left minimal viewport context note (NO fake telemetry, NO Tool camera PiP) */}
      <div className="pointer-events-none absolute top-3 left-3 flex flex-col gap-0.5 rounded-lg border border-[#e2e8f0]/90 bg-white/85 px-2.5 py-1.5 backdrop-blur-xs">
        <div className="text-[11px] font-semibold text-[#0f172a]">
          {props.machine.turretSide === 'front' ? es.leftPanel.frontTurret : es.leftPanel.rearTurret}
          {' · '}
          {props.machine.xProgrammingMode === 'diameter' ? es.leftPanel.diameterMode : es.leftPanel.radiusMode}
        </div>
        <div className="text-[11px] text-[#64748b] tabular-nums">
          ISO {props.material.isoGroup} · T{String(props.activeToolState.station).padStart(2, '0')} · {props.material.name}
        </div>
      </div>

      {/* Top-right ViewCube */}
      <div className="pointer-events-none absolute top-3 right-3">
        <ViewCube
          quaternion={hud.quaternion}
          onSelectView={(v) => controllerRef.current?.setQuickView(v)}
        />
      </div>

      {/* Floating discrete WCS coordinate tag at active tool tip */}
      {hud.tipVisible && (
        <div
          className="pointer-events-none absolute -translate-x-1/2 -translate-y-8 rounded-md border border-[#cbd5e1] bg-white/90 px-2 py-0.5 text-[11px] font-medium text-[#0f172a] shadow-xs tabular-nums"
          style={{ left: `${hud.tipScreenX}px`, top: `${hud.tipScreenY}px` }}
        >
          {xLabel} Z{props.activeToolState.zMm.toFixed(2)}
        </div>
      )}

      {/* Bottom-left metric scale bar */}
      <div className="pointer-events-none absolute bottom-3 left-3 flex flex-col gap-0.5 rounded-md border border-[#e2e8f0]/80 bg-white/80 px-2 py-1 text-[10px] font-medium text-[#475569] tabular-nums backdrop-blur-xs">
        <span>{scaleMm} mm</span>
        <div className="h-[2px] bg-[#334155]" style={{ width: `${scaleBarPx}px` }} />
      </div>

      {/* Bottom-center quick views */}
      <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-0.5 rounded-lg border border-[#e2e8f0] bg-white/90 p-0.5 shadow-xs backdrop-blur-xs">
        {(['general', 'cut', 'front', 'top'] as QuickCameraView[]).map((v) => (
          <button
            key={v}
            type="button"
            onClick={() => controllerRef.current?.setQuickView(v)}
            className="rounded-md px-2.5 py-1 text-[11px] font-medium text-[#475569] transition-colors hover:bg-[#eff6ff] hover:text-[#1d4ed8] cursor-pointer"
          >
            {es.views[v]}
          </button>
        ))}
      </div>
    </div>
  );
}
