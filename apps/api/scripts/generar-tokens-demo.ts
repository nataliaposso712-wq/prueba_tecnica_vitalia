/**
 * Genera tokens JWT (HS256) de demostración para ambos roles de la IPS-0231.
 * Uso: JWT_SECRET=... npx ts-node scripts/generar-tokens-demo.ts
 * Solo utilería de desarrollo; no forma parte del contrato de negocio.
 */
import * as jwt from 'jsonwebtoken';
import { obtenerSecretoJwt, Sesion } from '../src/auth/sesion.types';

const IPS_DEMO = 'IPS-0231';
const EXPIRA_EN = process.env.JWT_DEMO_EXPIRES_IN ?? '8h';

const sesiones: Sesion[] = [
  { usuario: 'recepcion.demo', rol: 'RECEPCION_IPS', ips: IPS_DEMO },
  { usuario: 'auditor.demo', rol: 'AUDITOR_MEDICO', ips: IPS_DEMO },
];

const secreto = obtenerSecretoJwt();
for (const sesion of sesiones) {
  const token = jwt.sign(sesion, secreto, {
    algorithm: 'HS256',
    expiresIn: EXPIRA_EN as jwt.SignOptions['expiresIn'],
  });
  console.log(`${sesion.rol} (${sesion.ips}):\n${token}\n`);
}
