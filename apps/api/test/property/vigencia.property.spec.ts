import * as fc from 'fast-check';
import { DateTime } from 'luxon';
import { anioVigencia, ZONA_COLOMBIA } from '../../src/common/fecha-colombia.util';

const enBogota = (d: Date) => DateTime.fromJSDate(d, { zone: ZONA_COLOMBIA });

// Fecha de inicio de póliza válida (incluye 29-feb) como 'yyyy-MM-dd'.
const inicioPolizaArb = fc
  .record({
    year: fc.integer({ min: 2000, max: 2040 }),
    month: fc.integer({ min: 1, max: 12 }),
    day: fc.integer({ min: 1, max: 31 }),
  })
  .filter(({ year, month, day }) => DateTime.fromObject({ year, month, day }).isValid)
  .map(({ year, month, day }) => DateTime.fromObject({ year, month, day }).toFormat('yyyy-MM-dd'));

// Referencia: cualquier instante entre 2005 y 2045 (ms), cubre bordes de día/UTC.
const referenciaArb = fc
  .integer({
    min: Date.UTC(2005, 0, 1),
    max: Date.UTC(2045, 0, 1),
  })
  .map((ms) => new Date(ms));

// Feature: vitalia-autorizaciones-copago, Property 3
// **Validates: Requirements 3.2, 3.3, 7.4**
describe('Property 3: año de vigencia contiene la referencia y respeta el aniversario en Hora_Colombia', () => {
  it('inicio <= referencia <= fin, inicio y fin+1ms caen a las 00:00 Hora_Colombia en el mes/día del aniversario', () => {
    fc.assert(
      fc.property(inicioPolizaArb, referenciaArb, (inicioPoliza, referencia) => {
        const { inicio, fin } = anioVigencia(inicioPoliza, referencia);
        const poliza = DateTime.fromISO(inicioPoliza, { zone: ZONA_COLOMBIA });

        expect(inicio.getTime()).toBeLessThanOrEqual(referencia.getTime());
        expect(referencia.getTime()).toBeLessThanOrEqual(fin.getTime());

        const ini = enBogota(inicio);
        const sig = enBogota(new Date(fin.getTime() + 1));
        for (const dt of [ini, sig]) {
          expect(dt.hour).toBe(0);
          expect(dt.minute).toBe(0);
          expect(dt.second).toBe(0);
          expect(dt.millisecond).toBe(0);
          expect(dt.month).toBe(poliza.month);
          // 29-feb se traslada al 28-feb en años no bisiestos
          expect(dt.day).toBe(Math.min(poliza.day, dt.daysInMonth as number));
        }
        expect(sig.year).toBe(ini.year + 1);
      }),
      { numRuns: 200 },
    );
  });

  it('el instante anterior al aniversario (23:59:59.999 Bogotá) pertenece al año previo y las 00:00 al nuevo', () => {
    fc.assert(
      fc.property(inicioPolizaArb, referenciaArb, (inicioPoliza, referencia) => {
        const { inicio, fin } = anioVigencia(inicioPoliza, referencia);

        // Un ms antes del inicio: pertenece al año previo, que termina justo ahí.
        const previo = anioVigencia(inicioPoliza, new Date(inicio.getTime() - 1));
        expect(previo.fin.getTime()).toBe(inicio.getTime() - 1);

        // Exactamente en el siguiente aniversario empieza un nuevo año.
        const siguiente = anioVigencia(inicioPoliza, new Date(fin.getTime() + 1));
        expect(siguiente.inicio.getTime()).toBe(fin.getTime() + 1);

        // En el borde exacto de inicio, la vigencia es la misma.
        expect(anioVigencia(inicioPoliza, inicio).inicio.getTime()).toBe(inicio.getTime());
      }),
      { numRuns: 200 },
    );
  });
});
