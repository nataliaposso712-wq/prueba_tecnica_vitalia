import { DateTime } from 'luxon';

/**
 * Utilidades de fecha en Hora_Colombia (America/Bogota, UTC-5 todo el año, sin DST).
 * Toda lógica de negocio con fechas (vigencia, carencia, día del listado) debe pasar
 * por aquí y no usar `Date` ni UTC directamente (Requirements 3.3, 10.2).
 */

export const ZONA_COLOMBIA = 'America/Bogota';

/** Reloj inyectable para poder fijar "ahora" en pruebas. */
export interface Reloj {
  ahora(): Date;
}

export const relojSistema: Reloj = { ahora: () => new Date() };

export interface AnioVigencia {
  /** Primer instante de la vigencia (00:00:00.000 Hora_Colombia del aniversario). */
  inicio: Date;
  /** Último instante de la vigencia (inicio + 1 año - 1 ms). */
  fin: Date;
}

/** Convierte un instante a DateTime en Hora_Colombia. */
function enColombia(instante: Date): DateTime {
  return DateTime.fromJSDate(instante, { zone: ZONA_COLOMBIA });
}

/** Instante actual según el reloj dado. */
export function ahoraColombia(reloj: Reloj = relojSistema): DateTime {
  return enColombia(reloj.ahora());
}

/** Día calendario (yyyy-MM-dd) del instante en Hora_Colombia. */
export function diaCalendarioColombia(instante: Date): string {
  return enColombia(instante).toFormat('yyyy-MM-dd');
}

/** Día calendario actual (yyyy-MM-dd) en Hora_Colombia. */
export function hoyColombia(reloj: Reloj = relojSistema): string {
  return diaCalendarioColombia(reloj.ahora());
}

/** Interpreta 'yyyy-MM-dd' como las 00:00 de ese día en Hora_Colombia. */
export function inicioDelDiaColombia(dia: string): Date {
  const dt = DateTime.fromISO(dia, { zone: ZONA_COLOMBIA }).startOf('day');
  if (!dt.isValid) {
    throw new Error(`Fecha inválida: ${dia}`);
  }
  return dt.toJSDate();
}

/** Suma `dias` (puede ser negativo) en días calendario de Hora_Colombia. */
export function sumarDias(instante: Date, dias: number): Date {
  return enColombia(instante).plus({ days: dias }).toJSDate();
}

/**
 * Año de vigencia que contiene `referencia`, anclado al aniversario de `inicioPoliza`
 * ('yyyy-MM-dd').
 *
 * Lógica:
 *  1. Se toma el aniversario del año calendario de la referencia (mismo mes/día que
 *     inicio_poliza, a las 00:00 Hora_Colombia).
 *  2. Si la referencia es anterior a ese aniversario, la vigencia empezó el aniversario
 *     del año previo; si no, empezó este año.
 *  3. La vigencia termina un milisegundo antes del siguiente aniversario, así
 *     inicio <= referencia < fin + 1 ms y no hay huecos ni solapes entre años.
 *
 * Todo se evalúa en Hora_Colombia: una orden a las 23:00 del día anterior al aniversario
 * pertenece al año previo aunque en UTC ya sea el día del aniversario (Requirements 3.2, 3.3, 7.4).
 * Un aniversario 29-feb se traslada al 28-feb en años no bisiestos.
 */
export function anioVigencia(inicioPoliza: string, referencia: Date): AnioVigencia {
  const poliza = DateTime.fromISO(inicioPoliza, { zone: ZONA_COLOMBIA });
  if (!poliza.isValid) {
    throw new Error(`inicio_poliza inválido: ${inicioPoliza}`);
  }
  const ref = enColombia(referencia);

  const aniversarioEn = (anio: number): DateTime => {
    const primeroDeMes = DateTime.fromObject(
      { year: anio, month: poliza.month, day: 1 },
      { zone: ZONA_COLOMBIA },
    );
    return primeroDeMes.set({ day: Math.min(poliza.day, primeroDeMes.daysInMonth ?? poliza.day) });
  };

  const esteAnio = aniversarioEn(ref.year);
  const inicio = ref < esteAnio ? aniversarioEn(ref.year - 1) : esteAnio;
  const siguiente = aniversarioEn(inicio.year + 1);

  return {
    inicio: inicio.toJSDate(),
    fin: siguiente.minus({ milliseconds: 1 }).toJSDate(),
  };
}

/** Formatea un instante en Hora_Colombia con desfase, p. ej. 2026-01-14T23:30:00.000-05:00. */
export function formatoConOffset(instante: Date): string {
  return enColombia(instante).toFormat("yyyy-MM-dd'T'HH:mm:ss.SSSZZ");
}
