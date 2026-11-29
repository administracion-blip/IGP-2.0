/**
 * Cabecera de un albarán a partir del texto de sus páginas (funciones puras).
 *
 * CIF, nombre y totales con el extractor de facturas (`parseTextoFacturaCompleto`);
 * el número y la fecha con reglas propias, porque el de facturas busca
 * «factura» y penaliza justo las fechas junto a «albarán».
 */

import {
  extraerNumerosFacturaCandidatos,
  parseTextoFacturaCompleto,
  pickProveedorCifExcluyendoReceptorFuerte,
} from '../ocrFacturaEntidades.js';
import { normalizeCif } from '../empresaCif.js';
import { normDocProveedor } from './keys.js';

const VALOR = '([A-Z0-9](?:[A-Z0-9\\-\\/.]*[A-Z0-9])?)';
const SEPARADOR = '\\s*[:#.]?\\s*';
const NUM = '(?:n\\s*[º°o]\\.?|n\\.\\s*º|n[uú]m(?:ero)?\\.?)';

/** Por prioridad: la primera etiqueta que dé un valor válido manda. */
const ETIQUETAS_ALBARAN = [
  new RegExp(`\\b${NUM}\\s*(?:de(?:l)?\\s+)?albar[aá]n${SEPARADOR}${VALOR}`, 'gi'),
  new RegExp(`\\balbar[aá]n(?:\\s+de\\s+entrega)?\\s*${NUM}${SEPARADOR}${VALOR}`, 'gi'),
  new RegExp(`\\bnota\\s+de\\s+entrega(?:\\s*${NUM})?${SEPARADOR}${VALOR}`, 'gi'),
  new RegExp(`\\balbar[aá]n(?:\\s+de\\s+entrega)?${SEPARADOR}${VALOR}`, 'gi'),
  new RegExp(`\\balb\\.${SEPARADOR}${VALOR}`, 'gi'),
];

const PARECE_FECHA = /^\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}$/;
/** CIF/NIF tal cual, sin separadores: `A-2024/0012` es un nº de albarán, no un CIF. */
const PARECE_CIF = /^(?:[A-Z]\d{7}[A-Z0-9]|\d{8}[A-Z])$/i;

function numeroValido(valor, cifsConocidos) {
  const v = String(valor || '').trim();
  if (!v || !/\d/.test(v)) return false;
  if (PARECE_FECHA.test(v)) return false;
  if (PARECE_CIF.test(v)) return false;
  const n = normalizeCif(v);
  return !(n && cifsConocidos?.has(n));
}

/**
 * Nº de albarán del proveedor. Etiquetas «nº albarán», «albarán nº», «nota de
 * entrega», «albarán» y «alb.»; si no hay ninguna, el primer candidato a nº de
 * factura. '' si no se encuentra.
 * @param {string} texto
 * @param {Set<string>} [cifsConocidos] CIF normalizados que no pueden ser el número.
 */
export function extraerNumeroAlbaran(texto, cifsConocidos = new Set()) {
  const t = String(texto || '');
  if (!t.trim()) return '';
  for (const patron of ETIQUETAS_ALBARAN) {
    patron.lastIndex = 0;
    let m;
    while ((m = patron.exec(t)) !== null) {
      if (numeroValido(m[1], cifsConocidos)) return m[1].trim();
    }
  }
  return extraerNumerosFacturaCandidatos(t, cifsConocidos)[0] || '';
}

/** Fecha impresa del albarán (`YYYY-MM-DD`), puntuando la etiqueta que la precede. '' si no hay. */
export function extraerFechaAlbaran(texto) {
  const t = String(texto || '');
  const re = /(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/g;
  let mejor = '';
  let mejorPuntos = -Infinity;
  let m;
  while ((m = re.exec(t)) !== null) {
    const anio = m[3].length === 2 ? Number(`20${m[3]}`) : Number(m[3]);
    const mes = Number(m[2]);
    const dia = Number(m[1]);
    if (anio < 2000 || anio > 2100 || mes < 1 || mes > 12 || dia < 1 || dia > 31) continue;
    const fecha = new Date(Date.UTC(anio, mes - 1, dia));
    if (fecha.getUTCMonth() !== mes - 1) continue;
    const ctx = t.slice(Math.max(0, m.index - 45), m.index).toLowerCase();
    let puntos = 0;
    if (/fecha\s*(?:de(?:l)?\s+)?(?:albar[aá]n|entrega|emisi[oó]n|expedici[oó]n|documento)/.test(ctx)) puntos += 4;
    else if (/\bfecha\b|\bdate\b/.test(ctx)) puntos += 1;
    if (/vencimiento|venc\.|caducidad|consumo\s+preferente|pedido|pago|lote/.test(ctx)) puntos -= 3;
    if (puntos > mejorPuntos) {
      mejorPuntos = puntos;
      mejor = `${anio}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
    }
  }
  return mejor;
}

function cifsDelTexto(texto) {
  const cifs = [];
  const re = /\b([A-Z]\d{7}[A-Z0-9]|\d{8}[A-Z])\b/gi;
  let m;
  while ((m = re.exec(texto)) !== null) {
    const c = m[1].toUpperCase();
    if (!cifs.includes(c)) cifs.push(c);
  }
  return cifs;
}

/** CIF del proveedor (normalizado) de un texto; '' si no hay. */
export function cifProveedorDeTexto(texto, entidades) {
  const cifs = cifsDelTexto(texto);
  return normalizeCif(pickProveedorCifExcluyendoReceptorFuerte(texto, cifs, entidades)) || '';
}

function importeONull(valor, hayCoincidencia) {
  return hayCoincidencia && Number.isFinite(valor) && valor > 0 ? valor : null;
}

/**
 * @param {string[]} textos texto de cada página, en orden.
 * @returns {{
 *   cifLeido: string|null, proveedorNombreLeido: string|null,
 *   numeroProveedor: string|null, numeroProveedorNorm: string|null,
 *   fechaProveedor: string|null,
 *   totalesLeidos: { base: number|null, iva: number|null, total: number|null } | null,
 * }}
 */
export function leerCabecera(textos) {
  const texto = (Array.isArray(textos) ? textos : []).map((t) => String(t || '')).join('\n');
  const vacio = {
    cifLeido: null,
    proveedorNombreLeido: null,
    numeroProveedor: null,
    numeroProveedorNorm: null,
    fechaProveedor: null,
    totalesLeidos: null,
  };
  if (!texto.trim()) return vacio;

  const p = parseTextoFacturaCompleto(texto);
  const cif = normalizeCif(p.proveedor_cif) || '';
  const entidad = (p.entidades_candidatas || []).find((e) => normalizeCif(e.cif) === cif);
  const cifsConocidos = new Set((p.cifs || []).map((c) => normalizeCif(c)).filter(Boolean));
  const numero = extraerNumeroAlbaran(texto, cifsConocidos);
  const totales = {
    base: importeONull(p.baseImponible, (p.baseMatches || []).length > 0),
    iva: importeONull(p.totalIva, (p.ivaMatches || []).length > 0),
    total: importeONull(p.totalFactura, (p.totalMatches || []).length > 0),
  };
  const hayTotales = totales.base != null || totales.iva != null || totales.total != null;

  return {
    cifLeido: cif || null,
    proveedorNombreLeido: String(entidad?.nombre_candidato || '').trim() || null,
    numeroProveedor: numero || null,
    numeroProveedorNorm: normDocProveedor(numero) || null,
    fechaProveedor: extraerFechaAlbaran(texto) || null,
    totalesLeidos: hayTotales ? totales : null,
  };
}
