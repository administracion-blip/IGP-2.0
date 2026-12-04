# Albaranes de proveedor — plan del checkpoint D

Propuesta de vínculo albarán ↔ pedido, duplicados y pantalla del albarán. Backend solo en `api/`, frontend solo en `app/`; comparten el contrato de la sección 3.

Decisiones tomadas:

1. **El pedido elegido en el buscador de Ágora se guarda en la copia** (`Igp_PedidosProveedorAgora`) con `copiadoPor: 'busqueda'`.
2. **Propuesta automática solo con umbral:** mejor ≥ 0,60 y (mejor − segundo ≥ 0,15 o único candidato). Por debajo, el albarán queda en `para_revisar` con la lista para elegir.
3. **Se puede cambiar el vínculo desde `listo_confirmar`**, y vuelve a `para_revisar`.
4. **Pantalla propia** `/compras/albaranes-proveedor/albaran/[albaranId]`, que el checkpoint E completará con la revisión lado a lado.

Referencias en el código: `normDocProveedor` (`api/lib/facturacion/albaranesFaltantes.js`, reexportada en `api/lib/albaranes/keys.js`); `queryComprasPorMesFecha(desde, hasta, { projection })` (`api/lib/dynamo/comprasProveedor.js`); la PK `albaranes` de `Igp_Ajustes` ya está cerrada al router genérico (`api/lib/ajustes/politica.js`).

## 1. Ficheros

### Backend

**Nuevo `api/lib/albaranes/vinculo.js`** (puro)

- `tokensDescripcion(texto)`: `normalizarDescripcion` y descarta palabras de menos de 3 letras, números y unidades (KG, G, L, ML, UD, UDS, CAJA, LATA, PACK, BOT, X).
- `puntuarFecha(fechaRef, fechaPedido, diasVentana) → { s, motivo }`.
- `puntuarImporte(albaran, pedido, toleranciaEur) → { s, motivo } | null` (`null` sin importe leído).
- `puntuarProductos(lineasLeidas, lineasPedido, equivalencias) → { s, m, n, motivo } | null` (`null` sin líneas leídas por IA).
- `puntuarCandidato(ctxAlbaran, pedidoMeta, lineasPedido?, equivalencias?) → Candidato`.
- `elegirPropuesta(candidatos) → Candidato | null` (umbral y margen).
- `comprobacionAlbaran(meta) → Comprobacion[]`.

**Nuevo `api/lib/albaranes/pedidosCopia.js`**

- `leerEstadoSync()`: `GetItem` de `Igp_Ajustes` `albaranes` / `estado_sync_pedidos`.
- `esCopiaVigente(metaPedido, estadoSync)` (regla en la sección 4).
- `pedidosCandidatos({ supplierId, warehouseId, fechaRef, diasVentana })`: `Query` sobre `Proveedor-Fecha-index`; filtra por almacén, abierto y vigente.
- `getPedido(serie, numero) → { meta, lineas } | null`: `Query` por `PK PO#…`.
- `aPedidoVista(meta, lineas, estadoSync) → PedidoVista`.

**Nuevo `api/lib/albaranes/duplicados.js`**

- `duplicadoIgp(meta)`: `Query` sobre `DocProveedor-index` con `docProveedorClave(supplierId, numeroProveedor)`; excluye el propio albarán y los `descartado`.
- `duplicadoAgora(meta, { serie })`: meses de la fecha del albarán ±2 con `queryComprasPorMesFecha`, proyección `SupplierId, SupplierCif, SupplierDocumentNumber, AlbaranSerie, AlbaranNumero, AlbaranFecha, WarehouseId`. Caché en memoria de 10 min por mes con índices `supplierId#normDoc` y `cif#normDoc`. Coincide si es el mismo `SupplierId` o el mismo CIF normalizado, y el mismo `normDocProveedor(SupplierDocumentNumber)`. Excluye el propio albarán (`AlbaranSerie === config.serie && AlbaranNumero == meta.agoraNumero`).
- `comprobarDuplicado(meta) → Duplicado | null`: primero IGP, luego Ágora. Si la consulta de Ágora falla, conserva el valor anterior y lo registra.

**Nuevo `api/lib/albaranes/propuesta.js`** (orquesta y escribe)

- `calcularVinculo(meta, lineas, ctx) → { candidatos, propuesta, duplicado, avisos }`: copia de pedidos, líneas de los 5 mejores por cabecera, equivalencias con `BatchGet` de `SUPPLIER#id / DESC#norm` (si falla, sigue sin ellas).
- `proponerVinculo(albaranId, { origen })`: desde la lectura, el cambio de proveedor y «Calcular de nuevo». Escritura condicional sobre `actualizadoEn`.
- `rehacerPropuestas(albaranes, ctx) → number`: motor inyectado en `syncPedidos`; devuelve cuántas propuestas cambian.
- `aplicarVinculoManual(meta, { modo, serie, numero, dia }, usuario)`: modos `pedido`, `sin_pedido`, `auto`.
- `precargarLineasPedido(meta, pedido)`: solo si `iaUsada !== true` y el albarán no tiene líneas, o todas son precargadas y ninguna `manual`.
- `quitarLineasPrecargadas(meta)`: al cambiar de pedido o a «Sin pedido».

**Nuevo `api/lib/albaranes/busquedaAgora.js`**

- `pedidosAgoraDelDia(dia)`: `exportPurchaseOrders(dia)` con caché de 10 min por día y promesa en curso compartida.
- `permitirBusqueda(userId)`: máximo 10 consultas no cacheadas por usuario cada 10 min, en memoria.
- `filtrarBusqueda(pedidos, { warehouseId, supplierId, todos })`.

**Modificar**

- `syncPedidos.js`: exportar `guardarPedidoSuelto(po, dia)` (reutiliza la escritura de un pedido) para el buscador. Al terminar sin días con error y sin perder el cerrojo, `Put` de `albaranes / estado_sync_pedidos` con `{ sincronizadoEn, desde, hasta, ejecucion }`. `ESTADOS_VINCULO = ['para_revisar','con_diferencias','sin_pedido','listo_confirmar']`: se pasan todos al motor y el filtro de qué se repropone va dentro de `rehacerPropuestas` (los manuales también necesitan duplicado y avisos).
- `lectura.js`: tras `guardarLectura` con éxito, `await proponerVinculo(id, { origen: 'lectura' })` en `try/catch` (si falla, la lectura no falla; lo rehace la sync). Avisos nuevos `pedido_no_visto` y `pedido_cerrado`.
- `store.js`: ampliar `aResumen`, `aDetalle` y `aLinea` (sección 3); `reemplazarLineas(albaranId, condicion, lineas)` con el patrón de `guardarLectura`.
- `routes/albaranesProveedor.js`: inyectar `rehacerPropuestas` en `POST /pedidos/sync`. En `PUT /proveedor`, si `pedido.supplierId` no coincide con el nuevo proveedor, quitar el pedido (aunque sea manual) y las líneas precargadas, y después `proponerVinculo(…, { origen: 'proveedor' })`. En `PUT /lotes/:id/separacion`, borrar al releer `candidatos`, `numCandidatos`, `duplicado`, `duplicadoComprobadoEn`, `vinculoCalculadoEn`, `lineasPrecargadas` y `pedido` si no es manual. Endpoints nuevos de la sección 3.

### Frontend

- `app/lib/albaranesProveedor.ts`: tipos `PedidoRef`, `Candidato`, `Duplicado`, `Comprobacion`, `PedidoVista`, `PedidoBusqueda` y ampliación de `AlbaranResumen`, detalle y línea; `cargarAlbaran`, `guardarVinculo`, `recalcularVinculo`, `buscarPedidosAgora` (`timeoutMs: 130000`); `textoPedido(serie, numero)` → `MIA-57`, `textoDuplicado(d)`.
- `app/(app)/compras/albaranes-proveedor/_layout.tsx`: añadir `albaran/[albaranId]`.
- **Nuevo** `albaran/[albaranId].tsx`: horizontal/escritorio, páginas a la izquierda y datos a la derecha; vertical, apilado con visor plegable. Bloques «Datos leídos» con su comprobación, banner rojo de duplicado, «Pedido». Hueco para «Líneas» (las del albarán en solo lectura; el E las hace editables).
- **Nuevo** `app/components/albaranes/VinculoPedido.tsx`: pedido actual, candidatos con porcentaje y motivos en `AyudaDesplegable tipo="info"`, «Elegir», «Sin pedido», «Calcular de nuevo», «Buscar otro pedido».
- **Nuevo** `app/components/albaranes/BuscarPedidoAgoraModal.tsx`: `InputFecha` compacto, interruptor «Todos los proveedores», lista y «Vincular»; confirmaciones con `useConfirmar`.
- **Nuevo** `app/components/albaranes/ComprobacionAlbaran.tsx`: datos leídos con icono ok/ámbar/rojo por campo y el aviso de duplicado.
- `index.tsx` (bandeja): columna «Pedido» (`MIA-57 · 86 %`, «Sin pedido», «3 candidatos» o «—») e icono rojo si hay duplicado. Las filas ya leídas abren la ruta del albarán; las que están en curso siguen abriendo el lote.
- `lote/[loteId].tsx`: botón «Abrir albarán» en el panel del albarán.
- Se reutiliza `SelectorProveedorAlbaran` en la pantalla nueva.

## 2. Puntuación

Entradas:

- `fechaRef` = `fechaProveedor`, o `fechaAlbaran` si falta (motivo «Sin fecha impresa»).
- `A` = `totalesLeidos.base`; si falta, suma de `importeLeido`; si falta, `totalesLeidos.total` marcado «con IVA».
- `P` = `importe` del META del pedido; en la segunda fase también `Ppend` = Σ (`ordered` − `delivered`) × `price`.
- Las líneas leídas solo cuentan si tienen `descripcionLeida` y no son precargadas.

**Fecha** (Δ = `fechaRef` − `fecha` del pedido, en días): 0 ≤ Δ ≤ 2 → `s = 1`; Δ > 2 → `s = max(0, 1 − (Δ−2)/(diasVentana−2))`; Δ < 0 → `s = max(0, 1 + Δ/3)`.

**Importe:** `sim(x, y) = 1` si `|x−y| ≤ toleranciaCuadraEur`; si no, `max(0, 1 − (|x−y|/max(x,y))/0.5)`. `s = max(sim(A, P), sim(A, Ppend))`; si `A` es con IVA, `s = max(sim(A, P·1.10), sim(A, P·1.21), sim(A, P))`. Sin `A` no cuenta.

**Productos:** emparejamiento voraz uno a uno entre líneas leídas y líneas del pedido con pendiente (todas si `Delivered`). Pareja válida si hay equivalencia con el mismo `productId` o `|Tl ∩ Tp| / |Tp| ≥ 0.6` (Tp = palabras de `productName`). `s = 2m / (nLeidas + nPedido)`. Con 0 líneas leídas o `iaUsada !== true` no cuenta.

**Fórmula:** `puntuacion = Σ wᵢ·sᵢ / Σ wᵢ` sobre los componentes que cuentan; pesos fecha 0,35, productos 0,40, importe 0,25. Fase 1 con fecha e importe para todos; fase 2 con las líneas de los 5 mejores. Máximo 5 candidatos guardados, ordenados. Pedido en `Draft`: × 0,95 y motivo «Pedido en borrador».

**Umbral:** mejor ≥ 0,60 y (mejor − segundo ≥ 0,15 o único). Si solo cuenta la fecha, además debe ser único.

**Motivos** (se guardan con el candidato): «Mismo proveedor y almacén»; «Pedido del 25/11, 2 días antes del albarán» / «Pedido 1 día posterior al albarán»; «184,20 € pedidos frente a 180,10 € leídos (−2 %)» / «Sin importe leído»; «7 de 9 productos en común (2 por equivalencia)» / «Sin líneas leídas: no se comparan productos»; «Servido parcialmente»; «Pedido en borrador»; «Encontrado buscando en Ágora».

## 3. Contrato HTTP

Bajo `/api/albaranes-proveedor`. Permiso, después `permiteAlmacen(req, meta.warehouseId)` con el almacén real del albarán (403 `MENSAJE_SIN_ACCESO_LOCAL`); errores `{ error }`.

```text
PedidoRef    { serie, numero, fecha, origen, supplierId, puntuacion, manual, elegidoEn }
Candidato    { serie, numero, fecha, status, origen, importe, numLineas, puntuacion, porcentaje,
               desglose: { fecha, productos, importe }   (cada uno null si no cuenta),
               motivos: string[] }
Duplicado    { en: 'igp'|'agora', referencia, albaranId|null, estado|null, serie|null, numero|null,
               fecha|null, warehouseId|null, comprobadoEn }
Comprobacion { clave: 'proveedor'|'numero'|'fecha'|'totales'|'duplicado', estado: 'ok'|'aviso'|'error', texto }
PedidoVista  { serie, numero, fecha, status, origen, supplierId, supplierName, warehouseId, warehouseName,
               importe, numLineas, pendiente, sincronizadoEn, vigente,
               lineas: [{ lineIndex, productId, productName, purchaseUnitId, purchaseUnitName,
                          orderedQuantity, deliveredQuantity, pendienteQuantity, price }] }
PedidoBusqueda { serie, numero, fecha, status, supplierId, supplierName, warehouseId,
                 numLineas, importe, pendiente, enCopia }
```

- `AlbaranResumen` añade `pedido: PedidoRef | null`, `sinPedido: boolean`, `numCandidatos: number`, `duplicado: Duplicado | null`.
- Detalle del albarán añade `candidatos: Candidato[]`, `vinculoCalculadoEn: string | null`, `lineasPrecargadas: string | null` (`"MIA#57"`), `comprobacion: Comprobacion[]`.
- Línea añade `productId`, `productName`, `purchaseUnitId`, `purchaseUnitName`, `pedidoLineIndex` (pueden ser `null`) y `precargada: boolean`.

| Endpoint | Permiso | Entrada | Respuesta |
|---|---|---|---|
| `GET /albaranes/:albaranId` (se amplía) | `albaranes.ver` | — | `{ albaran, lineas, paginas, lote, pedidoVinculado: PedidoVista \| null }` |
| `PUT /albaranes/:albaranId/vinculo` | `albaranes.subir` | `{ version, modo: 'pedido', serie, numero, dia? }` · `{ version, modo: 'sin_pedido' }` · `{ version, modo: 'auto' }` | 200 con el cuerpo del `GET`. 409 si `version ≠ actualizadoEn` o el estado no lo permite. 400 si el pedido no existe, es de otro almacén o de otro proveedor («Cambia antes el proveedor del albarán»). |
| `POST /albaranes/:albaranId/vinculo/recalcular` | `albaranes.subir` | `{}` | 200 con el cuerpo del `GET`. Rehace candidatos y duplicado; respeta la elección manual. |
| `GET /albaranes/:albaranId/pedidos-agora?dia=YYYY-MM-DD&todos=0\|1` | `albaranes.subir` | `dia` entre hoy−365 y hoy+7 (si no, 400). Con `todos=1` o sin proveedor, no filtra por proveedor; siempre por el almacén del albarán. | `{ dia, filtradoPorProveedor, pedidos: PedidoBusqueda[] }`. 429 «Demasiadas búsquedas en Ágora; espera unos minutos». 502 si Ágora falla. |

`version` es el `actualizadoEn` del albarán. En `modo: 'pedido'` se busca primero en la copia; si no está y llega `dia`, en `pedidosAgoraDelDia(dia)`, y se guarda con `guardarPedidoSuelto`.

## 4. Atributos (para `tablas.md`)

Albarán META:

- `pedido` (M): `{ serie, numero, fecha, origen, supplierId, puntuacion|null, manual, elegidoPor?, elegidoEn? }`.
- `candidatos` (L): lista de `Candidato` (máx. 5). `numCandidatos` (N).
- `sinPedido` (BOOL): solo `true` si lo elige el usuario.
- `vinculoCalculadoEn` (S). `duplicado` (M, forma `Duplicado`; `REMOVE` si ya no hay coincidencia). `duplicadoComprobadoEn` (S).
- `lineasPrecargadas` (S, `MIA#57`).
- Avisos nuevos: `pedido_no_visto` (el pedido vinculado no se ve en la última sync completa) y `pedido_cerrado` (el pedido pasó a `Delivered`).

Línea: `precargada` (BOOL); se rellenan `productId`, `productName`, `purchaseUnitId`, `purchaseUnitName`, `cantidad` (lo pendiente), `precio` (`price`), `vatId`, `vatRate`, `surchargeRate`, `pedidoLineIndex`. `ratioBase`, `bloqueada` y `diferencia` los pone el E.

Pedido META: `copiadoPor` (S, `sync` | `busqueda`), opcional.

`Igp_Ajustes` `albaranes` / `estado_sync_pedidos`: `{ sincronizadoEn, desde, hasta, ejecucion }`. Clave cerrada; solo tras una sync sin días con error.

**Vigencia de la copia:** un META de pedido no es vigente si su `fecha` está entre `desde` y `hasta` y su `sincronizadoEn` es anterior al de esa última sync completa. Fuera del rango, vigente. Sin sync completa, todos vigentes.

**Pedido abierto:** `pendiente === true`, `status !== 'Delivered'` y vigente.

**Ventana de candidatos:** mismo proveedor y almacén, `gsi_fecha` entre `fechaRef − diasVentana` y `fechaRef + 3` (con `~` al final del límite superior).

## 5. Estados

Todas las transiciones son condicionales sobre estado visto y `actualizadoEn`. Si falla la condición, no se hace nada. Nunca se toca un albarán en `leyendo`, `pendiente_separacion`, `error_lectura`, `enviando`, `creado_en_agora` ni `descartado`.

| De | A | Cuándo |
|---|---|---|
| `para_revisar` / `sin_pedido` automático | `para_revisar` + `pedido{manual:false}` | Al proponer (lectura, sync, cambio de proveedor, «Calcular de nuevo») si supera el umbral. Precarga líneas si toca. |
| `para_revisar` | `sin_pedido` | Hay proveedor y 0 candidatos. |
| `para_revisar` | `para_revisar` sin pedido | Hay candidatos pero ninguno supera el umbral. |
| cualquiera | sin cambio | Sin `supplierId`: solo `candidatos: []`. |
| `con_diferencias` automático | `para_revisar` | La sync encuentra un pedido mejor y distinto. Con el mismo, solo se actualizan candidatos. |
| `para_revisar`, `con_diferencias`, `sin_pedido`, `listo_confirmar` | `para_revisar` + `pedido{manual:true}` | `PUT /vinculo` `modo: 'pedido'`. |
| los mismos | `sin_pedido` + `sinPedido: true` | `PUT /vinculo` `modo: 'sin_pedido'`. Quita pedido y líneas precargadas. |
| los mismos | lo que resulte de proponer | `PUT /vinculo` `modo: 'auto'`: borra `pedido.manual` y `sinPedido` y propone. |

- `rehacerPropuestas` no cambia el pedido si `pedido.manual`, `sinPedido` o `revisadoPor` (lo pondrá el E); sí recalcula `duplicado` y los avisos `pedido_no_visto` / `pedido_cerrado`.
- `listo_confirmar` solo recibe duplicado y avisos, salvo cambio manual.
- `con_diferencias` lo calcula el E al comparar líneas; el D no lo pone nunca.
- El duplicado se recalcula al leer, al cambiar el proveedor, en «Calcular de nuevo», en cada sync (estados de `ESTADOS_VINCULO`) y cuando el E cambie el número o la fecha. El F lo comprueba además en directo con `exportIncomingDeliveryNotes` justo antes de confirmar.

## 6. Tests

- `albaranesVinculo.test.mjs` (puro): tramos de fecha (incluido pedido posterior), importe con tolerancia y con IVA, productos por texto y por equivalencia, exclusión de precargadas, renormalización con 0 líneas y solo fecha, umbral y margen, textos de motivos.
- `albaranesDuplicados.test.mjs`: `A-2026/01234` = `A202601234`; el propio albarán no cuenta (IGP y su MIAAL en Ágora); `descartado` no cuenta; ±2 meses con un falso de `queryComprasPorMesFecha`; caché por mes.
- `albaranesPropuesta.test.mjs` (DynamoDB en memoria): lectura con pedido propuesto; sin candidatos → `sin_pedido`; sin proveedor no cambia el estado; META no vigente ignorado; precarga con `iaUsada: false` y sin líneas, y su sustitución al cambiar de pedido; la sync no pisa la elección manual ni `revisadoPor`; no se toca `enviando`, `creado_en_agora` ni `descartado`; transición que pierde no escribe.
- `albaranesRutas.test.mjs` (ampliar): 403 sin `albaranes.subir` y con almacén ajeno; 409 por versión; 400 por pedido de otro almacén o proveedor; 400 `dia` inválido; 429 al pasar el límite; el `GET` devuelve `pedidoVinculado`; elegir en el buscador guarda el pedido en la copia.
- `albaranesSyncPedidos.test.mjs` (ajustar): `estado_sync_pedidos` solo sin días con error; el motor recibe `ESTADOS_VINCULO`; la ruta inyecta `rehacerPropuestas`.

## 7. Riesgos

- El duplicado en Ágora solo ve lo sincronizado en `Igp_ComprasAProveedor`; lo compensa la comprobación en directo del F. Leer ±2 meses puede ser pesado; lo absorbe la caché por mes.
- Pedidos en borrador (P3 sin confirmar): se proponen con penalización y motivo visible.
- Un pedido servido por varios albaranes: no se excluyen los ya vinculados (no hay índice); se mitiga puntuando sobre lo pendiente.
- Duplicado entre dos albaranes de IGP: se bloquean mutuamente; al descartar uno, el otro sigue marcado hasta la siguiente sync o «Calcular de nuevo». E/F deben recalcular al descartar.
- Descripciones muy distintas de `productName`: productos puntúan bajo hasta que haya equivalencias (E).
- Búsqueda en Ágora lenta (hasta 120 s con reintentos): `timeoutMs` alto en el front y carga solo en el modal.
