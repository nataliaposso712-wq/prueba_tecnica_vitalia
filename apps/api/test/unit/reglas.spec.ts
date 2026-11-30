import { evaluarCarencia } from '../../src/autorizaciones/reglas/carencia.regla';
import { clasificarPreexistencia } from '../../src/autorizaciones/reglas/preexistencia.regla';

const IMG = 'Imágenes de alta complejidad';

describe('carencia', () => {
  it('día 89 está en carencia (S2)', () => {
    expect(evaluarCarencia(IMG, '2026-09-15', '2026-12-13')).toEqual({
      enCarencia: true,
      disponibleDesde: '2026-12-14',
    });
  });
  it('día 90 cumple la carencia', () => {
    expect(evaluarCarencia(IMG, '2026-09-15', '2026-12-14')).toEqual({ enCarencia: false });
  });
  it('S2: 65 días transcurridos, disponible_desde 2026-12-14', () => {
    expect(evaluarCarencia(IMG, '2026-09-15', '2026-11-19')).toEqual({
      enCarencia: true,
      disponibleDesde: '2026-12-14',
    });
  });
  it('laboratorio no tiene carencia', () => {
    expect(evaluarCarencia('Laboratorio clínico', '2026-11-18', '2026-11-19')).toEqual({
      enCarencia: false,
    });
  });
});

describe('preexistencia', () => {
  it('coincide categoría completa', () => {
    expect(clasificarPreexistencia('E11.9', ['E11'])).toEqual({
      estado: 'EN_AUDITORIA',
      motivoRevision: 'PREEXISTENCIA',
    });
  });
  it('misma letra, distinta categoría (J30 vs J45) no coincide', () => {
    expect(clasificarPreexistencia('J30.4', ['J45'])).toEqual({
      estado: 'AUTORIZADA',
      motivoRevision: null,
    });
  });
  it('sin preexistencias', () => {
    expect(clasificarPreexistencia('R51', []).estado).toBe('AUTORIZADA');
  });
});
