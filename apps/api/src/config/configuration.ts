/**
 * Configuración de la aplicación. Se lee únicamente de variables de entorno
 * (ver `.env.example` en la raíz); no hay valores sensibles en el código.
 */
export interface AppConfig {
  nodeEnv: string;
  port: number;
  corsOrigins: string[];
  databaseUrl: string | undefined;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const port = Number(env.PORT ?? 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT debe ser un entero entre 1 y 65535');
  }
  return {
    nodeEnv: env.NODE_ENV ?? 'development',
    port,
    corsOrigins: (env.CORS_ORIGINS ?? '')
      .split(',')
      .map((o) => o.trim())
      .filter((o) => o.length > 0),
    databaseUrl: env.DATABASE_URL,
  };
}
