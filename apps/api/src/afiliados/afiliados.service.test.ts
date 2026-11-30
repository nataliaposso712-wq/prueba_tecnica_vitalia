import { NotFoundException } from '@nestjs/common';
import { AfiliadosService } from './afiliados.service';
import { PrismaService } from '../prisma/prisma.service';

const fila = {
  id: 'uuid-1',
  documento: '71654332',
  inicioPoliza: new Date('2025-02-01T00:00:00.000Z'),
  antiguedadReconocida: new Date('2024-01-15T00:00:00.000Z'),
  preexistenciasCie10: ['E11', 'J45'],
  copagosExternosAnioActual: BigInt(1050000),
};

function servicio(resultado: unknown): AfiliadosService {
  const prisma = {
    afiliado: { findUnique: async () => resultado },
  } as unknown as PrismaService;
  return new AfiliadosService(prisma);
}

const relojEn = (iso: string) => ({ ahora: () => new Date(iso) });

describe('AfiliadosService.buscarVigentePorDocumento', () => {
  it('devuelve antigüedad, preexistencias y copagos externos de un afiliado vigente', async () => {
    const r = await servicio(fila).buscarVigentePorDocumento(
      '71654332',
      relojEn('2026-07-14T15:00:00Z'),
    );
    expect(r).toEqual({
      id: 'uuid-1',
      documento: '71654332',
      inicioPoliza: '2025-02-01',
      antiguedadReconocida: '2024-01-15',
      preexistenciasCie10: ['E11', 'J45'],
      copagosExternosAnioActual: 1050000,
    });
  });

  it('lanza 404 si el documento no existe', async () => {
    await expect(servicio(null).buscarVigentePorDocumento('1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('lanza 404 si la póliza inicia después de hoy en Hora_Colombia', async () => {
    await expect(
      servicio(fila).buscarVigentePorDocumento('71654332', relojEn('2025-01-31T12:00:00Z')),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('usa el día de Colombia: 2025-02-01 03:00Z aún es 31-ene en Bogotá', async () => {
    await expect(
      servicio(fila).buscarVigentePorDocumento('71654332', relojEn('2025-02-01T03:00:00Z')),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      servicio(fila).buscarVigentePorDocumento('71654332', relojEn('2025-02-01T05:00:00Z')),
    ).resolves.toBeDefined();
  });
});
