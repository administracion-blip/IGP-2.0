# Albaranes de proveedor — plan del checkpoint C

Subida, separación y lectura. Tres pasos que se despliegan por separado: C1 (extracción sin cambio de comportamiento), C2 (backend) y C3 (pantallas). C3 necesita C2 en producción.

Decisiones tomadas:

1. **La lectura termina siempre en `para_revisar`.** Si falta el proveedor, se marca con un aviso `proveedor_*`, no con un estado. `sin_pedido` y `con_diferencias` los pone el checkpoint D.
2. **`pendiente_separacion` se reintenta solo** desde la sincronización programada, igual que `leyendo` y `error_lectura`, para recuperar un lote cortado por un reinicio de la API.
3. **Páginas y miniaturas se guardan en S3** al separar y se sirven con URL firmadas de 15 minutos dentro de los detalles. No hay endpoint de PNG al vuelo.

## C1 · Extracción compartida (sin cambio de comportamiento)

| Fichero | Contenido |
|---|---|
| `api/lib/documentos/pdfTexto.js` | `extractTextFromPdfWithPdfjs(buf)` (copia exacta). `extraerTextoPdfPorPagina(buf): string[]`, cada elemento `items.map(i => i.str).join(' ')`; la función anterior pasa a ser `paginas.map(p => p + '\n').join('')`, que da el mismo texto. `contarPaginasPdf(buf)`. |
| `api/lib/documentos/pdfRaster.js` | `renderPdfPagesToPngBuffers(buf, { maxPages = 1, incluirUltima = false })` idéntica (también devuelve `[]` si falla), `renderPdfFirstPageToPngBuffer(buf)`. Nueva `recorrerPaginasPdfPng(buf, onPagina(num, png), { escala = 2 })`, página a página, que **lanza** si falla. Comprobar los valores por defecto reales en `facturacion.js` antes de copiarlos. |
| `api/lib/documentos/tesseract.js` | `ocrWithTesseract`, `prewarmTesseractWorker`, `isTesseractWorkerReady`, misma cola y trabajador. `const Tesseract = createRequire(import.meta.url)('tesseract.js')` y leer `Tesseract.createWorker` en el momento de la llamada (sin desestructurar) para que siga funcionando el mock de `facturacionOcrFileKey.test.mjs`. |
| `api/routes/facturacion.js` | Importa desde `lib/documentos/`. Mantiene `export { isTesseractWorkerReady, prewarmTesseractWorker }` y el `prewarmTesseractWorker()` del arranque. `extractTextFromPdfBufferFallback` se queda. |
| `api/tests/documentosPdf.test.mjs` | PDF de 2 páginas con `jspdf`: por página devuelve 2 elementos y unidos dan el texto completo; `contarPaginasPdf` = 2; raster da 1 PNG por defecto y 2 con `maxPages: Infinity`. |

Debe pasar `npm test` en `api/`, en especial `facturacionOcrFileKey`, `ocrNumeroFactura`, `ocrIban`, `iaAjustesModelos` y `vencimientoProveedor`.

## C2 · Backend

### Módulos en `api/lib/albaranes/`

- `estados.js`: `ESTADOS`, `ESTADOS_EDITABLES = ['para_revisar','con_diferencias','sin_pedido','error_lectura']`, `hoyMadrid()`, `transicionAlbaran(albaranId, { desde, leyendoDesde?, set, remove })` con `UpdateCommand` condicional; devuelve `false` si falla la condición.
- `s3.js`: claves (abajo), `subir`, `bajar`, `urlFirmada(key, 900)` con el patrón de `api/lib/activos/s3.js` (o el que exista); toda lectura pasa por `validarClaveS3(key, ['albaranes/lotes/'])` de `api/lib/s3/claves.js`.
- `separacion.js` (puro): `datosPagina(texto) → { cif, numero, fecha }`, `agruparPaginas(paginasDeUnArchivo) → grupos[]`, `validarNuevaSeparacion(lote, albaranesActuales, grupos) → { grupos, quitadas, sinCambios, cambiados, nuevos, borrados }` (lanza 400/409).
- `cabecera.js` (puro): `extraerNumeroAlbaran(texto)` (etiquetas «albarán / alb. / nº albarán / nota de entrega»; si no, primer candidato de número de factura), `leerCabecera(textos[]) → { cifLeido, proveedorNombreLeido, numeroProveedor, numeroProveedorNorm, fechaProveedor, totalesLeidos }` con `parseTextoFacturaCompleto`, `pickProveedorCifExcluyendoReceptorFuerte` y `normalizeCif`. `numeroProveedorNorm` con `normDocProveedor` de `albaranesFaltantesComprobar.js`.
- `lineasIa.js`: `validarRespuestaLineas(texto) → { ok, lineas, totales, error }` (puro, sin dependencias); `leerLineasConIa(imagenes)` con `chatCompletion` de `api/lib/ia/openaiClient.js` (`responseFormat: 'json_object'`, modelo de lectura de los ajustes de IA, `timeoutMs` 120000), solo si `iaDisponible()`. Máximo 4 páginas, JPEG de 1600 px como máximo con `sharp`.
- `proveedor.js`: `proveedoresAgora()` (caché 10 min de `exportSuppliers()`, forma `{ supplierId, nombre, cif }`), `empresaPorCif(cif)` (`Query` sobre `Cif-index`, `gsi_cif`), `historialPorCif(cif)` (`Mes-Fecha-index` de `Igp_ComprasAProveedor`, últimos 3 meses, caché 10 min), `candidatosPorCif(cif)`, `resolverProveedor(cif) → { supplierId?, proveedorNombre?, empresaId?, motivo: 'unico'|'varios'|'ninguno'|'sin_cif' }`. Si el CIF resuelve a una sociedad del propio grupo (receptor), se descarta como proveedor cuando exista un campo fiable que lo marque.
- `store.js`: `crearLote`, `getLote`, `getAlbaran`, `getLineas` (`begins_with LINEA#`), `batchGetAlbaranes`, `batchGetLotes`, `listarBandeja({ warehouseId, estados, limite, cursor })`, `guardarLectura(albaranId, leyendoDesde, meta, lineas)` (borra las `LINEA#` anteriores; META condicional), `borrarAlbaran`, `guardarSeparacion`, `recalcularContadoresLote`, `aResumen(meta)` y `aDetalle(meta)` con lista blanca (nunca `PK`, `SK` ni `gsi_*`).
- `lectura.js`: `encolar(fn)` (cola en proceso, de una en una, `enVuelo: Set`), `procesarLote(loteId)`, `leerAlbaran(albaranId, leyendoDesde)`, `reintentarAlbaran(albaranId)`, `reintentarAtascados(albaranes, ctx) → number` (toma con transición condicional, encola y devuelve sin esperar).
- `syncPedidos.js`: `ESTADOS_REINTENTO = ['pendiente_separacion','leyendo','error_lectura']`; `pendiente_separacion` cuenta como atascado si `actualizadoEn` tiene 10 min o más.
- El router inyecta `reintentarLecturas: reintentarAtascados` en la llamada a `sincronizarPedidosProveedor` (evita la importación circular).

### Reglas de la lectura

**Subida** (dentro de la petición): cuenta páginas de cada PDF; PDF protegido o dañado → 400 sin escribir nada; más de `MAX_PAGINAS_LOTE = 60` → 400; sube los originales; crea el lote META (`estado: 'subido'`) y **un albarán marcador por fichero** en `pendiente_separacion` con todas sus páginas, `gsi_almacen`, `gsi_creado_en` y `fechaAlbaran = hoyMadrid()`; escribe `separacion`; responde 202 y lanza `setImmediate(() => encolar(() => procesarLote(loteId)))`.

**`procesarLote`**: toma el lote de forma condicional (`attribute_not_exists(separandoDesde) OR separandoDesde < ahora − 10 min`), estado `separando`, renueva `separandoDesde` tras cada página con condición de que siga siendo suyo. Solo procesa ficheros cuyo marcador esté en `pendiente_separacion` o en `error_lectura` con `faseError = 'separacion'`. Por página: rasteriza (PNG + miniatura JPEG 240 px a S3), texto embebido; si tiene menos de 50 caracteres sin espacios, Tesseract; guarda `.txt` y `datosPagina` en `paginasLeidas`. Una imagen es una página y su fichero es **un albarán**. Agrupado: en orden dentro de cada fichero, una página abre grupo si trae un nº distinto del del grupo o un CIF distinto del del grupo; si no (incluida la página sin datos), se une al anterior; la primera siempre abre. El primer grupo reutiliza el `albaranId` del marcador (`pendiente_separacion → leyendo`); los demás se crean en `leyendo` con `attribute_not_exists(PK)`. Al final `separacion`, `numAlbaranes`, `estado: 'separado'` y se borra `separandoDesde`; si fallan todos los ficheros, `estado: 'error'` con `motivoError`. Si falla un fichero, su marcador pasa a `error_lectura` con `faseError: 'separacion'`.

**`leerAlbaran`**: lee los `.txt`, `leerCabecera`, `resolverProveedor`, líneas con IA si `iaDisponible()` (si no o si falla: cero líneas y aviso), `totalesLeidos` de las regex o, si faltan, de la IA; escribe `gsi_doc_proveedor` con los helpers de `keys.js`; `estado: 'para_revisar'` y borra `leyendoDesde`, `motivoError`, `faseError`; recalcula contadores del lote. Una excepción deja `error_lectura` con `faseError: 'lectura'`. Sin texto **no** es error: `para_revisar` con aviso `sin_datos`.

**Avisos** (`{ tipo, nivel: 'ambar', texto }`): `proveedor_sin_cif`, `proveedor_no_encontrado`, `proveedor_varios`, `numero_no_leido`, `fecha_no_leida`, `ia_no_disponible`, `ia_fallo`, `totales_no_cuadran`, `paginas_ia_recortadas`, `sin_datos`.

**Líneas** desde la IA: `descripcionLeida`, `cantidadLeida`, `precioLeido`, `importeLeido`; `cantidad = cantidadLeida ?? 0`; `precio = precioLeido ?? (importe / cantidad si se puede) ?? 0`; máximo 999.

**Líneas del pedido precargadas:** en C no hay pedido, así que el albarán queda con cero líneas. Contrato para D: al vincular un albarán con `iaUsada !== true` y sin líneas, se precargan las del pedido.

### Claves S3

`nn` = `archivo + 1` con 2 dígitos; `ppp` = página con 3 dígitos.

| Contenido | Clave |
|---|---|
| Original | `albaranes/lotes/<loteId>/<nn>.<ext>` |
| Página | `albaranes/lotes/<loteId>/paginas/<nn>-<ppp>.png` |
| Miniatura | `albaranes/lotes/<loteId>/miniaturas/<nn>-<ppp>.jpg` |
| Texto | `albaranes/lotes/<loteId>/paginas/<nn>-<ppp>.txt` |

### Modelo de páginas

`PaginaRef = { archivo: <índice 0-based en lote.archivos>, pagina: <1-based> }`. El albarán META guarda `paginas: PaginaRef[]` en orden; el lote META guarda `separacion: [{ albaranId, paginas }]`, `archivos[]` (con `paginas` = nº de páginas) y `paginasLeidas: [{ archivo, pagina, cif, numero, fecha, ocr }]`. Atributos nuevos para `tablas.md`: lote `paginasLeidas` (L) y `separandoDesde` (S); albarán `faseError` (S).

## Contrato HTTP

Todo bajo `/api/albaranes-proveedor`. Primero el permiso; después `permiteAlmacen(req, warehouseId)` con el almacén del lote o albarán, como en `api/routes/mia.js` (403 con `MENSAJE_SIN_ACCESO_LOCAL`). Errores con `responderError` → `{ error }`: 400, 403, 404 («Albarán no encontrado» / «Lote no encontrado»), 409.

**`AlbaranResumen`**:

```json
{ "albaranId": "…", "loteId": "…", "warehouseId": "000001", "estado": "para_revisar",
  "motivoError": null, "faseError": null, "creadoEn": "ISO", "actualizadoEn": "ISO",
  "supplierId": "412", "proveedorNombre": "…", "proveedorManual": false,
  "cifLeido": "B18123456", "proveedorNombreLeido": "…",
  "numeroProveedor": "A-2026/01234", "fechaProveedor": "2026-11-27", "fechaAlbaran": "2026-11-29",
  "totalesLeidos": { "base": 120.5, "iva": 25.31, "total": 145.81 },
  "iaUsada": true, "numPaginas": 2,
  "avisos": [{ "tipo": "proveedor_varios", "nivel": "ambar", "texto": "…" }], "numAvisos": 1 }
```

**`LoteResumen`**: `{ loteId, warehouseId, estado, motivoError, creadoEn, creadoPorNombre, numPaginas, numAlbaranes, numLeidos, numError, progreso: { total, leidos, error, enCurso } }`.

**`PaginaVista`**: `{ archivo, pagina, miniaturaUrl, imagenUrl, cif, numero, fecha, ocr }`. Las URL valen `null` hasta que la página está rasterizada.

| Endpoint | Permiso | Entrada | Respuesta |
|---|---|---|---|
| `POST /lotes` | `albaranes.subir` | multipart: `archivos` (hasta 10; `multerPerfil('documento', { maxFicheros: 10 })` + `validarSubidas`) y `warehouseId` | **202** `{ ok, loteId, lote: LoteResumen, albaranes: AlbaranResumen[] }` |
| `GET /albaranes?warehouseId=&estado=a,b&limite=50&cursor=` | `albaranes.ver` | `estado` CSV validado; `limite` 50 por defecto, 200 máx. `Query` sobre `WarehouseId-CreadoEn-index`, más recientes primero, estado como `FilterExpression`. Cursor rechazado (400) si es de otro almacén. | `{ albaranes: AlbaranResumen[], cursor: string \| null, lotes: { [loteId]: LoteResumen } }`. Una página puede venir corta o vacía con cursor. |
| `GET /almacenes` | `albaranes.ver` | — | `{ almacenes: [{ warehouseId, nombre }] }` filtrado con `permiteAlmacen` |
| `GET /lotes/:loteId` | `albaranes.ver` | — | `{ lote: LoteResumen & { version, archivos: [{ indice, nombre, tipo, bytes, paginas, url }], separacion, paginasQuitadas, editable }, albaranes: AlbaranResumen[], paginas: PaginaVista[] }` |
| `GET /albaranes/:albaranId` | `albaranes.ver` | — | `{ albaran: AlbaranResumen & { empresaId, numeroProveedorNorm, paginas: PaginaRef[] }, lineas: [{ indice, descripcionLeida, cantidadLeida, precioLeido, importeLeido, cantidad, precio }], paginas: PaginaVista[], lote: { loteId, estado } }` |
| `PUT /lotes/:loteId/separacion` | `albaranes.subir` | `{ version, grupos: [{ albaranId \| null, paginas: PaginaRef[] }] }` | 200 con el mismo cuerpo que `GET /lotes/:loteId`; lanza las lecturas en segundo plano |
| `GET /albaranes/:id/proveedores-candidatos` | `albaranes.subir` | — | `{ cifLeido, motivo, candidatos: [{ supplierId, nombre, cif, origen: 'agora' \| 'historial', empresaId }] }` |
| `PUT /albaranes/:id/proveedor` | `albaranes.subir` | `{ supplierId }` (debe estar en `proveedoresAgora()`, si no 400; estado editable, si no 409) | `{ ok, albaran: AlbaranResumen }`. Fija `supplierId`, `proveedorNombre`, `proveedorManual: true`, `empresaId`; rehace `gsi_doc_proveedor`; quita avisos `proveedor_*`. No cambia el estado. |
| `POST /albaranes/:id/reintentar` | `albaranes.subir` | Solo desde `error_lectura`, o `leyendo` / `pendiente_separacion` atascados; si no, 409 | **202** `{ ok, albaranId, estado }` con el estado real en que queda: `'leyendo'`, o `'pendiente_separacion'` si `faseError = 'separacion'` (vuelve a separar el fichero) o si estaba pendiente de separar. El manual no tiene tope y pone `intentos` a 0. |
| `GET /proveedores?q=&limite=50` | `albaranes.subir` | `q` en nombre o CIF normalizado | `{ proveedores: [{ supplierId, nombre, cif }] }` |

Detalles de `GET /lotes/:loteId`: `version` = `actualizadoEn` del lote; `progreso` con `BatchGet` de los albaranes de `separacion`; `editable` = lote `separado` y todos sus albaranes en `ESTADOS_EDITABLES`, sin ninguno con `faseError = 'separacion'`.

**`PUT /lotes/:loteId/separacion`**: páginas existentes, sin repetir, ningún grupo vacío (se pueden mezclar ficheros); `albaranId` ajeno al lote → 400; lote no editable → 409; `version` distinta → 409 (condicional sobre `actualizadoEn`). Efecto: mismo id y mismas páginas en el mismo orden → no se toca; mismo id con otras páginas → `leyendo` con `leyendoDesde`, se borran líneas y datos leídos (salvo `supplierId`/`proveedorNombre` si `proveedorManual`) y se relee; `albaranId: null` → albarán nuevo en `leyendo`; albarán que ya no aparece → se borra con su META y sus `LINEA#`; página que no aparece → quitada. En la pantalla: separar parte un grupo (la primera parte conserva el id, la segunda va con `null`); unir conserva el id del primero.

## Máquina de estados

`T` = 10 minutos (`MINUTOS_LECTURA_ATASCADA`).

| De | A | Cuándo | Condición |
|---|---|---|---|
| — | `pendiente_separacion` | Subida (marcador por fichero) | `attribute_not_exists(PK)` |
| `pendiente_separacion` | `leyendo` | Fichero separado (primer grupo) | `estado = :pend`; `leyendoDesde = ahora` |
| — | `leyendo` | Grupos 2…n, o grupo nuevo al editar | `attribute_not_exists(PK)` |
| `pendiente_separacion` | `error_lectura` | Falla el fichero | `estado = :pend`; `faseError = separacion` |
| `leyendo` | `para_revisar` | Fin de la lectura | `estado = :leyendo AND leyendoDesde = :mio` |
| `leyendo` | `error_lectura` | Excepción | La misma; `faseError = lectura` |
| `error_lectura` | `leyendo` / reseparar | Reintento manual o automático | `estado = :err AND actualizadoEn = :visto` |
| `leyendo` atascado | `leyendo` (marca nueva) | `ahora − leyendoDesde ≥ T` o sin marca | `estado = :leyendo AND (leyendoDesde = :vieja OR attribute_not_exists(leyendoDesde))` |
| `pendiente_separacion` atascado | Reprocesar el lote | `actualizadoEn ≥ T` | En el lote: `attribute_not_exists(separandoDesde) OR separandoDesde < ahora − T` |
| Editable | `leyendo` o borrado | Editar la separación | `estado IN editables` y versión del lote |

Lote: `subido → separando → separado`, o `error` si fallan todos los ficheros.

## Tests (C2)

- `albaranesSeparacion.test.mjs`: agrupado y validación de la nueva separación.
- `albaranesLineasIa.test.mjs`: el validador.
- `albaranesRutas.test.mjs` (DynamoDB en memoria como `albaranesSyncPedidos.test.mjs`, S3 e IA falsos): 403 sin permiso y por almacén ajeno; 400 si el cursor es de otro almacén; 202 en la subida; 409 al editar mientras se lee; transición condicional que pierde.
- Ajustar `albaranesSyncPedidos.test.mjs` al nuevo `ESTADOS_REINTENTO`.

## C3 · Pantallas (solo `app/`)

| Fichero | Qué hace |
|---|---|
| `app/(app)/compras/_layout.tsx` | Añade la pantalla `albaranes-proveedor`. No se toca el menú ni `compras/index`. |
| `app/(app)/compras/albaranes-proveedor/_layout.tsx` | `Stack` con `index` y `lote/[loteId]`. |
| `app/lib/albaranesProveedor.ts` | Tipos del contrato y `ETIQUETA_ESTADO` / `COLOR_ESTADO` desde el theme. |
| `app/(app)/compras/albaranes-proveedor/index.tsx` | Bandeja. |
| `app/(app)/compras/albaranes-proveedor/lote/[loteId].tsx` | Subir y revisar la separación. |
| `app/components/albaranes/SelectorProveedorAlbaran.tsx` | Candidatos + `SelectorDesplegable` con búsqueda sobre `/proveedores`. |

**Bandeja**: sin `albaranes.ver`, vista de sin permiso. Selector de almacén (`GET /almacenes`), chips de estado de selección múltiple, lista (`TablaBasica` si permite ocultar crear/editar/borrar; si no, lista propia con el estilo de `compras-proveedor`; tarjetas en móvil). Columnas: creado y estado (con `motivoError`), proveedor o «Elegir proveedor», nº y fecha del proveedor, total leído, páginas, progreso del lote («3 de 5 leídos»). «Cargar más» con `cursor`. «Subir albaranes» con `albaranes.subir` (`expo-document-picker` múltiple, `FormData` sin `Content-Type`, abre `lote/[loteId]` al terminar). «Reintentar» en filas `error_lectura`.

**Separación**: miniaturas agrupadas por albarán (vertical: un grupo por fila; horizontal: lista y detalle lado a lado). «Separar desde aquí», «Unir con el anterior», «Quitar página» (`useConfirmar`, peligro). Edición local en borrador hasta «Guardar separación». Panel del albarán: cabecera leída, líneas leídas, avisos, «Elegir proveedor», «Reintentar». Refresco cada 4 s mientras haya albaranes en `pendiente_separacion` o `leyendo` o el lote esté `separando` (las URL firmadas se renuevan así). Edición bloqueada si no es `editable`.

## Riesgos

- **CIF del receptor:** el albarán lleva también el CIF de nuestra sociedad; puede proponerse como proveedor.
- **Tesseract compartido con facturación:** un lote escaneado grande retrasa el OCR de facturas. La cola de una en una lo limita.
- **HEIC:** si `sharp` no lo decodifica, `error_lectura` con «Formato HEIC no soportado, sube JPG».
- **Número de albarán:** el extractor está pensado para facturas; hay que probarlo con albaranes reales.
