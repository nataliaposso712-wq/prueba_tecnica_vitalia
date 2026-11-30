import { Injectable } from '@nestjs/common';

export const GRUPO_LABORATORIO = 'Laboratorio clínico';
export const GRUPO_IMAGENES = 'Imágenes de alta complejidad';

export const TOPE_ANUAL = 1_200_000;
export const TOPE_EVENTO = 300_000;

/** Porcentaje del copago base por grupo de servicio (entero, sin decimales). */
const PORCENTAJE_POR_GRUPO: Readonly<Record<string, number>> = {
  [GRUPO_LABORATORIO]: 20,
  [GRUPO_IMAGENES]: 30,
};

export interface EntradaLiquidacion {
  /** Tarifa en convenio, pesos enteros. */
  tarifa: number;
  grupo: string;
  /** Copagos externos + autorizaciones AUTORIZADA del año de vigencia, pesos enteros. */
  acumuladoAnual: number;
}

export interface ResultadoLiquidacion {
  copagoBase: number;
  disponibleAnual: number;
  copagoFinal: number;
}

/**
 * Redondea a la centena más cercana (mitades hacia arriba) usando solo
 * aritmética entera. `valorCentesimas` es el valor expresado en
 * "centésimas de peso" (tarifa * porcentaje), es decir, valor real * 100.
 * Resultado = round(valorCentesimas / 10000) * 100.
 */
export function redondearCentena(valorCentesimas: number): number {
  return Math.floor((valorCentesimas + 5000) / 10000) * 100;
}

/**
 * Liquidación pura del copago (sin acceso a base de datos).
 * Orden: copago base redondeado a la centena, luego
 * min(copagoBase, TOPE_EVENTO, disponibleAnual). El resultado final no se
 * vuelve a redondear, así nunca supera el disponible anual.
 */
@Injectable()
export class LiquidacionService {
  liquidar({ tarifa, grupo, acumuladoAnual }: EntradaLiquidacion): ResultadoLiquidacion {
    const porcentaje = PORCENTAJE_POR_GRUPO[grupo];
    if (porcentaje === undefined) {
      throw new Error(`Grupo de servicio sin copago definido: ${grupo}`);
    }
    if (
      !Number.isSafeInteger(tarifa) ||
      tarifa < 0 ||
      !Number.isSafeInteger(acumuladoAnual) ||
      acumuladoAnual < 0
    ) {
      throw new RangeError('tarifa y acumuladoAnual deben ser enteros no negativos');
    }

    const copagoBase = redondearCentena(tarifa * porcentaje);
    const disponibleAnual = Math.max(0, TOPE_ANUAL - acumuladoAnual);
    const copagoFinal = Math.min(copagoBase, TOPE_EVENTO, disponibleAnual);

    return { copagoBase, disponibleAnual, copagoFinal };
  }
}
