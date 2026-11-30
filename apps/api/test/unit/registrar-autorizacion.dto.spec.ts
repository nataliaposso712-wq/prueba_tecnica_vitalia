import { BadRequestException } from '@nestjs/common';
import * as fc from 'fast-check';
import {
  RegistrarAutorizacionDto,
  validarFechaOrden,
} from '../../src/autorizaciones/dto/registrar-autorizacion.dto';
import { crearValidationPipe } from '../../src/common/validation';
import {
  hoyColombia,
  sumarDias,
  diaCalendarioColombia,
} from '../../src/common/fecha-colombia.util';

const pipe = crearValidationPipe();
const meta = { type: 'body' as const, metatype: RegistrarAutorizacionDto };
const hoy = () => hoyColombia();
const haceDias = (n: number) => diaCalendarioColombia(sumarDias(new Date(), -n));

const valido = () => ({
  documento_afiliado: '43512876',
  servicio: '883210',
  diagnostico: 'G43.9',
  fecha_orden: hoy(),
});

async function errores(body: unknown): Promise<{ campo: string; mensaje: string }[]> {
  try {
    await pipe.transform(body, meta);
  } catch (e) {
    return (
      (e as BadRequestException).getResponse() as { errores: { campo: string; mensaje: string }[] }
    ).errores;
  }
  return [];
}

describe('RegistrarAutorizacionDto + ValidationPipe', () => {
  it('acepta una orden válida e ignora campos no declarados', async () => {
    const r = (await pipe.transform({ ...valido(), ips: 'IPS-9999', x: 1 }, meta)) as Record<
      string,
      unknown
    >;
    expect(r).not.toHaveProperty('ips');
    expect(r).not.toHaveProperty('x');
  });

  it('acumula todos los campos inválidos en un solo cuerpo', async () => {
    const e = await errores({
      documento_afiliado: '12',
      servicio: '',
      diagnostico: 'g43',
      fecha_orden: 'x',
    });
    expect(e.map((x) => x.campo).sort()).toEqual([
      'diagnostico',
      'documento_afiliado',
      'fecha_orden',
      'servicio',
    ]);
  });

  it('rechaza campos ausentes o de tipo incorrecto', async () => {
    const e = await errores({ documento_afiliado: 43512876, fecha_orden: 20261114 });
    expect(e.map((x) => x.campo)).toEqual(
      expect.arrayContaining(['documento_afiliado', 'servicio', 'diagnostico', 'fecha_orden']),
    );
  });

  it.each([
    ['hoy', hoy(), true],
    ['hace 30 días', haceDias(30), true],
    ['mañana', diaCalendarioColombia(sumarDias(new Date(), 1)), false],
    ['hace 31 días', haceDias(31), false],
    ['fecha inexistente', '2026-02-30', false],
    ['formato incorrecto', '14/11/2026', false],
  ])('fecha_orden %s', (_n, f, ok) => {
    expect(validarFechaOrden(f)).toBe(ok);
  });

  it('documento: 6 a 10 dígitos exactos', async () => {
    await fc.assert(
      fc.asyncProperty(fc.stringMatching(/^[0-9]{1,14}$/), async (doc) => {
        const e = await errores({ ...valido(), documento_afiliado: doc });
        const ok = doc.length >= 6 && doc.length <= 10;
        expect(e.some((x) => x.campo === 'documento_afiliado')).toBe(!ok);
      }),
      { numRuns: 50 },
    );
  });

  it('diagnóstico: formato CIE-10', async () => {
    for (const d of ['G43', 'G43.9', 'R51'])
      expect((await errores({ ...valido(), diagnostico: d })).length).toBe(0);
    for (const d of ['g43.9', 'G4', 'G43.', 'G43.99', 'GG43'])
      expect((await errores({ ...valido(), diagnostico: d })).map((x) => x.campo)).toEqual([
        'diagnostico',
      ]);
  });
});
