export const ROLES = ['RECEPCION_IPS', 'AUDITOR_MEDICO'] as const;
export type Rol = (typeof ROLES)[number];

export interface Sesion {
  usuario: string;
  rol: Rol;
  ips: string;
}

export function esRol(valor: unknown): valor is Rol {
  return typeof valor === 'string' && (ROLES as readonly string[]).includes(valor);
}

/** Secreto HS256 tomado de la variable de entorno JWT_SECRET; sin valor por defecto. */
export function obtenerSecretoJwt(env: NodeJS.ProcessEnv = process.env): string {
  const secreto = env.JWT_SECRET;
  if (!secreto || secreto.length < 16) {
    throw new Error('JWT_SECRET es obligatorio y debe tener al menos 16 caracteres');
  }
  return secreto;
}
