import { ConflictException, Injectable } from '@nestjs/common';
import { Autorizacion, PrismaClient } from '@prisma/client';
import { Sesion } from '../auth/sesion.types';
import { AfiliadosService } from '../afiliados/afiliados.service';
import { CatalogoService } from '../catalogo/catalogo.service';
import { ErrorCampo } from '../common/validation';
import {
  AnioVigencia,
  Reloj,
  anioVigencia,
  formatoConOffset,
  hoyColombia,
  inicioDelDiaColombia,
  relojSistema,
  sumarDias,
} from '../common/fecha-colombia.util';
import { PrismaService } from '../prisma/prisma.service';
import { ListarAutorizacionesQuery } from './dto/listar-autorizaciones.query';
import {
  RegistrarAutorizacionDto,
  validarServicioEnCatalogo,
} from './dto/registrar-autorizacion.dto';
import { AutorizacionRespuesta, mapearAutorizacion } from './mappers/autorizacion.mapper';
import { LiquidacionService } from './liquidacion.service';
import { evaluarCarencia } from './reglas/carencia.regla';
import { clasificarPreexistencia } from './reglas/preexistencia.regla';

export interface AutorizacionRegistrada {
  autorizacion: Autorizacion;
  /** Documento completo del afiliado; el mapper de salida lo enmascara. */
  documentoAfiliado: string;
}

/**
 * Agregación SQL del acumulado anual (Requirements 7.1, 7.2, 7.3): suma el copago de las
 * autorizaciones AUTORIZADA del afiliado dentro del año de vigencia, de cualquier IPS.
 * Extraída como función exportada para probarla contra PostgreSQL real.
 */
export async function sumarAutorizadasEnVigencia(
  tx: Pick<PrismaClient, '$queryRaw'>,
  afiliadoId: string,
  vigencia: AnioVigencia,
): Promise<number> {
  const suma = await tx.$queryRaw<{ total: bigint }[]>`
    SELECT COALESCE(SUM(copago), 0)::bigint AS total
    FROM autorizaciones
    WHERE afiliado_id = ${afiliadoId}::uuid
      AND estado = 'AUTORIZADA'
      AND fecha_hora >= ${vigencia.inicio}
      AND fecha_hora <= ${vigencia.fin}`;
  return Number(suma[0]?.total ?? 0n);
}

@Injectable()
export class AutorizacionesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly afiliados: AfiliadosService,
    private readonly catalogo: CatalogoService,
    private readonly liquidacion: LiquidacionService,
  ) {}

  /**
   * Registro transaccional (D-07). Orden: servicio en catálogo (400) -> afiliado
   * vigente (404) -> carencia (409, sin persistir) -> preexistencia -> liquidación
   * -> INSERT. La IPS y el usuario salen siempre de la sesión.
   */
  async registrar(
    dto: RegistrarAutorizacionDto,
    sesion: Sesion,
    reloj: Reloj = relojSistema,
    erroresPrevios: ErrorCampo[] = [],
  ): Promise<AutorizacionRegistrada> {
    validarServicioEnCatalogo(this.catalogo, sesion.ips, dto.servicio, erroresPrevios);
    const servicio = this.catalogo.obtener(sesion.ips, dto.servicio)!;

    const afiliado = await this.afiliados.buscarVigentePorDocumento(dto.documento_afiliado, reloj);

    const carencia = evaluarCarencia(
      servicio.grupo,
      afiliado.antiguedadReconocida,
      hoyColombia(reloj),
    );
    if (carencia.enCarencia) {
      throw new ConflictException({
        codigo: 'SERVICIO_EN_CARENCIA',
        mensaje: `El servicio aún no está disponible para el afiliado; podrá autorizarse desde ${carencia.disponibleDesde}`,
        disponible_desde: carencia.disponibleDesde,
      });
    }

    const clasificacion = clasificarPreexistencia(dto.diagnostico, afiliado.preexistenciasCie10);
    const ahora = reloj.ahora();

    const autorizacion = await this.prisma.$transaction(async (tx) => {
      // Serializa solo las peticiones del mismo afiliado (Requirements 8.1, 8.3).
      const bloqueada = await tx.$queryRaw<{ copagos_externos: bigint }[]>`
        SELECT copagos_externos_anio_actual AS copagos_externos
        FROM afiliados WHERE id = ${afiliado.id}::uuid FOR UPDATE`;
      const copagosExternos = Number(bloqueada[0]?.copagos_externos ?? 0n);

      let copago = 0;
      if (clasificacion.estado === 'AUTORIZADA') {
        const vigencia = anioVigencia(afiliado.inicioPoliza, ahora);
        const acumuladoAnual =
          copagosExternos + (await sumarAutorizadasEnVigencia(tx, afiliado.id, vigencia));
        copago = this.liquidacion.liquidar({
          tarifa: servicio.tarifa,
          grupo: servicio.grupo,
          acumuladoAnual,
        }).copagoFinal;
      }

      return tx.autorizacion.create({
        data: {
          afiliadoId: afiliado.id,
          servicio: servicio.codigo,
          ips: sesion.ips,
          estado: clasificacion.estado,
          copago: BigInt(copago),
          diagnostico: dto.diagnostico,
          motivoRevision: clasificacion.motivoRevision,
          usuarioRegistro: sesion.usuario,
          fechaHora: ahora,
        },
      });
    });

    return { autorizacion, documentoAfiliado: afiliado.documento };
  }

  /**
   * Listado del día de la IPS de la sesión (Requirements 2.4, 10.x). El día es un
   * calendario en Hora_Colombia [00:00, 00:00 siguiente). Los totales se agregan en
   * la BD sobre todo el día; ANULADA queda fuera de items y totales.
   */
  async listar(
    query: ListarAutorizacionesQuery,
    sesion: Sesion,
    reloj: Reloj = relojSistema,
  ): Promise<ListadoAutorizaciones> {
    const desde = inicioDelDiaColombia(query.fecha);
    const hasta = sumarDias(desde, 1);
    const where = {
      ips: sesion.ips,
      estado: { not: 'ANULADA' as const },
      fechaHora: { gte: desde, lt: hasta },
    };

    const [filas, porEstado] = await Promise.all([
      this.prisma.autorizacion.findMany({
        where,
        orderBy: [{ fechaHora: 'desc' }, { id: 'desc' }],
        skip: (query.pagina - 1) * query.tamano,
        take: query.tamano,
        include: { afiliado: { select: { documento: true } } },
      }),
      this.prisma.autorizacion.groupBy({
        by: ['estado'],
        where,
        _count: { _all: true },
        _sum: { copago: true },
      }),
    ]);

    let total = 0;
    let copagosAutorizados = 0n;
    let enAuditoria = 0;
    for (const g of porEstado) {
      total += g._count._all;
      if (g.estado === 'AUTORIZADA') copagosAutorizados += g._sum.copago ?? 0n;
      if (g.estado === 'EN_AUDITORIA') enAuditoria += g._count._all;
    }

    return {
      items: filas.map((f) => mapearAutorizacion(f, f.afiliado.documento, sesion.rol)),
      pagina: query.pagina,
      tamano: query.tamano,
      total,
      copagos_autorizados: Number(copagosAutorizados),
      en_auditoria: enAuditoria,
      calculado_en: formatoConOffset(reloj.ahora()),
    };
  }
}

export interface ListadoAutorizaciones {
  items: AutorizacionRespuesta[];
  pagina: number;
  tamano: number;
  total: number;
  copagos_autorizados: number;
  en_auditoria: number;
  calculado_en: string;
}
