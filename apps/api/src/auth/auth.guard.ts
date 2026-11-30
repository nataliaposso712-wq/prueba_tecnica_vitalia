import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import * as jwt from 'jsonwebtoken';
import { esRol, obtenerSecretoJwt, Sesion } from './sesion.types';

/**
 * Valida el token Bearer (JWT HS256) y adjunta `{ usuario, rol, ips }` a `request.sesion`.
 * Cualquier fallo responde 401 sin detalles internos.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    const encabezado: unknown = request.headers?.authorization;
    if (typeof encabezado !== 'string') throw new UnauthorizedException();

    const [esquema, token, ...resto] = encabezado.trim().split(/\s+/);
    if (esquema?.toLowerCase() !== 'bearer' || !token || resto.length > 0) {
      throw new UnauthorizedException();
    }

    let payload: unknown;
    try {
      payload = jwt.verify(token, obtenerSecretoJwt(), { algorithms: ['HS256'] });
    } catch {
      throw new UnauthorizedException();
    }

    const { usuario, rol, ips } = (payload ?? {}) as Record<string, unknown>;
    if (
      typeof usuario !== 'string' ||
      usuario.length === 0 ||
      typeof ips !== 'string' ||
      ips.length === 0 ||
      !esRol(rol)
    ) {
      throw new UnauthorizedException();
    }

    const sesion: Sesion = { usuario, rol, ips };
    request.sesion = sesion;
    return true;
  }
}
