import { AlertTriangle, CheckCircle2, XCircle } from 'lucide-react';
import type { Diagnostic } from '@/engine/gcode-parser';
import type { ManufacturingAnalytics } from '@/engine/simulation-controller';
import { useStrings } from '@/i18n';

interface ValidationPanelProps {
  diagnostics: readonly Diagnostic[];
  analytics: ManufacturingAnalytics | null;
  onJumpToSegment?: (segmentIndex: number) => void;
}

export function ValidationPanel({ diagnostics, analytics, onJumpToSegment }: ValidationPanelProps) {
  const s = useStrings();
  const vp = s.panels.validation;
  const collisions = analytics?.collisions ?? [];
  const criticalCount = collisions.filter((c) => c.severity === 'critical').length;
  const parseErrors = diagnostics.filter((d) => d.severity === 'error').length;

  return (
    <div className="flex flex-col gap-3.5 text-xs">
      {/* Summary */}
      <div
        className={`flex items-start gap-2 rounded-lg border p-2.5 ${
          parseErrors > 0 || criticalCount > 0
            ? 'border-[#fecaca] bg-[#fef2f2] text-[#991b1b]'
            : 'border-[#a7f3d0] bg-[#ecfdf5] text-[#065f46]'
        }`}
      >
        {parseErrors > 0 || criticalCount > 0 ? (
          <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
        ) : (
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
        )}
        <div className="text-[11px] leading-snug">
          {parseErrors > 0 || criticalCount > 0
            ? `${vp.issuesFound}: ${parseErrors} parser · ${criticalCount} colisiones`
            : vp.allClear}
        </div>
      </div>

      {/* Parser diagnostics */}
      <section className="space-y-2">
        <h3 className="text-[11px] font-semibold text-[#475569]">
          {vp.diagnosticsTitle} ({diagnostics.length})
        </h3>
        {diagnostics.length === 0 ? (
          <p className="text-[11px] text-[#64748b]">{vp.noDiagnostics}</p>
        ) : (
          <ul className="space-y-1.5">
            {diagnostics.map((d, idx) => (
              <li
                key={`${d.line}-${d.code}-${idx}`}
                className={`rounded-md border px-2.5 py-1.5 text-[11px] ${
                  d.severity === 'error'
                    ? 'border-[#fecaca] bg-[#fef2f2] text-[#991b1b]'
                    : 'border-[#fde68a] bg-[#fffbeb] text-[#92400e]'
                }`}
              >
                <div className="font-semibold tabular-nums">
                  {vp.lineLabel} {d.line} · {d.code}
                </div>
                <div className="mt-0.5 leading-snug">{d.message}</div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Collision events */}
      <section className="space-y-2 border-t border-[#e2e8f0] pt-3">
        <h3 className="text-[11px] font-semibold text-[#475569]">
          {vp.collisionsTitle} ({collisions.length})
        </h3>
        {collisions.length === 0 ? (
          <p className="text-[11px] text-[#64748b]">{vp.noCollisions}</p>
        ) : (
          <ul className="space-y-1.5">
            {collisions.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => onJumpToSegment?.(c.segmentIndex)}
                  className={`w-full rounded-md border px-2.5 py-1.5 text-left text-[11px] transition-colors cursor-pointer ${
                    c.severity === 'critical'
                      ? 'border-[#fecaca] bg-[#fef2f2] text-[#991b1b] hover:bg-[#fee2e2]'
                      : 'border-[#fde68a] bg-[#fffbeb] text-[#92400e] hover:bg-[#fef3c7]'
                  }`}
                >
                  <div className="flex items-center gap-1.5 font-semibold tabular-nums">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    {c.kind} · {vp.lineLabel} {c.line}
                  </div>
                  <div className="mt-0.5 leading-snug">{c.message}</div>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
