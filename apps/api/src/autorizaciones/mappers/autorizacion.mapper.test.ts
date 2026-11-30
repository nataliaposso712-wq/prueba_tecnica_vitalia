import { Autorizacion } from '@prisma/client';
import { enmascararDocumento, mapearAutorizacion } from './autorizacion.mapper';

const fila = {
  id: 'a1',
  afiliadoId: 'f1',
  servicio: '883210',
  ips: 'IPS-0231',
  estado: 'EN_AUDITORIA',
  copago: 0n,
  diagnostico: 'E11.9',
  motivoRevision: 'PREEXISTENCIA',
  usuarioRegistro: 'u',
  fechaHora: new Date('2026-11-14T15:15:00.000Z'),
  creadoEn: new Date(),
} as Autorizacion;

describe('autorizacion.mapper', () => {
  it('enmascara dejando los últimos 4 dígitos', () => {
    expect(enmascararDocumento('43512876')).toBe('XXXX2876');
    expect(enmascararDocumento('123456')).toBe('XX3456');
  });

  it('RECEPCION_IPS no recibe datos de salud', () => {
    const r = mapearAutorizacion(fila, '43512876', 'RECEPCION_IPS');
    expect(r).not.toHaveProperty('diagnostico');
    expect(r).not.toHaveProperty('motivo_revision');
    expect(r.fecha_hora).toBe('2026-11-14T10:15:00.000-05:00');
    expect(JSON.stringify(r)).not.toContain('43512876');
  });

  it('AUDITOR_MEDICO recibe diagnóstico y motivo', () => {
    const r = mapearAutorizacion(fila, '43512876', 'AUDITOR_MEDICO');
    expect(r.diagnostico).toBe('E11.9');
    expect(r.motivo_revision).toBe('PREEXISTENCIA');
  });
});
