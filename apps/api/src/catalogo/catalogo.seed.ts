import { GRUPO_IMAGENES, GRUPO_LABORATORIO } from '../autorizaciones/liquidacion.service';

export interface ServicioCatalogo {
  codigo: string;
  nombre: string;
  grupo: string;
  /** Tarifa en convenio, en pesos enteros. */
  tarifa: number;
}

/** Servicios en convenio por IPS (tabla 4.1 del enunciado). */
export const CATALOGO_SEED: Readonly<Record<string, readonly ServicioCatalogo[]>> = {
  'IPS-0231': [
    { codigo: '902210', nombre: 'Hemograma', grupo: GRUPO_LABORATORIO, tarifa: 38_500 },
    { codigo: '903895', nombre: 'Perfil lipídico', grupo: GRUPO_LABORATORIO, tarifa: 96_400 },
    {
      codigo: '879111',
      nombre: 'Tomografía computarizada simple',
      grupo: GRUPO_IMAGENES,
      tarifa: 412_000,
    },
    {
      codigo: '883210',
      nombre: 'Resonancia magnética simple',
      grupo: GRUPO_IMAGENES,
      tarifa: 1_180_000,
    },
  ],
};
