/**
 * Property 13 contra PostgreSQL real. Se omite limpiamente si no hay DATABASE_URL_TEST.
 *
 * Ejecución (la BD debe contener "test" en el nombre; la prueba hace TRUNCATE):
 *   docker run -d --name vitalia-pg-orden -p 5442:5432 -e POSTGRES_PASSWORD=x -e POSTGRES_DB=vitalia_test_orden postgres:16-alpine
 *   DATABASE_URL=postgresql://postgres:x@localhost:5442/vitalia_test_orden npx prisma migrate deploy   (en apps/api)
 *   DATABASE_URL_TEST=postgresql://postgres:x@localhost:5442/vitalia_test_orden npx jest test/property/orden-determinista
 */
import * as fc from 'fast-check';
import { PrismaClient } from '@prisma/client';
import { AutorizacionesService } from '../../src/autorizaciones/autorizaciones.service';
import { ListarAutorizacionesQuery } from '../../src/autorizaciones/dto/listar-autorizaciones.query';
import { inicioDelDiaColombia } from '../../src/common/fecha-colombia.util';

const url = process.env.DATABASE_URL_TEST;
const nombreBd = url ? new URL(url).pathname.replace('/', '') : '';
const habilitada = Boolean(url) && /test/i.test(nombreBd);
const describeDb = habilitada ? describe : describe.skip;

if (!url) {
  // eslint-disable-next-line no-console
  console.warn('[Property 13] DATABASE_URL_TEST no definida: prueba omitida.');
} else if (!habilitada) {
  // eslint-disable-next-line no-console
  console.warn(
    '[Property 13] El nombre de la BD de DATABASE_URL_TEST debe contener "test": prueba omitida.',
  );
}

const FECHA = '2026-03-10';
const IPS = 'IPS-0231';

interface AutGen {
  id: string;
  /** Índice de un conjunto pequeño de instantes, para forzar empates de fecha_hora. */
  slot: number;
  estado: 'AUTORIZADA' | 'EN_AUDITORIA' | 'ANULADA';
}

const autGen: fc.Arbitrary<AutGen> = fc.record({
  id: fc.uuid(),
  slot: fc.integer({ min: 0, max: 3 }),
  estado: fc.constantFrom<AutGen['estado']>('AUTORIZADA', 'EN_AUDITORIA', 'ANULADA'),
});

describeDb('Orden determinista y paginación del listado', () => {
  let prisma: PrismaClient;
  let servicio: AutorizacionesService;

  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url } } });
    await prisma.$connect();
    servicio = new AutorizacionesService(
      prisma as never,
      null as never,
      null as never,
      null as never,
    );
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  // Feature: vitalia-autorizaciones-copago, Property 13: Orden determinista y paginación sin solapamiento
  /** **Validates: Requirements 10.6, 10.7** */
  it('Property 13: items ordenados por fecha_hora desc, id desc; páginas consecutivas sin solapamiento ni huecos', async () => {
    const inicio = inicioDelDiaColombia(FECHA).getTime();
    await fc.assert(
      fc.asyncProperty(
        fc.uniqueArray(autGen, { selector: (a) => a.id, maxLength: 30 }),
        fc.integer({ min: 1, max: 7 }),
        async (auts, tamano) => {
          await prisma.$executeRawUnsafe('TRUNCATE TABLE autorizaciones, afiliados CASCADE');
          const afiliado = await prisma.afiliado.create({
            data: {
              documento: '1000001',
              inicioPoliza: new Date('2020-01-01'),
              antiguedadReconocida: new Date('2020-01-01'),
            },
          });
          const instante = (slot: number) => new Date(inicio + (slot + 1) * 3_600_000);
          await prisma.autorizacion.createMany({
            data: auts.map((a) => ({
              id: a.id,
              afiliadoId: afiliado.id,
              servicio: 'LAB001',
              ips: IPS,
              estado: a.estado,
              copago: 0n,
              diagnostico: 'A00',
              usuarioRegistro: 'test',
              fechaHora: instante(a.slot),
            })),
          });

          // Modelo de referencia: sin ANULADA, fecha_hora desc, id desc
          const esperado = auts
            .filter((a) => a.estado !== 'ANULADA')
            .sort((x, y) => y.slot - x.slot || (x.id < y.id ? 1 : x.id > y.id ? -1 : 0))
            .map((a) => a.id);

          const paginas = Math.max(1, Math.ceil(esperado.length / tamano));
          const obtenidos: string[] = [];
          for (let pagina = 1; pagina <= paginas + 1; pagina++) {
            const q = Object.assign(new ListarAutorizacionesQuery(), {
              fecha: FECHA,
              pagina,
              tamano,
            });
            const r = await servicio.listar(q, { usuario: 'u', rol: 'RECEPCION_IPS', ips: IPS });
            expect(r.total).toBe(esperado.length);
            expect(r.items.length).toBeLessThanOrEqual(tamano);
            if (pagina > paginas) expect(r.items).toHaveLength(0);
            obtenidos.push(...r.items.map((i) => i.id));
          }

          // Sin solapamiento, sin huecos y en el orden exacto
          expect(new Set(obtenidos).size).toBe(obtenidos.length);
          expect(obtenidos).toEqual(esperado);
        },
      ),
      { numRuns: 100 },
    );
  }, 300_000);
});
