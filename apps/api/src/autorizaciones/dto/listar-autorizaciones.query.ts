import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  Max,
  Min,
  Validate,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';
import { DateTime } from 'luxon';
import { ZONA_COLOMBIA } from '../../common/fecha-colombia.util';

export const TAMANO_MAX = 50;
export const TAMANO_POR_DEFECTO = 20;

/** `fecha`: AAAA-MM-DD que existe en el calendario (Requirement 10.3). */
export function validarFechaListado(valor: unknown): boolean {
  if (typeof valor !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) return false;
  return DateTime.fromFormat(valor, 'yyyy-MM-dd', { zone: ZONA_COLOMBIA }).isValid;
}

@ValidatorConstraint({ name: 'fechaListado', async: false })
export class FechaListadoConstraint implements ValidatorConstraintInterface {
  validate(valor: unknown): boolean {
    return validarFechaListado(valor);
  }
  defaultMessage(): string {
    return 'fecha debe ser una fecha válida con formato AAAA-MM-DD';
  }
}

export class ListarAutorizacionesQuery {
  @ApiProperty({
    example: '2026-11-19',
    description: 'Día calendario en Hora_Colombia (AAAA-MM-DD)',
  })
  @Validate(FechaListadoConstraint)
  fecha!: string;

  @ApiPropertyOptional({ minimum: 1, default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'pagina debe ser un entero mayor o igual a 1' })
  @Min(1, { message: 'pagina debe ser un entero mayor o igual a 1' })
  pagina: number = 1;

  @ApiPropertyOptional({ minimum: 1, maximum: TAMANO_MAX, default: TAMANO_POR_DEFECTO })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: `tamano debe ser un entero entre 1 y ${TAMANO_MAX}` })
  @Min(1, { message: `tamano debe ser un entero entre 1 y ${TAMANO_MAX}` })
  @Max(TAMANO_MAX, { message: `tamano debe ser un entero entre 1 y ${TAMANO_MAX}` })
  tamano: number = TAMANO_POR_DEFECTO;
}
