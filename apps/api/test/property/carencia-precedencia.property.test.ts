import { ConflictException } from '@nestjs/common';
import * as fc from 'fast-check';
import { AutorizacionesService } from '../../src/autorizaciones/autorizaciones.service';
import {
  GRUPO_IMAGENES_ALTA_COMPLEJIDAD,
  sumarDiasFecha,
} from '../../src/autorizaciones/reglas/carencia.regla';

const HOY = '2026-03-15';
const reloj = { ahora: () => new Date('2026-03-15T15:00:00.000Z') };
const sesion = { usuario: 'recep1', rol: 'RECEPCION_IPS' as const, ips: 'IPS-1' };

const LETRAS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
const categoria = fc
  .tuple(fc.constantFrom(...LETRAS), fc.integer({ min: 0, max: 99 }))
  .map(([l, n]) => `${l}${String(n).padStart(2, '0')}`);
const diagnostico = fc.tuple(categoria, fc.constantFrom('', '.0', '.9')).map(([c, s]) => c + s);

describe('Precedencia de carencia sobre preexistencia (propiedad)', () => {
  // Feature: vitalia-autorizaciones-copago, Property 5
  // **Validates: Requirements 4.4, 4.5**
  it('carencia incumplida + diagnóstico preexistente => 409 SERVICIO_EN_CARENCIA y nada persistido', async () => {
    await fc.assert(
      fc.asyncProperty(
        diagnostico,
        fc.integer({ min: 0, max: 89 }), // días de antigüedad: hoy < antigüedad + 90
        fc.array(categoria, { maxLength: 4 }),
        async (dx, diasAntiguedad, otras) => {
          const antiguedadReconocida = sumarDiasFecha(HOY, -diasAntiguedad);
          const afiliado = {
            id: '00000000-0000-0000-0000-000000000001',
            documento: '123456789',
            antiguedadReconocida,
            inicioPoliza: '2025-01-01',
            preexistenciasCie10: [...otras, dx.substring(0, 3)],
          };
          const create = jest.fn();
          const transaction = jest.fn();
          const prisma = { $transaction: transaction, autorizacion: { create } };
          const afiliados = { buscarVigentePorDocumento: jest.fn().mockResolvedValue(afiliado) };
          const catalogo = {
            obtener: jest.fn().mockReturnValue({
              codigo: 'IMG-01',
              grupo: GRUPO_IMAGENES_ALTA_COMPLEJIDAD,
              tarifa: 500000,
            }),
          };
          const liquidacion = { liquidar: jest.fn() };
          const service = new AutorizacionesService(
            prisma as never,
            afiliados as never,
            catalogo as never,
            liquidacion as never,
          );

          const error = await service
            .registrar(
              {
                documento_afiliado: '123456789',
                servicio: 'IMG-01',
                diagnostico: dx,
                fecha_orden: HOY,
              },
              sesion,
              reloj,
            )
            .then(
              () => null,
              (e: unknown) => e,
            );

          expect(error).toBeInstanceOf(ConflictException);
          const cuerpo = (error as ConflictException).getResponse() as { codigo: string };
          expect((error as ConflictException).getStatus()).toBe(409);
          expect(cuerpo.codigo).toBe('SERVICIO_EN_CARENCIA');
          expect(create).not.toHaveBeenCalled();
          expect(transaction).not.toHaveBeenCalled();
          expect(liquidacion.liquidar).not.toHaveBeenCalled();
        },
      ),
      { numRuns: 100 },
    );
  });
});
