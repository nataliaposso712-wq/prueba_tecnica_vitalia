/**
 * Property 10 contra PostgreSQL real. Se omite limpiamente si no hay DATABASE_URL_TEST.
 *
 * Cómo ejecutarla (la BD debe tener el esquema aplicado y su nombre debe contener "test",
 * porque la prueba hace TRUNCATE de `autorizaciones` y `afiliados`). Use una BD propia
 * (p. ej. vitalia_test_conc) para no chocar con otras pruebas que también hacen TRUNCATE:
 *   1. docker run -d --name vitalia-pg-conc -p 5440:5432 -e POSTGRES_PASSWORD=x \
 *        -e POSTGRES_DB=vitalia_test_conc postgres:16-alpine
 *   2. DATABASE_URL=postgresql://postgres:x@localhost:5440/vitalia_test_conc npx prisma migrate deploy   (en apps/api)
 *   3. DATABASE_URL_TEST=postgresql://postgres:x@localhost:5440/vitalia_test_conc npx jest test/property/concurrencia
 *   4. docker rm -f vitalia-pg-conc
 */
import * as fc from 'fast-check';
import { PrismaClient } from '@prisma/client';
import { AutorizacionesService } from '../../src/autorizaciones/autorizaciones.service';
import { LiquidacionService, TOPE_ANUAL } from '../../src/autorizaciones/liquidacion.service';
import { AfiliadosService } from '../../src/afiliados/afiliados.service';
import { CatalogoService } from '../../src/catalogo/catalogo.service';
import { PrismaService } from '../../src/prisma/prisma.service';

const url = process.env.DATABASE_URL_TEST;
const nombreBd = url ? new URL(url).pathname.replace('/', '') : '';
const habilitada = Boolean(url) && /test/i.test(nombreBd);
const describeDb = habilitada ? describe : describe.skip;

if (!url) {
  // eslint-disable-next-line no-console
  console.warn('[Property 10] DATABASE_URL_TEST no definida: prueba omitida.');
} else if (!habilitada) {
  // eslint-disable-next-line no-console
  console.warn(
    '[Property 10] El nombre de la BD de DATABASE_URL_TEST debe contener "test": prueba omitida.',
  );
}

// Copago base: 902210 -> 7.700; 879111 -> 123.600; 883210 -> 300.000 (tope por evento)
const SERVICIOS = ['902210', '903895', '879111', '883210'];

describeDb('Concurrencia del tope anual', () => {
  let prisma: PrismaService;
  let servicio: AutorizacionesService;

  beforeAll(async () => {
    prisma = new PrismaService({ datasources: { db: { url } } } as never);
    await prisma.$connect();
    const catalogo = new CatalogoService();
    servicio = new AutorizacionesService(
      prisma,
      new AfiliadosService(prisma),
      catalogo,
      new LiquidacionService(),
    );
  });
  afterAll(async () => {
    await (prisma as PrismaClient).$disconnect();
  });

  // Feature: vitalia-autorizaciones-copago, Property 10: El tope anual nunca se supera bajo concurrencia
  /** **Validates: Requirements 8.2** */
  it('Property 10: N registros concurrentes nunca superan el Tope_Anual y ninguno falla', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 0, max: TOPE_ANUAL }),
        fc.array(fc.constantFrom(...SERVICIOS), { minLength: 2, maxLength: 10 }),
        async (copagosExternos, servicios) => {
          await prisma.$executeRawUnsafe('TRUNCATE TABLE autorizaciones, afiliados CASCADE');
          const afiliado = await prisma.afiliado.create({
            data: {
              documento: '1000001',
              inicioPoliza: new Date('2020-01-01'),
              antiguedadReconocida: new Date('2020-01-01'),
              copagosExternosAnioActual: BigInt(copagosExternos),
            },
          });

          const sesion = { usuario: 'test', rol: 'RECEPCION_IPS' as const, ips: 'IPS-0231' };
          const resultados = await Promise.allSettled(
            servicios.map((s) =>
              servicio.registrar(
                {
                  documento_afiliado: '1000001',
                  servicio: s,
                  diagnostico: 'Z00',
                  fecha_orden: '2026-01-01',
                },
                sesion,
              ),
            ),
          );

          // Ninguna petición falla por condición de carrera
          const fallidas = resultados.filter((r) => r.status === 'rejected');
          expect(fallidas).toEqual([]);

          const filas = await prisma.autorizacion.findMany({
            where: { afiliadoId: afiliado.id, estado: 'AUTORIZADA' },
          });
          expect(filas).toHaveLength(servicios.length);
          const suma = filas.reduce((acc, f) => acc + Number(f.copago), 0);
          expect(copagosExternos + suma).toBeLessThanOrEqual(TOPE_ANUAL);
        },
      ),
      { numRuns: 25 },
    );
  }, 300_000);
});
