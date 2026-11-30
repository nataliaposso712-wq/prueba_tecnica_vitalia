import * as fc from 'fast-check';
import {
  evaluarCarencia,
  sumarDiasFecha,
  GRUPO_IMAGENES_ALTA_COMPLEJIDAD,
} from '../../src/autorizaciones/reglas/carencia.regla';

const MS_DIA = 86_400_000;
const BASE = Date.UTC(2000, 0, 1);
const aFecha = (ms: number) => new Date(ms).toISOString().slice(0, 10);

// Antigüedad entre 2000-01-01 y ~2040; offset en días de "hoy" respecto a disponible_desde.
const antiguedadArb = fc.integer({ min: 0, max: 14_600 }).map((d) => aFecha(BASE + d * MS_DIA));
const offsetArb = fc.oneof(
  fc.constantFrom(-91, -90, -2, -1, 0, 1, 2), // incluye día 89 (-1) y día 90 (0)
  fc.integer({ min: -400, max: 400 }),
);
const grupoNoImagenArb = fc.oneof(
  fc.constant('Laboratorio clínico'),
  fc.string({ maxLength: 20 }).filter((g) => g !== GRUPO_IMAGENES_ALTA_COMPLEJIDAD),
);

describe('Property 4: Carencia de imágenes de alta complejidad', () => {
  // Feature: vitalia-autorizaciones-copago, Property 4
  // **Validates: Requirements 4.1, 4.2, 4.3**
  it('imágenes: en carencia sii hoy < antigüedad+90, con disponibleDesde = antigüedad+90', () => {
    fc.assert(
      fc.property(antiguedadArb, offsetArb, (antiguedad, offset) => {
        const disponible = sumarDiasFecha(antiguedad, 90);
        const hoy = sumarDiasFecha(disponible, offset);
        const r = evaluarCarencia(GRUPO_IMAGENES_ALTA_COMPLEJIDAD, antiguedad, hoy);
        if (offset < 0) {
          expect(r).toEqual({ enCarencia: true, disponibleDesde: disponible });
        } else {
          expect(r).toEqual({ enCarencia: false });
        }
      }),
      { numRuns: 200 },
    );
  });

  // Feature: vitalia-autorizaciones-copago, Property 4
  // **Validates: Requirements 4.1, 4.2, 4.3**
  it('bordes: día 89 en carencia y día 90 disponible para cualquier antigüedad', () => {
    fc.assert(
      fc.property(antiguedadArb, (antiguedad) => {
        const dia89 = sumarDiasFecha(antiguedad, 89);
        const dia90 = sumarDiasFecha(antiguedad, 90);
        expect(evaluarCarencia(GRUPO_IMAGENES_ALTA_COMPLEJIDAD, antiguedad, dia89)).toEqual({
          enCarencia: true,
          disponibleDesde: dia90,
        });
        expect(evaluarCarencia(GRUPO_IMAGENES_ALTA_COMPLEJIDAD, antiguedad, dia90)).toEqual({
          enCarencia: false,
        });
      }),
      { numRuns: 100 },
    );
  });

  // Feature: vitalia-autorizaciones-copago, Property 4
  // **Validates: Requirements 4.1, 4.2, 4.3**
  it('otros grupos (p. ej. Laboratorio clínico) nunca están en carencia', () => {
    fc.assert(
      fc.property(grupoNoImagenArb, antiguedadArb, offsetArb, (grupo, antiguedad, offset) => {
        const hoy = sumarDiasFecha(antiguedad, 90 + offset);
        expect(evaluarCarencia(grupo, antiguedad, hoy)).toEqual({ enCarencia: false });
      }),
      { numRuns: 100 },
    );
  });
});
