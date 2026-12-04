/**
 * Autenticación de llamadas internas (scheduler, scripts) a endpoints que también
 * usan JWT desde la app. Cabecera X-Internal-Secret debe coincidir con INTERNAL_SYNC_SECRET.
 */

/** POST exactos permitidos con secreto interno (sin query string en la clave). */
export const INTERNAL_SYNC_POST_PATHS = new Set([
  '/api/agora/products/sync',
  '/api/agora/users/sync',
  '/api/agora/payment-methods/sync',
  '/api/agora/purchases/sync',
  '/api/agora/closeouts/sync',
  '/api/agora/closeouts/full-sync',
  '/api/agora/sales-lines/sync',
  '/api/agora/sales-lines/full-sync',
  '/api/agora/warehouses/sync',
  '/api/facturacion/check-vencimientos',
  '/api/facturacion/enviar-recordatorios',
  '/api/informes/diario/enviar',
  '/api/mantenimiento/facturacion/generar',
  '/api/compras/facturacion/generar',
  '/api/compras/facturacion/rappel/generar',
  '/api/mia/stocks/sync',
  '/api/albaranes-proveedor/pedidos/sync',
  '/api/reuniones/pipeline/tick',
  '/api/prevision-franjas/ventas-hora/sync',
]);

/**
 * GET que acepta el token de sistema (`signSystemToken`): las que el informe
 * diario (`lib/informes/informeDiario.js`) llama sobre el propio API.
 */
export const SYSTEM_TOKEN_GET_PATHS = new Set([
  '/api/cajas/top',
  '/api/agora/invoices/exceptions',
]);

export function normalizeApiPathname(req) {
  const raw = req.originalUrl || req.url || '';
  const path = raw.split('?')[0].replace(/\/+$/, '') || '/';
  return path;
}

/** Headers para fetch desde el mismo proceso Node hacia la API (scheduler, scripts). */
export function internalSyncFetchHeaders(base = {}) {
  const h = { 'Content-Type': 'application/json', ...base };
  const s = process.env.INTERNAL_SYNC_SECRET;
  if (s) h['X-Internal-Secret'] = s;
  return h;
}
