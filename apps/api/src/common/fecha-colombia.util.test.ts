import * as fc from 'fast-check';
import {
  anioVigencia,
  diaCalendarioColombia,
  formatoConOffset,
  hoyColombia,
  sumarDias,
} from './fecha-colombia.util';

describe('fecha-colombia.util', () => {
  it('día calendario usa Hora_Colombia, no UTC', () => {
    // 2026-01-15T03:00Z = 2026-01-14 22:00 en Bogotá
    expect(diaCalendarioColombia(new Date('2026-01-15T03:00:00Z'))).toBe('2026-01-14');
    expect(hoyColombia({ ahora: () => new Date('2026-01-15T05:00:00Z') })).toBe('2026-01-15');
  });

  it('formatea con desfase -05:00', () => {
    expect(formatoConOffset(new Date('2026-01-15T04:30:00Z'))).toBe(
      '2026-01-14T23:30:00.000-05:00',
    );
  });

  it('suma días calendario', () => {
    expect(diaCalendarioColombia(sumarDias(new Date('2026-01-31T12:00:00Z'), 1))).toBe(
      '2026-02-01',
    );
  });

  it('orden a horas del aniversario cae en el año anterior (borde UTC)', () => {
    // 2026-01-15T04:59Z = 2026-01-14 23:59 Bogotá -> aún vigencia previa
    const antes = anioVigencia('2024-01-15', new Date('2026-01-15T04:59:00Z'));
    expect(formatoConOffset(antes.inicio)).toBe('2025-01-15T00:00:00.000-05:00');
    const despues = anioVigencia('2024-01-15', new Date('2026-01-15T05:00:00Z'));
    expect(formatoConOffset(despues.inicio)).toBe('2026-01-15T00:00:00.000-05:00');
    expect(formatoConOffset(despues.fin)).toBe('2027-01-14T23:59:59.999-05:00');
  });

  it('aniversario 29-feb se traslada al 28-feb en año no bisiesto', () => {
    const v = anioVigencia('2024-02-29', new Date('2025-06-01T12:00:00Z'));
    expect(diaCalendarioColombia(v.inicio)).toBe('2025-02-28');
  });

  it('propiedad: inicio <= referencia <= fin', () => {
    fc.assert(
      fc.property(
        fc.date({ min: new Date('2015-01-01'), max: new Date('2030-12-31'), noInvalidDate: true }),
        fc.date({ min: new Date('2020-01-01'), max: new Date('2035-12-31'), noInvalidDate: true }),
        (poliza, ref) => {
          const dia = diaCalendarioColombia(poliza);
          const v = anioVigencia(dia, ref);
          return v.inicio.getTime() <= ref.getTime() && ref.getTime() <= v.fin.getTime();
        },
      ),
    );
  });
});
