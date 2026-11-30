import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ROLES_KEY } from './roles.decorator';
import { Rol, Sesion } from './sesion.types';

/** Debe ejecutarse después de AuthGuard: compara el rol de la sesión con @Roles. */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requeridos = this.reflector.getAllAndOverride<Rol[] | undefined>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!requeridos || requeridos.length === 0) return true;

    const sesion: Sesion | undefined = context.switchToHttp().getRequest().sesion;
    if (!sesion) throw new UnauthorizedException();
    if (!requeridos.includes(sesion.rol)) throw new ForbiddenException();
    return true;
  }
}
