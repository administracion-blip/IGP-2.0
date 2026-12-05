/**
 * Sincronización «Pedidos a proveedor»: copia los pedidos de Ágora de los últimos
 * `diasVentana` días en Igp_PedidosProveedorAgora. Solo lee de Ágora.
 *
 * - Un `exportPurchaseOrders(día)` por día, en serie (Ágora no filtra por almacén
 *   ni por estado). Un día que falla se cuenta y no aborta los demás.
 * - Por pedido: Put del META y de cada línea; las líneas que ya no vienen se
 *   borran. Volver a ejecutarla deja la tabla igual (idempotente).
 * - Si no ha fallado ningún día, guarda `albaranes / estado_sync_pedidos` (la
 *   ventana de la última sync completa, para la vigencia de la copia).
 * - Después rehace las propuestas de vínculo y reintenta los albaranes atascados
 *   en la lectura. Los motores se inyectan (el router pasa los reales, para no
 *   importar en círculo); por defecto no hacen nada.
 * - Sin solapes: `enVuelo` en memoria y cerrojo condicional en Igp_Ajustes
 *   (PK albaranes, SK cerrojo_pedidos_proveedor) con caducidad, que se renueva
 *   tras cada día y se suelta al terminar. Si al renovar ya es de otra
 *   ejecución, se abandona sin pasos posteriores y sin tocar el cerrojo ajeno.
 *
 * Solo Get/Query/Put/Delete por clave o índice: ningún Scan sobre las tablas
 * del módulo.
 */

import crypto from 'node:crypto';
import { DeleteCommand, PutCommand, QueryCommand, TransactWriteCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { docClient, tables } from '../db.js';
import { exportPurchaseOrders } from '../agora/client.js';
import { batchWriteTodos } from '../dynamo/lotes.js';
import { aplicarClavesGsi, diaIso } from '../clavesIndice.js';
import { normalizeCif } from '../empresaCif.js';
import { mensajeSeguro } from '../http/responderError.js';
import { SERIE_PEDIDO_MIA } from '../mia/contadorPedido.js';
import { listWarehouseIds } from '../mia/localAlmacen.js';
import { leerConfigAlbaranes } from './config.js';
import { MOTIVOS_PERMANENTES } from './estados.js';
import { PK_ESTADO_SYNC, SK_ESTADO_SYNC } from './pedidosCopia.js';
import {
  GSI_ALMACEN_CREADO,
  PREFIJO_LINEA,
  SK_META,
  clavesPedidoMeta,
  normalizeProductId,
  normalizeSupplierId,
  normalizeWarehouseId,
  pkPedido,
  skLineaPedido,
} from './keys.js';

export const PK_CERROJO = 'albaranes';
export const SK_CERROJO = 'cerrojo_pedidos_proveedor';
export const CERROJO_TTL_MS = 15 * 60 * 1000;
export const MENSAJE_EN_CURSO = 'Ya hay una sincronización de pedidos a proveedor en curso';

/** Un albarán en `leyendo` desde hace más de esto se da por atascado. */
export const MINUTOS_LECTURA_ATASCADA = 10;
/** Estados que pasan al motor de vínculo; qué se repropone lo decide el motor. */
export const ESTADOS_VINCULO = Object.freeze(['para_revisar', 'con_diferencias', 'sin_pedido', 'listo_confirmar']);
export const ESTADOS_REINTENTO = Object.freeze(['pendiente_separacion', 'leyendo', 'error_lectura']);
/** Reintentos automáticos por albarán (`intentos`); el manual no tiene tope. */
export const MAX_INTENTOS_AUTOMATICOS = 3;

/** Pausa entre días, como `purchases/sync`, para no saturar Ágora. */
const PAUSA_ENTRE_DIAS_MS = 150;

const DIA_MADRID = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Madrid',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

let enVuelo = null;

let fuentes = { exportPurchaseOrders, listarAlmacenes: listWarehouseIds };

/**
 * Sustituye Ágora y el listado de almacenes por defecto (pruebas de la ruta,
 * que no pasa opciones). Devuelve la función de restaurar.
 */
export function fijarFuentesSync(nuevas = {}) {
  const anterior = fuentes;
  fuentes = { ...fuentes, ...nuevas };
  return () => {
    fuentes = anterior;
  };
}

function texto(valor) {
  return valor == null ? '' : String(valor).trim();
}

function numero(valor) {
  if (valor == null || valor === '') return null;
  const n = typeof valor === 'number' ? valor : Number(String(valor).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

function redondear2(n) {
  return Math.round(n * 100) / 100;
}

/** Días `YYYY-MM-DD` de la ventana, del más antiguo a hoy (Madrid), ambos incluidos. */
export function diasVentana(ahora, dias) {
  const hoy = DIA_MADRID.format(ahora);
  const [y, m, d] = hoy.split('-').map(Number);
  const out = [];
  for (let i = dias - 1; i >= 0; i -= 1) {
    out.push(new Date(Date.UTC(y, m - 1, d - i)).toISOString().slice(0, 10));
  }
  return out;
}

function pedidosExport(data) {
  const raw = data?.PurchaseOrders ?? data?.purchaseOrders;
  if (!Array.isArray(raw)) throw new Error('Respuesta de Ágora sin PurchaseOrders');
  return raw;
}

function lineasExport(po) {
  const raw = po?.Lines ?? po?.lines;
  return Array.isArray(raw) ? raw : [];
}

/** Línea de Ágora → ítem LINEA#nnn. `null` si el índice no cabe en 3 dígitos. */
function itemLinea(pk, ln, posicion, sincronizadoEn) {
  const indiceRaw = ln?.Index ?? ln?.index ?? ln?.LineIndex ?? ln?.lineIndex;
  const lineIndex = numero(indiceRaw) ?? posicion;
  const sk = skLineaPedido(lineIndex);
  if (!sk) return null;
  const item = {
    PK: pk,
    SK: sk,
    lineIndex,
    productId: normalizeProductId(ln?.ProductId ?? ln?.productId),
    productName: texto(ln?.ProductName ?? ln?.productName),
    purchaseUnitId: texto(ln?.PurchaseUnitId ?? ln?.purchaseUnitId),
    purchaseUnitName: texto(ln?.PurchaseUnitName ?? ln?.purchaseUnitName),
    orderedQuantity: numero(ln?.OrderedQuantity ?? ln?.orderedQuantity) ?? 0,
    deliveredQuantity: numero(ln?.DeliveredQuantity ?? ln?.deliveredQuantity) ?? 0,
    sincronizadoEn,
  };
  const opcionales = {
    price: numero(ln?.Price ?? ln?.price),
    vatId: numero(ln?.VatId ?? ln?.vatId),
    vatRate: numero(ln?.VatRate ?? ln?.vatRate),
    surchargeRate: numero(ln?.SurchargeRate ?? ln?.surchargeRate),
  };
  for (const [k, v] of Object.entries(opcionales)) if (v != null) item[k] = v;
  return item;
}

/**
 * Pedido de Ágora → META + líneas. `null` si no tiene serie y número.
 * @returns {{ meta: object, lineas: object[] } | null}
 */
export function itemsPedido(po, dia, sincronizadoEn) {
  const serie = texto(po?.Serie ?? po?.serie);
  const num = texto(po?.Number ?? po?.number);
  const pk = pkPedido(serie, num);
  if (!pk) return null;

  const supplier = po?.Supplier ?? po?.supplier ?? {};
  const warehouse = po?.Warehouse ?? po?.warehouse ?? {};
  const fecha = diaIso(po?.Date ?? po?.date) || dia;
  const status = texto(po?.Status ?? po?.status);

  const vistos = new Set();
  const lineas = [];
  let repetidas = 0;
  lineasExport(po).forEach((ln, i) => {
    const item = itemLinea(pk, ln, i, sincronizadoEn);
    if (!item) return;
    if (vistos.has(item.SK)) {
      repetidas += 1;
      return;
    }
    vistos.add(item.SK);
    lineas.push(item);
  });
  if (repetidas > 0) {
    console.warn(`[albaranes/pedidos/sync] Pedido ${serie}-${num}: ${repetidas} líneas con Index repetido descartadas`);
  }

  let importe = 0;
  let quedaPorServir = false;
  for (const ln of lineas) {
    if (ln.price != null) importe += ln.orderedQuantity * ln.price;
    if (ln.deliveredQuantity < ln.orderedQuantity) quedaPorServir = true;
  }

  const meta = {
    PK: pk,
    SK: SK_META,
    serie,
    numero: Number(num),
    origen: serie.toUpperCase() === SERIE_PEDIDO_MIA ? 'MIA' : 'AGORA',
    fecha,
    status,
    supplierId: normalizeSupplierId(supplier.Id ?? supplier.id),
    warehouseId: normalizeWarehouseId(warehouse.Id ?? warehouse.id),
    numLineas: lineas.length,
    importe: redondear2(importe),
    pendiente: status !== 'Delivered' && quedaPorServir,
    sincronizadoEn,
  };
  const supplierName = texto(supplier.FiscalName ?? supplier.fiscalName ?? supplier.Name ?? supplier.name);
  const supplierCif = normalizeCif(supplier.Cif ?? supplier.cif);
  const warehouseName = texto(warehouse.Name ?? warehouse.name);
  if (supplierName) meta.supplierName = supplierName;
  if (supplierCif) meta.supplierCif = supplierCif;
  if (warehouseName) meta.warehouseName = warehouseName;
  aplicarClavesGsi(meta, clavesPedidoMeta({ supplierId: meta.supplierId, fecha, serie, numero: num }));
  return { meta, lineas };
}

/** SK de lo que ya hay guardado del pedido (META y líneas). */
async function clavesGuardadas(pk) {
  const sks = [];
  let lastKey = null;
  do {
    const r = await docClient.send(new QueryCommand({
      TableName: tables.pedidosProveedorAgora,
      KeyConditionExpression: 'PK = :pk',
      ExpressionAttributeValues: { ':pk': pk },
      ProjectionExpression: 'PK, SK',
      ...(lastKey && { ExclusiveStartKey: lastKey }),
    }));
    for (const it of r.Items || []) sks.push(String(it.SK));
    lastKey = r.LastEvaluatedKey || null;
  } while (lastKey);
  return sks;
}

/**
 * Escribe META y líneas de cada pedido y borra las líneas que ya no vienen.
 * @param {Array<{ meta: object, lineas: object[] }>} pedidos sin claves repetidas.
 * @returns {Promise<{ nuevos: number, actualizados: number, lineasBorradas: number }>}
 */
async function escribirPedidos(pedidos) {
  const items = [];
  const borrar = [];
  let nuevos = 0;
  let actualizados = 0;
  for (const r of pedidos) {
    const previos = await clavesGuardadas(r.meta.PK);
    if (previos.includes(SK_META)) actualizados += 1;
    else nuevos += 1;
    const actuales = new Set(r.lineas.map((l) => l.SK));
    for (const sk of previos) {
      if (sk.startsWith(PREFIJO_LINEA) && !actuales.has(sk)) borrar.push({ PK: r.meta.PK, SK: sk });
    }
    items.push(r.meta, ...r.lineas);
  }
  await batchWriteTodos(tables.pedidosProveedorAgora, items);
  for (const Key of borrar) {
    await docClient.send(new DeleteCommand({ TableName: tables.pedidosProveedorAgora, Key }));
  }
  return { nuevos, actualizados, lineasBorradas: borrar.length };
}

/** Guarda los pedidos de un día. Lanza si falla cualquier escritura. */
async function guardarDia(pedidos, dia, sincronizadoEn, resumen) {
  // Un mismo pedido repetido en la respuesta: vale el último (BatchWrite no
  // admite dos veces la misma clave).
  const porPk = new Map();
  for (const po of pedidos) {
    const r = itemsPedido(po, dia, sincronizadoEn);
    if (!r) {
      resumen.descartados += 1;
      continue;
    }
    r.meta.copiadoPor = 'sync';
    porPk.delete(r.meta.PK);
    porPk.set(r.meta.PK, r);
  }
  const escritos = await escribirPedidos([...porPk.values()]);
  resumen.leidos += porPk.size;
  resumen.nuevos += escritos.nuevos;
  resumen.actualizados += escritos.actualizados;
  resumen.lineasBorradas += escritos.lineasBorradas;
}

/**
 * Copia un pedido elegido en el buscador de Ágora (`copiadoPor: 'busqueda'`),
 * con la misma escritura que la sync.
 * @returns {Promise<{ meta: object, lineas: object[] } | null>} `null` si no tiene serie y número.
 */
export async function guardarPedidoSuelto(po, dia) {
  const r = itemsPedido(po, dia, new Date().toISOString());
  if (!r) return null;
  r.meta.copiadoPor = 'busqueda';
  await escribirPedidos([r]);
  return r;
}

/**
 * `albaranes / estado_sync_pedidos` tras una sync sin días con error, solo si
 * el cerrojo sigue siendo de esta ejecución.
 * @returns {Promise<object | null>} el estado guardado, o `null` si no se pudo.
 */
async function guardarEstadoSync(ejecucion, { sincronizadoEn, desde, hasta }) {
  const estado = { sincronizadoEn, desde, hasta, ejecucion };
  await docClient.send(new TransactWriteCommand({
    TransactItems: [
      {
        ConditionCheck: {
          TableName: tables.ajustes,
          Key: { PK: PK_CERROJO, SK: SK_CERROJO },
          ConditionExpression: 'ejecucion = :eje',
          ExpressionAttributeValues: { ':eje': ejecucion },
        },
      },
      { Put: { TableName: tables.ajustes, Item: { PK: PK_ESTADO_SYNC, SK: SK_ESTADO_SYNC, ...estado } } },
    ],
  }));
  return estado;
}

// ─── Candidatos de los pasos posteriores ───

/**
 * Albaranes META de los almacenes con `gsi_creado_en >= desde` y estado en `estados`.
 * Query sobre WarehouseId-CreadoEn-index, paginada.
 */
export async function listarAlbaranesPorEstado(almacenes, desde, estados) {
  const valores = { ':desde': desde };
  const marcadores = estados.map((e, i) => {
    valores[`:e${i}`] = e;
    return `:e${i}`;
  });
  const out = [];
  for (const almacen of almacenes) {
    let lastKey = null;
    do {
      const r = await docClient.send(new QueryCommand({
        TableName: tables.albaranesProveedor,
        IndexName: GSI_ALMACEN_CREADO,
        KeyConditionExpression: 'gsi_almacen = :a AND gsi_creado_en >= :desde',
        FilterExpression: `#estado IN (${marcadores.join(', ')})`,
        ExpressionAttributeNames: { '#estado': 'estado' },
        ExpressionAttributeValues: { ...valores, ':a': almacen },
        ...(lastKey && { ExclusiveStartKey: lastKey }),
      }));
      out.push(...(r.Items || []));
      lastKey = r.LastEvaluatedKey || null;
    } while (lastKey);
  }
  return out;
}

/** Sin pedido elegido a mano, ni «Sin pedido» del usuario, ni revisado. */
export function esCandidatoPropuesta(albaran) {
  return albaran?.pedido?.manual !== true && albaran?.sinPedido !== true && !albaran?.revisadoPor;
}

/**
 * `error_lectura`; `leyendo` sin marca o con la marca más vieja que el umbral;
 * `pendiente_separacion` sin tocar desde hace más que el umbral (lote cortado).
 *
 * Para el reintento automático (por defecto) queda fuera el `error_lectura`
 * que ya lleva `MAX_INTENTOS_AUTOMATICOS` o con error permanente de formato.
 * `intentos` solo cuenta reintentos desde `error_lectura`: un `leyendo` o
 * `pendiente_separacion` atascado (cola larga, reinicio) se retoma siempre.
 * Con `{ manual: true }` solo cuenta el estado y el tiempo.
 */
export function esLecturaAtascada(albaran, ahoraMs, { manual = false } = {}) {
  if (albaran?.estado === 'error_lectura') {
    if (manual) return true;
    if ((Number(albaran.intentos) || 0) >= MAX_INTENTOS_AUTOMATICOS) return false;
    return !MOTIVOS_PERMANENTES.includes(albaran.motivoError);
  }
  const umbral = MINUTOS_LECTURA_ATASCADA * 60 * 1000;
  if (albaran?.estado === 'pendiente_separacion') {
    const t = Date.parse(albaran.actualizadoEn || '');
    return !Number.isFinite(t) || ahoraMs - t >= umbral;
  }
  if (albaran?.estado !== 'leyendo') return false;
  const desde = Date.parse(albaran.leyendoDesde || '');
  return !Number.isFinite(desde) || ahoraMs - desde >= umbral;
}

async function pasoPosterior(nombre, fn, albaranes, ctx, resumen, { aunVacio = false } = {}) {
  if (!albaranes.length && !aunVacio) return 0;
  try {
    const n = Number(await fn(albaranes, ctx));
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch (err) {
    console.warn(`[albaranes/pedidos/sync] Error en ${nombre}:`, err?.message || err);
    resumen.errores.push({ paso: nombre, error: mensajeSeguro(err, `Error en ${nombre}`) });
    return 0;
  }
}

// ─── Cerrojo ───

async function tomarCerrojo(ejecucion, ahoraMs) {
  try {
    await docClient.send(new PutCommand({
      TableName: tables.ajustes,
      Item: {
        PK: PK_CERROJO,
        SK: SK_CERROJO,
        ejecucion,
        iniciadoEn: new Date(ahoraMs).toISOString(),
        expiraEn: new Date(ahoraMs + CERROJO_TTL_MS).toISOString(),
      },
      ConditionExpression: 'attribute_not_exists(PK) OR expiraEn < :ahora',
      ExpressionAttributeValues: { ':ahora': new Date(ahoraMs).toISOString() },
    }));
    return true;
  } catch (err) {
    if (err?.name === 'ConditionalCheckFailedException') return false;
    throw err;
  }
}

/**
 * Alarga la caducidad mientras la ejecución sigue viva.
 * `'perdido'` si el cerrojo ya es de otra ejecución (o lo han borrado);
 * `'duda'` si no se ha podido hablar con DynamoDB, que no para la ejecución.
 * @returns {Promise<'mio' | 'perdido' | 'duda'>}
 */
async function renovarCerrojo(ejecucion) {
  try {
    await docClient.send(new UpdateCommand({
      TableName: tables.ajustes,
      Key: { PK: PK_CERROJO, SK: SK_CERROJO },
      UpdateExpression: 'SET expiraEn = :exp',
      ConditionExpression: 'ejecucion = :eje',
      ExpressionAttributeValues: {
        ':exp': new Date(Date.now() + CERROJO_TTL_MS).toISOString(),
        ':eje': ejecucion,
      },
    }));
    return 'mio';
  } catch (err) {
    if (err?.name === 'ConditionalCheckFailedException') return 'perdido';
    console.warn('[albaranes/pedidos/sync] No se pudo renovar el cerrojo:', err?.message || err);
    return 'duda';
  }
}

async function soltarCerrojo(ejecucion) {
  try {
    await docClient.send(new DeleteCommand({
      TableName: tables.ajustes,
      Key: { PK: PK_CERROJO, SK: SK_CERROJO },
      ConditionExpression: 'ejecucion = :eje',
      ExpressionAttributeValues: { ':eje': ejecucion },
    }));
  } catch (err) {
    // Si ya no es nuestro (caducó y otro lo tomó), no se toca.
    if (err?.name !== 'ConditionalCheckFailedException') {
      console.warn('[albaranes/pedidos/sync] No se pudo soltar el cerrojo:', err?.message || err);
    }
  }
}

export const MENSAJE_CERROJO_PERDIDO = 'Se perdió el cerrojo: otra ejecución tomó el relevo';

function omitidoEnCurso() {
  return { ok: true, omitido: 'en_curso', mensaje: MENSAJE_EN_CURSO };
}

export function mensajeResumen(r) {
  const partes = [];
  if (r.leidos === 0) partes.push(`Sin pedidos en los últimos ${r.dias} días`);
  else partes.push(`${r.leidos} pedidos: ${r.nuevos} nuevos, ${r.actualizados} actualizados`);
  if (r.lineasBorradas > 0) partes.push(`${r.lineasBorradas} líneas borradas`);
  if (r.propuestasRehechas > 0) partes.push(`${r.propuestasRehechas} propuestas rehechas`);
  if (r.reintentados > 0) partes.push(`${r.reintentados} albaranes reintentados`);
  if (r.diasConError > 0) partes.push(`${r.diasConError} de ${r.dias} días con error`);
  return partes.join(' · ');
}

async function ejecutar(opts) {
  const exportar = opts.exportPurchaseOrders || fuentes.exportPurchaseOrders;
  const listarAlmacenes = opts.listarAlmacenes || fuentes.listarAlmacenes;
  const rehacerPropuestas = opts.rehacerPropuestas || (async () => 0);
  const reintentarLecturas = opts.reintentarLecturas || (async () => 0);
  const pausaMs = opts.pausaEntreDiasMs ?? PAUSA_ENTRE_DIAS_MS;
  const ahora = opts.ahora ? new Date(opts.ahora) : new Date();
  const ahoraMs = ahora.getTime();

  const ejecucion = crypto.randomUUID();
  if (!(await tomarCerrojo(ejecucion, Date.now()))) return omitidoEnCurso();

  let cerrojoPerdido = false;
  try {
    const config = await leerConfigAlbaranes();
    const dias = diasVentana(ahora, config.diasVentana);
    const sincronizadoEn = new Date(ahoraMs).toISOString();
    const resumen = {
      leidos: 0,
      nuevos: 0,
      actualizados: 0,
      lineasBorradas: 0,
      descartados: 0,
      diasConError: 0,
      propuestasRehechas: 0,
      reintentados: 0,
      errores: [],
    };

    for (let i = 0; i < dias.length; i += 1) {
      const dia = dias[i];
      try {
        const pedidos = pedidosExport(await exportar(dia));
        await guardarDia(pedidos, dia, sincronizadoEn, resumen);
      } catch (err) {
        resumen.diasConError += 1;
        resumen.errores.push({ dia, error: mensajeSeguro(err, 'Error al sincronizar el día') });
        console.warn('[albaranes/pedidos/sync] Error en', dia, ':', err?.message || err);
      }
      if ((await renovarCerrojo(ejecucion)) === 'perdido') {
        cerrojoPerdido = true;
        break;
      }
      if (pausaMs > 0 && i < dias.length - 1) await new Promise((r) => setTimeout(r, pausaMs));
    }

    if (cerrojoPerdido) {
      console.warn('[albaranes/pedidos/sync] Cerrojo perdido; se abandona la ejecución');
      const { errores, descartados, ...cuenta } = resumen;
      return {
        ok: false,
        ...cuenta,
        mensaje: MENSAJE_CERROJO_PERDIDO,
        error: MENSAJE_CERROJO_PERDIDO,
        ...(errores.length > 0 && { errores }),
      };
    }

    let estadoSync = null;
    if (resumen.diasConError === 0 && dias.length > 0) {
      try {
        estadoSync = await guardarEstadoSync(ejecucion, { sincronizadoEn, desde: dias[0], hasta: dias.at(-1) });
      } catch (err) {
        console.warn('[albaranes/pedidos/sync] No se pudo guardar el estado de la sync:', err?.message || err);
        resumen.errores.push({ paso: 'estado_sync', error: mensajeSeguro(err, 'Error guardando el estado de la sincronización') });
      }
    }

    // Candidatos de los pasos posteriores: albaranes creados dentro de la ventana.
    try {
      const desde = new Date(ahoraMs - config.diasVentana * 86_400_000).toISOString();
      const almacenes = [...new Set((await listarAlmacenes()).map(normalizeWarehouseId))]
        .filter((w) => w && w !== '000000');
      const ctx = { ahora, config, ejecucion, ...(estadoSync && { estadoSync }) };
      const paraVinculo = await listarAlbaranesPorEstado(almacenes, desde, ESTADOS_VINCULO);
      resumen.propuestasRehechas = await pasoPosterior('propuestas', rehacerPropuestas, paraVinculo, ctx, resumen);
      const enReintento = await listarAlbaranesPorEstado(almacenes, desde, ESTADOS_REINTENTO);
      const atascados = enReintento.filter((a) => esLecturaAtascada(a, ahoraMs));
      // Lotes de todos los albaranes aún sin leer, sin filtrar por intentos ni
      // atasco: el motor decide por el propio lote si quedó cortado.
      const lotesPorRevisar = [...new Set(enReintento.map((a) => a.loteId).filter(Boolean))];
      resumen.reintentados = await pasoPosterior(
        'reintentos',
        reintentarLecturas,
        atascados,
        { ...ctx, lotesPorRevisar },
        resumen,
        { aunVacio: lotesPorRevisar.length > 0 },
      );
    } catch (err) {
      console.warn('[albaranes/pedidos/sync] Error buscando albaranes pendientes:', err?.message || err);
      resumen.errores.push({ paso: 'albaranes', error: mensajeSeguro(err, 'Error buscando albaranes pendientes') });
    }

    const ok = resumen.diasConError < dias.length;
    const { errores, descartados, ...cuenta } = resumen;
    const salida = {
      ok,
      ...cuenta,
      mensaje: mensajeResumen({ ...resumen, dias: dias.length }),
      ...(descartados > 0 && { descartados }),
      ...(errores.length > 0 && { errores }),
    };
    if (!ok) salida.error = salida.mensaje;
    return salida;
  } finally {
    // Perdido: el cerrojo es de otra ejecución y no se toca.
    if (!cerrojoPerdido) await soltarCerrojo(ejecucion);
  }
}

/**
 * @param {{
 *   exportPurchaseOrders?: (dia: string) => Promise<unknown>,
 *   listarAlmacenes?: () => Promise<string[]>,
 *   rehacerPropuestas?: (albaranes: object[], ctx: object) => Promise<number>,
 *   reintentarLecturas?: (albaranes: object[], ctx: object) => Promise<number>,
 *   ahora?: Date | string,
 *   pausaEntreDiasMs?: number,
 * }} [opts]
 */
export async function sincronizarPedidosProveedor(opts = {}) {
  if (enVuelo) return omitidoEnCurso();
  enVuelo = ejecutar(opts);
  try {
    return await enVuelo;
  } finally {
    enVuelo = null;
  }
}
