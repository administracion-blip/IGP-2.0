/**
 * Helpers de claves DynamoDB para albaranes de proveedor.
 * Ver docs/tasks/albaranes-proveedor-tablas.md (secciones 2, 3 y 4).
 *
 * Las claves PK/SK devuelven '' si falta el dato: el llamador no debe escribir.
 * Los atributos `gsi_*` salen siempre por `partirClavesGsi`, que nunca deja un
 * valor vacío en una clave de índice.
 */

import { partirClavesGsi, diaIso } from '../clavesIndice.js';
import { normDocProveedor } from '../facturacion/albaranesFaltantes.js';
import { normalizeProductId, normalizeWarehouseId } from '../mia/keys.js';

export { normalizeWarehouseId, normalizeProductId, normDocProveedor };

export const SK_META = 'META';
export const PREFIJO_LINEA = 'LINEA#';
export const PREFIJO_INCIDENCIA = 'INC#';
export const PREFIJO_PRECIO = 'PRECIO#';
export const TIPO_LOTE = 'LOTE';
export const TIPO_ALBARAN = 'ALBARAN';

export const GSI_ALMACEN_CREADO = 'WarehouseId-CreadoEn-index';
export const GSI_DOC_PROVEEDOR = 'DocProveedor-index';
export const GSI_PROVEEDOR_FECHA = 'Proveedor-Fecha-index';

/** Tope de la descripción normalizada en el SK (DynamoDB admite 1024 bytes). */
const MAX_DESCRIPCION = 500;
const MAX_INDICE = 999;

function texto(valor) {
  return valor == null ? '' : String(valor).trim();
}

/** Índice entero 0..999 con 3 dígitos; '' si no es válido. */
export function indice3(valor) {
  if (valor == null || String(valor).trim() === '') return '';
  const n = Number(valor);
  if (!Number.isInteger(n) || n < 0 || n > MAX_INDICE) return '';
  return String(n).padStart(3, '0');
}

/** Id de proveedor de Ágora como cadena (`412`). */
export function normalizeSupplierId(valor) {
  return texto(valor);
}

// ─── Igp_AlbaranesProveedor ───

export function pkLote(loteId) {
  const id = texto(loteId);
  return id ? `LOTE#${id}` : '';
}

export function pkAlbaran(albaranId) {
  const id = texto(albaranId);
  return id ? `ALB#${id}` : '';
}

export function skLineaAlbaran(indice) {
  const n = indice3(indice);
  return n ? `${PREFIJO_LINEA}${n}` : '';
}

export function skIncidencia(n) {
  const v = indice3(n);
  return v && v !== '000' ? `${PREFIJO_INCIDENCIA}${v}` : '';
}

export function skPrecio(productId) {
  const id = normalizeProductId(productId);
  return id ? `${PREFIJO_PRECIO}${id}` : '';
}

/** `<SupplierId>#<nº normalizado>`; '' si falta cualquiera de los dos. */
export function docProveedorClave(supplierId, numeroProveedor) {
  const s = normalizeSupplierId(supplierId);
  const n = normDocProveedor(numeroProveedor);
  return s && n ? `${s}#${n}` : '';
}

/**
 * Atributos de índice del albarán META. `estado = descartado` quita
 * `gsi_doc_proveedor` (deja de contar como duplicado).
 */
export function clavesAlbaranMeta({ warehouseId, creadoEn, supplierId, numeroProveedor, estado } = {}) {
  const almacen = normalizeWarehouseId(warehouseId);
  const doc = texto(estado) === 'descartado' ? '' : docProveedorClave(supplierId, numeroProveedor);
  return partirClavesGsi({
    gsi_almacen: almacen && almacen !== '000000' ? almacen : '',
    gsi_creado_en: texto(creadoEn),
    gsi_doc_proveedor: doc,
  });
}

function clavesProveedorFecha(tipo, supplierId, albaranFecha, albaranId, sufijo) {
  const s = normalizeSupplierId(supplierId);
  const fecha = diaIso(albaranFecha);
  const alb = texto(albaranId);
  const suf = texto(sufijo);
  return partirClavesGsi({
    gsi_proveedor: s ? `${tipo}#${s}` : '',
    gsi_fecha: fecha && alb && suf ? `${fecha}#${alb}#${suf}` : '',
  });
}

/** Incidencia: `INC#<SupplierId>` y `<fecha>#<albaranId>#<nnn>`. */
export function clavesIncidencia({ supplierId, albaranFecha, albaranId, n } = {}) {
  return clavesProveedorFecha('INC', supplierId, albaranFecha, albaranId, indice3(n));
}

/** Aviso de precio: `PRECIO#<SupplierId>` y `<fecha>#<albaranId>#<productId>`. */
export function clavesAvisoPrecio({ supplierId, albaranFecha, albaranId, productId } = {}) {
  return clavesProveedorFecha('PRECIO', supplierId, albaranFecha, albaranId, normalizeProductId(productId));
}

// ─── Igp_PedidosProveedorAgora ───

/** Serie de pedido tal cual (recortada); el número como entero en cadena. */
function numeroPedido(numero) {
  const s = texto(numero);
  if (!/^\d+$/.test(s)) return '';
  return String(Number(s));
}

export function pkPedido(serie, numero) {
  const s = texto(serie);
  const n = numeroPedido(numero);
  return s && n ? `PO#${s}#${n}` : '';
}

export function skLineaPedido(lineIndex) {
  const n = indice3(lineIndex);
  return n ? `${PREFIJO_LINEA}${n}` : '';
}

/** META del pedido: `gsi_proveedor = <SupplierId>`, `gsi_fecha = <fecha>#<serie>#<numero>`. */
export function clavesPedidoMeta({ supplierId, fecha, serie, numero } = {}) {
  const dia = diaIso(fecha);
  const s = texto(serie);
  const n = numeroPedido(numero);
  return partirClavesGsi({
    gsi_proveedor: normalizeSupplierId(supplierId),
    gsi_fecha: dia && s && n ? `${dia}#${s}#${n}` : '',
  });
}

// ─── Igp_EquivalenciasProveedor ───

/** Mayúsculas, sin tildes ni signos, un solo espacio y sin espacios en los extremos. */
export function normalizarDescripcion(valor) {
  return String(valor ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim()
    .slice(0, MAX_DESCRIPCION)
    .trim();
}

export function pkEquivalencia(supplierId) {
  const s = normalizeSupplierId(supplierId);
  return s ? `SUPPLIER#${s}` : '';
}

export function skEquivalencia(descripcion) {
  const d = normalizarDescripcion(descripcion);
  return d ? `DESC#${d}` : '';
}

/** Código de artículo del proveedor, con ceros y sin espacios. Vacío si no vale. */
export function codigoProveedor(valor) {
  const s = String(valor ?? '').trim().replace(/\s+/g, '').toUpperCase();
  return /^[A-Z0-9._-]{1,40}$/.test(s) ? s : '';
}

/** `COD#<código>`. Vacío si el código no vale. */
export function skEquivalenciaCodigo(codigo) {
  const c = codigoProveedor(codigo);
  return c ? `COD#${c}` : '';
}
