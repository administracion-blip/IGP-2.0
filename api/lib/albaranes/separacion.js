/**
 * Separación de un lote en albaranes (funciones puras).
 *
 * `PaginaRef = { archivo, pagina }`: `archivo` es el índice 0-based en
 * `lote.archivos` y `pagina` empieza en 1.
 */

import { extraerEntidadesCandidatas } from '../ocrFacturaEntidades.js';
import { normalizeCif } from '../empresaCif.js';
import { cifProveedorDeTexto, extraerFechaAlbaran, extraerNumeroAlbaran } from './cabecera.js';
import { ESTADOS_EDITABLES, ESTADOS_LOTE, FASE_ERROR } from './estados.js';
import { normDocProveedor } from './keys.js';

function error(status, mensaje) {
  return Object.assign(new Error(mensaje), { status });
}

/** Datos de una página que deciden la separación. `null` en lo que no se lee. */
export function datosPagina(texto) {
  const t = String(texto || '');
  if (!t.trim()) return { cif: null, numero: null, fecha: null };
  const entidades = extraerEntidadesCandidatas(t);
  const cif = cifProveedorDeTexto(t, entidades);
  const cifs = new Set(entidades.map((e) => normalizeCif(e.cif)).filter(Boolean));
  const numero = extraerNumeroAlbaran(t, cifs);
  return {
    cif: cif || null,
    numero: numero || null,
    fecha: extraerFechaAlbaran(t) || null,
  };
}

/**
 * Agrupa en orden las páginas de un archivo. La primera abre grupo; cada una de
 * las siguientes abre otro si trae un nº o un CIF distinto de los del grupo
 * abierto. Si no (incluida la página sin datos), se une al anterior. Un grupo
 * sin nº o sin CIF toma los de la primera página que los traiga.
 *
 * @param {Array<{ archivo: number, pagina: number, cif?: string|null, numero?: string|null }>} paginas
 * @returns {Array<{ paginas: Array<{ archivo: number, pagina: number }>, cif: string|null, numero: string|null }>}
 */
export function agruparPaginas(paginas) {
  const grupos = [];
  let actual = null;
  for (const p of paginas || []) {
    const ref = { archivo: p.archivo, pagina: p.pagina };
    const cif = normalizeCif(p.cif) || null;
    const numero = normDocProveedor(p.numero) || null;
    const abre = !actual
      || (numero && actual.numero && numero !== actual.numero)
      || (cif && actual.cif && cif !== actual.cif);
    if (abre) {
      actual = { paginas: [ref], cif, numero };
      grupos.push(actual);
      continue;
    }
    actual.paginas.push(ref);
    if (!actual.numero && numero) actual.numero = numero;
    if (!actual.cif && cif) actual.cif = cif;
  }
  return grupos;
}

export const claveRef = (r) => `${r.archivo}:${r.pagina}`;

/** Todas las páginas del lote, en orden de archivo y página. */
export function todasLasPaginas(lote) {
  const out = [];
  (lote?.archivos || []).forEach((a, archivo) => {
    const n = Number(a?.paginas) || 0;
    for (let pagina = 1; pagina <= n; pagina += 1) out.push({ archivo, pagina });
  });
  return out;
}

/** Páginas del lote que no están en ningún albarán de la separación. */
export function paginasQuitadas(lote) {
  const usadas = new Set((lote?.separacion || []).flatMap((g) => (g.paginas || []).map(claveRef)));
  return todasLasPaginas(lote).filter((r) => !usadas.has(claveRef(r)));
}

function mismasPaginas(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  return a.every((r, i) => claveRef(r) === claveRef(b[i]));
}

/** Lote `separado` y todos sus albaranes editables, ninguno con error de separación. */
export function loteEditable(lote, albaranes) {
  if (lote?.estado !== ESTADOS_LOTE.SEPARADO) return false;
  return (albaranes || []).every(
    (a) => ESTADOS_EDITABLES.includes(a?.estado) && a?.faseError !== FASE_ERROR.SEPARACION,
  );
}

function refValida(ref, lote) {
  if (!ref || typeof ref !== 'object') return null;
  const archivo = Number(ref.archivo);
  const pagina = Number(ref.pagina);
  if (!Number.isInteger(archivo) || !Number.isInteger(pagina)) return null;
  const a = lote?.archivos?.[archivo];
  if (!a || pagina < 1 || pagina > (Number(a.paginas) || 0)) return null;
  return { archivo, pagina };
}

/**
 * Valida la separación pedida y la compara con la actual.
 *
 * @param {object} lote META del lote.
 * @param {object[]} albaranesActuales META de los albaranes de `lote.separacion`.
 * @param {unknown} grupos `[{ albaranId | null, paginas: PaginaRef[] }]`.
 * @returns {{
 *   grupos: Array<{ albaranId: string|null, paginas: Array<{ archivo: number, pagina: number }> }>,
 *   quitadas: Array<{ archivo: number, pagina: number }>,
 *   sinCambios: string[], cambiados: string[], nuevos: number[], borrados: string[],
 * }} `nuevos` son los índices en `grupos` de los que llegan con `albaranId: null`.
 * @throws 400 si la separación no es válida; 409 si el lote no es editable.
 */
export function validarNuevaSeparacion(lote, albaranesActuales, grupos) {
  if (!loteEditable(lote, albaranesActuales)) {
    throw error(409, 'El lote no se puede editar ahora: hay albaranes leyéndose o ya revisados');
  }
  if (!Array.isArray(grupos) || grupos.length === 0) {
    throw error(400, 'La separación debe tener al menos un albarán');
  }

  const actuales = new Map((lote.separacion || []).map((g) => [String(g.albaranId), g]));
  const metaPorId = new Map((albaranesActuales || []).map((a) => [String(a.albaranId), a]));
  const vistas = new Set();
  const idsVistos = new Set();
  const salida = [];

  for (const g of grupos) {
    if (!g || typeof g !== 'object' || !Array.isArray(g.paginas) || g.paginas.length === 0) {
      throw error(400, 'Cada albarán debe tener al menos una página');
    }
    let albaranId = null;
    if (g.albaranId != null && g.albaranId !== '') {
      albaranId = String(g.albaranId);
      if (!actuales.has(albaranId)) throw error(400, 'Hay un albarán que no es de este lote');
      if (idsVistos.has(albaranId)) throw error(400, 'Un albarán aparece dos veces');
      idsVistos.add(albaranId);
    }
    const paginas = g.paginas.map((r) => {
      const ref = refValida(r, lote);
      if (!ref) throw error(400, 'Hay una página que no existe en el lote');
      const k = claveRef(ref);
      if (vistas.has(k)) throw error(400, 'Una página aparece en dos albaranes');
      vistas.add(k);
      return ref;
    });
    salida.push({ albaranId, paginas });
  }

  const sinCambios = [];
  const cambiados = [];
  const nuevos = [];
  salida.forEach((g, i) => {
    if (!g.albaranId) {
      nuevos.push(i);
      return;
    }
    const previas = metaPorId.get(g.albaranId)?.paginas ?? actuales.get(g.albaranId)?.paginas;
    if (mismasPaginas(previas, g.paginas)) sinCambios.push(g.albaranId);
    else cambiados.push(g.albaranId);
  });
  const borrados = [...actuales.keys()].filter((id) => !idsVistos.has(id));
  const quitadas = todasLasPaginas(lote).filter((r) => !vistas.has(claveRef(r)));

  return { grupos: salida, quitadas, sinCambios, cambiados, nuevos, borrados };
}
