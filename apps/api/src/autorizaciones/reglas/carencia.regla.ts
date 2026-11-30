/**
 * Regla pura de carencia (Requirements 4.1, 4.2, 4.3).
 *
 * Solo los servicios del grupo "Imágenes de alta complejidad" tienen carencia.
 * `disponible_desde = antiguedad_reconocida + 90 días` (calendario) y la
 * carencia se considera cumplida EN el día 90 (hoy >= disponible_desde).
 *
 * Opera con fechas `AAAA-MM-DD` (día calendario en Hora_Colombia) y aritmética
 * de días en UTC puro, sin depender de la zona horaria del proceso.
 */

export const GRUPO_IMAGENES_ALTA_COMPLEJIDAD = 'Imágenes de alta complejidad';
export const DIAS_CARENCIA = 90;

export type ResultadoCarencia =
  { enCarencia: false } | { enCarencia: true; disponibleDesde: string };

const FECHA_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Suma `dias` a una fecha `AAAA-MM-DD` y devuelve `AAAA-MM-DD`. */
export function sumarDiasFecha(fecha: string, dias: number): string {
  const m = FECHA_RE.exec(fecha);
  if (!m) {
    throw new Error(`Fecha inválida: ${fecha}`);
  }
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) + dias * 86_400_000;
  return new Date(ms).toISOString().slice(0, 10);
}

/**
 * @param grupo grupo del servicio en el catálogo
 * @param antiguedadReconocida fecha `AAAA-MM-DD`
 * @param hoy fecha actual `AAAA-MM-DD` en Hora_Colombia
 */
export function evaluarCarencia(
  grupo: string,
  antiguedadReconocida: string,
  hoy: string,
): ResultadoCarencia {
  if (grupo !== GRUPO_IMAGENES_ALTA_COMPLEJIDAD) {
    return { enCarencia: false };
  }
  const disponibleDesde = sumarDiasFecha(antiguedadReconocida, DIAS_CARENCIA);
  // Comparación lexicográfica válida para el formato AAAA-MM-DD.
  if (hoy >= disponibleDesde) {
    return { enCarencia: false };
  }
  return { enCarencia: true, disponibleDesde };
}
