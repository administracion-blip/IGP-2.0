/**
 * Propone, para cada línea leída, la línea del pedido más parecida y el
 * formato de Ágora que corresponde a la unidad del proveedor.
 *
 * Cantidad y precio se comparan en unidad base (cantidad × ratio, precio ÷
 * ratio). No hay conversión propia: si el artículo no tiene ese formato, la
 * línea queda marcada y la revisión la bloquea.
 */

import { normalizarDescripcion } from './keys.js';
import { tokensDescripcion } from './vinculo.js';

const MIN_TEXTO = 0.6;
const EPS = 0.001;

const ALIAS_UNIDAD = {
  UD: ['UD', 'UDS', 'UNIDAD', 'UNIDADES'],
  UDS: ['UD', 'UDS', 'UNIDAD', 'UNIDADES'],
  UNIDAD: ['UD', 'UDS', 'UNIDAD', 'UNIDADES'],
  UNIDADES: ['UD', 'UDS', 'UNIDAD', 'UNIDADES'],
  KG: ['KG', 'KILO', 'KILOS', 'KILOGRAMO', 'KILOGRAMOS'],
  KILO: ['KG', 'KILO', 'KILOS', 'KILOGRAMO', 'KILOGRAMOS'],
  KILOS: ['KG', 'KILO', 'KILOS', 'KILOGRAMO', 'KILOGRAMOS'],
};

function claveUnidad(valor) {
  return normalizarDescripcion(valor).replace(/ /g, '');
}

function formatosConRatio(producto) {
  const lista = Array.isArray(producto?.Formatos) ? producto.Formatos : (Array.isArray(producto?.formatos) ? producto.formatos : []);
  const out = [];
  for (const f of lista) {
    const id = String(f?.id ?? f?.Id ?? '').trim();
    const ratio = Number(f?.ratio ?? f?.Ratio);
    if (!id || !Number.isFinite(ratio) || ratio <= 0) continue;
    const nombre = String(f?.nombre ?? f?.Name ?? f?.name ?? '').trim() || id;
    out.push({ id, nombre, ratio });
  }
  return out;
}

/** Formato de Ágora cuyo nombre corresponde a la unidad impresa. `null` si no está. */
export function formatoDeUnidad(producto, unidad) {
  const u = claveUnidad(unidad);
  if (!u) return null;
  const acepta = new Set(ALIAS_UNIDAD[u] || [u]);
  return formatosConRatio(producto).find((f) => acepta.has(claveUnidad(f.nombre))) || null;
}

function formatoPorId(producto, id) {
  const buscado = String(id ?? '').trim();
  if (!buscado) return null;
  return formatosConRatio(producto).find((f) => f.id === buscado) || null;
}

function solape(leida, nombre) {
  const pedido = tokensDescripcion(nombre);
  if (!pedido.size) return 0;
  const texto = tokensDescripcion(leida);
  let n = 0;
  for (const t of pedido) if (texto.has(t)) n += 1;
  return n / pedido.size;
}

function pendiente(p) {
  return Math.max(0, (Number(p.orderedQuantity) || 0) - (Number(p.deliveredQuantity) || 0));
}

/**
 * Rellena `productId`, `purchaseUnitId` y `pedidoLineIndex` en las líneas que
 * todavía no tienen producto. Varias líneas pueden caer en la misma del pedido.
 * @param {object[]} lineas
 * @param {object[]} pedido líneas ya normalizadas
 * @param {Map<string, object>} formatos productos de Ágora, con `Formatos`
 */
export function proponerLineas(lineas, pedido, formatos) {
  const lista = Array.isArray(pedido) ? pedido : [];
  const mapa = formatos instanceof Map ? formatos : new Map();
  for (const l of lineas || []) {
    if (!l || l.productId || l.pedidoLineIndex != null) continue;
    if (!l.descripcionLeida) continue;
    let mejor = null;
    for (const p of lista) {
      if (!p?.productId) continue;
      const texto = solape(l.descripcionLeida, p.productName || '');
      if (texto < MIN_TEXTO) continue;
      const producto = mapa.get(String(p.productId)) || null;
      const unidad = l.unidadLeida
        ? formatoDeUnidad(producto, l.unidadLeida)
        : formatoPorId(producto, p.purchaseUnitId);
      const pedFmt = formatoPorId(producto, p.purchaseUnitId);
      let qty = 0;
      let precio = 0;
      if (unidad && pedFmt && Number(l.cantidad) >= 0 && Number.isFinite(Number(l.precio)) && Number.isFinite(Number(p.price))) {
        const baseL = Number(l.cantidad) * unidad.ratio;
        const baseP = pendiente(p) * pedFmt.ratio;
        const precioL = Number(l.precio) / unidad.ratio;
        const precioP = Number(p.price) / pedFmt.ratio;
        if (Math.abs(baseL - baseP) <= EPS) qty = 1;
        if (precioP > 0 && Math.abs(precioL - precioP) / Math.abs(precioP) <= 0.01) precio = 1;
      }
      const score = texto * 0.5 + qty * 0.25 + precio * 0.25;
      if (!mejor || score > mejor.score) {
        mejor = {
          score,
          productId: String(p.productId),
          lineIndex: p.lineIndex,
          formato: unidad,
          unidadSinFormato: Boolean(l.unidadLeida) && !unidad,
        };
      }
    }
    if (!mejor) continue;
    l.productId = mejor.productId;
    if (mejor.unidadSinFormato) {
      l.unidadSinFormato = true;
      continue;
    }
    if (mejor.formato) l.purchaseUnitId = mejor.formato.id;
    if (mejor.lineIndex != null) l.pedidoLineIndex = mejor.lineIndex;
  }
}
