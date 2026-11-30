# Guía de extensión: «los afiliados crónicos no pagan copago en laboratorio»

Esta guía te lleva de principio a fin por un cambio real en el sistema: agregar la regla de negocio **«un afiliado del programa de crónicos no paga copago en servicios del grupo Laboratorio clínico»**. Está escrita para una persona junior que conoce TypeScript, pero no este repositorio.

> **Estado de la regla.** La exoneración de copago de crónicos **no está implementada**. El alcance del corte la deja fuera a propósito (solo se documenta en esta guía, no se implementa). Todo el código de esta guía es **ilustrativo**: no está aplicado al repositorio. Tú lo aplicarás siguiendo los pasos.

> **Estado del cliente.** `apps/web` **todavía no existe**. La fase 4 (pasos 9.x de mi plan) está pendiente. El paso 6 es una guía de diseño, no una descripción de código real.

---

## 0. Antes de empezar

Lee en este orden (30 minutos):

1. `apps/api/src/autorizaciones/reglas/preexistencia.regla.ts` y `carencia.regla.ts`: cómo se clasifica una orden.
2. `apps/api/src/autorizaciones/autorizaciones.service.ts`: el acumulado anual (`sumarAutorizadasEnVigencia`) y el flujo de `registrar()`.
3. `apps/api/src/autorizaciones/liquidacion.service.ts` (son 70 líneas).

### Qué debe pasar (ejemplo de aceptación)

Hoy, el 2026-11-19, el afiliado AF-1003 (documento `71654332`) pide un **Hemograma** (`902210`, tarifa 38.500, grupo Laboratorio) con diagnóstico `R51`:

| | Hoy | Después del cambio |
|---|---|---|
| Estado | `AUTORIZADA` | `AUTORIZADA` |
| Copago | `7.700` (20 % de 38.500) | `0` |
| Suma al acumulado anual | sí, 7.700 | suma 0, es decir, no cambia |

**No uses el escenario S3 como ejemplo.** En S3, AF-1003 pide el perfil lipídico con diagnóstico `E11.9`. Como AF-1003 tiene la preexistencia `E11`, la orden queda `EN_AUDITORIA` con copago 0 *por preexistencia*, y la regla de crónicos ni siquiera se evalúa. Para ver el efecto de la regla necesitas un diagnóstico que **no** coincida con una preexistencia (por ejemplo `R51`).

---

## 1. Mapa del código (`apps/api`)

```text
apps/api
├── prisma/
│   ├── schema.prisma                 # modelos Afiliado y Autorizacion  → PASO 1
│   ├── migrations/
│   │   └── 20261101000000_init/      # migración inicial (SQL)          → PASO 1
│   └── seed.ts                       # 5 afiliados y 6 autorizaciones    → PASO 1
├── src/
│   ├── afiliados/
│   │   ├── afiliados.service.ts      # lee el afiliado, devuelve AfiliadoVigente → PASO 2
│   │   └── afiliados.service.test.ts # prueba unitaria                          → PASO 2/4
│   ├── autorizaciones/
│   │   ├── autorizaciones.service.ts # orquesta: carencia → preexistencia → liquidar → INSERT → PASO 3
│   │   ├── liquidacion.service.ts    # función PURA del copago           → PASO 3
│   │   ├── autorizaciones.controller.ts # endpoints + Swagger            → PASO 5
│   │   ├── mappers/autorizacion.mapper.ts # proyección de salida por rol → PASO 5
│   │   └── reglas/
│   │       ├── carencia.regla.ts     # regla pura (modelo a imitar)
│   │       └── preexistencia.regla.ts
│   ├── catalogo/
│   │   ├── catalogo.seed.ts          # servicios y tarifas por IPS (grupo de cada servicio)
│   │   └── catalogo.service.ts
│   └── common/fecha-colombia.util.ts # fechas en America/Bogota (no uses Date a mano)
└── test/
    ├── unit/                         # reglas.spec.ts, DTO
    ├── property/                     # fast-check: copago-base, copago-final, acumulado-anual…
    └── integration/                  # Supertest + PostgreSQL real: escenarios S1–S7
```

### Cómo fluye un `POST /api/v1/autorizaciones`

`AutorizacionesService.registrar()` (`autorizaciones.service.ts`):

1. Valida que el servicio exista en el catálogo (400).
2. `AfiliadosService.buscarVigentePorDocumento()` busca el afiliado (404 si no está vigente).
3. `evaluarCarencia()` aplica la carencia de imágenes (409, no persiste nada).
4. `clasificarPreexistencia()` decide `AUTORIZADA` o `EN_AUDITORIA`.
5. Dentro de una transacción: `SELECT ... FOR UPDATE` del afiliado, suma del acumulado anual con SQL y `LiquidacionService.liquidar()`.
6. `INSERT` en `autorizaciones` y `mapearAutorizacion()` arma la respuesta.

**La regla nueva vive en el paso 5, dentro de `liquidar()`.** Solo se ejecuta si el estado es `AUTORIZADA` (línea `if (clasificacion.estado === 'AUTORIZADA')`). Por eso `EN_AUDITORIA` sigue ganando sobre la exoneración sin que tengas que escribir código para ello.

### Datos que debes conocer

| Dato | Dónde | Valor |
|---|---|---|
| Grupo de laboratorio | `GRUPO_LABORATORIO` en `liquidacion.service.ts` | `'Laboratorio clínico'` |
| Tope por evento / anual | `TOPE_EVENTO`, `TOPE_ANUAL` | 300.000 / 1.200.000 |
| Servicios de laboratorio (IPS-0231) | `catalogo.seed.ts` | `902210` Hemograma 38.500 · `903895` Perfil lipídico 96.400 |
| AF-1003 | `seed.ts` | documento `71654332`, preexistencia `E11`, externos 1.050.000 |
| Dinero | todo el sistema | **enteros en pesos**, nunca decimales (Requirement 6.6) |

---

## 2. Paso 1: datos (columna, migración, seed)

### 1.1 Modelo Prisma

En `apps/api/prisma/schema.prisma`, dentro de `model Afiliado`, agrega el campo siguiendo el estilo de las otras columnas (nombre camelCase en TypeScript, `@map` a snake_case en la base):

```prisma
  // true si el afiliado pertenece al programa de crónicos (exento de copago en laboratorio)
  programaCronicos          Boolean  @default(false) @map("programa_cronicos")
```

Usa `@default(false)` y `NOT NULL`: así los afiliados existentes quedan como «no crónicos» y no rompes ninguna fila ni las pruebas que crean afiliados sin este campo (`acumulado-anual.property.test.ts`, `concurrencia.property.test.ts`).

### 1.2 Migración (no la olvides)

El proyecto aplica migraciones con `prisma migrate deploy` (script `prisma:migrate`). Si cambias `schema.prisma` y no creas la migración, tu base local puede funcionar con `db push`, pero **Docker, la CI y el evaluador no tendrán la columna** y `findUnique` fallará en tiempo de ejecución.

Opción A, con base de datos local levantada (en `apps/api`):

```powershell
npx prisma migrate dev --name afiliado_programa_cronicos
```

Esto crea una carpeta nueva dentro de `prisma/migrations/`. Opción B, a mano: crea `prisma/migrations/20261102000000_afiliado_programa_cronicos/migration.sql` (el prefijo debe ordenarse **después** de `20261101000000_init`):

```sql
-- AlterTable
ALTER TABLE "afiliados" ADD COLUMN "programa_cronicos" BOOLEAN NOT NULL DEFAULT false;
```

Revisa que el SQL generado contenga solo este `ALTER TABLE`. Luego regenera el cliente de Prisma para que TypeScript conozca el campo:

```powershell
npm run prisma:generate
```

### 1.3 Seed

En `apps/api/prisma/seed.ts`, el arreglo `afiliados` se usa en un `upsert` con `create` y `update`, así que volver a ejecutar el seed también actualiza los registros existentes. Agrega `programaCronicos` a cada afiliado y marca solo AF-1003:

```ts
  {
    id: 'af-1003',
    documento: '71654332',
    inicioPoliza: '2024-02-01',
    antiguedadReconocida: '2018-02-01',
    preexistenciasCie10: ['E11'],
    copagosExternosAnioActual: 1_050_000n,
    programaCronicos: true,          // diabetes E11: afiliado crónico
  },
```

Para los otros cuatro agrega `programaCronicos: false`. Dentro del objeto `datos` del bucle agrega la línea `programaCronicos: a.programaCronicos,`.

Dos puntos de atención:

- Una preexistencia (`preexistenciasCie10`, p. ej. `E11`) y pertenecer al programa de crónicos son **dos datos distintos**. No derives uno del otro. La preexistencia manda a auditoría; el programa exonera copago.
- Las fechas del seed se escriben como `T00:00:00Z` porque las columnas son `@db.Date`. No agregues fechas nuevas con `new Date('2026-01-01')` sin pensar en la zona horaria (ver «Errores comunes»).

---

## 3. Paso 2: `AfiliadosService` devuelve el flag

En `apps/api/src/afiliados/afiliados.service.ts` amplía la interfaz y el `return`:

```ts
export interface AfiliadoVigente {
  // ...campos existentes...
  copagosExternosAnioActual: number;
  /** true si el afiliado está en el programa de crónicos. */
  programaCronicos: boolean;
}

// dentro de buscarVigentePorDocumento:
return {
  // ...campos existentes...
  copagosExternosAnioActual: Number(fila.copagosExternosAnioActual),
  programaCronicos: fila.programaCronicos,
};
```

Actualiza la prueba `afiliados.service.test.ts`: agrega `programaCronicos: true` al objeto `fila` y a `toEqual(...)`. Si dejas esta prueba intacta, fallará porque `toEqual` es estricto con los campos.

---

## 4. Paso 3: `LiquidacionService` (la regla)

### 4.1 Diseño de la regla

- Es una función **pura**: sin base de datos, sin fechas, sin `async`. Imita `reglas/carencia.regla.ts`.
- Condición: `grupo === GRUPO_LABORATORIO && programaCronicos`.
- Efecto: `copagoBase = 0`. El `copagoFinal` sale en 0 solo porque `min(0, TOPE_EVENTO, disponibleAnual) = 0`; no hace falta un `return` temprano.
- Precedencia (de mayor a menor):
  1. Carencia (409, antes de todo; no aplica a laboratorio).
  2. Preexistencia (`EN_AUDITORIA`, copago 0). `liquidar()` ni se llama.
  3. **Exoneración de crónicos** (copago base 0).
  4. Redondeo a la centena y luego topes (`min(base, TOPE_EVENTO, disponibleAnual)`).
- Estado resultante: **`AUTORIZADA`**, porque la exoneración ocurre dentro de `liquidar()`, que solo se invoca cuando la preexistencia ya dio `AUTORIZADA`.
- Acumulado: `sumarAutorizadasEnVigencia()` suma `copago` de las filas `AUTORIZADA`. Una fila con copago 0 suma 0, así que **no necesitas tocar esa consulta SQL**.

### 4.2 Código ilustrativo (`liquidacion.service.ts`)

Ponla en el mismo archivo. Si la pones en `reglas/` e importas `GRUPO_LABORATORIO` desde `liquidacion.service.ts` creas un import circular, y por eso `carencia.regla.ts` redefine su propia constante.

```ts
export interface EntradaLiquidacion {
  tarifa: number;
  grupo: string;
  acumuladoAnual: number;
  /** Opcional: si se omite, se asume false y el comportamiento actual no cambia. */
  programaCronicos?: boolean;
}

/** Regla pura: los crónicos no pagan copago en laboratorio clínico. */
export function aplicaExoneracionCronicos(grupo: string, programaCronicos: boolean): boolean {
  return programaCronicos && grupo === GRUPO_LABORATORIO;
}

liquidar({ tarifa, grupo, acumuladoAnual, programaCronicos = false }: EntradaLiquidacion) {
  // ...validaciones existentes (grupo conocido, enteros no negativos) SIN cambios...

  const copagoBase = aplicaExoneracionCronicos(grupo, programaCronicos)
    ? 0
    : redondearCentena(tarifa * porcentaje);
  const disponibleAnual = Math.max(0, TOPE_ANUAL - acumuladoAnual); // se calcula igual
  const copagoFinal = Math.min(copagoBase, TOPE_EVENTO, disponibleAnual);

  return { copagoBase, disponibleAnual, copagoFinal };
}
```

Haz que `programaCronicos` sea **opcional** con valor por defecto `false`. Así las pruebas existentes de Property 7 y 8, que llaman `liquidar({ tarifa, grupo, acumuladoAnual })`, siguen compilando y pasando sin cambios.

### 4.3 Pasar el flag desde `AutorizacionesService.registrar()`

En `autorizaciones.service.ts`, dentro de la transacción:

```ts
copago = this.liquidacion.liquidar({
  tarifa: servicio.tarifa,
  grupo: servicio.grupo,
  acumuladoAnual,
  programaCronicos: afiliado.programaCronicos,   // nuevo
}).copagoFinal;
```

No muevas la lógica al servicio ni al controlador: toda la matemática del dinero se queda en `LiquidacionService`, para poder probarla sin base de datos.

---

## 5. Paso 4: pruebas

Reglas del proyecto: pruebas unitarias para ejemplos y de propiedades (`fast-check`) para universales; sin mocks que oculten lógica real. No cambies los nombres ni el sentido de las propiedades existentes: **extiéndelas**.

### 5.1 Actualizar

| Archivo | Cambio |
|---|---|
| `src/afiliados/afiliados.service.test.ts` | Agregar `programaCronicos` a `fila` y al `toEqual` (paso 3). |
| `test/property/copago-base.property.test.ts` (**Property 7**) | Debe seguir pasando sin tocarla (sin flag, el copago base no cambia). Verifícalo. |
| `test/property/copago-final.property.test.ts` (**Property 8**) | Igual: debe seguir pasando sin tocarla. |

### 5.2 Agregar (propiedades)

En `copago-base.property.test.ts` (Property 7: copago base por grupo), agrega un bloque nuevo. Conserva la cabecera de anotación del proyecto:

```ts
  // Feature: vitalia-autorizaciones-copago, Property 7: Copago base por grupo de servicio (extensión crónicos)
  /** **Validates: Requirements 6.1, 6.2, 6.6** */
  it('Property 7 (crónicos): en laboratorio el copago base es 0; en imágenes no cambia', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 20_000_000 }), (tarifa) => {
        const lab = service.liquidar({
          tarifa, grupo: GRUPO_LABORATORIO, acumuladoAnual: 0, programaCronicos: true,
        });
        const img = service.liquidar({
          tarifa, grupo: GRUPO_IMAGENES, acumuladoAnual: 0, programaCronicos: true,
        });
        const imgNoCronico = service.liquidar({
          tarifa, grupo: GRUPO_IMAGENES, acumuladoAnual: 0,
        });
        return lab.copagoBase === 0 && img.copagoBase === imgNoCronico.copagoBase;
      }),
      { numRuns: 200 },
    );
  });
```

En `copago-final.property.test.ts` (Property 8: tope y disponible), agrega que la exoneración **no** rompe el mínimo ni el límite anual:

```ts
  it('Property 8 (crónicos): en laboratorio el copago final es 0 con cualquier acumulado', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 20_000_000 }), fc.integer({ min: 0, max: TOPE_ANUAL + 500_000 }),
        (tarifa, acumuladoAnual) => {
          const r = service.liquidar({
            tarifa, grupo: GRUPO_LABORATORIO, acumuladoAnual, programaCronicos: true,
          });
          return r.copagoFinal === 0 && r.disponibleAnual === Math.max(0, TOPE_ANUAL - acumuladoAnual);
        }),
      { numRuns: 200 },
    );
  });
```

Esas dos propiedades **son nuevas**: las propiedades existentes no las cubren y no tienen un número propio. Si el equipo quiere numerarlas (p. ej. «Property 7b»), acuerda la numeración antes de ponerla en el código.

### 5.3 Agregar (unitarias, ejemplos concretos)

Pruebas de ejemplo en el estilo de `copago-final.property.test.ts`:

```ts
it('crónico en laboratorio: hemograma 38.500 → copago 0 (sin flag sería 7.700)', () => {
  expect(service.liquidar({ tarifa: 38_500, grupo: GRUPO_LABORATORIO, acumuladoAnual: 0 }).copagoFinal).toBe(7_700);
  expect(service.liquidar({ tarifa: 38_500, grupo: GRUPO_LABORATORIO, acumuladoAnual: 0, programaCronicos: true }).copagoFinal).toBe(0);
});

it('crónico en imágenes sigue pagando: resonancia 1.180.000 → tope por evento 300.000', () => {
  expect(service.liquidar({ tarifa: 1_180_000, grupo: GRUPO_IMAGENES, acumuladoAnual: 0, programaCronicos: true }).copagoFinal).toBe(300_000);
});

it('crónico con acumulado sobre el tope: disponible 0 y copago 0 (la exoneración no altera disponibleAnual)', () => {
  const r = service.liquidar({ tarifa: 96_400, grupo: GRUPO_LABORATORIO, acumuladoAnual: 1_300_000, programaCronicos: true });
  expect(r).toEqual({ copagoBase: 0, disponibleAnual: 0, copagoFinal: 0 });
});
```

### 5.4 Agregar (integración, estilo S3 pero que sí ejerce la regla)

El archivo `test/integration/escenarios-s1-s7.integration.test.ts` corre contra PostgreSQL real y se **omite** si no defines `DATABASE_URL_TEST` (cuyo nombre de base debe contener `test`).

- **No cambies S1 a S7.** Marcar AF-1003 como crónico no los altera (S3 es `EN_AUDITORIA` por preexistencia y S4 es una imagen). Pero si agregas una orden de laboratorio *a AF-1003 dentro de la secuencia S1–S7*, cambias los totales del listado (`total` 7, `copagos_autorizados` 497.450), que las pruebas verifican.
- **Crea un afiliado propio** con el helper `crearAfiliado(...)` del mismo archivo (hoy no acepta el flag; agrega `programaCronicos?: boolean` y pásalo en el `prisma.afiliado.create`). Agrega el caso en un `describe` aparte, como los «Borde: ...» existentes:

```ts
describe('Extensión: crónicos sin copago en laboratorio', () => {
  it('laboratorio → AUTORIZADA con copago 0; imagen → copago normal', async () => {
    const af = await crearAfiliado({
      inicioPoliza: '2026-01-01',
      programaCronicos: true,
    });
    const lab = await post(
      { documento_afiliado: af.documento, servicio: '903895', diagnostico: 'R51', fecha_orden: '2026-11-18' },
      '2026-11-19T10:00:00-05:00',
    );
    expect(lab.status).toBe(201);
    expect(lab.body).toMatchObject({ estado: 'AUTORIZADA', copago: 0 });

    const img = await post(
      { documento_afiliado: af.documento, servicio: '879111', diagnostico: 'R51', fecha_orden: '2026-11-18' },
      '2026-11-19T10:05:00-05:00',
    );
    expect(img.body).toMatchObject({ estado: 'AUTORIZADA', copago: 123600 }); // 30 % de 412.000
  });

  it('una exoneración no suma al acumulado: tras 3 laboratorios, el disponible sigue intacto', async () => {
    // crea el afiliado crónico con externos: 1_190_000n y haz 3 POST de laboratorio;
    // luego una imagen debe cobrar min(123.600, 10.000) = 10.000.
  });

  it('un afiliado no crónico sigue pagando el 20 % en laboratorio', async () => {
    // afiliado sin flag, perfil lipídico 96.400 → 19.300
  });
});
```

Revisa también, si aplica, qué `Date` fijas: `post(cuerpo, ahora)` congela el reloj con `jest.setSystemTime`. La fecha del cuerpo (`fecha_orden`) debe estar entre hoy−30 días y hoy (reglas de la API).

---

## 6. Paso 5: API, Swagger y mapper

**El contrato actual no necesita cambiar para que la regla funcione.** El `POST` ya devuelve `copago` (entero) y `estado`; con la regla, el afiliado crónico recibe `estado: 'AUTORIZADA'` y `copago: 0`.

Para el cambio mínimo:

1. En `autorizaciones.controller.ts`, agrega a la descripción de `@ApiOperation` o al ejemplo de `@ApiCreatedResponse` una nota: «Para afiliados del programa de crónicos, un servicio de laboratorio devuelve `AUTORIZADA` con `copago: 0`». Si quieres un ejemplo más, agrega uno en el mismo `schema.example`, o con `examples` (nombre → valor).
2. En `mappers/autorizacion.mapper.ts` **no hay nada que cambiar** si no expones campos nuevos: la proyección ya devuelve `copago` tal cual.

### Decisión pendiente: ¿cómo sabe el cliente *por qué* el copago es 0?

Un `copago: 0` en `AUTORIZADA` es ambiguo: puede ser (a) exoneración de crónicos o (b) `disponibleAnual = 0` (Requirement 6.5). El mensaje «Copago $0 – programa de crónicos» solo se puede mostrar con certeza si la API lo informa. Opciones:

| Opción | Cómo | Costo |
|---|---|---|
| A. Solo en la respuesta del `POST` (recomendada) | `liquidar()` devuelve además `exonerado: boolean`; `registrar()` lo propaga en `AutorizacionRegistrada`; el controlador agrega `motivo_copago: 'PROGRAMA_CRONICOS'` al cuerpo solo cuando aplica. | Sin migración sobre `autorizaciones`. El listado `GET` no mostraría el motivo. |
| B. Persistido | Nueva columna `motivo_copago` en `autorizaciones` + migración + mapper. | Cambia una tabla **inmutable** (Requirement 9) y amplía el contrato en `POST` y `GET`. |
| C. Inferirlo en el cliente | Mostrar «programa de crónicos» cuando servicio de laboratorio y copago 0. | **No lo hagas**: se equivoca cuando el disponible anual es 0. |

**Advertencia de privacidad:** pertenecer a un programa de crónicos revela información de salud. Hoy `diagnostico` y `motivo_revision` son *Dato_de_Salud* y se ocultan a `RECEPCION_IPS` (Requirement 11). Antes de enviar `motivo_copago` a ese rol, confirma con el responsable de producto si la recepción puede ver esta información. Si no puede, el cliente debe mostrar un mensaje neutro («Copago $0») y la opción A debe limitar el campo a `AUDITOR_MEDICO`, igual que `diagnostico` en el mapper.

Documenta la decisión que tomes en `DECISIONES.md`.

---

## 7. Paso 6: cliente (guía de diseño, **no existe código aún**)

> Esta sección es solo orientación. `apps/web` no existe todavía: lo crearán los pasos 9.1 a 9.6 de mi plan. No hay archivos que editar hoy. Cuando exista, la estructura prevista es:

```text
apps/web/src/pantalla-recepcion/
├── PantallaRecepcion.tsx
├── FormularioOrden.tsx            # panel de resultado tras el 201   ← cambia
├── ListaAutorizaciones.tsx        # lista paginada del día           ← cambia (opcional)
└── useRegistrarAutorizacion.ts
```

**Reglas que ya fija la especificación y que no puedes romper:**

- Requirement 6.7: la pantalla muestra el copago **tal como lo devuelve la API, sin redondearlo**.
- Requirement 13.4: un `201 AUTORIZADA` indica que el servicio se presta y el **valor exacto a cobrar**.
- Accesibilidad (Requirement 14): el estado se comunica con texto, no solo con color; los mensajes del resultado van en una región `aria-live` (`RegionAnuncios`).

**Qué cambiaría:**

1. `FormularioOrden.tsx`, panel de resultado del `201 AUTORIZADA`:
   - Si `copago > 0`: «Cobrar $X».
   - Si `copago === 0` **y** la API informa `motivo_copago === 'PROGRAMA_CRONICOS'` (opción A de la sección anterior): «**Copago $0 – programa de crónicos**. El servicio se presta.»
   - Si `copago === 0` sin motivo: «Copago $0. El servicio se presta.» (cubre el caso del tope anual agotado).
2. `ListaAutorizaciones.tsx`: solo si adoptas la opción B (campo persistido) se mostraría el motivo en cada fila. Con la opción A, la lista sigue mostrando `copago` y `estado` sin cambios.
3. Pruebas de componente (tarea 9.7): agrega un caso «201 AUTORIZADA con copago 0 y motivo de crónicos» junto a los casos existentes, y verifica que `RECEPCION_IPS` no vea el motivo si decides ocultarlo.

Ejemplo ilustrativo del texto (no aplicado):

```tsx
function mensajeCopago(r: { copago: number; motivo_copago?: 'PROGRAMA_CRONICOS' }) {
  if (r.copago > 0) return `Cobrar ${formatoPesos(r.copago)}`;      // sin redondear
  return r.motivo_copago === 'PROGRAMA_CRONICOS'
    ? 'Copago $0 – programa de crónicos'
    : 'Copago $0';
}
```

---

## 8. Paso 7: checklist de verificación

Marca cada punto antes de abrir el pull request:

- [ ] `schema.prisma` tiene `programaCronicos Boolean @default(false) @map("programa_cronicos")`.
- [ ] Existe una carpeta nueva en `prisma/migrations/` con el `ALTER TABLE` y su nombre se ordena después de `20261101000000_init`.
- [ ] Ejecutaste `npm run prisma:generate`.
- [ ] `seed.ts` marca AF-1003 como `true` y los demás como `false`; el seed se puede ejecutar dos veces sin error.
- [ ] `AfiliadoVigente` y `buscarVigentePorDocumento()` devuelven `programaCronicos`.
- [ ] `liquidar()` aplica la regla antes de los topes y sin `return` temprano.
- [ ] `AutorizacionesService.registrar()` pasa `programaCronicos: afiliado.programaCronicos`.
- [ ] Un afiliado **no** crónico sigue pagando 20 % en laboratorio y 30 % en imágenes.
- [ ] Un crónico paga normalmente en imágenes (incluidos tope por evento y tope anual).
- [ ] Un crónico con diagnóstico que coincide con su preexistencia sigue en `EN_AUDITORIA` con copago 0.
- [ ] Las pruebas existentes de Property 7 y 8 pasan sin modificarlas.
- [ ] Hay pruebas nuevas unitarias, de propiedad e integración (paso 4).
- [ ] Swagger documenta el nuevo comportamiento; `DECISIONES.md` registra la decisión del paso 5.
- [ ] `npm run lint` y `npm run build` pasan.

### Comandos

Los scripts salen de `package.json`. Todos son terminables (no se quedan en modo `watch`).

Desde la raíz del repositorio:

```powershell
npm run lint                      # eslint en todos los workspaces
npm run build                     # compila (nest build)
npm test                          # jest en todos los workspaces (ejecuta también las propiedades)
```

Desde `apps/api` (más rápido mientras desarrollas):

```powershell
npm run prisma:generate           # regenera el cliente tras cambiar schema.prisma
npm run prisma:migrate            # prisma migrate deploy: aplica migraciones pendientes
npm run prisma:seed               # ejecuta prisma/seed.ts
npx jest src/afiliados            # prueba unitaria del servicio de afiliados
npx jest test/property/copago-base test/property/copago-final   # Property 7 y 8
npm test                          # toda la suite
```

Integración (necesita PostgreSQL; si no defines `DATABASE_URL_TEST` se omite sin error). Estos comandos están copiados de la cabecera de `escenarios-s1-s7.integration.test.ts`:

```powershell
docker run -d --name vitalia-pg-integ -p 5443:5432 -e POSTGRES_PASSWORD=x -e POSTGRES_DB=vitalia_test_int postgres:16-alpine
# en apps/api:
$env:DATABASE_URL = "postgresql://postgres:x@localhost:5443/vitalia_test_int"
npx prisma migrate deploy
$env:DATABASE_URL_TEST = "postgresql://postgres:x@localhost:5443/vitalia_test_int"
npx jest test/integration
```

La prueba de integración hace `TRUNCATE` y vuelve a cargar el seed: **no la apuntes a una base con datos que quieras conservar**. Por eso exige que el nombre de la base contenga `test`.

---

## 9. Errores comunes

1. **Olvidar la migración.** La columna existe en tu base local (por `db push`) pero no en Docker ni en CI. Síntoma: `The column afiliados.programa_cronicos does not exist`. Siempre ejecuta `prisma migrate dev` (o crea el SQL a mano) y haz commit de la carpeta de la migración.
2. **Olvidar `prisma generate`.** TypeScript dirá que `programaCronicos` no existe en el tipo `Afiliado`.
3. **Pisar el tope (o el disponible).** Si haces un `return` temprano con `{ copagoBase: 0, disponibleAnual: 0, copagoFinal: 0 }`, devuelves un `disponibleAnual` falso. Calcula `disponibleAnual` siempre con la fórmula original y deja que `Math.min` dé 0. El copago nunca debe superar el disponible anual (Requirement 6.4).
4. **Poner la regla después del tope, o redondear después.** El orden del diseño es: copago base (con redondeo) → `min(base, evento, disponible)`. No redondees el resultado final (Requirement 6.4).
5. **Decimales y redondeo.** No escribas `tarifa * 0.2`. El código usa `tarifa * 20` y `redondearCentena()` con enteros para evitar errores de punto flotante (Requirement 6.6). En una regla de exoneración el 0 es un entero y no hay problema, pero si añades porcentajes parciales (p. ej. «crónicos pagan 10 %») usa el mismo patrón.
6. **`Date` en UTC.** Las columnas `@db.Date` llegan como medianoche UTC (`diaDeColumnaDate` usa `toISOString().slice(0, 10)`), y los límites del año de vigencia son en `America/Bogota`. En seeds y pruebas escribe fechas con `T00:00:00Z` (columnas `date`) o con `-05:00` (instantes), y no compares fechas con `new Date()` ni con `getFullYear()`. Usa `fecha-colombia.util.ts`.
7. **Cambiar el acumulado por error.** No agregues filtros al SQL de `sumarAutorizadasEnVigencia`. La exoneración se refleja guardando `copago = 0`; el `SUM` ya hace lo correcto.
8. **Confundir preexistencia con programa de crónicos.** E11 en `preexistenciasCie10` no implica `programaCronicos = true`, y a la inversa. Son datos independientes.
9. **Romper S1 a S7 con tu caso nuevo.** Una orden extra para AF-1003 dentro de la secuencia cambia `total` y `copagos_autorizados` del listado. Usa un afiliado nuevo creado en la prueba.
10. **Inferir el motivo en el cliente.** `copago === 0` también ocurre con el tope anual agotado. Usa un campo explícito de la API.
11. **Exponer salud a quien no debe.** Un campo que revele «programa de crónicos» a `RECEPCION_IPS` puede violar Requirement 11. Pregunta antes.
12. **Cambiar el nombre o sentido de una propiedad existente.** Extiende, no reescribas, las pruebas de Property 7 y 8.

---

## 10. Resumen de archivos que tocarías

| # | Archivo | Cambio |
|---|---|---|
| 1 | `apps/api/prisma/schema.prisma` | Campo `programaCronicos` |
| 2 | `apps/api/prisma/migrations/<nueva>/migration.sql` | `ALTER TABLE ... ADD COLUMN` |
| 3 | `apps/api/prisma/seed.ts` | Flag en los 5 afiliados (AF-1003 `true`) |
| 4 | `apps/api/src/afiliados/afiliados.service.ts` | Interfaz y retorno |
| 5 | `apps/api/src/autorizaciones/liquidacion.service.ts` | Regla `aplicaExoneracionCronicos` y uso en `liquidar()` |
| 6 | `apps/api/src/autorizaciones/autorizaciones.service.ts` | Pasar el flag a `liquidar()` |
| 7 | `apps/api/src/autorizaciones/autorizaciones.controller.ts` | Documentación Swagger (y `motivo_copago` si adoptas la opción A) |
| 8 | `apps/api/src/afiliados/afiliados.service.test.ts` | Ajustar la prueba |
| 9 | `apps/api/test/property/copago-base.property.test.ts`, `copago-final.property.test.ts` | Propiedades nuevas |
| 10 | `apps/api/test/integration/escenarios-s1-s7.integration.test.ts` | Caso nuevo con afiliado propio |
| 11 | `apps/web/src/pantalla-recepcion/FormularioOrden.tsx` (cuando exista) | Mensaje «Copago $0 – programa de crónicos» |
| 12 | `DECISIONES.md` | Registrar decisiones (opción A/B/C, privacidad) |
