import 'reflect-metadata';
import * as fc from 'fast-check';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { BadRequestException } from '@nestjs/common';
import {
  RegistrarAutorizacionDto,
  validarFechaOrden,
} from '../../src/autorizaciones/dto/registrar-autorizacion.dto';
import { ErrorCampo, exceptionFactory } from '../../src/common/validation';

const RUNS = { numRuns: 100 };

/** Campos inválidos según el DTO, en el formato de error de la API. */
async function camposInvalidos(payload: Record<string, unknown>): Promise<string[]> {
  const dto = plainToInstance(RegistrarAutorizacionDto, payload);
  const errores = await validate(dto, { whitelist: true, stopAtFirstError: false });
  if (errores.length === 0) return [];
  const ex = exceptionFactory(errores) as BadRequestException;
  const cuerpo = ex.getResponse() as { errores: ErrorCampo[] };
  return cuerpo.errores.map((e) => e.campo).sort();
}

// Fecha base: un día de referencia fijo en Hora_Colombia (UTC-5).
const HOY = '2026-03-15';
const HOY_UTC_MS = Date.UTC(2026, 2, 15, 5, 0, 0, 0); // 00:00 en Bogotá
function relojEn(msDentroDelDia: number) {
  return { ahora: () => new Date(HOY_UTC_MS + msDentroDelDia) };
}
function diaConOffset(diasAtras: number): string {
  const d = new Date(Date.UTC(2026, 2, 15 - diasAtras));
  return d.toISOString().slice(0, 10);
}

const dig = fc.constantFrom(...'0123456789'.split(''));
const documentoValido = fc
  .integer({ min: 6, max: 10 })
  .chain((n) => fc.array(dig, { minLength: n, maxLength: n }).map((a) => a.join('')));
const servicioValido = fc.stringMatching(/^[A-Za-z0-9-]{1,20}$/);
const diagnosticoValido = fc
  .tuple(
    fc.constantFrom(...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')),
    fc.array(dig, { minLength: 2, maxLength: 2 }),
    fc.option(dig, { nil: undefined }),
  )
  .map(([l, d, ext]) => `${l}${d.join('')}${ext === undefined ? '' : '.' + ext}`);
// Para el DTO (reloj del sistema) solo fechas holgadas: hoy real - 1..29 días.
function fechaRelativaReal(diasAtras: number): string {
  const d = new Date(Date.now() - diasAtras * 86_400_000 - 5 * 3_600_000);
  return d.toISOString().slice(0, 10);
}
const fechaValidaReal = fc.integer({ min: 1, max: 29 }).map(fechaRelativaReal);

describe('Property 1: Validación de formato de campos del DTO', () => {
  // Feature: vitalia-autorizaciones-copago, Property 1
  // **Validates: Requirements 1.2, 1.4, 1.5, 1.7**
  it('un DTO con todos los campos bien formados no produce errores', async () => {
    await fc.assert(
      fc.asyncProperty(
        documentoValido,
        servicioValido,
        diagnosticoValido,
        fechaValidaReal,
        async (documento_afiliado, servicio, diagnostico, fecha_orden) => {
          expect(
            await camposInvalidos({ documento_afiliado, servicio, diagnostico, fecha_orden }),
          ).toEqual([]);
        },
      ),
      RUNS,
    );
  });

  // Feature: vitalia-autorizaciones-copago, Property 1
  // **Validates: Requirements 1.2**
  it('documento_afiliado: solo se acepta con 6 a 10 dígitos exactos', async () => {
    const base = { servicio: 'LAB-001', diagnostico: 'A09', fecha_orden: fechaRelativaReal(1) };
    const invalido = fc.oneof(
      fc.array(dig, { minLength: 0, maxLength: 5 }).map((a) => a.join('')),
      fc.array(dig, { minLength: 11, maxLength: 20 }).map((a) => a.join('')),
      fc
        .tuple(documentoValido, fc.constantFrom('a', ' ', '-', '.', 'x'), fc.nat(5))
        .map(([d, c, i]) => d.slice(0, i) + c + d.slice(i)),
    );
    await fc.assert(
      fc.asyncProperty(invalido, async (documento_afiliado) => {
        expect(await camposInvalidos({ ...base, documento_afiliado })).toEqual([
          'documento_afiliado',
        ]);
      }),
      RUNS,
    );
  });

  // Feature: vitalia-autorizaciones-copago, Property 1
  // **Validates: Requirements 1.4**
  it('diagnostico: solo letra mayúscula + 2 dígitos + opcional ".d"', async () => {
    const base = {
      documento_afiliado: '1234567',
      servicio: 'LAB-001',
      fecha_orden: fechaRelativaReal(1),
    };
    const invalido = fc.oneof(
      fc.constantFrom(...'abcdefghz'.split('')).chain((l) => dig.map((d) => `${l}${d}${d}`)), // minúscula
      fc.tuple(fc.constantFrom(...'ABC'.split('')), dig).map(([l, d]) => `${l}${d}`), // un dígito
      fc
        .tuple(diagnosticoValido, fc.constantFrom('1', 'x', '.', ' '))
        .map(([d, s]) => d + s + (s === '.' ? '' : ''))
        .filter((s) => !/^[A-Z]\d{2}(\.\d)?$/.test(s)),
      fc.constantFrom('', 'A0', '09A', 'A09.', 'A09.12', 'A099', 'AA09', ' A09'),
    );
    await fc.assert(
      fc.asyncProperty(invalido, async (diagnostico) => {
        expect(await camposInvalidos({ ...base, diagnostico })).toEqual(['diagnostico']);
      }),
      RUNS,
    );
  });

  // Feature: vitalia-autorizaciones-copago, Property 1
  // **Validates: Requirements 1.5, 1.7**
  it('fecha_orden: válida sii existe, es AAAA-MM-DD y está entre hoy-30 y hoy en Hora_Colombia', () => {
    const msDelDia = fc.integer({ min: 0, max: 86_400_000 - 1 });
    fc.assert(
      fc.property(msDelDia, fc.integer({ min: -400, max: 400 }), (ms, diasAtras) => {
        const esperado = diasAtras >= 0 && diasAtras <= 30;
        expect(validarFechaOrden(diaConOffset(diasAtras), relojEn(ms))).toBe(esperado);
      }),
      RUNS,
    );
  });

  // Feature: vitalia-autorizaciones-copago, Property 1
  // **Validates: Requirements 1.7**
  it('fecha_orden: hoy y hace 30 días se aceptan a cualquier hora; mañana y hace 31 días se rechazan', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 86_400_000 - 1 }), (ms) => {
        const reloj = relojEn(ms);
        expect(validarFechaOrden(HOY, reloj)).toBe(true);
        expect(validarFechaOrden(diaConOffset(30), reloj)).toBe(true);
        expect(validarFechaOrden(diaConOffset(-1), reloj)).toBe(false);
        expect(validarFechaOrden(diaConOffset(31), reloj)).toBe(false);
      }),
      RUNS,
    );
  });

  // Feature: vitalia-autorizaciones-copago, Property 1
  // **Validates: Requirements 1.5**
  it('fecha_orden: formatos mal formados o fechas inexistentes se rechazan', async () => {
    const reloj = relojEn(0);
    const malFormada = fc.oneof(
      fc.constantFrom(
        '2026-02-30',
        '2026-13-01',
        '2026-00-10',
        '2026-03-00',
        '2026-04-31',
        '2025-02-29',
      ),
      fc.constantFrom(
        '15-03-2026',
        '2026/03/10',
        '20260310',
        '2026-3-10',
        '2026-03-1',
        ' 2026-03-10',
        '2026-03-10 ',
        '2026-03-10T00:00:00Z',
        '',
      ),
      fc.string({ maxLength: 12 }).filter((s) => !/^\d{4}-\d{2}-\d{2}$/.test(s)),
    );
    fc.assert(
      fc.property(malFormada, (valor) => {
        expect(validarFechaOrden(valor, reloj)).toBe(false);
      }),
      RUNS,
    );
    // Vía DTO: el error se reporta en el campo fecha_orden.
    await fc.assert(
      fc.asyncProperty(malFormada, async (fecha_orden) => {
        const campos = await camposInvalidos({
          documento_afiliado: '1234567',
          servicio: 'LAB-001',
          diagnostico: 'A09',
          fecha_orden,
        });
        expect(campos).toEqual(['fecha_orden']);
      }),
      RUNS,
    );
  });

  // Feature: vitalia-autorizaciones-copago, Property 1
  // **Validates: Requirements 1.2, 1.4, 1.5**
  it('todos los campos inválidos se reportan juntos, uno por campo', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(dig, { minLength: 0, maxLength: 5 }).map((a) => a.join('')),
        fc.constantFrom('a09', 'A9', '', 'A09.12'),
        fc.constantFrom('2026-02-30', 'abc', '', '1999-01-01'),
        async (documento_afiliado, diagnostico, fecha_orden) => {
          const campos = await camposInvalidos({
            documento_afiliado,
            servicio: 'LAB-001',
            diagnostico,
            fecha_orden,
          });
          expect(campos).toEqual(['diagnostico', 'documento_afiliado', 'fecha_orden']);
        },
      ),
      RUNS,
    );
  });
});
