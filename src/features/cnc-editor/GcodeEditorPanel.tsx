import { Play } from 'lucide-react';
import type { Diagnostic } from '@/engine/gcode-parser';
import { useStrings } from '@/i18n';

export interface ExerciseListItem {
  readonly id: string;
  readonly title: string;
  readonly difficulty: string;
}

interface GcodeEditorPanelProps {
  gcode: string;
  onChange: (next: string) => void;
  onCompile: () => void;
  onSelectExercise: (exerciseId: string) => void;
  exercises: readonly ExerciseListItem[];
  selectedExerciseId?: string;
  dialectTag: string;
  activeLine: number;
  diagnostics: readonly Diagnostic[];
}

export function GcodeEditorPanel({
  gcode,
  onChange,
  onCompile,
  onSelectExercise,
  exercises,
  selectedExerciseId,
  dialectTag,
  activeLine,
  diagnostics,
}: GcodeEditorPanelProps) {
  const s = useStrings();
  const gp = s.panels.gcode;
  const lines = gcode.replace(/\r\n/g, '\n').split('\n');
  const errorLines = new Set(diagnostics.filter((d) => d.severity === 'error').map((d) => d.line));

  return (
    <div className="flex flex-col gap-2.5 text-xs">
      <div className="flex items-center gap-1.5">
        <label htmlFor="gcode-exercise-select" className="sr-only">
          {gp.exerciseLabel}
        </label>
        <select
          id="gcode-exercise-select"
          value={selectedExerciseId ?? exercises[0]?.id ?? ''}
          onChange={(e) => e.target.value && onSelectExercise(e.target.value)}
          className="min-w-0 flex-1 rounded-md border border-[#cbd5e1] bg-white px-2 py-1.5 text-[11px] font-medium text-[#0f172a]"
        >
          {exercises.map((ex) => (
            <option key={ex.id} value={ex.id}>
              [{ex.difficulty}] {ex.title}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={onCompile}
          className="inline-flex shrink-0 items-center gap-1 rounded-md bg-[#2563eb] px-3 py-1.5 text-[11px] font-medium text-white transition-colors hover:bg-[#1d4ed8] cursor-pointer"
        >
          <Play className="h-3 w-3" />
          {gp.compileButton}
        </button>
      </div>

      {/* Editor surface with line gutter */}
      <div className="cad-scroll relative flex min-h-[420px] max-h-[68dvh] overflow-auto rounded-lg border border-[#e2e8f0] bg-[#f8fafc]">
        <div className="select-none border-r border-[#e2e8f0] bg-[#f1f5f9] px-1.5 py-2 text-right font-mono-code text-[11px] leading-5 text-[#64748b] tabular-nums">
          {lines.map((_, idx) => {
            const ln = idx + 1;
            const isActive = ln === activeLine;
            const hasErr = errorLines.has(ln);
            return (
              <div
                key={ln}
                className={`rounded px-1 ${
                  hasErr
                    ? 'bg-[#fee2e2] font-semibold text-[#b91c1c]'
                    : isActive
                      ? 'bg-[#dbeafe] font-semibold text-[#1d4ed8]'
                      : ''
                }`}
              >
                {ln}
              </div>
            );
          })}
        </div>
        <textarea
          value={gcode}
          onChange={(e) => onChange(e.target.value)}
          spellCheck={false}
          aria-label={s.drawer.tabGcode}
          className="font-mono-code min-h-full w-full resize-none bg-transparent px-2.5 py-2 text-[11px] leading-5 text-[#0f172a] outline-none whitespace-pre"
          rows={Math.max(22, lines.length)}
        />
      </div>

      <div className="text-[10px] text-[#64748b]">
        {gp.dialectNote}: <span className="font-medium text-[#334155]">{dialectTag}</span>
      </div>
    </div>
  );
}
