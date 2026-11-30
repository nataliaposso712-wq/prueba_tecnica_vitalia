import 'reflect-metadata';
import * as fc from 'fast-check';
import { DateTime } from 'luxon';
import { BadRequestException } from '@nestjs/common';
import { RegistrarAutorizacionDto } from '../../src/autorizaciones/dto/registrar-autorizacion.dto';
import { crearValidationPipe } from '../../src/common/validation';
import { ZONA_COLOMBIA } from '../../src/common/fecha-colombia.util';

const CAMPOS = ['documento_afiliado', 'servicio', 'diagnostico', 'fecha_orden'] as const;
type Campo = (typeof CAMPOS)[number];

const diaColombia = (offset: number): string =>
  DateTime.now().setZone(ZONA_COLOMBIA).minus({ days: offset }).toFormat('yyyy-MM-dd');

// Generadores válidos
const validos: Record<Campo, fc.Arbitrary<unknown>> = {
  documento_afiliado: fc.stringMatching(/^\d{6,10}$/),
  servicio: fc.stringMatching(/^[A-Za-z0-9-]{1,20}$/),
  diagnostico: fc.stringMatching(/^[A-Z]\d{2}(\.\d)?$/),
  // Margen de 1 día para evitar carreras en el cambio de día durante la ejecución.
  fecha_orden: fc.integer({ min: 1, max: 29 }).map(diaColombia),
};

// Generadores inválidos (siempre fallan la regla del campo)
const invalidos: Record<Campo, fc.Arbitrary<unknown>> = {
  documento_afiliado: fc.oneof(
    fc.constantFrom(undefined, null, 123456, '', '12345', '12345678901', 'abc12345', '123 456'),
    fc.string().filter((s) => !/^\d{6,10}$/.test(s)),
  ),
  servicio: fc.oneof(
    fc.constantFrom(undefined, null, 42, '', 'a'.repeat(21), 'con espacio', 'ñandú'),
    fc.string().filter((s) => !/^[A-Za-z0-9-]{1,20}$/.test(s)),
  ),
  diagnostico: fc.oneof(
    fc.constantFrom(undefined, null, 7, '', 'a12', 'A1', 'A123', 'A12.', 'A12.34', 'AB12'),
    fc.string().filter((s) => !/^[A-Z]\d{2}(\.\d)?$/.test(s)),
  ),
  fecha_orden: fc.oneof(
    fc.constantFrom(
      undefined,
      null,
      20240101,
      '',
      '2024-13-01',
      '2024-02-30',
      '01/01/2024',
      '2024-1-1',
    ),
    fc.integer({ min: 31, max: 400 }).map(diaColombia), // demasiado antigua
    fc.integer({ min: -400, max: -1 }).map(diaColombia), // futura
    fc.string().filter((s) => !/^\d{4}-\d{2}-\d{2}$/.test(s)),
  ),
};

const extras = fc.dictionary(
  fc
    .string({ minLength: 1, maxLength: 8 })
    .filter((k) => !(CAMPOS as readonly string[]).includes(k) && k !== '__proto__'),
  fc.anything(),
  { maxKeys: 3 },
);

const escenario = fc.record({
  malos: fc.subarray([...CAMPOS]),
  base: fc.record({
    documento_afiliado: validos.documento_afiliado,
    servicio: validos.servicio,
    diagnostico: validos.diagnostico,
    fecha_orden: validos.fecha_orden,
  }),
  mal: fc.record({
    documento_afiliado: invalidos.documento_afiliado,
    servicio: invalidos.servicio,
    diagnostico: invalidos.diagnostico,
    fecha_orden: invalidos.fecha_orden,
  }),
  extras,
});

describe('Property 2: Acumulación de errores de validación', () => {
  // Feature: vitalia-autorizaciones-copago, Property 2
  // **Validates: Requirements 1.1, 1.6, 1.8**
  it('lista exactamente los campos inválidos y acepta solo si los cuatro son válidos', async () => {
    const pipe = crearValidationPipe();

    await fc.assert(
      fc.asyncProperty(escenario, async ({ malos, base, mal, extras: ex }) => {
        const cuerpo: Record<string, unknown> = { ...ex };
        for (const c of CAMPOS) {
          const valor = malos.includes(c) ? mal[c] : base[c];
          if (valor !== undefined) cuerpo[c] = valor;
        }

        let resultado: unknown;
        let error: unknown;
        try {
          resultado = await pipe.transform(cuerpo, {
            type: 'body',
            metatype: RegistrarAutorizacionDto,
          });
        } catch (e) {
          error = e;
        }

        if (malos.length === 0) {
          expect(error).toBeUndefined();
          // Requirement 1.8: campos no declarados se ignoran
          expect(Object.keys(resultado as object).sort()).toEqual([...CAMPOS].sort());
        } else {
          expect(error).toBeInstanceOf(BadRequestException);
          const respuesta = (error as BadRequestException).getResponse() as {
            errores: { campo: string; mensaje: string }[];
          };
          const campos = respuesta.errores.map((e) => e.campo);
          expect([...campos].sort()).toEqual([...malos].sort());
          expect(new Set(campos).size).toBe(campos.length);
          for (const e of respuesta.errores) expect(e.mensaje.length).toBeGreaterThan(0);
        }
      }),
      { numRuns: 100 },
    );
  });
});
