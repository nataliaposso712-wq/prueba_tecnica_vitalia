/**
 * Regla pura de preexistencia (Requirements 5.1, 5.2, 5.4).
 *
 * Se compara la categoría CIE-10 completa de tres caracteres (letra + 2
 * dígitos); nunca solo la letra inicial. "E11.9" -> "E11".
 */

export type EstadoClasificacion = 'AUTORIZADA' | 'EN_AUDITORIA';

export interface ClasificacionPreexistencia {
  estado: EstadoClasificacion;
  motivoRevision: 'PREEXISTENCIA' | null;
}

export function categoriaCie10(diagnostico: string): string {
  return diagnostico.trim().toUpperCase().substring(0, 3);
}

export function esPreexistente(diagnostico: string, preexistencias: readonly string[]): boolean {
  const categoria = categoriaCie10(diagnostico);
  return preexistencias.some((p) => p.trim().toUpperCase() === categoria);
}

export function clasificarPreexistencia(
  diagnostico: string,
  preexistencias: readonly string[],
): ClasificacionPreexistencia {
  return esPreexistente(diagnostico, preexistencias)
    ? { estado: 'EN_AUDITORIA', motivoRevision: 'PREEXISTENCIA' }
    : { estado: 'AUTORIZADA', motivoRevision: null };
}
