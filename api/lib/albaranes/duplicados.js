/**
 * ¿Este nº de albarán del proveedor ya está en IGP o en Ágora?
 *
 * - IGP: Query sobre `DocProveedor-index` (`<SupplierId>#<nº normalizado>`).
 * - Ágora: lo ya sincronizado en `Igp_ComprasAProveedor`, por `Mes-Fecha-index`
 *   en los meses de la fecha del albarán ±2, con caché de 10 min por mes. Solo
 *   ve lo sincronizado; el envío (checkpoint F) lo comprueba además en directo.
 *
 * Sin Scan. Nada escribe: `propuesta.js` guarda el resultado.
 */

import { QueryCommand } from '@aws-sdk/lib-dynamodb';
import { docClient, tables } from '../db.js';
import { diaIso } from '../clavesIndice.js';
import { queryComprasPorMesFecha } from '../dynamo/comprasProveedor.js';
import { normalizeCif } from '../empresaCif.js';
import { leerConfigAlbaranes } from './config.js';
import {
  GSI_DOC_PROVEEDOR,
  SK_META,
  docProveedorClave,
  normDocProveedor,
  normalizeSupplierId,
  normalizeWarehouseId,
  pkAlbaran,
} from './keys.js';
import { proveedoresAgora } from './proveedor.js';

export const MESES_ALREDEDOR = 2;
const CACHE_TTL_MS = 10 * 60 * 1000;
const PROYECCION_COMPRAS = [
  'SupplierId',
  'SupplierCif',
  'SupplierDocumentNumber',
  'AlbaranSerie',
  'AlbaranNumero',
  'AlbaranFecha',
  'WarehouseId',
].join(', ');

let fuentes = { queryComprasPorMesFecha };
/** mes `YYYY-MM` → { expira, promesa } */
const cacheMeses = new Map();

export function invalidarCacheDuplicados() {
  cacheMeses.clear();
}

/** Sustituye la consulta de compras (pruebas). Vacía la caché. Devuelve la función de restaurar. */
export function fijarFuentesDuplicados(nuevas = {}) {
  const anterior = fuentes;
  fuentes = { ...fuentes, ...nuevas };
  invalidarCacheDuplicados();
  return () => {
    fuentes = anterior;
    invalidarCacheDuplicados();
  };
}

function texto(v) {
  return v == null ? '' : String(v).trim();
}

function nulo(v) {
  return v === undefined || v === '' ? null : v;
}

// ─── IGP ───

/**
 * Otro albarán de IGP con el mismo proveedor y nº (no descartado, no el propio).
 * @returns {Promise<object | null>} Duplicado.
 */
export async function duplicadoIgp(meta, { ahora = new Date().toISOString() } = {}) {
  const clave = docProveedorClave(meta?.supplierId, meta?.numeroProveedor);
  if (!clave) return null;
  const propio = pkAlbaran(meta.albaranId);
  const otros = [];
  let lastKey = null;
  do {
    const r = await docClient.send(new QueryCommand({
      TableName: tables.albaranesProveedor,
      IndexName: GSI_DOC_PROVEEDOR,
      KeyConditionExpression: 'gsi_doc_proveedor = :d',
      ExpressionAttributeValues: { ':d': clave },
      ...(lastKey && { ExclusiveStartKey: lastKey }),
    }));
    for (const it of r.Items || []) {
      if (it.SK !== SK_META || it.PK === propio || it.estado === 'descartado') continue;
      otros.push(it);
    }
    lastKey = r.LastEvaluatedKey || null;
  } while (lastKey);
  if (!otros.length) return null;
  // Primero el que ya está en Ágora; después, por id para que sea estable.
  otros.sort((a, b) => (b.agoraNumero != null) - (a.agoraNumero != null) || String(a.PK).localeCompare(String(b.PK)));
  const d = otros[0];
  return {
    en: 'igp',
    referencia: texto(meta.numeroProveedor) || null,
    albaranId: String(d.PK).slice('ALB#'.length),
    estado: nulo(d.estado),
    serie: nulo(d.agoraSerie),
    numero: d.agoraNumero ?? null,
    fecha: nulo(d.fechaProveedor),
    warehouseId: nulo(d.warehouseId),
    comprobadoEn: ahora,
  };
}

// ─── Ágora (copia en Igp_ComprasAProveedor) ───

function mesesAlrededor(dia, n) {
  const [y, m] = dia.split('-').map(Number);
  const out = [];
  for (let k = -n; k <= n; k += 1) {
    const d = new Date(Date.UTC(y, m - 1 + k, 1));
    out.push(d.toISOString().slice(0, 7));
  }
  return out;
}

function ultimoDia(mes) {
  const [y, m] = mes.split('-').map(Number);
  return `${mes}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
}

/** Índices del mes: `supplierId#normDoc` y `cif#normDoc` → líneas. */
function indicesMes(mes) {
  const hit = cacheMeses.get(mes);
  if (hit && hit.expira > Date.now()) return hit.promesa;
  const promesa = (async () => {
    const lineas = await fuentes.queryComprasPorMesFecha(`${mes}-01`, ultimoDia(mes), { projection: PROYECCION_COMPRAS });
    const porProveedor = new Map();
    const porCif = new Map();
    const meter = (mapa, k, l) => {
      if (!mapa.has(k)) mapa.set(k, []);
      mapa.get(k).push(l);
    };
    for (const l of lineas || []) {
      const doc = normDocProveedor(l.SupplierDocumentNumber);
      if (!doc) continue;
      const s = normalizeSupplierId(l.SupplierId);
      const cif = normalizeCif(l.SupplierCif);
      if (s) meter(porProveedor, `${s}#${doc}`, l);
      if (cif) meter(porCif, `${cif}#${doc}`, l);
    }
    return { porProveedor, porCif };
  })();
  const entrada = { expira: Date.now() + CACHE_TTL_MS, promesa };
  cacheMeses.set(mes, entrada);
  promesa.catch(() => {
    if (cacheMeses.get(mes) === entrada) cacheMeses.delete(mes);
  });
  return promesa;
}

/**
 * Albarán de Ágora con el mismo proveedor (por `SupplierId` o CIF) y nº.
 * Excluye el propio (`serie` de la configuración y `agoraNumero`).
 * @param {object} meta albarán META.
 * @param {{ serie: string, cif?: string, ahora?: string }} opts
 * @returns {Promise<object | null>} Duplicado. Lanza si falla la consulta.
 */
export async function duplicadoAgora(meta, { serie, cif, ahora = new Date().toISOString() } = {}) {
  const doc = normDocProveedor(meta?.numeroProveedor);
  const dia = diaIso(meta?.fechaProveedor) || diaIso(meta?.fechaAlbaran);
  const s = normalizeSupplierId(meta?.supplierId);
  const c = normalizeCif(cif ?? meta?.cifLeido);
  if (!doc || !dia || (!s && !c)) return null;
  const propioNumero = meta.agoraNumero != null ? String(meta.agoraNumero) : null;
  const vistos = new Map();
  for (const mes of mesesAlrededor(dia, MESES_ALREDEDOR)) {
    const { porProveedor, porCif } = await indicesMes(mes);
    const lineas = [...(s ? porProveedor.get(`${s}#${doc}`) || [] : []), ...(c ? porCif.get(`${c}#${doc}`) || [] : [])];
    for (const l of lineas) {
      const lSerie = texto(l.AlbaranSerie);
      const lNumero = texto(l.AlbaranNumero);
      if (propioNumero != null && lSerie === serie && lNumero === propioNumero) continue;
      const k = `${lSerie}#${lNumero}`;
      if (!vistos.has(k)) vistos.set(k, l);
    }
  }
  if (!vistos.size) return null;
  const l = [...vistos.values()].sort((a, b) => String(diaIso(a.AlbaranFecha)).localeCompare(String(diaIso(b.AlbaranFecha))))[0];
  const n = Number(l.AlbaranNumero);
  return {
    en: 'agora',
    referencia: texto(l.SupplierDocumentNumber) || null,
    albaranId: null,
    estado: null,
    serie: texto(l.AlbaranSerie) || null,
    numero: l.AlbaranNumero == null || l.AlbaranNumero === '' ? null : (Number.isFinite(n) ? n : texto(l.AlbaranNumero)),
    fecha: diaIso(l.AlbaranFecha) || null,
    warehouseId: l.WarehouseId == null || l.WarehouseId === '' ? null : normalizeWarehouseId(l.WarehouseId),
    comprobadoEn: ahora,
  };
}

/** CIF del proveedor: el leído, o el de Ágora si el proveedor se eligió a mano. */
async function cifProveedor(meta) {
  if (meta?.proveedorManual !== true) return normalizeCif(meta?.cifLeido);
  try {
    const p = (await proveedoresAgora()).find((x) => x.supplierId === normalizeSupplierId(meta.supplierId));
    return p?.cif || '';
  } catch {
    return '';
  }
}

/**
 * Primero IGP y después Ágora. Si la consulta de Ágora falla, conserva el
 * duplicado de Ágora que hubiera (o ninguno) y lo registra.
 * @returns {Promise<object | null>}
 */
export async function comprobarDuplicado(meta, { config, ahora = new Date().toISOString() } = {}) {
  const igp = await duplicadoIgp(meta, { ahora });
  if (igp) return igp;
  const cfg = config || (await leerConfigAlbaranes());
  try {
    return await duplicadoAgora(meta, { serie: cfg.serie, cif: await cifProveedor(meta), ahora });
  } catch (err) {
    console.warn('[albaranes/duplicados] No se pudo comprobar en Ágora', meta?.albaranId, ':', err?.message || err);
    return meta?.duplicado?.en === 'agora' ? meta.duplicado : null;
  }
}
