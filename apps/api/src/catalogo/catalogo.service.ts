import { Injectable } from '@nestjs/common';
import { CATALOGO_SEED, ServicioCatalogo } from './catalogo.seed';

@Injectable()
export class CatalogoService {
  private readonly porIps = new Map<string, Map<string, ServicioCatalogo>>();

  constructor() {
    for (const [ips, servicios] of Object.entries(CATALOGO_SEED)) {
      this.porIps.set(ips, new Map(servicios.map((s) => [s.codigo, s])));
    }
  }

  /** Servicio en convenio de la IPS, o undefined si no está en su catálogo. */
  obtener(ips: string, codigo: string): ServicioCatalogo | undefined {
    return this.porIps.get(ips)?.get(codigo);
  }

  listar(ips: string): ServicioCatalogo[] {
    return [...(this.porIps.get(ips)?.values() ?? [])];
  }
}
