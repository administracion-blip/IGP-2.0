/**
 * Extracción de entidades (CIF), parseo de factura con retención y reconciliación emisor/receptor.
 * La lógica fuerte vive aquí; facturacion.js solo conecta I/O (BD, HTTP).
 */

import { normalizeCif, cifDigitsOnly, pareceCifNifEspanol } from './empresaCif.js';
import { limpiarIban, validarIban } from './remesas/iban.js';
import {
  parseDesgloseFiscalFromText,
  fuenteRegexCuotaRetencion,
  conservarFilasDesglose,
  agregarResumenDesdeDesglose,
  debeUsarAgregadosDesglose,
  validarCoherenciaDesglose,
  totalEsperadoDesdeDesglose,
  usarValidacionDesgloseMultiple,
  importeEscritoCercaDelResumen,
  AVISO_DESGLOSE_NO_CUADRA,
  AVISO_DESGLOSE_NO_LEIDO,
} from './ocrFacturaDesglose.js';

export const RECEPTOR_LABELS_CTX =
  /\b(cliente|destinatario|adquiriente|receptor|facturar\s*a|bill\s*to|ship\s*to|comprador|datos\s*del?\s*cliente)\b/i;
const EMISOR_LABELS_CTX =
  /\b(emisor|proveedor|expedidor|raz[oó]n\s*social|vendedor|datos\s*del?\s*(?:emisor|proveedor))\b/i;
const CONTEXT_RADIUS_CIF = 200;

function round2(n) {
  return Math.round(Number(n) * 100) / 100;
}

/** Misma lógica que en facturacion.js (formato europeo). */
export function normalizeImporteFacturaEsp(raw) {
  if (raw == null || raw === '') return NaN;
  let s = String(raw).trim();
  s = s.replace(/€/g, '').replace(/\u00A0/g, '').replace(/\s+/g, '');
  s = s.replace(/[^\d.,\-]/g, '');
  if (!s || s === '-') return NaN;

  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');

  if (lastComma > lastDot) {
    const n = parseFloat(s.replace(/\./g, '').replace(',', '.'));
    return Number.isFinite(n) ? n : NaN;
  }
  if (lastDot > lastComma && lastComma >= 0) {
    const n = parseFloat(s.replace(/,/g, ''));
    return Number.isFinite(n) ? n : NaN;
  }
  if (lastComma !== -1 && lastDot === -1) {
    const n = parseFloat(s.replace(',', '.'));
    return Number.isFinite(n) ? n : NaN;
  }
  if (lastDot !== -1 && lastComma === -1) {
    const parts = s.split('.');
    if (parts.length === 2 && parts[1].length <= 2) {
      return parseFloat(s);
    }
    if (parts.length > 2) {
      const sign = s.startsWith('-') ? -1 : 1;
      const n = parseFloat(s.replace(/^-/, '').split('.').join(''));
      return Number.isFinite(n) ? sign * n : NaN;
    }
    if (parts.length === 2 && parts[1].length === 3) {
      return parseFloat(s.replace('.', ''));
    }
    return parseFloat(s);
  }
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : NaN;
}

function scoreEmisorReceptorEnContexto(text, cif, pos) {
  let score_emisor = 0;
  let score_receptor = 0;
  if (pos < 0) return { score_emisor: 0, score_receptor: 0, pos };

  const ctxStart = Math.max(0, pos - CONTEXT_RADIUS_CIF);
  const ctxEnd = Math.min(text.length, pos + String(cif).length + CONTEXT_RADIUS_CIF);
  const context = text.slice(ctxStart, ctxEnd);

  if (RECEPTOR_LABELS_CTX.test(context)) score_receptor += 10;
  if (EMISOR_LABELS_CTX.test(context)) score_emisor += 10;

  const lower = text.toLowerCase();
  const beforeCif = lower.slice(Math.max(0, pos - 60), pos);
  if (/\b(nif|cif|vat)\s*[:.]?\s*$/i.test(beforeCif)) {
    score_emisor += 2;
    score_receptor += 1;
  }
  const earlyBias = (1 - pos / Math.max(text.length, 1)) * 2;
  score_emisor += earlyBias * 0.3;

  return { score_emisor, score_receptor, pos };
}

export function netEmisorScore(e) {
  return (e.score_emisor ?? 0) - (e.score_receptor ?? 0);
}

function normalizeNombreComparacion(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9áéíóúñü\s]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Umbral alto: Jaccard en tokens > 2 caracteres. */
export function nombreSimilaridadFuerte(a, b) {
  if (!a || !b || a.length < 8 || b.length < 8) return false;
  const ta = a.split(' ').filter((t) => t.length > 2);
  const tb = b.split(' ').filter((t) => t.length > 2);
  if (ta.length === 0 || tb.length === 0) return false;
  const setA = new Set(ta);
  const setB = new Set(tb);
  let inter = 0;
  for (const t of setA) if (setB.has(t)) inter += 1;
  const union = setA.size + setB.size - inter;
  const j = union > 0 ? inter / union : 0;
  if (j >= 0.55) return true;
  const short = a.length <= b.length ? a : b;
  const long = a.length > b.length ? a : b;
  if (short.length >= 10 && long.includes(short.slice(0, Math.min(12, short.length)))) return true;
  return false;
}

function inferNombreNearCif(text, cif, pos) {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const cifNorm = String(cif).replace(/\s/g, '');
  const idx = lines.findIndex((l) => l.replace(/\s/g, '').includes(cifNorm));
  if (idx >= 0) {
    for (let i = idx - 1; i >= Math.max(0, idx - 4); i--) {
      const candidate = lines[i];
      if (
        candidate.length >= 3 &&
        candidate.length < 120 &&
        !/^\d{1,2}[\/\-]/.test(candidate) &&
        !/^[A-Z0-9]{8,}$/i.test(candidate) &&
        !RECEPTOR_LABELS_CTX.test(candidate) &&
        !/^\d+[.,]\d{2}\s*€?$/.test(candidate)
      ) {
        return candidate.replace(/^[\s\-–—]+/, '').slice(0, 120);
      }
    }
  }
  const sl = text.slice(Math.max(0, pos - 400), pos + 80).match(
    /([A-ZÁÉÍÓÚÑ][A-Za-zÁÉÍÓÚáéíóúñ0-9\s.,&\-]{3,80}(?:S\.?L\.?U\.?|S\.?L\.?|S\.?A\.?|S\.?C\.?O\.?O\.?P\.?))\.?/i,
  );
  return sl ? sl[1].trim().replace(/\s+/g, ' ').slice(0, 120) : '';
}

function inferDireccionNearCif(text, cif, pos) {
  const slice = text.slice(Math.max(0, pos - 30), Math.min(text.length, pos + 200));
  const m = slice.match(
    /([A-ZÁÉÍÓÚÑa-záéíóúñ0-9\s.,º°\-]+\d{1,5}[^,\n]*,\s*\d{5}\s+[A-ZÁÉÍÓÚÑa-záéíóúñ\s\-]+)/i,
  );
  if (m) return m[1].replace(/\s+/g, ' ').trim().slice(0, 200);
  const m2 = slice.match(/(C\/|Calle|Av\.?|Avda|Plaza|P\.º)\s+[^,\n]+,\s*\d{1,5}\s*[^,\n]*/i);
  return m2 ? m2[0].trim().slice(0, 200) : '';
}

const IBAN_MIN_LEN = 15;
const IBAN_MAX_LEN = 34;
/** Arranque de IBAN: país + dígitos de control, con prefijo «IBAN» opcional. */
const IBAN_INICIO_REGEX = /\b(?:IBAN\s*[:.\-]?\s*)?[A-Z]{2}[ \t.\-]{0,2}\d{2}/gi;
/** Separador entre grupos: espacios, guiones, puntos y como mucho un salto de línea. */
const IBAN_SEPARADOR_REGEX = /^[ \t.\-]{0,4}\r?\n?[ \t.\-]{0,4}/;
const IBAN_GRUPO_REGEX = /^[A-Za-z0-9]{1,30}/;

/**
 * Posiciones del texto donde termina cada grupo del posible IBAN que arranca en `desde`.
 * Sirven como puntos de corte: el OCR pega detrás del número el nombre del banco,
 * el BIC o el titular, y solo uno de los cortes supera el módulo 97.
 */
function cortesGruposIban(text, desde) {
  const cortes = [];
  let cursor = desde;
  let largo = 4; // país + dígitos de control
  while (largo < IBAN_MAX_LEN) {
    const ventana = text.slice(cursor, cursor + 96);
    const sep = ventana.match(IBAN_SEPARADOR_REGEX)[0];
    const grupoMatch = ventana.slice(sep.length).match(IBAN_GRUPO_REGEX);
    if (!grupoMatch) break;
    const grupo = grupoMatch[0];
    const soloLetras = !/\d/.test(grupo);
    if (soloLetras && (largo >= IBAN_MIN_LEN || grupo.length >= 5)) break;
    if (largo + grupo.length > IBAN_MAX_LEN) break;
    cursor += sep.length + grupo.length;
    largo += grupo.length;
    cortes.push(cursor);
  }
  return cortes;
}

/**
 * IBAN válidos (módulo 97) presentes en un texto OCR, únicos y normalizados.
 * Tolera espacios, guiones, saltos de línea y el prefijo «IBAN:».
 * La validación descarta cuentas enmascaradas y ruido que solo se parece a un IBAN.
 * @param {string} text
 * @returns {{ iban: string, pos: number }[]}
 */
export function extraerIbansDeTexto(text) {
  const t = String(text ?? '');
  if (!t.trim()) return [];
  const encontrados = [];
  const vistos = new Set();
  IBAN_INICIO_REGEX.lastIndex = 0;
  let m;
  while ((m = IBAN_INICIO_REGEX.exec(t)) !== null) {
    const cortes = cortesGruposIban(t, m.index + m[0].length);
    for (let i = cortes.length - 1; i >= 0; i--) {
      const { valido, iban } = validarIban(limpiarIban(t.slice(m.index, cortes[i])));
      if (!valido) continue;
      if (!vistos.has(iban)) {
        vistos.add(iban);
        encontrados.push({ iban, pos: m.index });
      }
      break;
    }
  }
  return encontrados;
}

/** IBAN normalizado si supera el módulo 97; cadena vacía en cualquier otro caso. */
export function ibanValidoONada(raw) {
  if (!raw) return '';
  const { valido, iban } = validarIban(limpiarIban(raw));
  return valido ? iban : '';
}

/**
 * Un único IBAN en el documento es el del emisor: va a la entidad con mejor score
 * de emisor y a ninguna otra. Con varios, a cada entidad el más cercano en el texto.
 */
function asignarIbansAEntidades(entidades, ibans) {
  const asignados = entidades.map(() => '');
  if (!entidades.length || !ibans.length) return asignados;

  if (ibans.length === 1) {
    let mejor = 0;
    for (let i = 1; i < entidades.length; i++) {
      if (netEmisorScore(entidades[i]) > netEmisorScore(entidades[mejor])) mejor = i;
    }
    asignados[mejor] = ibans[0].iban;
    return asignados;
  }

  entidades.forEach((e, i) => {
    let mejor = null;
    for (const cand of ibans) {
      const dist = Math.abs(cand.pos - (e.pos ?? 0));
      if (!mejor || dist < mejor.dist) mejor = { dist, iban: cand.iban };
    }
    asignados[i] = mejor ? mejor.iban : '';
  });
  return asignados;
}

/**
 * Entidades candidatas (CIF únicos con mejor score neto emisor/receptor).
 */
export function extraerEntidadesCandidatas(text) {
  if (!text || !String(text).trim()) return [];
  const cifRegex = /\b([A-Z]\d{7}[A-Z0-9]|\d{8}[A-Z])\b/gi;
  const seen = new Map();
  let m;
  while ((m = cifRegex.exec(text)) !== null) {
    const cifRaw = m[1].toUpperCase();
    const pos = m.index;
    const scores = scoreEmisorReceptorEnContexto(text, cifRaw, pos);
    const net = scores.score_emisor - scores.score_receptor;
    const prev = seen.get(cifRaw);
    const prevNet = prev ? netEmisorScore(prev) : -999;
    if (!prev || net > prevNet) {
      const ctxStart = Math.max(0, pos - 120);
      const ctxEnd = Math.min(text.length, pos + cifRaw.length + 120);
      seen.set(cifRaw, {
        cif: cifRaw,
        pos,
        score_emisor: scores.score_emisor,
        score_receptor: scores.score_receptor,
        contexto: text.slice(ctxStart, ctxEnd).replace(/\s+/g, ' ').slice(0, 400),
        nombre_candidato: inferNombreNearCif(text, cifRaw, pos),
        direccion_candidata: inferDireccionNearCif(text, cifRaw, pos),
      });
    }
  }
  const arr = Array.from(seen.values());
  const ibansAsignados = asignarIbansAEntidades(arr, extraerIbansDeTexto(text));
  return arr.map((e, i) => {
    const net = netEmisorScore(e);
    let rol_provisional = 'desconocido';
    if (net > 2) rol_provisional = 'emisor';
    else if (net < -2) rol_provisional = 'receptor';
    const cifCanon = normalizeCif(e.cif) || e.cif;
    return {
      id: `ent_${i}_${cifCanon}`,
      cif: cifCanon,
      nombre_candidato: e.nombre_candidato || '',
      direccion_candidata: e.direccion_candidata || '',
      iban_candidato: ibansAsignados[i] || '',
      contexto: e.contexto || '',
      score_emisor: round2(e.score_emisor),
      score_receptor: round2(e.score_receptor),
      rol_provisional,
    };
  });
}

export function pickProveedorCif(text, cifs, entidades) {
  if (!cifs.length) return '';
  if (cifs.length === 1) return cifs[0];

  if (entidades && entidades.length > 0) {
    const byCif = new Map(entidades.map((e) => [normalizeCif(e.cif) || e.cif, e]));
    const scored = cifs.map((cif) => {
      const ec = byCif.get(normalizeCif(cif) || cif);
      const net = ec ? netEmisorScore(ec) : 0;
      return { cif, net };
    });
    scored.sort((a, b) => b.net - a.net);
    return scored[0].cif;
  }

  const RECEPTOR_LABELS = RECEPTOR_LABELS_CTX;
  const EMISOR_LABELS = EMISOR_LABELS_CTX;
  const lower = text.toLowerCase();
  const CONTEXT_RADIUS = CONTEXT_RADIUS_CIF;

  const scores = cifs.map((cif) => {
    const cifRegex = new RegExp(cif.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
    let pos = -1;
    const match = cifRegex.exec(text);
    if (match) pos = match.index;

    let score = 0;

    if (pos >= 0) {
      const ctxStart = Math.max(0, pos - CONTEXT_RADIUS);
      const ctxEnd = Math.min(text.length, pos + cif.length + CONTEXT_RADIUS);
      const context = text.slice(ctxStart, ctxEnd);

      if (RECEPTOR_LABELS.test(context)) score -= 10;
      if (EMISOR_LABELS.test(context)) score += 10;

      const beforeCif = lower.slice(Math.max(0, pos - 60), pos);
      if (/\b(nif|cif|vat)\s*[:.]?\s*$/i.test(beforeCif)) score += 2;

      score -= pos / text.length * 2;
    }

    return { cif, score, pos };
  });

  scores.sort((a, b) => b.score - a.score);
  return scores[0].cif;
}

/**
 * No elegir como proveedor un CIF cuya entidad queda claramente como receptor (p. ej. bloque «Datos del cliente»).
 */
export function pickProveedorCifExcluyendoReceptorFuerte(text, cifs, entidades) {
  if (!cifs.length) return '';
  const filtered = cifs.filter((cif) => {
    const e = entidades?.find((x) => normalizeCif(x.cif) === normalizeCif(cif));
    if (!e) return true;
    const net = netEmisorScore(e);
    return net > -2.5;
  });
  const usable = filtered.length ? filtered : cifs;
  return pickProveedorCif(text, usable, entidades);
}

export function ambiguedadProveedorDesdeEntidades(entidades) {
  if (!entidades || entidades.length < 2) return false;
  const sorted = [...entidades].sort((a, b) => netEmisorScore(b) - netEmisorScore(a));
  const n0 = netEmisorScore(sorted[0]);
  const n1 = netEmisorScore(sorted[1]);
  return Math.abs(n0 - n1) < 1.5;
}

/** Etiqueta fiscal inmediatamente a la izquierda del match (CIF/NIF/VAT…). */
const LABEL_FISCAL_ANTES =
  /\b(?:nif|cif|n\.?\s*i\.?\s*f\.?|vat|tax\s*id|identificaci[oó]n\s+fiscal)\b[\s:.\-]*$/i;

function etiquetaFiscalAntes(text, index) {
  const before = text.slice(Math.max(0, index - 48), index);
  return LABEL_FISCAL_ANTES.test(before);
}

function esCandidatoNumeroFactura(val, cifsConocidos) {
  const compact = String(val || '')
    .trim()
    .replace(/\s+/g, '');
  if (!compact || compact.length < 2) return false;
  if (!/\d/.test(compact)) return false;
  if (pareceCifNifEspanol(compact)) return false;
  if (/^\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4}$/.test(compact)) return false;
  if (/^\d{1,3}(?:\.\d{3})*,\d{2}$/.test(compact) || /^\d+\.\d{2}$/.test(compact)) return false;
  if (/^\d{1,3}(?:,\d{3})+$/.test(compact)) return false;
  if (/^[A-Z]{2}\d{2}[A-Z0-9]{10,}$/i.test(compact)) return false;
  const norm = normalizeCif(compact);
  if (norm && cifsConocidos instanceof Set && cifsConocidos.has(norm)) return false;
  return true;
}

const DESCARTE_AL_FINAL =
  /\b(?:albar[aá]n(?:es)?|pedidos?|clientes?|presupuestos?|referencias?|contratos?|ibans?|tel[eé]fonos?|c[oó]digos?\s+postales?|subtotales?|totales?|importes?|bases?|fechas?|vencimientos?|rectifica(?:tiva|da)?|anula(?:r|da|ci[oó]n)?)\s*$/i;
const CONECTOR_AL_FINAL =
  /(?:\bn\.?\s*[ºo°]\.?|\bn[ºo°]\.?|\b(?:n[uú]m(?:ero)?\.?|de|del|la|el|los|las|a|al|no\.?|number)\b|#|:|\.|,|\s)+$/i;
const ETIQUETA_AL_FINAL = /(?:\b(?:facturas?|fact\.?|fra\.?|invoice)\b|\s)+$/i;
const PUENTE_AL_FINAL = /\b[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]{2,}\s*$/;

/** El número lo presenta albarán, total, rectificativa, etc., no la etiqueta de factura. */
function vaDetrasDeDescarte(text, captureIndex) {
  let cola = String(text || '').slice(Math.max(0, captureIndex - 80), captureIndex);
  const quitar = (re) => {
    const siguiente = cola.replace(re, '');
    if (siguiente === cola) return false;
    cola = siguiente;
    return true;
  };
  for (let i = 0; i < 6; i++) {
    if (DESCARTE_AL_FINAL.test(cola)) return true;
    if (quitar(ETIQUETA_AL_FINAL)) continue;
    if (quitar(CONECTOR_AL_FINAL)) continue;
    break;
  }
  if (DESCARTE_AL_FINAL.test(cola)) return true;
  if (PUENTE_AL_FINAL.test(cola)) {
    quitar(PUENTE_AL_FINAL);
    quitar(CONECTOR_AL_FINAL);
    if (DESCARTE_AL_FINAL.test(cola)) return true;
  }
  return false;
}

/** `121` recortado de `121,00` sigue siendo un importe, no un nº de factura. */
function esImportePegado(fuente, capturaEn, val) {
  const despues = String(fuente || '').slice(capturaEn + val.length, capturaEn + val.length + 4);
  return /^[.,]\d{2}(?!\d)/.test(despues);
}

function aplanarLineas(lineas) {
  if (!Array.isArray(lineas)) return [];
  const out = [];
  for (const x of lineas) {
    if (Array.isArray(x)) out.push(...x.map((s) => String(s ?? '')));
    else out.push(String(x ?? ''));
  }
  return out;
}

/** `Factura  2026/9,001  1  02/02/2026`: el número va entre el tipo y la página. */
function numeroTrasTipoDocumento(lineas, cifsConocidos) {
  const re =
    /^facturas?\s+([A-Z0-9][A-Z0-9\-\/.]*(?:,\d{3})?)\s+\d{1,4}\s+\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4}\b/i;
  for (const linea of lineas) {
    const t = String(linea || '').trim();
    if (/^albar/i.test(t)) continue;
    const m = re.exec(t);
    if (!m) continue;
    const val = m[1].replace(/[.,\-/]+$/, '');
    if (!esCandidatoNumeroFactura(val, cifsConocidos)) continue;
    return val;
  }
  return '';
}

/**
 * Candidatos a nº de factura del proveedor. Primero las etiquetas de factura.
 * Si no hay ninguna, se mantiene el «nº» genérico. Un mismo número repetido
 * cuenta una sola vez. Dos números distintos empatados dejan la lista vacía.
 * @param {string} text
 * @param {Set<string>} [cifsConocidos] CIFs ya detectados (normalizados)
 * @param {{ textoPagina1?: string, indiceFecha?: number|null }} [opciones]
 * @returns {string[]}
 */
export function extraerNumerosFacturaCandidatos(text, cifsConocidos = new Set(), opciones = {}) {
  const fuente = String(text || '');
  const pagina1 = String(opciones?.textoPagina1 || '');
  const indiceFecha = Number.isFinite(opciones?.indiceFecha) ? opciones.indiceFecha : null;
  const inicioPagina1 = pagina1 && fuente.startsWith(pagina1) ? 0 : 0;
  const finPagina1 = pagina1 && fuente.startsWith(pagina1) ? pagina1.length : fuente.length;
  const limiteCabecera = inicioPagina1 + Math.min(500, finPagina1 - inicioPagina1);

  const deFila = numeroTrasTipoDocumento(
    [...aplanarLineas(opciones?.lineas), ...fuente.split(/\r?\n/)],
    cifsConocidos,
  );
  if (deFila) return [deFila];

  const etiqueta =
    /(?:factura\s*n\.?[ºo°]\.?|n\.?[ºo°]\.?\s*(?:de\s+)?facturas?|n[uú]m(?:ero)?\.?\s*(?:de\s+)?facturas?|facturas?|fact\.?|fra\.?|invoice(?:\s*(?:no\.?|number|#))?)[:\s#nºo°.]*\s*([A-Z0-9][A-Z0-9\-\/.]*(?:,\d{3})?)/gi;
  const generico = /(?:nº|n\.º|n[o°]\.?|núm\.?|número)[:\s]+([A-Z0-9][A-Z0-9\-\/.]*(?:,\d{3})?)/gi;

  const recoger = (regex) => {
    const out = [];
    let m;
    while ((m = regex.exec(fuente)) !== null) {
      const bruto = String(m[1] || '').replace(/[.,\-/]+$/, '');
      const val = bruto.trim();
      const capturaEn = m.index + m[0].lastIndexOf(m[1]);
      if (!val || !esCandidatoNumeroFactura(val, cifsConocidos)) continue;
      if (esImportePegado(fuente, capturaEn, val)) continue;
      if (etiquetaFiscalAntes(fuente, m.index)) continue;
      if (vaDetrasDeDescarte(fuente, capturaEn)) continue;
      out.push({ val, index: capturaEn });
    }
    return out;
  };

  const recogerConReset = (regex) => {
    regex.lastIndex = 0;
    return recoger(regex);
  };

  const enCabecera = (c) => c.index >= inicioPagina1 && c.index < limiteCabecera && c.index < finPagina1;
  const distanciaFecha = (c) => (indiceFecha == null ? 0 : Math.abs(c.index - indiceFecha));

  const porNumero = (lista) => {
    const mapa = new Map();
    for (const c of lista) {
      const clave = c.val.toUpperCase().replace(/\s+/g, '');
      const prev = mapa.get(clave);
      if (!prev) {
        mapa.set(clave, c);
        continue;
      }
      const mejorCabecera = enCabecera(c) && !enCabecera(prev);
      const mismaZona = enCabecera(c) === enCabecera(prev);
      if (mejorCabecera || (mismaZona && distanciaFecha(c) < distanciaFecha(prev))) mapa.set(clave, c);
    }
    return [...mapa.values()];
  };

  const fuertes = porNumero(recogerConReset(etiqueta));
  if (fuertes.length === 1) return [fuertes[0].val];
  if (fuertes.length > 1) {
    fuertes.sort((a, b) => {
      const cab = Number(enCabecera(b)) - Number(enCabecera(a));
      if (cab) return cab;
      const dist = distanciaFecha(a) - distanciaFecha(b);
      if (dist) return dist;
      return a.index - b.index;
    });
    const a = fuertes[0];
    const b = fuertes[1];
    const mismaZona = enCabecera(a) === enCabecera(b);
    const distanciasIguales = Math.abs(distanciaFecha(a) - distanciaFecha(b)) <= 40;
    if (mismaZona && distanciasIguales) return [];
    return [a.val];
  }

  const vistos = new Set();
  const genericos = [];
  for (const c of recogerConReset(generico)) {
    const clave = c.val.toUpperCase().replace(/\s+/g, '');
    if (vistos.has(clave)) continue;
    vistos.add(clave);
    genericos.push(c.val);
  }
  return genericos;
}

/**
 * Normaliza el array de páginas del PDF o del OCR. `null` si no hay texto útil:
 * el resumen sigue leyéndose en el texto unido, como hasta ahora.
 */
export function paginasParaResumenIva(paginas) {
  if (!Array.isArray(paginas)) return null;
  const out = paginas.map((p) => String(p ?? ''));
  if (!out.some((p) => p.trim())) return null;
  return out;
}

/** Una fila de IVA con base: eso es un resumen, no una mención suelta ni una retención sola. */
function paginaTieneResumenIva(texto, parseImporte) {
  if (!String(texto || '').trim()) return false;
  const { lineas } = parseDesgloseFiscalFromText(texto, parseImporte);
  return lineas.some((l) => l.tipo === 'iva' && Number(l.base) > 0);
}

/**
 * Texto del resumen de IVA. Recorre las páginas de la última a la primera.
 * Si ninguna trae una fila de IVA con base, se usa el texto unido (como antes).
 * CIF, proveedor, fecha y número no pasan por aquí.
 */
export function textoParaDesglose(text, paginas, parseImporte) {
  const unido = String(text ?? '');
  const lista = paginasParaResumenIva(paginas);
  if (!lista || typeof parseImporte !== 'function') return unido;
  for (let i = lista.length - 1; i >= 0; i--) {
    if (paginaTieneResumenIva(lista[i], parseImporte)) return lista[i];
  }
  return unido;
}

function paginasDesdeLineas(lineas) {
  if (!Array.isArray(lineas) || lineas.length === 0) return null;
  if (lineas.every((x) => Array.isArray(x))) {
    const out = lineas.map((ls) => ls.map((s) => String(s ?? '')).join('\n'));
    return out.some((p) => p.trim()) ? out : null;
  }
  const una = lineas.map((s) => String(s ?? '')).join('\n');
  return una.trim() ? [una] : null;
}

function cuotaPareceIvaReal(base, cuota) {
  if (!(base > 0) || !(cuota > 0)) return false;
  return [21, 10, 5, 4].some((t) => Math.abs(round2((base * t) / 100) - round2(cuota)) <= 0.02);
}

function leerTotalEnFuente(fuente, ctx) {
  const { importesSeguidosTrasTotal, baseImponible, totalIva, retencion } = ctx;
  const reE = new RegExp(
    `(?:total\\s+factura|importe\\s+total|total\\s+a\\s+pagar)\\s*:?\\s*([^\\n]{0,80})`,
    'gi',
  );
  const reG = new RegExp(`\\btotal\\b\\s*:?\\s*([^\\n]{0,80})`, 'gi');
  const especificos = [];
  const genericos = [];
  let m;
  while ((m = reE.exec(fuente)) !== null) {
    const v = importesSeguidosTrasTotal(m[1]);
    if (v > 0) especificos.push(v);
  }
  while ((m = reG.exec(fuente)) !== null) {
    const v = importesSeguidosTrasTotal(m[1]);
    if (v > 0) genericos.push(v);
  }
  const esperado = baseImponible > 0 ? round2(baseImponible + totalIva - retencion) : 0;
  const cuadra = (v) => esperado > 0 && Math.abs(v - esperado) <= 0.05;
  if (especificos.length > 0) return especificos.find(cuadra) ?? especificos[especificos.length - 1];
  const coherente = genericos.find(cuadra);
  if (coherente != null) return coherente;
  const candidates = genericos.filter((v) => !baseImponible || v !== baseImponible);
  if (candidates.length > 0) return candidates[candidates.length - 1];
  if (genericos.length > 0) return genericos[genericos.length - 1];
  return 0;
}

/**
 * total_factura = base_imponible + total_iva - retencion (coherencia con redondeo 2 decimales).
 * `opciones.paginas`: texto de cada página, en orden. No cambia CIF, proveedor, fecha ni número.
 */
export function parseTextoFacturaCompleto(text, opciones = {}) {
  const parseImporte = (str) => normalizeImporteFacturaEsp(str);
  const paginas = paginasParaResumenIva(opciones?.paginas);
  const paginasLinea = paginasDesdeLineas(opciones?.lineas);
  let textoDesglose = textoParaDesglose(text, paginas, parseImporte);
  if (paginasLinea) {
    const candidato = textoParaDesglose(paginasLinea.join('\n'), paginasLinea, parseImporte);
    const prueba = parseDesgloseFiscalFromText(candidato, parseImporte);
    const totalLin = Number(prueba.meta?.total_detectado) || 0;
    const tieneIva = prueba.lineas.some((l) => l.tipo === 'iva' && Number(l.base) > 0);
    const cuadra = tieneIva && (totalLin <= 0 || validarCoherenciaDesglose(prueba.lineas, totalLin).ok);
    if (cuadra) textoDesglose = candidato;
  }
  let m;

  const entidades_candidatas = extraerEntidadesCandidatas(text);
  const ibans = extraerIbansDeTexto(text).map((x) => x.iban);

  const cifs = [];
  const cifRegex = /\b([A-Z]\d{7}[A-Z0-9]|\d{8}[A-Z])\b/gi;
  while ((m = cifRegex.exec(text)) !== null) {
    if (!cifs.includes(m[1].toUpperCase())) cifs.push(m[1].toUpperCase());
  }
  const proveedor_cif = pickProveedorCifExcluyendoReceptorFuerte(text, cifs, entidades_candidatas);
  const ambiguedad_proveedor = ambiguedadProveedorDesdeEntidades(entidades_candidatas);

  const fechas = [];
  const fechasConContexto = [];
  const fechaRegex = /(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{2,4})/g;
  while ((m = fechaRegex.exec(text)) !== null) {
    let y = m[3].length === 2 ? '20' + m[3] : m[3];
    const yNum = parseInt(y, 10);
    if (yNum < 2000 || yNum > 2100) continue;
    const day = parseInt(m[1], 10);
    const month = parseInt(m[2], 10);
    if (day >= 1 && day <= 31 && month >= 1 && month <= 12) {
      const iso = `${y}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      fechas.push(iso);
      fechasConContexto.push({
        iso,
        index: m.index,
        contexto: text.slice(Math.max(0, m.index - 45), m.index).toLowerCase(),
      });
    }
  }
  // Fecha de emisión probable: puntuar por la etiqueta que precede a cada fecha
  // en vez de coger la primera del documento (que puede ser vencimiento,
  // fecha de pedido o de entrega).
  let fecha_emision_probable = fechas[0] || '';
  let indiceFechaEmision = fechasConContexto[0]?.index ?? null;
  if (fechasConContexto.length > 1) {
    let mejorScore = -Infinity;
    for (const fc of fechasConContexto) {
      let score = 0;
      if (/fecha\s+(?:de\s+)?(?:factura|emisi[oó]n|expedici[oó]n)|invoice\s+date/i.test(fc.contexto)) score += 4;
      else if (/\bfecha\b|\bdate\b/i.test(fc.contexto)) score += 1;
      if (/vencimiento|venc\.|due\s+date|caducidad|entrega|pedido|albar[aá]n|pago/i.test(fc.contexto)) score -= 3;
      if (score > mejorScore) {
        mejorScore = score;
        fecha_emision_probable = fc.iso;
        indiceFechaEmision = fc.index;
      }
    }
  }

  let totalFactura = 0;
  let baseImponible = 0;
  let totalIva = 0;
  let retencion = 0;

  const amountInner = '\\d{1,3}(?:[.,]\\d{3})*[.,]\\d{2}';
  const amountCapture = `(${amountInner})`;

  const totalSpecificRegex = new RegExp(
    `(?:total\\s+factura|importe\\s+total|total\\s+a\\s+pagar)\\s*:?\\s*([^\\n]{0,80})`,
    'gi',
  );
  const totalGenericRegex = new RegExp(`\\btotal\\b\\s*:?\\s*([^\\n]{0,80})`, 'gi');

  // Tras «total» puede haber varios importes seguidos (base, cuota y total).
  // Si uno es la suma de los otros, ese es el total. Si no, se queda el primero.
  const importesSeguidosTrasTotal = (fragmento) => {
    const tokenImporte = new RegExp(`^(${amountInner})€?$`, 'i');
    const relleno = /^(?:en|euros?|eur|€|de|el|la|:|-)$/i;
    const importes = [];
    let empezo = false;
    for (const tokRaw of String(fragmento || '').split(/\s+/)) {
      if (!tokRaw) continue;
      const tok = tokRaw.replace(/€/g, '');
      const hallado = tokenImporte.exec(tok);
      if (hallado) {
        const v = parseImporte(hallado[1]);
        if (!Number.isNaN(v) && v > 0) {
          empezo = true;
          importes.push(round2(v));
        }
        if (importes.length >= 6) break;
        continue;
      }
      if (!empezo) continue;
      if (relleno.test(tokRaw)) continue;
      break;
    }
    if (importes.length === 0) return 0;
    if (importes.length >= 2) {
      for (let i = importes.length - 1; i >= 0; i--) {
        let resto = 0;
        for (let j = 0; j < importes.length; j++) {
          if (j !== i) resto = round2(resto + importes[j]);
        }
        if (Math.abs(resto - importes[i]) <= 0.02) return importes[i];
      }
    }
    return importes[0];
  };
  const baseRegex = new RegExp(
    `(?:base\\s*imponible|subtotal|base\\s+i)[:\\s]*${amountCapture}\\s*€?`,
    'gi',
  );
  const ivaRegex = new RegExp(
    `(?:cuota\\s*iva|iva\\s*(?:\\d+\\s*%?\\s*)?|total\\s*iva|importe\\s*iva)[:\\s]*${amountCapture}\\s*€?`,
    'gi',
  );
  const retencionRegex = new RegExp(
    `${fuenteRegexCuotaRetencion(amountInner)}\\s*€?`,
    'gi',
  );

  const baseMatches = [];
  while ((m = baseRegex.exec(text)) !== null) {
    const v = parseImporte(m[1]);
    if (!Number.isNaN(v) && v > 0) baseMatches.push(v);
  }
  if (baseMatches.length > 0) baseImponible = baseMatches[baseMatches.length - 1];

  const ivaMatches = [];
  while ((m = ivaRegex.exec(text)) !== null) {
    const v = parseImporte(m[1]);
    if (!Number.isNaN(v) && v > 0) ivaMatches.push(v);
  }
  if (ivaMatches.length > 0) totalIva = ivaMatches[ivaMatches.length - 1];

  const retencionMatches = [];
  while ((m = retencionRegex.exec(text)) !== null) {
    const v = parseImporte(m[1]);
    if (!Number.isNaN(v)) retencionMatches.push(Math.abs(v));
  }
  if (retencionMatches.length > 0) retencion = retencionMatches[retencionMatches.length - 1];

  const totalSpecificMatches = [];
  while ((m = totalSpecificRegex.exec(text)) !== null) {
    const v = importesSeguidosTrasTotal(m[1]);
    if (v > 0) totalSpecificMatches.push(v);
  }

  const totalGenericMatches = [];
  while ((m = totalGenericRegex.exec(text)) !== null) {
    const v = importesSeguidosTrasTotal(m[1]);
    if (v > 0) totalGenericMatches.push(v);
  }

  // Si base e IVA ya se han leído, un candidato que cuadre con
  // base + IVA − retención es el total real aunque no sea el último match
  // (evita quedarse con "Total productos" u otros subtotales intermedios).
  const esperadoCandidato = baseImponible > 0 ? round2(baseImponible + totalIva - retencion) : 0;
  const cuadraConEsperado = (v) => esperadoCandidato > 0 && Math.abs(v - esperadoCandidato) <= 0.05;

  if (totalSpecificMatches.length > 0) {
    totalFactura =
      totalSpecificMatches.find(cuadraConEsperado) ??
      totalSpecificMatches[totalSpecificMatches.length - 1];
  } else {
    const coherente = totalGenericMatches.find(cuadraConEsperado);
    if (coherente != null) {
      totalFactura = coherente;
    } else {
      const candidates = totalGenericMatches.filter((v) => !baseImponible || v !== baseImponible);
      if (candidates.length > 0) {
        totalFactura = candidates[candidates.length - 1];
      } else if (totalGenericMatches.length > 0) {
        totalFactura = totalGenericMatches[totalGenericMatches.length - 1];
      }
    }
  }

  const totalMatches = [...totalSpecificMatches, ...totalGenericMatches];

  if (paginasLinea) {
    const totalLineas = leerTotalEnFuente(paginasLinea.join('\n'), {
      importesSeguidosTrasTotal,
      baseImponible,
      totalIva,
      retencion,
    });
    if (totalLineas > 0) totalFactura = totalLineas;
  }

  let ivaRankingDescartada = false;
  if (!totalFactura || !baseImponible) {
    const allImportes = [];
    const importePatterns = [
      /(\d{1,3}(?:\.\d{3})*,\d{2})\s*€/g,
      /€\s*(\d{1,3}(?:\.\d{3})*,\d{2})/g,
      /(\d{1,3}(?:\.\d{3})*,\d{2})/g,
      /(\d+\.\d{2})\s*€/g,
      /€\s*(\d+\.\d{2})/g,
      /\b(\d{1,3}(?:\.\d{3})+\.\d{2})\b/g,
    ];
    for (const regex of importePatterns) {
      while ((m = regex.exec(text)) !== null) {
        const val = parseImporte(m[1]);
        if (!Number.isNaN(val) && val > 0.01) allImportes.push(val);
      }
    }
    const unique = [...new Set(allImportes)].sort((a, b) => b - a);
    if (!totalFactura && unique.length > 0) totalFactura = unique[0];
    if (!baseImponible && unique.length > 1) baseImponible = unique[1];
    if (!totalIva && unique.length > 2) {
      if (cuotaPareceIvaReal(baseImponible, unique[2])) totalIva = unique[2];
      else ivaRankingDescartada = true;
    }
  }

  if (baseImponible && totalFactura && !totalIva && retencionMatches.length === 0) {
    const diff = totalFactura - baseImponible;
    if (diff > 0 && diff < baseImponible * 0.5) totalIva = round2(diff);
  }
  if (totalFactura && totalIva && !baseImponible) {
    baseImponible = Math.round((totalFactura - totalIva + retencion) * 100) / 100;
  }

  const { lineas: desglose_impuestos, meta: desglose_parse_meta } = parseDesgloseFiscalFromText(
    textoDesglose,
    parseImporte,
  );
  let avisoDesglose = String(desglose_parse_meta?.desglose_aviso || '');
  const usarAgregadosDesglose = debeUsarAgregadosDesglose(desglose_impuestos);
  let recargo_equivalencia_total = 0;
  let base_imponible_total = round2(baseImponible);

  if (desglose_impuestos.length > 0) {
    const agg = agregarResumenDesdeDesglose(desglose_impuestos);
    baseImponible = agg.base_imponible_total;
    base_imponible_total = agg.base_imponible_total;
    totalIva = agg.iva_total;
    retencion = agg.retencion_total;
    recargo_equivalencia_total = agg.recargo_equivalencia_total;
    const suma = totalEsperadoDesdeDesglose(desglose_impuestos);
    const textoResumen = textoDesglose || text;
    if (totalFactura > 0 && Math.abs(suma - totalFactura) <= 0.02) {
      avisoDesglose = '';
    } else if (importeEscritoCercaDelResumen(textoResumen, suma, parseImporte)) {
      totalFactura = suma;
      avisoDesglose = '';
    } else {
      avisoDesglose = AVISO_DESGLOSE_NO_CUADRA;
    }
    if (desglose_parse_meta && typeof desglose_parse_meta === 'object') {
      desglose_parse_meta.desglose_aviso = avisoDesglose;
    }
  }
  if (desglose_impuestos.length === 0 && ivaRankingDescartada && !avisoDesglose) {
    avisoDesglose = AVISO_DESGLOSE_NO_LEIDO;
    if (desglose_parse_meta && typeof desglose_parse_meta === 'object') {
      desglose_parse_meta.desglose_aviso = avisoDesglose;
    }
  }

  const esperadoSimple = round2(baseImponible + totalIva - retencion);
  let importes_coherentes;
  if (usarAgregadosDesglose && desglose_impuestos.length > 0) {
    const vd = validarCoherenciaDesglose(desglose_impuestos, totalFactura);
    importes_coherentes = vd.importes_coherentes;
  } else {
    importes_coherentes =
      totalFactura > 0 && baseImponible > 0 && Math.abs(totalFactura - esperadoSimple) <= 0.05;
  }

  if (!avisoDesglose && baseImponible > 0 && totalIva >= 0 && !totalFactura) {
    totalFactura = usarAgregadosDesglose && desglose_impuestos.length > 0
      ? totalEsperadoDesdeDesglose(desglose_impuestos)
      : esperadoSimple;
    importes_coherentes = true;
  }
  if (
    desglose_impuestos.length > 0 &&
    totalFactura > 0 &&
    validarCoherenciaDesglose(desglose_impuestos, totalFactura).ok
  ) {
    importes_coherentes = true;
  }
  /* Retención solo explícita (regex / desglose); no inferir por diferencia matemática. */
  if (
    !avisoDesglose &&
    !usarAgregadosDesglose &&
    baseImponible > 0 &&
    totalIva >= 0 &&
    retencion >= 0 &&
    !importes_coherentes
  ) {
    totalFactura = round2(baseImponible + totalIva - retencion);
    importes_coherentes = true;
  }
  if (avisoDesglose) importes_coherentes = false;

  const cifsConocidos = new Set(
    [...cifs, proveedor_cif].filter(Boolean).map((c) => normalizeCif(c)).filter(Boolean),
  );
  const numFacturas = extraerNumerosFacturaCandidatos(text, cifsConocidos, {
    textoPagina1: paginas?.[0] || '',
    indiceFecha: indiceFechaEmision,
    lineas: opciones?.lineas,
  });

  return {
    cifs,
    ibans,
    entidades_candidatas,
    proveedor_cif,
    ambiguedad_proveedor,
    fechas,
    fecha_emision_probable,
    totalFactura: round2(totalFactura),
    baseImponible: round2(baseImponible),
    base_imponible_total: round2(base_imponible_total),
    totalIva: round2(totalIva),
    retencion: round2(retencion),
    recargo_equivalencia_total: round2(recargo_equivalencia_total),
    desglose_impuestos,
    desglose_parse_meta,
    usar_desglose_multi: usarValidacionDesgloseMultiple(desglose_impuestos),
    totalMatches,
    baseMatches,
    ivaMatches,
    retencionMatches,
    numFacturas,
    importes_coherentes,
  };
}

export function importesCoherentes(base, iva, ret, total) {
  if (!total || total <= 0) return false;
  const exp = round2(base + iva - ret);
  return Math.abs(exp - total) <= 0.05;
}

function needsReparseImportes(snap) {
  const base = Number(snap.base_imponible) || 0;
  const iva = Number(snap.total_iva) || 0;
  const ret = Number(snap.retencion) || 0;
  const total = Number(snap.total_factura) || 0;
  const missing = !total || total <= 0 || !base;
  if (missing) return true;
  return !importesCoherentes(base, iva, ret, total);
}

/**
 * Encuentra receptor: prioridad CIF exacto → dígitos (un solo candidato) → nombre conservador + contexto.
 */
export function encontrarEntidadReceptora(sociedadCif, sociedadNombre, entidades) {
  const socNorm = normalizeCif(sociedadCif || '');
  const nombreSocNorm = normalizeNombreComparacion(sociedadNombre || '');

  // 1) CIF exacto
  for (let i = 0; i < entidades.length; i++) {
    const e = entidades[i];
    const ecif = normalizeCif(e.cif || '');
    if (socNorm && ecif && ecif === socNorm) {
      return { index: i, entity: e, receptor_resuelto_por: 'cif', match_por: 'cif' };
    }
  }

  // 2) Dígitos fiscales (único candidato)
  if (socNorm && cifDigitsOnly(socNorm).length >= 7) {
    const d = cifDigitsOnly(socNorm);
    const matches = entidades
      .map((e, i) => ({ e, i }))
      .filter(({ e }) => cifDigitsOnly(normalizeCif(e.cif || '')) === d);
    if (matches.length === 1) {
      return {
        index: matches[0].i,
        entity: matches[0].e,
        receptor_resuelto_por: 'digitos',
        match_por: 'digitos',
      };
    }
  }

  // 3) Nombre: umbral alto + soporte de contexto/dirección
  if (nombreSocNorm.length >= 8) {
    let best = null;
    for (let i = 0; i < entidades.length; i++) {
      const e = entidades[i];
      const en = normalizeNombreComparacion(e.nombre_candidato || '');
      if (!nombreSimilaridadFuerte(nombreSocNorm, en)) continue;
      const ctx = String(e.contexto || '');
      const soporteContexto =
        RECEPTOR_LABELS_CTX.test(ctx) ||
        e.rol_provisional === 'receptor' ||
        (e.score_receptor ?? 0) > (e.score_emisor ?? 0) - 0.5 ||
        (String(e.direccion_candidata || '').length > 12);
      if (!soporteContexto) continue;
      const score = (e.score_receptor ?? 0) - (e.score_emisor ?? 0);
      if (!best || score > best.score) best = { i, e, score };
    }
    if (best) {
      return {
        index: best.i,
        entity: best.e,
        receptor_resuelto_por: 'nombre_contexto',
        match_por: 'nombre',
      };
    }
  }

  return { index: -1, entity: null, receptor_resuelto_por: null, match_por: null };
}

/** Aviso breve cuando el CIF ganador era una sociedad de sede GRUPO PARIPE. */
export const AVISO_CIF_PROVEEDOR_GRUPO_PARIPE =
  'Se ha omitido un CIF de sede GRUPO PARIPE como proveedor.';

/**
 * Predicado o Set de CIF ya normalizados. Si no hay criterio, nadie es del grupo.
 * @param {((cifNormalizado: string) => boolean)|Set<string>|undefined} esDelGrupo
 */
function predicadoCifGrupo(esDelGrupo) {
  if (typeof esDelGrupo === 'function') return esDelGrupo;
  if (esDelGrupo instanceof Set) return (cif) => esDelGrupo.has(cif);
  return () => false;
}

/**
 * Candidatos a proveedor que no son del grupo, de mayor a menor `netEmisorScore`.
 * El orden de aparición en el documento no decide.
 * @param {Array<{cif?: string, score_emisor?: number, score_receptor?: number}>} candidatos
 * @param {((cifNormalizado: string) => boolean)|Set<string>} [esDelGrupo]
 */
function listarCandidatosFueraDeGrupo(candidatos, esDelGrupo) {
  const pred = predicadoCifGrupo(esDelGrupo);
  const lista = Array.isArray(candidatos) ? candidatos : [];
  return lista
    .filter((e) => {
      const cif = normalizeCif(e?.cif || '');
      if (!cif) return false;
      return !pred(cif);
    })
    .sort((a, b) => netEmisorScore(b) - netEmisorScore(a));
}

/**
 * Elige la entidad proveedora con mayor `netEmisorScore` que no sea del grupo.
 * `esDelGrupo` recibe el CIF ya normalizado, o un Set de CIF normalizados.
 * Si todos los candidatos son del grupo (o no hay ninguno), devuelve null.
 *
 * @param {Array<{cif?: string, score_emisor?: number, score_receptor?: number}>} candidatos
 * @param {((cifNormalizado: string) => boolean)|Set<string>} [esDelGrupo]
 * @returns {object|null}
 */
export function elegirEntidadProveedorExcluyendoGrupo(candidatos, esDelGrupo) {
  return listarCandidatosFueraDeGrupo(candidatos, esDelGrupo)[0] ?? null;
}

/**
 * El único IBAN válido colgado de entidades del grupo. Vacío si no hay ninguno
 * o hay más de uno: no se adivina cuál es la cuenta del proveedor externo.
 * Cubre el caso en que el documento trae una sola cuenta y el parseo se la
 * asignó a la sociedad del grupo por tener mejor puntuación de emisor.
 */
export function ibanUnicoEnEntidadesGrupo(entidades, esDelGrupo) {
  const pred = predicadoCifGrupo(esDelGrupo);
  const ibans = new Set();
  for (const e of Array.isArray(entidades) ? entidades : []) {
    const cif = normalizeCif(e?.cif || '');
    if (!cif || !pred(cif)) continue;
    const iban = ibanValidoONada(e.iban_candidato);
    if (iban) ibans.add(iban);
  }
  if (ibans.size !== 1) return '';
  return [...ibans][0];
}

function unirAvisos(actual, extra) {
  const a = String(actual || '').trim();
  const b = String(extra || '').trim();
  if (!b) return a || null;
  if (!a) return b;
  if (a.includes(b)) return a;
  return `${a} ${b}`;
}

function vaciarProveedorDetectado(out) {
  out.proveedor_cif = '';
  out.proveedor_nombre = '';
  out.empresa_id = '';
  out.proveedor_iban = '';
  out.nombre_sugerido_ocr = '';
  out.proveedor_en_maestros = false;
}

/**
 * Reconciliación: excluye receptor y cualquier CIF de sede GRUPO PARIPE;
 * elige mejor emisor; respeta campos_manuales.
 * El criterio de grupo llega por `deps` (`esCifGrupoParipe` o `cifsGrupoParipe`).
 */
export async function reconciliarFacturaOcr(body, deps) {
  const {
    buscarEmpresaPorCif,
    getNombreFromEmpresaItem,
    getIdEmpresaFromItem,
    esCifGrupoParipe,
    cifsGrupoParipe,
  } = deps;

  const {
    sociedad_cif,
    sociedad_nombre,
    entidades_candidatas = [],
    texto_extraido = '',
    extraction_snapshot = {},
    campos_manuales = {},
    proveedor_provisional_cif = '',
  } = body || {};

  const snap = { ...extraction_snapshot };
  const socNorm = normalizeCif(sociedad_cif || '');

  const receptorMatch = encontrarEntidadReceptora(sociedad_cif, sociedad_nombre, entidades_candidatas);
  const receptorCifNorm = receptorMatch.entity ? normalizeCif(receptorMatch.entity.cif) : socNorm;

  const criterioGrupo =
    typeof esCifGrupoParipe === 'function'
      ? esCifGrupoParipe
      : cifsGrupoParipe instanceof Set
        ? cifsGrupoParipe
        : undefined;
  const esGrupo = predicadoCifGrupo(criterioGrupo);

  const candidatosProveedor = entidades_candidatas.filter((e) => {
    const ec = normalizeCif(e.cif || '');
    if (!ec) return false;
    if (receptorCifNorm && ec === receptorCifNorm) return false;
    if (!receptorMatch.entity && socNorm && ec === socNorm) return false;
    return true;
  });

  const mejorAntesDeGrupo = [...candidatosProveedor].sort(
    (a, b) => netEmisorScore(b) - netEmisorScore(a),
  )[0];
  const omitioCifGrupo = Boolean(mejorAntesDeGrupo && esGrupo(normalizeCif(mejorAntesDeGrupo.cif) || ''));
  const sorted = listarCandidatosFueraDeGrupo(candidatosProveedor, criterioGrupo);
  let ambiguedadProveedor = false;
  if (sorted.length >= 2) {
    const n0 = netEmisorScore(sorted[0]);
    const n1 = netEmisorScore(sorted[1]);
    if (Math.abs(n0 - n1) < 1.5) ambiguedadProveedor = true;
  }

  const provNorm = normalizeCif(proveedor_provisional_cif || '');
  /** El proveedor OCR coincidía con la sociedad receptora (había que intercambiar rol). */
  const provEraReceptor = !!(socNorm && provNorm && socNorm === provNorm);
  const baseSnap = Number(snap.base_imponible) || 0;
  const ivaSnap = Number(snap.total_iva) || 0;
  const retSnap = Number(snap.retencion) || 0;
  const totalSnap = Number(snap.total_factura) || 0;
  const snapCoherent = importesCoherentes(baseSnap, ivaSnap, retSnap, totalSnap);

  const reparseImportes =
    texto_extraido &&
    texto_extraido.length > 20 &&
    !ambiguedadProveedor &&
    (needsReparseImportes(snap) || (provEraReceptor && !snapCoherent));

  let parseoImportes = null;
  if (reparseImportes) {
    parseoImportes = parseTextoFacturaCompleto(texto_extraido);
  }

  const candidatos_resumen = sorted.slice(0, 3).map((e) => ({
    cif: e.cif,
    net_emisor: round2(netEmisorScore(e)),
    rol_provisional: e.rol_provisional,
  }));

  let warning = '';
  if (ambiguedadProveedor) {
    warning =
      'No se pudo determinar con claridad el proveedor entre varios CIFs. Revisa y edita el CIF de proveedor si es necesario.';
  }
  if (!receptorMatch.entity && socNorm && entidades_candidatas.length > 0) {
    warning = (warning ? `${warning} ` : '') + 'La sociedad seleccionada no coincide con ninguna entidad detectada por CIF en el documento.';
  }

  const out = {
    proveedor_cif: snap.proveedor_cif || '',
    proveedor_nombre: '',
    empresa_id: '',
    proveedor_en_maestros: false,
    nombre_sugerido_ocr: '',
    proveedor_iban: '',
    numero_factura_proveedor: snap.numero_factura_proveedor || '',
    fecha_emision: snap.fecha_emision || '',
    base_imponible: round2(Number(snap.base_imponible) || 0),
    base_imponible_total: round2(Number(snap.base_imponible_total ?? snap.base_imponible) || 0),
    total_iva: round2(Number(snap.total_iva) || 0),
    retencion: round2(Number(snap.retencion) || 0),
    recargo_equivalencia_total: round2(Number(snap.recargo_equivalencia_total) || 0),
    desglose_impuestos: conservarFilasDesglose(snap.desglose_impuestos, []),
    total_factura: round2(Number(snap.total_factura) || 0),
    confianza: snap.confianza && typeof snap.confianza === 'object' ? { ...snap.confianza } : {},
    proveedor_resuelto_por: 'extraccion',
    receptor_resuelto_por: receptorMatch.receptor_resuelto_por,
    match_por: receptorMatch.match_por,
    ambiguedad_proveedor: ambiguedadProveedor,
    warning: warning || null,
    candidatos_resumen,
    importes_recalculados: false,
  };

  if (parseoImportes && !ambiguedadProveedor) {
    if (!campos_manuales.base_imponible) out.base_imponible = parseoImportes.baseImponible;
    if (!campos_manuales.total_iva) out.total_iva = parseoImportes.totalIva;
    if (!campos_manuales.retencion) out.retencion = parseoImportes.retencion;
    if (!campos_manuales.total_factura) out.total_factura = parseoImportes.totalFactura;
    if (!campos_manuales.base_imponible) {
      out.base_imponible_total = parseoImportes.base_imponible_total ?? parseoImportes.baseImponible;
    }
    out.recargo_equivalencia_total = parseoImportes.recargo_equivalencia_total ?? 0;
    out.desglose_impuestos = conservarFilasDesglose(
      out.desglose_impuestos,
      parseoImportes.desglose_impuestos,
    );
    out.importes_recalculados = true;
  }

  if (ambiguedadProveedor) {
    out.proveedor_resuelto_por = 'ambiguo_sin_cambio';
    if (!campos_manuales.proveedor_cif && esGrupo(normalizeCif(out.proveedor_cif) || '')) {
      vaciarProveedorDetectado(out);
      out.warning = unirAvisos(out.warning, AVISO_CIF_PROVEEDOR_GRUPO_PARIPE);
    }
    return out;
  }

  const best = sorted[0];
  if (!best && !campos_manuales.proveedor_cif) {
    out.proveedor_resuelto_por = 'sin_candidato';
    if (omitioCifGrupo || esGrupo(normalizeCif(out.proveedor_cif) || '')) {
      vaciarProveedorDetectado(out);
      out.warning = unirAvisos(out.warning, AVISO_CIF_PROVEEDOR_GRUPO_PARIPE);
    } else {
      out.warning = unirAvisos(
        out.warning,
        'No quedó ningún CIF candidato a proveedor tras excluir la sociedad receptora.',
      );
    }
    return out;
  }

  const bestCif = best ? normalizeCif(best.cif) || best.cif : '';
  if (best && !campos_manuales.proveedor_cif) {
    out.proveedor_cif = bestCif;
    if (omitioCifGrupo) {
      out.warning = unirAvisos(out.warning, AVISO_CIF_PROVEEDOR_GRUPO_PARIPE);
    }
  }
  if (best) {
    out.proveedor_resuelto_por =
      provEraReceptor && bestCif && provNorm && bestCif !== provNorm
        ? 'reconciliacion_intercambio_rol'
        : 'reconciliacion_exclusion';
  } else {
    out.proveedor_resuelto_por = 'sin_candidato';
  }

  const cifParaMaestro = campos_manuales.proveedor_cif ? String(snap.proveedor_cif || '').trim() : bestCif;
  if (cifParaMaestro) {
    try {
      const emp = await buscarEmpresaPorCif(cifParaMaestro);
      if (emp && !campos_manuales.proveedor_cif && esGrupo(normalizeCif(cifParaMaestro) || '')) {
        vaciarProveedorDetectado(out);
      } else if (emp) {
        if (!campos_manuales.proveedor_nombre) {
          out.proveedor_nombre = getNombreFromEmpresaItem(emp);
        }
        out.empresa_id = getIdEmpresaFromItem(emp);
        out.proveedor_en_maestros = true;
        out.nombre_sugerido_ocr = '';
        /* Si ya está en maestros manda la cuenta registrada, no la de la factura. */
        out.proveedor_iban = '';
      } else {
        if (!campos_manuales.proveedor_nombre) {
          out.proveedor_nombre = best?.nombre_candidato || '';
          out.nombre_sugerido_ocr = best?.nombre_candidato || '';
          out.proveedor_en_maestros = false;
          out.empresa_id = '';
        }
        if (!campos_manuales.proveedor_iban && best) {
          out.proveedor_iban = ibanValidoONada(best.iban_candidato)
            || (omitioCifGrupo ? ibanUnicoEnEntidadesGrupo(entidades_candidatas, criterioGrupo) : '');
        }
      }
    } catch {
      /* */
    }
  }

  const reTot = round2(Number(out.recargo_equivalencia_total) || 0);
  const tf = round2(out.base_imponible + out.total_iva + reTot - out.retencion);
  const lineasOut = Array.isArray(out.desglose_impuestos) ? out.desglose_impuestos : [];
  const sumaFilas = lineasOut.length > 0 ? totalEsperadoDesdeDesglose(lineasOut) : 0;
  const desgloseNoCuadraConElTotal =
    lineasOut.length > 0 && Math.abs(sumaFilas - out.total_factura) > 0.05;
  if (
    !campos_manuales.total_factura &&
    !desgloseNoCuadraConElTotal &&
    Math.abs(tf - out.total_factura) > 0.05
  ) {
    out.total_factura = tf;
  }

  return out;
}
