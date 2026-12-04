# Albaranes de proveedor — plan del checkpoint F

Confirmar en Ágora y hacer visible el módulo. Hasta aquí el botón Confirmar no llama a la API.

**No se escribe el envío hasta tener los resultados de P1–P4.** Un cuerpo mal formado mueve stock y, si el número ya existe, Ágora sobrescribe el albarán. El script `api/scripts/pruebas-albaranes-agora.mjs` ya construye el cuerpo de prueba y no se ha ejecutado. Este plan fija lo que no depende de esas pruebas y deja marcadas las cuatro preguntas.

## Lo que ya está decidido

1. **Solo la central confirma.** `albaranes.confirmar` y `permiteAlmacen`. Un diálogo con `useConfirmar` antes de cada envío, también en el lote. La IA no confirma.
2. **Serie exclusiva.** Se lee de `albaranes_config` (`serie`, defecto `MIAAL`). Antes de reservar el número se consulta `exportWarehouses` y se rechaza si esa serie es `IncomingDeliveryNoteSerie` de algún almacén (AC, APLM, …). El mismo rechazo que el script de pruebas. No se usa el volcado `agora-warehouses-raw.json`.
3. **Número.** `reservarNumeroAlbaran`. Solo sube. Si Ágora rechaza el albarán, el número queda sin usar y no se reutiliza.
4. **Fecha.** `Date` es `fechaAlbaran` (la de la revisión). `fechaProveedor` no se envía. `SupplierDocumentNumber` es `numeroProveedor`.
5. **Sin totales.** No se envían `Totals` ni `TotalAmount`. `Invoiced: false`.
6. **Notas.** Cabecera: `Escaneado en IGP: <serie>-<número>`. Si hay incidencias abiertas, una línea por incidencia (`tipo` y comentario, recortada). En la línea, si la unidad no es la del pedido: `Pedido: <pedidoUnidadNombre>`.
7. **«Dar por servida»** no cierra la línea en Ágora. Se añade a las notas de cabecera (`Línea <n> dada por servida`). El pedido sigue «Servido parcialmente» hasta que alguien lo cierre en Ágora.
8. **Precio.** Se envía el de la línea revisada (`Price`, `DiscountRate`). Al tener éxito se escriben los `PRECIO#` que ya calculó la revisión (subida o bajada fuera de `toleranciaLevePct`), con `agoraSerie` y `agoraNumero`. El E no los escribe; el F sí.
9. **Líneas que se envían.** Las `LINEA#` con producto, unidad, cantidad > 0 y sin `bloqueada`. `Quantity` y `PurchaseUnitId` son los de la línea revisada, no los del pedido. `VatId`, `VatRate` y `SurchargeRate` salen de la línea (copiados del pedido en la revisión). Las faltas del META no se envían: no hay línea de cantidad 0.
10. **Enlace.** Si la línea tiene `pedidoLineIndex`, se manda `DeliveredOrder` con la serie y el número del pedido vinculado y ese `LineIndex`. Sin pedido, la línea va sin `DeliveredOrder`.
11. **Duplicado.** Si `duplicado` está puesto, no se confirma. Justo antes de enviar se repite la búsqueda en directo con `exportIncomingDeliveryNotes` del día de `fechaAlbaran`. Si aparece el mismo proveedor y número, 409 y no se reserva número.
12. **El pedido sigue abierto.** Si hay vínculo, se relee ese día en Ágora. Si el pedido no está o la línea ya no existe, 409. No se confirma contra la copia si la lectura en directo falla: se dice que Ágora no ha respondido y no se envía.

## Resultados de las pruebas (03/12/2026)

Almacén 1 (Almacén General), proveedor 126, artículo 3375, pedido PC-3829 (2 unidades), serie de prueba IGPT.

- **Tipo de serie.** Una serie que no sea de albaranes de entrada da HTTP 500 «La serie 'X' no es del tipo adecuado». No se importa nada. `MIAAL` tiene que existir en Ágora con ese tipo.
- **P3.** Pedido en `Draft`: HTTP 500 «Para servir cantidades en un pedido el estado debe ser distinto de Draft». No se importa nada. Hay que confirmar el pedido en Ágora antes.
- **P1.** IGPT-1, `Confirmed: false`, 1 unidad con `DeliveredOrder`: HTTP 200 con cuerpo vacío. La exportación devuelve el albarán igual, con `DeliveredOrder`. El pedido pasa a `PartialDelivery` y `DeliveredQuantity` 1.
- **P4.** IGPT-2, `Confirmed: true`, 1 unidad: HTTP 200 vacío. Se exporta con `Confirmed: true`. El pedido pasa a `Delivered` y `DeliveredQuantity` 2. `Confirmed` no cambia cómo se sirve el pedido.
- **P2.** Sin hacer: el artículo no tiene otro formato.

## Decisiones tras las pruebas

- Serie `MIAAL` (la de `albaranes_config`).
- Se envía `Confirmed: true`.
- Pedido vinculado en `Draft`: no se confirma. El botón lo explica.
- Mientras no se haga la P2, una línea enlazada al pedido con otra unidad que la del pedido no se confirma. El botón lo explica.
- Un HTTP 500 de Ágora con cuerpo de error es un fallo conocido (punto 6 de Estados), no un tiempo de espera.

## Lo que tenían que decir P1–P4

El cuerpo de partida es el del script (`construirAlbaran`): `DeliveredOrder: { Serie, Number, LineIndex }` y `Confirmed` según la prueba. Se cambia solo si el resultado lo contradice.

| Prueba | Si sale así | Qué hace el F |
|---|---|---|
| P1 | Ágora acepta `DeliveredOrder` y la exportación lo devuelve | Se envía ese objeto. |
| P1 | Lo rechaza o no lo devuelve | No se confirma nada enlazado. Se para y se revisa el cuerpo. |
| P2 | Acepta otra unidad y deja `DeliveredQuantity` en la unidad del pedido | Se envía la unidad del albarán, como ya está decidido. |
| P2 | Error | Una línea con `diferencia: formato` no se puede confirmar. El botón explica que Ágora no admite el cambio de unidad. |
| P3 | Un `Draft` se puede servir | Se sirve igual. |
| P3 | Ágora lo rechaza | No se confirma un pedido en borrador. El botón lo dice. |
| P4 | `Confirmed: true` mueve stock y deja el albarán confirmado, y `false` no | Se envía el valor que deje el albarán confirmado y el stock movido. La conciliación y la última compra tratan `Confirmed === true` como el albarán válido. |

## Estados

Solo se confirma un albarán en `listo_confirmar`, sin duplicado y sin línea bloqueada. El resto, 409.

1. Condición `estado = listo_confirmar` → `enviando`, con `enviandoDesde`. Si otro proceso se adelantó, 409 y no se reserva número.
2. Comprobaciones en directo (duplicado y pedido). Si fallan, se vuelve a `listo_confirmar` con el motivo y no se ha reservado número.
3. Se reserva el número. A partir de aquí el número es de este albarán aunque Ágora falle.
4. `POST /api/import/` con `{ IncomingDeliveryNotes: [nota] }`, mismo patrón que `purchaseOrdersImport.js` (token por entorno, tiempo límite, sin loguear el token). Un solo albarán por llamada.
5. Éxito: `creado_en_agora`, `agoraSerie`, `agoraNumero`, `confirmadoPor`, `confirmadoEn`, y los `PRECIO#`. El `PRECIO#` es idempotente por `SK`: si el estado ya es `creado_en_agora` y faltan, se reescriben sin volver a importar.
6. Fallo conocido (4xx, cuerpo de error): se vuelve a `listo_confirmar`, `motivoError` con el texto de Ágora, y el número queda gastado (`agoraNumeroReservado`, para no reutilizarlo). El siguiente intento reserva otro.
7. Tiempo de espera o respuesta ilegible: se queda en `enviando`. No se reserva otro número. El reintento exporta `serie-número` de ese día; si Ágora ya lo tiene, se cierra como éxito; si no está, se reenvía el mismo número.

`descartado`, `creado_en_agora` y `enviando` no se editan en la revisión (el E ya responde 409).

## Contrato HTTP

Base `/api/albaranes-proveedor`. Permiso `albaranes.confirmar` y luego `permiteAlmacen`.

| Método | Cuerpo | Respuesta |
|---|---|---|
| `POST …/albaranes/:id/confirmar` | `{ version }` | 200, la misma forma que el GET, con `agoraSerie` y `agoraNumero`. 409 si la versión, el estado o el duplicado no valen. |
| `POST …/confirmar` | `{ ids: string[] }` (máximo 20) | 200, `{ resultados: [{ albaranId, ok, error? }] }`. Cada id se confirma solo. Uno que falle no deshace los ya creados. |

El botón de la ficha se habilita con `listo_confirmar`, sin duplicado y sin bloqueada. El texto deja de ser «llega en el siguiente paso». Si hay duplicado, el botón sigue citándolo y no llama. En la bandeja, confirmar los marcados solo se pinta con `albaranes.confirmar`; pide confirmación con el recuento.

## Visible

Tarjeta «Albaranes de proveedor» en Compras, bloque «Pedidos a proveedores» (`app/(app)/compras/index.tsx`), permiso `albaranes.ver`, ruta `/compras/albaranes-proveedor`, icono `receipt-long`. Sin entrada propia en el menú lateral: la ruta ya cuelga de Compras y no hace falta tocarla en `modulos.ts`.

## Ficheros

Backend: `api/lib/albaranes/confirmar.js` (cuerpo, notas, comprobaciones en directo, transición) y `api/lib/agora/incomingDeliveryNotesImport.js` (el POST, sin lógica de albarán). Ruta en `api/routes/albaranesProveedor.js`. El contador no se toca salvo para guardar el número gastado en el META.

Frontend: habilitar el botón en `albaran/[albaranId].tsx`, la acción de lote en `compras/albaranes-proveedor/index.tsx`, y la tarjeta en `compras/index.tsx`. Llamadas en `app/lib/albaranesProveedor.ts`.

## Tests

Sin llamar a Ágora: el cliente de importación se sustituye.

- El cuerpo no lleva `Totals` ni `TotalAmount`. `Date` es `fechaAlbaran`. La nota de cabecera lleva la serie y el número. La línea con otra unidad lleva `Pedido: …`. Una falta del META no genera línea.
- `DeliveredOrder` solo si hay `pedidoLineIndex`, con serie, número y ese índice.
- Duplicado o línea bloqueada: 409 y el contador no se mueve.
- Serie igual a la de un almacén: 409 y el contador no se mueve.
- Ágora responde error: el estado vuelve a `listo_confirmar`, el número queda en `agoraNumeroReservado` y el siguiente reserva el siguiente.
- Tiempo de espera: se queda en `enviando`. El reintento, si la exportación ya trae ese número, cierra sin importar otra vez.
- Éxito: `creado_en_agora` y un `PRECIO#` por aviso fuera de tolerancia. Un segundo POST no importa otra vez.
- 403 sin `albaranes.confirmar` y por almacén ajeno.

## Fuera de este checkpoint

Devoluciones, firma, PDF dentro de Ágora y captura móvil. Cerrar a mano en Ágora un pedido «Servido parcialmente» sigue pendiente de comprobación: no cambia este envío.
