import * as fc from 'fast-check';
import {
  GRUPO_IMAGENES,
  GRUPO_LABORATORIO,
  LiquidacionService,
  TOPE_ANUAL,
  TOPE_EVENTO,
} from '../../src/autorizaciones/liquidacion.service';

describe('Copago final (liquidacion)', () => {
  const service = new LiquidacionService();

  // Feature: vitalia-autorizaciones-copago, Property 8: Copago final nunca supera ninguno de los tres límites
  /** **Validates: Requirements 6.3, 6.4, 6.5** */
  it('Property 8: copago final = min(copagoBase, 300000, disponibleAnual), entero y nunca mayor a los límites', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 20_000_000 }),
        fc.constantFrom(GRUPO_LABORATORIO, GRUPO_IMAGENES),
        // incluye valores por encima del tope anual (disponible = 0)
        fc.integer({ min: 0, max: TOPE_ANUAL + 500_000 }),
        (tarifa, grupo, acumuladoAnual) => {
          const { copagoBase, disponibleAnual, copagoFinal } = service.liquidar({
            tarifa,
            grupo,
            acumuladoAnual,
          });
          expect(copagoFinal).toBe(Math.min(copagoBase, TOPE_EVENTO, disponibleAnual));
          expect(Number.isInteger(copagoFinal)).toBe(true);
          expect(copagoFinal).toBeGreaterThanOrEqual(0);
          expect(copagoFinal).toBeLessThanOrEqual(disponibleAnual);
          expect(copagoFinal).toBeLessThanOrEqual(TOPE_EVENTO);
          expect(copagoFinal).toBeLessThanOrEqual(copagoBase);
        },
      ),
      { numRuns: 200 },
    );
  });

  describe('ejemplos de borde', () => {
    it('copago igual al disponible exacto', () => {
      // tarifa 100.000 laboratorio -> base 20.000; acumulado 1.180.000 -> disponible 20.000
      const r = service.liquidar({
        tarifa: 100_000,
        grupo: GRUPO_LABORATORIO,
        acumuladoAnual: 1_180_000,
      });
      expect(r.copagoBase).toBe(20_000);
      expect(r.disponibleAnual).toBe(20_000);
      expect(r.copagoFinal).toBe(20_000);
    });

    it('disponible igual a 0 produce copago 0', () => {
      const r = service.liquidar({
        tarifa: 500_000,
        grupo: GRUPO_IMAGENES,
        acumuladoAnual: TOPE_ANUAL,
      });
      expect(r.disponibleAnual).toBe(0);
      expect(r.copagoFinal).toBe(0);
    });
  });
});
