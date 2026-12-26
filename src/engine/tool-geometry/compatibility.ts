import type { CompatibilityIssue, CompatibilityResult, DecodedIso1832Insert, DecodedIso5608Holder } from './types';

/**
 * Validates physical and normative compatibility between an ISO 1832 insert
 * and an ISO 5608 holder: shape, clearance/polarity, clamping/hole system, and size.
 */
export function validateInsertHolderCompatibility(
  insert: DecodedIso1832Insert,
  holder: DecodedIso5608Holder,
): CompatibilityResult {
  const issues: CompatibilityIssue[] = [];

  // 1. Insert shape match
  if (insert.shapeCode !== holder.shapeCode) {
    issues.push({
      kind: 'shape',
      severity: 'error',
      message: `Forma incompatible: el inserto "${insert.code}" es forma ${insert.shapeCode} (${insert.shapeName}), pero el portaherramientas "${holder.code}" requiere forma ${holder.shapeCode}.`,
    });
  }

  // 2. Clearance angle & polarity match
  if (insert.clearanceCode !== holder.clearanceCode) {
    issues.push({
      kind: 'clearance-polarity',
      severity: 'error',
      message: `Incidencia/polaridad incompatible: el inserto "${insert.code}" es ${insert.clearanceCode} (${insert.clearanceAngleDeg}°, ${insert.polarity === 'negative' ? 'negativo' : 'positivo'}) y el portaherramientas "${holder.code}" espera asiento ${holder.clearanceCode} (${holder.clearanceAngleDeg}°, ${holder.polarity === 'negative' ? 'negativo' : 'positivo'}).`,
    });
  }

  // 3. Clamping system & fixing hole compatibility
  if (!holder.compatibleFixingCodes.includes(insert.fixingCode)) {
    issues.push({
      kind: 'clamping-hole',
      severity: 'error',
      message: `Sujección incompatible: el sistema ${holder.clampingCode} (${holder.clampingName}) admite fijaciones [${holder.compatibleFixingCodes.join(', ')}], pero el inserto "${insert.code}" tiene código "${insert.fixingCode}".`,
    });
  }

  // 4. Pocket size match
  if (insert.sizeCode !== holder.sizeCode) {
    issues.push({
      kind: 'size',
      severity: 'error',
      message: `Tamaño incompatible: el inserto "${insert.code}" es tamaño ${insert.sizeCode} (IC=${insert.IC} mm), mientras el bolsillo del portaherramientas "${holder.code}" es para tamaño ${holder.sizeCode}.`,
    });
  }

  return {
    compatible: issues.length === 0,
    issues,
  };
}
