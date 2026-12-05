/**
 * Buscador de pedidos en Ágora para vincular un albarán a mano. Solo lee
 * (`exportPurchaseOrders`).
 *
 * - Caché de 10 min por día, con la promesa en curso compartida; un fallo no
 *   se queda en caché.
 * - Límite por usuario de consultas no cacheadas en una ventana (10 cada
 *   10 min), en memoria.
 *
 * Todo inyectable y reseteable con `fijarDependenciasBusqueda` (pruebas).
 */

import { exportPurchaseOrders } from '../agora/client.js';
import { normalizeSupplierId, normalizeWarehouseId } from './keys.js';

export const CACHE_TTL_MS = 10 * 60 * 1000;
export const MAX_BUSQUEDAS = 10;
export const VENTANA_BUSQUEDAS_MS = 10 * 60 * 1000;
export const MENSAJE_DEMASIADAS = 'Demasiadas búsquedas en Ágora; espera unos minutos';

const POR_DEFECTO = {
  exportPurchaseOrders,
  maxBusquedas: MAX_BUSQUEDAS,
  ventanaMs: VENTANA_BUSQUEDAS_MS,
  ahora: () => Date.now(),
};

let deps = { ...POR_DEFECTO };
/** dia → { expira, promesa } */
const cacheDias = new Map();
/** userId → instantes (ms) de sus consultas no cacheadas */
const consultas = new Map();

export function reiniciarBusquedaAgora() {
  cacheDias.clear();
  consultas.clear();
}

/**
 * Sustituye la fuente de Ágora, el límite o el reloj. Vacía cachés y contadores.
 * Devuelve la función de restaurar.
 * @param {{ exportPurchaseOrders?: Function, maxBusquedas?: number, ventanaMs?: number, ahora?: () => number }} nuevas
 */
export function fijarDependenciasBusqueda(nuevas = {}) {
  const anterior = deps;
  deps = { ...deps, ...nuevas };
  reiniciarBusquedaAgora();
  return () => {
    deps = anterior;
    reiniciarBusquedaAgora();
  };
}

function pedidosExport(data) {
  const raw = data?.PurchaseOrders ?? data?.purchaseOrders;
  if (!Array.isArray(raw)) throw new Error('Respuesta de Ágora sin PurchaseOrders');
  return raw;
}

/** ¿El día ya está en caché (o en curso)? Esas consultas no cuentan para el límite. */
export function diaEnCache(dia) {
  const hit = cacheDias.get(dia);
  return Boolean(hit && hit.expira > deps.ahora());
}

/** Pedidos de Ágora del día (tal como vienen). */
export function pedidosAgoraDelDia(dia) {
  const hit = cacheDias.get(dia);
  if (hit && hit.expira > deps.ahora()) return hit.promesa;
  const promesa = Promise.resolve().then(() => deps.exportPurchaseOrders(dia)).then(pedidosExport);
  const entrada = { expira: deps.ahora() + CACHE_TTL_MS, promesa };
  cacheDias.set(dia, entrada);
  promesa.catch(() => {
    if (cacheDias.get(dia) === entrada) cacheDias.delete(dia);
  });
  return promesa;
}

/** Cuenta una consulta no cacheada; `false` si el usuario ya llegó al límite. */
export function permitirBusqueda(userId) {
  const clave = String(userId ?? '');
  const ahora = deps.ahora();
  const recientes = (consultas.get(clave) || []).filter((t) => ahora - t < deps.ventanaMs);
  if (recientes.length >= deps.maxBusquedas) {
    consultas.set(clave, recientes);
    return false;
  }
  recientes.push(ahora);
  consultas.set(clave, recientes);
  return true;
}

/**
 * Siempre por almacén; por proveedor salvo `todos` o sin proveedor.
 * @param {Array<{ meta: object, lineas: object[] }>} pedidos salida de `itemsPedido`.
 */
export function filtrarBusqueda(pedidos, { warehouseId, supplierId, todos = false } = {}) {
  const wid = normalizeWarehouseId(warehouseId);
  const s = normalizeSupplierId(supplierId);
  return (pedidos || []).filter((p) => p?.meta
    && p.meta.warehouseId === wid
    && (todos || !s || p.meta.supplierId === s));
}
