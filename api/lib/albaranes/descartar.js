/**
 * Descarte y recuperación de albaranes escaneados.
 *
 * No borra el registro ni el PDF. Un albarán en `enviando` o `creado_en_agora`
 * no se descarta. En un lote o una selección, si alguno está en esos estados
 * no se descarta ninguno. Si la escritura pierde la carrera, los que sí
 * cambiaron se quedan descartados.
 */

import { ESTADOS, LISTA_ESTADOS, transicionAlbaran } from './estados.js';
import { clavesAlbaranMeta } from './keys.js';
import { duplicadoIgp } from './duplicados.js';
import { batchGetAlbaranes, getAlbaran, recalcularContadoresLote } from './store.js';

export const MOTIVOS_DESCARTE = Object.freeze(['escaneo_erroneo', 'duplicado', 'no_es_albaran', 'otro']);

export const MAX_DESCARTAR = 20;

/** Estados desde los que se puede descartar. `descartado` se salta, no es un fallo. */
export const ESTADOS_DESCARTABLES = Object.freeze(
  LISTA_ESTADOS.filter((e) => e !== ESTADOS.ENVIANDO && e !== ESTADOS.CREADO_EN_AGORA && e !== ESTADOS.DESCARTADO),
);

const ESTADOS_BLOQUEADOS = new Set([ESTADOS.ENVIANDO, ESTADOS.CREADO_EN_AGORA]);
const ESTADOS_RECUPERABLES = new Set(ESTADOS_DESCARTABLES);

const MENSAJE_BLOQUEO = 'Hay albaranes en envío o ya creados en Ágora. No se ha descartado ninguno.';

function fallo(status, mensaje, extra = {}) {
  return Object.assign(new Error(mensaje), { status, expose: true, ...extra });
}

/** `null` si el motivo vale. «Otro» exige comentario. */
export function errorMotivoDescarte(motivo, comentario) {
  if (!MOTIVOS_DESCARTE.includes(motivo)) return 'El motivo de descarte no es válido.';
  const texto = String(comentario ?? '').trim();
  if (texto.length > 500) return 'El comentario no puede pasar de 500 caracteres.';
  if (motivo === 'otro' && !texto) return 'Escribe un comentario cuando el motivo es Otro.';
  return null;
}

function camposDescarte(meta, { motivo, comentario, usuarioId, ahora }) {
  return {
    set: {
      estado: ESTADOS.DESCARTADO,
      estadoAnterior: meta.estado,
      descarteMotivo: motivo,
      descarteComentario: String(comentario ?? '').trim() || null,
      descarteUsuario: usuarioId || '',
      descarteFecha: ahora,
    },
    claves: clavesAlbaranMeta({
      warehouseId: meta.warehouseId,
      creadoEn: meta.creadoEn,
      supplierId: meta.supplierId,
      numeroProveedor: meta.numeroProveedor,
      estado: ESTADOS.DESCARTADO,
    }),
  };
}

async function refrescarLotes(metas) {
  const ids = [...new Set((metas || []).map((m) => m.loteId).filter(Boolean))];
  for (const id of ids) await recalcularContadoresLote(id);
}

/**
 * Descarta los que se puedan. Los ya descartados se saltan.
 * @returns {Promise<object[]>} los que han pasado a descartado
 */
export async function descartarAlbaranes(metas, { motivo, comentario = '', usuarioId = '', ahora = new Date().toISOString() } = {}) {
  const lista = (metas || []).filter(Boolean);
  const bloqueados = lista.filter((m) => ESTADOS_BLOQUEADOS.has(m.estado));
  if (bloqueados.length) {
    throw fallo(409, MENSAJE_BLOQUEO, {
      code: 'no_descartable',
      albaranIds: bloqueados.map((m) => m.albaranId),
    });
  }
  const hechos = [];
  const fallos = [];
  for (const meta of lista) {
    if (meta.estado === ESTADOS.DESCARTADO) continue;
    if (!ESTADOS_DESCARTABLES.includes(meta.estado)) {
      fallos.push({ albaranId: meta.albaranId, error: MENSAJE_BLOQUEO });
      continue;
    }
    const ok = await transicionAlbaran(meta.albaranId, {
      desde: meta.estado,
      ahora,
      ...camposDescarte(meta, { motivo, comentario, usuarioId, ahora }),
    });
    if (!ok) {
      fallos.push({ albaranId: meta.albaranId, error: 'El albarán ha cambiado y no se ha podido descartar.' });
      continue;
    }
    const fresco = await getAlbaran(meta.albaranId);
    if (fresco) hechos.push(fresco);
  }
  await refrescarLotes(hechos);
  if (fallos.length) {
    const ids = fallos.map((f) => f.albaranId).join(', ');
    throw fallo(409, `No se han podido descartar: ${ids}. Los que sí se descartaron siguen descartados.`, {
      code: 'conflicto',
      fallos,
    });
  }
  return hechos;
}

/** Vuelve al estado anterior. Avisa si choca con otro del mismo número, sin impedirlo. */
export async function recuperarAlbaran(meta, { ahora = new Date().toISOString() } = {}) {
  if (meta?.estado !== ESTADOS.DESCARTADO) {
    throw fallo(409, 'El albarán no está descartado.', { code: 'no_descartado' });
  }
  const anterior = ESTADOS_RECUPERABLES.has(meta.estadoAnterior) ? meta.estadoAnterior : ESTADOS.PARA_REVISAR;
  const duplicado = await duplicadoIgp(meta, { ahora });
  const ok = await transicionAlbaran(meta.albaranId, {
    desde: ESTADOS.DESCARTADO,
    ahora,
    set: {
      estado: anterior,
      ...(duplicado ? { duplicado } : {}),
    },
    remove: [
      'estadoAnterior',
      'descarteMotivo',
      'descarteComentario',
      'descarteUsuario',
      'descarteFecha',
      ...(!duplicado ? ['duplicado'] : []),
    ],
    claves: clavesAlbaranMeta({
      warehouseId: meta.warehouseId,
      creadoEn: meta.creadoEn,
      supplierId: meta.supplierId,
      numeroProveedor: meta.numeroProveedor,
      estado: anterior,
    }),
  });
  if (!ok) throw fallo(409, 'El albarán ha cambiado y no se ha podido recuperar.', { code: 'conflicto' });
  const fresco = await getAlbaran(meta.albaranId);
  await refrescarLotes([fresco]);
  return {
    meta: fresco,
    aviso: duplicado
      ? 'Hay otro albarán con el mismo número de este proveedor. Revisa que no sea un duplicado.'
      : null,
  };
}

/** Albaranes de un lote, en el orden de la separación. */
export async function albaranesDelLote(lote) {
  return batchGetAlbaranes((lote?.separacion || []).map((g) => g.albaranId));
}
