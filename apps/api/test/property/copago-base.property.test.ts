import * as fc from 'fast-check';
import {
  GRUPO_IMAGENES,
  GRUPO_LABORATORIO,
  LiquidacionService,
} from '../../src/autorizaciones/liquidacion.service';

// Oráculo independiente con BigInt: round-half-up(tarifa * pct / 100, a la centena)
function esperado(tarifa: number, pct: number): number {
  const t = BigInt(tarifa) * BigInt(pct); // centésimas de peso
  return Number(((t + 5000n) / 10000n) * 100n);
}

describe('Property 7: Copago base por grupo de servicio', () => {
  const service = new LiquidacionService();

  // Feature: vitalia-autorizaciones-copago, Property 7
  // **Validates: Requirements 6.1, 6.2, 6.6**
  it('copago base = 20% (Laboratorio) o 30% (Imágenes) redondeado a la centena, entero múltiplo de 100', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 100_000_000 }),
        fc.constantFrom({ grupo: GRUPO_LABORATORIO, pct: 20 }, { grupo: GRUPO_IMAGENES, pct: 30 }),
        (tarifa, { grupo, pct }) => {
          const { copagoBase } = service.liquidar({ tarifa, grupo, acumuladoAnual: 0 });
          return (
            Number.isInteger(copagoBase) &&
            copagoBase % 100 === 0 &&
            copagoBase === esperado(tarifa, pct)
          );
        },
      ),
      { numRuns: 200 },
    );
  });

  it('redondea mitades hacia arriba (ejemplo: 20% de 2.250 = 450 -> 500)', () => {
    expect(
      service.liquidar({ tarifa: 2250, grupo: GRUPO_LABORATORIO, acumuladoAnual: 0 }).copagoBase,
    ).toBe(500);
  });
});
