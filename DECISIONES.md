# Registro de decisiones — DS-FS-20261119-7ydc
Inicio: <hora> · Fin de la Parte 1: <hora> · Fin: <hora>

> **Nota sobre las horas:** no se registraron las horas durante el desarrollo, así que no las inventé. La candidata debe reemplazar los tres `<hora>` con las horas reales antes de entregar. Se puede reconstruir una aproximación con las fechas de los commits (`git log --format="%h %ad %s"`).

> **Estado de la entrega:** el corte entregado cubre la Parte 1 (API y persistencia, con pruebas). Las Partes 2 (interfaz) y 3 (incidente, riesgos, guía) y varias tareas de seguridad y cierre **no están ejecutadas**. Están listadas por id en "Lo que dejé fuera y por qué". Cada afirmación de este documento se verificó contra el código de `apps/api`; lo que no existe se dice como pendiente.

## Supuestos
Los supuestos A1 a A10 se listan aquí con el lugar del código donde se aplican.

| # | Supuesto | Por qué lo asumí | Qué cambiaría si es falso |
|---|---|---|---|
| A1 | Los copagos externos del afiliado (p. ej. 1.050.000 de AF-1003) no incluyen autorizaciones que ya estén en la tabla `autorizaciones`, aunque sean de otra IPS (IPS-0118). | El enunciado entrega `copagos_externos` como dato del core y las autorizaciones de otras IPS como filas aparte. Sumar ambos da el escenario S4 = 26.400. | Si el core ya las incluyera, el copago de S4 sería 123.600. Habría que restar del acumulado las autorizaciones ya contadas por el core. |
| A2 | Una autorización `EN_AUDITORIA` guarda copago 0 y el cálculo definitivo queda fuera del corte. | El enunciado la saca del tope y no define el cálculo posterior. | Guardar un copago tentativo en otra columna sin sumarlo al tope. |
| A3 | Si la orden incumple carencia y además tiene preexistencia, prevalece la carencia (409). | Con carencia el servicio no está disponible; clasificar la preexistencia no tiene sentido. | Invertir el orden en `AutorizacionesService.registrar` y dejar la orden en `EN_AUDITORIA`. |
| A4 | Las respuestas 400, 403, 404 y 409 no persisten ninguna autorización. | Un rechazo no es una autorización; persistirlo contaminaría totales y acumulado. | Registrar los intentos rechazados en una bitácora aparte (no en `autorizaciones`). |
| A5 | Una póliza está vigente si `inicio_poliza <= hoy` en Hora_Colombia. | El modelo de datos no tiene fecha de fin de póliza. | Agregar `fin_poliza` y comparar contra ella en `AfiliadosService`. |
| A6 | El corte no impide dos órdenes idénticas del mismo afiliado el mismo día. | El enunciado no define duplicados. | Añadir una regla de duplicado por afiliado + servicio + fecha de orden (y decidir si devuelve 409). |
| A7 | Las autorizaciones `ANULADA` no aparecen en el listado ni en los totales. | Una anulada no representa un cobro. | Mostrarlas con su estado y excluirlas solo de los totales. |
| A8 | La antigüedad se cuenta por día calendario en Hora_Colombia y la carencia se cumple en `antigüedad_reconocida + 90 días` (el día 90 ya está disponible). | Es la lectura literal de "90 días" del glosario. | Cambiar `DIAS_CARENCIA` o el operador `>=` en `carencia.regla.ts`. |
| A9 | `AUDITOR_MEDICO` consulta el listado de la IPS de su propia sesión. | El token trae una sola IPS. | Parametrizar varias IPS por auditor (claim de lista de IPS y filtro `IN`). |
| A10 | `copagos_externos_anio_actual` es un valor fijo por afiliado y corresponde al año de vigencia vigente. Un afiliado sin autorizaciones solo suma ese valor. | Los datos de ejemplo traen un solo valor por afiliado. | Consultar el core o modelar el histórico por año de vigencia. |

## Decisiones

### D-01 Monolito modular en monorepo
- **Tema:** arquitectura
- **Contexto:** el alcance son 2 endpoints, 2 entidades y 120 minutos en total. El enunciado exige ejecución local y un solo comando para levantar todo. El requisito de rendimiento (p95 ≤ 400 ms en el `POST`) deja poco margen para saltos de red internos.
- **Alternativas consideradas:**
  - *Microservicios (afiliados y autorizaciones separados).* Pro: aislamiento de despliegue. Contra: agrega una llamada de red dentro del camino crítico del `POST`, más despliegue y más tiempo de construcción, sin beneficio con dos entidades.
  - *Arquitectura hexagonal estricta con puertos y adaptadores.* Pro: dominio más aislado. Contra: más capas e interfaces que no se justifican con dos casos de uso; NestJS ya separa controller, service y acceso a datos.
  - *Monolito modular NestJS en monorepo con workspaces.* Pro: una sola API, un solo despliegue, `apps/api` y `apps/web` en el mismo repositorio. Contra: los módulos se importan directamente entre sí.
- **Decisión:** monolito modular con módulos `auth`, `catalogo`, `afiliados`, `autorizaciones`, `prisma` y `config`, dentro de un monorepo con npm workspaces (`apps/*`). La lógica de dinero y reglas vive en funciones puras (`LiquidacionService`, `carencia.regla.ts`, `preexistencia.regla.ts`, `fecha-colombia.util.ts`) separadas de la persistencia.
- **Por qué:** con un solo servicio no hay latencia de red interna en el `POST`, y las funciones puras permiten probar las reglas financieras con fast-check sin base de datos.
- **Consecuencias y trade-offs:** gano velocidad de entrega y pruebas simples. Acepto mayor acoplamiento entre módulos. Si la red crece a 160 IPS con despliegue independiente, habría que extraer `autorizaciones` y su base de datos.
- **Dónde se ve:** `apps/api/src/{auth,catalogo,afiliados,autorizaciones,common}`, `package.json` raíz (`workspaces`).

### D-02 NestJS + TypeScript + Prisma + PostgreSQL
- **Tema:** stack
- **Contexto:** hay que sumar dinero de forma exacta, bloquear por afiliado y validar entradas con errores acumulados, todo en poco tiempo. La tecnología debe ser aprobada por IAS y ejecutable localmente.
- **Alternativas consideradas:**
  - *Express + SQL crudo.* Pro: pocas dependencias. Contra: hay que armar a mano validación, inyección de dependencias y OpenAPI.
  - *TypeORM en lugar de Prisma.* Pro: soporta `FOR UPDATE` con el query builder. Contra: migraciones y tipos más verbosos para dos entidades.
  - *MongoDB.* Pro: esquema flexible. Contra: la agregación exacta de dinero y las transacciones multi-fila con bloqueo son más naturales y verificables en un motor relacional.
  - *NestJS + Prisma + PostgreSQL 16.* Pro: DI, pipes de validación y Swagger integrados; tipos generados desde el esquema; `$transaction` interactivo; `FOR UPDATE` disponible. Contra: Prisma no expone `FOR UPDATE`, hay que usar `$queryRaw`.
- **Decisión:** NestJS 10 + TypeScript, Prisma 5, PostgreSQL 16 (imagen `postgres:16-alpine`), Jest + fast-check + Supertest.
- **Por qué:** PostgreSQL da el bloqueo de fila y la suma agregada que necesita D-04. NestJS reduce el código repetitivo en el tiempo disponible.
- **Consecuencias y trade-offs:** el bloqueo y la suma se escriben en SQL crudo con `$queryRaw` (parametrizado con plantillas etiquetadas, sin concatenar). Prisma ofrece menos control fino que SQL puro.
- **Dónde se ve:** `apps/api/prisma/schema.prisma`, `apps/api/package.json`, `apps/api/src/autorizaciones/autorizaciones.service.ts`.

### D-03 Acumulado anual con SUM en SQL, no con recorrido del historial
- **Tema:** datos
- **Contexto:** la causa del incidente de noviembre (analizada en `INCIDENTE.md`, pendiente) es que la v1 leyó solo la primera página de 100 autorizaciones del core al calcular el acumulado. Hay afiliados con 137 autorizaciones. El tope anual de 1.200.000 depende de ver todas.
- **Alternativas consideradas:**
  - *Recorrer el historial paginado desde la aplicación y sumar.* Pro: no requiere una consulta especial. Contra: es exactamente el patrón que falló; depende de leer todas las páginas, más viajes y más latencia.
  - *Columna `acumulado_anual` en `afiliados`, actualizada en cada inserción.* Pro: lectura O(1). Contra: dato derivado que puede desincronizarse; hay que reiniciarlo por afiliado en su propio aniversario.
  - *`SUM(copago)` en SQL sobre `autorizaciones`, con índice `(afiliado_id, fecha_hora, estado)`.* Pro: una sola consulta que ve todas las filas, sin dato derivado que mantener. Contra: costo proporcional a las filas del afiliado en el año.
- **Decisión:** `sumarAutorizadasEnVigencia` ejecuta `SELECT COALESCE(SUM(copago),0)::bigint ... WHERE afiliado_id = $1 AND estado = 'AUTORIZADA' AND fecha_hora BETWEEN inicio y fin del año de vigencia`, de cualquier IPS. El acumulado es `copagos_externos_anio_actual + esa suma` (A1, A10).
- **Por qué:** elimina el modo de fallo del incidente (leer solo una página). Con ~12 autorizaciones al mes para crónicos, la suma por afiliado es pequeña y el índice la cubre.
- **Consecuencias y trade-offs:** no mantengo estado derivado. Sacrifico O(1) por simplicidad y corrección. El rendimiento con 300.000 filas **no está medido** (tarea 11.2 pendiente); el índice está creado pero no validé el plan de ejecución.
- **Dónde se ve:** `apps/api/src/autorizaciones/autorizaciones.service.ts` (`sumarAutorizadasEnVigencia`), índice `autorizaciones_afiliado_fecha_hora_estado_idx` en `prisma/schema.prisma`, prueba de propiedad `test/property/acumulado-anual.property.test.ts`.

### D-04 Concurrencia: `SELECT ... FOR UPDATE` sobre la fila del afiliado
- **Tema:** datos
- **Contexto:** dos peticiones simultáneas del mismo afiliado podrían leer el mismo acumulado y superar entre las dos el tope anual. Peticiones de afiliados distintos no deben bloquearse entre sí (40 solicitudes concurrentes en el requisito de rendimiento).
- **Alternativas consideradas:**
  - *Historial paginado sin bloqueo.* Contra: no protege contra la carrera; además repite el defecto de D-03.
  - *Lock optimista con columna `version` y reintentos.* Pro: sin bloqueos. Contra: con afiliados crónicos concentrados genera reintentos y lógica extra en el servicio.
  - *Transacción `SERIALIZABLE`.* Pro: garantía fuerte sin escribir el bloqueo. Contra: exige reintentar `40001` en cada petición y puede subir la latencia p95 bajo concurrencia.
  - *Advisory lock por documento.* Pro: no depende de una fila. Contra: aquí ya existe una fila natural (`afiliados.id`); el advisory lock agrega una clave hash manual sin beneficio.
  - *`SELECT ... FOR UPDATE` sobre `afiliados` en `READ COMMITTED`.* Pro: serializa solo al mismo afiliado, sin reintentos. Contra: las peticiones del mismo afiliado hacen cola.
- **Decisión:** dentro de `prisma.$transaction` se hace `SELECT ... FROM afiliados WHERE id = $1 FOR UPDATE`, luego la suma de D-03 y por último el `INSERT`. El nivel de aislamiento queda en el por defecto de PostgreSQL (`READ COMMITTED`).
- **Por qué:** protege la invariante "el acumulado no supera 1.200.000" con el mínimo mecanismo. Usa la fila `afiliados` ya existente como candado.
- **Consecuencias y trade-offs:** las peticiones del mismo afiliado se ejecutan una tras otra, lo cual es lo deseado. El instante `fecha_hora` se toma antes de abrir la transacción (`reloj.ahora()`), no después de obtener el bloqueo. Una petición que espera el candado conserva su marca de tiempo original. El efecto práctico es de milisegundos y solo importaría al borde exacto del aniversario. La prueba de concurrencia se ejecutó contra PostgreSQL real con `Promise.all` y pocas repeticiones (25) por el costo de cada ejecución.
- **Dónde se ve:** `AutorizacionesService.registrar` en `autorizaciones.service.ts`; `test/property/concurrencia.property.test.ts` (Property 10) y `test/property/atomicidad.property.test.ts` (Property 11).

### D-05 Aritmética entera y `bigint` para dinero
- **Tema:** datos
- **Contexto:** los copagos son pesos enteros y el redondeo a la centena (20 % o 30 % de la tarifa) debe ser exacto. Un error de punto flotante en dinero es inaceptable en el dominio del incidente.
- **Alternativas consideradas:**
  - *`Number` con `Math.round(tarifa * 0.2 / 100) * 100`.* Pro: corto. Contra: `0.2` y `0.3` no son representables en binario y pueden dar resultados distintos en bordes de redondeo.
  - *`Decimal` / librería de decimales.* Pro: exacta. Contra: dependencia y conversiones para un dominio que no tiene centavos.
  - *Enteros con porcentaje entero y columna `bigint`.* Pro: exacto, sin dependencias. Contra: hay que cuidar el rango seguro de `Number` en el borde de la aplicación.
- **Decisión:** porcentajes como enteros (20 y 30), `redondearCentena(valorCentesimas) = floor((valor + 5000) / 10000) * 100` (mitades hacia arriba), y `copagoFinal = min(copagoBase, 300.000, disponibleAnual)` sin redondear de nuevo. En BD, `copago` y `copagos_externos_anio_actual` son `BigInt`. `LiquidacionService` rechaza entradas no enteras o negativas.
- **Por qué:** el redondeo ocurre antes de los topes (requisito 6.4) y el resultado final nunca puede superar el disponible anual.
- **Consecuencias y trade-offs:** la conversión `Number(bigint)` en `mapearAutorizacion` y en la suma es segura aquí porque el tope por evento es 300.000 y el anual 1.200.000. Si el dominio creciera a montos muy grandes habría que mantener `bigint` hasta el JSON.
- **Dónde se ve:** `apps/api/src/autorizaciones/liquidacion.service.ts`, `prisma/schema.prisma`, `test/property/copago-base.property.test.ts` y `copago-final.property.test.ts`.

### D-06 Año de vigencia y fechas en `America/Bogota` con Luxon
- **Tema:** diseño
- **Contexto:** el año de vigencia empieza en el aniversario de `inicio_poliza`, no el 1 de enero. Una orden a las 23:00 del día anterior al aniversario pertenece al año previo aunque en UTC ya sea el aniversario. El día del listado también es el día calendario de Colombia.
- **Alternativas consideradas:**
  - *`Date` nativo y UTC.* Pro: sin dependencia. Contra: error de un día cerca de medianoche (UTC-5), justo el caso del borde de S4/S5.
  - *Offset `-05:00` fijo a mano.* Pro: sin dependencia. Contra: reimplementa lo que una librería ya resuelve; Colombia no tiene horario de verano hoy, pero el código quedaría atado a esa suposición.
  - *Luxon con zona `America/Bogota`.* Pro: aritmética de calendario correcta y zona explícita. Contra: una dependencia más.
- **Decisión:** toda lógica de fecha pasa por `fecha-colombia.util.ts` (Luxon), con reloj inyectable (`Reloj`) para fijar "ahora" en pruebas. `anioVigencia(inicioPoliza, referencia)` devuelve `[inicio, fin]` con `fin = siguiente aniversario - 1 ms`, de modo que no hay huecos ni solapes. El listado usa el día `[00:00, 00:00 siguiente)` de Colombia.
- **Por qué:** es la causa de error más probable en el borde del año de vigencia, y es medible con una propiedad (Property 3).
- **Consecuencias y trade-offs:** una dependencia más (`luxon`). Las columnas `@db.Date` llegan como medianoche UTC, por eso `afiliados.service.ts` toma el día de la fecha UTC (`diaDeColumnaDate`); es una convención que hay que respetar al agregar columnas de fecha.
- **Dónde se ve:** `apps/api/src/common/fecha-colombia.util.ts`, `test/property/vigencia.property.spec.ts`.

### D-07 Aniversario 29 de febrero
- **Tema:** diseño
- **Contexto:** una póliza iniciada un 29-feb no tiene aniversario en años no bisiestos. Sin regla explícita la vigencia sería indefinida o fallaría.
- **Alternativas consideradas:**
  - *Trasladar al 1 de marzo.* Pro: nunca se acorta la vigencia anterior. Contra: la vigencia se alarga un día respecto al año bisiesto previo.
  - *Trasladar al 28 de febrero.* Pro: el aniversario cae en el mismo mes. Contra: el año anterior dura un día menos en bisiesto.
  - *Rechazar la fecha.* Contra: el afiliado quedaría sin póliza válida por un detalle de calendario.
- **Decisión:** en años no bisiestos el aniversario se traslada al 28 de febrero (`Math.min(dia, daysInMonth)`).
- **Por qué:** mantiene el mes de aniversario y no genera huecos ni solapes entre vigencias consecutivas, porque ambos extremos usan la misma función.
- **Consecuencias y trade-offs:** es una elección propia, el enunciado no la define. **Supuesto no confirmado con negocio**; si la política fuera 1 de marzo, cambiaría solo `aniversarioEn`.
- **Dónde se ve:** `aniversarioEn` dentro de `anioVigencia` (`fecha-colombia.util.ts`).

### D-08 Carencia y preexistencia por categoría CIE-10 de tres caracteres
- **Tema:** diseño
- **Contexto:** la carencia de 90 días solo aplica a "Imágenes de alta complejidad". La preexistencia se declara por categoría CIE-10 (p. ej. `E11`), y el diagnóstico de la orden puede traer decimal (`E11.9`).
- **Alternativas consideradas:**
  - *Comparar solo la letra inicial.* Pro: simple. Contra: marcaría como preexistente toda la letra `E` por una sola categoría; falsos positivos que mandan órdenes a auditoría sin razón.
  - *Comparar el código completo.* Contra: `E11.9` no coincidiría con la preexistencia `E11`; falsos negativos que cobran copago donde debería haber auditoría.
  - *Comparar la categoría de tres caracteres (letra + 2 dígitos).* Pro: coincide con el nivel al que se declaran las preexistencias.
- **Decisión:** `categoriaCie10` toma `substring(0, 3)` en mayúsculas y compara por igualdad exacta contra `preexistencias_cie10`. La carencia usa `disponible_desde = antigüedad_reconocida + 90 días` y se cumple en el día 90 (`hoy >= disponible_desde`, A8).
- **Por qué:** evita tanto falsos positivos como falsos negativos con el dato disponible. Las reglas son funciones puras con propiedades propias (Properties 4 y 6).
- **Consecuencias y trade-offs:** supone que las preexistencias se almacenan a nivel de categoría. Si negocio declarara subcategorías (`E11.9`), habría que cambiar el nivel de comparación. La carencia usa la `antigüedad_reconocida`, no `inicio_poliza`.
- **Dónde se ve:** `apps/api/src/autorizaciones/reglas/carencia.regla.ts` y `preexistencia.regla.ts`, `test/property/carencia.property.spec.ts` y `preexistencia.property.test.ts`.

### D-09 Precedencia: carencia sobre preexistencia (409 sin persistir)
- **Tema:** patrón
- **Contexto:** una orden puede cumplir ambas condiciones. El enunciado no dice cuál manda (A3).
- **Alternativas consideradas:**
  - *Preexistencia primero (`EN_AUDITORIA`).* Pro: el auditor ve el caso. Contra: persiste una autorización de un servicio que ni siquiera está disponible para el afiliado.
  - *Carencia primero (409).* Pro: el servicio no es prestable, no hay nada que auditar; no se persiste nada. Contra: el auditor no ve ese intento.
- **Decisión:** el orden de evaluación es: servicio en catálogo (400) → afiliado vigente (404) → carencia (409) → preexistencia → liquidación → `INSERT`. El 409 se lanza antes de abrir la transacción de escritura y no persiste nada. El cuerpo es `{ codigo: 'SERVICIO_EN_CARENCIA', mensaje, disponible_desde }`.
- **Por qué:** un error de negocio detectado temprano no consume transacción ni bloqueo, y deja la tabla de autorizaciones sin filas rechazadas (A4).
- **Consecuencias y trade-offs:** el intento rechazado no queda en ningún registro. Si auditoría lo necesitara, se agrega una bitácora aparte (ver A4).
- **Dónde se ve:** `AutorizacionesService.registrar`, `test/property/carencia-precedencia.property.test.ts` (Property 5).

### D-10 `EN_AUDITORIA` con copago 0
- **Tema:** diseño
- **Contexto:** una orden con diagnóstico preexistente queda en revisión. Su copago definitivo no está definido en el corte (A2), y no debe consumir el tope anual de un cobro que aún no ocurre.
- **Alternativas consideradas:**
  - *Guardar el copago calculado y excluirlo de la suma por estado.* Pro: conserva un valor tentativo. Contra: dato ambiguo en una columna que significa "cobrado".
  - *Copago 0 en la fila.* Pro: la columna `copago` siempre es lo que se cobra hoy. Contra: se pierde el valor tentativo.
- **Decisión:** `EN_AUDITORIA` guarda `copago = 0` y `motivo_revision = 'PREEXISTENCIA'`. La suma del acumulado solo toma `estado = 'AUTORIZADA'`, así que no cuenta para el tope.
- **Por qué:** mantiene `copago` como valor cobrable sin ambigüedad.
- **Consecuencias y trade-offs:** cuando el auditor resuelva, habrá que recalcular. Eso es una extensión fuera del corte (no hay endpoint de resolución).
- **Dónde se ve:** `clasificarPreexistencia` y `registrar` (`copago` queda en 0 salvo que el estado sea `AUTORIZADA`).

### D-11 Sesión simulada con JWT HS256 y camino a identidad corporativa
- **Tema:** seguridad
- **Contexto:** el enunciado pide un token de sesión que identifique usuario, rol e IPS, sin construir un proveedor de identidad. Se debe explicar cómo entraría la identidad corporativa.
- **Alternativas consideradas:**
  - *Cabeceras planas `X-Rol` / `X-IPS`.* Pro: trivial. Contra: sin integridad; cualquiera se auto-asigna un rol.
  - *Sesión en una tabla `sesiones`.* Pro: revocable. Contra: tercera entidad que el enunciado excluye.
  - *JWT firmado HS256 con secreto por variable de entorno.* Pro: verifica integridad y es lo más parecido a un token real. Contra: no se puede revocar antes de expirar.
- **Decisión:** `AuthGuard` valida el Bearer con `jwt.verify(..., { algorithms: ['HS256'] })` (fija el algoritmo, evita `alg: none`), exige `usuario`, `rol` e `ips` válidos y los deja en `request.sesion`. `RolesGuard` y `@Roles` autorizan por endpoint. `JWT_SECRET` es obligatorio y de mínimo 16 caracteres, sin valor por defecto. `scripts/generar-tokens-demo.ts` genera tokens de ambos roles para IPS-0231. La IPS y el usuario de la autorización salen **siempre de la sesión**, nunca del cuerpo.
- **Cómo entraría la identidad corporativa:** se reemplaza solo el origen del token. El IdP corporativo (OIDC o SAML con puente a OIDC, p. ej. Azure AD o Keycloak) emite el JWT con firma asimétrica (RS256). El `AuthGuard` pasa de verificar con secreto compartido a validar firma, `iss`, `aud` y `exp` con las claves públicas del IdP, descargadas de su endpoint JWKS y cacheadas con rotación. Los claims de rol e IPS se mapean desde grupos o atributos del IdP a `{ usuario, rol, ips }` (`Sesion`). Como `RolesGuard`, los controllers y el mapper solo leen `request.sesion`, **no cambian**. El script de tokens de demostración se elimina.
- **Por qué:** es la simulación más cercana al flujo real sin construir un IdP, y la migración queda acotada a un archivo.
- **Consecuencias y trade-offs:** el JWT simulado no es revocable antes de su expiración. El secreto compartido no sirve en producción. Deuda registrada para `RIESGOS.md` (pendiente).
- **Dónde se ve:** `apps/api/src/auth/{auth.guard,roles.guard,roles.decorator,sesion.types}.ts`, `scripts/generar-tokens-demo.ts`, `.env.example`.

### D-12 Enmascaramiento del documento y proyección por rol en el mapper
- **Tema:** seguridad
- **Contexto:** `RECEPCION_IPS` no debe ver datos de salud (`diagnostico`, `motivo_revision`) y ningún rol debe recibir el documento completo en el listado.
- **Alternativas consideradas:**
  - *Enmascarar o filtrar en el cliente.* Contra: el dato completo viajaría por la red y quedaría en memoria del navegador; la protección dependería del cliente.
  - *Guardar el documento enmascarado o una columna generada en BD.* Contra: duplica datos o ata la regla de presentación al esquema.
  - *Proyección en la capa de salida de la API.* Pro: un único punto, auditable; la base guarda el dato completo una sola vez.
- **Decisión:** `mapearAutorizacion(autorizacion, documento, rol)` produce `afiliado_enmascarado` (`'X'.repeat(n-4) + últimos 4`, misma longitud) y agrega `diagnostico` y `motivo_revision` **solo** si el rol es `AUDITOR_MEDICO`; para los demás roles las claves no existen en el JSON. Lo usan el `POST` y el `GET`.
- **Por qué:** un solo punto de enmascaramiento para ambos endpoints, probado con una propiedad.
- **Consecuencias y trade-offs:** cada listado hace un `include` de `afiliado.documento` para enmascarar (≤ 50 filas por página). El servidor es la única barrera; el cliente (pendiente) debe además no persistir datos.
- **Dónde se ve:** `apps/api/src/autorizaciones/mappers/autorizacion.mapper.ts`, `autorizacion.mapper.test.ts`, `test/property/enmascaramiento.property.test.ts` (Property 14). La Property 15 (proyección por rol) **no está escrita** (tarea 7.5).

### D-13 Validación con class-validator que acumula todos los errores
- **Tema:** patrón
- **Contexto:** el enunciado pide reportar todos los campos inválidos en una sola respuesta 400, no solo el primero.
- **Alternativas consideradas:**
  - *Validación manual en el controller.* Contra: duplica lo que `class-validator` ya hace y es fácil de dejar inconsistente.
  - *Zod con un esquema compartido con el cliente.* Pro: un esquema para ambas capas. Contra: dependencia fuera del stack NestJS estándar.
  - *`class-validator` + `ValidationPipe` global con `exceptionFactory`.* Pro: integración nativa. Contra: las reglas de formato se duplicarán en el cliente.
- **Decisión:** `ValidationPipe({ transform: true, whitelist: true, stopAtFirstError: false, exceptionFactory })` produce `{ errores: [{ campo, mensaje }] }`. `whitelist` descarta campos no declarados, de modo que intentar enviar `ips` o `usuario` en el cuerpo no tiene efecto. El servicio fuera del catálogo se agrega como un error más de campo `servicio` (400) mediante `validarServicioEnCatalogo`. El listado reutiliza el mismo formato.
- **Por qué:** cumple el contrato de errores con el menor código propio.
- **Consecuencias y trade-offs:** las reglas de formato (documento, CIE-10, fecha) deberán repetirse en el cliente (tarea 9.2, pendiente); no hay paquete compartido.
- **Dónde se ve:** `apps/api/src/common/validation.ts`, `apps/api/src/main.ts`, `dto/registrar-autorizacion.dto.ts`, `test/property/validacion-formato.property.test.ts` y `validacion-errores.property.test.ts`.

### D-14 `fecha_hora` es el instante de registro; `fecha_orden` solo se valida
- **Tema:** datos
- **Contexto:** el contrato recibe `fecha_orden` (la fecha de la orden médica, de 0 a 30 días atrás) pero el año de vigencia y el listado del día deben basarse en cuándo se registró el cobro.
- **Alternativas consideradas:**
  - *Usar `fecha_orden` como `fecha_hora`.* Contra: una orden de hace 20 días caería en un día o un año de vigencia anterior y alteraría el tope y el listado.
  - *Guardar ambos campos.* Contra: una columna más que el modelo del enunciado no incluye.
  - *`fecha_hora = ahora` en Hora_Colombia (servidor); `fecha_orden` solo se valida.*
- **Decisión:** `fecha_hora` se fija en el servidor con el reloj inyectable (`reloj.ahora()`) y se guarda como `timestamptz`. `fecha_orden` se valida (formato, no futura, máximo 30 días) pero **no se persiste**. `creado_en` guarda además `now()` de la BD.
- **Por qué:** el tope y el listado dependen del momento del cobro, no de la fecha del papel.
- **Consecuencias y trade-offs:** no queda registro de la fecha de la orden. Si auditoría la necesitara, se agrega una columna `fecha_orden`.
- **Dónde se ve:** `AutorizacionesService.registrar` (`fechaHora: ahora`), `dto/registrar-autorizacion.dto.ts`.

### D-15 Catálogo de servicios en memoria
- **Tema:** datos
- **Contexto:** el enunciado fija 2 entidades y excluye más tablas; el catálogo por IPS es configuración estática.
- **Alternativas consideradas:**
  - *Tabla `servicios`.* Pro: editable sin desplegar. Contra: tercera entidad no pedida; `autorizaciones.servicio` sería FK.
  - *Archivo de configuración cargado en memoria.* Pro: sin consulta en el camino crítico; sin entidad nueva. Contra: cambiar el catálogo requiere despliegue.
- **Decisión:** `CatalogoService` carga `catalogo.seed.ts` en un `Map` por IPS al arrancar. `autorizaciones.servicio` es `varchar(6)` sin FK.
- **Por qué:** cero consultas extra en el `POST`.
- **Consecuencias y trade-offs:** solo existe el catálogo de IPS-0231. Para 160 IPS hay que moverlo a BD o a un servicio de configuración. No hay integridad referencial del código de servicio.
- **Dónde se ve:** `apps/api/src/catalogo/catalogo.service.ts`, `catalogo.seed.ts`.

### D-16 Listado paginado con orden determinista e índices
- **Tema:** rendimiento
- **Contexto:** el listado del día debe devolver páginas estables (sin repetir ni saltar filas entre páginas) y rápidas con 300.000 filas en la tabla y 600 en el día.
- **Alternativas consideradas:**
  - *Orden solo por `fecha_hora`.* Contra: con marcas de tiempo iguales el orden no es estable y la paginación por `skip/take` puede repetir o perder filas.
  - *Paginación por cursor (keyset).* Pro: escala mejor en páginas profundas. Contra: más complejo y el contrato usa `pagina` y `tamano`.
  - *`ORDER BY fecha_hora DESC, id DESC` con `skip/take`.* Pro: orden total determinista; cumple el contrato. Contra: `OFFSET` pierde eficiencia en páginas muy profundas, aceptable con ≤ 600 filas por día.
- **Decisión:** `orderBy: [{ fechaHora: 'desc' }, { id: 'desc' }]`, `tamano ≤ 50`, `pagina ≥ 1`. Los totales (`total`, `copagos_autorizados`, `en_auditoria`) se calculan con `groupBy` sobre **todo el día**, no sobre la página, y excluyen `ANULADA` (A7). Dos índices: `(ips, fecha_hora)` para el listado y `(afiliado_id, fecha_hora, estado)` para el acumulado.
- **Por qué:** los totales no deben cambiar según la página; el desempate por `id` hace el orden total.
- **Consecuencias y trade-offs:** la lista y los totales son dos consultas en paralelo (`Promise.all`) fuera de una transacción, así que pueden diferir si entra un registro entre ambas. La latencia p95 ≤ 250 ms **no está medida**.
- **Dónde se ve:** `AutorizacionesService.listar`, índices en `prisma/schema.prisma`, `test/property/listado-metricas.property.test.ts` y `orden-determinista.property.test.ts`.

### D-17 Inmutabilidad: la API no expone `PUT`/`PATCH`/`DELETE`; el trigger en BD está pendiente
- **Tema:** seguridad
- **Contexto:** una autorización registrada no debe poder modificarse ni borrarse. El requisito 9.2 pide que la base de datos misma lo rechace.
- **Alternativas consideradas:**
  - *Solo no exponer endpoints de modificación.* Pro: trivial. Contra: un acceso directo a la BD (script, migración) podría mutar filas.
  - *Trigger `BEFORE UPDATE OR DELETE` que lanza excepción.* Pro: protege aunque se use el usuario de la aplicación. Contra: complica migraciones que corrijan datos.
  - *Usuario de aplicación con solo `SELECT, INSERT` y usuario separado para migraciones.* Pro: privilegio mínimo. Contra: más configuración de roles en Docker.
- **Decisión:** **implementado solo el nivel de aplicación:** el controller expone únicamente `POST` y `GET`, y la relación `afiliado` usa `onDelete: Restrict`. **El trigger o los permisos en BD no existen todavía** (tarea 7.3 y prueba de humo 7.4 pendientes). Se elegiría el trigger, más la separación de usuario de migraciones.
- **Por qué:** lo mínimo entregado fue la barrera de la API. El requisito completo de BD quedó sin cerrar.
- **Consecuencias y trade-offs:** hoy un `UPDATE` o `DELETE` directo en PostgreSQL sí tendría éxito. Es una **brecha abierta** del requisito 9.2 y se declara así.
- **Dónde se ve:** `autorizaciones.controller.ts` (solo `@Post` y `@Get`). No existe migración de trigger en `prisma/migrations`.

### D-18 Estrategia de pruebas: propiedades, S1–S7 e integración con BD real
- **Tema:** pruebas
- **Contexto:** el incidente fue un error de cálculo de dinero. Hay reglas con bordes (día 89/90, aniversario, tope) y comportamiento concurrente que no se prueba con mocks.
- **Alternativas consideradas:**
  - *Solo pruebas de ejemplo (escenarios del enunciado).* Pro: simples. Contra: no exploran combinaciones de entrada no previstas.
  - *Solo propiedades con mocks de base de datos.* Contra: la agregación SQL y el bloqueo de fila son justo lo que se quiere validar; un mock no los prueba.
  - *Mezcla:* unitarias y propiedades (fast-check) para lógica pura; propiedades e integración contra PostgreSQL real para lo que depende de la BD; escenarios S1–S7 literales.
- **Decisión:** 14 archivos de propiedad con `fast-check` (Properties 1 a 14 del diseño), pruebas unitarias (DTO, reglas, mapper, util de fecha, configuración, auth, catálogo, afiliados) y una prueba de integración con Supertest que ejecuta S1 a S7 y los bordes contra PostgreSQL. Las pruebas que dependen de la BD (Properties 9 a 13, atomicidad y S1–S7) se habilitan solo si `DATABASE_URL_TEST` está definida **y** el nombre de la BD contiene "test", porque truncan tablas. Si no, se omiten con una advertencia.
- **Por qué:** las propiedades cubren el espacio de entradas; los escenarios fijan los valores exactos del enunciado.
- **Consecuencias y trade-offs:** `npm test` en una máquina sin `DATABASE_URL_TEST` **omite** las pruebas con BD; hay que levantar una PostgreSQL de prueba (los archivos traen el comando `docker run`). Cada archivo usa su propia BD de prueba porque hacen `TRUNCATE`. Las Properties 15 y 16 no están escritas. No existe un comando único que levante la BD de prueba y corra todo (tarea 13.1).
- **Dónde se ve:** `apps/api/test/{property,integration,unit}`, tests `*.test.ts` junto a los servicios, scripts `test` en `package.json`.

### D-19 Operación: Docker Compose de un solo comando
- **Tema:** operación
- **Contexto:** el evaluador debe poder levantar todo localmente sin instalar PostgreSQL.
- **Alternativas consideradas:**
  - *README con pasos manuales (instalar PostgreSQL, migrar, sembrar, arrancar).* Contra: más errores y pasos.
  - *Docker Compose con base, migración y API.* Pro: un comando. Contra: requiere Docker.
- **Decisión:** `docker-compose.yml` con tres servicios: `db` (`postgres:16-alpine` con `healthcheck`), `migrate` (tarea de un solo uso: `prisma migrate deploy` y `prisma db seed`) y `api` (depende de `migrate` completado). Las credenciales vienen de `.env` (obligatorias con `:?`), nunca del repositorio; `.env.example` no trae secretos reales.
- **Por qué:** el orden de arranque queda garantizado por `depends_on` con condiciones de salud.
- **Consecuencias y trade-offs:** el servicio web se agregará con la tarea 9.1 (pendiente). La imagen de la API no se validó en esta sesión contra un `docker compose up` completo; la verificación de las pruebas se hizo con contenedores de PostgreSQL sueltos.
- **Dónde se ve:** `docker-compose.yml`, `apps/api/Dockerfile`, `.env.example`, `.dockerignore`.

### D-20 Commits convencionales con commitlint
- **Tema:** proceso
- **Contexto:** el enunciado pide commits pequeños y descriptivos; la historia se revisa.
- **Alternativas consideradas:**
  - *Mensajes libres.* Contra: historia inconsistente.
  - *Conventional Commits con commitlint y husky.* Pro: formato verificable.
- **Decisión:** configuré `commitlint` (`commitlint.config.js`) y `husky` (script `prepare`) con `@commitlint/config-conventional`. Cada tarea del plan define un "commit sugerido".
- **Por qué:** formato uniforme y revisable.
- **Consecuencias y trade-offs:** **no se cumplió el objetivo de commits pequeños.** El repositorio tiene un solo commit (`09ef900`) que agrupa toda la Parte 1. Además, su mensaje está en inglés y es largo, lo que no cumple bien la convención. Es una falla de proceso que reconozco: la historia no demuestra el avance incremental.
- **Dónde se ve:** `commitlint.config.js`, `package.json` raíz, `git log`.

## Qué probé y qué no

**Probado**
- **Pruebas unitarias** (Jest) de: DTO de registro, reglas de carencia y preexistencia, mapper de salida, utilidades de fecha en Hora_Colombia, configuración, sesión y roles (401/403), catálogo y afiliados.
- **14 propiedades con fast-check** (Properties 1 a 14 del diseño): validación de formato y acumulación de errores, año de vigencia, carencia, precedencia, preexistencia, copago base y final, acumulado anual, concurrencia, atomicidad, métricas del listado, orden determinista y enmascaramiento.
- **Escenarios S1 a S7 y bordes** como integración con Supertest contra **PostgreSQL real** (día 89/90 de carencia, `fecha_orden` 0/-30/+1/-31, 23:59 y 00:00 en el cambio de año de vigencia).
- Las pruebas con BD solo corren si se define `DATABASE_URL_TEST` (ver D-18).

**No probado**
- **Rendimiento (tareas 11.1 y 11.2):** no medí p95 del `POST` con 40 conexiones ni del `GET` con 300.000 filas. No hay script de carga ni seed de volumen. Los requisitos de 400 ms y 250 ms son una hipótesis sin evidencia.
- **Accesibilidad (9.10):** no existe interfaz, por lo tanto no hay revisión con axe ni WCAG 2.2 AA.
- **Seguridad de extremo a extremo (7.7):** no probé cabeceras `no-store`, que el 500 no filtre detalles internos, ni que los logs no contengan datos de salud. Tampoco existe la prueba de humo de inmutabilidad (7.4).
- **Frontend completo (9.x):** no hay `apps/web`; ninguna prueba de cliente.
- Properties 15 (proyección por rol) y 16 (IPS y usuario desde la sesión): no escritas como propiedad. La proyección por rol sí tiene pruebas unitarias del mapper.
- Un `docker compose up --build` completo, de punta a punta.
- Que el plan de ejecución de PostgreSQL use los índices con 300.000 filas.

## Lo que dejé fuera y por qué

Pasos de mi plan de trabajo **no ejecutados**. La razón general es el tiempo: priorizé el corte del servidor con el cálculo del dinero y su verificación, que es la causa del incidente. Esto no es una decisión de producto, es alcance no alcanzado.

| Tarea | Qué falta | Cómo se resolvería |
|---|---|---|
| **6** Checkpoint Fase 2 | Revisión conjunta de la Fase 2 sin cerrar (el servidor está implementado). | Correr toda la suite con `DATABASE_URL_TEST` definida, corregir lo que falle y confirmar con quien revisa. |
| **7.1** Cabeceras y CORS | `Cache-Control: no-store` y `Pragma: no-cache` no existen. CORS ya se restringe por `CORS_ORIGINS` en `main.ts`. | Interceptor global que fije las cabeceras en toda respuesta de `/api/v1/autorizaciones`, errores incluidos. |
| **7.2** Filtro de excepciones y logs | No hay `HttpExceptionFilter` propio. El 500 usa el cuerpo genérico de Nest y no audité los logs. | Filtro global que devuelva solo `statusCode`, `message`, `path`, `timestamp`; revisar que nada loguee diagnóstico, motivo ni documento completo. |
| **7.3** Inmutabilidad en BD | No hay trigger ni permisos (ver D-17). | Migración SQL con trigger `BEFORE UPDATE OR DELETE` que lance excepción, y rol de migraciones separado del de la aplicación. |
| **7.4** Prueba de humo de inmutabilidad | No existe. | Test contra PostgreSQL que intente `UPDATE` y `DELETE` directos y espere rechazo. |
| **7.5** Property 15 | Proyección por rol sin propiedad. | Propiedad con fast-check sobre `mapearAutorizacion` para ambos roles. |
| **7.6** Property 16 | IPS y usuario desde la sesión sin propiedad. | Propiedad que envíe `ips`/`usuario` en el cuerpo y verifique que se ignoran (`whitelist`). |
| **7.7** Integración de seguridad | Sin pruebas de cabeceras, 500 ni logs. | Supertest sobre la app completa, tras 7.1 y 7.2. |
| **8** Checkpoint Fase 3 | Depende de 7.x. | Ejecutar la suite completa y confirmar. |
| **9.1 a 9.10** Interfaz | No existe `apps/web`: ni esqueleto, sesión en memoria, formulario, lista, roles, no persistencia, ni pruebas de accesibilidad. | Vite + React + Tailwind + React Hook Form; reglas de formato iguales a las de la API; token solo en memoria; `jest-axe` en ambos roles y viewports; resultados en `docs/testing/accesibilidad.md`. |
| **10** Checkpoint Fase 4 | Depende de 9.x. | Suite completa y confirmación. |
| **11.1 y 11.2** Rendimiento | Sin script de carga ni seed de 300.000 filas. | `autocannon` o `k6` con 40 conexiones para el `POST` y seed de volumen con 600 filas en el día para el `GET`; verificar p95 y `EXPLAIN` de los índices. |
| **12.6** Estructura `docs/` | No existe la carpeta. | Crear `adr`, `architecture`, `security`, `testing`, `risks` y `defense-notes`, con los diagramas de arquitectura. |
| **12.7** Notas de defensa y comentarios | Hay comentarios en el código de dinero, vigencia y bloqueo, pero no `docs/defense-notes`. | Redactar las notas de copago, vigencia, concurrencia y enmascaramiento. |
| **13.1** Comando único de pruebas | El `npm test` raíz ejecuta solo las pruebas de los workspaces existentes y omite las de BD sin `DATABASE_URL_TEST`. | Script que levante una PostgreSQL de prueba, aplique migraciones, defina `DATABASE_URL_TEST` y corra API y web; agregar lint y formato. |
| **14** Checkpoint final | Faltan `INCIDENTE.md`, `RIESGOS.md` y `GUIA-EXTENSION.md` como entregables verificados. | Confirmar que existen en la raíz y que el README los enlaza. |

Otras decisiones de no hacer, deliberadas:
- **No** se implementó resolución de `EN_AUDITORIA`, anulación de autorizaciones ni otros endpoints: el contrato tiene solo `POST` y `GET`.
- **No** se agregó regla de duplicados (A6), ni fecha de fin de póliza (A5), ni histórico multi-año de copagos externos (A10).
- **No** hay revocación de sesión (D-11).

## Si tuviera más tiempo
1. Cerrar la brecha de seguridad: trigger de inmutabilidad (7.3), cabeceras `no-store` (7.1), filtro de excepciones y logs limpios (7.2), con sus pruebas (7.4 a 7.7).
2. Medir rendimiento (11.1, 11.2) con el seed de 300.000 filas y revisar el plan de ejecución. Si el p95 del `GET` no cumple, evaluar paginación por cursor.
3. Construir `apps/web` con accesibilidad WCAG 2.2 AA verificada con axe y pruebas de no persistencia de datos del afiliado.
4. Entregar `INCIDENTE.md`, `RIESGOS.md` y `GUIA-EXTENSION.md`, y la carpeta `docs/` con ADR.
5. Reescribir la historia en commits pequeños y en formato convencional (hoy es un solo commit, ver D-20) y hacer un solo comando de pruebas que incluya las de BD.
6. Cambiar la sesión simulada por validación contra el IdP corporativo con JWKS (D-11).
7. Confirmar con negocio las reglas que asumí: aniversario 29-feb (D-07), carencia en el día 90 (A8) y copago de `EN_AUDITORIA` (A2).
8. Mover el catálogo a base de datos o a un servicio de configuración para extender el corte a las 160 IPS (D-15).
