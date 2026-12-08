/**
 * Confirmación de un albarán de proveedor en Ágora (checkpoint F).
 * Plan en docs/tasks/albaranes-proveedor-plan-f.md.
 *
 * Estados:
 *  1. `listo_confirmar` → `enviando` con condición sobre la versión y sin un
 *     guardado grande a medias (`revisionMarca`). Las líneas se leen después.
 *  2. Comprobaciones en directo (serie, pedido, duplicado). Si fallan, vuelve a
 *     `listo_confirmar` con `motivoError` y no se ha reservado número.
 *  3. Se reserva el número (`agoraNumeroEnviando`) y se comprueba que Ágora no
 *     lo tenga ya (contador sin registro, serie cambiada o reiniciada).
 *  4. Se guarda el cuerpo (`agoraNotaEnviada`) y un solo POST /api/import/.
 *  5. Éxito (2xx): `creado_en_agora` y los `PRECIO#`.
 *  6. Fallo conocido en el primer POST (no-2xx con error): vuelve a
 *     `listo_confirmar`; el número queda gastado en `agoraNumeroReservado`.
 *  7. Incierto (tiempo de espera, red, respuesta ilegible): se queda en
 *     `enviando` con `envioIncierto`. El reintento busca la nota de este albarán
 *     (serie-número, proveedor y documento): si está, éxito; si no, reenvía el
 *     mismo cuerpo. Desde el primer POST, ningún fallo suelta el número.
 *  8. Cancelar (`liberarEnvio`) un `enviando` retomable no reenvía: misma
 *     búsqueda. Si la nota es de este albarán, éxito; si el número es de otro
 *     documento, se suelta; si no está (o no había número), vuelve a
 *     `listo_confirmar` con el número gastado. Si Ágora no responde, sigue
 *     en `enviando`.
 *
 * Cada transición está condicionada a `actualizadoEn` (el «testigo» de este
 * envío): si otro proceso retoma el albarán, las escrituras de este fallan.
 */

import { PutCommand } from '@aws-sdk/lib-dynamodb';
import { docClient, tables } from '../db.js';
import { aplicarClavesGsi, diaIso } from '../clavesIndice.js';
import { batchGetTodos } from '../dynamo/lotes.js';
import {
  exportIncomingDeliveryNotes,
  exportPurchaseOrders,
  exportSuppliers,
  exportVats,
  exportWarehouses,
} from '../agora/client.js';
import { importIncomingDeliveryNote } from '../agora/incomingDeliveryNotesImport.js';
import { importPurchaseOrders } from '../agora/purchaseOrdersImport.js';
import { leerConfigAlbaranes } from './config.js';
import { MENSAJE_SIN_NUMERO, reservarNumeroAlbaran } from './contador.js';
import { duplicadoIgp } from './duplicados.js';
import { ESTADOS, esConflicto, hoyMadrid, transicionAlbaran } from './estados.js';
import {
  clavesAvisoPrecio,
  normDocProveedor,
  normalizeProductId,
  normalizeSupplierId,
  normalizeWarehouseId,
  pkAlbaran,
  skPrecio,
} from './keys.js';
import { getPedido } from './pedidosCopia.js';
import { calcularVista } from './revision.js';
import { getAlbaran, getIncidencias, getLineas } from './store.js';

/**
 * Un `enviando` sin `envioIncierto` se puede retomar pasado este tiempo. Solo
 * tiene que cubrir el POST (60 s): justo antes se renueva `enviandoDesde` con
 * condición al testigo, así que un proceso lento en las exportaciones previas
 * pierde el albarán sin enviar nada.
 */
export const MINUTOS_ENVIO = 5;
export const MAX_LOTE = 20;
const MAX_NOTAS = 1000;
const MAX_COMENTARIO_NOTA = 150;

export const MENSAJE_VERSION = 'El albarán ha cambiado mientras lo editabas: recárgalo';
export const MENSAJE_ESTADO = 'Solo se confirma un albarán listo para confirmar';
export const MENSAJE_EN_CURSO = 'El albarán se está enviando a Ágora. Espera unos minutos y vuelve a intentarlo';
export const MENSAJE_BLOQUEADA = 'Hay una línea bloqueada: revísala antes de confirmar';
export const MENSAJE_SIN_LINEAS = 'No hay ninguna línea con producto, formato y cantidad para enviar';
export const MENSAJE_SIN_CABECERA = 'Faltan el proveedor, el número o la fecha del albarán';
export const MENSAJE_SIN_PEDIDO = 'No se encuentra el pedido vinculado. Revisa el vínculo antes de confirmar';
export const MENSAJE_AGORA_CAIDA = 'Ágora no ha respondido. No se ha enviado nada: vuelve a intentarlo';
export const MENSAJE_INCIERTO = 'Ágora no ha respondido al crear el albarán. Sigue en envío: vuelve a confirmarlo para comprobar si se ha creado';
export const MENSAJE_COMPROBAR = 'No se ha podido comprobar en Ágora si el albarán se creó. Sigue en envío: vuelve a intentarlo';
export const MENSAJE_NO_ENVIADO = 'No se ha podido enviar el albarán a Ágora. Vuelve a intentarlo';
export const MENSAJE_GUARDADO = 'Se está guardando la revisión del albarán. Espera a que termine y vuelve a confirmar';
export const MENSAJE_CERRADO_CAMBIADO = 'El albarán se ha creado en Ágora, pero ha cambiado mientras se guardaba: recárgalo';

const TIPOS_INCIDENCIA = {
  no_recibido: 'No recibido',
  cantidad_incorrecta: 'Cantidad incorrecta',
  producto_defectuoso: 'Producto defectuoso',
  precio_incorrecto: 'Precio incorrecto',
  otro: 'Otro',
};

const POR_DEFECTO = {
  exportWarehouses,
  exportSuppliers,
  exportVats,
  exportIncomingDeliveryNotes,
  exportPurchaseOrders,
  importar: importIncomingDeliveryNote,
  importarPedido: (pedido) => importPurchaseOrders({ purchaseOrders: [pedido] }),
};

let deps = { ...POR_DEFECTO };

/** Sustituye Ágora (pruebas). Devuelve la función de restaurar. */
export function fijarDependenciasConfirmar(nuevas = {}) {
  const anterior = deps;
  deps = { ...deps, ...nuevas };
  return () => {
    deps = anterior;
  };
}

function fallo(status, mensaje, code, extra = {}) {
  return Object.assign(new Error(mensaje), { status, expose: true, ...(code && { code }), ...extra });
}

function texto(v) {
  return v == null ? '' : String(v).trim();
}

function idAgora(v) {
  const n = Number(String(v ?? '').trim().replace(/^0+/, '') || NaN);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function mismoId(a, b) {
  const x = idAgora(a);
  return x != null && x === idAgora(b);
}

function listaDe(data, clave) {
  const v = data?.[clave] ?? data?.[clave[0].toLowerCase() + clave.slice(1)];
  if (Array.isArray(v)) return v;
  return Array.isArray(data) ? data : [];
}

function marca() {
  return new Date().toISOString();
}

function numeroLinea(l) {
  const n = Number(l?.indice);
  return Number.isInteger(n) ? n + 1 : Number(String(l?.SK || '').slice(6)) + 1;
}

function nombreProducto(l) {
  return texto(l?.productName) || texto(l?.productId);
}

// ─── Mensajes ───

export function mensajePedidoBorrador(serie, numero, { cuadran = true } = {}) {
  const ref = `${serie}-${numero}`;
  if (cuadran) {
    return `El pedido ${ref} está en borrador. Desde la ficha se confirma en Ágora y, al crear el albarán, queda servido.`;
  }
  return `El pedido ${ref} está en borrador y las líneas no coinciden. Desde la ficha se puede confirmar igualmente.`;
}

/** Líneas enlazadas que no coinciden en cantidad pendiente o en precio, dentro de la tolerancia. */
export function diferenciasConPedido(enlazadas, lineasPedido, tolPct = 1) {
  const porIndice = new Map();
  for (const p of lineasPedido || []) {
    const idx = Number(p?.lineIndex ?? p?.Index);
    if (Number.isInteger(idx)) porIndice.set(idx, p);
  }
  const out = [];
  for (const l of enlazadas || []) {
    const p = porIndice.get(Number(l?.pedidoLineIndex));
    if (!p) continue;
    const unidadPedido = texto(p.purchaseUnitId ?? p.PurchaseUnitId);
    if (unidadPedido && texto(l.purchaseUnitId) !== unidadPedido) continue;
    const pendiente = pendienteDeLineaPedido(p);
    const servida = Number(l.cantidad);
    if (pendiente != null && servida < pendiente - EPS_EXCESO) {
      out.push(`Línea ${numeroLinea(l)} (${nombreProducto(l)}): se sirven ${cantidadTexto(servida)} y el pedido tiene ${cantidadTexto(pendiente)} pendiente.`);
    }
    const precioPedido = Number(p.price ?? p.Price);
    const precio = Number(l.precio);
    if (Number.isFinite(precioPedido) && precioPedido > 0 && Number.isFinite(precio)) {
      const pct = ((precio - precioPedido) / precioPedido) * 100;
      if (Math.abs(pct) > tolPct + 1e-6) {
        out.push(`Línea ${numeroLinea(l)} (${nombreProducto(l)}): precio ${cantidadTexto(precio)} frente a ${cantidadTexto(precioPedido)} del pedido.`);
      }
    }
  }
  return out;
}

function cantidadTexto(n) {
  const x = Math.round(Number(n) * 1000) / 1000;
  return String(x).replace('.', ',');
}

const EPS_EXCESO = 0.001;

function pendienteDeLineaPedido(p) {
  const pedida = Number(p?.orderedQuantity ?? p?.OrderedQuantity);
  const servida = Number(p?.deliveredQuantity ?? p?.DeliveredQuantity) || 0;
  if (!Number.isFinite(pedida)) return null;
  return Math.max(0, pedida - servida);
}

export function mensajeFormatoDistinto(linea, unidadPedido) {
  const unidad = texto(linea?.purchaseUnitName) || texto(linea?.purchaseUnitId);
  return `La línea ${numeroLinea(linea)} (${nombreProducto(linea)}) viene en ${unidad} y el pedido en ${texto(unidadPedido)}. `
    + 'Ágora aún no se ha probado con un cambio de formato: cambia el formato a la del pedido o quítale el enlace.';
}

function mensajeLineaSinPedido(linea) {
  return `La línea ${numeroLinea(linea)} (${nombreProducto(linea)}) está enlazada a una línea del pedido que ya no existe. Revisa el vínculo.`;
}

export function mensajeNumeroOcupado(serie, numero) {
  return `El número ${serie}-${numero} ya existe en Ágora. Revisa el contador de la serie.`;
}

export function mensajeEnvioCancelado(serie, numero) {
  return `Envío cancelado. El número ${serie}-${numero} no se reutilizará.`;
}

export const MENSAJE_ENVIO_CANCELADO_SIN_NUMERO = 'Envío cancelado. No se había reservado número.';

function mensajeDuplicado(d) {
  if (d?.en === 'igp') return 'Este número de albarán ya está en otro albarán de IGP. No se puede confirmar.';
  const ref = d?.serie ? ` (${d.serie}-${d.numero})` : '';
  return `Este número de albarán ya está en Ágora${ref}. No se puede confirmar.`;
}

// ─── Qué se envía ───

/** `LINEA#` con producto, unidad, cantidad > 0 y sin bloquear, en orden. */
export function lineasEnviables(lineas) {
  return (lineas || [])
    .filter((l) => texto(l?.productId) && texto(l?.purchaseUnitId) && Number(l?.cantidad) > 0 && l?.bloqueada !== true)
    .sort((a, b) => Number(a.indice) - Number(b.indice));
}

function hayPedido(meta) {
  return Boolean(meta?.pedido?.serie) && meta?.sinPedido !== true;
}

/**
 * Motivo por el que no se puede confirmar sin llamar a Ágora, o `null`.
 * `pedidoLineas` son las de la copia (`lineIndex`, `purchaseUnitId`, `purchaseUnitName`).
 */
export function motivoNoConfirmable(meta, lineas, pedidoLineas, { pedidoNoEncontrado = false } = {}) {
  if (meta?.estado === ESTADOS.CREADO_EN_AGORA) {
    return `Ya está creado en Ágora (${meta.agoraSerie}-${meta.agoraNumero})`;
  }
  if (meta?.estado === ESTADOS.ENVIANDO) return MENSAJE_EN_CURSO;
  if (meta?.estado !== ESTADOS.LISTO_CONFIRMAR) return MENSAJE_ESTADO;
  if (meta.duplicado?.en) return mensajeDuplicado(meta.duplicado);
  if ((lineas || []).some((l) => l?.bloqueada === true)) return MENSAJE_BLOQUEADA;
  if (!normalizeSupplierId(meta.supplierId) || !normDocProveedor(meta.numeroProveedor) || !diaIso(meta.fechaAlbaran)) {
    return MENSAJE_SIN_CABECERA;
  }
  const enviables = lineasEnviables(lineas);
  if (!enviables.length) return MENSAJE_SIN_LINEAS;
  const enlazadas = enviables.filter((l) => l.pedidoLineIndex != null);
  if (!enlazadas.length) return null;
  if (!hayPedido(meta) || pedidoNoEncontrado) return MENSAJE_SIN_PEDIDO;
  const porIndice = new Map((pedidoLineas || []).map((p) => [Number(p.lineIndex), p]));
  for (const l of enlazadas) {
    const p = porIndice.get(Number(l.pedidoLineIndex));
    if (!p) return mensajeLineaSinPedido(l);
    if (texto(p.purchaseUnitId) !== texto(l.purchaseUnitId)) {
      return mensajeFormatoDistinto(l, p.purchaseUnitName || l.pedidoUnidadNombre);
    }
  }
  return null;
}

function envioRetomable(meta, ahora = Date.now()) {
  if (meta?.estado !== ESTADOS.ENVIANDO) return false;
  if (meta.envioIncierto) return true;
  const desde = Date.parse(meta.enviandoDesde || '');
  return !Number.isFinite(desde) || ahora - desde >= MINUTOS_ENVIO * 60 * 1000;
}

/**
 * Para habilitar el botón en la ficha. No llama a Ágora: el borrador del
 * pedido solo se sabe al confirmar.
 * @returns {{ ok: boolean, motivo: string | null, reintento: boolean }}
 */
export function confirmableVista(meta, lineas, pedidoCopia, { pedidoNoEncontrado = false } = {}) {
  if (meta?.estado === ESTADOS.ENVIANDO) {
    const reintento = envioRetomable(meta);
    return { ok: reintento, motivo: reintento ? null : MENSAJE_EN_CURSO, reintento };
  }
  const motivo = motivoNoConfirmable(meta, lineas, pedidoCopia?.lineas, { pedidoNoEncontrado });
  return { ok: !motivo, motivo, reintento: false };
}

function almacenAgora(w, id) {
  return {
    Id: id,
    Name: texto(w?.Name) || `Almacén ${id}`,
    Street: texto(w?.Street),
    City: texto(w?.City),
    Region: texto(w?.Region),
    ZipCode: texto(w?.ZipCode),
    Cif: texto(w?.Cif ?? w?.FiscalInfo?.Cif),
    FiscalName: texto(w?.FiscalName ?? w?.FiscalInfo?.FiscalName),
  };
}

function proveedorAgora(s, id) {
  return {
    Id: id,
    FiscalName: texto(s?.FiscalName) || `Proveedor ${id}`,
    Cif: texto(s?.Cif),
    Street: texto(s?.Street),
    City: texto(s?.City),
    Region: texto(s?.Region),
    ZipCode: texto(s?.ZipCode),
    ApplySurcharge: s?.ApplySurcharge === true,
    AccountCode: texto(s?.AccountCode),
  };
}

function impuestoDeLinea(l) {
  const vatId = Number(l?.vatId);
  const vatRate = Number(l?.vatRate);
  const surchargeRate = l?.surchargeRate == null ? 0 : Number(l.surchargeRate);
  if (!Number.isInteger(vatId) || vatId <= 0 || !Number.isFinite(vatRate) || vatRate < 0) return null;
  return { vatId, vatRate, surchargeRate: Number.isFinite(surchargeRate) && surchargeRate >= 0 ? surchargeRate : 0 };
}

function redondear(n, dec) {
  const f = 10 ** dec;
  return Math.round((n + Number.EPSILON) * f) / f;
}

/** Cantidades en millonésimas para que 2,055 − 2 dé 0,055 y la suma no se desplace. */
const MICRO = 1_000_000;

function aMicros(n) {
  const x = Number(n);
  if (!Number.isFinite(x)) return 0;
  return Math.round(x * MICRO);
}

function notaSobrante(cantidad, unidad, pedido) {
  const ref = pedido?.serie ? ` al pedido ${texto(pedido.serie)}-${Number(pedido.numero)}` : '';
  const uni = unidad ? ` ${unidad}` : '';
  return `Entrega de más: ${cantidadTexto(cantidad)}${uni} sin enlace${ref}.`;
}

/**
 * Líneas de Ágora. Lanza 409 si a una le falta el nombre o el impuesto.
 * Con `envioExceso: 'partir'` y `pendientes` (índice de pedido → cantidad
 * pendiente), lo que pasa de lo pendiente sale en una segunda línea, sin
 * `DeliveredOrder`, con el mismo precio y descuento.
 * @param {object[]} enviables
 * @param {{ pedido?: { serie: string, numero: number } | null, unidadesPedido?: Map<number, { id: string, nombre: string }>, impuestos?: Map<string, object>, pendientes?: Map<number, number> | null, envioExceso?: string }} ctx
 */
export function construirLineas(enviables, { pedido = null, unidadesPedido = new Map(), impuestos = new Map(), pendientes = null, envioExceso = 'partir' } = {}) {
  const resto = new Map();
  if (pendientes) {
    for (const [k, v] of pendientes) resto.set(Number(k), aMicros(v));
  }
  const partir = envioExceso !== 'entero';
  const out = [];
  for (const l of enviables) {
    const productId = idAgora(l.productId);
    const unidadId = idAgora(l.purchaseUnitId);
    const productName = texto(l.productName);
    const unidadNombre = texto(l.purchaseUnitName);
    if (!productId || !unidadId || !productName || !unidadNombre) {
      throw fallo(409, `La línea ${numeroLinea(l)} (${nombreProducto(l)}) no tiene producto o formato de Ágora`, 'linea_incompleta');
    }
    const imp = impuestoDeLinea(l) || impuestos.get(normalizeProductId(l.productId)) || null;
    if (!imp) {
      throw fallo(409, `La línea ${numeroLinea(l)} (${nombreProducto(l)}) no tiene impuesto: enlázala al pedido o revisa el artículo en Ágora`, 'sin_impuesto');
    }
    const descuento = Number(l.descuentoPct);
    const base = {
      ProductId: productId,
      ProductName: productName,
      PurchaseUnitId: unidadId,
      PurchaseUnitName: unidadNombre,
      VatId: imp.vatId,
      VatRate: imp.vatRate,
      SurchargeRate: imp.surchargeRate,
      Price: Number(l.precio) >= 0 ? Number(l.precio) : 0,
      DiscountRate: Number.isFinite(descuento) && descuento > 0 && descuento <= 100 ? redondear(descuento / 100, 6) : 0,
      CashDiscount: 0,
      Notes: '',
    };
    const idx = l.pedidoLineIndex != null && pedido?.serie ? Number(l.pedidoLineIndex) : null;
    const puedeEnlazar = idx != null && Number.isInteger(idx);
    const delPedido = puedeEnlazar ? unidadesPedido.get(idx) : null;
    const mismaUnidad = !delPedido || delPedido.id === texto(l.purchaseUnitId);
    let servidaM = aMicros(l.cantidad);
    let sobranteM = 0;
    if (puedeEnlazar && partir && mismaUnidad && resto.has(idx)) {
      const pendienteM = resto.get(idx);
      if (servidaM > pendienteM + aMicros(EPS_EXCESO)) {
        const enlazada = Math.max(0, Math.min(pendienteM, servidaM));
        sobranteM = servidaM - enlazada;
        servidaM = enlazada;
      }
      resto.set(idx, Math.max(0, pendienteM - servidaM));
    }
    const enlace = puedeEnlazar ? {
      Serie: texto(pedido.serie),
      Number: Number(pedido.numero),
      LineIndex: idx,
    } : null;
    const notasFormato = delPedido && delPedido.id !== texto(l.purchaseUnitId)
      ? `Pedido: ${texto(l.pedidoUnidadNombre) || delPedido.nombre}`
      : '';
    const anadir = (micros, conEnlace, notas) => {
      if (micros <= 0) return;
      const linea = { ...base, Quantity: micros / MICRO, Notes: notas };
      if (conEnlace && enlace) linea.DeliveredOrder = enlace;
      out.push(linea);
    };
    if (sobranteM > 0) {
      anadir(servidaM, true, notasFormato);
      anadir(sobranteM, false, notaSobrante(sobranteM / MICRO, unidadNombre, pedido));
    } else {
      anadir(servidaM, true, notasFormato);
    }
  }
  return out.map((linea, i) => ({ Index: i, ...linea }));
}

/** Notas de cabecera: serie-número, incidencias abiertas y líneas dadas por servidas. */
export function notasCabecera({ serie, numero, incidencias = [], meta = {}, lineas = [], pedidoLineas = [] }) {
  const partes = [`Escaneado en IGP: ${serie}-${numero}`];
  for (const inc of incidencias) {
    if (inc?.estado !== 'abierta') continue;
    const tipo = TIPOS_INCIDENCIA[inc.tipoIncidencia] || 'Incidencia';
    const comentario = texto(inc.comentario).replace(/\s+/g, ' ').slice(0, MAX_COMENTARIO_NOTA);
    partes.push(`Incidencia (${tipo}): ${comentario}`);
  }
  const nombres = new Map((pedidoLineas || []).map((p) => [Number(p.lineIndex), texto(p.productName)]));
  const servidas = new Set();
  for (const f of Array.isArray(meta.faltas) ? meta.faltas : []) {
    if (f?.decisionFalta === 'servida') servidas.add(Number(f.pedidoLineIndex));
  }
  for (const l of lineas) {
    if (l?.decisionFalta === 'servida' && l.pedidoLineIndex != null) servidas.add(Number(l.pedidoLineIndex));
  }
  for (const idx of [...servidas].filter(Number.isInteger).sort((a, b) => a - b)) {
    const nombre = nombres.get(idx);
    partes.push(`Línea ${idx + 1} dada por servida${nombre ? ` (${nombre})` : ''}`);
  }
  return partes.join('\n').slice(0, MAX_NOTAS);
}

/** Cuerpo del albarán. Sin `Totals` ni `TotalAmount`; `Confirmed: true`, `Invoiced: false`. */
export function construirNota({ serie, numero, meta, warehouse, supplier, notas, lineas }) {
  return {
    Serie: serie,
    Number: numero,
    Date: diaIso(meta.fechaAlbaran),
    SupplierDocumentNumber: texto(meta.numeroProveedor),
    Warehouse: warehouse,
    Supplier: supplier,
    Notes: notas,
    Confirmed: true,
    Invoiced: false,
    Lines: lineas,
  };
}

// ─── Lecturas ───

async function cargarContexto(meta) {
  const conPedido = hayPedido(meta);
  const [lineas, incidencias, config, pedidoCopia] = await Promise.all([
    getLineas(meta.albaranId),
    getIncidencias(meta.albaranId),
    leerConfigAlbaranes(),
    conPedido ? getPedido(meta.pedido.serie, meta.pedido.numero) : null,
  ]);
  return {
    lineas,
    incidencias,
    config,
    pedidoCopia,
    pedidoNoEncontrado: conPedido && !pedidoCopia,
    enviables: lineasEnviables(lineas),
  };
}

/** VatId del maestro de productos y tipo de `exportVats`, solo para líneas sin impuesto. */
async function impuestosDeMaestro(enviables, supplier) {
  const faltan = [...new Set(enviables.filter((l) => !impuestoDeLinea(l)).map((l) => normalizeProductId(l.productId)))];
  const out = new Map();
  if (!faltan.length) return out;
  const productos = await batchGetTodos(tables.agoraProducts, faltan.map((id) => ({ PK: 'GLOBAL', SK: id })));
  const vats = new Map((await deps.exportVats() || []).map((v) => [Number(v?.Id), v]));
  for (const p of productos) {
    const vat = vats.get(Number(p?.VatId));
    const vatRate = Number(vat?.VatRate);
    const recargo = supplier?.ApplySurcharge === true ? Number(vat?.SurchargeRate) : 0;
    if (!vat || !Number.isFinite(vatRate) || vatRate < 0) continue;
    out.set(texto(p.SK), {
      vatId: Number(vat.Id),
      vatRate,
      surchargeRate: Number.isFinite(recargo) && recargo >= 0 ? recargo : 0,
    });
  }
  return out;
}

async function notasDeDias(dias) {
  const out = [];
  for (const d of dias) out.push(...listaDe(await deps.exportIncomingDeliveryNotes(d), 'IncomingDeliveryNotes'));
  return out;
}

async function buscarNotaAgora(dias, filtro) {
  for (const d of dias) {
    const notas = listaDe(await deps.exportIncomingDeliveryNotes(d), 'IncomingDeliveryNotes');
    const hallada = notas.find(filtro);
    if (hallada) return hallada;
  }
  return null;
}

// ─── PRECIO# ───

/**
 * Un `PRECIO#` por aviso fuera de tolerancia de la revisión. Idempotente por
 * SK: el que ya existe no se toca.
 * @returns {Promise<number>} escritos.
 */
export async function escribirAvisosPrecio(meta) {
  if (meta?.estado !== ESTADOS.CREADO_EN_AGORA) return 0;
  const conPedido = hayPedido(meta);
  const [lineas, config, pedido] = await Promise.all([
    getLineas(meta.albaranId),
    leerConfigAlbaranes(),
    conPedido ? getPedido(meta.pedido.serie, meta.pedido.numero) : null,
  ]);
  const vista = await calcularVista(meta, lineas, { config, pedido, pedidoNoEncontrado: conPedido && !pedido });
  const supplierId = normalizeSupplierId(meta.supplierId);
  const albaranFecha = diaIso(meta.fechaAlbaran);
  const ahora = marca();
  let escritos = 0;
  for (const a of vista.comparacion?.avisosPrecio || []) {
    const sk = skPrecio(a.productId);
    if (!sk) continue;
    const item = aplicarClavesGsi({
      PK: pkAlbaran(meta.albaranId),
      SK: sk,
      productId: normalizeProductId(a.productId),
      productName: texto(a.productName) || normalizeProductId(a.productId),
      precioReferenciaBase: a.precioReferenciaBase,
      precioNuevoBase: a.precioNuevoBase,
      variacionPct: a.variacionPct,
      referencia: a.referencia,
      motivo: a.motivo,
      supplierId,
      warehouseId: normalizeWarehouseId(meta.warehouseId),
      albaranFecha,
      agoraSerie: meta.agoraSerie,
      agoraNumero: meta.agoraNumero,
      creadoEn: ahora,
    }, clavesAvisoPrecio({ supplierId, albaranFecha, albaranId: meta.albaranId, productId: a.productId }));
    try {
      await docClient.send(new PutCommand({
        TableName: tables.albaranesProveedor,
        Item: item,
        ConditionExpression: 'attribute_not_exists(PK)',
      }));
      escritos += 1;
    } catch (err) {
      if (!esConflicto(err)) throw err;
    }
  }
  return escritos;
}

async function avisosSinRomper(meta) {
  try {
    await escribirAvisosPrecio(meta);
  } catch (err) {
    console.warn('[albaranes/confirmar] No se pudieron escribir los avisos de precio de', meta?.albaranId, ':', err?.message || err);
  }
}

// ─── Envío ───

const QUITAR_ENVIO = ['enviandoDesde', 'envioIncierto', 'agoraNumeroEnviando', 'agoraSerie', 'agoraFecha', 'agoraNotaEnviada'];

/** Días en que se busca en Ágora el serie-número del envío: el del albarán y hoy. */
function diasEnvio(meta) {
  return [...new Set([diaIso(meta.agoraFecha) || diaIso(meta.fechaAlbaran), hoyMadrid()].filter(Boolean))];
}

function mismoNumero(n, serie, numero) {
  return texto(n?.Serie) === texto(serie) && mismoId(n?.Number, numero);
}

/** Es la nota de este albarán: mismo serie-número, proveedor y documento. */
function esNotaDe(n, meta, serie, numero) {
  return mismoNumero(n, serie, numero)
    && mismoId(n?.Supplier?.Id, meta.supplierId)
    && normDocProveedor(n?.SupplierDocumentNumber) === normDocProveedor(meta.numeroProveedor);
}

/** Estado de un envío en curso: el testigo (`actualizadoEn`) cambia con cada escritura. */
class Envio {
  constructor(meta, usuarioId) {
    this.meta = meta;
    this.id = meta.albaranId;
    this.testigo = meta.actualizadoEn;
    this.usuarioId = usuarioId;
    this.serie = meta.agoraNumeroEnviando != null ? texto(meta.agoraSerie) : '';
    this.numero = meta.agoraNumeroEnviando ?? null;
    // Con número ya anotado puede haber salido un POST: el número no se suelta sin certeza.
    this.posteado = this.numero != null;
  }

  async escribir(set, remove = []) {
    const ahora = marca();
    const ok = await transicionAlbaran(this.id, { desde: ESTADOS.ENVIANDO, actualizadoEn: this.testigo, set, remove, ahora });
    if (ok) this.testigo = ahora;
    return ok;
  }

  /** Si el pedido ya se confirmó en este envío, el fallo lo dice. */
  textoFallo(mensaje) {
    if (!this.pedidoConfirmado) return mensaje;
    const { serie, numero } = this.pedidoConfirmado;
    const aviso = `El pedido ${serie}-${numero} ya quedó confirmado en Ágora.`;
    return String(mensaje || '').startsWith(aviso) ? mensaje : `${aviso} ${mensaje}`;
  }

  /** Vuelve a `listo_confirmar` con el motivo y lanza. El número reservado queda gastado. */
  async soltar(status, mensaje, code, extraSet = {}, publico = {}) {
    const texto = this.textoFallo(mensaje);
    await this.escribir({
      estado: ESTADOS.LISTO_CONFIRMAR,
      motivoError: texto,
      ...(this.numero != null && { agoraNumeroReservado: this.numero }),
      ...extraSet,
    }, QUITAR_ENVIO);
    throw fallo(status, texto, code, publico);
  }

  /** Se queda en `enviando` con el mismo número, para que el reintento compruebe Ágora. */
  async retener(status, mensaje, code, publico = {}) {
    const texto = this.textoFallo(mensaje);
    await this.escribir({ envioIncierto: marca(), motivoError: texto });
    throw fallo(status, texto, code, publico);
  }

  /** Fallo antes del POST: suelta si este número nunca se ha enviado; si no, lo retiene. */
  fallar(status, mensaje, code, extraSet = {}, publico = {}) {
    return this.posteado
      ? this.retener(status, mensaje, code, publico)
      : this.soltar(status, mensaje, code, extraSet, publico);
  }

  incierto(mensaje) {
    return this.retener(504, mensaje, 'agora_sin_respuesta');
  }

  /**
   * Un único POST. Antes renueva `enviandoDesde` y guarda el cuerpo, condicionado
   * al testigo: si otro proceso ha retomado el albarán, no se envía.
   */
  async importar(nota) {
    const propio = await this.escribir({ enviandoDesde: marca(), agoraNotaEnviada: nota });
    if (!propio) throw fallo(409, MENSAJE_EN_CURSO, 'en_curso');
    const reenvio = this.posteado;
    this.posteado = true;
    let r;
    try {
      r = await deps.importar(nota);
    } catch (err) {
      if (err?.incierto) return this.incierto(MENSAJE_INCIERTO);
      const detalle = err?.conocido ? texto(err.agoraTexto) : '';
      const mensaje = detalle ? `Ágora ha rechazado el albarán: ${detalle}` : MENSAJE_NO_ENVIADO;
      if (!err?.conocido) console.warn('[albaranes/confirmar] Fallo al importar', this.id, ':', err?.message || err);
      // En un reenvío, Ágora puede rechazar porque el primer POST sí entró.
      if (reenvio) return this.retener(502, mensaje, 'agora_rechazo');
      return this.soltar(502, mensaje, 'agora_rechazo');
    }
    await this.exito(r?.status);
    return undefined;
  }

  async exito(status) {
    const ahora = marca();
    const ok = await this.escribir({
      estado: ESTADOS.CREADO_EN_AGORA,
      agoraSerie: this.serie,
      agoraNumero: this.numero,
      agoraFecha: diaIso(this.meta.agoraFecha) || diaIso(this.meta.fechaAlbaran),
      agoraResultado: { status: status ?? null },
      confirmadoEn: ahora,
      ...(this.usuarioId && { confirmadoPor: this.usuarioId }),
    }, ['enviandoDesde', 'envioIncierto', 'agoraNumeroEnviando', 'agoraNotaEnviada', 'motivoError']);
    if (!ok) throw fallo(409, MENSAJE_CERRADO_CAMBIADO, 'version');
    await avisosSinRomper(await getAlbaran(this.id));
  }
}

/** Comprobaciones en directo, reserva (si no hay número) e importación. */
async function enviar(envio, ctx) {
  const { meta } = envio;
  let warehouse;
  let supplier;
  let unidadesPedido = new Map();
  let pendientesPedido = null;
  let lineas;
  try {
    const serie = envio.serie || ctx.config.serie;
    let almacenes;
    let proveedores;
    try {
      [almacenes, proveedores] = await Promise.all([deps.exportWarehouses(), deps.exportSuppliers()]);
    } catch {
      return await envio.fallar(502, MENSAJE_AGORA_CAIDA, 'agora_caida');
    }
    const seriesAlmacen = new Set((almacenes || []).map((w) => texto(w?.IncomingDeliveryNoteSerie).toUpperCase()).filter(Boolean));
    if (seriesAlmacen.has(serie.toUpperCase())) {
      return await envio.fallar(409, `La serie ${serie} es la de albaranes de un almacén de Ágora. Cambia la serie en la configuración de albaranes.`, 'serie_almacen');
    }
    const wid = idAgora(meta.warehouseId);
    const w = (almacenes || []).find((x) => mismoId(x?.Id, wid));
    if (!w) return await envio.fallar(409, 'El almacén del albarán no está en Ágora', 'almacen_agora');
    const sid = idAgora(meta.supplierId);
    const s = (proveedores || []).find((x) => mismoId(x?.Id, sid));
    if (!s) return await envio.fallar(409, 'El proveedor del albarán no está en Ágora', 'proveedor_agora');
    warehouse = almacenAgora(w, wid);
    supplier = proveedorAgora(s, sid);

    const enlazadas = ctx.enviables.filter((l) => l.pedidoLineIndex != null);
    if (enlazadas.length) {
      const { serie: pSerie, numero: pNumero } = meta.pedido || {};
      const fechaPedido = diaIso(meta.pedido?.fecha) || diaIso(ctx.pedidoCopia?.meta?.fecha);
      if (!pSerie || !fechaPedido) return await envio.fallar(409, MENSAJE_SIN_PEDIDO, 'pedido_no_encontrado');
      let pedidos;
      try {
        pedidos = listaDe(await deps.exportPurchaseOrders(fechaPedido), 'PurchaseOrders');
      } catch {
        return await envio.fallar(502, MENSAJE_AGORA_CAIDA, 'agora_caida');
      }
      const po = pedidos.find((x) => texto(x?.Serie) === texto(pSerie) && mismoId(x?.Number, pNumero));
      if (!po) {
        return await envio.fallar(409, `No se encuentra el pedido ${pSerie}-${pNumero} en Ágora. Revisa el vínculo antes de confirmar.`, 'pedido_no_encontrado');
      }
      if (texto(po.Status) === 'Draft') {
        const tolPct = Number(ctx.config?.toleranciaLevePct) > 0 ? Number(ctx.config.toleranciaLevePct) : 1;
        const diferencias = diferenciasConPedido(enlazadas, po.Lines, tolPct);
        const cuadran = diferencias.length === 0;
        const aceptado = ctx.confirmarPedidoBorrador === true && (cuadran || ctx.aceptarDiferencias === true);
        if (!aceptado) {
          return await envio.fallar(409, mensajePedidoBorrador(pSerie, pNumero, { cuadran }), 'pedido_borrador', {}, { cuadran, diferencias });
        }
        try {
          const pedido = structuredClone(po);
          pedido.Status = 'Confirmed';
          await deps.importarPedido(pedido);
          envio.pedidoConfirmado = { serie: texto(pSerie), numero: pNumero };
        } catch (err) {
          console.warn('[albaranes/confirmar] No se pudo confirmar el pedido', pSerie, pNumero, ':', err?.message || err);
          return await envio.fallar(502, `No se ha podido confirmar el pedido ${pSerie}-${pNumero} en Ágora. No se ha creado el albarán.`, 'pedido_no_confirmado');
        }
      }
      const lineasPo = new Map((po.Lines || []).map((ln) => [Number(ln?.Index), ln]));
      for (const l of enlazadas) {
        const ln = lineasPo.get(Number(l.pedidoLineIndex));
        if (!ln || !mismoId(ln.ProductId, l.productId)) {
          return await envio.fallar(409, mensajeLineaSinPedido(l), 'linea_pedido');
        }
        if (texto(ln.PurchaseUnitId) !== texto(l.purchaseUnitId)) {
          return await envio.fallar(409, mensajeFormatoDistinto(l, ln.PurchaseUnitName), 'formato_distinto');
        }
      }
      unidadesPedido = new Map([...lineasPo].map(([idx, ln]) => [idx, { id: texto(ln.PurchaseUnitId), nombre: texto(ln.PurchaseUnitName) }]));
      pendientesPedido = new Map([...lineasPo].map(([idx, ln]) => [idx, pendienteDeLineaPedido(ln) ?? 0]));
    }

    const igp = await duplicadoIgp(meta);
    if (igp) return await envio.fallar(409, mensajeDuplicado(igp), 'duplicado', { duplicado: igp });
    const doc = normDocProveedor(meta.numeroProveedor);
    const dias = [...new Set([diaIso(meta.fechaAlbaran), diaIso(meta.fechaProveedor)].filter(Boolean))];
    let otra;
    try {
      otra = await buscarNotaAgora(dias, (n) => mismoId(n?.Supplier?.Id, sid)
        && normDocProveedor(n?.SupplierDocumentNumber) === doc
        && !(envio.numero != null && texto(n?.Serie) === serie && mismoId(n?.Number, envio.numero)));
    } catch {
      return await envio.fallar(502, MENSAJE_AGORA_CAIDA, 'agora_caida');
    }
    if (otra) {
      const dup = {
        en: 'agora',
        referencia: texto(otra.SupplierDocumentNumber) || null,
        albaranId: null,
        estado: null,
        serie: texto(otra.Serie) || null,
        numero: Number.isFinite(Number(otra.Number)) ? Number(otra.Number) : null,
        fecha: diaIso(otra.Date) || null,
        warehouseId: otra.Warehouse?.Id == null ? null : normalizeWarehouseId(otra.Warehouse.Id),
        comprobadoEn: marca(),
      };
      return await envio.fallar(409, mensajeDuplicado(dup), 'duplicado', { duplicado: dup });
    }

    let impuestos;
    try {
      impuestos = await impuestosDeMaestro(ctx.enviables, supplier);
    } catch {
      return await envio.fallar(502, MENSAJE_AGORA_CAIDA, 'agora_caida');
    }
    try {
      lineas = construirLineas(ctx.enviables, {
        pedido: meta.pedido,
        unidadesPedido,
        impuestos,
        pendientes: pendientesPedido,
        envioExceso: ctx.config?.envioExceso,
      });
    } catch (err) {
      if (!err?.expose) throw err;
      return await envio.fallar(err.status, err.message, err.code);
    }

    if (envio.numero == null) {
      let reservado;
      try {
        reservado = await reservarNumeroAlbaran({ serie });
      } catch {
        return await envio.fallar(409, MENSAJE_SIN_NUMERO, 'sin_numero');
      }
      const anotado = await envio.escribir({
        agoraSerie: reservado.serie,
        agoraNumeroEnviando: reservado.numero,
        agoraFecha: diaIso(meta.fechaAlbaran),
        enviandoDesde: marca(),
      });
      if (!anotado) throw fallo(409, MENSAJE_VERSION, 'version');
      envio.serie = reservado.serie;
      envio.numero = reservado.numero;

      // Contador sin registro previo, serie cambiada o reiniciada: el número puede estar usado.
      let notas;
      try {
        notas = await notasDeDias(diasEnvio(meta));
      } catch {
        return await envio.fallar(502, MENSAJE_AGORA_CAIDA, 'agora_caida');
      }
      if (notas.some((n) => mismoNumero(n, envio.serie, envio.numero))) {
        return await envio.fallar(409, mensajeNumeroOcupado(envio.serie, envio.numero), 'numero_ocupado');
      }
    }
  } catch (err) {
    if (err?.expose) throw err;
    if (envio.posteado) {
      await envio.escribir({ envioIncierto: marca(), motivoError: MENSAJE_COMPROBAR }).catch(() => {});
      throw err;
    }
    // Error inesperado antes del primer POST: no se ha enviado nada.
    await envio.escribir({
      estado: ESTADOS.LISTO_CONFIRMAR,
      motivoError: MENSAJE_NO_ENVIADO,
      ...(envio.numero != null && { agoraNumeroReservado: envio.numero }),
    }, QUITAR_ENVIO).catch(() => {});
    throw err;
  }

  const nota = construirNota({
    serie: envio.serie,
    numero: envio.numero,
    meta,
    warehouse,
    supplier,
    notas: notasCabecera({
      serie: envio.serie,
      numero: envio.numero,
      incidencias: ctx.incidencias,
      meta,
      lineas: ctx.lineas,
      pedidoLineas: ctx.pedidoCopia?.lineas,
    }),
    lineas,
  });
  return envio.importar(nota);
}

/**
 * Toma un `enviando` retomable: renueva `enviandoDesde` y quita `envioIncierto`,
 * condicionado al estado y a `actualizadoEn`.
 * @returns {Promise<{ meta: object, envio: Envio }>}
 */
async function tomarEnvio(meta, usuarioId) {
  if (!envioRetomable(meta)) throw fallo(409, MENSAJE_EN_CURSO, 'en_curso');
  const ahora = marca();
  const tomado = await transicionAlbaran(meta.albaranId, {
    desde: ESTADOS.ENVIANDO,
    actualizadoEn: meta.actualizadoEn,
    set: { enviandoDesde: ahora },
    remove: ['envioIncierto'],
    ahora,
  });
  if (!tomado) throw fallo(409, MENSAJE_EN_CURSO, 'en_curso');
  const m = { ...meta, actualizadoEn: ahora, enviandoDesde: ahora };
  delete m.envioIncierto;
  return { meta: m, envio: new Envio(m, usuarioId) };
}

/**
 * Con número anotado, la misma búsqueda que al retomar.
 * Ágora caído: se queda en `enviando` (504). Nota de este albarán: éxito.
 * El serie-número de otro documento: se suelta (`numero_ocupado`).
 * @returns {Promise<'libre' | 'sin_numero' | 'propio'>}
 */
async function comprobarNotaEnviada(envio, meta) {
  if (envio.numero == null) return 'sin_numero';
  let notas;
  try {
    notas = await notasDeDias(diasEnvio(meta));
  } catch {
    return envio.incierto(MENSAJE_COMPROBAR);
  }
  if (notas.some((n) => esNotaDe(n, meta, envio.serie, envio.numero))) {
    await envio.exito(null);
    return 'propio';
  }
  // Otro documento tiene este número: el nuestro no entró con él.
  if (notas.some((n) => mismoNumero(n, envio.serie, envio.numero))) {
    return envio.soltar(409, mensajeNumeroOcupado(envio.serie, envio.numero), 'numero_ocupado');
  }
  return 'libre';
}

/**
 * Un `enviando` que se retoma. Con número: si Ágora tiene la nota de este
 * albarán, éxito; si no, se reenvía el mismo cuerpo guardado. Cualquier fallo
 * lo deja en `enviando` con el mismo número.
 */
async function retomar(meta, usuarioId) {
  const { meta: m, envio } = await tomarEnvio(meta, usuarioId);
  const visto = await comprobarNotaEnviada(envio, m);
  if (visto === 'propio') return undefined;
  if (envio.numero != null && m.agoraNotaEnviada?.Number != null) {
    try {
      return await envio.importar(m.agoraNotaEnviada);
    } catch (err) {
      if (err?.expose) throw err;
      return envio.incierto(MENSAJE_COMPROBAR);
    }
  }

  try {
    const ctx = await cargarContexto(m);
    const motivo = motivoNoConfirmable({ ...m, estado: ESTADOS.LISTO_CONFIRMAR }, ctx.lineas, ctx.pedidoCopia?.lineas, {
      pedidoNoEncontrado: ctx.pedidoNoEncontrado,
    });
    if (motivo) return await envio.fallar(409, motivo, 'no_confirmable');
    return await enviar(envio, ctx);
  } catch (err) {
    if (err?.expose || !envio.posteado) throw err;
    return envio.incierto(MENSAJE_COMPROBAR);
  }
}

/**
 * Confirma el albarán en Ágora. Devuelve sin nada al terminar con éxito (el
 * llamador relee el META); lanza con `status` y mensaje en español si no.
 *
 * @param {object} meta META ya leído (permiso y almacén comprobados).
 * @param {{ version?: string, usuarioId?: string, comprobarVersion?: boolean, confirmarPedidoBorrador?: boolean, aceptarDiferencias?: boolean }} opts
 */
export async function confirmarAlbaran(meta, { version, usuarioId = '', comprobarVersion = true, confirmarPedidoBorrador = false, aceptarDiferencias = false } = {}) {
  if (!meta) throw fallo(404, 'Albarán no encontrado');
  if (meta.estado === ESTADOS.CREADO_EN_AGORA) {
    await avisosSinRomper(meta);
    return undefined;
  }
  if (meta.estado === ESTADOS.ENVIANDO) return retomar(meta, usuarioId);
  if (comprobarVersion && version !== meta.actualizadoEn) throw fallo(409, MENSAJE_VERSION, 'version');
  if (meta.estado !== ESTADOS.LISTO_CONFIRMAR) throw fallo(409, MENSAJE_ESTADO, 'estado');

  if (meta.revisionMarca) throw fallo(409, MENSAJE_GUARDADO, 'guardado_en_curso');

  const previo = await cargarContexto(meta);
  const motivoPrevio = motivoNoConfirmable(meta, previo.lineas, previo.pedidoCopia?.lineas, { pedidoNoEncontrado: previo.pedidoNoEncontrado });
  if (motivoPrevio) throw fallo(409, motivoPrevio, 'no_confirmable');

  const ahora = marca();
  const tomado = await transicionAlbaran(meta.albaranId, {
    desde: ESTADOS.LISTO_CONFIRMAR,
    actualizadoEn: meta.actualizadoEn,
    sinRevisionMarca: true,
    set: { estado: ESTADOS.ENVIANDO, enviandoDesde: ahora },
    remove: ['motivoError', ...QUITAR_ENVIO.filter((c) => c !== 'enviandoDesde')],
    ahora,
  });
  if (!tomado) {
    const actual = await getAlbaran(meta.albaranId);
    if (actual?.revisionMarca && actual.actualizadoEn === meta.actualizadoEn) {
      throw fallo(409, MENSAJE_GUARDADO, 'guardado_en_curso');
    }
    throw fallo(409, MENSAJE_VERSION, 'version');
  }
  const envio = new Envio({ ...meta, estado: ESTADOS.ENVIANDO, actualizadoEn: ahora, enviandoDesde: ahora }, usuarioId);
  // Las líneas se leen con el albarán ya tomado: ningún guardado puede cambiarlas después.
  let ctx;
  try {
    ctx = await cargarContexto(envio.meta);
  } catch (err) {
    await envio.escribir({ estado: ESTADOS.LISTO_CONFIRMAR, motivoError: MENSAJE_NO_ENVIADO }, QUITAR_ENVIO).catch(() => {});
    throw err;
  }
  const motivo = motivoNoConfirmable(meta, ctx.lineas, ctx.pedidoCopia?.lineas, { pedidoNoEncontrado: ctx.pedidoNoEncontrado });
  if (motivo) return envio.fallar(409, motivo, 'no_confirmable');
  return enviar(envio, { ...ctx, confirmarPedidoBorrador, aceptarDiferencias });
}

/**
 * Cancela un envío atascado en `enviando` (incierto o pasado `MINUTOS_ENVIO`).
 * No reenvía a Ágora. Si la nota de este albarán ya está, lo cierra como creado.
 * Devuelve sin nada al terminar (el llamador relee el META); lanza con `status`
 * y mensaje en español si no se libera.
 *
 * @param {object} meta META ya leído (permiso y almacén comprobados).
 * @param {{ version?: string, usuarioId?: string }} opts `version` es `actualizadoEn`.
 */
export async function liberarEnvio(meta, { version, usuarioId = '' } = {}) {
  if (!meta) throw fallo(404, 'Albarán no encontrado');
  if (version !== meta.actualizadoEn) throw fallo(409, MENSAJE_VERSION, 'version');
  const { meta: m, envio } = await tomarEnvio(meta, usuarioId);
  const visto = await comprobarNotaEnviada(envio, m);
  if (visto === 'propio') return undefined;

  const mensaje = envio.numero != null
    ? mensajeEnvioCancelado(envio.serie, envio.numero)
    : MENSAJE_ENVIO_CANCELADO_SIN_NUMERO;
  const ok = await envio.escribir({
    estado: ESTADOS.LISTO_CONFIRMAR,
    motivoError: mensaje,
    ...(envio.numero != null && { agoraNumeroReservado: envio.numero }),
  }, QUITAR_ENVIO);
  if (!ok) throw fallo(409, MENSAJE_EN_CURSO, 'en_curso');
  return undefined;
}
