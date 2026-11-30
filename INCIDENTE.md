# INCIDENTE — Copago de 18.300 cobrado sobre el tope anual (IPS-0412, 12 de noviembre de 2026)

Prueba DS-FS-20261119-7ydc · Parte 3 · Análisis del incidente.
Fuentes: registros de la v1 del 12 de noviembre (enunciado, sección 4.1) y el planteamiento del incidente (sección 5.3).

## 1. Resumen

El 12 de noviembre a las 07:41 la v1 autorizó en el laboratorio IPS-0412 un copago de 18.300 al afiliado terminado en 4471 (programa de crónicos), cuando su tope anual de 1.200.000 ya estaba superado desde el 2026-10-01.

**Causa raíz:** la API v1 pidió al core el historial de copagos solo en la página 1 (`pagina=1 tamano=100`), no pidió la página 2 y calculó el acumulado con 100 de las 137 autorizaciones previas. El core devuelve el historial de la más antigua a la más reciente, así que las 37 autorizaciones omitidas eran las más recientes, justo las que dejaban al afiliado sobre el tope.

**Capa:** servidor, en la integración API v1 con el core (consumo de una fuente paginada). No es el cliente, ni la infraestructura, ni el core.

## 2. Cronología relevante (hora de Colombia)

| Hora | Origen | Hecho |
|---|---|---|
| 07:41:10 | api | `POST /v1/autorizaciones` ips=IPS-0412 afiliado=XXXXXX4471 servicio=903426 |
| 07:41:10 | api | `historial GET /copagos ... desde=2026-01-15 pagina=1 tamano=100` (única petición al historial) |
| 07:41:11 | core | `historial 200 items=100 total=137 paginas=2 dur=470ms` |
| 07:41:11 | api | `acumulado_anio=1081700 tope_anual=1200000 copago=18300` |
| 07:41:11 | api | `201 ... id=A-5520931 estado=AUTORIZADA copago=18300 dur=910ms` |
| 07:41:12 | rec-0412 | `copago_api=18300 copago_mostrado=18300 redondeo=centena` |
| 15:18:22 | soporte | Reclamo del afiliado: ya había alcanzado el tope |
| 15:31:05 | core | `anio_vigencia=2026-01-15/2027-01-14 autorizaciones=138 copagos_cobrados=1364200 tope=1200000 excedente=164200` |
| 15:31:06 | core | `autorizacion_n100=2026-09-02 tope_superado=2026-10-01` |
| 15:33:40 | api | `zona_horaria_servidor=America/Bogota version=v2.4.1` |
| 15:34:12 | rec-0412 | `version_app=3.1.0 navegador=Chrome desfase_reloj=+2s` |

## 3. Hipótesis y evidencia

### H1. Redondeo de la pantalla (hipótesis de desarrollo): DESCARTADA

- El registro de la pantalla dice `copago_api=18300 copago_mostrado=18300 redondeo=centena`. El valor que llegó de la API y el que se mostró son iguales. 18.300 ya es múltiplo de 100, así que el redondeo a la centena no lo altera.
- El redondeo de pantalla solo puede cambiar un valor en menos de 100 pesos. El problema es de 18.300 pesos que no debían cobrarse.
- La API ya había calculado `copago=18300` en su propio registro de las 07:41:11, antes de que la pantalla lo recibiera. El error nace antes de la pantalla.
- Hallazgo menor que sí se corrige: la pantalla v1 redondea un valor que la API ya entrega redondeado. Es redundante y puede mostrar algo distinto de lo que liquidó el servidor. En el corte nuevo la pantalla muestra el valor de la API sin tocarlo (Requirement 6.7).

### H2. Carga de la jornada de toma de muestras (hipótesis de infraestructura): DESCARTADA

- A las 07:00 el API reporta `cpu=41% mem=58% pool_bd=14/40 p95_post=1620ms`. Hay holgura: 26 de 40 conexiones libres, CPU por debajo de la mitad y memoria sin presión.
- La carga solo afecta la latencia. El POST del afiliado 4471 tardó 910 ms, más que los 640 ms del afiliado 0918, pero terminó con 201 y un valor determinista. Un POST lento no produce un copago distinto.
- No hay errores, reintentos, timeouts ni respuestas parciales en esa petición. El core respondió 200 en 470 ms con una página completa.
- A las 09:30, con la carga baja (`cpu=19% pool_bd=5/40 p95_post=410ms`), el mecanismo defectuoso sigue siendo el mismo. Los casos con `total` mayor que 100 seguirán fallando sin importar la carga.
- Los eventos de lentitud no están relacionados con el POST:
  - `GET /v1/autorizaciones` sin respuesta tras 8000 ms en rec-0412 (07:52:30; respuesta 200 en 2900 ms con items=50 total=388). Es una consulta de listado de otro endpoint, a otra hora y sin vínculo con el cálculo del copago.
  - `bd WARN consulta lenta reporte_glosas_mensual dur=4.2s` a las 08:05, posterior al incidente y de un reporte de la sede.
- Lo que sí indica el dato de 07:00 es un problema de rendimiento (p95 1620 ms contra el objetivo de 400 ms). Es un riesgo aparte, no la causa del cobro.

### H3. El core devolvió datos incorrectos (hipótesis del core): DESCARTADA

- El core respondió `items=100 total=137 paginas=2`. Informó con claridad que había 137 autorizaciones, que cabían en 2 páginas y que entregaba la primera. Devolvió exactamente lo pedido (`pagina=1 tamano=100`).
- El core ordena de la más antigua a la más reciente y limita a 100 por página, como describe el enunciado. Es un contrato documentado, no un defecto.
- La consulta posterior del core coincide con la secuencia: 138 autorizaciones (las 137 de la respuesta más la nueva de las 07:41) y 1.364.200 cobrados.
- La API recibió el aviso (`total=137`, `paginas=2`) y no lo usó. La responsabilidad de pedir la página 2 es del consumidor.

### H4. Paginación del historial (hipótesis propia): CONFIRMADA (causa raíz)

Ver sección 4.

### H5. Zona horaria o reloj del cliente: DESCARTADA

- `zona_horaria_servidor=America/Bogota`, versión `v2.4.1`. El servidor trabaja en hora de Colombia, igual que el año de vigencia.
- `desde=2026-01-15` en la petición al historial coincide con el inicio del año de vigencia que informa el core (`2026-01-15/2027-01-14`). El inicio de la ventana es correcto.
- `desfase_reloj=+2s` en la pantalla. Dos segundos no cruzan ninguna frontera de día ni de año de vigencia: la autorización es del 12 de noviembre, a más de 8 meses del inicio y a 2 meses del fin del año de vigencia.
- El copago no depende de la hora del navegador. Lo calcula el servidor.

### H6. Datos duplicados o mal calculados en el core: NO SUSTENTADA

- El `copagos_cobrados` del core (1.364.200) y las 138 autorizaciones son consistentes con la diferencia contra lo que vio la API (sección 5). No hay evidencia de duplicados. Se deja como riesgo en RIESGOS.md.

## 4. Causa raíz

La v1 calcula el copago así: consulta el historial del core desde el inicio del año de vigencia y suma los copagos recibidos. Con más de 100 autorizaciones, la respuesta del core se reparte en páginas y la v1 lee solo la primera.

En el caso 4471:

1. El core tiene 137 autorizaciones desde `2026-01-15` y las entrega por páginas de máximo 100, de la más antigua a la más reciente.
2. La API pide `pagina=1 tamano=100`, recibe `items=100 total=137 paginas=2` y no pide la página 2.
3. Suma esas 100 autorizaciones, que son las más antiguas (la n.º 100 es del 2026-09-02), y obtiene `acumulado_anio=1081700`.
4. Con 1.081.700 le quedan 118.300 de disponible, así que el copago de 18.300 cabe y se autoriza completo.
5. En realidad el tope ya se había superado el 2026-10-01 con autorizaciones posteriores a la n.º 100, que la v1 nunca leyó.

El error es silencioso: no hay excepción ni advertencia, y el valor resultante parece razonable (1.081.700 está por debajo del tope).

## 5. Verificación aritmética

| Concepto | Cálculo | Resultado |
|---|---|---|
| Autorizaciones que vio la API | `items` de la página 1 | 100 |
| Autorizaciones previas a la nueva | `total` del core a las 07:41 | 137 |
| Autorizaciones no leídas antes del POST | 137 − 100 | 37 |
| Autorizaciones con la nueva | 137 + 1 (consulta de las 15:31) | 138 |
| Excedente sobre el tope | 1.364.200 − 1.200.000 | 164.200 (coincide con el core) |
| Copagos de las 100 autorizaciones leídas | `acumulado_anio` | 1.081.700 |
| Copagos no vistos, incluida la nueva | 1.364.200 − 1.081.700 | 282.500 |
| Copagos de las 37 no leídas (sin la nueva) | 282.500 − 18.300 | 264.200 |
| Acumulado real antes del POST | 1.364.200 − 18.300 | 1.345.900 |
| Excedente antes del POST | 1.345.900 − 1.200.000 | 145.900 |
| Disponible que calculó la v1 | 1.200.000 − 1.081.700 | 118.300 |
| Disponible real | max(0, 1.200.000 − 1.345.900) | 0 |
| Copago que debía cobrarse | min(18.300, 118.300→0) = min(base, disponible) | **0** |
| Cobro indebido de ese día | 18.300 | 18.300 |
| Reembolso total propuesto | excedente del core | 164.200 |

Notas:

- 164.200 = 145.900 (cobrado de más antes del 12 de noviembre, desde el 2026-10-01) + 18.300 (cobrado ese día). Este desglose supone que `copagos_cobrados` del core incluye la autorización de las 07:41. Es consistente con `autorizaciones=138`.
- El tope se superó dentro de las 37 autorizaciones no leídas, porque las 100 leídas suman 1.081.700 y el excedente apareció después. Eso explica que el afiliado ya estuviera sobre el tope desde el 2026-10-01 y que el error se repitiera en cada visita posterior a esa fecha. Cada visita pasaba la misma validación defectuosa.
- La parte del 164.200 correspondiente a la autorización en que se cruzó el tope puede ser parcialmente legítima (copago hasta completar 1.200.000). Con los datos del core el excedente neto por encima del tope es 164.200, que es el monto a regularizar.

## 6. Otros casos del mismo registro

| Afiliado | Respuesta del core | Resultado | Lectura |
|---|---|---|---|
| ...0918 | `items=6 total=6 paginas=1` | `acumulado_anio=212400` | Una sola página: correcto |
| ...2290 | `items=41 total=41 paginas=1` | `acumulado_anio=301500` | Una sola página: correcto |
| ...6035 | `items=100 total=112 paginas=2` | `acumulado_anio=1162900`, copago=18300 | **Truncado**: se omitieron 12 autorizaciones |
| ...4471 | `items=100 total=137 paginas=2` | `acumulado_anio=1081700`, copago=18300 | **Truncado**: se omitieron 37 autorizaciones |

El defecto aparece exactamente cuando `total > 100`. El afiliado 6035 también estaba truncado: con 1.162.900 leídos le quedaban 37.100 de disponible y se cobró 18.300. No hay datos para saber si estaba sobre el tope (depende de los 12 copagos omitidos). Debe auditarse (ver acciones).

## 7. Por qué afecta sobre todo a los crónicos

- Los afiliados del programa de crónicos hacen unas 12 autorizaciones al mes (2.315 afiliados), lo que da unas 100 autorizaciones en poco más de 8 meses. Pasan de 100 antes de noviembre.
- Para el afiliado típico no ocurre: el p50 de autorizaciones por año de vigencia es 4 y el p95 es 19, con un máximo de 171. Solo la cola alta, justo los crónicos, supera 100.
- Además, los crónicos son quienes más se acercan al tope anual, así que son quienes más pagan por el error.
- Mientras el historial quepa en una página el cálculo es exacto. Por eso las pruebas con afiliados comunes y las demostraciones no lo detectaban.

## 8. Cómo el corte nuevo evita la repetición

Implementación en `apps/api/src/autorizaciones/autorizaciones.service.ts` y `liquidacion.service.ts`.

1. **Sin dependencia de paginación.** El acumulado se calcula con una sola agregación SQL en la función `sumarAutorizadasEnVigencia`: `SELECT COALESCE(SUM(copago), 0)::bigint ... FROM autorizaciones WHERE afiliado_id = ... AND fecha_hora >= inicio AND fecha_hora <= fin`, filtrando solo las AUTORIZADA del año de vigencia (Requirements 7.1 a 7.3). El resultado no depende del número de autorizaciones ni de páginas.
2. **Estados correctos.** Las ANULADA y EN_AUDITORIA no suman (Requirement 7.2). Las AUTORIZADA de cualquier IPS sí suman, y los copagos externos (`copagos_externos_anio_actual`) se añaden como dato inicial.
3. **Transacción serializada por afiliado.** El registro corre en una transacción que bloquea la fila del afiliado con `SELECT copagos_externos_anio_actual ... FROM afiliados WHERE id = ... FOR UPDATE` antes de sumar. Dos peticiones simultáneas del mismo afiliado se ejecutan una tras otra y la segunda ve el copago de la primera (Requirements 8.1, 8.2). Afiliados distintos siguen en paralelo (Requirement 8.3).
4. **Copago limitado al disponible.** `LiquidacionService.liquidar` calcula `copagoBase` redondeado a la centena, `disponibleAnual = max(0, TOPE_ANUAL − acumuladoAnual)` y `copagoFinal = min(copagoBase, TOPE_EVENTO, disponibleAnual)`. Con el caso 4471 el disponible es 0 y el copago es 0.
5. **Redondeo solo en el servidor.** El redondeo a la centena se hace una vez, en `redondearCentena`, con aritmética entera y sobre el copago base, antes de aplicar el tope. El resultado final no se redondea de nuevo, así que nunca supera el disponible. La pantalla muestra el valor de la API sin redondearlo (Requirement 6.7).
6. **Año de vigencia en Hora_Colombia.** La vigencia se calcula con las utilidades de `common/fecha-colombia.util.ts`, no con UTC ni con el reloj del navegador.
7. **Rollback atómico.** Si la transacción falla no queda una autorización parcial (Requirement 8.4).

### Pruebas que protegen contra la regresión

- `apps/api/test/property/acumulado-anual.property.test.ts` (Property 9, contra PostgreSQL real): `copagos_externos + SUM SQL` es igual a un modelo de referencia, con solo AUTORIZADA, del año de vigencia y de cualquier IPS. Se omite si no hay `DATABASE_URL_TEST`.
- `apps/api/test/property/concurrencia.property.test.ts` (Property 10, PostgreSQL real): N registros concurrentes del mismo afiliado nunca superan `TOPE_ANUAL` y ninguno falla.
- `apps/api/test/property/copago-final.property.test.ts`: el copago final es el mínimo entre base, tope por evento y disponible.
- `apps/api/test/integration/escenarios-s1-s7.integration.test.ts`: escenarios de aceptación S1 a S7, incluido el borde del Disponible_Anual en 0.

Estas pruebas se ejecutan con los comandos del README. Las que usan PostgreSQL requieren definir `DATABASE_URL_TEST` y se omiten sin ella; conviene que el pipeline las ejecute siempre.

## 9. Acciones recomendadas

| # | Acción | Responsable sugerido | Prioridad |
|---|---|---|---|
| 1 | **Regularizar el afiliado 4471:** reembolsar 164.200 (excedente según el core), incluyendo los 18.300 del 12 de noviembre, y confirmar el monto con el core y con las autorizaciones posteriores al 2026-10-01. Responder el reclamo de soporte. | Operaciones / Soporte | Alta |
| 2 | **Auditoría masiva de la v1:** buscar todos los afiliados con `total > 100` en su año de vigencia (el p95 es 19 y el máximo 171, así que la población es pequeña, concentrada en los 2.315 crónicos) y comparar `copagos_cobrados` con el tope. Incluir al afiliado 6035 (112 autorizaciones). Reembolsar los excedentes. | Datos / Operaciones | Alta |
| 3 | **Alerta en la integración mientras la v1 siga activa:** registrar un error o alerta cuando `total > tamano` (o `paginas > 1`) y la API no haya leído todas las páginas. Un acumulado calculado con datos incompletos nunca debe usarse para autorizar. | Desarrollo | Alta |
| 4 | **Prueba del consumo paginado:** una prueba de contrato contra una fuente paginada simulada con más de 100 elementos (por ejemplo 137 en 2 páginas) que verifique que el acumulado coincide con la suma total. Debe correr en CI. | Desarrollo / QA | Media |
| 5 | **Retirar la dependencia del historial paginado en el corte nuevo** (ya hecho: agregación SQL). Para IPS aún en v1, aplicar la corrección mínima (leer todas las páginas o usar el total del core) hasta migrarlas. | Desarrollo | Media |
| 6 | **Monitoreo:** métrica de afiliados cuyo acumulado supera el tope, con alarma. Habría detectado el incidente el 2026-10-01 y no el 12 de noviembre por un reclamo. | Operación | Media |
| 7 | **Rendimiento en el pico (aparte del incidente):** p95_post 1620 ms a las 07:00 contra el objetivo de 400 ms. Revisar con la medición de carga del corte nuevo. | Infraestructura / Desarrollo | Media |
| 8 | **Pantalla:** no redondear el copago en el cliente. Mostrar el valor de la API. | Desarrollo | Baja (ya aplicado en el corte nuevo) |

## 10. Lecciones

- Una API paginada que informa `total` y `paginas` obliga al consumidor a comprobar que leyó todo. Si no, el cálculo es incorrecto sin mostrar errores.
- Las reglas de dinero (topes) se calculan donde están los datos, con una agregación y una transacción, no copiando el historial a la aplicación.
- Ante un incidente con tres culpables posibles, el registro correlacionado (API, core y pantalla de la misma petición) permitió descartar dos de ellos con un solo vistazo: `copago_api = copago_mostrado` y `items=100 total=137`.
