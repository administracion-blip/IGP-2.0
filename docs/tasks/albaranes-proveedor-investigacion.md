# Albaranes de proveedor — investigación (checkpoint A)

Recepción de albaranes en papel → lectura → vínculo con el pedido abierto → albarán de entrada en Ágora.

Investigación hecha el 20/11/2026 y aprobada. Las líneas de código citadas son las de esa fecha. Este documento no cambia código de la aplicación.

## Decisiones

Aplican a todo el módulo. Mandan sobre las propuestas del resto del documento.

1. **Serie en Ágora: MIAAL.** Ya está creada en Ágora y es exclusiva de IGP: nadie crea albaranes a mano en ella. La numera solo IGP con el contador `PK albaranes_contador`, `SK MIAAL` en `Igp_Ajustes`, con el mismo patrón condicional que `api/lib/mia/contadorPedido.js`: solo hacia arriba, y un número rechazado no se reutiliza. La serie no va escrita en el código: se lee de `albaranes_config` (`SK GLOBAL`, campo `serie`, valor por defecto `MIAAL`).
   - MIA (pedidos, contador `mia_po_contador` / `MIA`) y MIAAL (albaranes de entrada) son documentos distintos. En el código son dos constantes y dos contadores. Nunca se reserva un número de pedido con el contador del albarán ni al revés.
2. **Fecha del albarán en Ágora (`Date`).** La marca el usuario en la revisión. Por defecto, el día en que se revisa (Europe/Madrid), editable con `InputFecha`.
   - La fecha impresa por el proveedor se guarda aparte (`fechaProveedor`) y solo sirve para proponer el pedido y detectar duplicados. No se envía como `Date`.
   - Si la fecha elegida y la impresa se separan más de N días (configurable, por defecto 7), aparece un aviso ámbar, no un bloqueo.
3. **Confirma solo la central.** `albaranes.confirmar`, incluida la confirmación rápida en lote, es para los roles de la central: SuperUser y Administracion (Administrador ya lo tiene todo). Los locales solo tienen `albaranes.ver` y `albaranes.subir`. Se documenta así en `api/ROLES-PERMISOS.md` como reparto recomendado. Los permisos los asigna el usuario, no el código.
4. **Precio: manda el del albarán**, revisado por una persona, con aviso de subidas. El coste de todos los almacenes es `PurchasePrice` (sección 1.3).
5. **«Dar por servida»** una línea servida de menos se guarda en IGP (deja de salir como pendiente en IGP) y se anota en las `Notes` del albarán. En Ágora el pedido sigue «Servido parcialmente» hasta que alguien lo cierre allí a mano.
6. **Notas en Ágora.** En la cabecera, `Escaneado en IGP: MIAAL-<número>` y las incidencias abreviadas, si las hay. En cada línea, la equivalencia aplicada si la hubo (por ejemplo, `Pedido: Lata 3,2 kg`).
7. **Totales.** No se envían `Totals` ni `TotalAmount`. Ágora los calcula a partir de las líneas.

### Datos de referencia

- **Albarán real de prueba: AC-006220** (serie AC, Almacén General). Sirve para ver cómo exporta Ágora un albarán real (`DeliveredOrder`, unidad, `Confirmed`). No se reimporta ni se copia a MIAAL.
- **Sin duplicar `Igp_ComprasAProveedor`.** Esa tabla es la copia de lo que ya está en Ágora y la llena `POST /api/agora/purchases/sync`. `Igp_AlbaranesProveedor` es la bandeja de antes de Ágora (escaneado, separación, lectura, vínculo, revisión). Al confirmar, la siguiente sincronización de compras copia el albarán MIAAL a `Igp_ComprasAProveedor` como cualquier otro. La conciliación sigue leyendo solo `Igp_ComprasAProveedor`: si sumara las dos tablas, el importe saldría dos veces.
- **`Igp_PedidosProveedorAgora`** tampoco duplica nada: hoy los pedidos abiertos de Ágora solo se consultan al vuelo y no se guardan. `syncEntregas` de MIA sigue leyendo Ágora directamente.

### Pendiente del usuario

- Preparar un almacén, un proveedor y un artículo de prueba para las pruebas P1–P4.
- Confirmar si un pedido «Servido parcialmente» se puede cerrar a mano en Ágora.

No bloquea los checkpoints A2–E; sí bloquea el F.

---

## 1. Importar un albarán de entrada en Ágora (`IncomingDeliveryNotes`)

### 1.1 Formato y enlace con el pedido

- La importación es un `POST /api/import/` con el mismo formato que la exportación (`docs/agora-guia-integracion.md` 2372–2389). Ya lo hacemos para pedidos en `api/lib/agora/purchaseOrdersImport.js` 214–277, con el cuerpo `{ PurchaseOrders: [...] }`. Para albaranes sería `{ IncomingDeliveryNotes: [...] }`.
- Cabecera: `Serie`, `Number`, `Date`, `SupplierDocumentNumber`, `Warehouse{Id}`, `Supplier{Id}`, `Notes`, `Confirmed`, `Invoiced`.
- Cada línea: `Index`, `ProductId`, `PurchaseUnitId`, `Quantity`, `Price`, `DiscountRate`, `CashDiscount`, `VatId`/`VatRate`, `Notes`, `LotId`/`LotNumber`, y **`DeliveredOrder { Serie, Number, LineIndex }`** para ligarla a la línea del pedido. Está en el PDF de la guía 8.9.3, páginas 173–179, y en el md, 1914–1920.
- La guía solo trae `DeliveredOrder` en el ejemplo XML (`<DeliveredOrder Serie="PO" Number="1" LineIndex="0"/>`); el ejemplo JSON no lo incluye. Por analogía con `Warehouse` y `Supplier`, en JSON sería `"DeliveredOrder": { "Serie": "...", "Number": n, "LineIndex": n }`. Está **sin confirmar** (prueba P1).
- `Totals` y `TotalAmount` no son obligatorios, porque Ágora los recalcula (md 853–856). Si se envían, Ágora reajusta los totales para cuadrar con el desglose de impuestos. Decisión 7: no se envían.
- Si una línea sirve un pedido que no existe en Ágora, la importación da **error**. Los pedidos servidos quedan como «Servidos» o «Servidos parcialmente» (md 878–880).
- Cada importación **genera movimientos de stock**. Si se reimporta un albarán ya existente, se sobrescribe junto con su stock (md 888–890).

### 1.2 Serie y número

- La serie tiene que **existir** en Ágora, pero no hace falta una serie específica (md 863–871).
- **Un número inferior al último de la serie actualiza el documento que ya tenía ese número**, y el contador de la serie no se mueve. Un número superior adelanta el contador hasta ese número.
- Consecuencia: si IGP usara la serie de albaranes del almacén (en `api/agora-warehouses-raw.json`, `AC`, `ACCP`, `APLM`…) y reservara un número que ya existe, **sobrescribiría un albarán hecho en Ágora y su stock**. Por eso IGP usa una serie propia y exclusiva, **MIAAL** (decisión 1), numerada solo por IGP con el contador de `Igp_Ajustes` (`PK albaranes_contador`, `SK MIAAL`), con el mismo patrón condicional que `api/lib/mia/contadorPedido.js` 36–57.
- Nadie debe crear albaranes a mano en MIAAL desde Ágora.
- Como en MIA, si Ágora rechaza el albarán después de reservar el número, ese número queda sin usar: `aprobarConteo.js` reserva en 292–297 y suelta el estado en 330–335. Es aceptable; lo que no se puede hacer es reutilizar el número.

### 1.3 Precio y política del almacén

- `UpdatePricePolicy` puede ser `PurchasePrice`, `WeightedAvgPrice`, `PurchasePrice30Days` o `PurchasePrice90Days` (PDF página 36; md 289–292). Decide cómo se actualiza el **precio de coste** del almacén al crear un albarán de entrada.
- En el volcado `api/agora-warehouses-raw.json` **todos los almacenes tienen `PurchasePrice`**. El precio del albarán pasa a ser el coste del artículo en cuanto se confirma.
- Un precio mal leído y confirmado estropea el coste, y con él los escandallos y márgenes. Por eso manda el precio del albarán, pero revisado por una persona, con el aviso de subidas del checkpoint E (decisión 4).

### 1.4 Lo que la guía no aclara (hay que probarlo)

| Prueba | Pregunta | Por qué importa |
|---|---|---|
| P1 | ¿El JSON acepta `DeliveredOrder` como objeto con `Serie`, `Number` y `LineIndex`? | Es la base del enlace con el pedido. |
| P2 | Pedido «Lata 3,2 kg» y llega «Lata 1 kg» (otro `PurchaseUnitId`) con `DeliveredOrder` a esa línea: ¿lo acepta? ¿Qué `DeliveredQuantity` deja en el pedido, 3 latas, 0,94 de 3,2 kg o un error? | Es el caso de cambio de formato. MIA (`syncEntregas.js` 86–94) lee `DeliveredQuantity` de la línea del pedido cruzando `ProductId` y `PurchaseUnitId`. |
| P3 | ¿Se puede servir un pedido en **borrador** (`Draft`)? | MIA importa los pedidos como `Draft` por defecto (`aprobarConteo.js` 244; `ROLES-PERMISOS.md` 183). |
| P4 | ¿Qué significa `Confirmed` en un albarán importado y qué valor enviar? | La conciliación lo muestra (`conciliacion-facturas.tsx` 2454) y la última compra prioriza `Confirmed === true` (`comprasProveedor.js` 233–234). |

**Dar por servida una línea servida de menos.** La guía no ofrece ningún campo para cerrar una línea servida de menos. Tampoco se puede retocar el pedido: si ya está servido total o parcialmente, reimportarlo **se ignora** (md 846–850). Decisión 5: «Dar por servida» se guarda en IGP y se apunta en las notas del albarán. En Ágora el pedido sigue en «Servido parcialmente» hasta que alguien lo cierre allí a mano. Falta confirmar si se puede cerrar a mano (pendiente del usuario).

**Notas.** `Notes` existe en la cabecera y en cada línea (md 1914 y 1923; JSON `"Notes": "..."`). El contenido es el de la decisión 6.

**Cómo probar sin riesgo.** Lo ideal es un entorno de pruebas de Ágora, si existe. Si no:

- un **almacén de pruebas**, un proveedor y un artículo baratos y una **serie de prueba** distinta de MIAAL (por ejemplo `IGPT`), para no gastar números de la serie real;
- un pedido de prueba creado a mano;
- las pruebas P1–P4 con un script puntual, fuera de la app (se prepara en el checkpoint A2, sin ejecutarlo);
- deshacerlo con un albarán en negativo, porque cancelar un albarán **no** deshace el stock (md 755–762 y guía 8.1.6 3292–3301).

Cada prueba deja movimientos de stock, por eso un almacén de pruebas.

## 2. Pedidos abiertos

- `exportPurchaseOrders(businessDay)` (`api/lib/agora/client.js` 214–247) llama a `GET /api/export/?filter=PurchaseOrders&business-day=…&include-processed=true`.
- No admite filtro de almacén. Cada llamada devuelve **todos los pedidos de todos los almacenes cuya fecha (`Date`) es ese día**. Hace 3 reintentos y tiene un tiempo límite de 120 s.
- Por cada pedido devuelve `Status`: `Draft`, `Confirmed`, `PartialDelivery` o `Delivered` (md 1776–1780). Por línea trae `OrderedQuantity`, `DeliveredQuantity`, `PurchaseUnitId` y `Price` (md 1800–1816).
- Hoy **nadie lee** `PartialDelivery` ni `Delivered`. MIA solo distingue `Confirmed` de lo demás (`aprobarConteo.js` 396–398).
- No se puede preguntar «pedidos abiertos», ni buscar por número o por `GlobalId` en el código actual: hay que **barrer días**.

**Copia en `Igp_PedidosProveedorAgora`:**

- La ventana es de N días hacia atrás desde hoy (`albaranes_config.diasVentana`, por defecto 21) y cuesta **N llamadas por ejecución**. Volver a barrer la ventana actualiza `Status` y `DeliveredQuantity` de los pedidos ya copiados, porque su fecha no cambia.
- Escritura idempotente: un `Put` de META y de cada línea por pedido. Las líneas que ya no vengan se borran. Se guarda `sincronizadoEn`.
- Frecuencia sugerida: 2–3 veces al día, configurable desde la tarjeta «Pedidos a proveedor» de Ajustes → Sincronizaciones. Con 21 días son unas 60 llamadas al día. Como referencia, `compras_proveedor` ya hace 60 llamadas por ejecución (`agora.js` 4497–4580).
- El buscador de «cualquier otro pedido» del checkpoint D cubre los pedidos de fuera de la ventana con una consulta puntual a Ágora para el día que indique el usuario.

## 3. Lectura de documentos (lo que ya hace la factura OCR)

| Pieza | Dónde | Sirve tal cual |
|---|---|---|
| Texto embebido del PDF, por página | `facturacion.js` 3100–3115 (`extractTextFromPdfWithPdfjs`). Respaldo en 3566–3591. | Sí, aunque une todas las páginas: para separar albaranes hace falta el texto por página. |
| Rasterizado a PNG | 3123–3182 (`renderPdfPagesToPngBuffers`, escala 2) | Limitado a 2 páginas más la última. Los albaranes necesitan todas, así que hace falta una opción `maxPages` manteniendo ese valor por defecto. |
| Tesseract `spa+eng` | 2991–3051. Un solo trabajador compartido, en cola y sin tiempo límite. | Sí, pero el trabajador es serie: un lote grande es lento. Solo debe pasar por Tesseract la página que no tenga texto embebido. |
| CIF, número, fecha y totales | `api/lib/ocrFacturaEntidades.js` (`parseTextoFacturaCompleto` 455–691, `extraerEntidadesCandidatas` 261–307) y `ocrFacturaValidacion.js` | Sí. Son funciones puras. |
| `normalizeCif` | `api/lib/empresaCif.js` 46–51 | Sí. No comprueba la letra de control del CIF. |
| Enriquecimiento con IA | `api/lib/ocrEnriquecerIa.js` 58–186 | Solo con texto, sin imagen, y con su propio `fetch` (90 s, JSON). |
| Vista previa PNG | `GET /facturacion/ocr/preview-png` (2955–2989) | Se genera en memoria y no se guarda. |

**Qué se extrae** a un `api/lib/documentos/` compartido sin cambiar facturación (checkpoint C):

- `pdfTexto.js`: el texto embebido, más una variante por página.
- `pdfRaster.js`: el rasterizado, con `maxPages` opcional y el mismo valor por defecto.
- `tesseract.js`: el trabajador y su cola.

`facturacion.js` las importará desde allí. Los tests que ya cubren facturación son `facturacionOcrFileKey`, `ocrNumeroFactura`, `ocrIban`, `iaAjustesModelos` y `vencimientoProveedor`.

**`buscarEmpresaPorCif` no se reutiliza:** hace un `Scan` de `igp_Empresas` (`facturacion.js` 3242–3293).

**Líneas de la tabla.** Hoy ninguna regex lee las líneas; solo la IA de facturas (`lineas_articulos`, por texto). Propuesta:

- usar `chatCompletion` de `api/lib/ia/openaiClient.js` 52–128, que ya admite imágenes, con la imagen de cada página;
- pedir salida JSON y validarla con un validador propio (sin dependencias nuevas): descripción, cantidad, precio e importe por línea, más los totales impresos;
- comprobar `iaDisponible()` (22–25) antes de llamar, igual que facturación con `isIaEnriquecimientoDisponible`.

**Si la IA no está activa o falla:** el albarán queda en `para_revisar` con las líneas del pedido precargadas y se coteja a mano. Nunca bloquea.

**Fechas leídas.** La fecha impresa va a `fechaProveedor`. `fechaAlbaran` (la que irá a Ágora) se inicializa con el día de hoy en Europe/Madrid (decisión 2).

## 4. Proveedor

- Para pasar del **CIF a la empresa del maestro**, `igp_Empresas` tiene el atributo `gsi_cif`, que escribe `clavesEmpresa` (`api/lib/clavesIndice.js` 130–132) para el GSI `Cif-index`. **Nadie consulta ese índice todavía.** Hay que confirmar que existe en AWS y que todas las empresas tienen `gsi_cif` (checkpoint A2). Si es así, la búsqueda se hace por GSI, sin Scan.
- **No hay ningún enlace guardado de empresa a `SupplierId` de Ágora** (`TABLE_EMPRESAS_ATTRS`, `empresas.js` 70–71), ni copia de proveedores en DynamoDB. Hoy se resuelve así:
  - `exportSuppliers()` (`client.js` 297–310), una llamada al maestro que trae `Id` y `Cif`; propongo una caché en memoria y cruzar por `normalizeCif`;
  - el historial de `Igp_ComprasAProveedor`, que guarda `SupplierId` y `SupplierCif` en cada línea (`agora.js` 4602–4605).
- Si hay más de un proveedor de Ágora con el mismo CIF o no hay ninguno, se elige a mano.
- La regla de `albaranesFaltantesComprobar.js` (51–57 y 169–173) se reutiliza tal cual: `claveProveedor` es `cif:<normalizado>` y, si no hay CIF, `nom:<nombre>`; el número se compara con `normDocProveedor`.

## 5. Duplicados

- **Dentro de IGP:** el GSI `DocProveedor-index` (`<SupplierId>#<número normalizado>`) de `Igp_AlbaranesProveedor`.
- **En Ágora:** `Igp_ComprasAProveedor` no tiene índice por documento (sus GSI son `Mes-Fecha-index` y `ProductId-AlbaranFecha-index`). Sin Scan:
  - consultar `Mes-Fecha-index` en los meses alrededor de `fechaProveedor`, ±2, como hace `comprobarAlbaranesFaltantes`;
  - filtrar por `SupplierId` y `normDocProveedor(SupplierDocumentNumber)`.
- Añadir un GSI a esa tabla obligaría a cambiar la sincronización de compras, que es un contrato existente; no se hace.
- Limitación: solo ve lo ya sincronizado. Justo antes de confirmar, comprobación en directo con `exportIncomingDeliveryNotes` del día del albarán.

## 6. Formatos y conversión

Hay dos fuentes que compiten:

- **`formatoCompra`** en `Igp_MiaConfigProducto`, por almacén y producto (`configProducto.js` 21–40). Es manual, **no distingue proveedor ni unidad** y es la única que usan los cálculos de MIA (`demanda.js` 189–199).
- **`Formatos[].ratio`** en `Igp_AgoraProducts` (`agoraProducts.js` 77–104 y 191–193). Es el ratio que viene de Ágora (`SaleFormats` y `AdditionalSaleFormats`) respecto a la unidad base (ratio 1). **MIA no lo usa**, y `unidadesAgora` (`stockMaximo.js` 78–103) devuelve solo `{ id, nombre }` y descarta el ratio.

Además, el motor de MIA toma `purchaseUnitId` de la última compra y no de la ficha (`motor.js` 194), así que hoy ya puede haber desajustes.

**Para albaranes:** una sola cifra por artículo + proveedor + unidad de compra, con la unidad de Ágora como canónica.

- Ratio = `Formatos[].ratio` del `PurchaseUnitId` en `Igp_AgoraProducts`.
- Si no existe, o no tiene ratio, la línea queda **bloqueada** con un mensaje claro: es el caso «el formato no existe en Ágora». El albarán no se puede confirmar hasta que se elija un formato válido, se sustituya el producto o se quite la línea.
- La equivalencia aprendida (`Igp_EquivalenciasProveedor`) solo guarda **qué producto y qué unidad** corresponden a una descripción; no guarda una conversión propia.
- `formatoCompra` de MIA no se toca. Se muestra como aviso si no coincide con el ratio de Ágora.

Hay que validar que los `PurchaseUnitId` de compra coinciden con los `Id` de los formatos de venta, que es lo que asume `resolverUnidad` en `stockMaximo.js` 178–190.

## 7. Ficheros y trabajos en segundo plano

- **S3:** `api/lib/s3/claves.js` no tiene un catálogo de prefijos: valida contra los prefijos que le pasa cada llamada. Prefijos: `albaranes/lotes/<loteId>/` para los originales y `albaranes/<albaranId>/` para el PDF definitivo.
- **Subida:** `multerPerfil('documento', { maxFicheros: n })` y `validarSubidas` (`subidas.js` 37–64, 214–279). Ese perfil acepta PDF e imágenes de hasta 20 MB; por defecto admite 1 fichero y hay que subir `maxFicheros`.
- **Segundo plano:** no hay cola; todo corre en el proceso Node. Hay llamadas a la propia API con `X-Internal-Secret` (`internalSync.js` 43–48) y marcas `enVuelo` en memoria (`facturacionPeriodicaJob.js`). La lectura del lote:
  - se responde enseguida y se lanza la lectura en el mismo proceso;
  - cada cambio de estado es condicional, y se guarda `leyendoDesde`;
  - la sincronización programada reintenta los albaranes que llevan demasiado tiempo en `leyendo` o en `error_lectura`.
- Si hay varias instancias de la API, solo las transiciones condicionales evitan el doble trabajo.

## 8. Encaje con lo que ya existe

- **MIA, `syncEntregasAlmacen`** (`syncEntregas.js` 185–275): solo lee `DeliveredQuantity` de los pedidos y no los albaranes. Se ejecuta a demanda (`POST /api/mia/entregas/sync`), sin programación. Un albarán importado con `DeliveredOrder` lo reflejará **sin cambios**, salvo en el caso de cambio de formato (P2).
  - Estados del pedido de conteo por proveedor: `generado`, `enviando`, `pedido` y `confirmado` (`conteoStock.js` 23).
  - Estados de los informes de consumo: `aprobado` y `aprobado_parcial`.
- **Conciliación compras ↔ facturas:** lee `Igp_ComprasAProveedor` (`GET /api/agora/purchases`), que llena `POST /api/agora/purchases/sync` sin filtrar por serie (`agora.js` 4594–4651). **El albarán MIAAL aparecerá sin cambios** tras la siguiente sincronización de compras.
- **Umbrales de tolerancia por defecto:** `UMBRAL_CUADRA_EUR = 5` (`conciliacion-facturas.tsx` 101) y la diferencia leve `≤ 1 %`, escrita como el literal `0.01` en 1051–1052. Se copian como valores por defecto de `albaranes_config`.
- **Ubicación en la app:** dentro de Compras, en el bloque «Pedidos a proveedores», junto a MIA y Compras a proveedor. Ruta `/compras/albaranes-proveedor`. Sin entrada propia en el menú lateral; la tarjeta aparece en el checkpoint F.

## 9. Permisos

Códigos:

- `albaranes.ver`
- `albaranes.subir`
- `albaranes.confirmar` (escribe en Ágora; incluye la confirmación rápida en lote)
- `albaranes.configurar`
- `ajustes.sincronizaciones.pedidos_proveedor`

**Dónde se dan de alta:**

- `api/ROLES-PERMISOS.md`, junto al bloque de MIA en 179–183;
- `app/constants/permisosDescripciones.ts` y las listas de `app/(app)/permisos.tsx` (57–64 y 437–444);
- `api/lib/ajustes/politica.js` (`PERMISO_POR_SINCRONIZACION`, 44–67), para que el `PATCH` de la tarjeta funcione;
- `app/constants/modulos.ts`, solo en el checkpoint F, al hacer visible el módulo.

Roles existentes: Administrador (tiene todo), SuperUser, Administracion, Local, Socio y Marketing. **Reparto recomendado** (decisión 3), sin asignarlo desde el código:

| Rol | Permisos |
|---|---|
| Administrador | Todos (ya los tiene). |
| SuperUser | Los cinco. |
| Administracion | Los cinco. |
| Local | `albaranes.ver` y `albaranes.subir`. Puede revisar y corregir; el albarán queda «listo para confirmar» en la bandeja de la central. |
| Socio | Ninguno. |
| Marketing | Ninguno. |

El alcance por almacén se comprueba con `permiteAlmacen` (`api/lib/alcanceAlmacenes.js` 62–66), como en `mia.js`.

## 10. Sincronizaciones programadas (cómo funcionan hoy)

- **Pantalla:** cada elemento de `SYNC_ITEMS` (`app/(app)/ajustes.tsx` 45–135) tiene `id`, `label`, `icon`, `endpoint`, `permiso` y `descripcion`.
  - La configuración se carga con `GET /api/ajustes?categoria=sincronizaciones` (300–328).
  - El modal edita `Enabled`, `Days` y `Times` y guarda con `PATCH /api/ajustes/sincronizaciones/<id>` (843–867).
  - «Sincronizar» hace un `POST` al endpoint y después un `PATCH` con `UltimaSync`, `Estado` y `Resultado` (689–800). El mensaje del resultado se arma con los campos de la respuesta (737–763).
- **Programador:** `checkAutoSyncs` (`api/lib/jobs/scheduledTasks.js` 93–155) se ejecuta cada 60 s.
  - Lee `Igp_Ajustes` con `PK sincronizaciones` y toma solo `Enabled === true`.
  - Si el día y la hora coinciden **exactamente** con `Days` y `Times`, hace un `POST` a `127.0.0.1` con `X-Internal-Secret` y escribe `UltimaSync`, `Estado` y `Resultado`.
  - **Zona horaria: la hora local del servidor** (`getDay()` y `getHours()`, 109–111), no `Europe/Madrid`. La protección contra dobles disparos guarda la fecha en UTC (120–124).
  - Si la llamada lanza una excepción, solo se registra en el log y no se actualiza DynamoDB (148–150).
  - **No evita solapes:** si una ejecución tarda más de 60 s o hay varias instancias, dos ejecuciones pueden coincidir.
- **Entrada:** `req.isInternal` se activa en `api/middleware/auth.js` 12–36, solo para las rutas de `INTERNAL_SYNC_POST_PATHS` (`internalSync.js` 7–26), y `requireAnyPermission` lo deja pasar (144–156).

Para la tarjeta «Pedidos a proveedor» (`pedidos_proveedor`) hay que añadir:

- el elemento en `SYNC_ITEMS` y la entrada en `SYNC_ENDPOINTS`;
- la ruta en `INTERNAL_SYNC_POST_PATHS` y el permiso en `politica.js`;
- un **cerrojo propio** contra solapes: `enVuelo` en memoria más un cerrojo condicional en DynamoDB, porque el programador no lo da.

## 11. Riesgos

1. **Sobrescribir un documento de Ágora** si el número de la serie se repite. Por eso la serie MIAAL exclusiva y el contador solo hacia arriba.
2. **El precio del albarán pasa a ser el coste**, porque todos los almacenes tienen `PurchasePrice`.
3. Las pruebas P1–P4 están **sin confirmar**, sobre todo el cambio de formato y servir un pedido en borrador.
4. La lista de pedidos abiertos solo sale **barriendo días**: lo que caiga fuera de la ventana no se propone solo.
5. `Cif-index` puede no existir en AWS o tener empresas sin `gsi_cif`.
6. La programación usa la **hora del servidor**: si está en UTC, las horas de la tarjeta no son las de Madrid. Es el comportamiento actual y la tarjeta nueva lo heredará igual.
7. Tesseract trabaja en serie, así que un lote grande será lento. La lectura en segundo plano corre en el mismo proceso: si la API se reinicia, el lote queda en `leyendo` y lo recupera la tarea programada.
8. El albarán no aparece en la conciliación hasta la siguiente sincronización de compras.
9. **Fecha elegida frente a fecha impresa.** Si se confirma con un día muy distinto al impreso, el albarán cae en otro día de Ágora y de la conciliación. Mitigación: el aviso ámbar de la decisión 2.

## 12. Estado de lo pedido al usuario

| # | Qué | Estado |
|---|---|---|
| 1 | Crear la serie de albaranes de IGP en Ágora | Hecho: **MIAAL**. |
| 2 | Almacén, proveedor y artículo de prueba para P1–P4 | Pendiente. Bloquea el F. |
| 3 | Confirmar si un pedido «Servido parcialmente» se puede cerrar a mano | Pendiente. Bloquea el F. |
| 4 | Comprobar `Cif-index` en `igp_Empresas` | Se hace en el checkpoint A2. |
| 5 | Crear las tablas y GSI | Se detallan en el checkpoint A2 (`docs/tasks/albaranes-proveedor-tablas.md`). |
| 6 | Fecha del albarán en Ágora | Decidido: la elige el usuario, por defecto hoy (decisión 2). |
| 7 | Quién confirma | Decidido: solo la central (decisión 3). |
