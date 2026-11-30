import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Reloj, hoyColombia, relojSistema } from '../common/fecha-colombia.util';

export interface AfiliadoVigente {
  id: string;
  documento: string;
  /** yyyy-MM-dd */
  inicioPoliza: string;
  /** yyyy-MM-dd */
  antiguedadReconocida: string;
  /** Categorías CIE-10 de tres caracteres. */
  preexistenciasCie10: string[];
  /** Pesos enteros del año de vigencia, informados por el core (Requirement 7.5). */
  copagosExternosAnioActual: number;
}

/** Los campos @db.Date llegan como medianoche UTC; el día calendario es el de la fecha UTC. */
function diaDeColumnaDate(fecha: Date): string {
  return fecha.toISOString().slice(0, 10);
}

@Injectable()
export class AfiliadosService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Busca por documento un afiliado con póliza vigente: inicio_poliza <= hoy en
   * Hora_Colombia (supuesto A5). Lanza 404 si no existe o aún no está vigente
   * (Requirement 3.1).
   */
  async buscarVigentePorDocumento(
    documento: string,
    reloj: Reloj = relojSistema,
  ): Promise<AfiliadoVigente> {
    const fila = await this.prisma.afiliado.findUnique({ where: { documento } });
    if (!fila) {
      throw new NotFoundException('El documento no corresponde a un afiliado con póliza vigente');
    }

    const inicioPoliza = diaDeColumnaDate(fila.inicioPoliza);
    // yyyy-MM-dd se ordena lexicográficamente igual que cronológicamente.
    if (inicioPoliza > hoyColombia(reloj)) {
      throw new NotFoundException('El documento no corresponde a un afiliado con póliza vigente');
    }

    return {
      id: fila.id,
      documento: fila.documento,
      inicioPoliza,
      antiguedadReconocida: diaDeColumnaDate(fila.antiguedadReconocida),
      preexistenciasCie10: [...fila.preexistenciasCie10],
      copagosExternosAnioActual: Number(fila.copagosExternosAnioActual),
    };
  }
}
