# Albaranes de proveedor — tablas e índices (checkpoint A2)

Guía para crear a mano, en la consola de AWS, lo que necesita el módulo. El código no crea, cambia ni borra tablas. Comprobado el 29/11/2026 en la región `eu-west-3`, solo con lecturas (`DescribeTable`, `Query`, `GetItem` y dos exportaciones de Ágora).

## Resumen: qué tienes que crear

En este orden:

1. Tabla `Igp_AlbaranesProveedor` con sus 3 GSI (sección 2).
2. Tabla `Igp_PedidosProveedorAgora` con su GSI (sección 3).
3. Tabla `Igp_EquivalenciasProveedor`, sin GSI (sección 4).
4. En `Igp_Ajustes`: **nada obligatorio**. Los ítems se crean solos la primera vez que se usan (sección 5). Si quieres fijar ya los valores de configuración, crea a mano `albaranes_config` / `GLOBAL` (5.2).
5. `Cif-index` de `igp_Empresas`: **no hay que crear nada**, ya existe y está activo (sección 6). Opcionalmente, ejecuta el backfill en simulación para confirmar que no falta ningún `gsi_cif`.

Ninguna de las tres tablas nuevas existe hoy (`DescribeTable` devuelve `ResourceNotFoundException`).

---

## 1. Convenciones comunes

- **Modo de capacidad: bajo demanda (`PAY_PER_REQUEST`).** Es el que tienen todas las tablas de IGP comprobadas: `igp_Empresas`, `Igp_Ajustes`, `Igp_MiaInformes`, `Igp_ComprasAProveedor`, `Igp_VentasHora`, `Igp_Inventarios` e `Igp_AgoraProducts`. En la consola: *Table settings → Customize settings → Read/write capacity settings → On-demand*. Los GSI heredan el modo.
- Todas las claves son de tipo **S (cadena)**. Los números de Ágora (`SupplierId`, `WarehouseId`, `Number`) se guardan como cadena en las claves para no mezclar tipos.
- **Atributos de índice con prefijo `gsi_`**, como `gsi_cif`, `gsi_mes` o `gsi_fecha` en las tablas actuales. Así los rellenan los mismos helpers de `api/lib/clavesIndice.js` (`partirClavesGsi`), que nunca escriben un valor vacío (DynamoDB rechaza el ítem entero si una clave de índice vale `''`). Por eso los nombres de los atributos de los GSI cambian respecto a la especificación (`gsiDocProveedor` → `gsi_doc_proveedor`, etc.). **Los nombres de los índices y las claves PK/SK de las tablas no cambian.**
- **Índices dispersos:** un ítem solo entra en un GSI si tiene sus atributos. Cada atributo `gsi_*` se escribe únicamente en los ítems que se indican; en los demás no existe.
- Fechas: días como `YYYY-MM-DD` e instantes como ISO UTC (`2026-11-29T18:05:12.345Z`), igual que el resto de IGP.
- Almacén en IGP: `formatId6` del id de Ágora (`1` → `000001`), como `normalizeWarehouseId` de `api/lib/mia/keys.js`.
- Variables de entorno: el código las lee en `api/lib/db.js` con estos valores por defecto. No hace falta añadirlas al `.env` si usas los nombres por defecto.

| Tabla | Variable | Valor por defecto |
|---|---|---|
| `Igp_AlbaranesProveedor` | `DDB_ALBARANES_PROVEEDOR` | `Igp_AlbaranesProveedor` |
| `Igp_PedidosProveedorAgora` | `DDB_PEDIDOS_PROVEEDOR_AGORA` | `Igp_PedidosProveedorAgora` |
| `Igp_EquivalenciasProveedor` | `DDB_EQUIVALENCIAS_PROVEEDOR` | `Igp_EquivalenciasProveedor` |
| `Igp_Ajustes` (ya existe) | `DDB_AJUSTES` | `Igp_Ajustes` |

Quién escribe cada atributo, en las tablas de abajo:

- **subida**: `POST` de subida del lote (checkpoint C).
- **lectura**: lectura en segundo plano del lote (C).
- **vínculo**: propuesta de pedido, al leer y en cada sincronización (D).
- **revisión**: cambios del usuario en la pantalla de revisión (E).
- **confirmación**: envío a Ágora (F).
- **sync**: sincronización «Pedidos a proveedor» (B).

---

## 2. `Igp_AlbaranesProveedor`

Bandeja de antes de Ágora: lotes subidos, albaranes separados, líneas leídas y revisadas, incidencias y avisos de precio. **No sustituye a `Igp_ComprasAProveedor`**, que sigue siendo la copia de lo que ya está en Ágora.

### 2.1 Crear la tabla

| Campo de la consola | Valor |
|---|---|
| Table name | `Igp_AlbaranesProveedor` |
| Partition key | `PK` — String |
| Sort key | `SK` — String |
| Capacity | On-demand |

### 2.2 Índices (pestaña *Indexes → Create index*)

| Índice | Partition key | Sort key | Proyección | Ítems que entran |
|---|---|---|---|---|
| `WarehouseId-CreadoEn-index` | `gsi_almacen` (S) | `gsi_creado_en` (S) | **ALL** | Solo albarán META |
| `DocProveedor-index` | `gsi_doc_proveedor` (S) | — | **INCLUDE**: `estado`, `warehouseId`, `fechaProveedor`, `agoraSerie`, `agoraNumero` | Solo albarán META con proveedor y nº resueltos |
| `Proveedor-Fecha-index` | `gsi_proveedor` (S) | `gsi_fecha` (S) | **ALL** | Solo `INC#` y `PRECIO#` |

Por qué esas proyecciones:

- **`WarehouseId-CreadoEn-index`, ALL.** Es la bandeja: cada fila pinta estado, proveedor, número, fechas, importe, pedido vinculado y avisos, que salen del META. Con ALL la bandeja es una sola `Query` paginada, sin un `GetItem` por fila. El volumen es bajo (decenas de albaranes al día) y el META es pequeño, así que el coste de duplicarlo es despreciable. Con INCLUDE, cada campo nuevo de la bandeja obligaría a recrear el índice.
- **`DocProveedor-index`, INCLUDE.** Solo responde «¿este nº de este proveedor ya está en IGP?». Lo normal es 0 o 1 resultado. Con esos cinco campos el aviso de duplicado puede decir en qué estado está y, si ya se envió, con qué número MIAAL, sin leer el META completo.
- **`Proveedor-Fecha-index`, ALL.** La lista de incidencias y avisos de precio por proveedor y fechas (checkpoint F) muestra el ítem entero, que es pequeño.

Por qué cambian los atributos del primer índice: la especificación decía `WarehouseId` y `CreadoEn`. El lote también tiene almacén y fecha de creación, y con esos nombres entraría en la bandeja. Con `gsi_almacen` y `gsi_creado_en`, que solo se escriben en el albarán META, el índice queda disperso de verdad. `warehouseId` y `creadoEn` siguen existiendo como datos normales.

`gsi_proveedor` lleva el tipo delante (`INC#<SupplierId>` o `PRECIO#<SupplierId>`). Así se consultan las incidencias o los avisos de un proveedor con la clave, sin filtrar después.

### 2.3 Lote — `PK LOTE#<loteId>`, `SK META`

| Atributo | Tipo | Oblig. | Escribe | Ejemplo |
|---|---|---|---|---|
| `PK` | S | sí | subida | `LOTE#3f2a9c1e-…` |
| `SK` | S | sí | subida | `META` |
| `tipo` | S | sí | subida | `LOTE` |
| `loteId` | S | sí | subida | `3f2a9c1e-…` (UUID) |
| `warehouseId` | S | sí | subida | `000001` |
| `creadoPor` | S | sí | subida | `id_usuario` de quien sube |
| `creadoPorNombre` | S | no | subida | `Ana López` |
| `creadoEn` | S | sí | subida | `2026-11-29T18:05:12.345Z` |
| `actualizadoEn` | S | sí | todos | `2026-11-29T18:06:40.002Z` |
| `estado` | S | sí | subida, lectura | `subido` → `separando` → `separado` / `error` |
| `archivos` | L | sí | subida, lectura | `[{ "clave": "albaranes/lotes/3f2a…/01.pdf", "nombre": "escaneo.pdf", "tipo": "application/pdf", "bytes": 812345, "paginas": 6 }]` |
| `numPaginas` | N | sí | subida | `6` |
| `numAlbaranes` | N | sí | subida, lectura, revisión | `3` |
| `numLeidos` | N | sí | lectura | `2` |
| `numError` | N | sí | lectura | `0` |
| `separacion` | L | no | subida, lectura, revisión | `[{ "albaranId": "…", "paginas": [ { "archivo": 0, "pagina": 1 }, { "archivo": 0, "pagina": 2 } ] }]` |
| `paginasLeidas` | L | no | lectura | `[{ "archivo": 0, "pagina": 1, "cif": "B18123456", "numero": "4410", "fecha": "2026-11-12", "ocr": false }]` (lo que vio la separación en cada página; alimenta `PaginaVista`) |
| `separandoDesde` | S | no | lectura | instante; dueño de la separación en curso, se renueva en cada página y se borra al terminar |
| `motivoError` | S | no | lectura | `El PDF está protegido` |

Ningún atributo `gsi_*`.

Quién escribe los contadores y la separación (checkpoint C2):

- `numPaginas`: la subida (suma de páginas de los archivos); no cambia.
- Cada archivo separado se confirma en una sola transacción: alta de los
  albaranes 2…n, marcador a `leyendo` y `separacion` del lote (condicionada a
  `separandoDesde`). Un lote cortado en `subido`/`separando` lo relanza la
  sync a los 10 min: revisa los lotes de todos los albaranes en
  `pendiente_separacion`, `leyendo` o `error_lectura` de la ventana.
- `separacion` y `numAlbaranes`: la subida (un albarán marcador por archivo),
  la separación en segundo plano (parte cada archivo en sus albaranes) y la
  revisión (`PUT /lotes/:loteId/separacion`).
- `numLeidos` / `numError`: se recuentan con los albaranes de la separación
  tras cada lectura, error o reintento. No tocan `actualizadoEn`.
- `actualizadoEn` es la `version` del lote para `PUT …/separacion`: la cambian
  la separación en segundo plano y la propia revisión, no las lecturas.

### 2.4 Albarán — `PK ALB#<albaranId>`, `SK META`

| Atributo | Tipo | Oblig. | Escribe | Ejemplo |
|---|---|---|---|---|
| `PK` | S | sí | subida | `ALB#8d41b7a0-…` |
| `SK` | S | sí | subida | `META` |
| `tipo` | S | sí | subida | `ALBARAN` |
| `albaranId` | S | sí | subida | `8d41b7a0-…` (UUID) |
| `loteId` | S | sí | subida | `3f2a9c1e-…` |
| `warehouseId` | S | sí | subida | `000001` |
| `estado` | S | sí | todos | `pendiente_separacion`, `leyendo`, `para_revisar`, `con_diferencias`, `sin_pedido`, `error_lectura`, `listo_confirmar`, `enviando`, `creado_en_agora`, `descartado` |
| `estadoAnterior` | S | no | confirmación | estado al que vuelve si Ágora rechaza |
| `motivoError` | S | no | lectura | `No se ha podido leer la página 2` |
| `faseError` | S | no | lectura | `separacion` / `lectura`: en qué paso falló un `error_lectura` (reintentar `separacion` vuelve a separar el archivo) |
| `leyendoDesde` | S | no | lectura | instante; marca de transición condicional |
| `intentos` | N | no | lectura (reintentos) | `2`. Cada reintento automático desde `error_lectura` suma 1; con 3 la sync deja de reintentarlo. Retomar un `leyendo` o `pendiente_separacion` atascado no suma ni tiene tope. Tampoco reintenta sola un `motivoError` permanente (HEIC). El reintento manual no tiene tope y lo pone a 0. Se borra al terminar bien una lectura o al cambiar las páginas en la revisión. |
| `enviandoDesde` | S | no | confirmación | instante; «Comprobar en Ágora» a los 10 min |
| `paginas` | L | sí | subida, revisión | `[{ "archivo": 0, "pagina": 1 }, { "archivo": 0, "pagina": 2 }]` |
| `cifLeido` | S | no | lectura | `B18123456` (normalizado con `normalizeCif`) |
| `proveedorNombreLeido` | S | no | lectura | `Distribuciones Sur SL` |
| `empresaId` | S | no | lectura, revisión | `id_empresa` de `igp_Empresas` |
| `supplierId` | S | no | lectura, revisión | `412` (Supplier.Id de Ágora) |
| `proveedorNombre` | S | no | lectura, revisión | `DISTRIBUCIONES SUR, S.L.` |
| `proveedorManual` | BOOL | no | revisión | `true` si se eligió a mano |
| `numeroProveedor` | S | no | lectura, revisión | `A-2026/01234` (tal cual) |
| `numeroProveedorNorm` | S | no | lectura, revisión | `A202601234` (`normDocProveedor`) |
| `fechaProveedor` | S | no | lectura, revisión | `2026-11-27` (impresa; no va a Ágora) |
| `fechaAlbaran` | S | sí | lectura, revisión | `2026-11-29` (va a Ágora como `Date`; por defecto hoy en Madrid) |
| `totalesLeidos` | M | no | lectura | `{ "base": 120.5, "iva": 25.31, "total": 145.81 }` |
| `iaUsada` | BOOL | no | lectura | `true` |
| `pedido` | M | no | vínculo, revisión | `{ "serie": "MIA", "numero": 57, "fecha": "2026-11-25", "origen": "MIA", "supplierId": "412", "puntuacion": 0.86, "manual": false, "elegidoEn": "…" }`. Con `manual: true` (elegido por el usuario) lleva `elegidoPor` (`id_usuario`) y `puntuacion` puede ser `null`; la propuesta no lo cambia. |
| `candidatos` | L | no | vínculo | `[{ "serie": "MIA", "numero": 57, "fecha": "2026-11-25", "status": "Confirmed", "origen": "MIA", "importe": 184.2, "numLineas": 9, "puntuacion": 0.86, "porcentaje": 86, "desglose": { "fecha": 1, "productos": 0.89, "importe": 0.7 }, "motivos": ["Mismo proveedor y almacén", "Pedido del 25/11, 2 días antes del albarán", "8 de 9 productos en común"] }]` (máx. 5) |
| `numCandidatos` | N | no | vínculo | `2` (los guardados en `candidatos`) |
| `sinPedido` | BOOL | no | revisión | `true` solo si el usuario eligió «Sin pedido» |
| `vinculoCalculadoEn` | S | no | vínculo | instante del último cálculo de candidatos |
| `lineasPrecargadas` | S | no | vínculo | `MIA#57`: las líneas con `precargada` vienen de ese pedido (se quitan al cambiar de pedido, a «Sin pedido» o de proveedor) |
| `avisos` | L | no | lectura, vínculo, revisión | `[{ "tipo": "fecha_separada", "nivel": "ambar", "texto": "…" }]`. El vínculo añade `pedido_no_visto` (el pedido vinculado no se ve en la última sync completa) y `pedido_cerrado` (el pedido pasó a `Delivered`). |
| `numAvisos` | N | no | lectura, vínculo, revisión | `2` |
| `numIncidencias` | N | no | revisión | `1` |
| `faltas` | L | no | revisión | `[{ "pedidoLineIndex": 1, "decisionFalta": "pendiente", "sustituye": false }]`. Líneas del pedido con pendiente que ninguna línea del albarán cubre. |
| `revisionMarca` | S | no | revisión | `<ISO>#<uuid>` solo mientras dura un guardado que no cabe en una transacción. Ponerla no cambia `actualizadoEn`. Se quita al cerrarlo. No sale en la API. |
| `duplicado` | M | no | vínculo | `{ "en": "agora", "referencia": "A-2026/01234", "albaranId": null, "estado": null, "serie": "AC", "numero": 6250, "fecha": "2026-11-20", "warehouseId": "000001", "comprobadoEn": "…" }` (con `en: "igp"` lleva `albaranId` y `estado` del otro albarán). Bloquea confirmar. Se quita (`REMOVE`) si ya no hay coincidencia. |
| `duplicadoComprobadoEn` | S | no | vínculo | instante de la última comprobación completa (IGP y Ágora) |
| `agoraSerie` | S | no | confirmación | `MIAAL` |
| `agoraNumero` | N | no | confirmación | `1` |
| `agoraFecha` | S | no | confirmación | `2026-11-29` |
| `agoraResultado` | M | no | confirmación | `{ "status": 200, "pedidoEstado": "PartialDelivery" }` |
| `pdfFinal` | S | no | confirmación | `albaranes/8d41b7a0-…/albaran.pdf` |
| `creadoEn` | S | sí | subida | `2026-11-29T18:05:12.345Z` |
| `actualizadoEn` | S | sí | todos | `2026-11-29T18:20:03.120Z` |
| `revisadoPor` | S | no | revisión | `id_usuario` |
| `confirmadoPor` | S | no | confirmación | `id_usuario` |
| `confirmadoEn` | S | no | confirmación | instante |
| **`gsi_almacen`** | S | sí | subida | `000001` → `WarehouseId-CreadoEn-index` |
| **`gsi_creado_en`** | S | sí | subida | igual que `creadoEn` → `WarehouseId-CreadoEn-index` |
| **`gsi_doc_proveedor`** | S | no | lectura, revisión | `412#A202601234` → `DocProveedor-index`. Solo cuando hay `supplierId` y `numeroProveedorNorm`. Se quita si el albarán pasa a `descartado`. |

### 2.5 Línea — `PK ALB#<albaranId>`, `SK LINEA#<índice de 3 dígitos>`

`LINEA#000`, `LINEA#001`… El índice es el orden en el albarán (0 a 999). Se leen todas con una `Query` sobre el `PK` y `begins_with(SK, 'LINEA#')`.

| Atributo | Tipo | Oblig. | Escribe | Ejemplo |
|---|---|---|---|---|
| `PK`, `SK` | S | sí | lectura, revisión | `ALB#8d41…`, `LINEA#003` |
| `indice` | N | sí | lectura, revisión | `3` |
| `descripcionLeida` | S | no | lectura | `TOMATE TRITURADO LATA 1KG` |
| `cantidadLeida` | N | no | lectura | `3` |
| `precioLeido` | N | no | lectura | `2.5` |
| `importeLeido` | N | no | lectura | `7.5` |
| `productId` | S | no | lectura, vínculo, revisión | `1721` |
| `productName` | S | no | lectura, vínculo, revisión | `Tomate triturado` |
| `purchaseUnitId` | S | no | lectura, vínculo, revisión | `33` |
| `purchaseUnitName` | S | no | lectura, vínculo, revisión | `Lata 1 kg` |
| `precargada` | BOOL | no | vínculo | `true` si la línea se precargó del pedido (sin IA y sin líneas): `cantidad` = lo pendiente, `precio` = `price`, más producto, unidad, IVA y `pedidoLineIndex` |
| `ratioBase` | N | no | lectura, revisión | `1` (`Formatos[].ratio` de esa unidad en `Igp_AgoraProducts`) |
| `cantidad` | N | sí | lectura, revisión | `3` (en `purchaseUnit`, lo que se envía) |
| `precio` | N | sí | lectura, revisión | `2.5` (por `purchaseUnit`) |
| `descuentoPct` | N | no | revisión | `0` |
| `cantidadBase` | N | no | lectura, revisión | `3` (`cantidad × ratioBase`) |
| `precioBase` | N | no | lectura, revisión | `2.5` (`precio ÷ ratioBase`) |
| `vatId`, `vatRate`, `surchargeRate` | N | no | lectura, vínculo, revisión | `4`, `0.1`, `0.014` |
| `pedidoLineIndex` | N | no | vínculo, revisión | `0` (`DeliveredOrder.LineIndex`) |
| `pedidoCantidadBase` | N | no | vínculo | `3.2` |
| `pedidoPrecioBase` | N | no | vínculo | `2` |
| `pedidoUnidadNombre` | S | no | vínculo | `Lata 3,2 kg` (va en las `Notes` de la línea si cambia el formato) |
| `diferencia` | S | no | vínculo, revisión | `ninguna`, `cantidad`, `formato`, `precio`, `no_pedido`, `sustituye`, `formato_inexistente` |
| `bloqueada` | BOOL | no | lectura, revisión | `true` si el formato no existe en Ágora o no tiene ratio |
| `manual` | BOOL | no | revisión | `true` si el usuario tocó la línea |
| `decisionFalta` | S | no | revisión | `servida` (dar por servida) o `pendiente` |
| `equivalenciaAplicada` | BOOL | no | lectura | `true` si vino de `Igp_EquivalenciasProveedor` |
| `actualizadoEn` | S | sí | todos | instante |

Ningún atributo `gsi_*`.

### 2.6 Incidencia — `PK ALB#<albaranId>`, `SK INC#<n de 3 dígitos>`

| Atributo | Tipo | Oblig. | Escribe | Ejemplo |
|---|---|---|---|---|
| `PK`, `SK` | S | sí | revisión | `ALB#8d41…`, `INC#001` |
| `tipoIncidencia` | S | sí | revisión | `no_recibido`, `cantidad_incorrecta`, `producto_defectuoso`, `precio_incorrecto`, `otro` |
| `lineaIndice` | N | no | revisión | `3` (vacío si es de todo el albarán) |
| `productId` | S | no | revisión | `1721` |
| `comentario` | S | sí | revisión | `Llegan 2 latas abolladas` |
| `estado` | S | sí | revisión | `abierta` / `cerrada` |
| `supplierId` | S | sí | revisión | `412` |
| `warehouseId` | S | sí | revisión | `000001` |
| `albaranFecha` | S | sí | revisión | `2026-11-29` |
| `creadoPor`, `creadoEn` | S | sí | revisión | `id_usuario`, instante |
| `cerradoPor`, `cerradoEn` | S | no | revisión | `id_usuario`, instante |
| **`gsi_proveedor`** | S | sí | revisión | `INC#412` → `Proveedor-Fecha-index` |
| **`gsi_fecha`** | S | sí | revisión | `2026-11-29#8d41b7a0-…#001` → `Proveedor-Fecha-index` |

`gsi_fecha` empieza por la fecha del albarán. El resto solo hace la clave única y mantiene el orden. Para filtrar por fechas: `gsi_fecha BETWEEN '2026-11-01' AND '2026-11-30~'`.

### 2.7 Aviso de precio — `PK ALB#<albaranId>`, `SK PRECIO#<productId>`

Se escribe al confirmar (checkpoint F), uno por producto con subida o bajada fuera de la tolerancia.

| Atributo | Tipo | Oblig. | Escribe | Ejemplo |
|---|---|---|---|---|
| `PK`, `SK` | S | sí | confirmación | `ALB#8d41…`, `PRECIO#1721` |
| `productId` | S | sí | confirmación | `1721` |
| `productName` | S | sí | confirmación | `Tomate triturado` |
| `precioReferenciaBase` | N | sí | confirmación | `2` (por unidad base) |
| `precioNuevoBase` | N | sí | confirmación | `2.5` |
| `variacionPct` | N | sí | confirmación | `25` |
| `referencia` | S | sí | confirmación | `pedido` o `ultima_compra` |
| `motivo` | S | sí | confirmación | `formato` (cambio de formato) o `tarifa` |
| `supplierId`, `warehouseId`, `albaranFecha` | S | sí | confirmación | `412`, `000001`, `2026-11-29` |
| `agoraSerie`, `agoraNumero` | S / N | sí | confirmación | `MIAAL`, `1` |
| `creadoEn` | S | sí | confirmación | instante |
| **`gsi_proveedor`** | S | sí | confirmación | `PRECIO#412` → `Proveedor-Fecha-index` |
| **`gsi_fecha`** | S | sí | confirmación | `2026-11-29#8d41b7a0-…#1721` → `Proveedor-Fecha-index` |

---

## 3. `Igp_PedidosProveedorAgora`

Copia de solo lectura de los pedidos a proveedor de Ágora de los últimos N días (por defecto 21), de cualquier origen (MIA o hechos a mano). La escribe solo la sincronización «Pedidos a proveedor». IGP nunca escribe en Ágora desde aquí.

### 3.1 Crear la tabla

| Campo | Valor |
|---|---|
| Table name | `Igp_PedidosProveedorAgora` |
| Partition key | `PK` — String |
| Sort key | `SK` — String |
| Capacity | On-demand |

### 3.2 Índice

| Índice | Partition key | Sort key | Proyección | Ítems que entran |
|---|---|---|---|---|
| `Proveedor-Fecha-index` | `gsi_proveedor` (S) | `gsi_fecha` (S) | **ALL** | Solo META |

ALL porque la propuesta de vínculo puntúa con los datos de cabecera (fecha, estado, importe, número de líneas) y solo después lee las líneas de los 2 o 3 mejores. El META es pequeño. Con `gsi_proveedor` y `gsi_fecha` en lugar de `SupplierId` y `Fecha`, por la misma razón que en la tabla anterior: las líneas también tienen proveedor y fecha, y no deben entrar en el índice.

### 3.3 Pedido — `PK PO#<Serie>#<Number>`, `SK META`

| Atributo | Tipo | Oblig. | Escribe | Ejemplo |
|---|---|---|---|---|
| `PK`, `SK` | S | sí | sync | `PO#MIA#57`, `META` |
| `serie` | S | sí | sync | `MIA` |
| `numero` | N | sí | sync | `57` |
| `origen` | S | sí | sync | `MIA` si la serie es la de MIA; si no, `AGORA` |
| `fecha` | S | sí | sync | `2026-11-25` (`Date` del pedido) |
| `status` | S | sí | sync | `Draft`, `Confirmed`, `PartialDelivery`, `Delivered` |
| `supplierId` | S | sí | sync | `412` |
| `supplierName` | S | no | sync | `DISTRIBUCIONES SUR, S.L.` |
| `supplierCif` | S | no | sync | `B18123456` |
| `warehouseId` | S | sí | sync | `000001` |
| `warehouseName` | S | no | sync | `Almacén General` |
| `numLineas` | N | sí | sync | `9` |
| `importe` | N | no | sync | `184.2` (suma de `OrderedQuantity × Price`) |
| `pendiente` | BOOL | sí | sync | `true` si queda algo por servir |
| `sincronizadoEn` | S | sí | sync | instante |
| `copiadoPor` | S | no | sync, buscador | `sync` o `busqueda` (copiado al elegirlo en el buscador de Ágora del albarán) |
| **`gsi_proveedor`** | S | sí | sync | `412` → `Proveedor-Fecha-index` |
| **`gsi_fecha`** | S | sí | sync | `2026-11-25#MIA#57` → `Proveedor-Fecha-index` |

### 3.4 Línea — `PK PO#<Serie>#<Number>`, `SK LINEA#<LineIndex>`

`LineIndex` de Ágora con 3 dígitos (`LINEA#000`) para que se ordenen bien.

| Atributo | Tipo | Oblig. | Escribe | Ejemplo |
|---|---|---|---|---|
| `PK`, `SK` | S | sí | sync | `PO#MIA#57`, `LINEA#000` |
| `lineIndex` | N | sí | sync | `0` |
| `productId` | S | sí | sync | `1721` |
| `productName` | S | sí | sync | `Tomate triturado` |
| `purchaseUnitId` | S | sí | sync | `31` |
| `purchaseUnitName` | S | sí | sync | `Lata 3,2 kg` |
| `orderedQuantity` | N | sí | sync | `1` |
| `deliveredQuantity` | N | sí | sync | `0` |
| `price` | N | no | sync | `6.4` |
| `vatId`, `vatRate`, `surchargeRate` | N | no | sync | `4`, `0.1`, `0.014` |
| `sincronizadoEn` | S | sí | sync | instante |

Ningún atributo `gsi_*`. Las líneas que ya no vengan de Ágora se borran en la sincronización.

**Vigencia de la copia** (con `albaranes` / `estado_sync_pedidos`, 5.5): un META no es vigente si su `fecha` está entre `desde` y `hasta` y su `sincronizadoEn` es anterior al de esa última sync completa (ya no vino de Ágora). Fuera del rango, vigente; sin sync completa, todos vigentes. **Pedido abierto**: `pendiente === true`, `status !== 'Delivered'` y vigente. Solo los abiertos son candidatos.

---

## 4. `Igp_EquivalenciasProveedor`

Lo que se aprende al revisar: qué producto y qué unidad de Ágora corresponden a una descripción de un proveedor. No guarda una conversión propia: el ratio sigue saliendo de `Igp_AgoraProducts`.

### 4.1 Crear la tabla

| Campo | Valor |
|---|---|
| Table name | `Igp_EquivalenciasProveedor` |
| Partition key | `PK` — String |
| Sort key | `SK` — String |
| Capacity | On-demand |

**Sin GSI.** Al leer un albarán, el proveedor ya está resuelto: se consultan sus equivalencias con una `Query` sobre `PK = SUPPLIER#<id>`, o con un `BatchGet` de las descripciones de ese albarán. No hay ninguna consulta que vaya de producto a proveedor.

### 4.2 Equivalencia — `PK SUPPLIER#<SupplierId>`

Dos claves de ordenación, en la misma tabla. No hay que recrearla ni añadir índices.

| La línea trae | `SK` |
|---|---|
| Código de artículo del proveedor | `COD#<código>` (`COD#1001340`, `COD#0202016` con los ceros) |
| No trae código | `DESC#<descripción normalizada>`, como hasta ahora |

Al recordar una línea que trae código se escriben los dos ítems, con el mismo producto y formato. Si el usuario cambia el producto o el formato y vuelve a marcar «Recordar», se sobrescriben los dos. Una línea con código busca primero `COD#` y, si no está, `DESC#`.

| Atributo | Tipo | Oblig. | Escribe | Ejemplo |
|---|---|---|---|---|
| `PK`, `SK` | S | sí | revisión | `SUPPLIER#412`, `COD#1001340` o `DESC#TOMATE TRITURADO LATA 1KG` |
| `codigoProveedor` | S | no | revisión | `1001340` |
| `descripcion` | S | sí en `DESC#` | revisión | `TOMATE TRITURADO LATA 1KG` (tal cual se leyó la primera vez) |
| `productId` | S | sí | revisión | `1721` |
| `productName` | S | sí | revisión | `Tomate triturado` |
| `purchaseUnitId` | S | sí | revisión | `33` |
| `purchaseUnitName` | S | sí | revisión | `Lata 1 kg` |
| `creadoPor`, `creadoEn` | S | sí | revisión | `id_usuario`, instante |
| `usos` | N | no | lectura | `4` (veces aplicada) |
| `ultimoUso` | S | no | lectura | instante |

---

## 5. `Igp_Ajustes` (ya existe)

### 5.1 Contador de la serie — `PK albaranes_contador`, `SK MIAAL`

**No hace falta crearlo.** Se crea solo con la primera reserva, igual que `mia_po_contador` / `MIA`: la primera reserva escribe `ultimo = 1` con la condición `attribute_not_exists(ultimo)`.

Comprobado el 29/11/2026:

- `Igp_ComprasAProveedor` (copia de todos los albaranes de Ágora, de junio a diciembre de 2026, sincronizada hoy a las 18:00): **ningún albarán en la serie MIAAL**. Las series que aparecen son AC, ACCP, ACFI, AP16, APAL, APDI, APLM, APLR., APMS y APPM.
- Ágora en directo, `exportIncomingDeliveryNotes` del 29/11 y del 20/11: tampoco hay ninguno en MIAAL.

Por tanto el contador empieza en **0** y el primer albarán será **MIAAL-1**. Si quieres verlo en la tabla desde ya, puedes crearlo a mano con:

| Atributo | Tipo | Valor |
|---|---|---|
| `PK` | S | `albaranes_contador` |
| `SK` | S | `MIAAL` |
| `ultimo` | N | `0` |
| `serie` | S | `MIAAL` |

Si alguien llegara a crear un albarán a mano en MIAAL antes del primer envío, hay que poner `ultimo` por encima de ese número. El checkpoint B cierra esta clave al router genérico de ajustes, para que nadie la pueda cambiar desde la app.

### 5.2 Configuración — `PK albaranes_config`, `SK GLOBAL`

**Opcional.** Si no existe, el código usa estos mismos valores por defecto. Créalo solo si quieres cambiarlos o tenerlos visibles.

| Atributo | Tipo | Valor inicial | Qué es |
|---|---|---|---|
| `PK` | S | `albaranes_config` | |
| `SK` | S | `GLOBAL` | |
| `serie` | S | `MIAAL` | Serie de Ágora de los albaranes de IGP. |
| `toleranciaCuadraEur` | N | `5` | Por debajo de esta diferencia en euros no hay aviso (igual que la conciliación). |
| `toleranciaLevePct` | N | `1` | Diferencia «leve», en %. |
| `diasVentana` | N | `21` | Días hacia atrás de pedidos abiertos que se copian y se proponen. |
| `diasAvisoFecha` | N | `7` | Días entre fecha impresa y fecha elegida a partir de los que sale el aviso ámbar. |
| `umbralPropuesta` | N | `0.6` | Puntuación mínima del mejor candidato para autovincularlo. De 0 a 1. |
| `margenPropuesta` | N | `0.15` | Ventaja mínima de ese candidato sobre el segundo. De 0 a 1. |

### 5.3 Tarjeta de sincronización — `PK sincronizaciones`, `SK pedidos_proveedor`

**No hace falta crearlo.** Se crea solo la primera vez que alguien guarda la tarjeta en Ajustes → Sincronizaciones o pulsa «Sincronizar»: el `PATCH /api/ajustes/sincronizaciones/pedidos_proveedor` es un upsert. Mientras no exista, la tarea programada no lo ejecuta.

Campos, iguales a los de las tarjetas actuales (comprobados en `compras_proveedor`, `agora_productos` y el resto):

| Atributo | Tipo | Valor al crearse | Escribe |
|---|---|---|---|
| `PK` | S | `sincronizaciones` | tarjeta |
| `SK` | S | `pedidos_proveedor` | tarjeta |
| `Nombre` | S | `Pedidos a proveedor` | tarjeta |
| `Enabled` | BOOL | `false` hasta que se active | tarjeta |
| `Days` | L de S | p. ej. `["mon","tue","wed","thu","fri","sat"]` | tarjeta |
| `Times` | L de S | p. ej. `["07:00","13:00","19:00"]` | tarjeta |
| `UltimaSync` | S | instante | tarjeta / programador |
| `Estado` | S | `ok` / `error` | tarjeta / programador |
| `Resultado` | S | `Pedidos: 48 · Nuevos: 3 · Actualizados: 12 · Propuestas: 2` | tarjeta / programador |
| `updatedAt` | S | instante | router de ajustes |

Las horas son las del reloj del servidor, como en el resto de tarjetas.

### 5.4 Cerrojo de la sincronización — `PK albaranes`, `SK cerrojo_pedidos_proveedor`

**No hace falta crearlo.** Lo escribe y lo borra el propio código con un `Put` condicional para que dos ejecuciones no se solapen. Al llevar «cerrojo» en el SK, el router genérico de ajustes ya lo trata como clave cerrada (`esAjusteCerrado` en `api/lib/ajustes/politica.js`): ni se lee ni se escribe desde la app.

### 5.5 Estado de la última sync completa — `PK albaranes`, `SK estado_sync_pedidos`

**No hace falta crearlo.** Lo escribe la sincronización «Pedidos a proveedor» solo cuando termina sin ningún día con error, en una transacción con la comprobación de que el cerrojo (5.4) sigue siendo suyo. Clave cerrada al router genérico de ajustes (todo el PK `albaranes`).

| Atributo | Tipo | Ejemplo |
|---|---|---|
| `PK` | S | `albaranes` |
| `SK` | S | `estado_sync_pedidos` |
| `sincronizadoEn` | S | instante de esa ejecución (el mismo que lleva cada pedido copiado) |
| `desde` | S | `2026-11-09` (primer día pedido a Ágora) |
| `hasta` | S | `2026-11-29` (último día) |
| `ejecucion` | S | id de la ejecución (el del cerrojo) |

---

## 6. `Cif-index` de `igp_Empresas`

**Existe y está activo. No hay que crear nada.**

Resultado de `DescribeTable` sobre `igp_Empresas` (el nombre que resuelve `db.js`):

| Campo | Valor |
|---|---|
| Estado del índice | `ACTIVE` |
| Partition key | `gsi_cif` (S) |
| Sort key | — |
| Proyección | `ALL` |
| Ítems en el índice | 1511 |
| Ítems en la tabla | 1511 |

`ItemCount` es aproximado (AWS lo actualiza cada unas 6 horas), pero que coincidan indica que todas las empresas tienen `gsi_cif`.

Para confirmarlo del todo, `api/scripts/backfill-claves-gsi.mjs` tiene **modo simulación por defecto**: sin `--aplicar` no escribe nada, solo cuenta. Desde la carpeta `api`:

```bash
node scripts/backfill-claves-gsi.mjs --tabla empresas
```

Lee la tabla entera con `Scan` (es un script puntual, no código de la app), calcula el `gsi_cif` que tendría cada empresa con `clavesEmpresa(getCifFromEmpresaItem(item))` y compara con lo guardado. Al final imprime `leídos`, `actualizados` (los que cambiaría), `sin cambios` y `errores`. Si `actualizados` es 0, no falta nada. Si no, `--aplicar` escribe solo los que difieren, con `UpdateCommand` condicionado a que el ítem exista.

Una empresa sin CIF no entra en el índice (nunca se escribe `gsi_cif` vacío). Ese caso sale en la revisión como «elige el proveedor».

Comando equivalente con AWS CLI, también de solo lectura:

```bash
aws dynamodb describe-table --table-name igp_Empresas --region eu-west-3 --query "Table.GlobalSecondaryIndexes[?IndexName=='Cif-index']"
```

---

## 7. Lo que vio la lectura de AC-006220

`exportIncomingDeliveryNotes` del 20/11/2026 devuelve AC-006220 (Almacén General, proveedor de prueba, nº de proveedor `PRUEBA`) con:

- `Confirmed: false`, `Invoiced: false` y `Totals` calculados por Ágora;
- dos líneas, **ninguna con `DeliveredOrder`**.

O ese albarán no estaba ligado a un pedido, o la exportación no devuelve el enlace. Por eso la prueba P1 del script (sección 8) vuelve a exportar el albarán después de importarlo, para ver si `DeliveredOrder` aparece y qué `DeliveredQuantity` queda en el pedido.

## 8. Script de las pruebas P1–P4

`api/scripts/pruebas-albaranes-agora.mjs`. **No se ha ejecutado.** Instrucciones de uso en la cabecera del propio script. Resumen:

- Sin `--aplicar` solo lee de Ágora (el pedido, el almacén, el proveedor) e imprime el albarán que enviaría. Con `--aplicar` lo importa y después vuelve a exportar el albarán y el pedido para enseñar qué ha cambiado.
- Rechaza la serie `MIAAL`: las pruebas van en una serie de prueba (por ejemplo `IGPT`) que hay que crear antes en Ágora.
- No usa el contador: el número se pasa a mano. Antes de importar comprueba en `Igp_ComprasAProveedor` que ese serie + número no existe, porque Ágora lo sobrescribiría.
- Incluye `--prueba deshacer`: el mismo albarán en negativo para devolver el stock.

| Prueba | Qué hace |
|---|---|
| `p1` | Sirve la línea del pedido con la misma unidad. ¿Acepta `DeliveredOrder` en JSON? ¿Lo devuelve la exportación? ¿Cuánto `DeliveredQuantity` deja? |
| `p2` | Sirve la misma línea con otra unidad (`--unidad-alt`). ¿Lo acepta? ¿Qué `DeliveredQuantity` deja? |
| `p3` | Igual que P1, pero avisa si el pedido no está en `Draft`. Hay que crearlo en borrador. |
| `p4` | Igual que P1 con `--confirmado si` o `no`, para comparar qué cambia en Ágora (stock y estado del albarán). |
| `deshacer` | Albarán en negativo del mismo producto y unidad, con otro número. Sin enlace al pedido salvo `--con-enlace`. Para devolver una P2, pasa la misma `--unidad-alt`. |

## 9. Lista final

Lo que tienes que hacer en AWS y en `Igp_Ajustes`, en orden:

1. Crear `Igp_AlbaranesProveedor` (PK/SK String, bajo demanda) y sus índices `WarehouseId-CreadoEn-index`, `DocProveedor-index` y `Proveedor-Fecha-index` (sección 2.2).
2. Crear `Igp_PedidosProveedorAgora` (PK/SK String, bajo demanda) y su índice `Proveedor-Fecha-index` (sección 3.2).
3. Crear `Igp_EquivalenciasProveedor` (PK/SK String, bajo demanda), sin índices.
4. Opcional: crear `albaranes_config` / `GLOBAL` en `Igp_Ajustes` si quieres otros valores (sección 5.2).
5. Opcional: `node scripts/backfill-claves-gsi.mjs --tabla empresas` en simulación (sección 6).
6. Cuando tengas el almacén de pruebas: crear la serie de prueba en Ágora y ejecutar las pruebas P1–P4 con el script (sección 8). Bloquea el checkpoint F, no el B.

No hace falta crear `albaranes_contador`, `sincronizaciones/pedidos_proveedor` ni el cerrojo: se crean solos.
