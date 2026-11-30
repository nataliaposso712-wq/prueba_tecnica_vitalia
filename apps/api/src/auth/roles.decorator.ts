import { SetMetadata } from '@nestjs/common';
import { Rol } from './sesion.types';

export const ROLES_KEY = 'roles';

/** Restringe un handler o controller a los roles indicados (se evalúa en RolesGuard). */
export const Roles = (...roles: Rol[]) => SetMetadata(ROLES_KEY, roles);
