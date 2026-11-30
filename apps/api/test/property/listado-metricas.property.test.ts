/**
 * Property 12 contra PostgreSQL real. Se omite limpiamente si no hay DATABASE_URL_TEST.
 *
 * Cómo ejecutarla (BD con esquema aplicado; su nombre debe contener "test" porque la
 * prueba hace TRUNCATE de `autorizaciones` y `afiliados`):
 *   docker run -d --name vitalia-pg-list -p 5441:5432 -e POSTGRES_PASSWORD=x -e POSTGRES_DB=vitalia_test_list postgres:16-alpine
 *   DATABASE_URL=postgresql://postgres:x@localhost:5441/vitalia_test_list npx prisma migrate deploy
 *   DATABASE_URL_TEST=postgresql://postgres:x@localhost:5441/vitalia_test_list npx jest test/property/listado-metricas
 */
import * as fc from 'fast-check';
import { PrismaClient } from '@prisma/client';
import { AutorizacionesService } from '../../src/autorizaciones/autorizaciones.service';
import { ListarAutorizacionesQuery } from '../../src/autorizaciones/dto/listar-autorizaciones.query';
import { inicioDelDiaColombia } from '../../src/common/fecha-colombia.util';
import { Rol } from '../../src/auth/sesion.types';

const url = process.env.DATABASE_URL_TEST;
const nombreBd = url ? new URL(url).pathname.replace('/', '') : '';
const habilitada = Boolean(url) && /test/i.test(nombreBd);
const describeDb = habilitada ? describe : describe.skip;

if (!url) {
  // eslint-disable-next-line no-console
  console.warn('[Property 12] DATABASE_URL_TEST no definida: prueba omitida.');
} else if (!habilitada) {
  // eslint-disable-next-line no-console
  console.warn(
    '[Property 12] El nombre de la BD de DATABASE_URL_TEST debe contener "test": prueba omitida.',
  );
}

type Estado = 'AUTORIZADA' | 'EN_AUDITORIA' | 'ANULADA';

interface AutGen {
  estado: Estado;
  copago: number;
  ips: string;
  /** Desplazamiento en ms respecto a las 00:00 del día consultado (Hora_Colombia). */
  offsetMs: number;
}

const DIA = '2026-11-19';
const DIA_MS = 24 * 3600 * 1000;
const IPS_SESION = 'IPS-0231';

const autGen: fc.Arbitrary<AutGen> = fc.record({
  estado: fc.constantFrom<Estado>('AUTORIZADA', 'EN_AUDITORIA', 'ANULADA'),
  copago: fc.integer({ min: 0, max: 300_000 }),
  ips: fc.constantFrom(IPS_SESION, IPS_SESION, 'IPS-0100'),
  // dentro del día, bordes exactos (00:00, 23:59:59.999, 00:00 siguiente, 1 ms antes) y otros días
  offsetMs: fc.oneof(
    fc.integer({ min: 0, max: DIA_MS - 1 }),
    fc.constantFrom(0, -1, DIA_MS - 1, DIA_MS),
    fc.integer({ min: -3 * DIA_MS, max: -1 }),
    fc.integer({ min: DIA_MS, max: 3 * DIA_MS }),
  ),
});

describeDb('Listado del día: métricas y filtrado', () => {
  let prisma: PrismaClient;
  let servicio: AutorizacionesService;

  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url } } });
    await prisma.$connect();
    // listar solo usa PrismaService; las demás dependencias no intervienen.
    servicio = new AutorizacionesService(
      prisma as never,
      undefined as never,
      undefined as never,
      undefined as never,
    );
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  // Feature: vitalia-autorizaciones-copago, Property 12
  /** **Validates: Requirements 10.1, 10.2, 10.3, 10.4, 10.5** */
  it('Property 12: total, copagos_autorizados, en_auditoria e items == modelo de referencia (solo IPS de la sesión, día calendario, sin ANULADA)', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(autGen, { maxLength: 30 }),
        fc.integer({ min: 1, max: 4 }),
        fc.integer({ min: 1, max: 10 }),
        fc.constantFrom<Rol>('RECEPCION_IPS', 'AUDITOR_MEDICO'),
        async (auts, pagina, tamano, rol) => {
          await prisma.$executeRawUnsafe('TRUNCATE TABLE autorizaciones, afiliados CASCADE');
          const afiliado = await prisma.afiliado.create({
            data: {
              documento: '1000001',
              inicioPoliza: new Date('2020-01-01'),
              antiguedadReconocida: new Date('2020-01-01'),
            },
          });
          const inicio = inicioDelDiaColombia(DIA).getTime();
          await prisma.autorizacion.createMany({
            data: auts.map((a) => ({
              afiliadoId: afiliado.id,
              servicio: 'LAB001',
              ips: a.ips,
              estado: a.estado,
              copago: BigInt(a.copago),
              diagnostico: 'A00',
              usuarioRegistro: 'test',
              fechaHora: new Date(inicio + a.offsetMs),
            })),
          });

          // Modelo de referencia independiente de SQL
          const delDia = auts.filter(
            (a) =>
              a.ips === IPS_SESION &&
              a.estado !== 'ANULADA' &&
              a.offsetMs >= 0 &&
              a.offsetMs < DIA_MS,
          );
          const esperadoItems = Math.max(
            0,
            Math.min(tamano, delDia.length - (pagina - 1) * tamano),
          );

          const res = await servicio.listar(
            Object.assign(new ListarAutorizacionesQuery(), { fecha: DIA, pagina, tamano }),
            { usuario: 'u', rol, ips: IPS_SESION },
          );

          expect(res.total).toBe(delDia.length);
          expect(res.copagos_autorizados).toBe(
            delDia.filter((a) => a.estado === 'AUTORIZADA').reduce((s, a) => s + a.copago, 0),
          );
          expect(res.en_auditoria).toBe(delDia.filter((a) => a.estado === 'EN_AUDITORIA').length);
          expect(res.items).toHaveLength(esperadoItems);
          for (const it of res.items) {
            expect(it.ips).toBe(IPS_SESION);
            expect(it.estado).not.toBe('ANULADA');
            expect(it.fecha_hora.startsWith(DIA)).toBe(true);
            expect(it.fecha_hora.endsWith('-05:00')).toBe(true);
          }
        },
      ),
      { numRuns: 100 },
    );
  }, 300_000);
});
