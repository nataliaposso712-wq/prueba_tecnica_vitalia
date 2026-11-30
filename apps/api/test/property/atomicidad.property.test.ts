/**
 * Property 11 contra PostgreSQL real. Se omite limpiamente si no hay DATABASE_URL_TEST.
 * Use una BD propia (p. ej. vitalia_test_atom) para no chocar por TRUNCATE con otras pruebas:
 *   docker run -d --rm -p 5439:5432 -e POSTGRES_PASSWORD=x -e POSTGRES_DB=vitalia_test_atom postgres:16-alpine
 *   DATABASE_URL=<url> npx prisma migrate deploy   (en apps/api)
 *   DATABASE_URL_TEST=<url> npx jest test/property/atomicidad
 */
import * as fc from 'fast-check';
import { PrismaClient } from '@prisma/client';
import { AutorizacionesService } from '../../src/autorizaciones/autorizaciones.service';
import { LiquidacionService } from '../../src/autorizaciones/liquidacion.service';
import { AfiliadosService } from '../../src/afiliados/afiliados.service';
import { CatalogoService } from '../../src/catalogo/catalogo.service';
import { PrismaService } from '../../src/prisma/prisma.service';
import { Sesion } from '../../src/auth/sesion.types';

const url = process.env.DATABASE_URL_TEST;
const nombreBd = url ? new URL(url).pathname.replace('/', '') : '';
const habilitada = Boolean(url) && /test/i.test(nombreBd);
const describeDb = habilitada ? describe : describe.skip;

if (!url) {
  // eslint-disable-next-line no-console
  console.warn('[Property 11] DATABASE_URL_TEST no definida: prueba omitida.');
} else if (!habilitada) {
  // eslint-disable-next-line no-console
  console.warn(
    '[Property 11] El nombre de la BD de DATABASE_URL_TEST debe contener "test": prueba omitida.',
  );
}

const SESION: Sesion = { usuario: 'recepcion1', rol: 'RECEPCION_IPS', ips: 'IPS-0231' };
const RELOJ = { ahora: () => new Date('2026-03-10T15:00:00.000Z') };
const SERVICIOS = ['902210', '903895', '879111', '883210'];

describeDb('Atomicidad del registro (Property 11)', () => {
  let prisma: PrismaClient;
  let afiliadoRealId: string;

  /** PrismaService cuyo $transaction ejecuta el callback completo y falla justo antes de confirmar. */
  function servicioConFallo(falla: boolean): AutorizacionesService {
    const envoltura = new Proxy(prisma, {
      get(objetivo, prop, receptor) {
        if (prop === '$transaction' && falla) {
          return (fn: (tx: unknown) => Promise<unknown>) =>
            objetivo.$transaction(async (tx) => {
              await fn(tx); // INSERT ya ejecutado dentro de la transacción
              throw new Error('fallo inyectado antes de confirmar');
            });
        }
        const valor = Reflect.get(objetivo, prop, receptor);
        return typeof valor === 'function' ? valor.bind(objetivo) : valor;
      },
    }) as unknown as PrismaService;
    return new AutorizacionesService(
      envoltura,
      new AfiliadosService(envoltura),
      new CatalogoService(),
      new LiquidacionService(),
    );
  }

  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url } } });
    await prisma.$connect();
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  // Feature: vitalia-autorizaciones-copago, Property 11: Atomicidad ante fallo de transacción
  /** **Validates: Requirements 8.4** */
  it('Property 11: un fallo antes de confirmar no deja fila parcial (y sin fallo sí se persiste una)', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom(...SERVICIOS),
        fc.constantFrom('A00', 'E11', 'J45.9', 'Z99'),
        fc.array(fc.constantFrom('A00', 'E11'), { maxLength: 2 }),
        fc.integer({ min: 0, max: 3 }),
        async (servicio, diagnostico, preexistencias, previas) => {
          await prisma.$executeRawUnsafe('TRUNCATE TABLE autorizaciones, afiliados CASCADE');
          const afiliado = await prisma.afiliado.create({
            data: {
              documento: '1000001',
              inicioPoliza: new Date('2018-01-01'),
              antiguedadReconocida: new Date('2018-01-01'),
              preexistenciasCie10: preexistencias,
            },
          });
          afiliadoRealId = afiliado.id;
          if (previas > 0) {
            await prisma.autorizacion.createMany({
              data: Array.from({ length: previas }, () => ({
                afiliadoId: afiliado.id,
                servicio: '902210',
                ips: 'IPS-0231',
                estado: 'AUTORIZADA' as const,
                copago: 7700n,
                diagnostico: 'Z99',
                usuarioRegistro: 'test',
                fechaHora: new Date('2026-01-05T15:00:00.000Z'),
              })),
            });
          }
          const dto = {
            documento_afiliado: '1000001',
            servicio,
            diagnostico,
            fecha_orden: '2026-03-10',
          };

          // Con fallo: rechaza y la tabla queda exactamente como estaba.
          await expect(servicioConFallo(true).registrar(dto, SESION, RELOJ)).rejects.toThrow(
            /fallo inyectado/,
          );
          expect(await prisma.autorizacion.count({ where: { afiliadoId: afiliadoRealId } })).toBe(
            previas,
          );
          expect(
            await prisma.autorizacion.count({ where: { usuarioRegistro: SESION.usuario } }),
          ).toBe(0);

          // Control: sin fallo se persiste exactamente una fila nueva.
          await servicioConFallo(false).registrar(dto, SESION, RELOJ);
          expect(await prisma.autorizacion.count({ where: { afiliadoId: afiliadoRealId } })).toBe(
            previas + 1,
          );
        },
      ),
      { numRuns: 100 },
    );
  }, 300_000);
});
