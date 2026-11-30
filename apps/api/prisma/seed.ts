import { EstadoAutorizacion, PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const USUARIO_SEED = 'seed';

// Afiliados de ejemplo (tabla 4.1). Fechas de calendario en UTC medianoche (columnas date).
const afiliados = [
  {
    id: 'af-1001',
    documento: '43512876',
    inicioPoliza: '2026-09-15',
    antiguedadReconocida: '2021-04-01',
    preexistenciasCie10: [] as string[],
    copagosExternosAnioActual: 0n,
  },
  {
    id: 'af-1002',
    documento: '1036654210',
    inicioPoliza: '2026-09-15',
    antiguedadReconocida: '2026-09-15',
    preexistenciasCie10: [],
    copagosExternosAnioActual: 0n,
  },
  {
    id: 'af-1003',
    documento: '71654332',
    inicioPoliza: '2024-02-01',
    antiguedadReconocida: '2018-02-01',
    preexistenciasCie10: ['E11'],
    copagosExternosAnioActual: 1_050_000n,
  },
  {
    id: 'af-1004',
    documento: '32109876',
    inicioPoliza: '2023-12-10',
    antiguedadReconocida: '2023-12-10',
    preexistenciasCie10: [],
    copagosExternosAnioActual: 940_050n,
  },
  {
    id: 'af-1005',
    documento: '1152448901',
    inicioPoliza: '2026-08-20',
    antiguedadReconocida: '2026-08-20',
    preexistenciasCie10: ['J45'],
    copagosExternosAnioActual: 0n,
  },
];

// Autorizaciones ya registradas (tabla 4.1), hora de Colombia (-05:00).
// El diagnostico no viene en el enunciado: se usa uno sintetico coherente con el servicio.
const autorizaciones = [
  { n: 1, af: 'af-1003', servicio: '883210', copago: 300_000n, estado: 'AUTORIZADA', ips: 'IPS-0231', fecha: '2026-01-20T10:15:00-05:00', diagnostico: 'G43.9' },
  { n: 2, af: 'af-1003', servicio: '879111', copago: 123_600n, estado: 'AUTORIZADA', ips: 'IPS-0118', fecha: '2026-07-14T09:40:00-05:00', diagnostico: 'R51' },
  { n: 3, af: 'af-1004', servicio: '879111', copago: 123_600n, estado: 'AUTORIZADA', ips: 'IPS-0231', fecha: '2025-12-09T21:10:00-05:00', diagnostico: 'R51' },
  { n: 4, af: 'af-1004', servicio: '879111', copago: 123_600n, estado: 'AUTORIZADA', ips: 'IPS-0231', fecha: '2025-12-18T08:40:00-05:00', diagnostico: 'R51' },
  { n: 5, af: 'af-1004', servicio: '883210', copago: 300_000n, estado: 'ANULADA', ips: 'IPS-0077', fecha: '2026-06-02T11:20:00-05:00', diagnostico: 'M54.5' },
  // Autorizacion inicial de AF-1005 por 7.700 de las 07:05 (cuenta en el listado de S1 a S7)
  { n: 6, af: 'af-1005', servicio: '902210', copago: 7_700n, estado: 'AUTORIZADA', ips: 'IPS-0231', fecha: '2026-11-19T07:05:00-05:00', diagnostico: 'J30.4' },
] as const;

// UUID deterministas para que el seed sea idempotente.
const uuid = (prefijo: string, n: number): string =>
  `${prefijo}-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;

const afiliadoUuid = (clave: string): string => uuid('a0000000', Number(clave.slice(-4)));

async function main(): Promise<void> {
  for (const a of afiliados) {
    const datos = {
      documento: a.documento,
      inicioPoliza: new Date(`${a.inicioPoliza}T00:00:00Z`),
      antiguedadReconocida: new Date(`${a.antiguedadReconocida}T00:00:00Z`),
      preexistenciasCie10: a.preexistenciasCie10,
      copagosExternosAnioActual: a.copagosExternosAnioActual,
    };
    await prisma.afiliado.upsert({
      where: { id: afiliadoUuid(a.id) },
      create: { id: afiliadoUuid(a.id), ...datos },
      update: datos,
    });
  }

  // Autorizaciones inmutables: solo se insertan; las ya existentes se omiten.
  await prisma.autorizacion.createMany({
    data: autorizaciones.map((x) => ({
      id: uuid('b0000000', x.n),
      afiliadoId: afiliadoUuid(x.af),
      servicio: x.servicio,
      ips: x.ips,
      estado: x.estado as EstadoAutorizacion,
      copago: x.copago,
      diagnostico: x.diagnostico,
      motivoRevision: null,
      usuarioRegistro: USUARIO_SEED,
      fechaHora: new Date(x.fecha),
    })),
    skipDuplicates: true,
  });
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
