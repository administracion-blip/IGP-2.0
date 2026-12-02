/**
 * Equivalencia aprendida al revisar: qué producto y qué unidad de Ágora
 * corresponden a una descripción del proveedor. No guarda ratio (sale de
 * `Formatos` de `Igp_AgoraProducts`) ni toca el albarán.
 */

import { GetCommand, PutCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { docClient, tables } from '../db.js';
import { esConflicto, expresionUpdate } from './estados.js';
import {
  normalizeProductId,
  pkEquivalencia,
  skEquivalencia,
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
 * Crea o cambia la equivalencia. Si ya existía, conserva `creadoPor`,
 * `creadoEn`, `usos` y la descripción tal cual se guardó la primera vez.
 */
export async function guardarEquivalencia({ supplierId, descripcion, productId, purchaseUnitId, usuarioId }) {
  const pk = pkEquivalencia(supplierId);
  const sk = skEquivalencia(descripcion);
  if (!pk) throw error(400, 'El albarán no tiene proveedor');
  if (!sk) throw error(400, 'Indica la descripción');
  const pid = normalizeProductId(productId);
  const uid = texto(purchaseUnitId);
  if (!pid || !uid) throw error(400, 'Indica el producto y la unidad');
  const producto = await leerProducto(pid);
  const formato = formatoConRatio(producto, uid);
  if (!formato) throw error(400, 'Esa unidad no tiene ratio');
  const productName = texto(producto?.Name) || pid;
  const existente = await leerEquivalencia(pk, sk);
  if (existente) {
    const u = expresionUpdate({
      productId: pid,
      productName,
      purchaseUnitId: uid,
      purchaseUnitName: formato.nombre,
    });
    await docClient.send(new UpdateCommand({
      TableName: tables.equivalenciasProveedor,
      Key: { PK: pk, SK: sk },
      UpdateExpression: u.expr,
      ConditionExpression: 'attribute_exists(PK)',
      ExpressionAttributeNames: u.nombres,
      ExpressionAttributeValues: u.valores,
    }));
    return {
      descripcion: existente.descripcion || texto(descripcion),
      productId: pid,
      productName,
      purchaseUnitId: uid,
      purchaseUnitName: formato.nombre,
    };
  }
  const ahora = new Date().toISOString();
  const item = {
    PK: pk,
    SK: sk,
    descripcion: texto(descripcion).slice(0, 500),
    productId: pid,
    productName,
    purchaseUnitId: uid,
    purchaseUnitName: formato.nombre,
    creadoPor: usuarioId || 'desconocido',
    creadoEn: ahora,
  };
  try {
    await docClient.send(new PutCommand({
      TableName: tables.equivalenciasProveedor,
      Item: item,
      ConditionExpression: 'attribute_not_exists(PK)',
    }));
  } catch (err) {
    if (!esConflicto(err)) throw err;
    return guardarEquivalencia({ supplierId, descripcion, productId, purchaseUnitId, usuarioId });
  }
  return {
    descripcion: item.descripcion,
    productId: pid,
    productName,
    purchaseUnitId: uid,
    purchaseUnitName: formato.nombre,
  };
}
