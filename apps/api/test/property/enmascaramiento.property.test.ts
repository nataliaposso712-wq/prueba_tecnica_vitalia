import * as fc from 'fast-check';
import {
  enmascararDocumento,
  mapearAutorizacion,
} from '../../src/autorizaciones/mappers/autorizacion.mapper';

const documentoArb = fc
  .integer({ min: 6, max: 10 })
  .chain((n) => fc.stringMatching(new RegExp(`^[0-9]{${n}}$`)));

const autorizacionBase: any = {
  id: '00000000-0000-0000-0000-000000000001',
  servicio: 'Consulta',
  estado: 'AUTORIZADA',
  copago: 10000,
  ips: 'IPS Central',
  fechaHora: new Date('2026-01-15T15:00:00Z'),
  diagnostico: 'J00',
  motivoRevision: null,
};

describe('Property 14: Enmascaramiento del documento', () => {
  // Feature: vitalia-autorizaciones-copago, Property 14
  // **Validates: Requirements 11.2, 11.3**
  it('conserva longitud y últimos 4 dígitos; el resto es X', () => {
    fc.assert(
      fc.property(
        documentoArb,
        fc.constantFrom('ASESOR_COMERCIAL', 'AUDITOR_MEDICO', 'PRESTADOR'),
        (doc, rol) => {
          const m = enmascararDocumento(doc);
          expect(m).toHaveLength(doc.length);
          expect(m.slice(-4)).toBe(doc.slice(-4));
          expect(m.slice(0, -4)).toMatch(/^X*$/);

          const r = mapearAutorizacion(autorizacionBase, doc, rol as any);
          expect(r.afiliado_enmascarado).toBe(m);
          expect(JSON.stringify(r)).not.toContain(doc);
        },
      ),
      { numRuns: 100 },
    );
  });
});
