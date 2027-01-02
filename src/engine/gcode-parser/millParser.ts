import type { MillIrInstruction, MillIrProgram, SpindleDirection } from '../cnc-ir';
import type { WorkOffsetId } from '../kinematics/frames';
import { inchToMm } from '../kinematics/units';
import type { Diagnostic } from './index';

export const MILL_GCODE_DIALECT_ID = 'rs274-ngc+mill-iso' as const;
export const MILL_GCODE_DIALECT_VERSION = '0.1' as const;

export interface ParseMillOptions {
  readonly allowRotaryAxes?: boolean;
  readonly initialMaxRpm?: number;
  readonly toolCount?: number;
  readonly homePositionMm?: { readonly x: number; readonly y: number; readonly z: number };
}

export interface ParseMillResult {
  readonly program: MillIrProgram;
  readonly diagnostics: readonly Diagnostic[];
  readonly hasErrors: boolean;
}

interface ParsedWord {
  readonly letter: string;
  readonly value: number;
  readonly raw: string;
}

const SUPPORTED_MILL_G = new Set<number>([
  0, 1, 2, 3, 4,
  17, 20, 21, 28,
  40, 41, 42, 43, 43.4, 49,
  54, 55, 56, 57, 58, 59,
  80, 81, 83,
  90, 91, 94, 98, 99,
]);

const SUPPORTED_MILL_M = new Set<number>([0, 1, 2, 3, 4, 5, 6, 8, 9, 30]);

function stripComments(line: string): { code: string; comment: string } {
  let comment = '';
  let cleaned = line.replace(/\(([^)]*)\)/g, (_, inner: string) => {
    comment = comment ? `${comment} ${inner.trim()}` : inner.trim();
    return ' ';
  });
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
  const compact = code.toUpperCase();
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(compact)) !== null) {
    const between = compact.slice(lastIndex, match.index).trim();
    if (between.length > 0) {
      if (between.includes('#')) {
        diagnostics.push({
          line: lineNumber,
          severity: 'error',
          code: 'UNSUPPORTED_MACRO',
          message: `Macros o variables ("${between}") no están soportadas en ${MILL_GCODE_DIALECT_ID} v${MILL_GCODE_DIALECT_VERSION}.`,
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
        message: `Número inválido en "${match[0]}".`,
      });
    } else {
      words.push({ letter, value, raw: match[0] });
    }
    lastIndex = tokenRegex.lastIndex;
  }

  const remainder = compact.slice(lastIndex).trim();
  if (remainder.length > 0 && remainder !== '%') {
    if (remainder.includes('#')) {
      diagnostics.push({
        line: lineNumber,
        severity: 'error',
        code: 'UNSUPPORTED_MACRO',
        message: `Macros o variables ("${remainder}") no están soportadas en ${MILL_GCODE_DIALECT_ID} v${MILL_GCODE_DIALECT_VERSION}.`,
      });
    } else {
      diagnostics.push({
        line: lineNumber,
        severity: 'error',
        code: 'SYNTAX_ERROR',
        message: `Token no reconocido "${remainder}" en la línea ${lineNumber}.`,
      });
    }
  }

  return words;
}

/**
 * Parses explicit milling G-code (`rs274-ngc+mill-iso` v0.1) into canonical mm/rad CNC-IR.
 * Lowers G81/G83 canned drilling cycles cleanly to explicit rapid/linear/retract IR moves.
 * Supports optional A/C rotary axes and G43.4 TCPC when `allowRotaryAxes: true`.
 */
export function parseMillGcode(source: string, options: ParseMillOptions = {}): ParseMillResult {
  const allowRotary = options.allowRotaryAxes ?? false;
  const maxRpm = options.initialMaxRpm ?? 18000;
  const toolCount = options.toolCount ?? 20;
  const home = options.homePositionMm ?? { x: 0, y: 0, z: 60 };

  const diagnostics: Diagnostic[] = [];
  const instructions: MillIrInstruction[] = [];
  const operations: { index: number; label: string; startLine: number; station: number }[] = [];

  let isInches = false;
  let isAbsolute = true;
  let motionModal: 0 | 1 | 2 | 3 = 0;
  let cannedCycle: 'none' | 'G81' | 'G83' = 'none';
  let cannedRetractMode: 'G98' | 'G99' = 'G98';
  let cannedZ = -10;
  let cannedR = 3;
  let cannedQ = 5;
  let initialZBeforeCycle = home.z;

  let curX = home.x;
  let curY = home.y;
  let curZ = home.z;
  let curA = 0; // rad
  let curC = 0; // rad
  let curFeed = 300;
  let curRpm = 0;
  let curSpindleDir: SpindleDirection = 'off';
  let activeStation = 1;
  let pendingTool: number | null = null;
  let opIndex = 0;
  let opLabel = 'Inicio';
  let hasPendingCommentOp = false;

  const toMm = (v: number): number => (isInches ? inchToMm(v) : v);
  const toRad = (deg: number): number => (deg * Math.PI) / 180;

  const ensureOp = (line: number, explicitLabel?: string) => {
    if (explicitLabel) {
      opIndex += 1;
      opLabel = explicitLabel;
      operations.push({ index: opIndex, label: opLabel, startLine: line, station: activeStation });
    } else if (operations.length === 0) {
      opIndex = 1;
      opLabel = `Operación T${String(activeStation).padStart(2, '0')}`;
      operations.push({ index: opIndex, label: opLabel, startLine: line, station: activeStation });
    }
  };

  const pushInst = (inst: MillIrInstruction) => {
    instructions.push(inst);
  };

  const base = (line: number, rawLine: string) => ({
    index: instructions.length,
    line,
    rawLine,
    operationIndex: Math.max(1, opIndex),
    operationLabel: opLabel,
  });

  const emitDrillCycle = (
    line: number,
    rawLine: string,
    tx: number,
    ty: number,
    targetZ: number,
    rPlane: number,
    qPeck: number,
    cycle: 'G81' | 'G83',
  ) => {
    const safeRetractZ = cannedRetractMode === 'G98' ? Math.max(initialZBeforeCycle, rPlane + 2) : rPlane;
    // Rapid to XY hole center at safe retract plane
    pushInst({
      ...base(line, rawLine),
      kind: 'rapid',
      targetX: tx,
      targetY: ty,
      targetZ: Math.max(curZ, safeRetractZ),
      targetA: allowRotary ? curA : undefined,
      targetC: allowRotary ? curC : undefined,
    });
    // Rapid plunge to R plane
    pushInst({
      ...base(line, rawLine),
      kind: 'rapid',
      targetX: tx,
      targetY: ty,
      targetZ: rPlane,
      targetA: allowRotary ? curA : undefined,
      targetC: allowRotary ? curC : undefined,
    });

    if (cycle === 'G81' || qPeck <= 0 || targetZ >= rPlane) {
      pushInst({
        ...base(line, rawLine),
        kind: 'linear',
        targetX: tx,
        targetY: ty,
        targetZ,
        targetA: allowRotary ? curA : undefined,
        targetC: allowRotary ? curC : undefined,
        feedMmMin: Math.max(10, curFeed),
      });
      pushInst({
        ...base(line, rawLine),
        kind: 'rapid',
        targetX: tx,
        targetY: ty,
        targetZ: safeRetractZ,
        targetA: allowRotary ? curA : undefined,
        targetC: allowRotary ? curC : undefined,
      });
    } else {
      // Peck drilling G83 with chip-clearing retract to R plane between pecks
      let depth = rPlane;
      const step = Math.max(0.5, qPeck);
      while (depth > targetZ + 1e-6) {
        const nextDepth = Math.max(targetZ, depth - step);
        pushInst({
          ...base(line, rawLine),
          kind: 'linear',
          targetX: tx,
          targetY: ty,
          targetZ: nextDepth,
          targetA: allowRotary ? curA : undefined,
          targetC: allowRotary ? curC : undefined,
          feedMmMin: Math.max(10, curFeed),
        });
        if (nextDepth > targetZ + 1e-6) {
          pushInst({
            ...base(line, rawLine),
            kind: 'rapid',
            targetX: tx,
            targetY: ty,
            targetZ: rPlane,
            targetA: allowRotary ? curA : undefined,
            targetC: allowRotary ? curC : undefined,
          });
          pushInst({
            ...base(line, rawLine),
            kind: 'rapid',
            targetX: tx,
            targetY: ty,
            targetZ: Math.min(rPlane, nextDepth + 0.8),
            targetA: allowRotary ? curA : undefined,
            targetC: allowRotary ? curC : undefined,
          });
        }
        depth = nextDepth;
      }
      pushInst({
        ...base(line, rawLine),
        kind: 'rapid',
        targetX: tx,
        targetY: ty,
        targetZ: safeRetractZ,
        targetA: allowRotary ? curA : undefined,
        targetC: allowRotary ? curC : undefined,
      });
    }

    curX = tx;
    curY = ty;
    curZ = safeRetractZ;
  };

  const lines = source.replace(/\r\n/g, '\n').split('\n');

  for (let i = 0; i < lines.length; i++) {
    const lineNum = i + 1;
    const rawLine = lines[i];
    const { code, comment } = stripComments(rawLine);

    if (comment && /^(OP\d+|OPERACI[OÓ]N)/i.test(comment.trim())) {
      ensureOp(lineNum, comment.trim());
      hasPendingCommentOp = true;
    }

    if (!code || code === '%') continue;

    const words = tokenizeWords(code, lineNum, diagnostics);
    if (words.length === 0) continue;

    let hasMotionWord = false;
    let isG28 = false;
    let g4DwellSec: number | null = null;
    let gCodeTriggeredCycle = false;

    let wordX: number | null = null;
    let wordY: number | null = null;
    let wordZ: number | null = null;
    let wordA: number | null = null;
    let wordC: number | null = null;
    let wordI: number | null = null;
    let wordJ: number | null = null;
    let wordR: number | null = null;
    let wordQ: number | null = null;
    let wordP: number | null = null;
    let wordS: number | null = null;
    let wordH: number | null = null;
    let wordM6 = false;

    for (const w of words) {
      if (w.letter === 'N') continue;
      if (w.letter === 'G') {
        const gVal = Math.round(w.value * 10) / 10;
        if (!SUPPORTED_MILL_G.has(gVal)) {
          diagnostics.push({
            line: lineNum,
            severity: 'error',
            code: 'UNSUPPORTED_G_CODE',
            message: `Código G${gVal} no soportado en ${MILL_GCODE_DIALECT_ID} v${MILL_GCODE_DIALECT_VERSION}.`,
          });
          continue;
        }
        switch (gVal) {
          case 0:
            motionModal = 0;
            cannedCycle = 'none';
            break;
          case 1:
            motionModal = 1;
            cannedCycle = 'none';
            break;
          case 2:
            motionModal = 2;
            cannedCycle = 'none';
            break;
          case 3:
            motionModal = 3;
            cannedCycle = 'none';
            break;
          case 4:
            g4DwellSec = 0;
            break;
          case 17:
            break;
          case 20:
            isInches = true;
            break;
          case 21:
            isInches = false;
            break;
          case 28:
            isG28 = true;
            break;
          case 40:
            pushInst({ ...base(lineNum, rawLine), kind: 'radius-comp', mode: 'off' });
            break;
          case 41:
            pushInst({ ...base(lineNum, rawLine), kind: 'radius-comp', mode: 'left' });
            break;
          case 42:
            pushInst({ ...base(lineNum, rawLine), kind: 'radius-comp', mode: 'right' });
            break;
          case 43:
            pushInst({ ...base(lineNum, rawLine), kind: 'length-comp', mode: 'on', hOffset: activeStation });
            break;
          case 43.4:
            if (!allowRotary) {
              diagnostics.push({
                line: lineNum,
                severity: 'error',
                code: 'TCPC_NOT_ALLOWED',
                message: 'G43.4 (TCPC 5 ejes) solo está disponible en la fresadora de 5 ejes (Haas UMC-750).',
              });
            } else {
              pushInst({ ...base(lineNum, rawLine), kind: 'length-comp', mode: 'tcpc', hOffset: activeStation });
            }
            break;
          case 49:
            pushInst({ ...base(lineNum, rawLine), kind: 'length-comp', mode: 'off' });
            break;
          case 54:
          case 55:
          case 56:
          case 57:
          case 58:
          case 59:
            pushInst({ ...base(lineNum, rawLine), kind: 'work-offset', offsetId: `G${gVal}` as WorkOffsetId });
            break;
          case 80:
            cannedCycle = 'none';
            break;
          case 81:
            cannedCycle = 'G81';
            initialZBeforeCycle = Math.max(curZ, 20);
            gCodeTriggeredCycle = true;
            break;
          case 83:
            cannedCycle = 'G83';
            initialZBeforeCycle = Math.max(curZ, 20);
            gCodeTriggeredCycle = true;
            break;
          case 90:
            isAbsolute = true;
            break;
          case 91:
            isAbsolute = false;
            break;
          case 94:
            break;
          case 98:
            cannedRetractMode = 'G98';
            break;
          case 99:
            cannedRetractMode = 'G99';
            break;
        }
      } else if (w.letter === 'M') {
        const mVal = Math.round(w.value);
        if (!SUPPORTED_MILL_M.has(mVal)) {
          diagnostics.push({
            line: lineNum,
            severity: 'error',
            code: 'UNSUPPORTED_M_CODE',
            message: `Código M${mVal} no soportado en ${MILL_GCODE_DIALECT_ID} v${MILL_GCODE_DIALECT_VERSION}.`,
          });
          continue;
        }
        if (mVal === 6) {
          wordM6 = true;
        } else if (mVal === 3 || mVal === 4) {
          curSpindleDir = mVal === 3 ? 'cw' : 'ccw';
          pushInst({ ...base(lineNum, rawLine), kind: 'spindle', direction: curSpindleDir, rpm: curRpm });
        } else if (mVal === 5) {
          curSpindleDir = 'off';
          pushInst({ ...base(lineNum, rawLine), kind: 'spindle', direction: 'off', rpm: 0 });
        } else if (mVal === 8) {
          pushInst({ ...base(lineNum, rawLine), kind: 'coolant', enabled: true });
        } else if (mVal === 9) {
          pushInst({ ...base(lineNum, rawLine), kind: 'coolant', enabled: false });
        } else if (mVal === 0 || mVal === 1 || mVal === 2 || mVal === 30) {
          pushInst({ ...base(lineNum, rawLine), kind: 'stop', code: `M${mVal}` as 'M0' | 'M1' | 'M2' | 'M30' });
        }
      } else if (w.letter === 'T') {
        const st = Math.round(w.value);
        if (st < 1 || st > toolCount) {
          diagnostics.push({
            line: lineNum,
            severity: 'error',
            code: 'INVALID_TOOL',
            message: `Estación T${st} fuera del cargador SMTC (1–${toolCount}).`,
          });
        } else {
          pendingTool = st;
        }
      } else if (w.letter === 'S') {
        wordS = w.value;
      } else if (w.letter === 'F') {
        curFeed = Math.max(1, toMm(w.value));
      } else if (w.letter === 'X') {
        wordX = toMm(w.value);
        hasMotionWord = true;
      } else if (w.letter === 'Y') {
        wordY = toMm(w.value);
        hasMotionWord = true;
      } else if (w.letter === 'Z') {
        wordZ = toMm(w.value);
        hasMotionWord = true;
      } else if (w.letter === 'A') {
        if (!allowRotary) {
          diagnostics.push({
            line: lineNum,
            severity: 'error',
            code: 'ROTARY_AXIS_NOT_ALLOWED',
            message: 'Eje rotativo A no disponible en fresadora 3 ejes (Haas VF-2).',
          });
        } else {
          wordA = toRad(w.value);
          hasMotionWord = true;
        }
      } else if (w.letter === 'C') {
        if (!allowRotary) {
          diagnostics.push({
            line: lineNum,
            severity: 'error',
            code: 'ROTARY_AXIS_NOT_ALLOWED',
            message: 'Eje rotativo C no disponible en fresadora 3 ejes (Haas VF-2).',
          });
        } else {
          wordC = toRad(w.value);
          hasMotionWord = true;
        }
      } else if (w.letter === 'I') {
        wordI = toMm(w.value);
      } else if (w.letter === 'J') {
        wordJ = toMm(w.value);
      } else if (w.letter === 'R') {
        wordR = toMm(w.value);
      } else if (w.letter === 'Q') {
        wordQ = toMm(w.value);
      } else if (w.letter === 'P') {
        wordP = w.value;
      } else if (w.letter === 'H') {
        wordH = Math.round(w.value);
      } else if (w.letter === 'K' || w.letter === 'D') {
        // Optional K/D accepted silently for compatibility warnings only
        diagnostics.push({
          line: lineNum,
          severity: 'warning',
          code: 'IGNORED_WORD',
          message: `Palabra ${w.raw} registrada como referencia informativa en v0.1.`,
        });
      } else {
        diagnostics.push({
          line: lineNum,
          severity: 'error',
          code: 'UNSUPPORTED_WORD',
          message: `Palabra "${w.raw}" no soportada en ${MILL_GCODE_DIALECT_ID} v${MILL_GCODE_DIALECT_VERSION}.`,
        });
      }
    }

    if (wordM6) {
      const nextStation = pendingTool ?? activeStation;
      activeStation = nextStation;
      pendingTool = null;
      if (hasPendingCommentOp) {
        hasPendingCommentOp = false;
      } else {
        ensureOp(lineNum, comment && /^(OP\d+|OPERACI[OÓ]N)/i.test(comment.trim()) ? undefined : `Herramienta T${String(activeStation).padStart(2, '0')}`);
      }
      // Update latest op station if comment already created it
      if (operations.length > 0 && operations[operations.length - 1].startLine <= lineNum) {
        operations[operations.length - 1].station = activeStation;
      }
      pushInst({ ...base(lineNum, rawLine), kind: 'tool-change', station: activeStation });
    }

    if (wordH !== null && wordH !== activeStation) {
      // H offset noted cleanly
      pushInst({ ...base(lineNum, rawLine), kind: 'length-comp', mode: 'on', hOffset: wordH });
    }

    if (wordS !== null) {
      curRpm = Math.min(maxRpm, Math.max(0, wordS));
      if (curSpindleDir !== 'off') {
        // Update most recent spindle instruction if same line emitted M3/M4 with S after it
        const last = instructions[instructions.length - 1];
        if (last && last.kind === 'spindle' && last.line === lineNum) {
          instructions[instructions.length - 1] = { ...last, rpm: curRpm };
        } else {
          pushInst({ ...base(lineNum, rawLine), kind: 'spindle', direction: curSpindleDir, rpm: curRpm });
        }
      }
    }

    if (g4DwellSec !== null) {
      const dur = wordP !== null ? (wordP > 20 ? wordP / 1000 : wordP) : 0.5;
      pushInst({ ...base(lineNum, rawLine), kind: 'dwell', durationSec: Math.max(0.05, dur) });
      continue;
    }

    if (isG28) {
      pushInst({
        ...base(lineNum, rawLine),
        kind: 'home',
        targetX: home.x,
        targetY: home.y,
        targetZ: home.z,
        targetA: allowRotary ? 0 : undefined,
        targetC: allowRotary ? 0 : undefined,
      });
      curX = home.x;
      curY = home.y;
      curZ = home.z;
      curA = 0;
      curC = 0;
      continue;
    }

    if (cannedCycle !== 'none' && (gCodeTriggeredCycle || hasMotionWord)) {
      ensureOp(lineNum);
      const tx = wordX !== null ? (isAbsolute ? wordX : curX + wordX) : curX;
      const ty = wordY !== null ? (isAbsolute ? wordY : curY + wordY) : curY;
      if (wordZ !== null) cannedZ = isAbsolute ? wordZ : curZ + wordZ;
      if (wordR !== null) cannedR = wordR;
      if (wordQ !== null) cannedQ = Math.abs(wordQ);
      emitDrillCycle(lineNum, rawLine, tx, ty, cannedZ, cannedR, cannedQ, cannedCycle);
      continue;
    }

    if (!hasMotionWord) continue;

    ensureOp(lineNum);

    const tx = wordX !== null ? (isAbsolute ? wordX : curX + wordX) : curX;
    const ty = wordY !== null ? (isAbsolute ? wordY : curY + wordY) : curY;
    const tz = wordZ !== null ? (isAbsolute ? wordZ : curZ + wordZ) : curZ;
    const ta = wordA !== null ? (isAbsolute ? wordA : curA + wordA) : curA;
    const tc = wordC !== null ? (isAbsolute ? wordC : curC + wordC) : curC;

    if (motionModal === 0) {
      pushInst({
        ...base(lineNum, rawLine),
        kind: 'rapid',
        targetX: tx,
        targetY: ty,
        targetZ: tz,
        targetA: allowRotary ? ta : undefined,
        targetC: allowRotary ? tc : undefined,
      });
    } else if (motionModal === 1) {
      pushInst({
        ...base(lineNum, rawLine),
        kind: 'linear',
        targetX: tx,
        targetY: ty,
        targetZ: tz,
        targetA: allowRotary ? ta : undefined,
        targetC: allowRotary ? tc : undefined,
        feedMmMin: Math.max(10, curFeed),
      });
    } else {
      pushInst({
        ...base(lineNum, rawLine),
        kind: 'arc',
        direction: motionModal === 2 ? 'cw' : 'ccw',
        targetX: tx,
        targetY: ty,
        targetZ: tz,
        iOffset: wordI ?? 0,
        jOffset: wordJ ?? 0,
        radius: wordR ?? undefined,
        feedMmMin: Math.max(10, curFeed),
      });
    }

    curX = tx;
    curY = ty;
    curZ = tz;
    curA = ta;
    curC = tc;
  }

  return {
    program: {
      dialect: MILL_GCODE_DIALECT_ID,
      dialectVersion: MILL_GCODE_DIALECT_VERSION,
      units: 'mm',
      instructions,
      operations,
    },
    diagnostics,
    hasErrors: diagnostics.some((d) => d.severity === 'error'),
  };
}
