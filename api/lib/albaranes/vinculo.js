/**
 * Puntuación albarán ↔ pedido y comprobación de los datos leídos (puro).
 * Fórmulas y umbral en docs/tasks/albaranes-proveedor-plan-d.md (sección 2).
 *
 * Nada de aquí lee ni escribe: `propuesta.js` carga los datos y guarda.
 */

import { diaIso } from '../clavesIndice.js';
import { CONFIG_POR_DEFECTO } from './config.js';
import { normalizarDescripcion } from './keys.js';

export const PESOS = Object.freeze({ fecha: 0.35, productos: 0.4, importe: 0.25 });
export const UMBRAL_PROPUESTA = 0.6;
export const MARGEN_PROPUESTA = 0.15;
export const MAX_CANDIDATOS = 5;
export const PENALIZACION_BORRADOR = 0.95;
/** Proporción mínima de palabras del producto del pedido presentes en la línea leída. */
export const MIN_COINCIDENCIA_TEXTO = 0.6;
const IVAS = [1.1, 1.21];
const EPS = 1e-9;

const UNIDADES = new Set(['KG', 'G', 'L', 'ML', 'UD', 'UDS', 'CAJA', 'LATA', 'PACK', 'BOT', 'X']);

const EUR = new Intl.NumberFormat('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function eur(n) {
  return EUR.format(n);
}

function redondear(n, decimales = 4) {
  const f = 10 ** decimales;
  return Math.round(n * f) / f;
}

function numero(v) {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function diaMs(dia) {
  const d = diaIso(dia);
  if (!d) return null;
  const [y, m, dd] = d.split('-').map(Number);
  return Date.UTC(y, m - 1, dd);
}

/** `dd/mm` de un día ISO. */
function ddmm(dia) {
  const d = diaIso(dia);
  return d ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : '';
}

/** `dd/mm/aaaa` de un día ISO. */
export function fechaEs(dia) {
  const d = diaIso(dia);
  return d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : '';
}

function dias(n) {
  return n === 1 ? '1 día' : `${n} días`;
}

/** Palabras útiles de una descripción: sin las de menos de 3 letras, números ni unidades. */
export function tokensDescripcion(texto) {
  const out = new Set();
  for (const w of normalizarDescripcion(texto).split(' ')) {
    if (w.length < 3 || /\d/.test(w) || UNIDADES.has(w)) continue;
    out.add(w);
  }
  return out;
}

/**
 * @param {string} fechaRef día del albarán.
 * @param {string} fechaPedido día del pedido.
 * @param {number} diasVentana
 * @returns {{ s: number, motivo: string } | null} `null` si falta alguna fecha.
 */
export function puntuarFecha(fechaRef, fechaPedido, diasVentana) {
  const a = diaMs(fechaRef);
  const p = diaMs(fechaPedido);
  if (a == null || p == null) return null;
  const delta = Math.round((a - p) / 86_400_000);
  let s;
  if (delta >= 0 && delta <= 2) s = 1;
  else if (delta > 2) s = diasVentana > 2 ? Math.max(0, 1 - (delta - 2) / (diasVentana - 2)) : 0;
  else s = Math.max(0, 1 + delta / 3);
  let motivo;
  if (delta === 0) motivo = `Pedido del ${ddmm(fechaPedido)}, el mismo día del albarán`;
  else if (delta > 0) motivo = `Pedido del ${ddmm(fechaPedido)}, ${dias(delta)} antes del albarán`;
  else motivo = `Pedido ${dias(-delta)} ${-delta === 1 ? 'posterior' : 'posteriores'} al albarán`;
  return { s, motivo };
}

function sim(x, y, tolerancia) {
  const d = Math.abs(x - y);
  if (d <= tolerancia) return 1;
  const m = Math.max(x, y);
  if (!(m > 0)) return 0;
  return Math.max(0, 1 - (d / m) / 0.5);
}

function pct(leido, ref) {
  if (!(ref > 0)) return '';
  const v = Math.round(((leido - ref) / ref) * 100);
  if (v === 0) return ' (0 %)';
  return ` (${v > 0 ? '+' : '−'}${Math.abs(v)} %)`;
}

/**
 * @param {{ importe: number|null, importeConIva?: boolean }} albaran `importe` es `A`.
 * @param {{ importe: number|null, importePendiente?: number|null }} pedido `P` y `Ppend`.
 * @param {number} toleranciaEur
 * @returns {{ s: number, motivo: string } | null} `null` sin importe leído.
 */
export function puntuarImporte(albaran, pedido, toleranciaEur) {
  const A = numero(albaran?.importe);
  if (A == null) return null;
  const P = numero(pedido?.importe) ?? 0;
  const Ppend = numero(pedido?.importePendiente);
  const opciones = [];
  if (albaran.importeConIva) {
    opciones.push({ ref: P, etiqueta: 'pedidos' });
    for (const iva of IVAS) opciones.push({ ref: P * iva, etiqueta: 'pedidos con IVA' });
  } else {
    opciones.push({ ref: P, etiqueta: 'pedidos' });
    if (Ppend != null) opciones.push({ ref: Ppend, etiqueta: 'pendientes' });
  }
  let mejor = null;
  for (const o of opciones) {
    const s = sim(A, o.ref, toleranciaEur);
    if (!mejor || s > mejor.s + EPS) mejor = { ...o, s };
  }
  const leidos = `${eur(A)} € leídos${albaran.importeConIva ? ' con IVA' : ''}`;
  return {
    s: mejor.s,
    motivo: `${eur(redondear(mejor.ref, 2))} € ${mejor.etiqueta} frente a ${leidos}${pct(A, mejor.ref)}`,
  };
}

/** Líneas leídas que cuentan: con descripción y no precargadas. */
export function lineasLeidasComparables(lineas) {
  return (lineas || []).filter((l) => l?.descripcionLeida && l.precargada !== true);
}

/** Líneas del pedido con algo pendiente; todas si el pedido está servido. */
export function lineasPedidoComparables(pedidoMeta, lineasPedido) {
  const todas = lineasPedido || [];
  if (pedidoMeta?.status === 'Delivered') return todas;
  return todas.filter((l) => (Number(l.orderedQuantity) || 0) - (Number(l.deliveredQuantity) || 0) > 0);
}

/**
 * Emparejamiento voraz uno a uno. Una pareja vale si una equivalencia del
 * proveedor da el mismo `productId` o si `|Tl ∩ Tp| / |Tp| ≥ 0,6`.
 *
 * @param {object[]} lineasLeidas ya filtradas (`lineasLeidasComparables`).
 * @param {object[]} lineasPedido ya filtradas (`lineasPedidoComparables`).
 * @param {Map<string, string>} [equivalencias] descripción normalizada → productId.
 * @returns {{ s: number, m: number, n: number, motivo: string } | null} `null` sin líneas leídas.
 */
export function puntuarProductos(lineasLeidas, lineasPedido, equivalencias = new Map()) {
  const leidas = lineasLeidas || [];
  const pedido = lineasPedido || [];
  if (leidas.length === 0) return null;
  const parejas = [];
  const tokensPedido = pedido.map((p) => tokensDescripcion(p.productName));
  leidas.forEach((l, i) => {
    const prod = (l.codigoProveedor && equivalencias.get(`COD#${String(l.codigoProveedor).trim().toUpperCase()}`))
      || equivalencias.get(normalizarDescripcion(l.descripcionLeida));
    const tl = tokensDescripcion(l.descripcionLeida);
    pedido.forEach((p, j) => {
      if (prod && String(prod) === String(p.productId)) {
        parejas.push({ i, j, score: 2, equivalencia: true });
        return;
      }
      const tp = tokensPedido[j];
      if (tp.size === 0) return;
      let comunes = 0;
      for (const w of tp) if (tl.has(w)) comunes += 1;
      const r = comunes / tp.size;
      if (r >= MIN_COINCIDENCIA_TEXTO - EPS) parejas.push({ i, j, score: r, equivalencia: false });
    });
  });
  parejas.sort((a, b) => b.score - a.score || a.i - b.i || a.j - b.j);
  const usadasL = new Set();
  const usadasP = new Set();
  let m = 0;
  let porEquivalencia = 0;
  for (const p of parejas) {
    if (usadasL.has(p.i) || usadasP.has(p.j)) continue;
    usadasL.add(p.i);
    usadasP.add(p.j);
    m += 1;
    if (p.equivalencia) porEquivalencia += 1;
  }
  const n = pedido.length;
  const s = (2 * m) / (leidas.length + n);
  const extra = porEquivalencia > 0 ? ` (${porEquivalencia} por equivalencia)` : '';
  return { s, m, n, motivo: `${m} de ${n} productos en común${extra}` };
}

/**
 * Datos del albarán que entran en la puntuación.
 * @param {object} meta albarán META.
 * @param {object[]} lineas `LINEA#` del albarán.
 * @param {{ diasVentana: number, toleranciaCuadraEur: number }} [config]
 */
export function contextoAlbaran(meta, lineas, config = CONFIG_POR_DEFECTO) {
  const fechaProveedor = diaIso(meta?.fechaProveedor);
  const fechaRef = fechaProveedor || diaIso(meta?.fechaAlbaran);
  const t = meta?.totalesLeidos || {};
  let importe = numero(t.base);
  let importeConIva = false;
  const leidas = lineasLeidasComparables(lineas);
  if (importe == null) {
    const importes = (lineas || [])
      .filter((l) => l?.precargada !== true)
      .map((l) => numero(l.importeLeido))
      .filter((v) => v != null);
    if (importes.length) importe = redondear(importes.reduce((s, v) => s + v, 0), 2);
  }
  if (importe == null && numero(t.total) != null) {
    importe = numero(t.total);
    importeConIva = true;
  }
  return {
    supplierId: meta?.supplierId || '',
    warehouseId: meta?.warehouseId || '',
    fechaRef,
    sinFechaImpresa: !fechaProveedor,
    importe,
    importeConIva,
    lineasLeidas: meta?.iaUsada === true ? leidas : [],
    iaUsada: meta?.iaUsada === true,
    diasVentana: config.diasVentana,
    toleranciaEur: config.toleranciaCuadraEur,
  };
}

function importePendiente(lineasPedido) {
  let total = 0;
  for (const l of lineasPedido || []) {
    const pend = Math.max(0, (Number(l.orderedQuantity) || 0) - (Number(l.deliveredQuantity) || 0));
    total += pend * (Number(l.price) || 0);
  }
  return redondear(total, 2);
}

/**
 * Candidato con su puntuación. Sin `lineasPedido` (fase 1) no se comparan
 * productos; con ellas (fase 2) también cuenta lo pendiente del importe.
 *
 * @param {ReturnType<typeof contextoAlbaran>} ctx
 * @param {object} pedidoMeta META de `Igp_PedidosProveedorAgora`.
 * @param {object[]} [lineasPedido]
 * @param {Map<string, string>} [equivalencias]
 */
export function puntuarCandidato(ctx, pedidoMeta, lineasPedido, equivalencias) {
  const motivos = ['Mismo proveedor y almacén'];
  const fecha = puntuarFecha(ctx.fechaRef, pedidoMeta.fecha, ctx.diasVentana);
  if (fecha) motivos.push(fecha.motivo);
  if (ctx.sinFechaImpresa) motivos.push('Sin fecha impresa');

  const conLineas = Array.isArray(lineasPedido);
  const importe = puntuarImporte(
    { importe: ctx.importe, importeConIva: ctx.importeConIva },
    { importe: pedidoMeta.importe, importePendiente: conLineas ? importePendiente(lineasPedido) : null },
    ctx.toleranciaEur,
  );
  motivos.push(importe ? importe.motivo : 'Sin importe leído');

  let productos = null;
  if (!ctx.iaUsada || ctx.lineasLeidas.length === 0) {
    motivos.push('Sin líneas leídas: no se comparan productos');
  } else if (conLineas) {
    productos = puntuarProductos(ctx.lineasLeidas, lineasPedidoComparables(pedidoMeta, lineasPedido), equivalencias);
    if (productos) motivos.push(productos.motivo);
  }

  const servidoParcial = pedidoMeta.status === 'PartialDelivery'
    || (conLineas && lineasPedido.some((l) => (Number(l.deliveredQuantity) || 0) > 0));
  if (servidoParcial) motivos.push('Servido parcialmente');

  const componentes = [
    ['fecha', fecha],
    ['productos', productos],
    ['importe', importe],
  ].filter(([, c]) => c);
  const pesos = componentes.reduce((s, [k]) => s + PESOS[k], 0);
  let puntuacion = pesos > 0 ? componentes.reduce((s, [k, c]) => s + PESOS[k] * c.s, 0) / pesos : 0;
  if (pedidoMeta.status === 'Draft') {
    puntuacion *= PENALIZACION_BORRADOR;
    motivos.push('Pedido en borrador');
  }
  if (pedidoMeta.copiadoPor === 'busqueda') motivos.push('Encontrado buscando en Ágora');
  puntuacion = redondear(puntuacion);

  return {
    serie: pedidoMeta.serie,
    numero: Number(pedidoMeta.numero),
    fecha: pedidoMeta.fecha ?? null,
    status: pedidoMeta.status ?? null,
    origen: pedidoMeta.origen ?? null,
    importe: numero(pedidoMeta.importe),
    numLineas: Number(pedidoMeta.numLineas) || 0,
    puntuacion,
    porcentaje: Math.round(puntuacion * 100),
    desglose: {
      fecha: fecha ? redondear(fecha.s) : null,
      productos: productos ? redondear(productos.s) : null,
      importe: importe ? redondear(importe.s) : null,
    },
    motivos,
  };
}

/** Mejor primero; a igualdad, el pedido más reciente. */
export function ordenarCandidatos(candidatos) {
  return [...(candidatos || [])].sort((a, b) => b.puntuacion - a.puntuacion
    || String(b.fecha || '').localeCompare(String(a.fecha || ''))
    || String(a.serie).localeCompare(String(b.serie))
    || a.numero - b.numero);
}

function entreCeroYUno(valor, defecto) {
  const n = Number(valor);
  return Number.isFinite(n) && n >= 0 && n <= 1 ? n : defecto;
}

/**
 * Mejor candidato si supera el umbral (por defecto 0,60, leído de
 * `albaranes_config`) y es el único o queda por encima del segundo al menos
 * el margen (por defecto 0,15). Si solo cuenta la fecha, además debe ser único.
 * @param {object[] | null | undefined} candidatos
 * @param {{ umbralPropuesta?: number, margenPropuesta?: number }} [config]
 * @returns {object | null}
 */
export function elegirPropuesta(candidatos, config) {
  const umbral = entreCeroYUno(config?.umbralPropuesta, UMBRAL_PROPUESTA);
  const margen = entreCeroYUno(config?.margenPropuesta, MARGEN_PROPUESTA);
  const lista = ordenarCandidatos(candidatos);
  const mejor = lista[0];
  if (!mejor || mejor.puntuacion < umbral - EPS) return null;
  const unico = lista.length === 1;
  const soloFecha = mejor.desglose?.productos == null && mejor.desglose?.importe == null;
  if (soloFecha && !unico) return null;
  if (!unico && mejor.puntuacion - lista[1].puntuacion < margen - EPS) return null;
  return mejor;
}

// ─── Comprobación de los datos leídos ───

/** Texto de un duplicado para la comprobación y los avisos. */
export function textoDuplicado(d) {
  if (!d) return '';
  const ref = d.referencia ? `nº ${d.referencia}` : 'este número';
  if (d.en === 'agora') {
    const alb = d.serie || d.numero != null ? ` (${d.serie || ''}-${d.numero ?? ''})` : '';
    const fecha = d.fecha ? ` del ${fechaEs(d.fecha)}` : '';
    return `El albarán ${ref} de este proveedor ya está en Ágora${alb}${fecha}.`;
  }
  const enviado = d.serie && d.numero != null ? ` y enviado como ${d.serie}-${d.numero}` : '';
  return `El albarán ${ref} de este proveedor ya está subido en IGP${enviado}.`;
}

/**
 * Estado de cada dato leído: proveedor, número, fecha, totales y duplicado.
 * @param {object} meta albarán META.
 * @param {{ diasAvisoFecha: number }} [config]
 * @returns {Array<{ clave: string, estado: 'ok'|'aviso'|'error', texto: string }>}
 */
export function comprobacionAlbaran(meta, config = CONFIG_POR_DEFECTO) {
  const out = [];
  const avisos = new Set((Array.isArray(meta?.avisos) ? meta.avisos : []).map((a) => a?.tipo));

  if (!meta?.supplierId) {
    let texto = 'Falta el proveedor: elígelo.';
    if (avisos.has('proveedor_varios')) texto = 'Hay varios proveedores con este CIF: elige el correcto.';
    else if (avisos.has('proveedor_no_encontrado')) texto = 'El CIF leído no es de ningún proveedor de Ágora: elige el proveedor.';
    out.push({ clave: 'proveedor', estado: 'error', texto });
  } else {
    const nombre = meta.proveedorNombre || `Proveedor ${meta.supplierId}`;
    const como = meta.proveedorManual === true ? 'elegido a mano' : (meta.cifLeido ? `por el CIF ${meta.cifLeido}` : 'resuelto');
    out.push({ clave: 'proveedor', estado: 'ok', texto: `${nombre} (${como})` });
  }

  if (meta?.numeroProveedor) {
    out.push({ clave: 'numero', estado: 'ok', texto: `Nº ${meta.numeroProveedor}` });
  } else {
    out.push({ clave: 'numero', estado: 'aviso', texto: 'No se ha leído el número de albarán del proveedor.' });
  }

  const impresa = diaIso(meta?.fechaProveedor);
  const elegida = diaIso(meta?.fechaAlbaran);
  if (!impresa) {
    out.push({ clave: 'fecha', estado: 'aviso', texto: 'No se ha leído la fecha impresa del albarán.' });
  } else {
    const a = diaMs(impresa);
    const b = diaMs(elegida);
    const separacion = a != null && b != null ? Math.abs(Math.round((b - a) / 86_400_000)) : 0;
    if (separacion > config.diasAvisoFecha) {
      out.push({
        clave: 'fecha',
        estado: 'aviso',
        texto: `Fecha impresa ${fechaEs(impresa)}, a ${dias(separacion)} de la fecha del albarán (${fechaEs(elegida)}).`,
      });
    } else {
      out.push({ clave: 'fecha', estado: 'ok', texto: `Fecha impresa ${fechaEs(impresa)}` });
    }
  }

  const t = meta?.totalesLeidos;
  const hayTotales = t && (t.base != null || t.iva != null || t.total != null);
  if (!hayTotales) {
    out.push({ clave: 'totales', estado: 'aviso', texto: 'No se han leído los totales del albarán.' });
  } else {
    const partes = [];
    if (t.base != null) partes.push(`base ${eur(t.base)} €`);
    if (t.iva != null) partes.push(`IVA ${eur(t.iva)} €`);
    if (t.total != null) partes.push(`total ${eur(t.total)} €`);
    const texto = partes.join(', ');
    if (avisos.has('totales_no_cuadran')) {
      out.push({ clave: 'totales', estado: 'aviso', texto: `Los totales leídos no cuadran: ${texto}.` });
    } else {
      out.push({ clave: 'totales', estado: 'ok', texto: texto.charAt(0).toUpperCase() + texto.slice(1) });
    }
  }

  if (meta?.duplicado) {
    out.push({ clave: 'duplicado', estado: 'error', texto: textoDuplicado(meta.duplicado) });
  } else if (!meta?.numeroProveedor || (!meta?.supplierId && !meta?.cifLeido)) {
    out.push({ clave: 'duplicado', estado: 'aviso', texto: 'Sin proveedor y número no se puede comprobar si está repetido.' });
  } else if (!meta?.duplicadoComprobadoEn) {
    out.push({ clave: 'duplicado', estado: 'aviso', texto: 'Aún no se ha comprobado si está repetido.' });
  } else {
    out.push({ clave: 'duplicado', estado: 'ok', texto: 'No hay otro albarán con este número.' });
  }
  return out;
}
