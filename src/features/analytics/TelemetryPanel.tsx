import type { ManufacturingAnalytics } from '@/engine/simulation-controller';

interface TelemetryPanelProps {
  analytics: ManufacturingAnalytics | null;
  onExplainFormula: (formulaId: string) => void;
}

interface KpiCell {
  label: string;
  value: string;
  unit: string;
  formulaId?: string;
  tag?: 'Exacta' | 'Aprox.' | 'Empírica';
}

export function TelemetryPanel({ analytics, onExplainFormula }: TelemetryPanelProps) {
  const a = analytics;

  const cuttingKpis: KpiCell[] = [
    { label: 'Velocidad husillo', value: a ? Math.round(a.rpm).toLocaleString('es-CO') : '0', unit: 'rpm', formulaId: 'turning.spindle_rpm', tag: 'Exacta' },
    { label: 'Velocidad de corte', value: a ? a.vcMMin.toFixed(1) : '0.0', unit: 'm/min', formulaId: 'turning.cutting_speed', tag: 'Exacta' },
    { label: 'Avance (f)', value: a ? a.feedMmRev.toFixed(2) : '0.00', unit: 'mm/rev', formulaId: 'turning.feed_rate', tag: 'Exacta' },
    { label: 'Avance lineal (vf)', value: a ? a.feedRateMmMin.toFixed(1) : '0.0', unit: 'mm/min', formulaId: 'turning.feed_rate', tag: 'Exacta' },
    { label: 'MRR instantáneo', value: a ? a.instantMrrCm3Min.toFixed(2) : '0.00', unit: 'cm³/min', formulaId: 'turning.mrr_exact', tag: 'Exacta' },
    { label: 'MRR promedio', value: a ? a.avgMrrCm3Min.toFixed(2) : '0.00', unit: 'cm³/min', formulaId: 'turning.mrr_approx', tag: 'Aprox.' },
  ];

  const stockKpis: KpiCell[] = [
    { label: 'Vol. removido', value: a ? a.removedVolumeCm3.toFixed(2) : '0.00', unit: 'cm³' },
    { label: 'Stock restante', value: a ? a.remainingStockPct.toFixed(1) : '100.0', unit: '%' },
    { label: 'Tiempo ciclo', value: a ? a.cycleTimeSec.toFixed(1) : '0.0', unit: 's', formulaId: 'turning.cutting_time', tag: 'Exacta' },
    { label: 'Corte efectivo', value: a ? a.cuttingTimeSec.toFixed(1) : '0.0', unit: 's' },
    { label: 'Rápidos (G0)', value: a ? a.rapidTimeSec.toFixed(1) : '0.0', unit: 's' },
    { label: 'Cambios herram.', value: a ? String(a.toolChanges) : '0', unit: '' },
  ];

  const estimatedKpis: KpiCell[] = [
    { label: 'Potencia corte (Pc)', value: a ? a.estimatedCuttingPowerKw.toFixed(2) : '0.00', unit: 'kW', formulaId: 'turning.cutting_power', tag: 'Empírica' },
    { label: 'Potencia motor', value: a ? a.estimatedMotorPowerKw.toFixed(2) : '0.00', unit: 'kW', formulaId: 'turning.motor_power', tag: 'Empírica' },
    { label: 'Ra ideal teórico', value: a && a.idealRaUm > 0 ? a.idealRaUm.toFixed(2) : '—', unit: 'µm', formulaId: 'turning.surface_roughness_ra', tag: 'Aprox.' },
    { label: 'Rmax ideal', value: a && a.idealRmaxUm > 0 ? a.idealRmaxUm.toFixed(2) : '—', unit: 'µm', formulaId: 'turning.surface_roughness_rmax', tag: 'Aprox.' },
  ];

  const renderGroup = (title: string, items: KpiCell[]) => (
    <section className="space-y-2 border-b border-[#e2e8f0] pb-3 last:border-b-0 last:pb-0">
      <h3 className="text-[11px] font-semibold text-[#475569]">{title}</h3>
      <div className="grid grid-cols-2 gap-2">
        {items.map((item) => {
          const clickable = Boolean(item.formulaId);
          return (
            <button
              key={item.label}
              type="button"
              disabled={!clickable}
              onClick={() => item.formulaId && onExplainFormula(item.formulaId)}
              className={`rounded-md border border-[#e2e8f0] bg-[#f8fafc] px-2.5 py-2 text-left transition-colors ${
                clickable
                  ? 'cursor-pointer hover:border-[#93c5fd] hover:bg-[#eff6ff]'
                  : 'cursor-default'
              }`}
              title={clickable ? 'Clic para abrir la ecuación en KaTeX' : undefined}
            >
              <div className="flex items-center justify-between gap-1 text-[10px] text-[#64748b]">
                <span className="truncate">{item.label}</span>
                {item.tag && <span className="shrink-0 font-medium text-[#475569]">{item.tag}</span>}
              </div>
              <div className="mt-0.5 text-sm font-semibold text-[#0f172a] tabular-nums">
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
    <div className="flex flex-col gap-3 p-3">
      {renderGroup('Parámetros de corte', cuttingKpis)}
      {renderGroup('Material y tiempos', stockKpis)}
      {renderGroup('Estimaciones etiquetadas (sin sensores ficticios)', estimatedKpis)}
      <p className="rounded-md bg-[#f8fafc] px-2.5 py-2 text-[10px] leading-relaxed text-[#64748b]">
        Haz clic en cualquier indicador marcado (Exacta / Aprox. / Empírica) para inspeccionar su ecuación KaTeX y supuestos físicos.
        No se muestran fuerzas triaxiales, temperaturas ni FFT ficticias.
      </p>
    </div>
  );
}
