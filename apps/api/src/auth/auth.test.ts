import { ExecutionContext, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import * as jwt from 'jsonwebtoken';
import { AuthGuard } from './auth.guard';
import { Roles } from './roles.decorator';
import { RolesGuard } from './roles.guard';

const SECRETO = 'secreto-de-prueba-123456';

function ctx(request: object, handler: () => void = () => undefined): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => request }),
    getHandler: () => handler,
    getClass: () => class {},
  } as unknown as ExecutionContext;
}

describe('AuthGuard', () => {
  const guard = new AuthGuard();
  beforeAll(() => {
    process.env.JWT_SECRET = SECRETO;
  });

  it('adjunta la sesión con un token válido', () => {
    const token = jwt.sign({ usuario: 'u', rol: 'RECEPCION_IPS', ips: 'IPS-0231' }, SECRETO, {
      algorithm: 'HS256',
    });
    const req: Record<string, unknown> = { headers: { authorization: `Bearer ${token}` } };
    expect(guard.canActivate(ctx(req))).toBe(true);
    expect(req.sesion).toEqual({ usuario: 'u', rol: 'RECEPCION_IPS', ips: 'IPS-0231' });
  });

  it.each([
    ['sin encabezado', undefined],
    ['esquema incorrecto', 'Basic abc'],
    ['token basura', 'Bearer abc.def.ghi'],
    [
      'firma distinta',
      `Bearer ${jwt.sign({ usuario: 'u', rol: 'RECEPCION_IPS', ips: 'X' }, 'otro-secreto-123456789')}`,
    ],
    ['rol desconocido', `Bearer ${jwt.sign({ usuario: 'u', rol: 'ADMIN', ips: 'X' }, SECRETO)}`],
    [
      'algoritmo none',
      `Bearer ${jwt.sign({ usuario: 'u', rol: 'RECEPCION_IPS', ips: 'X' }, '', { algorithm: 'none' })}`,
    ],
  ])('responde 401: %s', (_n, authorization) => {
    expect(() => guard.canActivate(ctx({ headers: { authorization } }))).toThrow(
      UnauthorizedException,
    );
  });
});

describe('RolesGuard', () => {
  class Controlador {
    @Roles('RECEPCION_IPS')
    registrar() {}
    listar() {}
  }
  const guard = new RolesGuard(new Reflector());
  const sesion = (rol: string) => ({ sesion: { usuario: 'u', rol, ips: 'IPS-0231' } });

  it('permite el rol requerido', () => {
    expect(guard.canActivate(ctx(sesion('RECEPCION_IPS'), Controlador.prototype.registrar))).toBe(
      true,
    );
  });

  it('responde 403 con otro rol', () => {
    expect(() =>
      guard.canActivate(ctx(sesion('AUDITOR_MEDICO'), Controlador.prototype.registrar)),
    ).toThrow(ForbiddenException);
  });

  it('permite handlers sin @Roles', () => {
    expect(guard.canActivate(ctx(sesion('AUDITOR_MEDICO'), Controlador.prototype.listar))).toBe(
      true,
    );
  });
});
