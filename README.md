# Vitalia: Autorizaciones y copago

API REST para registrar órdenes médicas en una IPS, calcular el copago del afiliado y listar las autorizaciones del día. Está construida con NestJS, Prisma y PostgreSQL, en un monorepo con workspaces de npm. El enunciado completo está en [`enunciado-candidato.md`](enunciado-candidato.md). Las decisiones de diseño están en [`DECISIONES.md`](DECISIONES.md).

## Estado de la entrega

El tiempo de la prueba se agotó antes de terminar el plan. Esta sección separa lo que está hecho de lo que no lo está. Los números de tarea son los de mi plan de trabajo, organizado en 14 pasos.

### Hecho (Fases 1 a 3 del plan: tareas 1.1 a 5.5)

- **Monorepo y entorno (1.1 a 1.3):** workspaces de npm, ESLint, Prettier, commitlint, `.env.example` sin secretos, `Dockerfile` de la API y `docker-compose.yml` (PostgreSQL, migraciones, seed y API).
- **Base de datos (1.2):** esquema Prisma (`Afiliado`, `Autorizacion`, dinero en `bigint`, índices), migración inicial y seed con los datos de la tabla 4.1 del enunciado.
- **Lógica de dominio pura (2.1 a 2.8):** utilidades de fecha en `America/Bogota`, año de vigencia, liquidación del copago (20 % / 30 %, redondeo a la centena, tope por autorización de 300.000 y tope anual), reglas de carencia y de preexistencia, con pruebas de propiedad.
- **Sesión simulada, catálogo y afiliados (3.1 a 3.4):** JWT HS256 con `AuthGuard`, `RolesGuard` y `@Roles`, catálogo en memoria de la IPS-0231, búsqueda de afiliado con póliza vigente.
- **`POST /api/v1/autorizaciones` (4.1 a 4.9):** validación con errores acumulados, registro transaccional con `SELECT ... FOR UPDATE`, carencia antes que preexistencia, acumulado anual agregado en SQL, respuesta por rol (sin `diagnostico` ni `motivo_revision` para `RECEPCION_IPS`), Swagger en `/api/docs`. Pruebas de propiedad de las propiedades 1, 2, 5, 9, 10 y 11.
- **`GET /api/v1/autorizaciones` (5.1 a 5.5):** listado paginado del día con totales (`total`, `copagos_autorizados`, `en_auditoria`), orden determinista, documento enmascarado, y pruebas de propiedad 12, 13 y 14. Pruebas de integración de los escenarios S1 a S7 y de los bordes de carencia, fecha de orden y cambio de año de vigencia.

### No hecho (pendiente)

| Tarea | Pendiente |
| --- | --- |
| 6 (checkpoint de la Fase 2) | Las suites que usan la base de datos deben ejecutarse en serie (`--runInBand` o `maxWorkers: 1`) y hoy no está configurado en Jest. Dos advertencias `no-explicit-any` en `apps/api/test/property/enmascaramiento.property.test.ts`. No se ha pedido ni recibido la confirmación del checkpoint. |
| 7.1 | Interceptor global `Cache-Control: no-store` / `Pragma: no-cache`. CORS sí está activado en `main.ts` con `CORS_ORIGINS`, pero no hay cabeceras de caché. |
| 7.2 | `HttpExceptionFilter` (500 genéricos) y logging sin datos sensibles. |
| 7.3 | Trigger de inmutabilidad sobre la tabla `autorizaciones`. Hoy la inmutabilidad solo se respeta por diseño del código: la API no expone `UPDATE` ni `DELETE`, pero la base de datos no lo impide. |
| 7.4 a 7.7 | Pruebas de humo de inmutabilidad, propiedades 15 y 16, e integración de seguridad. |
| 8 | Checkpoint de la Fase 3. |
| 9.x | Frontend `apps/web` completo (React + Vite). No existe el directorio. |
| 11.1, 11.2 | Pruebas de carga (POST con 40 conexiones, GET con 300.000 registros) y `docs/testing/rendimiento.md`. No hay mediciones de p95. |
| 12.6, 12.7 | Estructura `docs/` y notas de defensa. |
| 13.1 | Comando único de pruebas para API y web. `npm test` en la raíz solo ejecuta las pruebas de la API, porque la web no existe. |
| 14 | Checkpoint final. |

Limitación conocida que no figura como tarea: el servicio `api` de `docker-compose.yml` no pasa `JWT_SECRET` al contenedor. Con `docker compose up --build` la API arranca, pero toda petición autenticada falla con 401 hasta que se agregue `JWT_SECRET` a la sección `environment` del servicio `api`. Mientras tanto, la forma comprobada de probar la API de punta a punta es la ejecución sin Docker para la API (sección más abajo), con PostgreSQL en Docker.

Los documentos [`DECISIONES.md`](DECISIONES.md), [`INCIDENTE.md`](INCIDENTE.md), [`RIESGOS.md`](RIESGOS.md) y [`GUIA-EXTENSION.md`](GUIA-EXTENSION.md) complementan este README.

## Requisitos previos

- Node.js 20 o superior y npm (la imagen de Docker usa Node 20).
- Docker y Docker Compose, para el arranque con un solo comando y para las pruebas contra base de datos.
- PostgreSQL 16 si se ejecuta sin Docker.

## Instalación

```bash
npm install                       # en la raíz; instala los workspaces
cd apps/api
npx prisma generate               # genera el cliente de Prisma
```

## Variables de entorno

Copie `.env.example` a `.env` en la raíz y complete los valores. No versione `.env`.

| Variable | Uso |
| --- | --- |
| `NODE_ENV` | Entorno (`development` por defecto). |
| `PORT` | Puerto HTTP de la API (3000 por defecto). |
| `CORS_ORIGINS` | Orígenes permitidos por CORS, separados por coma. |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` | Credenciales con las que Docker Compose crea la base y arma `DATABASE_URL`. Son obligatorias para Compose. |
| `DATABASE_URL` | Cadena de conexión a PostgreSQL para ejecutar fuera de Docker. |
| `JWT_SECRET` | Secreto HS256 de la sesión simulada. Mínimo 16 caracteres, sin valor por defecto. |
| `DATABASE_URL_TEST` | Solo para pruebas contra base de datos (ver más abajo). No está en `.env.example`. El nombre de la base debe contener `test`. |

## Arranque con Docker Compose

```bash
cp .env.example .env              # en PowerShell: Copy-Item .env.example .env
# edite .env: reemplace USUARIO, CLAVE y BASE, y defina JWT_SECRET
docker compose up --build
```

Compose levanta PostgreSQL 16, ejecuta `prisma migrate deploy` y `prisma db seed` en el servicio `migrate`, y luego inicia la API en `http://localhost:3000` (o el `PORT` definido). Vea la limitación de `JWT_SECRET` en "Estado de la entrega".

## Arranque sin Docker

1. Tenga un PostgreSQL accesible y defina `DATABASE_URL` y `JWT_SECRET` en el entorno (o en un `.env` que su shell cargue). Si no tiene uno, puede usar solo la base en Docker: `docker compose up db`, que no publica el puerto 5432, así que para esta variante es más simple un contenedor propio:

   ```bash
   docker run -d --name vitalia-pg -p 5432:5432 -e POSTGRES_USER=USUARIO -e POSTGRES_PASSWORD=CLAVE -e POSTGRES_DB=BASE postgres:16-alpine
   ```

2. Desde `apps/api`:

   ```bash
   npm run prisma:generate
   npm run prisma:migrate          # prisma migrate deploy
   npm run prisma:seed             # datos iniciales de la tabla 4.1
   npm run start:dev               # modo watch; o: npm run build && npm run start:prod
   ```

URLs:

- API: `http://localhost:3000/api/v1/autorizaciones`
- Swagger (OpenAPI): `http://localhost:3000/api/docs`

## Tokens de demostración

La sesión es simulada: un JWT HS256 con `{ usuario, rol, ips }`. Dos roles: `RECEPCION_IPS` (registra y lista) y `AUDITOR_MEDICO` (solo lista y ve datos de salud). El script `apps/api/scripts/generar-tokens-demo.ts` genera un token por rol para la IPS-0231, firmados con `JWT_SECRET`. Debe ser el mismo valor con el que arranca la API.

```bash
cd apps/api
JWT_SECRET=un-secreto-de-al-menos-16-caracteres npx ts-node scripts/generar-tokens-demo.ts
```

En PowerShell:

```powershell
cd apps/api
$env:JWT_SECRET = "un-secreto-de-al-menos-16-caracteres"
npx ts-node scripts/generar-tokens-demo.ts
```

Por defecto los tokens vencen en 8 horas (`JWT_DEMO_EXPIRES_IN` lo cambia). En Swagger, pegue el token en "Authorize".

## Ejemplos con curl

Reemplace `$TOKEN_RECEPCION` y `$TOKEN_AUDITOR` por los tokens generados. La `fecha_orden` debe estar entre hoy y 30 días atrás, en hora de Colombia.

Registrar una autorización (solo `RECEPCION_IPS`). El afiliado `43512876` y el servicio `902210` (hemograma) existen en el seed y el catálogo de la IPS-0231:

```bash
curl -X POST http://localhost:3000/api/v1/autorizaciones \
  -H "Authorization: Bearer $TOKEN_RECEPCION" \
  -H "Content-Type: application/json" \
  -d '{"documento_afiliado":"43512876","servicio":"902210","diagnostico":"J30.4","fecha_orden":"2026-11-18"}'
```

Respuestas posibles: 201 (autorizada o en auditoría), 400 (`{ "errores": [{ "campo", "mensaje" }] }` con todos los errores acumulados), 401, 403, 404 (afiliado inexistente o sin póliza vigente) y 409 (servicio en carencia, con `disponible_desde`).

Listar las autorizaciones del día de la IPS de la sesión (ambos roles):

```bash
curl "http://localhost:3000/api/v1/autorizaciones?fecha=2026-11-19&pagina=1&tamano=20" \
  -H "Authorization: Bearer $TOKEN_AUDITOR"
```

`pagina` es 1 o mayor y `tamano` va de 1 a 50. La respuesta incluye `items`, `pagina`, `tamano`, `total`, `copagos_autorizados`, `en_auditoria` y `calculado_en`. Solo `AUDITOR_MEDICO` ve `diagnostico` y `motivo_revision`.

## Pruebas

Los comandos reales están en `apps/api/package.json` y en el `package.json` raíz.

| Comando | Dónde | Qué hace |
| --- | --- | --- |
| `npm test` | raíz | Ejecuta `npm run test` en cada workspace (hoy solo `apps/api`). |
| `npm test` / `npx jest` | `apps/api` | Ejecuta Jest (unitarias, propiedad con `fast-check`, integración). |
| `npm run test:cov` | `apps/api` | Jest con cobertura. |
| `npm run lint` | raíz o `apps/api` | ESLint. Hoy reporta 2 advertencias `no-explicit-any` (pendiente 6). |
| `npm run build` | raíz o `apps/api` | Compila con `nest build`. |
| `npm run format` | raíz | Prettier sobre `apps/**/*.{ts,tsx,json}`. |

### Pruebas que usan la base de datos

Las suites de propiedad 9, 10, 11, 12 y 13 y la de integración S1 a S7 necesitan PostgreSQL real. Se omiten (con una advertencia en consola) si `DATABASE_URL_TEST` no está definida o si el nombre de la base no contiene `test`, porque hacen `TRUNCATE` de las tablas. **Nunca apunte `DATABASE_URL_TEST` a una base con datos que le importen.**

Como todas truncan las mismas tablas, si comparten una base deben ejecutarse en serie con `--runInBand`. Hoy ese ajuste no está en la configuración de Jest (tarea 6 pendiente), así que se pasa a mano.

```bash
# 1. PostgreSQL desechable
docker run -d --rm --name vitalia-pg-test -p 5433:5432 \
  -e POSTGRES_PASSWORD=x -e POSTGRES_DB=vitalia_test postgres:16-alpine

# 2. Aplicar el esquema (desde apps/api)
cd apps/api
DATABASE_URL=postgresql://postgres:x@localhost:5433/vitalia_test npx prisma migrate deploy

# 3. Ejecutar todo en serie
JWT_SECRET=un-secreto-de-al-menos-16-caracteres \
DATABASE_URL_TEST=postgresql://postgres:x@localhost:5433/vitalia_test \
npx jest --runInBand

# 4. Limpiar
docker rm -f vitalia-pg-test
```

En PowerShell, defina las variables antes con `$env:DATABASE_URL = "..."; $env:DATABASE_URL_TEST = "..."; $env:JWT_SECRET = "..."`. Para correr una sola suite, agregue su ruta, por ejemplo `npx jest --runInBand test/integration`. Cada suite documenta en su cabecera el contenedor y la base que sugiere. Los comandos con base de datos los validé al terminar cada fase; no los volví a ejecutar tras el último ajuste de formato. Si una suite falla por interferencia, revise primero que se ejecuta con `--runInBand`.

## Estructura del repositorio

```
.
├── apps/
│   └── api/                     API NestJS
│       ├── prisma/              schema.prisma, migraciones y seed.ts
│       ├── scripts/             generar-tokens-demo.ts
│       ├── src/
│       │   ├── afiliados/       búsqueda de afiliado con póliza vigente
│       │   ├── auth/            AuthGuard, RolesGuard, @Roles, tipos de sesión
│       │   ├── autorizaciones/  controller, servicio, liquidación, reglas, DTO y mapper
│       │   ├── catalogo/        catálogo de servicios por IPS
│       │   ├── common/          fechas en hora de Colombia y validación
│       │   ├── config/          lectura de variables de entorno
│       │   └── prisma/          PrismaService
│       └── test/                unit/, property/ e integration/
├── docker-compose.yml           db + migrate + api
├── .env.example
├── enunciado-candidato.md
├── README.md
├── DECISIONES.md  INCIDENTE.md  RIESGOS.md  GUIA-EXTENSION.md
└── package.json                 workspaces y scripts raíz
```

No existen todavía `apps/web` ni `docs/` (ver pendientes).

## Documentación relacionada

- [`DECISIONES.md`](DECISIONES.md): supuestos, decisiones de diseño y qué se probó.
- [`INCIDENTE.md`](INCIDENTE.md): análisis del incidente de cobros incorrectos.
- [`RIESGOS.md`](RIESGOS.md): riesgos técnicos con probabilidad, impacto y mitigación.
- [`GUIA-EXTENSION.md`](GUIA-EXTENSION.md): cómo agregar la exoneración de copago de crónicos en laboratorio.
