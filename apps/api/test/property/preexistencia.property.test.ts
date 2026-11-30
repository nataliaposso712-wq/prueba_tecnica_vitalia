import * as fc from 'fast-check';
import { clasificarPreexistencia } from '../../src/autorizaciones/reglas/preexistencia.regla';

const LETRAS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
const categoria = fc
  .tuple(fc.constantFrom(...LETRAS), fc.integer({ min: 0, max: 99 }))
  .map(([l, n]) => `${l}${String(n).padStart(2, '0')}`);
const sufijo = fc.constantFrom('', '.9', '.0', '.45');
const diagnostico = fc.tuple(categoria, sufijo).map(([c, s]) => c + s);
const preexistencias = fc.array(categoria, { maxLength: 6 });

describe('Preexistencia (propiedad)', () => {
  // Feature: vitalia-autorizaciones-copago, Property 6
  // **Validates: Requirements 5.1, 5.2, 5.3, 5.4**
  it('EN_AUDITORIA/PREEXISTENCIA si y solo si la categoría de 3 caracteres coincide', () => {
    fc.assert(
      fc.property(diagnostico, preexistencias, (dx, pre) => {
        const esperado = pre.includes(dx.substring(0, 3));
        const r = clasificarPreexistencia(dx, pre);
        if (esperado) {
          expect(r).toEqual({ estado: 'EN_AUDITORIA', motivoRevision: 'PREEXISTENCIA' });
        } else {
          expect(r).toEqual({ estado: 'AUTORIZADA', motivoRevision: null });
        }
      }),
      { numRuns: 100 },
    );
  });

  // Feature: vitalia-autorizaciones-copago, Property 6
  it('coincidir solo la letra inicial no cuenta como preexistencia', () => {
    fc.assert(
      fc.property(
        categoria,
        categoria.filter((c) => c.length === 3),
        sufijo,
        (dxCat, otra, s) => {
          fc.pre(dxCat !== otra && dxCat[0] === otra[0]);
          expect(clasificarPreexistencia(dxCat + s, [otra]).estado).toBe('AUTORIZADA');
        },
      ),
      { numRuns: 100 },
    );
  });
});
