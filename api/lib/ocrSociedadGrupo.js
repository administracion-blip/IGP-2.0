/**
 * Empresa del grupo a partir de los CIF del documento.
 * Solo rellena si hay exactamente una sociedad de sede GRUPO PARIPE,
 * y el usuario de la petición tiene acceso a ella.
 */

import {
  esEmpresaSedeGrupoParipe,
  getCifFromEmpresaItem,
  getIdEmpresaFromItem,
  getNombreFromEmpresaItem,
  normalizeCif,
  pareceCifNifEspanol,
} from './empresaCif.js';

/** Mayúsculas, sin espacios ni guiones. Quita el prefijo de país ES si lo que queda es un CIF. */
export function cifComparable(val) {
  const n = normalizeCif(val);
  if (n.startsWith('ES') && pareceCifNifEspanol(n.slice(2))) return n.slice(2);
  return n;
}

/**
 * @param {Array<{ cif?: string }>} candidatos
 * @param {Array<object> | null} empresas maestro igp_Empresas
 * @param {(idEmpresa: string) => boolean} permiteEmpresaId
 * @returns {{ id: string, nombre: string, cif: string } | null}
 */
export function elegirSociedadGrupo(candidatos, empresas, permiteEmpresaId) {
  const permite = typeof permiteEmpresaId === 'function' ? permiteEmpresaId : () => false;
  const cifsDoc = new Set();
  for (const c of candidatos || []) {
    const n = cifComparable(c?.cif);
    if (n) cifsDoc.add(n);
  }
  if (cifsDoc.size === 0 || !Array.isArray(empresas)) return null;

  const porCif = new Map();
  for (const emp of empresas) {
    if (!esEmpresaSedeGrupoParipe(emp)) continue;
    const cif = cifComparable(getCifFromEmpresaItem(emp));
    if (!cif || !cifsDoc.has(cif)) continue;
    if (!porCif.has(cif)) porCif.set(cif, []);
    porCif.get(cif).push(emp);
  }
  if (porCif.size !== 1) return null;

  const accesibles = [...porCif.values()][0].filter((emp) => permite(getIdEmpresaFromItem(emp)));
  if (accesibles.length === 0) return null;
  const elegida = accesibles[0];
  return {
    id: getIdEmpresaFromItem(elegida),
    nombre: getNombreFromEmpresaItem(elegida),
    cif: getCifFromEmpresaItem(elegida),
  };
}

/** Si la Empresa ya se eligió a mano, la sugerencia no la sustituye. */
export function aplicarSugerenciaSociedad(actual, sugerencia, marcadaAMano) {
  if (marcadaAMano) {
    return {
      id: String(actual?.id || ''),
      nombre: String(actual?.nombre || ''),
      cif: String(actual?.cif || ''),
    };
  }
  if (!sugerencia?.id) return { id: '', nombre: '', cif: '' };
  return {
    id: String(sugerencia.id),
    nombre: String(sugerencia.nombre || ''),
    cif: String(sugerencia.cif || ''),
  };
}
