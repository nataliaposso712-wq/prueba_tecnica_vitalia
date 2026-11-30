import { Autorizacion } from '@prisma/client';
import { Rol } from '../../auth/sesion.types';
import { formatoConOffset } from '../../common/fecha-colombia.util';

/** Representación pública de una autorización (contrato 4.2). */
export interface AutorizacionRespuesta {
  id: string;
  afiliado_enmascarado: string;
  servicio: string;
  estado: 'AUTORIZADA' | 'EN_AUDITORIA' | 'ANULADA';
  copago: number;
  ips: string;
  fecha_hora: string;
  /** Solo AUDITOR_MEDICO (Requirements 11.1, 11.2). */
  diagnostico?: string;
  /** Solo AUDITOR_MEDICO; null si está AUTORIZADA. */
  motivo_revision?: string | null;
}

/**
 * Enmascara el documento: conserva los últimos 4 dígitos y reemplaza el resto
 * por 'X', manteniendo la longitud original (Requirement 10.7).
 */
export function enmascararDocumento(documento: string): string {
  const visibles = documento.slice(-4);
  return 'X'.repeat(Math.max(documento.length - visibles.length, 0)) + visibles;
}

/**
 * Proyección por rol. `diagnostico` y `motivo_revision` son datos de salud y se
 * omiten (la clave ni aparece) para todo rol distinto de AUDITOR_MEDICO.
 * Reutilizable por el listado (GET).
 */
export function mapearAutorizacion(
  autorizacion: Autorizacion,
  documentoAfiliado: string,
  rol: Rol,
): AutorizacionRespuesta {
  const base: AutorizacionRespuesta = {
    id: autorizacion.id,
    afiliado_enmascarado: enmascararDocumento(documentoAfiliado),
    servicio: autorizacion.servicio,
    estado: autorizacion.estado,
    // Pesos enteros dentro de Number.MAX_SAFE_INTEGER (tope por evento 300.000).
    copago: Number(autorizacion.copago),
    ips: autorizacion.ips,
    fecha_hora: formatoConOffset(autorizacion.fechaHora),
  };
  if (rol === 'AUDITOR_MEDICO') {
    base.diagnostico = autorizacion.diagnostico;
    base.motivo_revision = autorizacion.motivoRevision;
  }
  return base;
}
