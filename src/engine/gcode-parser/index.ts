import type {
  CncIrInstruction,
  CncIrProgram,
  FeedMode,
  SpindleDirection,
  SpindleMode,
  ToolNoseCompMode,
} from '../cnc-ir';
import type { WorkOffsetId, XProgrammingMode } from '../kinematics/frames';
import { inchToMm } from '../kinematics/units';

export const GCODE_DIALECT_ID = 'rs274-ngc+lathe-iso' as const;
export const GCODE_DIALECT_VERSION = '0.1' as const;

export interface Diagnostic {
  readonly line: number;
  readonly severity: 'error' | 'warning';
  readonly code: string;
  readonly message: string;
}

export interface ParseLatheOptions {
  readonly xProgrammingMode?: XProgrammingMode;
  readonly initialMaxRpm?: number;
  readonly homePositionMm?: { readonly x: number; readonly z: number };
  readonly turretStations?: number;
}

export interface ParseLatheResult {
  readonly program: CncIrProgram;
  readonly diagnostics: readonly Diagnostic[];
  readonly hasErrors: boolean;
}

interface ParsedWord {
  readonly letter: string;
  readonly value: number;
  readonly raw: string;
}

const UNSUPPORTED_CANNED_CYCLES = new Map<number, string>([
  [70, 'Ciclo de acabado G70 fuera del dialecto v0.1; programe las pasadas con G0/G1/G2/G3.'],
  [71, 'Ciclo de desbaste G71 fuera del dialecto v0.1; programe las pasadas con G0/G1.'],
  [72, 'Ciclo de refrentado G72 fuera del dialecto v0.1; programe las pasadas con G0/G1.'],
  [76, 'Ciclo de roscado G76 fuera del dialecto v0.1; use pasadas G32/G33 explícitas.'],
  [92, 'Ciclo/definición G92 ambiguo (preajuste o roscado) no soportado en v0.1; use G54–G59 y G32/G33.'],
]);

const SUPPORTED_G_CODES = new Set<number>([
  0, 1, 2, 3, 4,
  18, 20, 21, 28,
  32, 33,
  40, 41, 42,
  50,
  54, 55, 56, 57, 58, 59,
  90, 91, 94, 95, 96, 97,
]);

const SUPPORTED_M_CODES = new Set<number>([0, 1, 2, 3, 4, 5, 8, 9, 30]);

function stripCommentsAndExtractNote(line: string): { code: string; comment: string } {
  let comment = '';
  // Remove inline (...) comments
  let cleaned = line.replace(/\(([^)]*)\)/g, (_, inner: string) => {
    comment = comment ? `${comment} ${inner.trim()}` : inner.trim();
    return ' ';
  });
  // Remove ;... end-of-line comments
  const semiIdx = cleaned.indexOf(';');
  if (semiIdx !== -1) {
    const tail = cleaned.slice(semiIdx + 1).trim();
    comment = comment ? `${comment} ${tail}` : tail;
    cleaned = cleaned.slice(0, semiIdx);
  }
  return { code: cleaned.trim(), comment };
}

function tokenizeWords(code: string, lineNumber: number, diagnostics: Diagnostic[]): ParsedWord[] {
  const words: ParsedWord[] = [];
  const tokenRegex = /([A-Za-z])\s*([+-]?(?:\d+\.?\d*|\.\d+))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  const compact = code.toUpperCase();
  while ((match = tokenRegex.exec(compact)) !== null) {
    const between = compact.slice(lastIndex, match.index).trim();
    if (between.length > 0) {
      if (between.includes('#')) {
        diagnostics.push({
          line: lineNumber,
          severity: 'error',
          code: 'UNSUPPORTED_MACRO',
          message: `Macros o variables ("${between}") no están soportadas en ${GCODE_DIALECT_ID} v${GCODE_DIALECT_VERSION}.`,
        });
      } else {
        diagnostics.push({
          line: lineNumber,
          severity: 'error',
          code: 'SYNTAX_ERROR',
          message: `Token no reconocido "${between}" en la línea ${lineNumber}.`,
        });
      }
    }
    const letter = match[1];
    const value = Number(match[2]);
    if (!Number.isFinite(value)) {
      diagnostics.push({
        line: lineNumber,
        severity: 'error',
        code: 'INVALID_NUMBER',
        message: `Número inválido en palabra "${match[0]}".`,
      });
    } else {
      words.push({ letter, value, raw: match[0] });
    }
    lastIndex = tokenRegex.lastIndex;
  }

  const remainder = compact.slice(lastIndex).trim();
  if (remainder.length > 0 && remainder !== '%') {
    diagnostics.push({
      line: lineNumber,
      severity: 'error',
      code: 'SYNTAX_ERROR',
      message: `Texto inesperado al final del bloque: "${remainder}".`,
    });
  }

  return words;
}

/**
 * Pure rs274-ngc+lathe-iso v0.1 parser & CNC-IR lowerer.
 * Converts G20 inches (1 in = 25.4 mm) ONCE during lowering so IR is strictly canonical mm/s/rpm/rad.
 * Unsupported codes ALWAYS emit explicit line-numbered diagnostics (never ignored silently).
 */
export function parseLatheGcode(source: string, options: ParseLatheOptions = {}): ParseLatheResult {
  const xMode: XProgrammingMode = options.xProgrammingMode ?? 'diameter';
  const maxStations = options.turretStations ?? 12;
  const home = options.homePositionMm ?? { x: 80, z: 140 };

  const diagnostics: Diagnostic[] = [];
  const instructions: CncIrInstruction[] = [];
  const operations: { index: number; label: string; startLine: number; station: number }[] = [];

  // Modal state
  let isInches = false; // G21 default (mm)
  let isIncremental = false; // G90 default (abs)
  let motionCode: 0 | 1 | 2 | 3 | 32 | 33 = 0;
  let feedMode: FeedMode = 'mm-per-rev'; // G95 typical lathe default
  let feedValue = 0.2;
  let spindleMode: SpindleMode = 'rpm'; // G97 default
  let spindleDir: SpindleDirection = 'off';
  let spindleSpeedValue = 0;
  let maxRpm = options.initialMaxRpm ?? 3500;
  let activeComp: ToolNoseCompMode = 'off';
  let activeOffset: WorkOffsetId = 'G54';
  let currentStation = 1;
  let currentX = home.x; // radial mm
  let currentZ = home.z; // axial mm
  let operationIndex = 0;
  let pendingCommentLabel = '';

  const lenToMm = (val: number): number => (isInches ? inchToMm(val) : val);
  const feedToMm = (val: number): number => (isInches ? inchToMm(val) : val);
  const xWordToRadiusMm = (val: number): number => {
    const mm = lenToMm(val);
    return xMode === 'diameter' ? mm / 2 : mm;
  };
  const xDeltaToRadiusMm = (val: number): number => {
    const mm = lenToMm(val);
    return xMode === 'diameter' ? mm / 2 : mm;
  };

  const pushOp = (label: string, startLine: number, station: number): void => {
    operationIndex = operations.length;
    operations.push({ index: operationIndex, label, startLine, station });
  };

  const lines = source.replace(/\r\n/g, '\n').split('\n');

  for (let i = 0; i < lines.length; i++) {
    const lineNum = i + 1;
    const rawLine = lines[i];
    const { code, comment } = stripCommentsAndExtractNote(rawLine);

    if (comment && !code) {
      // Remember standalone operation comment for the next tool change / motion
      if (/^[A-Za-zÁÉÍÓÚáéíóú0-9]/.test(comment) && comment.length <= 48) {
        pendingCommentLabel = comment;
      }
      continue;
    }

    if (!code || code === '%') continue;

    if (code.toUpperCase().startsWith('O') && /^O\d+/i.test(code.trim())) {
      // Program number label (e.g., O0001)
      continue;
    }

    if (code.includes('#')) {
      diagnostics.push({
        line: lineNum,
        severity: 'error',
        code: 'UNSUPPORTED_MACRO',
        message: `Macros o variables ("${code}") no están soportadas en ${GCODE_DIALECT_ID} v${GCODE_DIALECT_VERSION}.`,
      });
      continue;
    }

    const words = tokenizeWords(code, lineNum, diagnostics);
    if (words.length === 0) continue;

    let hasG50 = false;
    let hasG04 = false;
    let hasG28 = false;
    let explicitMotionThisBlock: 0 | 1 | 2 | 3 | 32 | 33 | null = null;
    let spindleChangeThisBlock = false;
    let spindleModeChanged = false;
    let coolantChange: boolean | null = null;
    let stopCode: 'M0' | 'M1' | 'M2' | 'M30' | null = null;
    let compChanged: ToolNoseCompMode | null = null;
    let offsetChanged: WorkOffsetId | null = null;
    let toolWord: { station: number; offset: number } | null = null;

    let xWord: number | undefined;
    let zWord: number | undefined;
    let uWord: number | undefined;
    let wWord: number | undefined;
    let iWord: number | undefined;
    let kWord: number | undefined;
    let rWord: number | undefined;
    let fWord: number | undefined;
    let sWord: number | undefined;
    let pWord: number | undefined;

    for (const w of words) {
      switch (w.letter) {
        case 'N':
          break; // Line number label
        case 'G': {
          const g = Math.round(w.value);
          if (Math.abs(g - w.value) > 1e-6) {
            diagnostics.push({
              line: lineNum,
              severity: 'error',
              code: 'UNSUPPORTED_GCODE',
              message: `Código G decimal "${w.raw}" no soportado en ${GCODE_DIALECT_ID} v${GCODE_DIALECT_VERSION}.`,
            });
            break;
          }
          const cannedMsg = UNSUPPORTED_CANNED_CYCLES.get(g);
          if (cannedMsg) {
            diagnostics.push({
              line: lineNum,
              severity: 'error',
              code: `UNSUPPORTED_G${g}`,
              message: cannedMsg,
            });
            break;
          }
          if (!SUPPORTED_G_CODES.has(g)) {
            if (g === 17 || g === 19 || g === 43) {
              diagnostics.push({
                line: lineNum,
                severity: 'error',
                code: `MILL_ONLY_G${g}`,
                message: `El código G${g} corresponde a fresado (Fase 3+) y no aplica en torno (plano G18).`,
              });
            } else {
              diagnostics.push({
                line: lineNum,
                severity: 'error',
                code: `UNKNOWN_G${g}`,
                message: `Código G${g} no soportado en el dialecto ${GCODE_DIALECT_ID} v${GCODE_DIALECT_VERSION}.`,
              });
            }
            break;
          }
          switch (g) {
            case 0:
            case 1:
            case 2:
            case 3:
            case 32:
            case 33:
              motionCode = g;
              explicitMotionThisBlock = g;
              break;
            case 4:
              hasG04 = true;
              break;
            case 18:
              break; // Active lathe plane ZX
            case 20:
              isInches = true;
              break;
            case 21:
              isInches = false;
              break;
            case 28:
              hasG28 = true;
              break;
            case 40:
              activeComp = 'off';
              compChanged = 'off';
              break;
            case 41:
              activeComp = 'left';
              compChanged = 'left';
              break;
            case 42:
              activeComp = 'right';
              compChanged = 'right';
              break;
            case 50:
              hasG50 = true;
              break;
            case 54:
            case 55:
            case 56:
            case 57:
            case 58:
            case 59:
              activeOffset = `G${g}` as WorkOffsetId;
              offsetChanged = activeOffset;
              break;
            case 90:
              isIncremental = false;
              break;
            case 91:
              isIncremental = true;
              break;
            case 94:
              feedMode = 'mm-per-min';
              break;
            case 95:
              feedMode = 'mm-per-rev';
              break;
            case 96:
              spindleMode = 'css';
              spindleModeChanged = true;
              break;
            case 97:
              spindleMode = 'rpm';
              spindleModeChanged = true;
              break;
          }
          break;
        }
        case 'M': {
          const m = Math.round(w.value);
          if (!SUPPORTED_M_CODES.has(m)) {
            if (m === 6) {
              diagnostics.push({
                line: lineNum,
                severity: 'error',
                code: 'MILL_ONLY_M6',
                message: 'En torno CNC use Txxmm (ej. T0101) para cambiar de herramienta; M6 Txx está reservado para fresado.',
              });
            } else if (m === 98 || m === 99) {
              diagnostics.push({
                line: lineNum,
                severity: 'error',
                code: `UNSUPPORTED_M${m}`,
                message: `Subprogramas (M${m}) fuera del primer corte (${GCODE_DIALECT_ID} v${GCODE_DIALECT_VERSION}).`,
              });
            } else {
              diagnostics.push({
                line: lineNum,
                severity: 'error',
                code: `UNKNOWN_M${m}`,
                message: `Código M${m} no soportado en el dialecto ${GCODE_DIALECT_ID} v${GCODE_DIALECT_VERSION}.`,
              });
            }
            break;
          }
          if (m === 0 || m === 1 || m === 2 || m === 30) {
            stopCode = `M${m}` as 'M0' | 'M1' | 'M2' | 'M30';
            if (m === 2 || m === 30) {
              spindleDir = 'off';
              spindleChangeThisBlock = true;
              coolantChange = false;
            }
          } else if (m === 3) {
            spindleDir = 'cw';
            spindleChangeThisBlock = true;
          } else if (m === 4) {
            spindleDir = 'ccw';
            spindleChangeThisBlock = true;
          } else if (m === 5) {
            spindleDir = 'off';
            spindleChangeThisBlock = true;
          } else if (m === 8) {
            coolantChange = true;
          } else if (m === 9) {
            coolantChange = false;
          }
          break;
        }
        case 'T': {
          const digits = w.raw.slice(1).trim();
          const tInt = Math.round(w.value);
          if (digits.length >= 3) {
            const station = Math.floor(tInt / 100);
            const offset = tInt % 100;
            if (station < 1 || station > maxStations) {
              diagnostics.push({
                line: lineNum,
                severity: 'error',
                code: 'INVALID_TOOL_STATION',
                message: `Estación de torreta inválida T${digits}: debe estar entre 01 y ${String(maxStations).padStart(2, '0')}.`,
              });
            } else {
              toolWord = { station, offset };
            }
          } else if (tInt >= 1 && tInt <= maxStations) {
            diagnostics.push({
              line: lineNum,
              severity: 'warning',
              code: 'SHORT_TOOL_CODE',
              message: `Se recomienda formato Txxmm en torno (ej. T0${tInt}0${tInt}); se asumió corrector ${tInt}.`,
            });
            toolWord = { station: tInt, offset: tInt };
          } else {
            diagnostics.push({
              line: lineNum,
              severity: 'error',
              code: 'INVALID_TOOL_CODE',
              message: `Código de herramienta inválido: ${w.raw}.`,
            });
          }
          break;
        }
        case 'X': xWord = w.value; break;
        case 'Z': zWord = w.value; break;
        case 'U': uWord = w.value; break;
        case 'W': wWord = w.value; break;
        case 'I': iWord = w.value; break;
        case 'K': kWord = w.value; break;
        case 'R': rWord = w.value; break;
        case 'F': fWord = w.value; break;
        case 'S': sWord = w.value; break;
        case 'P': pWord = w.value; break;
        default:
          diagnostics.push({
            line: lineNum,
            severity: 'error',
            code: 'UNKNOWN_WORD',
            message: `Palabra "${w.raw}" no soportada en ${GCODE_DIALECT_ID} v${GCODE_DIALECT_VERSION}.`,
          });
      }
    }

    const base = (opIdx = operationIndex) => ({
      index: instructions.length,
      line: lineNum,
      rawLine,
      operationIndex: opIdx,
      operationLabel: operations[opIdx]?.label ?? 'Inicio',
    });

    if (offsetChanged) {
      instructions.push({ ...base(), kind: 'work-offset', offsetId: offsetChanged });
    }

    if (toolWord) {
      currentStation = toolWord.station;
      const opLabel = pendingCommentLabel || comment || `T${String(toolWord.station).padStart(2, '0')} · Op ${operations.length + 1}`;
      pendingCommentLabel = '';
      pushOp(opLabel, lineNum, toolWord.station);
      instructions.push({
        ...base(operationIndex),
        kind: 'tool-change',
        station: toolWord.station,
        offsetNumber: toolWord.offset,
      });
    } else if (operations.length === 0 && (explicitMotionThisBlock !== null || spindleChangeThisBlock)) {
      pushOp(pendingCommentLabel || comment || 'Preparación', lineNum, currentStation);
      pendingCommentLabel = '';
    }

    if (hasG50 && sWord !== undefined) {
      if (sWord <= 0) {
        diagnostics.push({
          line: lineNum,
          severity: 'error',
          code: 'INVALID_G50_RPM',
          message: 'G50 S... requiere un límite máximo de RPM positivo.',
        });
      } else {
        maxRpm = sWord;
        spindleChangeThisBlock = true;
      }
    } else if (sWord !== undefined) {
      if (sWord < 0) {
        diagnostics.push({
          line: lineNum,
          severity: 'error',
          code: 'INVALID_SPINDLE_SPEED',
          message: 'El valor de velocidad S no puede ser negativo.',
        });
      } else {
        spindleSpeedValue = sWord;
        spindleChangeThisBlock = true;
      }
    }

    if (spindleChangeThisBlock || spindleModeChanged) {
      if (spindleMode === 'css' && spindleDir !== 'off' && maxRpm <= 0) {
        diagnostics.push({
          line: lineNum,
          severity: 'warning',
          code: 'G96_WITHOUT_G50',
          message: 'G96 activo sin G50 S... previo; se aplicará el límite máximo de la máquina.',
        });
      }
      instructions.push({
        ...base(),
        kind: 'spindle',
        direction: spindleDir,
        mode: spindleMode,
        value: spindleSpeedValue,
        maxRpm,
      });
    }

    if (coolantChange !== null) {
      instructions.push({ ...base(), kind: 'coolant', enabled: coolantChange });
    }

    if (compChanged !== null) {
      instructions.push({ ...base(), kind: 'nose-comp', mode: compChanged });
    }

    if (fWord !== undefined) {
      if (fWord <= 0) {
        diagnostics.push({
          line: lineNum,
          severity: 'error',
          code: 'INVALID_FEED',
          message: 'El avance F debe ser estrictamente positivo.',
        });
      } else {
        feedValue = feedToMm(fWord);
      }
    }

    if (hasG04) {
      const durationSec = pWord !== undefined ? pWord : xWord !== undefined ? xWord : 0.5;
      if (durationSec < 0) {
        diagnostics.push({
          line: lineNum,
          severity: 'error',
          code: 'INVALID_DWELL',
          message: 'El tiempo de espera G4 no puede ser negativo.',
        });
      } else {
        instructions.push({ ...base(), kind: 'dwell', durationSec });
      }
      continue;
    }

    if (hasG28) {
      currentX = home.x;
      currentZ = home.z;
      instructions.push({ ...base(), kind: 'home', targetX: home.x, targetZ: home.z });
      continue;
    }

    const hasAxisMove = xWord !== undefined || zWord !== undefined || uWord !== undefined || wWord !== undefined;
    if (hasAxisMove && !hasG50) {
      let targetX = currentX;
      let targetZ = currentZ;

      if (xWord !== undefined) {
        targetX = isIncremental ? currentX + xDeltaToRadiusMm(xWord) : xWordToRadiusMm(xWord);
      }
      if (uWord !== undefined) {
        targetX = currentX + xDeltaToRadiusMm(uWord);
      }
      if (zWord !== undefined) {
        targetZ = isIncremental ? currentZ + lenToMm(zWord) : lenToMm(zWord);
      }
      if (wWord !== undefined) {
        targetZ = currentZ + lenToMm(wWord);
      }

      if (motionCode === 0) {
        instructions.push({ ...base(), kind: 'rapid', targetX, targetZ });
      } else if (motionCode === 1) {
        instructions.push({
          ...base(),
          kind: 'linear',
          targetX,
          targetZ,
          feed: feedValue,
          feedMode,
        });
      } else if (motionCode === 2 || motionCode === 3) {
        const iMm = iWord !== undefined ? lenToMm(iWord) : 0;
        const kMm = kWord !== undefined ? lenToMm(kWord) : 0;
        const rMm = rWord !== undefined ? lenToMm(rWord) : undefined;
        if (iWord === undefined && kWord === undefined && rWord === undefined) {
          diagnostics.push({
            line: lineNum,
            severity: 'error',
            code: 'ARC_MISSING_CENTER',
            message: `G${motionCode} requiere centro (I, K) o radio (R).`,
          });
        } else {
          instructions.push({
            ...base(),
            kind: 'arc',
            direction: motionCode === 2 ? 'cw' : 'ccw',
            targetX,
            targetZ,
            iOffset: iMm,
            kOffset: kMm,
            radius: rMm,
            feed: feedValue,
            feedMode,
          });
        }
      } else if (motionCode === 32 || motionCode === 33) {
        // Threading lead comes from F (or K in some ISO variants)
        const lead = fWord !== undefined ? lenToMm(fWord) : kWord !== undefined ? lenToMm(kWord) : feedValue;
        if (lead <= 0) {
          diagnostics.push({
            line: lineNum,
            severity: 'error',
            code: 'INVALID_THREAD_LEAD',
            message: `G${motionCode} requiere un paso de rosca F/K > 0 mm/rev.`,
          });
        } else if (spindleDir === 'off' || spindleSpeedValue <= 0) {
          diagnostics.push({
            line: lineNum,
            severity: 'error',
            code: 'THREAD_WITHOUT_SPINDLE',
            message: `G${motionCode} requiere el husillo girando (M3/M4 con S > 0) para sincronizar avance/rev = paso.`,
          });
        } else {
          if (spindleMode === 'css') {
            diagnostics.push({
              line: lineNum,
              severity: 'warning',
              code: 'THREAD_WITH_G96',
              message: `Se recomienda G97 (RPM fijas) en roscado G${motionCode} para mantener sincronía exacta de paso.`,
            });
          }
          instructions.push({
            ...base(),
            kind: 'thread',
            targetX,
            targetZ,
            leadMmPerRev: lead,
            code: motionCode === 32 ? 'G32' : 'G33',
          });
        }
      }

      currentX = targetX;
      currentZ = targetZ;
    }

    if (stopCode) {
      instructions.push({ ...base(), kind: 'stop', code: stopCode });
    }
  }

  // Silence unused variable lint for activeComp while keeping modal tracking ready
  void activeComp;
  void activeOffset;

  return {
    program: {
      dialect: GCODE_DIALECT_ID,
      dialectVersion: GCODE_DIALECT_VERSION,
      units: 'mm',
      instructions,
      operations,
    },
    diagnostics,
    hasErrors: diagnostics.some((d) => d.severity === 'error'),
  };
}

export * from './millParser';
