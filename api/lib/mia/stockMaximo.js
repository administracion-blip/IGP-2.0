/**
 * Vista de stock máximo por almacén: une el stock sincronizado con el nombre,
 * la familia y las unidades de Ágora del producto. No llama a Ágora.
 * El máximo admite decimales y no puede ser negativo.
 * La unidad de compra tiene que ser una unidad real del producto.
 */

import { BatchGetCommand, GetCommand } from '@aws-sdk/lib-dynamodb';
import { docClient, tables } from '../db.js';
import { queryUltimaCompraPorProductos } from '../dynamo/comprasProveedor.js';
import { upsertConfigProducto, listConfigByWarehouse } from './configProducto.js';
import { normalizeProductId, normalizeWarehouseId } from './keys.js';

export const MENSAJE_MAXIMO = 'El máximo tiene que ser un número ≥ 0';
export const MENSAJE_MAXIMO_NEGATIVO = 'El máximo no puede ser negativo';
export const MENSAJE_FORMATO = 'El formato de compra tiene que ser un número mayor que 0';
export const MENSAJE_UNIDAD = 'La unidad de compra no es una unidad de Ágora de este producto';
export const MENSAJE_UNIDAD_LIBRE = 'La unidad de compra se elige de las unidades de Ágora del producto';

const LIMITE_DEFECTO = 80;
const LIMITE_MAXIMO = 200;

function fallo(mensaje) {
  return Object.assign(new Error(mensaje), { status: 400, expose: true });
}

function textoNumero(raw) {
  return String(raw ?? '').trim().replace(',', '.');
}

/**
 * Vacío borra el máximo. Si no, número finito ≥ 0, con decimales.
 * @param {unknown} raw
 * @returns {{ vacio: true, valor: null } | { vacio: false, valor: number }}
 */
export function interpretarMaximo(raw) {
  if (raw == null || raw === '') return { vacio: true, valor: null };
  const t = textoNumero(raw);
  if (!t) return { vacio: true, valor: null };
  if (t.startsWith('-')) throw fallo(MENSAJE_MAXIMO_NEGATIVO);
  if (!/^\d+(\.\d+)?$/.test(t)) throw fallo(MENSAJE_MAXIMO);
  const n = Number(t);
  if (!Number.isFinite(n) || n < 0) throw fallo(n < 0 ? MENSAJE_MAXIMO_NEGATIVO : MENSAJE_MAXIMO);
  return { vacio: false, valor: n };
}

/** Vacío borra el formato. Si no, número mayor que 0. */
export function interpretarFormato(raw) {
  if (raw == null || raw === '') return { vacio: true, valor: null };
  const t = textoNumero(raw);
  if (!t) return { vacio: true, valor: null };
  if (!/^\d+(\.\d+)?$/.test(t)) throw fallo(MENSAJE_FORMATO);
  const n = Number(t);
  if (!Number.isFinite(n) || n <= 0) throw fallo(MENSAJE_FORMATO);
  return { vacio: false, valor: n };
}

function etiquetaUnidad(id, nombre) {
  const n = String(nombre ?? '').trim();
  if (!n || n === id) return '';
  return n;
}

function anadirUnidad(salida, porId, id, nombre) {
  const i = String(id ?? '').trim();
  if (!i) return;
  const n = etiquetaUnidad(i, nombre);
  const ya = porId.get(i);
  if (ya) {
    if (n && ya.nombre === i) ya.nombre = n;
    return;
  }
  const item = { id: i, nombre: n || i };
  porId.set(i, item);
  salida.push(item);
}

/**
 * Unidades con id de Ágora que hay en la copia del producto:
 * el formato base y, si siguen guardados, los formatos adicionales.
 * @param {object|null|undefined} producto
 * @returns {Array<{ id: string, nombre: string }>}
 */
export function unidadesAgora(producto) {
  const salida = [];
  const porId = new Map();
  if (!producto || typeof producto !== 'object') return salida;
  const listas = [producto.Formatos, producto.SaleFormats, producto.AdditionalSaleFormats];
  for (const lista of listas) {
    if (!Array.isArray(lista)) continue;
    for (const f of lista) {
      if (!f || typeof f !== 'object') continue;
      anadirUnidad(
        salida,
        porId,
        f.Id ?? f.id ?? f.SaleFormatId ?? f.saleFormatId,
        f.nombre ?? f.Nombre ?? f.Name ?? f.name,
      );
    }
  }
  anadirUnidad(salida, porId, producto.BaseSaleFormatId, producto.FormatoBaseNombre);
  return salida;
}

async function leerProducto(productId) {
  const id = normalizeProductId(productId);
  if (!id) return null;
  const candidatos = [id];
  if (/^\d+$/.test(id)) {
    const corto = id.replace(/^0+/, '') || '0';
    if (!candidatos.includes(corto)) candidatos.push(corto);
  }
  for (const sk of candidatos) {
    const r = await docClient.send(new GetCommand({
      TableName: tables.agoraProducts,
      Key: { PK: 'GLOBAL', SK: sk },
    }));
    if (r.Item && r.Item.SK !== 'META' && r.Item.SK !== '__meta__') return r.Item;
  }
  return null;
}

/** Solo lo que pinta la ficha: nombre, familia y unidades. El resto del producto de Ágora no viaja. */
const PROYECCION_PRODUCTO = 'SK, #nombre, FamilyId, FamilyName, Formatos, SaleFormats, AdditionalSaleFormats, BaseSaleFormatId, FormatoBaseNombre';
const NOMBRES_PRODUCTO = { '#nombre': 'Name' };

async function leerProductos(ids) {
  /** @type {Map<string, object>} */
  const mapa = new Map();
  const claves = [...new Set(ids.map((id) => normalizeProductId(id)).filter(Boolean))];
  let pendientes = claves.map((id) => ({ PK: 'GLOBAL', SK: id }));
  let intentos = 0;
  while (pendientes.length && intentos < 6) {
    const siguiente = [];
    for (let i = 0; i < pendientes.length; i += 100) {
      const Keys = pendientes.slice(i, i + 100);
      const r = await docClient.send(new BatchGetCommand({
        RequestItems: {
          [tables.agoraProducts]: {
            Keys,
            ProjectionExpression: PROYECCION_PRODUCTO,
            ExpressionAttributeNames: NOMBRES_PRODUCTO,
          },
        },
      }));
      for (const it of r.Responses?.[tables.agoraProducts] || []) {
        const sk = String(it.SK ?? '');
        if (sk && sk !== 'META' && sk !== '__meta__') mapa.set(sk, it);
      }
      const otra = r.UnprocessedKeys?.[tables.agoraProducts]?.Keys;
      if (Array.isArray(otra) && otra.length) siguiente.push(...otra);
    }
    pendientes = siguiente;
    intentos += 1;
    if (pendientes.length) await new Promise((res) => setTimeout(res, 50 * intentos));
  }
  return mapa;
}

async function unidadUltimaCompra(productId, warehouseId) {
  try {
    const mapa = await queryUltimaCompraPorProductos([productId], warehouseId ? { warehouseId } : {});
    const ultima = mapa.get(productId) || mapa.get(String(Number(productId))) || null;
    const id = String(ultima?.PurchaseUnitId || '').trim();
    const nombre = String(ultima?.PurchaseUnitName || '').trim();
    return id ? { id, nombre: nombre || id } : null;
  } catch {
    return null;
  }
}

/**
 * Si viene unidad, tiene que existir en el producto o ser la de la última
 * compra en Ágora. El nombre lo pone Ágora, no el texto que envíe el cliente.
 * Vacío borra la unidad.
 * @returns {Promise<{ id: string, nombre: string }>}
 */
export async function resolverUnidad(productId, purchaseUnitId, purchaseUnitName, warehouseId) {
  const id = String(purchaseUnitId ?? '').trim();
  const nombreLibre = String(purchaseUnitName ?? '').trim();
  if (!id) {
    if (nombreLibre) throw fallo(MENSAJE_UNIDAD_LIBRE);
    return { id: '', nombre: '' };
  }
  const producto = await leerProducto(productId);
  const hit = unidadesAgora(producto).find((u) => u.id === id);
  if (hit) return { id: hit.id, nombre: hit.nombre };
  const ultima = await unidadUltimaCompra(normalizeProductId(productId), warehouseId);
  if (ultima && ultima.id === id) return ultima;
  throw fallo(MENSAJE_UNIDAD);
}

function numeroONull(raw) {
  if (raw == null || raw === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

/**
 * Prepara el cuerpo de PUT /mia/config cuando toca máximo, formato o unidad.
 * No añade campos que el cliente no haya enviado.
 * @param {Record<string, unknown>} body
 */
export async function sanearConfigStock(body) {
  const out = { ...body };
  if (Object.prototype.hasOwnProperty.call(body, 'maximo')) {
    const m = interpretarMaximo(body.maximo);
    out.maximo = m.vacio ? '' : m.valor;
  }
  if (Object.prototype.hasOwnProperty.call(body, 'formatoCompra')) {
    const f = interpretarFormato(body.formatoCompra);
    out.formatoCompra = f.vacio ? '' : f.valor;
  }
  if (
    Object.prototype.hasOwnProperty.call(body, 'purchaseUnitId')
    || Object.prototype.hasOwnProperty.call(body, 'purchaseUnitName')
  ) {
    const u = await resolverUnidad(
      body.productId,
      body.purchaseUnitId,
      body.purchaseUnitName,
      normalizeWarehouseId(body.warehouseId),
    );
    out.purchaseUnitId = u.id;
    out.purchaseUnitName = u.nombre;
  }
  return out;
}

async function prepararLinea(warehouseId, linea) {
  const productId = normalizeProductId(linea?.productId);
  if (!productId) throw fallo('Cada cambio necesita productId');
  const maximo = interpretarMaximo(linea?.maximo);
  const formato = interpretarFormato(linea?.formatoCompra);
  const unidad = await resolverUnidad(productId, linea?.purchaseUnitId, linea?.purchaseUnitName, warehouseId);
  return {
    warehouseId,
    productId,
    maximo: maximo.vacio ? '' : maximo.valor,
    formatoCompra: formato.vacio ? '' : formato.valor,
    purchaseUnitId: unidad.id,
    purchaseUnitName: unidad.nombre,
  };
}

/**
 * Valida todas las filas antes de escribir ninguna.
 * @param {string} warehouseId
 * @param {Array<object>} lineas
 */
export async function guardarLineasStockMaximo(warehouseId, lineas) {
  const wid = normalizeWarehouseId(warehouseId);
  if (!wid || wid === '000000') throw fallo('warehouseId es obligatorio');
  if (!Array.isArray(lineas) || lineas.length === 0) throw fallo('No hay cambios que guardar');
  const preparadas = [];
  for (const ln of lineas) preparadas.push(await prepararLinea(wid, ln));
  const guardadas = [];
  for (const p of preparadas) guardadas.push(await upsertConfigProducto(p));
  invalidarCacheVistaStock(wid);
  return guardadas;
}

function vistaDe(cfg, producto) {
  const productId = normalizeProductId(cfg.ProductId || String(cfg.SK || '').replace(/^PRODUCT#/, ''));
  const maximo = numeroONull(cfg.maximo);
  const formato = numeroONull(cfg.formatoCompra);
  return {
    productId,
    nombre: String(producto?.Name || productId).trim(),
    familiaId: String(producto?.FamilyId ?? '').trim(),
    familiaNombre: String(producto?.FamilyName || '').trim(),
    stock: numeroONull(cfg.Quantity),
    maximo,
    formatoCompra: formato != null && formato > 0 ? formato : null,
    purchaseUnitId: String(cfg.purchaseUnitId || '').trim(),
    purchaseUnitName: String(cfg.purchaseUnitName || '').trim(),
    unidades: unidadesAgora(producto),
    sinMaximo: maximo == null,
  };
}

/** Ids de familia: string "01,02", array, o ambos. Vacío se ignora; el Set quita duplicados. */
function conjuntoFamilias(raw) {
  const partes = Array.isArray(raw) ? raw : [raw];
  const ids = new Set();
  for (const parte of partes) {
    for (const trozo of String(parte ?? '').split(',')) {
      const id = trozo.trim();
      if (id) ids.add(id);
    }
  }
  return ids;
}

function filaEnFamilias(fila, ids) {
  const clave = fila.familiaId || fila.familiaNombre;
  return ids.has(fila.familiaId) || ids.has(fila.familiaNombre) || Boolean(clave && ids.has(clave));
}

function tieneFamilia(fila) {
  return Boolean(fila.familiaId || fila.familiaNombre);
}

function compararFilasStock(a, b) {
  const aTiene = tieneFamilia(a);
  const bTiene = tieneFamilia(b);
  if (aTiene !== bTiene) return aTiene ? -1 : 1;
  if (aTiene) {
    const porFamilia = a.familiaNombre.localeCompare(b.familiaNombre, 'es');
    if (porFamilia) return porFamilia;
  }
  return a.nombre.localeCompare(b.nombre, 'es');
}

const CACHE_VISTA_MS = 20_000;
const PROYECCION_CONFIG = 'ProductId, SK, maximo, formatoCompra, purchaseUnitId, purchaseUnitName, Quantity';

/** @type {Map<string, { at: number, filas: object[], familias: object[] }>} */
const cacheVista = new Map();
/** @type {Map<string, Promise<{ filas: object[], familias: object[] }>>} */
const cargaVista = new Map();
/** @type {Map<string, number>} */
const generacionVista = new Map();

/** Tira la vista cacheada. Sin almacén, tira todas (lo usan los tests al resembrar). */
export function invalidarCacheVistaStock(warehouseId) {
  if (warehouseId == null || String(warehouseId).trim() === '') {
    cacheVista.clear();
    for (const wid of generacionVista.keys()) generacionVista.set(wid, (generacionVista.get(wid) || 0) + 1);
    return;
  }
  const wid = normalizeWarehouseId(warehouseId);
  if (!wid) return;
  cacheVista.delete(wid);
  generacionVista.set(wid, (generacionVista.get(wid) || 0) + 1);
}

async function construirVista(wid) {
  const configs = await listConfigByWarehouse(wid, { projection: PROYECCION_CONFIG });
  const productos = await leerProductos(configs.map((c) => c.ProductId));
  const filas = configs.map((cfg) => {
    const id = normalizeProductId(cfg.ProductId);
    return vistaDe(cfg, productos.get(id));
  });
  const familiasMapa = new Map();
  for (const f of filas) {
    if (!f.familiaId && !f.familiaNombre) continue;
    const id = f.familiaId || f.familiaNombre;
    if (!familiasMapa.has(id)) familiasMapa.set(id, { id, nombre: f.familiaNombre || id });
  }
  const familias = [...familiasMapa.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  return { filas, familias };
}

/** Última compra solo de la página visible y solo si la ficha no tiene unidad. */
async function proponerUnidadUltima(warehouseId, filas) {
  const sin = filas.filter((f) => !String(f.purchaseUnitId || '').trim());
  if (!sin.length) return filas;
  let ultimas = new Map();
  try {
    ultimas = await queryUltimaCompraPorProductos(sin.map((f) => f.productId), { warehouseId });
  } catch {
    return filas;
  }
  return filas.map((f) => {
    if (String(f.purchaseUnitId || '').trim()) return f;
    const ultima = ultimas.get(f.productId) || ultimas.get(String(Number(f.productId))) || null;
    const id = String(ultima?.PurchaseUnitId || '').trim();
    if (!id) return f;
    const nombre = String(ultima?.PurchaseUnitName || '').trim() || id;
    const unidades = f.unidades.some((u) => u.id === id)
      ? f.unidades
      : [{ id, nombre }, ...f.unidades];
    return {
      ...f,
      purchaseUnitId: id,
      purchaseUnitName: nombre,
      unidadUltima: nombre,
      unidadPorDefecto: true,
      unidades,
    };
  });
}

/**
 * El catálogo del almacén (nombres y familias) se lee una vez y se reutiliza
 * unos segundos. Así buscar, filtrar o pasar de página no vuelve a Dynamo.
 */
async function vistaEnCache(wid) {
  const ahora = Date.now();
  const hit = cacheVista.get(wid);
  if (hit && ahora - hit.at < CACHE_VISTA_MS) return hit;
  const gen = generacionVista.get(wid) || 0;
  let pendiente = cargaVista.get(wid);
  if (!pendiente) {
    pendiente = construirVista(wid).then((vista) => {
      if ((generacionVista.get(wid) || 0) === gen) {
        cacheVista.set(wid, { at: Date.now(), filas: vista.filas, familias: vista.familias });
      }
      return vista;
    }).finally(() => {
      if (cargaVista.get(wid) === pendiente) cargaVista.delete(wid);
    });
    cargaVista.set(wid, pendiente);
  }
  return pendiente;
}

/**
 * @param {string} warehouseId
 * @param {{ familia?: string, familias?: string | string[], sinMaximo?: boolean, q?: string, offset?: number, limit?: number }} [opts]
 */
export async function listarVistaStockMaximo(warehouseId, opts = {}) {
  const wid = normalizeWarehouseId(warehouseId);
  if (!wid || wid === '000000') throw fallo('warehouseId es obligatorio');
  const vista = await vistaEnCache(wid);
  let filas = vista.filas;
  const familias = vista.familias;

  const idsFamilia = conjuntoFamilias(opts.familias);
  if (idsFamilia.size > 0) {
    filas = filas.filter((f) => filaEnFamilias(f, idsFamilia));
  } else {
    const familia = String(opts.familia || '').trim();
    if (familia) filas = filas.filter((f) => f.familiaId === familia || f.familiaNombre === familia);
  }
  if (opts.sinMaximo) filas = filas.filter((f) => f.sinMaximo);
  const q = String(opts.q || '').trim().toLowerCase();
  if (q) {
    filas = filas.filter((f) =>
      f.nombre.toLowerCase().includes(q)
      || f.productId.toLowerCase().includes(q)
      || f.familiaNombre.toLowerCase().includes(q)
      || f.familiaId.toLowerCase().includes(q));
  }
  filas = filas.slice();
  filas.sort(compararFilasStock);

  const total = filas.length;
  const offset = Math.max(0, Math.floor(Number(opts.offset) || 0));
  let limit = Math.floor(Number(opts.limit) || LIMITE_DEFECTO);
  if (!Number.isFinite(limit) || limit < 1) limit = LIMITE_DEFECTO;
  if (limit > LIMITE_MAXIMO) limit = LIMITE_MAXIMO;
  const pagina = await proponerUnidadUltima(wid, filas.slice(offset, offset + limit));
  return {
    warehouseId: wid,
    total,
    offset,
    limit,
    familias,
    items: pagina,
  };
}
