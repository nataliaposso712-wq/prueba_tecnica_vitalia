import {
  Matches,
  IsString,
  Validate,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';
import { DateTime } from 'luxon';
import { Reloj, ZONA_COLOMBIA, hoyColombia, relojSistema } from '../../common/fecha-colombia.util';
import { CatalogoService } from '../../catalogo/catalogo.service';
import { ErrorCampo, erroresValidacion } from '../../common/validation';

export const DIAS_MAX_ANTIGUEDAD_ORDEN = 30;

/** `fecha_orden`: AAAA-MM-DD real, entre hoy-30 y hoy (inclusive) en Hora_Colombia. */
export function validarFechaOrden(valor: unknown, reloj: Reloj = relojSistema): boolean {
  if (typeof valor !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) return false;
  const fecha = DateTime.fromFormat(valor, 'yyyy-MM-dd', { zone: ZONA_COLOMBIA });
  if (!fecha.isValid) return false;
  const hoy = DateTime.fromFormat(hoyColombia(reloj), 'yyyy-MM-dd', { zone: ZONA_COLOMBIA });
  const dias = Math.round(hoy.diff(fecha, 'days').days);
  return dias >= 0 && dias <= DIAS_MAX_ANTIGUEDAD_ORDEN;
}

@ValidatorConstraint({ name: 'fechaOrden', async: false })
export class FechaOrdenConstraint implements ValidatorConstraintInterface {
  validate(valor: unknown): boolean {
    return validarFechaOrden(valor);
  }
  defaultMessage(): string {
    return `fecha_orden debe tener formato AAAA-MM-DD, no ser futura y tener máximo ${DIAS_MAX_ANTIGUEDAD_ORDEN} días de antigüedad`;
  }
}

export class RegistrarAutorizacionDto {
  @Matches(/^\d{6,10}$/, {
    message: 'documento_afiliado debe contener entre 6 y 10 dígitos numéricos',
  })
  @IsString({ message: 'documento_afiliado debe contener entre 6 y 10 dígitos numéricos' })
  documento_afiliado!: string;

  /** Formato aquí; la pertenencia al catálogo de la IPS se valida con `validarServicioEnCatalogo`. */
  @Matches(/^[A-Za-z0-9-]{1,20}$/, { message: 'servicio debe ser un código de servicio válido' })
  @IsString({ message: 'servicio debe ser un código de servicio válido' })
  servicio!: string;

  @Matches(/^[A-Z]\d{2}(\.\d)?$/, {
    message:
      'diagnostico debe ser una letra mayúscula, dos dígitos y opcionalmente punto y un dígito',
  })
  @IsString({
    message:
      'diagnostico debe ser una letra mayúscula, dos dígitos y opcionalmente punto y un dígito',
  })
  diagnostico!: string;

  @Validate(FechaOrdenConstraint)
  fecha_orden!: string;
}

/**
 * Gancho de pertenencia al catálogo (Requirement 1.3). Depende de la IPS de la
 * Sesion, por lo que lo invoca el controller/servicio tras el pipe.
 * Lanza el mismo 400 `{ errores: [{ campo: 'servicio', ... }] }`.
 * Si el DTO ya tuvo otros errores, el pipe respondió antes; para acumularlos
 * todos pase `erroresPrevios`.
 */
export function validarServicioEnCatalogo(
  catalogo: CatalogoService,
  ips: string,
  servicio: string,
  erroresPrevios: ErrorCampo[] = [],
): void {
  if (!catalogo.obtener(ips, servicio)) {
    throw erroresValidacion([
      ...erroresPrevios,
      {
        campo: 'servicio',
        mensaje: 'servicio no está en el catálogo de servicios en convenio de la IPS',
      },
    ]);
  }
}
