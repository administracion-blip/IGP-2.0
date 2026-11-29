/**
 * Proveedor de un albarán a partir del CIF leído.
 *
 * - Ágora: `exportSuppliers()` (solo lectura), en caché 10 min.
 * - Historial: `SupplierId`/`SupplierCif` de las compras de los últimos 3 meses
 *   (GSI Mes-Fecha de Igp_ComprasAProveedor), en caché 10 min.
 * - Empresa del maestro: Query sobre `Cif-index` (`gsi_cif`) de igp_Empresas.
 *
 * Sociedades del grupo (CIF del receptor): igp_Empresas no tiene ningún campo
 * que marque las sociedades propias, así que no se descartan aquí. Solo se evita
 * el CIF que el texto deja claramente como cliente
 * (`pickProveedorCifExcluyendoReceptorFuerte`, en la cabecera).
 */

import { QueryCommand } from '@aws-sdk/lib-dynamodb';
import { docClient, tables } from '../db.js';
import { exportSuppliers } from '../agora/client.js';
import { queryComprasPorMesFecha } from '../dynamo/comprasProveedor.js';
import { getIdEmpresaFromItem, getNombreFromEmpresaItem, normalizeCif } from '../empresaCif.js';
import { normalizeSupplierId } from './keys.js';

export const GSI_EMPRESAS_CIF = 'Cif-index';
const CACHE_TTL_MS = 10 * 60 * 1000;
const MESES_HISTORIAL = 3;

let fuentes = { exportSuppliers };
let cacheAgora = null;
let cacheHistorial = null;

/** Sustituye la fuente de Ágora (pruebas). Vacía las cachés. Devuelve la función de restaurar. */
export function fijarFuentesProveedor(nuevas = {}) {
  const anterior = fuentes;
  fuentes = { ...fuentes, ...nuevas };
  invalidarCacheProveedores();
  return () => {
    fuentes = anterior;
    invalidarCacheProveedores();
  };
}

export function invalidarCacheProveedores() {
  cacheAgora = null;
  cacheHistorial = null;
}

function texto(v) {
  return v == null ? '' : String(v).trim();
}

/** Caché con la promesa en curso compartida; un fallo no se queda en caché. */
function conCache(actual, asignar, cargar) {
  if (actual && actual.expira > Date.now()) return actual.promesa;
  const promesa = cargar();
  const entrada = { promesa, expira: Date.now() + CACHE_TTL_MS };
  asignar(entrada);
  promesa.catch(() => asignar(null));
  return promesa;
}

/** @returns {Promise<Array<{ supplierId: string, nombre: string, cif: string }>>} */
export function proveedoresAgora() {
  return conCache(cacheAgora, (e) => { cacheAgora = e; }, async () => {
    const lista = await fuentes.exportSuppliers();
    const out = [];
    for (const s of Array.isArray(lista) ? lista : []) {
      const supplierId = normalizeSupplierId(s?.Id ?? s?.id);
      if (!supplierId) continue;
      out.push({
        supplierId,
        nombre: texto(s?.FiscalName ?? s?.fiscalName ?? s?.Name ?? s?.name),
        cif: normalizeCif(s?.Cif ?? s?.cif),
      });
    }
    return out;
  });
}

/** Primera empresa del maestro con ese CIF: `{ empresaId, nombre }` o `null`. */
export async function empresaPorCif(cif) {
  const c = normalizeCif(cif);
  if (!c) return null;
  let lastKey = null;
  do {
    const r = await docClient.send(new QueryCommand({
      TableName: tables.empresas,
      IndexName: GSI_EMPRESAS_CIF,
      KeyConditionExpression: 'gsi_cif = :c',
      ExpressionAttributeValues: { ':c': c },
      ...(lastKey && { ExclusiveStartKey: lastKey }),
    }));
    for (const it of r.Items || []) {
      const empresaId = getIdEmpresaFromItem(it);
      if (empresaId) return { empresaId, nombre: getNombreFromEmpresaItem(it) };
    }
    lastKey = r.LastEvaluatedKey || null;
  } while (lastKey);
  return null;
}

function rangoHistorial(ahora = new Date()) {
  const hasta = ahora.toISOString().slice(0, 10);
  const d = new Date(Date.UTC(ahora.getUTCFullYear(), ahora.getUTCMonth() - MESES_HISTORIAL, ahora.getUTCDate()));
  return { desde: d.toISOString().slice(0, 10), hasta };
}

/** CIF → Map(supplierId → { supplierId, nombre, cif }) de las compras recientes. */
function mapaHistorial() {
  return conCache(cacheHistorial, (e) => { cacheHistorial = e; }, async () => {
    const { desde, hasta } = rangoHistorial();
    const lineas = await queryComprasPorMesFecha(desde, hasta, {
      projection: 'SupplierId, SupplierCif, SupplierName',
    });
    const porCif = new Map();
    for (const l of lineas) {
      const cif = normalizeCif(l.SupplierCif);
      const supplierId = normalizeSupplierId(l.SupplierId);
      if (!cif || !supplierId) continue;
      if (!porCif.has(cif)) porCif.set(cif, new Map());
      const m = porCif.get(cif);
      if (!m.has(supplierId)) m.set(supplierId, { supplierId, nombre: texto(l.SupplierName), cif });
    }
    return porCif;
  });
}

export async function historialPorCif(cif) {
  const c = normalizeCif(cif);
  if (!c) return [];
  const mapa = await mapaHistorial();
  return [...(mapa.get(c)?.values() || [])];
}

/**
 * Proveedores de Ágora con ese CIF y, después, los del historial que no estén ya.
 * Del historial solo entran los `SupplierId` que siguen en Ágora (con el nombre
 * y CIF de Ágora): nunca se propone ni se asigna uno que `PUT …/proveedor`
 * rechazaría. Sin Ágora no hay candidatos.
 * @returns {Promise<Array<{ supplierId: string, nombre: string, cif: string, origen: 'agora'|'historial', empresaId: string|null }>>}
 */
export async function candidatosPorCif(cif) {
  return (await cargarCandidatos(cif)).candidatos;
}

async function cargarCandidatos(cif) {
  const c = normalizeCif(cif);
  if (!c) return { candidatos: [], empresaId: null };
  const [agora, historial, empresa] = await Promise.all([
    proveedoresAgora().catch((err) => {
      console.warn('[albaranes/proveedor] Sin proveedores de Ágora:', err?.message || err);
      return [];
    }),
    historialPorCif(c).catch((err) => {
      console.warn('[albaranes/proveedor] Sin historial de compras:', err?.message || err);
      return [];
    }),
    empresaPorCif(c).catch((err) => {
      console.warn('[albaranes/proveedor] Sin empresa por CIF:', err?.message || err);
      return null;
    }),
  ]);
  const empresaId = empresa?.empresaId || null;
  const out = [];
  const vistos = new Set();
  for (const p of agora) {
    if (p.cif !== c || vistos.has(p.supplierId)) continue;
    vistos.add(p.supplierId);
    out.push({ ...p, origen: 'agora', empresaId });
  }
  const enAgora = new Map(agora.map((p) => [p.supplierId, p]));
  for (const p of historial) {
    const a = enAgora.get(p.supplierId);
    if (!a || vistos.has(p.supplierId)) continue;
    vistos.add(p.supplierId);
    out.push({ supplierId: a.supplierId, nombre: a.nombre || p.nombre, cif: a.cif || p.cif, origen: 'historial', empresaId });
  }
  return { candidatos: out, empresaId };
}

/**
 * @returns {Promise<{ supplierId?: string, proveedorNombre?: string, empresaId?: string,
 *   motivo: 'unico'|'varios'|'ninguno'|'sin_cif', candidatos: object[] }>}
 */
export async function resolverProveedor(cif) {
  const c = normalizeCif(cif);
  if (!c) return { motivo: 'sin_cif', candidatos: [] };
  const { candidatos, empresaId } = await cargarCandidatos(c);
  const base = { candidatos, ...(empresaId && { empresaId }) };
  if (candidatos.length === 1) {
    return {
      ...base,
      motivo: 'unico',
      supplierId: candidatos[0].supplierId,
      ...(candidatos[0].nombre && { proveedorNombre: candidatos[0].nombre }),
    };
  }
  return { ...base, motivo: candidatos.length > 1 ? 'varios' : 'ninguno' };
}
