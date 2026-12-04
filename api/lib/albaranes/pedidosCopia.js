/**
 * Lectura de la copia de pedidos de Ágora (`Igp_PedidosProveedorAgora`) para
 * el vínculo con los albaranes. Solo Get/Query por clave o índice, paginadas.
 *
 * Vigencia: un META no es vigente si su `fecha` cae en la ventana de la última
 * sincronización completa (`albaranes / estado_sync_pedidos`) y su
 * `sincronizadoEn` es anterior a ella (la sync no lo vio). Fuera de la ventana,
 * o sin ninguna sync completa, es vigente.
 */

import { GetCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import { docClient, tables } from '../db.js';
import { diaIso } from '../clavesIndice.js';
import {
  GSI_PROVEEDOR_FECHA,
  PREFIJO_LINEA,
  SK_META,
  normalizeSupplierId,
  normalizeWarehouseId,
  pkPedido,
} from './keys.js';

export const PK_ESTADO_SYNC = 'albaranes';
export const SK_ESTADO_SYNC = 'estado_sync_pedidos';
/** Días después de la fecha del albarán en que aún se buscan pedidos. */
export const DIAS_DESPUES = 3;

function sumarDias(dia, n) {
  const [y, m, d] = dia.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** `{ sincronizadoEn, desde, hasta, ejecucion }` de la última sync completa, o `null`. */
export async function leerEstadoSync() {
  const r = await docClient.send(new GetCommand({
    TableName: tables.ajustes,
    Key: { PK: PK_ESTADO_SYNC, SK: SK_ESTADO_SYNC },
  }));
  const it = r.Item;
  if (!it?.sincronizadoEn) return null;
  return { sincronizadoEn: it.sincronizadoEn, desde: it.desde, hasta: it.hasta, ejecucion: it.ejecucion };
}

export function esCopiaVigente(metaPedido, estadoSync) {
  if (!estadoSync?.sincronizadoEn || !estadoSync.desde || !estadoSync.hasta) return true;
  const fecha = diaIso(metaPedido?.fecha);
  if (!fecha || fecha < estadoSync.desde || fecha > estadoSync.hasta) return true;
  return String(metaPedido?.sincronizadoEn || '') >= estadoSync.sincronizadoEn;
}

/** Pendiente de servir, no `Delivered` y vigente. */
export function esPedidoAbierto(metaPedido, estadoSync) {
  return metaPedido?.pendiente === true
    && metaPedido?.status !== 'Delivered'
    && esCopiaVigente(metaPedido, estadoSync);
}

/**
 * Pedidos abiertos del proveedor y almacén con fecha entre `fechaRef − diasVentana`
 * y `fechaRef + 3`. Query sobre `Proveedor-Fecha-index`.
 * @returns {Promise<object[]>} META.
 */
export async function pedidosCandidatos({ supplierId, warehouseId, fechaRef, diasVentana }, estadoSync = null) {
  const s = normalizeSupplierId(supplierId);
  const wid = normalizeWarehouseId(warehouseId);
  const dia = diaIso(fechaRef);
  if (!s || !wid || !dia) return [];
  const desde = sumarDias(dia, -diasVentana);
  const hasta = `${sumarDias(dia, DIAS_DESPUES)}~`;
  const out = [];
  let lastKey = null;
  do {
    const r = await docClient.send(new QueryCommand({
      TableName: tables.pedidosProveedorAgora,
      IndexName: GSI_PROVEEDOR_FECHA,
      KeyConditionExpression: 'gsi_proveedor = :p AND gsi_fecha BETWEEN :a AND :b',
      ExpressionAttributeValues: { ':p': s, ':a': desde, ':b': hasta },
      ...(lastKey && { ExclusiveStartKey: lastKey }),
    }));
    for (const it of r.Items || []) {
      if (it.SK !== SK_META) continue;
      if (normalizeWarehouseId(it.warehouseId) !== wid) continue;
      if (!esPedidoAbierto(it, estadoSync)) continue;
      out.push(it);
    }
    lastKey = r.LastEvaluatedKey || null;
  } while (lastKey);
  return out;
}

/** META y líneas (en orden) del pedido, o `null` si no está en la copia. */
export async function getPedido(serie, numero) {
  const pk = pkPedido(serie, numero);
  if (!pk) return null;
  const items = [];
  let lastKey = null;
  do {
    const r = await docClient.send(new QueryCommand({
      TableName: tables.pedidosProveedorAgora,
      KeyConditionExpression: 'PK = :pk',
      ExpressionAttributeValues: { ':pk': pk },
      ...(lastKey && { ExclusiveStartKey: lastKey }),
    }));
    items.push(...(r.Items || []));
    lastKey = r.LastEvaluatedKey || null;
  } while (lastKey);
  const meta = items.find((it) => it.SK === SK_META);
  if (!meta) return null;
  const lineas = items
    .filter((it) => String(it.SK).startsWith(PREFIJO_LINEA))
    .sort((a, b) => String(a.SK).localeCompare(String(b.SK)));
  return { meta, lineas };
}

const nulo = (v) => (v === undefined || v === '' ? null : v);

function pendienteDe(l) {
  return Math.max(0, (Number(l.orderedQuantity) || 0) - (Number(l.deliveredQuantity) || 0));
}

/** PedidoVista (lista blanca). */
export function aPedidoVista(meta, lineas, estadoSync) {
  if (!meta) return null;
  return {
    serie: meta.serie,
    numero: Number(meta.numero),
    fecha: nulo(meta.fecha),
    status: nulo(meta.status),
    origen: nulo(meta.origen),
    supplierId: nulo(meta.supplierId),
    supplierName: nulo(meta.supplierName),
    warehouseId: nulo(meta.warehouseId),
    warehouseName: nulo(meta.warehouseName),
    importe: meta.importe ?? null,
    numLineas: Number(meta.numLineas) || 0,
    pendiente: meta.pendiente === true,
    sincronizadoEn: nulo(meta.sincronizadoEn),
    vigente: esCopiaVigente(meta, estadoSync),
    lineas: (lineas || []).map((l) => ({
      lineIndex: l.lineIndex,
      productId: nulo(l.productId),
      productName: nulo(l.productName),
      purchaseUnitId: nulo(l.purchaseUnitId),
      purchaseUnitName: nulo(l.purchaseUnitName),
      orderedQuantity: l.orderedQuantity ?? 0,
      deliveredQuantity: l.deliveredQuantity ?? 0,
      pendienteQuantity: pendienteDe(l),
      price: l.price ?? null,
      vatRate: l.vatRate ?? null,
    })),
  };
}
