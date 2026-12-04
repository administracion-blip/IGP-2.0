/**
 * Propuesta de vínculo albarán ↔ pedido, duplicado y avisos del pedido.
 * Reglas en docs/tasks/albaranes-proveedor-plan-d.md (secciones 2 y 5).
 *
 * - Toda escritura es condicional sobre el estado visto y `actualizadoEn`: si
 *   otro se adelanta, no se escribe nada.
 * - Nunca se toca un albarán fuera de `ESTADOS_VINCULO`.
 * - El pedido solo lo cambia la propuesta si no hay elección del usuario
 *   (`pedido.manual`, `sinPedido`, `revisadoPor`); duplicado y avisos se
 *   recalculan siempre. `listo_confirmar` solo recibe duplicado y avisos.
 * - Nada escribe en Ágora: el buscador solo lee con `exportPurchaseOrders`.
 */

import { tables } from '../db.js';
import { batchGetTodos } from '../dynamo/lotes.js';
import { pedidosAgoraDelDia } from './busquedaAgora.js';
import { leerConfigAlbaranes } from './config.js';
import { comprobarDuplicado } from './duplicados.js';
import { ESTADOS, transicionAlbaran } from './estados.js';
import {
  normalizeSupplierId,
  normalizeWarehouseId,
  pkAlbaran,
  pkEquivalencia,
  skEquivalencia,
  skEquivalenciaCodigo,
  skLineaAlbaran,
} from './keys.js';
import { esCopiaVigente, getPedido, leerEstadoSync, pedidosCandidatos } from './pedidosCopia.js';
import { getAlbaran, getLineas, reemplazarLineas } from './store.js';
import { ESTADOS_VINCULO, esCandidatoPropuesta, guardarPedidoSuelto, itemsPedido } from './syncPedidos.js';
import {
  MAX_CANDIDATOS,
  contextoAlbaran,
  elegirPropuesta,
  ordenarCandidatos,
  puntuarCandidato,
} from './vinculo.js';

export const TEXTOS_AVISO_VINCULO = Object.freeze({
  pedido_no_visto: 'El pedido vinculado no aparece en la última sincronización de pedidos: comprueba que sigue en Ágora.',
  pedido_cerrado: 'El pedido vinculado ya está servido del todo en Ágora.',
});
const TIPOS_AVISO_VINCULO = new Set(Object.keys(TEXTOS_AVISO_VINCULO));
const MAX_LINEAS = 999;

export const MENSAJE_CAMBIADO = 'El albarán ha cambiado: recárgalo';
export const MENSAJE_ESTADO = 'El albarán no se puede cambiar en este estado';
export const MENSAJE_OTRO_PROVEEDOR = 'El pedido es de otro proveedor. Cambia antes el proveedor del albarán';
export const AVISO_PROPUESTA_PENDIENTE = 'No se ha podido calcular la propuesta ahora; se recalculará en la próxima sincronización de pedidos';

function error(status, mensaje) {
  return Object.assign(new Error(mensaje), { status });
}

function texto(v) {
  return v == null ? '' : String(v).trim();
}

export function claveRef(ref) {
  return ref?.serie ? `${ref.serie}#${Number(ref.numero)}` : '';
}

function avisoVinculo(tipo) {
  return { tipo, nivel: 'ambar', texto: TEXTOS_AVISO_VINCULO[tipo] };
}

/** Avisos sin los del pedido, más `pedido_no_visto` / `pedido_cerrado` del pedido vinculado. */
export function avisosVinculo(avisos, ref, metaPedido, estadoSync) {
  const out = (Array.isArray(avisos) ? avisos : []).filter((a) => !TIPOS_AVISO_VINCULO.has(a?.tipo));
  if (ref) {
    if (!metaPedido || !esCopiaVigente(metaPedido, estadoSync)) out.push(avisoVinculo('pedido_no_visto'));
    else if (metaPedido.status === 'Delivered') out.push(avisoVinculo('pedido_cerrado'));
  }
  return out;
}

function refDeCandidato(c, supplierId, ahora) {
  return {
    serie: c.serie,
    numero: Number(c.numero),
    fecha: c.fecha,
    origen: c.origen,
    supplierId,
    puntuacion: c.puntuacion,
    manual: false,
    elegidoEn: ahora,
  };
}

// ─── Líneas precargadas ───

function pendienteDe(l) {
  return Math.max(0, (Number(l.orderedQuantity) || 0) - (Number(l.deliveredQuantity) || 0));
}

/** Sin IA y el albarán sin líneas, o todas precargadas y ninguna tocada a mano. */
export function puedePrecargar(meta, lineas) {
  if (meta?.iaUsada === true) return false;
  const ls = lineas || [];
  return ls.length === 0 || ls.every((l) => l.precargada === true && l.manual !== true);
}

/** Líneas `LINEA#` del albarán con lo pendiente del pedido. */
export function lineasDesdePedido(albaranId, pedido, ahora = new Date().toISOString()) {
  const pk = pkAlbaran(albaranId);
  return (pedido?.lineas || [])
    .filter((l) => pendienteDe(l) > 0)
    .slice(0, MAX_LINEAS)
    .map((l, i) => {
      const item = {
        PK: pk,
        SK: skLineaAlbaran(i),
        indice: i,
        cantidad: pendienteDe(l),
        precio: l.price ?? 0,
        precargada: true,
        pedidoLineIndex: l.lineIndex,
        actualizadoEn: ahora,
      };
      for (const k of ['productId', 'productName', 'purchaseUnitId', 'purchaseUnitName']) if (l[k]) item[k] = l[k];
      for (const k of ['vatId', 'vatRate', 'surchargeRate']) if (l[k] != null) item[k] = l[k];
      return item;
    });
}

/** Las líneas que quedan al quitar las precargadas (no tocadas a mano), reindexadas. */
export function sinPrecargadas(albaranId, lineas) {
  const pk = pkAlbaran(albaranId);
  return (lineas || [])
    .filter((l) => !(l.precargada === true && l.manual !== true))
    .map((l, i) => ({ ...l, PK: pk, SK: skLineaAlbaran(i), indice: i }));
}

/**
 * Plan de líneas al pasar a `ref`: quita las precargadas de otro pedido y
 * precarga las del nuevo si toca.
 * @returns {Promise<{ lineas: object[] | null, set: object, remove: string[] }>} `lineas: null` si no cambian.
 */
async function planLineas(meta, lineas, ref, ahora, pedidoCargado) {
  const nueva = claveRef(ref);
  const set = {};
  const remove = [];
  let resultado = null;
  if (meta.lineasPrecargadas && meta.lineasPrecargadas !== nueva) {
    resultado = sinPrecargadas(meta.albaranId, lineas);
    remove.push('lineasPrecargadas');
  }
  if (ref && meta.lineasPrecargadas !== nueva && puedePrecargar(meta, lineas)) {
    const pedido = pedidoCargado?.lineas?.length ? pedidoCargado : await getPedido(ref.serie, ref.numero);
    const nuevas = lineasDesdePedido(meta.albaranId, pedido, ahora);
    if (nuevas.length) {
      resultado = nuevas;
      // En `expresionUpdate` el SET gana al REMOVE del mismo atributo.
      set.lineasPrecargadas = nueva;
    }
  }
  return { lineas: resultado, set, remove };
}

/** Escritura condicional del META (y de las líneas si cambian). */
async function escribir(meta, { set, remove, lineas }) {
  const condicion = { desde: meta.estado, actualizadoEn: meta.actualizadoEn };
  if (lineas) return reemplazarLineas(meta.albaranId, condicion, lineas, { set, remove });
  return transicionAlbaran(meta.albaranId, { ...condicion, set, remove });
}

/** Escribe las precargadas del pedido si toca. */
export async function precargarLineasPedido(meta, pedido) {
  const lineas = await getLineas(meta.albaranId);
  if (!puedePrecargar(meta, lineas)) return false;
  const nuevas = lineasDesdePedido(meta.albaranId, pedido);
  if (!nuevas.length) return false;
  return escribir(meta, {
    set: { lineasPrecargadas: claveRef(pedido.meta) },
    remove: [],
    lineas: nuevas,
  });
}

/** Quita las líneas precargadas (al cambiar de pedido, a «Sin pedido» o de proveedor). */
export async function quitarLineasPrecargadas(meta) {
  const lineas = await getLineas(meta.albaranId);
  const restantes = sinPrecargadas(meta.albaranId, lineas);
  if (restantes.length === lineas.length && !meta.lineasPrecargadas) return true;
  return escribir(meta, { set: {}, remove: ['lineasPrecargadas'], lineas: restantes });
}

// ─── Cálculo ───

async function cargarEquivalencias(supplierId, lineasLeidas) {
  const pk = pkEquivalencia(supplierId);
  const sks = new Set();
  for (const l of lineasLeidas) {
    const desc = skEquivalencia(l.descripcionLeida);
    const cod = skEquivalenciaCodigo(l.codigoProveedor);
    if (desc) sks.add(desc);
    if (cod) sks.add(cod);
  }
  if (!pk || !sks.size) return new Map();
  const items = await batchGetTodos(
    tables.equivalenciasProveedor,
    [...sks].map((SK) => ({ PK: pk, SK })),
    { projection: 'SK, productId' },
  );
  const out = new Map();
  for (const it of items) {
    if (it.productId == null) continue;
    const sk = String(it.SK);
    if (sk.startsWith('COD#')) out.set(sk, String(it.productId));
    else if (sk.startsWith('DESC#')) out.set(sk.slice('DESC#'.length), String(it.productId));
  }
  return out;
}

async function metaPedidoDe(ref, cache) {
  if (!ref) return null;
  const k = claveRef(ref);
  if (cache.has(k)) return cache.get(k)?.meta ?? null;
  const p = await getPedido(ref.serie, ref.numero);
  cache.set(k, p);
  return p?.meta ?? null;
}

/**
 * Candidatos (fase 1 por cabecera, fase 2 con las líneas de los 5 mejores),
 * propuesta, duplicado y avisos del pedido actual. No escribe.
 *
 * @param {object} meta albarán META.
 * @param {object[]} lineas sus `LINEA#`.
 * @param {{ config?: object, estadoSync?: object|null, ahora?: string }} [ctx]
 */
export async function calcularVinculo(meta, lineas, ctx = {}) {
  const config = ctx.config || (await leerConfigAlbaranes());
  const estadoSync = ctx.estadoSync !== undefined ? ctx.estadoSync : await leerEstadoSync();
  const ahora = ctx.ahora || new Date().toISOString();
  const c = contextoAlbaran(meta, lineas, config);
  const pedidos = new Map();

  let candidatos = [];
  if (c.supplierId) {
    const abiertos = await pedidosCandidatos({
      supplierId: c.supplierId,
      warehouseId: c.warehouseId,
      fechaRef: c.fechaRef,
      diasVentana: config.diasVentana,
    }, estadoSync);
    const fase1 = ordenarCandidatos(abiertos.map((m) => puntuarCandidato(c, m))).slice(0, MAX_CANDIDATOS);
    let equivalencias = new Map();
    if (c.lineasLeidas.length && fase1.length) {
      try {
        equivalencias = await cargarEquivalencias(c.supplierId, c.lineasLeidas);
      } catch (err) {
        console.warn('[albaranes/propuesta] Sin equivalencias:', err?.message || err);
      }
    }
    const fase2 = [];
    for (const cand of fase1) {
      const p = await getPedido(cand.serie, cand.numero);
      pedidos.set(claveRef(cand), p);
      fase2.push(p ? puntuarCandidato(c, p.meta, p.lineas, equivalencias) : cand);
    }
    candidatos = ordenarCandidatos(fase2).slice(0, MAX_CANDIDATOS);
  }

  let duplicado = meta.duplicado ?? null;
  let duplicadoComprobado = false;
  try {
    duplicado = await comprobarDuplicado(meta, { config, ahora });
    duplicadoComprobado = true;
  } catch (err) {
    console.warn('[albaranes/propuesta] No se pudo comprobar el duplicado de', meta.albaranId, ':', err?.message || err);
  }

  const metaActual = await metaPedidoDe(meta.pedido, pedidos);
  return {
    candidatos,
    propuesta: elegirPropuesta(candidatos, config),
    duplicado,
    duplicadoComprobado,
    avisos: avisosVinculo(meta.avisos, meta.pedido || null, metaActual, estadoSync),
    pedidos,
    config,
    estadoSync,
  };
}

/**
 * Propone (o mantiene) el pedido y guarda candidatos, duplicado y avisos.
 * Desde la lectura, el cambio de proveedor, «Calcular de nuevo» y la sync.
 *
 * @param {string} albaranId
 * @param {{ origen?: string, meta?: object, ctx?: object }} [opts] `meta` ya leído
 *   (la sync lo trae del índice); `ctx` con `config` y `estadoSync`.
 * @returns {Promise<{ ok: boolean, cambiado: boolean, motivo?: string, estado?: string }>}
 */
export async function proponerVinculo(albaranId, { origen = 'sync', meta: dado, ctx = {} } = {}) {
  const meta = dado || (await getAlbaran(albaranId));
  if (!meta || !ESTADOS_VINCULO.includes(meta.estado)) return { ok: false, cambiado: false, motivo: 'estado' };
  const ahora = new Date().toISOString();
  const lineas = await getLineas(meta.albaranId);
  const r = await calcularVinculo(meta, lineas, { ...ctx, ahora });

  const set = {};
  const remove = [];
  if (r.duplicado) set.duplicado = r.duplicado;
  else remove.push('duplicado');
  if (r.duplicadoComprobado) set.duplicadoComprobadoEn = ahora;

  let pedidoFinal = meta.pedido || null;
  let estado = meta.estado;
  let plan = { lineas: null, set: {}, remove: [] };

  if (meta.estado !== ESTADOS.LISTO_CONFIRMAR) {
    set.candidatos = r.candidatos;
    set.numCandidatos = r.candidatos.length;
    set.vinculoCalculadoEn = ahora;
    if (meta.supplierId && esCandidatoPropuesta(meta)) {
      const actual = claveRef(meta.pedido);
      if (r.propuesta) {
        const nueva = claveRef(r.propuesta);
        if (!(meta.estado === ESTADOS.CON_DIFERENCIAS && nueva === actual)) {
          pedidoFinal = nueva === actual
            ? { ...meta.pedido, puntuacion: r.propuesta.puntuacion }
            : refDeCandidato(r.propuesta, normalizeSupplierId(meta.supplierId), ahora);
          estado = ESTADOS.PARA_REVISAR;
        }
      } else if (meta.estado !== ESTADOS.CON_DIFERENCIAS) {
        pedidoFinal = null;
        estado = r.candidatos.length === 0 ? ESTADOS.SIN_PEDIDO : ESTADOS.PARA_REVISAR;
      }
    }
    if (pedidoFinal) set.pedido = pedidoFinal;
    else remove.push('pedido');
    set.estado = estado;
    plan = await planLineas(meta, lineas, pedidoFinal, ahora, r.pedidos.get(claveRef(pedidoFinal)));
  }

  const metaFinal = await metaPedidoDe(pedidoFinal, r.pedidos);
  const avisos = avisosVinculo(meta.avisos, pedidoFinal, metaFinal, r.estadoSync);
  set.avisos = avisos;
  set.numAvisos = avisos.length;

  const ok = await escribir(meta, {
    set: { ...set, ...plan.set },
    remove: [...remove, ...plan.remove],
    lineas: plan.lineas,
  });
  const cambiado = ok && (claveRef(pedidoFinal) !== claveRef(meta.pedido) || estado !== meta.estado);
  if (!ok) console.warn(`[albaranes/propuesta] ${albaranId} cambió durante la propuesta (${origen}); no se escribe`);
  return { ok, cambiado, estado };
}

/**
 * Motor de la sync: recalcula cada albarán (el filtro de qué se repropone va
 * en `proponerVinculo`). Un fallo en uno no para los demás.
 * @returns {Promise<number>} cuántas propuestas cambian.
 */
export async function rehacerPropuestas(albaranes, ctx = {}) {
  const config = ctx.config || (await leerConfigAlbaranes());
  const estadoSync = ctx.estadoSync !== undefined ? ctx.estadoSync : await leerEstadoSync();
  let n = 0;
  for (const a of albaranes || []) {
    try {
      const r = await proponerVinculo(a.albaranId, { origen: 'sync', meta: a, ctx: { config, estadoSync } });
      if (r.cambiado) n += 1;
    } catch (err) {
      console.warn('[albaranes/propuesta] No se pudo rehacer la propuesta de', a?.albaranId, ':', err?.message || err);
    }
  }
  return n;
}

// ─── Elección del usuario ───

/** @throws 400 si el pedido es de otro almacén o de otro proveedor (o el albarán no tiene). */
function comprobarPedidoDelAlbaran(metaPedido, meta) {
  if (metaPedido.warehouseId !== normalizeWarehouseId(meta.warehouseId)) {
    throw error(400, 'El pedido es de otro almacén');
  }
  if (!meta.supplierId || metaPedido.supplierId !== normalizeSupplierId(meta.supplierId)) {
    throw error(400, MENSAJE_OTRO_PROVEEDOR);
  }
}

function buscarEnExport(pedidos, serie, numero) {
  return (pedidos || []).find((po) => texto(po?.Serie ?? po?.serie) === serie
    && Number(texto(po?.Number ?? po?.number)) === Number(numero));
}

/**
 * `PUT /albaranes/:id/vinculo`. Modos:
 *  - `pedido`: busca en la copia y, si no está y llega `dia`, en Ágora (y lo copia).
 *  - `sin_pedido`: quita el pedido y las precargadas.
 *  - `auto`: borra la elección del usuario y propone.
 *
 * @param {object} meta albarán META ya leído (con la versión comprobada).
 * @param {{ modo: 'pedido'|'sin_pedido'|'auto', serie?: string, numero?: number, dia?: string }} eleccion
 * @param {{ sub?: string, id_usuario?: string }} usuario
 * @returns {Promise<{ aviso?: string }>} `aviso` si en `auto` la propuesta falló tras borrar la elección.
 * @throws 400 / 409 / 502 con `status`.
 */
export async function aplicarVinculoManual(meta, { modo, serie, numero, dia }, usuario) {
  if (!ESTADOS_VINCULO.includes(meta.estado)) throw error(409, MENSAJE_ESTADO);
  const ahora = new Date().toISOString();
  const userId = String(usuario?.sub ?? usuario?.id_usuario ?? '');

  if (modo === 'auto') {
    const set = {};
    const remove = ['sinPedido'];
    if (meta.estado === ESTADOS.LISTO_CONFIRMAR) set.estado = ESTADOS.PARA_REVISAR;
    if (meta.pedido?.manual) {
      const { elegidoPor, ...resto } = meta.pedido;
      set.pedido = { ...resto, manual: false };
    }
    const ok = await transicionAlbaran(meta.albaranId, {
      desde: meta.estado,
      actualizadoEn: meta.actualizadoEn,
      set,
      remove,
    });
    if (!ok) throw error(409, MENSAJE_CAMBIADO);
    // La elección manual ya está borrada: si la propuesta falla, la sync la rehará.
    try {
      await proponerVinculo(meta.albaranId, { origen: 'auto' });
    } catch (err) {
      console.warn('[albaranes/propuesta] Falló la propuesta automática de', meta.albaranId, ':', err?.message || err);
      return { aviso: AVISO_PROPUESTA_PENDIENTE };
    }
    return {};
  }

  const lineas = await getLineas(meta.albaranId);
  const estadoSync = await leerEstadoSync();

  if (modo === 'sin_pedido') {
    const plan = await planLineas(meta, lineas, null, ahora);
    const avisos = avisosVinculo(meta.avisos, null, null, estadoSync);
    const ok = await escribir(meta, {
      set: { estado: ESTADOS.SIN_PEDIDO, sinPedido: true, avisos, numAvisos: avisos.length, ...plan.set },
      remove: ['pedido', ...plan.remove],
      lineas: plan.lineas,
    });
    if (!ok) throw error(409, MENSAJE_CAMBIADO);
    return {};
  }

  if (modo !== 'pedido') throw error(400, 'Modo de vínculo no válido');
  let pedido = await getPedido(serie, numero);
  if (!pedido && dia) {
    let lista;
    try {
      lista = await pedidosAgoraDelDia(dia);
    } catch (err) {
      console.warn('[albaranes/propuesta] Ágora no respondió al buscar el pedido:', err?.message || err);
      throw Object.assign(new Error('No se ha podido consultar Ágora'), { status: 502, expose: true });
    }
    const po = buscarEnExport(lista, serie, numero);
    const convertido = po ? itemsPedido(po, dia, ahora) : null;
    if (convertido) {
      // Antes de copiarlo: un pedido de otro almacén o proveedor no entra en la copia.
      comprobarPedidoDelAlbaran(convertido.meta, meta);
      pedido = await guardarPedidoSuelto(po, dia);
    }
  }
  if (!pedido) throw error(400, 'El pedido no está en la copia de pedidos de Ágora');
  comprobarPedidoDelAlbaran(pedido.meta, meta);
  const clave = claveRef(pedido.meta);
  const candidato = (Array.isArray(meta.candidatos) ? meta.candidatos : []).find((c) => claveRef(c) === clave);
  const ref = {
    serie: pedido.meta.serie,
    numero: Number(pedido.meta.numero),
    fecha: pedido.meta.fecha,
    origen: pedido.meta.origen,
    supplierId: pedido.meta.supplierId,
    puntuacion: candidato?.puntuacion ?? null,
    manual: true,
    ...(userId && { elegidoPor: userId }),
    elegidoEn: ahora,
  };
  const plan = await planLineas(meta, lineas, ref, ahora, pedido);
  const avisos = avisosVinculo(meta.avisos, ref, pedido.meta, estadoSync);
  const ok = await escribir(meta, {
    set: { estado: ESTADOS.PARA_REVISAR, pedido: ref, avisos, numAvisos: avisos.length, ...plan.set },
    remove: ['sinPedido', ...plan.remove],
    lineas: plan.lineas,
  });
  if (!ok) throw error(409, MENSAJE_CAMBIADO);
  return {};
}
