/**
 * Importación de un albarán de entrada (IncomingDeliveryNotes) en Ágora.
 * POST `${AGORA_BASE_URL}/api/import/` — cuerpo { IncomingDeliveryNotes: [nota] }.
 * Mismo patrón que `purchaseOrdersImport.js`. Sin lógica de albarán.
 *
 * Distingue dos fallos:
 *  - `conocido`: Ágora contesta no-2xx con un cuerpo de error legible. No ha
 *    importado nada (p. ej. 500 «La serie 'X' no es del tipo adecuado»).
 *  - `incierto`: tiempo de espera, error de red, respuesta ilegible, no-2xx sin
 *    cuerpo o un 502/503/504 de pasarela. Ágora puede haberlo importado.
 */

import { validateAgoraBaseUrl } from './couponsImport.js';

const DEFAULT_TIMEOUT_MS = 60_000;
const MAX_DETALLE = 500;
/** Errores de pasarela: el servidor de Ágora pudo procesar la petición. */
const ESTADOS_PASARELA = new Set([502, 503, 504]);

function detalleError(texto) {
  const t = String(texto ?? '').trim();
  if (!t) return '';
  try {
    const data = JSON.parse(t);
    const m = typeof data === 'string'
      ? data
      : (data?.Message || data?.message || data?.ExceptionMessage || data?.error || data?.Error || '');
    if (m) return String(m).trim().slice(0, MAX_DETALLE);
  } catch {
    // No es JSON: se devuelve el texto tal cual.
  }
  return t.slice(0, MAX_DETALLE);
}

function incierto(mensaje, extra = {}) {
  return Object.assign(new Error(mensaje), { status: 504, incierto: true, ...extra });
}

/**
 * @param {object} nota albarán ya construido.
 * @param {{ timeoutMs?: number }} [opts]
 * @returns {Promise<{ ok: true, status: number }>}
 * @throws error con `conocido: true` (y `agoraStatus`, `agoraTexto`) o con `incierto: true`.
 */
export async function importIncomingDeliveryNote(nota, opts = {}) {
  const baseUrl = (process.env.AGORA_BASE_URL || process.env.AGORA_API_BASE_URL || '').replace(/\/$/, '');
  const token = process.env.AGORA_API_TOKEN || '';
  if (!baseUrl || !token) {
    const err = new Error('AGORA_BASE_URL y AGORA_API_TOKEN son obligatorios');
    err.status = 500;
    throw err;
  }
  if (!nota || typeof nota !== 'object') {
    const err = new Error('Falta el albarán');
    err.status = 400;
    throw err;
  }
  const normalizedBase = validateAgoraBaseUrl(baseUrl);
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), opts.timeoutMs ?? DEFAULT_TIMEOUT_MS);

  let res;
  let texto;
  try {
    res = await fetch(`${normalizedBase}/api/import/`, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Api-Token': token,
        Accept: 'application/json; charset=utf-8',
        'Content-Type': 'application/json; charset=utf-8',
      },
      body: JSON.stringify({ IncomingDeliveryNotes: [nota] }),
    });
    texto = await res.text();
  } catch (err) {
    if (err?.name === 'AbortError') throw incierto('Tiempo de espera agotado al importar el albarán en Ágora');
    throw incierto('Respuesta de Ágora ilegible al importar el albarán');
  } finally {
    clearTimeout(timeoutId);
  }

  if (res.ok) return { ok: true, status: res.status };

  const detalle = detalleError(texto);
  if (!detalle || ESTADOS_PASARELA.has(res.status)) {
    throw incierto(`Ágora respondió ${res.status} sin un error claro`, { agoraStatus: res.status });
  }
  const err = new Error(`Ágora respondió ${res.status}: ${detalle}`);
  err.status = 502;
  err.conocido = true;
  err.agoraStatus = res.status;
  err.agoraTexto = detalle;
  throw err;
}
