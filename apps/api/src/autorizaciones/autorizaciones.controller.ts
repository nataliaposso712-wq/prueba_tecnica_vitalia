import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { AuthGuard } from '../auth/auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { Sesion } from '../auth/sesion.types';
import { AutorizacionesService, ListadoAutorizaciones } from './autorizaciones.service';
import { ListarAutorizacionesQuery } from './dto/listar-autorizaciones.query';
import { RegistrarAutorizacionDto } from './dto/registrar-autorizacion.dto';
import { AutorizacionRespuesta, mapearAutorizacion } from './mappers/autorizacion.mapper';

@ApiTags('autorizaciones')
@ApiBearerAuth()
@Controller('api/v1/autorizaciones')
@UseGuards(AuthGuard, RolesGuard)
export class AutorizacionesController {
  constructor(private readonly servicio: AutorizacionesService) {}

  @Post()
  @Roles('RECEPCION_IPS')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Registra una orden médica y devuelve la autorización resultante' })
  @ApiCreatedResponse({
    description: 'Autorización creada. Sin diagnostico ni motivo_revision para RECEPCION_IPS.',
    schema: {
      example: {
        id: '0b8f7d6e-3c1a-4d2b-9a55-6f1e2c3d4a5b',
        afiliado_enmascarado: 'XXXX2876',
        servicio: '883210',
        estado: 'AUTORIZADA',
        copago: 300000,
        ips: 'IPS-0231',
        fecha_hora: '2026-11-14T10:15:00.000-05:00',
      },
    },
  })
  @ApiBadRequestResponse({
    description: 'Campos inválidos (se acumulan todos los errores)',
    schema: {
      example: {
        errores: [
          {
            campo: 'diagnostico',
            mensaje:
              'diagnostico debe ser una letra mayúscula, dos dígitos y opcionalmente punto y un dígito',
          },
        ],
      },
    },
  })
  @ApiUnauthorizedResponse({
    description: 'Token ausente, inválido o vencido',
    schema: { example: { statusCode: 401, message: 'Unauthorized' } },
  })
  @ApiForbiddenResponse({
    description: 'El rol no puede registrar autorizaciones',
    schema: { example: { statusCode: 403, message: 'Forbidden' } },
  })
  @ApiNotFoundResponse({
    description: 'El documento no corresponde a un afiliado con póliza vigente',
    schema: { example: { statusCode: 404, message: 'Not Found' } },
  })
  @ApiConflictResponse({
    description: 'Servicio en periodo de carencia; no se persiste nada',
    schema: {
      example: {
        codigo: 'SERVICIO_EN_CARENCIA',
        mensaje:
          'El servicio aún no está disponible para el afiliado; podrá autorizarse desde 2026-12-14',
        disponible_desde: '2026-12-14',
      },
    },
  })
  async registrar(
    @Body() dto: RegistrarAutorizacionDto,
    @Req() req: { sesion: Sesion },
  ): Promise<AutorizacionRespuesta> {
    const { autorizacion, documentoAfiliado } = await this.servicio.registrar(dto, req.sesion);
    return mapearAutorizacion(autorizacion, documentoAfiliado, req.sesion.rol);
  }

  @Get()
  @Roles('RECEPCION_IPS', 'AUDITOR_MEDICO')
  @ApiOperation({
    summary: 'Lista paginada de autorizaciones del día de la IPS de la sesión, con totales',
  })
  @ApiOkResponse({
    description:
      'Totales calculados sobre todo el día (excluye ANULADA). diagnostico y motivo_revision solo para AUDITOR_MEDICO.',
    schema: {
      example: {
        items: [
          {
            id: '0b8f7d6e-3c1a-4d2b-9a55-6f1e2c3d4a5b',
            afiliado_enmascarado: 'XXXX2876',
            servicio: '883210',
            estado: 'AUTORIZADA',
            copago: 300000,
            ips: 'IPS-0231',
            fecha_hora: '2026-11-19T10:15:00.000-05:00',
          },
        ],
        pagina: 1,
        tamano: 50,
        total: 38,
        copagos_autorizados: 1250300,
        en_auditoria: 2,
        calculado_en: '2026-11-19T15:30:00.000-05:00',
      },
    },
  })
  @ApiBadRequestResponse({
    description: 'fecha inválida, pagina < 1 o tamano > 50',
    schema: {
      example: {
        errores: [{ campo: 'tamano', mensaje: 'tamano debe ser un entero entre 1 y 50' }],
      },
    },
  })
  @ApiUnauthorizedResponse({
    description: 'Token ausente, inválido o vencido',
    schema: { example: { statusCode: 401, message: 'Unauthorized' } },
  })
  async listar(
    @Query() query: ListarAutorizacionesQuery,
    @Req() req: { sesion: Sesion },
  ): Promise<ListadoAutorizaciones> {
    return this.servicio.listar(query, req.sesion);
  }
}
