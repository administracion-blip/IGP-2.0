/**
 * Líneas de un albarán leídas con IA a partir de las imágenes de sus páginas.
 *
 * - `validarRespuestaLineas` es puro y sin dependencias: decide si la respuesta
 *   del modelo sirve y la normaliza. Una respuesta que no sirve no se arregla.
 * - `leerLineasConIa` solo llama si `iaDisponible()`. Nunca lanza: devuelve
 *   `{ ok: false, motivo }` y quien llama deja el albarán sin líneas y con aviso.
 */

import { chatCompletion, iaDisponible } from '../ia/openaiClient.js';
import { getAjustesIa } from '../ia/ajustes.js';

export const MAX_LINEAS = 999;
export const MAX_PAGINAS_IA = 4;
export const LADO_MAX_IMAGEN = 1600;
const MAX_DESCRIPCION = 300;
const MAX_TEXTO_APOYO = 8000;

const SISTEMA = [
  'Lees albaranes de proveedores de hostelería en España a partir de las imágenes de sus páginas.',
  'Extrae cada línea de producto tal como está impresa: descripción, cantidad, precio unitario e importe de la línea.',
  'No inventes líneas ni valores. Si un valor no se lee, pon null. Los números con punto decimal, sin símbolo de moneda.',
  'Extrae también los totales impresos: base imponible, IVA y total. Si no aparecen, null.',
  'Responde solo JSON: {"lineas":[{"descripcion":"","cantidad":null,"precio":null,"importe":null}],"totales":{"base":null,"iva":null,"total":null}}',
].join(' ');

let deps = { chat: chatCompletion, disponible: iaDisponible };

/**
 * Sustituye la llamada al modelo y la comprobación de disponibilidad (pruebas).
 * Devuelve una función que restaura lo anterior.
 */
export function fijarIaLineas(nuevo = {}) {
  const anterior = deps;
  deps = { ...deps, ...nuevo };
  return () => {
    deps = anterior;
  };
}

export function iaLineasDisponible() {
  return Boolean(deps.disponible());
}

/** Número leído: admite cadena con coma decimal o separador de miles. `null` si no es número. */
function numeroLeido(valor) {
  if (valor == null || valor === '') return null;
  if (typeof valor === 'number') return Number.isFinite(valor) ? valor : null;
  if (typeof valor !== 'string') return null;
  let s = valor.trim().replace(/[€\s]/g, '');
  if (!s) return null;
  if (s.includes(',') && s.includes('.')) {
    s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  } else if (s.includes(',')) {
    s = s.replace(',', '.');
  }
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/**
 * @param {string} texto respuesta del modelo.
 * @returns {{
 *   ok: boolean,
 *   lineas: Array<{ descripcionLeida: string|null, cantidadLeida: number|null, precioLeido: number|null, importeLeido: number|null }>,
 *   totales: { base: number|null, iva: number|null, total: number|null } | null,
 *   error: string|null,
 * }}
 */
export function validarRespuestaLineas(texto) {
  const fallo = (error) => ({ ok: false, lineas: [], totales: null, error });
  let datos;
  try {
    datos = JSON.parse(String(texto ?? ''));
  } catch {
    return fallo('La respuesta no es JSON');
  }
  if (!datos || typeof datos !== 'object' || Array.isArray(datos)) return fallo('La respuesta no es un objeto');
  if (!Array.isArray(datos.lineas)) return fallo('Falta la lista de líneas');

  const lineas = [];
  for (const bruta of datos.lineas) {
    if (!bruta || typeof bruta !== 'object' || Array.isArray(bruta)) continue;
    const descripcion = typeof bruta.descripcion === 'string'
      ? bruta.descripcion.replace(/\s+/g, ' ').trim().slice(0, MAX_DESCRIPCION)
      : '';
    const linea = {
      descripcionLeida: descripcion || null,
      cantidadLeida: numeroLeido(bruta.cantidad),
      precioLeido: numeroLeido(bruta.precio),
      importeLeido: numeroLeido(bruta.importe),
    };
    const hayNumero = linea.cantidadLeida != null || linea.precioLeido != null || linea.importeLeido != null;
    if (!linea.descripcionLeida && !hayNumero) continue;
    lineas.push(linea);
    if (lineas.length >= MAX_LINEAS) break;
  }

  let totales = null;
  if (datos.totales && typeof datos.totales === 'object' && !Array.isArray(datos.totales)) {
    const t = {
      base: numeroLeido(datos.totales.base),
      iva: numeroLeido(datos.totales.iva),
      total: numeroLeido(datos.totales.total),
    };
    if (t.base != null || t.iva != null || t.total != null) totales = t;
  }
  return { ok: true, lineas, totales, error: null };
}

/** PNG → data URL JPEG de 1600 px como máximo por lado. */
async function aJpegDataUrl(png) {
  const sharp = (await import('sharp')).default;
  const jpeg = await sharp(png)
    .resize({ width: LADO_MAX_IMAGEN, height: LADO_MAX_IMAGEN, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 80 })
    .toBuffer();
  return `data:image/jpeg;base64,${jpeg.toString('base64')}`;
}

/**
 * @param {Buffer[]} imagenes PNG de las páginas, en orden (se usan las 4 primeras).
 * @param {{ textoApoyo?: string }} [opts] texto embebido u OCR, como pista.
 * @returns {Promise<{ ok: true, lineas: object[], totales: object|null, modelo: string, recortadas: boolean }
 *   | { ok: false, motivo: 'no_disponible' | 'fallo', recortadas: boolean }>}
 */
export async function leerLineasConIa(imagenes, { textoApoyo = '' } = {}) {
  const lista = Array.isArray(imagenes) ? imagenes.filter(Boolean) : [];
  const recortadas = lista.length > MAX_PAGINAS_IA;
  if (!iaLineasDisponible()) return { ok: false, motivo: 'no_disponible', recortadas };
  if (lista.length === 0) return { ok: false, motivo: 'fallo', recortadas };
  try {
    const urls = [];
    for (const png of lista.slice(0, MAX_PAGINAS_IA)) urls.push({ url: await aJpegDataUrl(png) });
    const modelo = (await getAjustesIa()).modeloLectura;
    const apoyo = String(textoApoyo || '').slice(0, MAX_TEXTO_APOYO);
    const salida = await deps.chat({
      system: SISTEMA,
      user: apoyo
        ? `Texto extraído de las páginas (puede tener errores):\n${apoyo}`
        : 'Lee las líneas del albarán de las imágenes.',
      imagenes: urls,
      model: modelo,
      temperature: 0.1,
      responseFormat: 'json_object',
      timeoutMs: 120000,
    });
    const r = validarRespuestaLineas(salida?.text);
    if (!r.ok) {
      console.warn('[albaranes/lineasIa] Respuesta no válida:', r.error);
      return { ok: false, motivo: 'fallo', recortadas };
    }
    return { ok: true, lineas: r.lineas, totales: r.totales, modelo: salida?.model || modelo, recortadas };
  } catch (err) {
    console.warn('[albaranes/lineasIa] Falló la lectura con IA:', err?.message || err);
    return { ok: false, motivo: 'fallo', recortadas };
  }
}
