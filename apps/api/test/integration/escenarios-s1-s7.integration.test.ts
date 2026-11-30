/**
 * Pruebas de integración (Supertest + PostgreSQL real) de los escenarios S1 a S7 de
 * `enunciado-candidato.md` y de los bordes de vigencia, aniversario, carencia, tope y fecha de orden.
 *
 * Se omiten limpiamente si DATABASE_URL_TEST no está definida (o si el nombre de la BD no contiene
 * "test", porque la prueba hace TRUNCATE). Para ejecutarlas:
 *   docker run -d --name vitalia-pg-integ -p 5443:5432 -e POSTGRES_PASSWORD=x -e POSTGRES_DB=vitalia_test_int postgres:16-alpine
 *   (en apps/api) DATABASE_URL=postgresql://postgres:x@localhost:5443/vitalia_test_int npx prisma migrate deploy
 *   DATABASE_URL_TEST=postgresql://postgres:x@localhost:5443/vitalia_test_int npx jest test/integration
 * La prueba vuelve a cargar el seed por su cuenta.
 *
 * Reloj: la API usa `new Date()` (también el validador de `fecha_orden`), así que se congela
 * únicamente `Date` con los fake timers de Jest y se fija "ahora" en cada petición.
 *
 * Requirements: 3.1, 3.2, 3.3, 4.1, 4.2, 4.3, 5.1, 6.1, 6.3, 6.5, 7.1, 7.4 (y 18.x del enunciado).
 */
import { execSync } from 'child_process';
import * as path from 'path';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import * as jwt from 'jsonwebtoken';
import request from 'supertest';

const url = process.env.DATABASE_URL_TEST;
const nombreBd = url ? new URL(url).pathname.replace('/', '') : '';
const habilitada = Boolean(url) && /test/i.test(nombreBd);
const describeDb = habilitada ? describe : describe.skip;

if (!url) {
  // eslint-disable-next-line no-console
  console.warn('[Integración S1-S7] DATABASE_URL_TEST no definida: pruebas omitidas.');
} else if (!habilitada) {
  // eslint-disable-next-line no-console
  console.warn(
    '[Integración S1-S7] El nombre de la BD de DATABASE_URL_TEST debe contener "test": omitidas.',
  );
}

const SECRETO = 'secreto-de-pruebas-integracion-1234';
const RUTA = '/api/v1/autorizaciones';

describeDb('Integración: escenarios S1 a S7 y bordes', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let tokenRecepcion: string;
  let tokenAuditor: string;
  let contadorDocumento = 5_000_000;

  /** Fija "ahora" (solo Date) y registra una orden como RECEPCION_IPS. */
  const post = (cuerpo: Record<string, unknown>, ahora: string, token = tokenRecepcion) => {
    jest.setSystemTime(new Date(ahora));
    return request(app.getHttpServer())
      .post(RUTA)
      .set('Authorization', `Bearer ${token}`)
      .send(cuerpo);
  };
  const get = (consulta: string, ahora: string, token: string) => {
    jest.setSystemTime(new Date(ahora));
    return request(app.getHttpServer())
      .get(`${RUTA}?${consulta}`)
      .set('Authorization', `Bearer ${token}`);
  };
  const contarAutorizaciones = (documento: string) =>
    prisma.autorizacion.count({ where: { afiliado: { documento } } });
  const nuevoDocumento = () => String(++contadorDocumento);

  async function crearAfiliado(datos: {
    inicioPoliza: string;
    antiguedad?: string;
    preexistencias?: string[];
    externos?: bigint;
  }) {
    return prisma.afiliado.create({
      data: {
        documento: nuevoDocumento(),
        inicioPoliza: new Date(`${datos.inicioPoliza}T00:00:00Z`),
        antiguedadReconocida: new Date(`${datos.antiguedad ?? datos.inicioPoliza}T00:00:00Z`),
        preexistenciasCie10: datos.preexistencias ?? [],
        copagosExternosAnioActual: datos.externos ?? 0n,
      },
    });
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.JWT_SECRET = SECRETO;

    prisma = new PrismaClient({ datasources: { db: { url } } });
    await prisma.$connect();
    await prisma.$executeRawUnsafe('TRUNCATE TABLE autorizaciones, afiliados CASCADE');
    execSync('npx prisma db seed', {
      cwd: path.resolve(__dirname, '../..'),
      env: { ...process.env, DATABASE_URL: url },
      stdio: 'pipe',
    });

    const { crearValidationPipe } = await import('../../src/common/validation');
    const { AppModule } = await import('../../src/app.module');
    const modulo = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = modulo.createNestApplication();
    app.useGlobalPipes(crearValidationPipe());
    await app.init();

    tokenRecepcion = jwt.sign(
      { usuario: 'recepcion1', rol: 'RECEPCION_IPS', ips: 'IPS-0231' },
      SECRETO,
      {
        algorithm: 'HS256',
      },
    );
    tokenAuditor = jwt.sign(
      { usuario: 'auditor1', rol: 'AUDITOR_MEDICO', ips: 'IPS-0231' },
      SECRETO,
      {
        algorithm: 'HS256',
      },
    );

    // Solo se congela Date; timers, nextTick e I/O siguen reales.
    jest.useFakeTimers({
      now: new Date('2026-11-19T08:00:00-05:00'),
      doNotFake: [
        'hrtime',
        'nextTick',
        'performance',
        'queueMicrotask',
        'requestAnimationFrame',
        'cancelAnimationFrame',
        'requestIdleCallback',
        'cancelIdleCallback',
        'setImmediate',
        'clearImmediate',
        'setInterval',
        'clearInterval',
        'setTimeout',
        'clearTimeout',
      ],
    });
  }, 120_000);

  afterAll(async () => {
    jest.useRealTimers();
    await app?.close();
    await prisma?.$disconnect();
  });

  // ---------------------------------------------------------------------------------------------
  // Escenarios del enunciado, en orden, el 2026-11-19 (hora de Colombia).
  // ---------------------------------------------------------------------------------------------
  describe('Escenarios S1 a S7 (19 de noviembre de 2026)', () => {
    it('S1: resonancia con copago de 300.000 (tope por evento)', async () => {
      const res = await post(
        {
          documento_afiliado: '43512876',
          servicio: '883210',
          diagnostico: 'G43.9',
          fecha_orden: '2026-11-14',
        },
        '2026-11-19T08:02:00-05:00',
      );
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({
        afiliado_enmascarado: 'XXXX2876',
        servicio: '883210',
        estado: 'AUTORIZADA',
        copago: 300000,
        ips: 'IPS-0231',
      });
      expect(res.body).not.toHaveProperty('diagnostico');
      expect(res.body).not.toHaveProperty('motivo_revision');
    });

    it('S2: tomografía en carencia responde 409 con disponible_desde 2026-12-14 y no persiste', async () => {
      const res = await post(
        {
          documento_afiliado: '1036654210',
          servicio: '879111',
          diagnostico: 'R51',
          fecha_orden: '2026-11-18',
        },
        '2026-11-19T08:15:00-05:00',
      );
      expect(res.status).toBe(409);
      expect(res.body).toMatchObject({
        codigo: 'SERVICIO_EN_CARENCIA',
        disponible_desde: '2026-12-14',
      });
      expect(await contarAutorizaciones('1036654210')).toBe(0);
    });

    it('S3: diagnóstico E11.9 con preexistencia E11 queda EN_AUDITORIA con copago 0', async () => {
      const res = await post(
        {
          documento_afiliado: '71654332',
          servicio: '903895',
          diagnostico: 'E11.9',
          fecha_orden: '2026-11-10',
        },
        '2026-11-19T08:30:00-05:00',
      );
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({
        estado: 'EN_AUDITORIA',
        copago: 0,
        afiliado_enmascarado: 'XXXX4332',
      });
    });

    it('S4: el copago se limita a lo disponible del tope anual (26.400)', async () => {
      const res = await post(
        {
          documento_afiliado: '71654332',
          servicio: '879111',
          diagnostico: 'R51',
          fecha_orden: '2026-11-10',
        },
        '2026-11-19T08:45:00-05:00',
      );
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ estado: 'AUTORIZADA', copago: 26400 });
    });

    it('S5: la autorización del 2025-12-09 (año anterior) no cuenta; copago 136.350', async () => {
      const res = await post(
        {
          documento_afiliado: '32109876',
          servicio: '883210',
          diagnostico: 'M54.5',
          fecha_orden: '2026-11-05',
        },
        '2026-11-19T09:05:00-05:00',
      );
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ estado: 'AUTORIZADA', copago: 136350 });
    });

    it('S6: perfil lipídico con 20 % redondeado a la centena (19.300)', async () => {
      const res = await post(
        {
          documento_afiliado: '1152448901',
          servicio: '903895',
          diagnostico: 'J30.4',
          fecha_orden: '2026-11-17',
        },
        '2026-11-19T09:30:00-05:00',
      );
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ estado: 'AUTORIZADA', copago: 19300 });
    });

    it('S7: hemograma con copago 7.700', async () => {
      const res = await post(
        {
          documento_afiliado: '1152448901',
          servicio: '902210',
          diagnostico: 'J30.4',
          fecha_orden: '2026-11-17',
        },
        '2026-11-19T10:10:00-05:00',
      );
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ estado: 'AUTORIZADA', copago: 7700 });
    });

    it.each([
      ['RECEPCION_IPS', () => tokenRecepcion],
      ['AUDITOR_MEDICO', () => tokenAuditor],
    ])(
      'listado del día para %s: total 7, copagos_autorizados 497.450, en_auditoria 1',
      async (rol, token) => {
        const res = await get(
          'fecha=2026-11-19&pagina=1&tamano=50',
          '2026-11-19T11:00:00-05:00',
          token(),
        );
        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({
          pagina: 1,
          tamano: 50,
          total: 7,
          copagos_autorizados: 497450,
          en_auditoria: 1,
        });
        expect(res.body.items).toHaveLength(7);
        expect(res.body.calculado_en).toMatch(/-05:00$/);

        const enAuditoria = res.body.items.find(
          (i: { estado: string }) => i.estado === 'EN_AUDITORIA',
        );
        if (rol === 'AUDITOR_MEDICO') {
          expect(enAuditoria).toMatchObject({
            diagnostico: 'E11.9',
            motivo_revision: 'PREEXISTENCIA',
          });
        } else {
          expect(enAuditoria).not.toHaveProperty('diagnostico');
          expect(enAuditoria).not.toHaveProperty('motivo_revision');
        }
      },
    );
  });

  // ---------------------------------------------------------------------------------------------
  // Bordes (cada prueba crea sus propios afiliados; se ejecutan después de verificar el listado).
  // ---------------------------------------------------------------------------------------------
  describe('Borde: carencia (día 89 / día 90)', () => {
    // antigüedad 2026-09-15 + 90 días = 2026-12-14 (día 90 ya disponible)
    it('día 89 (2026-12-13, hasta las 23:59) responde 409 y no persiste', async () => {
      const af = await crearAfiliado({ inicioPoliza: '2026-09-15' });
      for (const ahora of ['2026-12-13T00:00:00-05:00', '2026-12-13T23:59:59-05:00']) {
        const res = await post(
          {
            documento_afiliado: af.documento,
            servicio: '879111',
            diagnostico: 'R51',
            fecha_orden: '2026-12-10',
          },
          ahora,
        );
        expect(res.status).toBe(409);
        expect(res.body.disponible_desde).toBe('2026-12-14');
      }
      expect(await contarAutorizaciones(af.documento)).toBe(0);
    });

    it('día 90 (2026-12-14 a las 00:00) se autoriza con copago 123.600', async () => {
      const af = await crearAfiliado({ inicioPoliza: '2026-09-15' });
      const res = await post(
        {
          documento_afiliado: af.documento,
          servicio: '879111',
          diagnostico: 'R51',
          fecha_orden: '2026-12-10',
        },
        '2026-12-14T00:00:00-05:00',
      );
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ estado: 'AUTORIZADA', copago: 123600 });
    });

    it('el laboratorio clínico no tiene carencia el día 1', async () => {
      const af = await crearAfiliado({ inicioPoliza: '2026-11-19' });
      const res = await post(
        {
          documento_afiliado: af.documento,
          servicio: '902210',
          diagnostico: 'R51',
          fecha_orden: '2026-11-19',
        },
        '2026-11-19T12:00:00-05:00',
      );
      expect(res.status).toBe(201);
      expect(res.body.copago).toBe(7700);
    });

    it('la carencia prevalece sobre la preexistencia (409, no EN_AUDITORIA)', async () => {
      const af = await crearAfiliado({ inicioPoliza: '2026-09-15', preexistencias: ['R51'] });
      const res = await post(
        {
          documento_afiliado: af.documento,
          servicio: '879111',
          diagnostico: 'R51',
          fecha_orden: '2026-11-18',
        },
        '2026-11-19T12:00:00-05:00',
      );
      expect(res.status).toBe(409);
      expect(await contarAutorizaciones(af.documento)).toBe(0);
    });
  });

  describe('Borde: fecha_orden (hoy, -30, +1, -31)', () => {
    const ahora = '2026-11-19T12:00:00-05:00';
    const cuerpo = (documento: string, fecha: string) => ({
      documento_afiliado: documento,
      servicio: '902210',
      diagnostico: 'R51',
      fecha_orden: fecha,
    });

    it.each([
      ['hoy', '2026-11-19'],
      ['hoy - 30 días', '2026-10-20'],
    ])('acepta %s', async (_n, fecha) => {
      const af = await crearAfiliado({ inicioPoliza: '2026-01-01' });
      const res = await post(cuerpo(af.documento, fecha), ahora);
      expect(res.status).toBe(201);
    });

    it.each([
      ['hoy + 1 día', '2026-11-20'],
      ['hoy - 31 días', '2026-10-19'],
    ])('rechaza %s con 400 sobre fecha_orden y no persiste', async (_n, fecha) => {
      const af = await crearAfiliado({ inicioPoliza: '2026-01-01' });
      const res = await post(cuerpo(af.documento, fecha), ahora);
      expect(res.status).toBe(400);
      expect(res.body.errores).toEqual([expect.objectContaining({ campo: 'fecha_orden' })]);
      expect(await contarAutorizaciones(af.documento)).toBe(0);
    });

    it('usa el día de Colombia: a las 23:30 del 19 (04:30 UTC del 20), 2026-11-20 sigue siendo futura', async () => {
      const af = await crearAfiliado({ inicioPoliza: '2026-01-01' });
      const res = await post(cuerpo(af.documento, '2026-11-20'), '2026-11-19T23:30:00-05:00');
      expect(res.status).toBe(400);
    });
  });

  describe('Borde: póliza vigente', () => {
    it('documento inexistente responde 404', async () => {
      const res = await post(
        {
          documento_afiliado: '9999999',
          servicio: '902210',
          diagnostico: 'R51',
          fecha_orden: '2026-11-19',
        },
        '2026-11-19T12:00:00-05:00',
      );
      expect(res.status).toBe(404);
    });

    it('póliza que inicia mañana: 404 a las 23:59 de hoy y 201 a las 00:00 del día de inicio', async () => {
      const af = await crearAfiliado({ inicioPoliza: '2026-11-20', antiguedad: '2020-01-01' });
      const cuerpo = {
        documento_afiliado: af.documento,
        servicio: '902210',
        diagnostico: 'R51',
        fecha_orden: '2026-11-19',
      };
      const antes = await post(cuerpo, '2026-11-19T23:59:00-05:00');
      expect(antes.status).toBe(404);
      expect(await contarAutorizaciones(af.documento)).toBe(0);

      const dia = await post({ ...cuerpo, fecha_orden: '2026-11-20' }, '2026-11-20T00:00:00-05:00');
      expect(dia.status).toBe(201);
    });
  });

  describe('Borde: aniversario del año de vigencia (Hora_Colombia)', () => {
    // Póliza iniciada el 10 de diciembre. Autorización de 1.000.000 el 2025-12-09 22:00 (vigencia 2024-12-10..2025-12-09).
    it('23:59 del 2025-12-09 aún cuenta el acumulado anterior (200.000); 00:00 del 2025-12-10 lo reinicia (300.000)', async () => {
      const af = await crearAfiliado({ inicioPoliza: '2023-12-10', antiguedad: '2020-01-01' });
      await prisma.autorizacion.create({
        data: {
          afiliadoId: af.id,
          servicio: '883210',
          ips: 'IPS-0231',
          estado: 'AUTORIZADA',
          copago: 1_000_000n,
          diagnostico: 'R51',
          usuarioRegistro: 'test',
          fechaHora: new Date('2025-12-09T22:00:00-05:00'),
        },
      });
      const cuerpo = (fecha: string) => ({
        documento_afiliado: af.documento,
        servicio: '883210',
        diagnostico: 'R51',
        fecha_orden: fecha,
      });

      const antes = await post(cuerpo('2025-12-09'), '2025-12-09T23:59:00-05:00');
      expect(antes.status).toBe(201);
      expect(antes.body.copago).toBe(200000);

      const despues = await post(cuerpo('2025-12-10'), '2025-12-10T00:00:00-05:00');
      expect(despues.status).toBe(201);
      expect(despues.body.copago).toBe(300000);
    });
  });

  describe('Borde: tope anual', () => {
    it('con disponible exactamente 0 (AF-1003 tras S4) el copago es 0 y se autoriza', async () => {
      const res = await post(
        {
          documento_afiliado: '71654332',
          servicio: '879111',
          diagnostico: 'R51',
          fecha_orden: '2026-11-18',
        },
        '2026-11-19T12:00:00-05:00',
      );
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ estado: 'AUTORIZADA', copago: 0 });
    });

    it('una autorización ANULADA y una EN_AUDITORIA no cuentan para el tope', async () => {
      const af = await crearAfiliado({ inicioPoliza: '2026-01-01', antiguedad: '2020-01-01' });
      for (const estado of ['ANULADA', 'EN_AUDITORIA'] as const) {
        await prisma.autorizacion.create({
          data: {
            afiliadoId: af.id,
            servicio: '883210',
            ips: 'IPS-0077',
            estado,
            copago: 300_000n,
            diagnostico: 'R51',
            usuarioRegistro: 'test',
            fechaHora: new Date('2026-06-02T11:20:00-05:00'),
          },
        });
      }
      const res = await post(
        {
          documento_afiliado: af.documento,
          servicio: '883210',
          diagnostico: 'R51',
          fecha_orden: '2026-11-18',
        },
        '2026-11-19T12:00:00-05:00',
      );
      expect(res.status).toBe(201);
      expect(res.body.copago).toBe(300000);
    });
  });
});
