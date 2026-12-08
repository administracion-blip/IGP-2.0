/**
 * Pedido de la copia y su cruce con las líneas leídas del albarán.
 * No llama a Ágora: si el pedido no está en Igp_PedidosProveedorAgora, no hay vista.
 */

import { batchGetTodos } from '../dynamo/lotes.js';
import { tables } from '../db.js';
import { normalizeProductId } from './keys.js';
import { leerConfigAlbaranes } from './config.js';
import { aPedidoVista, getPedido, leerEstadoSync } from './pedidosCopia.js';
import { cotejarPedido } from './cruce.js';
import { getLineas } from './store.js';

const PK_PRODUCTO = 'GLOBAL';

function texto(v) {
  return v == null ? '' : String(v).trim();
}

async function cargarProductos(ids) {
  const claves = [];
  const vistos = new Set();
  for (const id of ids) {
    const s = normalizeProductId(id);
    if (!s || vistos.has(s)) continue;
    vistos.add(s);
    claves.push({ PK: PK_PRODUCTO, SK: s });
  }
  if (!claves.length) return new Map();
  const items = await batchGetTodos(tables.agoraProducts, claves);
  const mapa = new Map();
  for (const it of items) {
    const id = texto(it.SK ?? it.Id);
    if (id) mapa.set(id, it);
  }
  return mapa;
}

function importeDe(l) {
  const cantidad = Number(l?.cantidad);
  const precio = Number(l?.precio);
  if (!Number.isFinite(cantidad) || !Number.isFinite(precio)) return null;
  const dto = Number(l?.descuentoPct);
  const neto = Number.isFinite(dto) && dto > 0 && dto <= 100 ? 1 - dto / 100 : 1;
  return Math.round(cantidad * precio * neto * 100) / 100;
}

/**
 * @returns {Promise<{ encontrado: false } | { encontrado: true, pedido: object, cruce: { pedido: object[], albaran: object[] } }>}
 */
export async function vistaCandidato(albaranId, serie, numero) {
  const pedido = await getPedido(serie, numero);
  if (!pedido) return { encontrado: false };
  const [lineas, config, estadoSync] = await Promise.all([
    getLineas(albaranId),
    leerConfigAlbaranes(),
    leerEstadoSync(),
  ]);
  const ids = [];
  for (const l of lineas) if (l?.productId) ids.push(l.productId);
  for (const l of pedido.lineas) if (l?.productId) ids.push(l.productId);
  const formatos = await cargarProductos(ids);
  const tol = Number(config?.toleranciaLevePct) > 0 ? Number(config.toleranciaLevePct) : 1;
  const cruce = cotejarPedido(lineas, pedido.lineas, formatos, tol);
  return {
    encontrado: true,
    pedido: { ...aPedidoVista(pedido.meta, pedido.lineas, estadoSync), notas: null },
    cruce: {
      pedido: cruce.pedido,
      albaran: lineas.map((l, i) => {
        const m = cruce.albaran[i] || { marca: null, lineIndex: null };
        const cantidad = Number.isFinite(Number(l?.cantidad)) ? Number(l.cantidad) : null;
        const precio = Number.isFinite(Number(l?.precio)) ? Number(l.precio) : null;
        return {
          indice: Number.isInteger(Number(l?.indice)) ? Number(l.indice) : i,
          descripcion: texto(l?.descripcionLeida) || texto(l?.productName) || 'Sin descripción',
          cantidad,
          unidad: texto(l?.unidadLeida) || texto(l?.purchaseUnitName) || null,
          precio,
          importe: importeDe(l),
          marca: m.marca,
          lineIndex: m.lineIndex,
        };
      }),
    },
  };
}
