# Albaranes de proveedor — plan del checkpoint E

Revisión del albarán frente al pedido. El servidor recalcula en unidad base y es la fuente de la verdad. No se escribe en Ágora ni ningún ítem `PRECIO#` (eso es el F).

Decisiones tomadas:

1. **Las faltas van en el META**, no en una línea de cantidad 0. `decisionFalta` en la `LINEA#` solo si esa línea cubre el pedido y se queda corta.
2. **`listo_confirmar` gana a `con_diferencias`.** Si no hay línea bloqueada, hay proveedor y número, y cada línea del pedido con pendiente está cubierta, el estado es `listo_confirmar` aunque haya diferencia de precio, cantidad o sustitución.
3. **Escritura de líneas:** una `TransactWrite` si cabe en 100 operaciones, condicionada a `actualizadoEn = version`. Si no cabe: el cerrojo pone `revisionMarca` y no cambia `actualizadoEn`; se escriben las nuevas y solo después se borran las que sobran; el cierre (estado, `revisadoPor`, versión nueva) va condicionado a la marca y a la versión. Si el lote falla, la versión no se mueve. Un reintento con la misma versión antes de 2 minutos responde 409, salvo que el cuerpo lleve `reintentar: true`. No usar `reemplazarLineas`.

## Comparación

`cantidadBase = cantidad × ratio` y `precioBase = precio ÷ ratio`. El ratio es `Formatos[].ratio` de `Igp_AgoraProducts` para esa `purchaseUnitId` (`{ id, nombre, ratio }`). Sin formato o sin ratio > 0, la línea queda `bloqueada`.

En el pedido, lo que hay que cubrir es lo pendiente: `(orderedQuantity − deliveredQuantity) × ratio` de la unidad del pedido. Precio de referencia: `price ÷ ratio` de esa unidad. Si la unidad del pedido no tiene ratio, la línea de albarán enlazada queda `bloqueada` / `formato_inexistente`.

`pedidoLineIndex` solo vale si el `productId` es el de esa línea del pedido. Si no, 400. Si el cliente no manda índice, se empareja uno a uno por `productId` (primero la misma unidad). Un índice no puede estar en dos líneas.

Una sola `diferencia` por línea, en este orden:

| Situación | `diferencia` | `bloqueada` |
|---|---|---|
| Sin formato o sin ratio | `formato_inexistente` | `true` |
| Sin `productId` | `no_pedido` | `true` |
| Sin línea de pedido (hay pedido) | `no_pedido` | `false` |
| Mismo producto, otra unidad que existe | `formato` | `false` |
| Misma unidad y la base no cuadra (±0,001) | `cantidad` | `false` |
| Misma unidad y el €/base se sale de la tolerancia | `precio` | `false` |
| Resto, o no hay pedido | `ninguna` | `false` |

Sin pedido no se marca `no_pedido`. `formato` no cuenta como diferencia a efectos de estado. Si `cantidadBase` se queda corta, `decisionFalta` en esa línea (`servida` o `pendiente`; por defecto `pendiente`).

Línea de pedido con pendiente > 0 y ninguna línea de albarán: entra en `faltas` del META, `{ pedidoLineIndex, decisionFalta: 'servida'|'pendiente', sustituye: boolean }`. Por defecto `pendiente` y `sustituye: false`. Con `sustituye: true`, la falta es `sustituye` y la línea nueva, `no_pedido`.

**Estado al guardar:**

| Condición | `estado` |
|---|---|
| Sin bloqueada, hay `supplierId` y `numeroProveedor`, y cada línea de pedido con pendiente tiene línea de albarán o falta con `decisionFalta` | `listo_confirmar` |
| Si no, y alguna línea tiene `diferencia` distinta de `ninguna` y de `formato`, o alguna falta es `cantidad` o `sustituye`, o hay bloqueada | `con_diferencias` |
| Si no, y `sinPedido` o no hay pedido | `sin_pedido` |
| Resto | `para_revisar` |

`sinPedido` se conserva aunque el estado pase a `listo_confirmar`. Se pone `revisadoPor`. No se toca `leyendo`, `pendiente_separacion`, `error_lectura`, `enviando`, `creado_en_agora` ni `descartado` (409).

**Avisos** (se calculan; no se escriben `PRECIO#`):

- Precio, por `productId`: referencia = `pedidoPrecioBase` si hay enlace; si no, `Price / ratio` de `queryUltimaCompraPorProductos(productIds, { warehouseId })`. `variacionPct = (precioBase − ref) / ref × 100`. Si `|variacionPct| ≤ toleranciaLevePct` (1), nada. Subida `nivel: 'aviso'`, bajada `nivel: 'info'`. `motivo: 'formato'` si la línea es `formato`; si no, `'tarifa'`.
- Total: `suma = Σ cantidad × precio × (1 − descuentoPct/100)`. Impreso = `totalesLeidos.base`, o `totalesLeidos.total` si no hay base. Si `|suma − impreso| ≤ toleranciaCuadraEur` (5), nada. Si no, aviso «Posible lectura errónea».
- Fecha: `|fechaAlbaran − fechaProveedor| > diasAvisoFecha` (7 no avisa, 8 sí). No bloquea. Se reescribe el aviso `fecha_separada` y se conservan `pedido_no_visto` y `pedido_cerrado`.

## Contrato HTTP

Base `/api/albaranes-proveedor`. Error `{ error }`. 403 si el almacén real del albarán no es del usuario. 409 si `version ≠ actualizadoEn` o el estado no es editable: «El albarán ha cambiado mientras lo editabas: recárgalo».

**PUT `/albaranes/:albaranId/revision`** — `albaranes.subir`

```text
{
  version, fechaAlbaran, numeroProveedor,
  lineas: [{ descripcionLeida, cantidadLeida, precioLeido, importeLeido,
             productId, purchaseUnitId, cantidad, precio, descuentoPct,
             pedidoLineIndex, decisionFalta, precargada }],
  faltas: [{ pedidoLineIndex, decisionFalta, sustituye }]
}
```

`fechaAlbaran` obligatoria (`YYYY-MM-DD`). `numeroProveedor: ''` lo quita, y también `gsi_doc_proveedor`. El orden del array es el orden del albarán. Tope 999. El servidor pone nombres, ratios, bases, `diferencia`, `bloqueada` y los campos del pedido. `manual: true`. El IVA se copia de la línea del pedido si el índice coincide. `fechaProveedor` no se edita aquí. Si cambian número o fecha, se vuelve a comprobar el duplicado.

Respuesta 200 = el mismo cuerpo que el GET, ampliado:

```text
{
  albaran,          // + revisadoPor, numIncidencias, faltas
  lineas: [{ ... , ratioBase, cantidadBase, precioBase, descuentoPct,
             pedidoCantidadBase, pedidoPrecioBase, pedidoUnidadNombre,
             diferencia, bloqueada, manual, decisionFalta, equivalenciaAplicada,
             pedirEquivalencia,
             comparacion: { deltaCantidadBase, deltaPrecioPct, texto } }],
  paginas, lote, pedidoVinculado,
  incidencias: [{ n, tipoIncidencia, lineaIndice, productId, comentario, estado,
                  supplierId, warehouseId, albaranFecha, creadoPor, creadoEn,
                  cerradoPor, cerradoEn }],
  faltas: [{ pedidoLineIndex, decisionFalta, sustituye, diferencia,
             productId, productName, cantidadBasePedida, cantidadBaseServida }],
  comparacion: {
    avisosPrecio: [{ productId, productName, precioReferenciaBase, precioNuevoBase,
                     variacionPct, referencia, motivo, nivel, texto }],
    avisoTotal: { suma, impreso, diferencia, texto } | null,
    avisoFecha: { dias, texto } | null,
    puedeListo, motivosNoListo
  }
}
```

Lista blanca. Nada de ítem Dynamo en bruto. El GET también devuelve esta forma, sin escribir.

**Incidencias** — `albaranes.subir`. Hace falta `supplierId` (si no, 400). Tipos: `no_recibido | cantidad_incorrecta | producto_defectuoso | precio_incorrecto | otro`. Comentario obligatorio, máximo 500. `SK INC#001…`. `gsi_proveedor = INC#<supplierId>`, `gsi_fecha = <fechaAlbaran>#<albaranId>#<nnn>`. Cada escritura en `TransactWrite` con la `version`, y actualiza `numIncidencias` y `actualizadoEn`.

| Método | Cuerpo | Respuesta |
|---|---|---|
| `POST …/incidencias` | `{ version, tipoIncidencia, comentario, lineaIndice?, productId? }` | 200, el GET. `estado: abierta` |
| `PATCH …/incidencias/:n` | `{ version, tipoIncidencia?, comentario?, estado? }` | 200, el GET |
| `DELETE …/incidencias/:n` | `{ version }` | 200, el GET |

**PUT `…/albaranes/:id/equivalencia`** — `albaranes.subir`. No usa la versión del albarán.

```text
{ descripcion, productId, purchaseUnitId }
→ { equivalencia: { descripcion, productId, productName, purchaseUnitId, purchaseUnitName } }
```

`PK SUPPLIER#<supplierId>`, `SK DESC#` + `normalizarDescripcion`. Sin ratio. 400 si esa unidad no tiene ratio. Si ya existía, se cambian producto y unidad y se conservan `creadoPor`, `creadoEn` y `usos`.

**Catálogo.** No hay endpoint nuevo. El selector usa el catálogo de productos Ágora que ya carga la app (`GET /api/agora/products`, con `Formatos`) y filtra por texto en cliente.

Atributo nuevo en `tablas.md` §2.4: `faltas` (L) en el META del albarán, y `revisionMarca` (S) solo durante el guardado largo.

## Ficheros

Backend: `api/lib/albaranes/revision.js`, `incidencias.js`, `equivalencias.js`; ampliar `store.js` y `routes/albaranesProveedor.js`.

Frontend: tipos y llamadas en `app/lib/albaranesProveedor.ts`; la pantalla `albaran/[albaranId].tsx`; componentes `LineasRevision`, `SelectorProductoFormato`, `EquivalenciaLinea`, `FaltasPedido`, `IncidenciasAlbaran`. `albaranes.ver` deja todo en solo lectura. `albaranes.subir` edita. El botón Confirmar solo se pinta con `albaranes.confirmar`, deshabilitado, con «La confirmación en Ágora llega en el siguiente paso». Si hay duplicado, el botón lo cita. No llama a la API. Avisos con `AyudaDesplegable`. El detalle de cada línea se despliega bajo la fila. Fecha con `InputFecha`. Confirmaciones con `useConfirmar`.

## Tests

- `albaranesRevision.test.mjs` (puro): 1 × Lata 3,2 kg a 6,40 € contra 3 × Lata 1 kg a 2,50 € da `formato`, 3,2 kg a 2 €/kg contra 3 kg a 2,50 €/kg, y aviso `motivo: 'formato'`. Misma unidad: +1 % no avisa; por encima, subida `aviso` y bajada `info`. Total a 5 € no avisa; a 5,01 sí. Fecha a 7 días no; a 8 sí. Sin ratio → bloqueada y no listo. Sustitución. Solo `formato` no pone `con_diferencias`. Con proveedor, número y pedido cubierto → `listo_confirmar` aunque haya `precio`. Sin número, no.
- Ampliar `albaranesRutas.test.mjs`: 403 sin permiso y por almacén ajeno; 409 por versión y por estado cerrado; el PUT pone `revisadoPor` y no escribe `PRECIO#`; incidencia sin comentario 400; equivalencia sin ratio 400; el GET trae `comparacion`.
