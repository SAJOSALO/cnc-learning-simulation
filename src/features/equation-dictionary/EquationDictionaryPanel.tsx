import { useEffect, useMemo, useState } from 'react';
import katex from 'katex';
import { defaultFormulaRegistry, type FormulaEntry } from '@/engine/formulas';
import type { ManufacturingAnalytics } from '@/engine/simulation-controller';

import type { MachineKind } from '@/engine/kinematics/frames';

interface EquationDictionaryPanelProps {
  machineKind?: MachineKind;
  analytics: ManufacturingAnalytics | null;
  focusedFormulaId: string | null;
  onClearFocus?: () => void;
}

function getLiveVariableValue(
  liveSource: string,
  analytics: ManufacturingAnalytics | null,
  fallback: number,
): number {
  if (!analytics) return fallback;
  switch (liveSource) {
    case 'telemetry.vcMMin': return analytics.vcMMin > 0 ? analytics.vcMMin : fallback;
    case 'telemetry.activeDiameterMm': return analytics.activeDiameterMm > 0 ? analytics.activeDiameterMm : fallback;
    case 'telemetry.rpm': return analytics.rpm > 0 ? analytics.rpm : fallback;
    case 'telemetry.feedMmRev': return analytics.feedMmRev > 0 ? analytics.feedMmRev : fallback;
    case 'telemetry.feedRateMmMin': return analytics.feedRateMmMin > 0 ? analytics.feedRateMmMin : fallback;
    case 'telemetry.feedPerToothMm': return analytics.feedPerToothMm && analytics.feedPerToothMm > 0 ? analytics.feedPerToothMm : fallback;
    case 'telemetry.fluteCount': return analytics.fluteCount && analytics.fluteCount > 0 ? analytics.fluteCount : fallback;
    case 'telemetry.radialEngagementMm': return analytics.radialEngagementMm && analytics.radialEngagementMm > 0 ? analytics.radialEngagementMm : fallback;
    case 'telemetry.cutLengthMm': return analytics.cutLengthMm && analytics.cutLengthMm > 0 ? analytics.cutLengthMm : fallback;
    case 'telemetry.depthOfCutMm': return analytics.depthOfCutMm > 0 ? analytics.depthOfCutMm : fallback;
    case 'telemetry.noseRadiusMm': return analytics.noseRadiusMm > 0 ? analytics.noseRadiusMm : fallback;
    case 'telemetry.kcMpa': return analytics.kcMpa > 0 ? analytics.kcMpa : fallback;
    case 'telemetry.estimatedCuttingPowerKw': return analytics.estimatedCuttingPowerKw > 0 ? analytics.estimatedCuttingPowerKw : fallback;
    case 'telemetry.machineEfficiency': return analytics.machineEfficiency > 0 ? analytics.machineEfficiency : fallback;
    case 'telemetry.instantMrrCm3Min': return analytics.instantMrrCm3Min > 0 ? analytics.instantMrrCm3Min : fallback;
    case 'telemetry.d0Mm': return analytics.activeDiameterMm + analytics.depthOfCutMm * 2 || fallback;
    case 'telemetry.dfMm': return analytics.activeDiameterMm || fallback;
    default: return fallback;
  }
}

const STATUS_LABEL: Record<FormulaEntry['modelStatus'], string> = {
  exact: 'Exacta',
  approximate: 'Aproximada ideal',
  'empirical-reference': 'Referencia empírica',
};

const STATUS_CLASS: Record<FormulaEntry['modelStatus'], string> = {
  exact: 'text-[#059669] bg-[#ecfdf5] border-[#a7f3d0]',
  approximate: 'text-[#1d4ed8] bg-[#eff6ff] border-[#bfdbfe]',
  'empirical-reference': 'text-[#b45309] bg-[#fffbeb] border-[#fde68a]',
};

function KatexFormula({ latex }: { latex: string }) {
  const html = useMemo(() => {
    try {
      return katex.renderToString(latex, { throwOnError: false, displayMode: true });
    } catch {
      return latex;
    }
  }, [latex]);

  return (
    <div
      className="overflow-x-auto py-1 text-center text-[13px]"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

export function EquationDictionaryPanel({
  machineKind = 'lathe',
  analytics,
  focusedFormulaId,
}: EquationDictionaryPanelProps) {
  const formulas = useMemo(() => defaultFormulaRegistry.listByMachine(machineKind), [machineKind]);
  const [selectedId, setSelectedId] = useState<string>(focusedFormulaId ?? formulas[0].id);
  const [whatIfMode, setWhatIfMode] = useState(false);
  const [overrides, setOverrides] = useState<Record<string, Record<string, number>>>({});

  useEffect(() => {
    if (focusedFormulaId) {
      setSelectedId(focusedFormulaId);
    } else if (!formulas.some((f) => f.id === selectedId)) {
      setSelectedId(formulas[0].id);
    }
  }, [focusedFormulaId, formulas, selectedId]);

  const activeFormula = formulas.find((f) => f.id === selectedId) ?? formulas[0];

  const currentInputs = useMemo(() => {
    const out: Record<string, number> = {};
    const custom = overrides[activeFormula.id] ?? {};
    for (const v of activeFormula.variables) {
      out[v.key] = whatIfMode
        ? (custom[v.key] ?? getLiveVariableValue(v.liveSource, analytics, v.defaultValue))
        : getLiveVariableValue(v.liveSource, analytics, v.defaultValue);
    }
    return out;
  }, [activeFormula, analytics, whatIfMode, overrides]);

  const evaluation = useMemo(() => {
    try {
      return { value: activeFormula.evaluate(currentInputs), error: null as string | null };
    } catch (e) {
      return { value: null, error: e instanceof Error ? e.message : String(e) };
    }
  }, [activeFormula, currentInputs]);

  const setSlider = (key: string, value: number) => {
    setWhatIfMode(true);
    setOverrides((prev) => ({
      ...prev,
      [activeFormula.id]: {
        ...(prev[activeFormula.id] ?? currentInputs),
        [key]: value,
      },
    }));
  };

  return (
    <div className="flex flex-col gap-3 p-3 text-xs">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor="formula-select" className="text-[11px] font-medium text-[#475569]">
          Ecuación
        </label>
        <button
          type="button"
          onClick={() => {
            if (whatIfMode) {
              setWhatIfMode(false);
            } else {
              setOverrides((prev) => ({ ...prev, [activeFormula.id]: { ...currentInputs } }));
              setWhatIfMode(true);
            }
          }}
          className={`rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors cursor-pointer ${
            whatIfMode
              ? 'border-[#2563eb] bg-[#eff6ff] text-[#1d4ed8]'
              : 'border-[#cbd5e1] bg-white text-[#475569] hover:bg-[#f8fafc]'
          }`}
        >
          {whatIfMode ? 'Modo What-If' : 'En vivo'}
        </button>
      </div>

      <select
        id="formula-select"
        value={activeFormula.id}
        onChange={(e) => setSelectedId(e.target.value)}
        className="w-full rounded-md border border-[#cbd5e1] bg-white px-2.5 py-1.5 text-xs font-medium text-[#0f172a] focus:border-[#2563eb] focus:outline-none"
      >
        {formulas.map((f) => (
          <option key={f.id} value={f.id}>
            {f.title}
          </option>
        ))}
      </select>

      {/* Formula Card */}
      <div className="rounded-lg border border-[#e2e8f0] bg-[#f8fafc] p-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-[#0f172a]">{activeFormula.title}</h3>
          <span
            className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-medium ${STATUS_CLASS[activeFormula.modelStatus]}`}
          >
            {STATUS_LABEL[activeFormula.modelStatus]}
          </span>
        </div>

        <KatexFormula latex={activeFormula.latex} />

        <div className="mt-2 flex items-baseline justify-between border-t border-[#e2e8f0] pt-2">
          <span className="text-[11px] text-[#64748b]">
            {whatIfMode ? 'Resultado What-If' : 'Sustitución en vivo'}
          </span>
          {evaluation.error ? (
            <span className="text-[11px] font-medium text-[#dc2626]">{evaluation.error}</span>
          ) : (
            <span className="text-sm font-semibold text-[#0f172a] tabular-nums">
              {evaluation.value !== null ? evaluation.value.toFixed(evaluation.value < 10 ? 3 : 2) : '—'}{' '}
              <span className="text-[11px] font-normal text-[#64748b]">{activeFormula.resultUnit}</span>
            </span>
          )}
        </div>
      </div>

      {/* Variables / What-If sliders */}
      <div className="flex flex-col gap-2.5">
        {activeFormula.variables.map((v) => {
          const val = currentInputs[v.key] ?? v.defaultValue;
          return (
            <div key={v.key} className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-medium text-[#334155]">
                  {v.label} ({v.key})
                </span>
                <span className="font-semibold text-[#0f172a] tabular-nums">
                  {val.toFixed(v.step < 0.1 ? 2 : v.step < 1 ? 1 : 0)} {v.unit}
                </span>
              </div>
              <input
                type="range"
                min={v.min}
                max={v.max}
                step={v.step}
                value={Math.min(v.max, Math.max(v.min, val))}
                onChange={(e) => setSlider(v.key, Number(e.target.value))}
                className="h-1.5 w-full cursor-pointer accent-[#2563eb]"
                aria-label={`${v.label} (${v.unit})`}
              />
            </div>
          );
        })}
      </div>

      {/* Intuition & Assumptions */}
      <div className="space-y-2 border-t border-[#e2e8f0] pt-2.5 text-[11px] leading-relaxed text-[#475569]">
        <p>
          <strong className="text-[#0f172a]">Intuición:</strong> {activeFormula.intuition}
        </p>
        <div>
          <strong className="text-[#0f172a]">Supuestos:</strong>
          <ul className="mt-1 list-disc space-y-0.5 pl-4">
            {activeFormula.assumptions.map((a, idx) => (
              <li key={idx}>{a}</li>
            ))}
          </ul>
        </div>
        <p className="text-[10px] text-[#64748b]">
          <strong>Ref.:</strong> {activeFormula.reference}
        </p>
      </div>
    </div>
  );
}
