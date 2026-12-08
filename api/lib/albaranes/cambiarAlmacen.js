/**
 * Mueve un albarán de bandeja sin tocar el lote ni el índice de duplicados.
 *
 * No vale en envío, ya creado en Ágora o descartado. Si en la selección hay
 * uno que no se puede mover, no se mueve ninguno. Si uno cambia entre la
 * comprobación y la escritura, se deshacen los de esta misma petición.
 */

import { UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { docClient, tables } from '../db.js';
import { ESTADOS, transicionAlbaran } from './estados.js';
import { clavesAlbaranMeta, normalizeWarehouseId, pkAlbaran } from './keys.js';
import { getIncidencias, getAlbaran } from './store.js';
import { getPedido } from './pedidosCopia.js';
import { proponerVinculo } from './propuesta.js';
import { ESTADOS_VINCULO } from './syncPedidos.js';

export const MAX_CAMBIAR_ALMACEN = 20;

const BLOQUEADOS = new Set([ESTADOS.ENVIANDO, ESTADOS.CREADO_EN_AGORA, ESTADOS.DESCARTADO]);
const MAX_HISTORIAL = 20;

function fallo(status, mensaje, extra = {}) {
  return Object.assign(new Error(mensaje), { status, expose: true, ...extra });
}

function nombre(meta) {
  return meta?.numeroProveedor ? String(meta.numeroProveedor) : String(meta?.albaranId || '');
}

function motivoBloqueo(estado) {
  if (estado === ESTADOS.ENVIANDO) return 'está en envío';
  if (estado === ESTADOS.CREADO_EN_AGORA) return 'ya está creado en Ágora';
  if (estado === ESTADOS.DESCARTADO) return 'está descartado';
  return 'no se puede mover';
}

function historialDe(meta) {
  return Array.isArray(meta?.cambiosAlmacen) ? meta.cambiosAlmacen : [];
}

async function pedidoDeOtroAlmacen(meta, destino) {
  const ref = meta?.pedido;
  if (!ref?.serie || ref.numero == null) return false;
  const pedido = await getPedido(ref.serie, ref.numero);
  if (!pedido?.meta?.warehouseId) return false;
  return normalizeWarehouseId(pedido.meta.warehouseId) !== destino;
}

async function escribirAlmacen(meta, { destino, usuarioId, ahora, soltar }) {
  const previo = historialDe(meta);
  const cambiosAlmacen = [
    ...previo.slice(-(MAX_HISTORIAL - 1)),
    { desde: normalizeWarehouseId(meta.warehouseId), hacia: destino, usuario: usuarioId || '', fecha: ahora },
  ];
  const estado = soltar && meta.estado === ESTADOS.LISTO_CONFIRMAR ? ESTADOS.PARA_REVISAR : meta.estado;
  const set = { warehouseId: destino, cambiosAlmacen };
  const remove = [];
  if (soltar) remove.push('pedido');
  if (estado !== meta.estado) set.estado = estado;
  const ok = await transicionAlbaran(meta.albaranId, {
    desde: meta.estado,
    actualizadoEn: meta.actualizadoEn,
    ahora,
    set,
    remove,
    claves: clavesAlbaranMeta({
      warehouseId: destino,
      creadoEn: meta.creadoEn,
      supplierId: meta.supplierId,
      numeroProveedor: meta.numeroProveedor,
      estado,
    }),
  });
  return ok ? { estado, cambiosAlmacen } : null;
}

async function restaurar(hecho) {
  const { meta, destino, ahora, soltar, estado } = hecho;
  const remove = [];
  const set = {
    warehouseId: normalizeWarehouseId(meta.warehouseId),
    estado: meta.estado,
  };
  if (historialDe(meta).length) set.cambiosAlmacen = historialDe(meta);
  else remove.push('cambiosAlmacen');
  if (soltar && meta.pedido) set.pedido = meta.pedido;
  const ok = await transicionAlbaran(meta.albaranId, {
    desde: estado,
    actualizadoEn: ahora,
    ahora: new Date().toISOString(),
    set,
    remove,
    claves: clavesAlbaranMeta({
      warehouseId: meta.warehouseId,
      creadoEn: meta.creadoEn,
      supplierId: meta.supplierId,
      numeroProveedor: meta.numeroProveedor,
      estado: meta.estado,
    }),
  });
  if (ok) await ponerAlmacenIncidencias(meta.albaranId, meta.warehouseId);
  return ok;
}

async function ponerAlmacenIncidencias(albaranId, warehouseId) {
  const items = await getIncidencias(albaranId);
  const pk = pkAlbaran(albaranId);
  for (const it of items) {
    if (!it?.SK || String(it.SK).startsWith('PRECIO#')) continue;
    await docClient.send(new UpdateCommand({
      TableName: tables.albaranesProveedor,
      Key: { PK: pk, SK: it.SK },
      UpdateExpression: 'SET warehouseId = :w',
      ExpressionAttributeValues: { ':w': normalizeWarehouseId(warehouseId) },
    }));
  }
}

async function deshacer(hechos) {
  const pendientes = [];
  for (const hecho of [...hechos].reverse()) {
    const ok = await restaurar(hecho);
    if (!ok) pendientes.push(nombre(hecho.meta));
  }
  return pendientes;
}

function preparar(metas, warehouseId) {
  const destino = normalizeWarehouseId(warehouseId);
  if (!destino || destino === '000000') throw fallo(400, 'El almacén no es válido.');
  const lista = (metas || []).filter(Boolean);
  if (!lista.length) throw fallo(400, 'Indica los albaranes a mover.');
  const bloqueados = lista.filter((m) => BLOQUEADOS.has(m.estado));
  if (bloqueados.length) {
    const detalle = bloqueados.map((m) => `${nombre(m)} ${motivoBloqueo(m.estado)}`).join('. ');
    throw fallo(409, `No se ha movido ninguno. ${detalle}.`, {
      code: 'no_movible',
      albaranIds: bloqueados.map((m) => m.albaranId),
    });
  }
  const ya = lista.filter((m) => normalizeWarehouseId(m.warehouseId) === destino);
  if (ya.length) {
    throw fallo(400, `No se ha movido ninguno. ${ya.map(nombre).join(', ')} ya está en ese almacén.`, {
      code: 'mismo_almacen',
      albaranIds: ya.map((m) => m.albaranId),
    });
  }
  return { destino, lista };
}

/** Qué pedidos se soltarían, sin escribir. Sirve para el texto de confirmación. */
export async function planCambioAlmacen(metas, warehouseId) {
  const { destino, lista } = preparar(metas, warehouseId);
  const soltaran = [];
  for (const meta of lista) {
    if (!(await pedidoDeOtroAlmacen(meta, destino))) continue;
    soltaran.push({
      albaranId: meta.albaranId,
      numeroProveedor: meta.numeroProveedor || null,
      pedido: meta.pedido?.serie ? `${meta.pedido.serie}-${meta.pedido.numero}` : null,
    });
  }
  return { soltaran };
}

/**
 * @param {object[]} metas
 * @param {{ warehouseId: string, usuarioId?: string, ahora?: string }} opts
 * @returns {Promise<{ movidos: object[], soltados: string[] }>}
 */
export async function cambiarAlmacenAlbaranes(metas, { warehouseId, usuarioId = '', ahora = new Date().toISOString() } = {}) {
  const { destino, lista } = preparar(metas, warehouseId);

  const hechos = [];
  for (const meta of lista) {
    const soltar = await pedidoDeOtroAlmacen(meta, destino);
    const escrito = await escribirAlmacen(meta, { destino, usuarioId, ahora, soltar });
    if (!escrito) {
      const sinDeshacer = await deshacer(hechos);
      const base = `El albarán ${nombre(meta)} ha cambiado y no se ha movido ninguno.`;
      const extra = sinDeshacer.length ? ` No se ha podido devolver: ${sinDeshacer.join(', ')}.` : '';
      throw fallo(409, `${base}${extra}`, { code: 'conflicto', albaranId: meta.albaranId });
    }
    const hecho = { meta, destino, ahora, soltar, estado: escrito.estado };
    try {
      await ponerAlmacenIncidencias(meta.albaranId, destino);
    } catch (err) {
      const sinDeshacer = await deshacer([...hechos, hecho]);
      const extra = sinDeshacer.length ? ` No se ha podido devolver: ${sinDeshacer.join(', ')}.` : '';
      throw fallo(500, `No se han podido guardar las incidencias. No se ha movido ninguno.${extra}`, { code: 'incidencias' });
    }
    hechos.push(hecho);
  }

  const soltados = [];
  for (const hecho of hechos) {
    if (!hecho.soltar) continue;
    soltados.push(hecho.meta.albaranId);
    if (!ESTADOS_VINCULO.includes(hecho.estado)) continue;
    try {
      await proponerVinculo(hecho.meta.albaranId, { origen: 'cambio_almacen' });
    } catch (err) {
      console.warn('[albaranes/almacen] No se pudo proponer de nuevo', hecho.meta.albaranId, err?.message || err);
    }
  }

  const movidos = [];
  for (const hecho of hechos) {
    const fresco = await getAlbaran(hecho.meta.albaranId);
    if (fresco) movidos.push(fresco);
  }
  return { movidos, soltados };
}
