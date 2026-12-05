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
  'Cada línea de producto lleva, si están impresos: código de artículo del proveedor, descripción, cantidad total con su unidad, precio bruto, porcentaje de descuento, precio neto, importe de la línea e IVA %.',
  'La cantidad es la de la columna CANTIDAD, con su unidad (UDS, KG u otra). No uses las cajas enteras ni las unidades sueltas como cantidad.',
  'El precio bruto es el de tarifa, antes del descuento. El precio neto es el que queda después del descuento. No los mezcles. Si hay un porcentaje de descuento, ponlo; no lo dejes a cero.',
  'No inventes líneas ni valores. Si un valor no se lee, pon null. Los números con punto decimal, sin símbolo de moneda. El código, tal cual, con sus ceros.',
  'De la cabecera extrae el número del albarán y la fecha del documento, la de emisión o la que figura en la cabecera, en formato aaaa-mm-dd. Si el número está bajo un título de columna «NÚMERO», «Nº» o «Num.», es ese valor.',
  'Ignora «Cad», «Cad:», «Lote» y cualquier fecha de caducidad o de consumo preferente: no son la fecha del albarán.',
  'Extrae también los totales impresos: base imponible, IVA y total. Si no aparecen, null.',
  'Responde solo JSON: {"cabecera":{"numero":"","fecha":""},"lineas":[{"codigo":"","descripcion":"","cantidad":null,"unidad":"","precioBruto":null,"descuentoPct":null,"precioNeto":null,"importe":null,"ivaPct":null}],"totales":{"base":null,"iva":null,"total":null}}',
].join(' ');

/** Por encima de esto, cantidad × neto no cuadra con el importe. */
export const TOLERANCIA_LINEA_EUR = 0.02;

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

/** Código de artículo del proveedor: texto, con ceros, sin espacios. */
function codigoLeido(valor) {
  if (valor == null || typeof valor === 'boolean') return null;
  const s = String(valor).trim().replace(/\s+/g, '').toUpperCase();
  if (!/^[A-Z0-9._-]{1,40}$/.test(s)) return null;
  return s;
}

function textoCorto(valor, max) {
  if (typeof valor !== 'string') return null;
  const s = valor.replace(/\s+/g, ' ').trim().slice(0, max);
  return s || null;
}

/** `true` solo cuando hay cantidad, neto e importe y no cuadran a ±0,02. */
export function lecturaNoCuadra(cantidad, neto, importe) {
  if (cantidad == null || neto == null || importe == null) return false;
  return Math.abs(cantidad * neto - importe) > TOLERANCIA_LINEA_EUR + 1e-9;
}

/**
 * @param {string} texto respuesta del modelo.
 * @returns {{
 *   ok: boolean,
 *   lineas: object[],
 *   totales: { base: number|null, iva: number|null, total: number|null } | null,
 *   error: string|null,
 * }}
 */
export function validarRespuestaLineas(texto) {
  const fallo = (error) => ({ ok: false, lineas: [], totales: null, cabecera: null, error });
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
    const descripcion = textoCorto(bruta.descripcion, MAX_DESCRIPCION) || '';
    const bruto = numeroLeido(bruta.precioBruto) ?? numeroLeido(bruta.precio);
    const neto = numeroLeido(bruta.precioNeto);
    let descuento = numeroLeido(bruta.descuentoPct);
    if (descuento != null && (descuento < 0 || descuento > 100)) descuento = null;
    const cantidad = numeroLeido(bruta.cantidad);
    const importe = numeroLeido(bruta.importe);
    const linea = {
      codigoProveedor: codigoLeido(bruta.codigo),
      descripcionLeida: descripcion || null,
      cantidadLeida: cantidad,
      unidadLeida: textoCorto(typeof bruta.unidad === 'string' ? bruta.unidad.toUpperCase() : '', 20),
      precioLeido: bruto,
      descuentoPctLeido: descuento,
      precioNetoLeido: neto,
      importeLeido: importe,
      ivaPctLeido: numeroLeido(bruta.ivaPct),
      lecturaErronea: lecturaNoCuadra(cantidad, neto, importe),
    };
    const hayNumero = cantidad != null || bruto != null || neto != null || importe != null;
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
  const cab = datos.cabecera;
  let cabecera = null;
  if (cab && typeof cab === 'object' && !Array.isArray(cab)) {
    const numero = typeof cab.numero === 'string' ? cab.numero.trim().slice(0, 80) : '';
    const fecha = typeof cab.fecha === 'string' ? cab.fecha.trim().slice(0, 20) : '';
    if (numero || fecha) cabecera = { numero: numero || null, fecha: fecha || null };
  }
  return { ok: true, lineas, totales, cabecera, error: null };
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
    return { ok: true, lineas: r.lineas, totales: r.totales, cabecera: r.cabecera, modelo: salida?.model || modelo, recortadas };
  } catch (err) {
    console.warn('[albaranes/lineasIa] Falló la lectura con IA:', err?.message || err);
    return { ok: false, motivo: 'fallo', recortadas };
  }
}
