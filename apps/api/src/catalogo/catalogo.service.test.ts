import { CatalogoService } from './catalogo.service';

describe('CatalogoService', () => {
  const catalogo = new CatalogoService();

  it('devuelve el servicio en convenio de la IPS con su tarifa', () => {
    const s = catalogo.obtener('IPS-0231', '902210');
    expect(s).toMatchObject({ codigo: '902210', tarifa: 38_500 });
  });

  it('devuelve undefined si el servicio no está en el catálogo de la IPS', () => {
    expect(catalogo.obtener('IPS-0231', '000000')).toBeUndefined();
  });

  it('devuelve undefined si la IPS no existe', () => {
    expect(catalogo.obtener('IPS-XXXX', '902210')).toBeUndefined();
    expect(catalogo.listar('IPS-XXXX')).toEqual([]);
  });

  it('no mezcla servicios entre IPS', () => {
    for (const s of catalogo.listar('IPS-0231')) {
      expect(catalogo.obtener('IPS-0231', s.codigo)).toBe(s);
    }
  });
});
