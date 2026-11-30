/**
 * Property 9 contra PostgreSQL real. Se omite limpiamente si no hay DATABASE_URL_TEST.
 *
 * Cómo ejecutarla (la BD debe tener el esquema aplicado y su nombre debe contener "test",
 * porque la prueba hace TRUNCATE de `autorizaciones` y `afiliados`):
 *   1. docker compose up -d db            (con .env creado desde .env.example)
 *   2. docker compose exec db psql -U <POSTGRES_USER> -d <POSTGRES_DB> -c "CREATE DATABASE vitalia_test"
 *      (el puerto 5432 del servicio db no está publicado por defecto; publíquelo o use un
 *       contenedor aparte: docker run -d -p 5433:5432 -e POSTGRES_PASSWORD=x -e POSTGRES_DB=vitalia_test postgres:16-alpine)
 *   3. DATABASE_URL=<url a vitalia_test> npx prisma migrate deploy   (en apps/api)
 *   4. DATABASE_URL_TEST=<url a vitalia_test> npx jest test/property/acumulado-anual
 */
import * as fc from 'fast-check';
import { PrismaClient } from '@prisma/client';
import { sumarAutorizadasEnVigencia } from '../../src/autorizaciones/autorizaciones.service';
import { anioVigencia } from '../../src/common/fecha-colombia.util';

const url = process.env.DATABASE_URL_TEST;
const nombreBd = url ? new URL(url).pathname.replace('/', '') : '';
const habilitada = Boolean(url) && /test/i.test(nombreBd);
const describeDb = habilitada ? describe : describe.skip;

if (!url) {
  // eslint-disable-next-line no-console
  console.warn('[Property 9] DATABASE_URL_TEST no definida: prueba omitida.');
} else if (!habilitada) {
  // eslint-disable-next-line no-console
  console.warn(
    '[Property 9] El nombre de la BD de DATABASE_URL_TEST debe contener "test": prueba omitida.',
  );
}

type Estado = 'AUTORIZADA' | 'EN_AUDITORIA' | 'ANULADA';

interface AutGen {
  estado: Estado;
  copago: number;
  ips: string;
  /** Desplazamiento en ms respecto al inicio de la vigencia. */
  offsetMs: number;
  deOtroAfiliado: boolean;
}

const REFERENCIA = new Date('2026-03-10T15:00:00.000Z');
const ANIO_MS = 366 * 24 * 3600 * 1000;

const autGen: fc.Arbitrary<AutGen> = fc.record({
  estado: fc.constantFrom<Estado>('AUTORIZADA', 'EN_AUDITORIA', 'ANULADA'),
  copago: fc.integer({ min: 0, max: 300_000 }),
  ips: fc.constantFrom('IPS-0231', 'IPS-0100', 'IPS-0999'),
  // dentro, en los bordes exactos y fuera (año anterior y siguiente)
  offsetMs: fc.oneof(
    fc.integer({ min: 0, max: 364 * 24 * 3600 * 1000 }),
    fc.constantFrom(0, -1, 1),
    fc.integer({ min: -ANIO_MS, max: -1 }),
    fc.integer({ min: ANIO_MS, max: 2 * ANIO_MS }),
  ),
  deOtroAfiliado: fc.boolean(),
});

const polizaGen = fc
  .date({ min: new Date('2018-01-01T12:00:00Z'), max: new Date('2025-12-31T12:00:00Z') })
  .map((d) => d.toISOString().slice(0, 10));

describeDb('Acumulado anual (agregación SQL)', () => {
  let prisma: PrismaClient;

  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url } } });
    await prisma.$connect();
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  // Feature: vitalia-autorizaciones-copago, Property 9: Agregación correcta del acumulado anual
  /** **Validates: Requirements 5.3, 7.1, 7.2, 7.5** */
  it('Property 9: copagos_externos + SQL SUM == modelo de referencia (solo AUTORIZADA, año de vigencia, cualquier IPS)', async () => {
    await fc.assert(
      fc.asyncProperty(
        polizaGen,
        fc.integer({ min: 0, max: 2_000_000 }),
        fc.array(autGen, { maxLength: 25 }),
        async (inicioPoliza, copagosExternos, auts) => {
          const vigencia = anioVigencia(inicioPoliza, REFERENCIA);
          await prisma.$executeRawUnsafe('TRUNCATE TABLE autorizaciones, afiliados CASCADE');

          const afiliado = await prisma.afiliado.create({
            data: {
              documento: '1000001',
              inicioPoliza: new Date(inicioPoliza),
              antiguedadReconocida: new Date(inicioPoliza),
              copagosExternosAnioActual: BigInt(copagosExternos),
            },
          });
          const otro = await prisma.afiliado.create({
            data: {
              documento: '1000002',
              inicioPoliza: new Date(inicioPoliza),
              antiguedadReconocida: new Date(inicioPoliza),
            },
          });

          await prisma.autorizacion.createMany({
            data: auts.map((a) => ({
              afiliadoId: a.deOtroAfiliado ? otro.id : afiliado.id,
              servicio: 'LAB001',
              ips: a.ips,
              estado: a.estado,
              copago: BigInt(a.copago),
              diagnostico: 'A00',
              usuarioRegistro: 'test',
              fechaHora: new Date(vigencia.inicio.getTime() + a.offsetMs),
            })),
          });

          // Modelo de referencia independiente de SQL
          const ini = vigencia.inicio.getTime();
          const fin = vigencia.fin.getTime();
          const esperadoSuma = auts
            .filter((a) => !a.deOtroAfiliado && a.estado === 'AUTORIZADA')
            .filter((a) => ini + a.offsetMs >= ini && ini + a.offsetMs <= fin)
            .reduce((s, a) => s + a.copago, 0);

          const suma = await sumarAutorizadasEnVigencia(prisma, afiliado.id, vigencia);
          expect(copagosExternos + suma).toBe(copagosExternos + esperadoSuma);
        },
      ),
      { numRuns: 200 },
    );
  }, 300_000);
});
