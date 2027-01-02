import { useEffect, useState } from 'react';
import { transientBridge } from '@/app/transientStore';
import type { MachineKind } from '@/engine/kinematics/frames';
import type { ManufacturingAnalytics } from '@/engine/simulation-controller';
import { useStrings } from '@/i18n';

interface TelemetryPanelProps {
  machineKind?: MachineKind;
  analytics: ManufacturingAnalytics | null;
  onExplainFormula: (formulaId: string) => void;
}

interface KpiCell {
  label: string;
  value: string;
  unit: string;
  formulaId?: string;
  tag?: 'exact' | 'approximate' | 'empirical';
}

export function TelemetryPanel({
  machineKind = 'lathe',
  analytics,
  onExplainFormula,
}: TelemetryPanelProps) {
  const s = useStrings();
  const [liveAnalytics, setLiveAnalytics] = useState<ManufacturingAnalytics | null>(
    transientBridge.latestAnalytics ?? analytics,
  );

  useEffect(() => {
    if (analytics && !transientBridge.latestAnalytics) {
      setLiveAnalytics(analytics);
    }
    return transientBridge.subscribe(() => {
      setLiveAnalytics(transientBridge.latestAnalytics);
    });
  }, [analytics]);

  const a = liveAnalytics ?? analytics;
  const tp = s.panels.telemetry;
  const isMill = machineKind !== 'lathe';

  const cuttingKpis: KpiCell[] = isMill
    ? [
        { label: tp.spindleRpm, value: a ? Math.round(a.rpm).toLocaleString('es-CO') : '0', unit: 'rpm', formulaId: 'milling.spindle_rpm', tag: 'exact' },
        { label: tp.cuttingSpeed, value: a ? a.vcMMin.toFixed(1) : '0.0', unit: 'm/min', formulaId: 'milling.cutting_speed', tag: 'exact' },
        { label: 'Avance fz', value: a && a.feedPerToothMm ? a.feedPerToothMm.toFixed(3) : '0.000', unit: 'mm/z', formulaId: 'milling.feed_per_tooth', tag: 'exact' },
        { label: tp.feedRate, value: a ? a.feedRateMmMin.toFixed(0) : '0', unit: 'mm/min', formulaId: 'milling.feed_rate', tag: 'exact' },
        { label: tp.mrrInst, value: a ? a.instantMrrCm3Min.toFixed(2) : '0.00', unit: 'cm³/min', formulaId: 'milling.mrr', tag: 'exact' },
        { label: tp.mrrAvg, value: a ? a.avgMrrCm3Min.toFixed(2) : '0.00', unit: 'cm³/min' },
      ]
    : [
        { label: tp.spindleRpm, value: a ? Math.round(a.rpm).toLocaleString('es-CO') : '0', unit: 'rpm', formulaId: 'turning.spindle_rpm', tag: 'exact' },
        { label: tp.cuttingSpeed, value: a ? a.vcMMin.toFixed(1) : '0.0', unit: 'm/min', formulaId: 'turning.cutting_speed', tag: 'exact' },
        { label: tp.feedPerRev, value: a ? a.feedMmRev.toFixed(2) : '0.00', unit: 'mm/rev', formulaId: 'turning.feed_rate', tag: 'exact' },
        { label: tp.feedRate, value: a ? a.feedRateMmMin.toFixed(1) : '0.0', unit: 'mm/min', formulaId: 'turning.feed_rate', tag: 'exact' },
        { label: tp.mrrInst, value: a ? a.instantMrrCm3Min.toFixed(2) : '0.00', unit: 'cm³/min', formulaId: 'turning.mrr_exact', tag: 'exact' },
        { label: tp.mrrAvg, value: a ? a.avgMrrCm3Min.toFixed(2) : '0.00', unit: 'cm³/min', formulaId: 'turning.mrr_approx', tag: 'approximate' },
      ];

  const stockKpis: KpiCell[] = [
    { label: tp.removedVol, value: a ? a.removedVolumeCm3.toFixed(2) : '0.00', unit: 'cm³' },
    { label: tp.remainingStock, value: a ? a.remainingStockPct.toFixed(1) : '100.0', unit: '%' },
    { label: tp.cycleTime, value: a ? a.cycleTimeSec.toFixed(1) : '0.0', unit: 's', formulaId: isMill ? 'milling.cutting_time' : 'turning.cutting_time', tag: 'exact' },
    { label: tp.cutTime, value: a ? a.cuttingTimeSec.toFixed(1) : '0.0', unit: 's' },
    { label: tp.rapidTime, value: a ? a.rapidTimeSec.toFixed(1) : '0.0', unit: 's' },
    { label: tp.toolChanges, value: a ? String(a.toolChanges) : '0', unit: '' },
  ];

  const estimatedKpis: KpiCell[] = isMill
    ? [
        { label: tp.cuttingPower, value: a ? a.estimatedCuttingPowerKw.toFixed(2) : '0.00', unit: 'kW', formulaId: 'milling.cutting_power', tag: 'empirical' },
        { label: tp.motorPower, value: a ? a.estimatedMotorPowerKw.toFixed(2) : '0.00', unit: 'kW', formulaId: 'milling.motor_power', tag: 'empirical' },
        { label: 'Profundidad ap', value: a ? a.depthOfCutMm.toFixed(2) : '0.00', unit: 'mm' },
        { label: 'Filos z', value: a && a.fluteCount ? String(a.fluteCount) : '—', unit: '' },
      ]
    : [
        { label: tp.cuttingPower, value: a ? a.estimatedCuttingPowerKw.toFixed(2) : '0.00', unit: 'kW', formulaId: 'turning.cutting_power', tag: 'empirical' },
        { label: tp.motorPower, value: a ? a.estimatedMotorPowerKw.toFixed(2) : '0.00', unit: 'kW', formulaId: 'turning.motor_power', tag: 'empirical' },
        { label: tp.idealRa, value: a && a.idealRaUm > 0 ? a.idealRaUm.toFixed(2) : '—', unit: 'µm', formulaId: 'turning.surface_roughness_ra', tag: 'approximate' },
        { label: tp.idealRmax, value: a && a.idealRmaxUm > 0 ? a.idealRmaxUm.toFixed(2) : '—', unit: 'µm', formulaId: 'turning.surface_roughness_rmax', tag: 'approximate' },
      ];

  const tagLabel = (tag?: KpiCell['tag']) => {
    if (!tag) return null;
    if (tag === 'exact') return s.status.exact;
    if (tag === 'approximate') return 'Aprox.';
    return 'Empírica';
  };

  const renderGroup = (title: string, items: KpiCell[]) => (
    <section className="space-y-2 border-b border-[#e2e8f0] pb-3.5 last:border-b-0 last:pb-0">
      <h3 className="text-[11px] font-semibold tracking-wide text-[#475569]">{title}</h3>
      <div className="grid grid-cols-2 gap-2">
        {items.map((item) => {
          const clickable = Boolean(item.formulaId);
          return (
            <button
              key={item.label}
              type="button"
              disabled={!clickable}
              onClick={() => item.formulaId && onExplainFormula(item.formulaId)}
              className={`rounded-lg border border-[#e2e8f0] bg-[#f8fafc] px-2.5 py-2 text-left transition-colors ${
                clickable
                  ? 'cursor-pointer hover:border-[#93c5fd] hover:bg-[#eff6ff]'
                  : 'cursor-default'
              }`}
              title={clickable ? tp.clickForFormula : undefined}
            >
              <div className="flex items-center justify-between gap-1 text-[10px] text-[#64748b]">
                <span className="truncate">{item.label}</span>
                {item.tag && <span className="shrink-0 font-medium text-[#475569]">{tagLabel(item.tag)}</span>}
              </div>
              <div className="mt-1 text-sm font-semibold text-[#0f172a] tabular-nums">
                {item.value}{' '}
                <span className="text-[10px] font-normal text-[#64748b]">{item.unit}</span>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );

  return (
    <div className="flex flex-col gap-3.5">
      {renderGroup(tp.groupCutting, cuttingKpis)}
      {renderGroup(tp.groupProgress, stockKpis)}
      {renderGroup(tp.groupEstimates, estimatedKpis)}
      <p className="rounded-lg bg-[#f8fafc] px-3 py-2 text-[10px] leading-relaxed text-[#64748b]">
        {tp.honestyNote}
      </p>
    </div>
  );
}
