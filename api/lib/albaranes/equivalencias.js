/**
 * Equivalencia aprendida al revisar: qué producto y qué unidad de Ágora
 * corresponden a una descripción del proveedor. No guarda ratio (sale de
 * `Formatos` de `Igp_AgoraProducts`) ni toca el albarán.
 */

import { GetCommand, PutCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { batchGetTodos } from '../dynamo/lotes.js';
import { docClient, tables } from '../db.js';
import { esConflicto, expresionUpdate } from './estados.js';
import {
  codigoProveedor,
  normalizeProductId,
  pkEquivalencia,
  skEquivalencia,
  skEquivalenciaCodigo,
} from './keys.js';

const PK_PRODUCTO = 'GLOBAL';

function error(status, mensaje) {
  return Object.assign(new Error(mensaje), { status });
}

function texto(v) {
  return v == null ? '' : String(v).trim();
}

function formatoConRatio(producto, purchaseUnitId) {
  const id = texto(purchaseUnitId);
  const lista = Array.isArray(producto?.Formatos) ? producto.Formatos : [];
  const f = lista.find((x) => texto(x?.id ?? x?.Id) === id);
  if (!f) return null;
  const ratio = Number(f.ratio ?? f.Ratio);
  if (!Number.isFinite(ratio) || ratio <= 0) return null;
  return { id, nombre: texto(f.nombre ?? f.Name ?? f.name) || id, ratio };
}

async function leerProducto(productId) {
  const r = await docClient.send(new GetCommand({
    TableName: tables.agoraProducts,
    Key: { PK: PK_PRODUCTO, SK: productId },
  }));
  return r.Item || null;
}

async function leerEquivalencia(pk, sk) {
  const r = await docClient.send(new GetCommand({
    TableName: tables.equivalenciasProveedor,
    Key: { PK: pk, SK: sk },
  }));
  return r.Item || null;
}

/**
 * Crea o cambia la equivalencia. Con código escribe `COD#` y `DESC#`.
 * Sin código, solo `DESC#`. Si el ítem ya existía, conserva `creadoPor`,
 * `creadoEn` y `usos`, y cambia producto y formato.
 */
export async function guardarEquivalencia({
  supplierId, descripcion, codigo, productId, purchaseUnitId, usuarioId,
}) {
  const pk = pkEquivalencia(supplierId);
  const skDesc = skEquivalencia(descripcion);
  const skCod = skEquivalenciaCodigo(codigo);
  if (!pk) throw error(400, 'El albarán no tiene proveedor');
  if (!skDesc && !skCod) throw error(400, 'Indica la descripción');
  const pid = normalizeProductId(productId);
  const uid = texto(purchaseUnitId);
  if (!pid || !uid) throw error(400, 'Indica el producto y la unidad');
  const producto = await leerProducto(pid);
  const formato = formatoConRatio(producto, uid);
  if (!formato) throw error(400, 'Esa unidad no tiene ratio');
  const productName = texto(producto?.Name) || pid;
  const campos = {
    productId: pid,
    productName,
    purchaseUnitId: uid,
    purchaseUnitName: formato.nombre,
  };
  if (skCod) campos.codigoProveedor = codigoProveedor(codigo);
  const claves = [skCod, skDesc].filter(Boolean);
  let descripcionGuardada = texto(descripcion).slice(0, 500);
  for (const sk of claves) {
    const previa = await escribirClave(pk, sk, campos, {
      descripcion: sk === skDesc ? descripcionGuardada : '',
      usuarioId,
    });
    if (sk === skDesc && previa?.descripcion) descripcionGuardada = previa.descripcion;
  }
  return {
    descripcion: descripcionGuardada,
    codigoProveedor: campos.codigoProveedor || null,
    productId: pid,
    productName,
    purchaseUnitId: uid,
    purchaseUnitName: formato.nombre,
  };
}

async function escribirClave(pk, sk, campos, { descripcion, usuarioId }) {
  const existente = await leerEquivalencia(pk, sk);
  if (existente) {
    const u = expresionUpdate(campos);
    await docClient.send(new UpdateCommand({
      TableName: tables.equivalenciasProveedor,
      Key: { PK: pk, SK: sk },
      UpdateExpression: u.expr,
      ConditionExpression: 'attribute_exists(PK)',
      ExpressionAttributeNames: u.nombres,
      ExpressionAttributeValues: u.valores,
    }));
    return existente;
  }
  const item = {
    PK: pk,
    SK: sk,
    ...campos,
    creadoPor: usuarioId || 'desconocido',
    creadoEn: new Date().toISOString(),
  };
  if (descripcion) item.descripcion = descripcion;
  try {
    await docClient.send(new PutCommand({
      TableName: tables.equivalenciasProveedor,
      Item: item,
      ConditionExpression: 'attribute_not_exists(PK)',
    }));
  } catch (err) {
    if (!esConflicto(err)) throw err;
    return escribirClave(pk, sk, campos, { descripcion, usuarioId });
  }
  return null;
}

/** Equivalencias de este proveedor que casan con el código o la descripción de las líneas. */
export async function equivalenciasParaLineas(supplierId, lineas) {
  const pk = pkEquivalencia(supplierId);
  if (!pk) return [];
  const sks = new Set();
  for (const l of lineas || []) {
    const cod = skEquivalenciaCodigo(l?.codigoProveedor);
    const desc = skEquivalencia(l?.descripcionLeida);
    if (cod) sks.add(cod);
    if (desc) sks.add(desc);
  }
  if (!sks.size) return [];
  const items = await batchGetTodos(
    tables.equivalenciasProveedor,
    [...sks].map((SK) => ({ PK: pk, SK })),
  );
  return items.filter((it) => it?.productId).map((it) => ({
    codigo: String(it.SK).startsWith('COD#') ? String(it.SK).slice(4) : (it.codigoProveedor || ''),
    descripcion: it.descripcion || (String(it.SK).startsWith('DESC#') ? String(it.SK).slice('DESC#'.length) : ''),
    productId: String(it.productId),
    purchaseUnitId: it.purchaseUnitId ? String(it.purchaseUnitId) : '',
  }));
}
