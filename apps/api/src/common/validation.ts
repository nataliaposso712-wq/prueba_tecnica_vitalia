import { BadRequestException, ValidationError, ValidationPipe } from '@nestjs/common';

export interface ErrorCampo {
  campo: string;
  mensaje: string;
}

/** Aplana errores anidados con ruta `padre.hijo`. */
function aplanar(errores: ValidationError[], prefijo = ''): ErrorCampo[] {
  const salida: ErrorCampo[] = [];
  for (const e of errores) {
    const campo = prefijo ? `${prefijo}.${e.property}` : e.property;
    if (e.constraints) {
      // Un mensaje por campo: los de class-validator, en orden estable.
      salida.push({ campo, mensaje: Object.values(e.constraints).join('; ') });
    }
    if (e.children?.length) {
      salida.push(...aplanar(e.children, campo));
    }
  }
  return salida;
}

/** 400 con el cuerpo `{ errores: [{ campo, mensaje }] }` (Requirements 1.6, 10.3). */
export function erroresValidacion(errores: ErrorCampo[]): BadRequestException {
  return new BadRequestException({ errores });
}

export function exceptionFactory(errores: ValidationError[]): BadRequestException {
  return erroresValidacion(aplanar(errores));
}

/**
 * ValidationPipe global (D-03): acumula todos los errores, ignora campos no
 * declarados (Requirement 1.8) y transforma payloads a instancias del DTO.
 */
export function crearValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    transform: true,
    whitelist: true,
    stopAtFirstError: false,
    exceptionFactory,
  });
}
