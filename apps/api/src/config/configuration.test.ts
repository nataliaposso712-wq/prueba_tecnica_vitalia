import * as fc from 'fast-check';
import { loadConfig } from './configuration';

describe('loadConfig', () => {
  it('usa valores por defecto cuando no hay variables', () => {
    const cfg = loadConfig({});
    expect(cfg.port).toBe(3000);
    expect(cfg.corsOrigins).toEqual([]);
    expect(cfg.databaseUrl).toBeUndefined();
  });

  it('separa los orígenes CORS por coma', () => {
    expect(loadConfig({ CORS_ORIGINS: 'http://a.com, http://b.com' }).corsOrigins).toEqual([
      'http://a.com',
      'http://b.com',
    ]);
  });

  it('rechaza un puerto inválido', () => {
    expect(() => loadConfig({ PORT: 'abc' })).toThrow();
  });

  it('acepta cualquier puerto válido', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 65535 }), (p) => {
        expect(loadConfig({ PORT: String(p) }).port).toBe(p);
      }),
    );
  });
});
