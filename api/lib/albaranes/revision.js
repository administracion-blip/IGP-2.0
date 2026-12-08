/**
 * Revisión del albarán frente al pedido (checkpoint E).
 *
 * El servidor recalcula en unidad base y es la fuente de la verdad. No escribe
 * en Ágora ni ítems `PRECIO#` (eso es el F). La comparación pura está en
 * `calcularRevision`; el guardado, en `aplicarRevision`.
 *
 * Sin `productId` la línea es `no_pedido` y bloqueada aunque no haya pedido:
 * no se puede confirmar. «Sin pedido no se marca `no_pedido`» vale para un
 * producto identificado: sin pedido esa línea queda `ninguna`.
 */

import { tables } from '../db.js';
import { diaIso } from '../clavesIndice.js';
import { batchGetTodos } from '../dynamo/lotes.js';
import { queryUltimaCompraPorProductos } from '../dynamo/comprasProveedor.js';
import { leerConfigAlbaranes } from './config.js';
import { proponerLineas } from './cruce.js';
import { comprobarDuplicado } from './duplicados.js';
import { equivalenciasParaLineas } from './equivalencias.js';
import {
  clavesAlbaranMeta,
  codigoProveedor,
  normalizarDescripcion,
  normalizeProductId,
  normalizeSupplierId,
  normDocProveedor,
  pkAlbaran,
  skLineaAlbaran,
} from './keys.js';
import { getPedido } from './pedidosCopia.js';
import { getLineas, guardarRevision } from './store.js';

export const ESTADOS_REVISION = Object.freeze([
  'para_revisar',
  'con_diferencias',
  'sin_pedido',
  'listo_confirmar',
]);

export const MENSAJE_REVISION = 'El albarán ha cambiado mientras lo editabas: recárgalo';

const MAX_LINEAS = 999;
const EPS_CANTIDAD = 0.001;
const EPS_PCT = 1e-6;
const PK_PRODUCTO = 'GLOBAL';

const TEXTO_TOTAL = 'Posible lectura errónea';

function error(status, mensaje) {
  return Object.assign(new Error(mensaje), { status });
}

function texto(v) {
  return v == null ? '' : String(v).trim();
}

function nulo(v) {
  return v === undefined || v === '' ? null : v;
}

function red(n, dec) {
  const f = 10 ** dec;
  return Math.round((n + Number.EPSILON) * f) / f;
}

function numEs(n) {
  if (!Number.isFinite(n)) return '';
  return String(red(n, 3)).replace('.', ',');
}

function euros(n) {
  if (!Number.isFinite(n)) return '';
  return red(n, 2).toFixed(2).replace('.', ',');
}

function finito(v) {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : NaN;
}

/** `YYYY-MM-DD` real, o ''. */
function fechaValida(v) {
  const s = texto(v);
  return diaIso(s) === s ? s : '';
}

function diasEntre(a, b) {
  const [y1, m1, d1] = a.split('-').map(Number);
  const [y2, m2, d2] = b.split('-').map(Number);
  const ms = Date.UTC(y1, m1 - 1, d1) - Date.UTC(y2, m2 - 1, d2);
  return Math.round(Math.abs(ms) / 86_400_000);
}

function variacion(nuevo, ref) {
  if (!Number.isFinite(nuevo) || !Number.isFinite(ref) || ref === 0) return null;
  return ((nuevo - ref) / ref) * 100;
}

function seSale(pct, tol) {
  return pct != null && Math.abs(pct) > tol + EPS_PCT;
}

/** % de más a partir del cual se avisa. El peso usa `IsSoldByWeight`; si no, la de unidad. */
function margenExceso(config, producto) {
  const tabla = config?.toleranciaExcesoPct;
  const clave = producto?.IsSoldByWeight === true ? 'peso' : 'unidad';
  const n = Number(tabla?.[clave]);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** Por encima de lo pendiente más el margen. El margen 0 avisa de cualquier exceso. */
function esEntregaDeMas(suma, pedidoBase, tolPct) {
  if (suma == null || pedidoBase == null) return false;
  const margen = pedidoBase > 0 ? pedidoBase * (tolPct / 100) : 0;
  return suma > pedidoBase + margen + EPS_CANTIDAD;
}

function enteroIndice(v) {
  if (v == null || v === '') return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0 || n > MAX_LINEAS) return NaN;
  return n;
}

function formatosDe(producto) {
  const lista = producto?.formatos || producto?.Formatos;
  return Array.isArray(lista) ? lista : [];
}

function nombreProducto(producto) {
  return texto(producto?.nombre ?? producto?.Name ?? producto?.productName);
}

function formatosDeclarados(producto) {
  const lista = producto?.formatos || producto?.Formatos;
  return Array.isArray(lista) ? lista : [];
}

/**
 * Formato con ratio. Si el maestro no trae ningún formato, la unidad del
 * pedido vale como base (ratio 1): no es una conversión inventada. Si el
 * maestro trae el formato pero sin ratio, sigue siendo inexistente.
 */
function formatoEfectivo(producto, purchaseUnitId, nombreRespaldo) {
  const hallado = formatoConRatio(producto, purchaseUnitId);
  if (hallado) return hallado;
  if (!producto || formatosDeclarados(producto).length > 0) return null;
  const id = texto(purchaseUnitId);
  if (!id) return null;
  return { id, nombre: texto(nombreRespaldo) || id, ratio: 1 };
}

/** Formato con ratio > 0 de esa unidad, o `null`. */
export function formatoConRatio(producto, purchaseUnitId) {
  const id = texto(purchaseUnitId);
  if (!id || !producto) return null;
  const f = formatosDe(producto).find((x) => texto(x?.id ?? x?.Id) === id);
  if (!f) return null;
  const ratio = Number(f.ratio ?? f.Ratio);
  if (!Number.isFinite(ratio) || ratio <= 0) return null;
  return { id, nombre: texto(f.nombre ?? f.Name ?? f.name) || id, ratio };
}

function productoDe(mapa, productId) {
  const id = texto(productId);
  if (!id || !mapa) return null;
  if (mapa instanceof Map) return mapa.get(id) || null;
  return mapa[id] || null;
}

function normPedido(lineas) {
  return (lineas || [])
    .map((l) => ({
      lineIndex: Number(l.lineIndex ?? l.Index),
      productId: texto(l.productId),
      productName: texto(l.productName),
      purchaseUnitId: texto(l.purchaseUnitId),
      purchaseUnitName: texto(l.purchaseUnitName),
      orderedQuantity: Number(l.orderedQuantity) || 0,
      deliveredQuantity: Number(l.deliveredQuantity) || 0,
      price: finito(l.price),
      vatId: finito(l.vatId),
      vatRate: finito(l.vatRate),
      surchargeRate: finito(l.surchargeRate),
    }))
    .filter((l) => Number.isInteger(l.lineIndex) && l.lineIndex >= 0 && l.lineIndex <= MAX_LINEAS)
    .sort((a, b) => a.lineIndex - b.lineIndex);
}

function pendienteDe(p) {
  return Math.max(0, p.orderedQuantity - p.deliveredQuantity);
}

function fallo(status, message) {
  return { error: { status, message } };
}

/**
 * Compara las líneas con el pedido y calcula estado, faltas y avisos. No lee
 * ni escribe. `estricto: false` (el GET) no rechaza datos ya guardados.
 *
 * @returns {{ error: { status: number, message: string } | null, lineas: object[], persistir: object[], faltas: object[], faltasGuardadas: object[], estado: string, avisos: object[], comparacion: object }}
 */
export function calcularRevision(input) {
  const estricto = input.estricto !== false;
  const config = input.config || {};
  const tolPct = Number(config.toleranciaLevePct) > 0 ? Number(config.toleranciaLevePct) : 1;
  const tolEur = Number(config.toleranciaCuadraEur) > 0 ? Number(config.toleranciaCuadraEur) : 5;
  const diasAviso = Number(config.diasAvisoFecha) >= 1 ? Math.floor(Number(config.diasAvisoFecha)) : 7;
  const pedidoNoEncontrado = input.hayPedido === true && input.sinPedido !== true && input.pedidoNoEncontrado === true;
  const enlazar = input.hayPedido === true && input.sinPedido !== true && !pedidoNoEncontrado;
  const pedido = normPedido(enlazar ? input.pedidoLineas : []);
  const porIndice = new Map(pedido.map((p) => [p.lineIndex, p]));
  const respetarManual = input.respetarManual === true;
  const previas = Array.isArray(input.previas) ? input.previas : [];

  const crudas = Array.isArray(input.lineas) ? input.lineas : null;
  if (!crudas) return fallo(400, 'Las líneas no son válidas');
  if (crudas.length > MAX_LINEAS) return fallo(400, 'Hay demasiadas líneas');

  const lineas = [];
  for (const cruda of crudas) {
    if (!cruda || typeof cruda !== 'object' || Array.isArray(cruda)) {
      if (estricto) return fallo(400, 'La línea no es válida');
      continue;
    }
    const cantidad = finito(cruda.cantidad);
    const precio = finito(cruda.precio);
    if (estricto && (cantidad == null || Number.isNaN(cantidad) || cantidad < 0)) {
      return fallo(400, 'La cantidad no es válida');
    }
    if (estricto && (precio == null || Number.isNaN(precio) || precio < 0)) {
      return fallo(400, 'El precio no es válido');
    }
    let descuento = cruda.descuentoPct == null || cruda.descuentoPct === '' ? 0 : finito(cruda.descuentoPct);
    if (Number.isNaN(descuento) || descuento < 0 || descuento > 100) {
      if (estricto) return fallo(400, 'El descuento no es válido');
      descuento = 0;
    }
    let pedidoLineIndex = enteroIndice(cruda.pedidoLineIndex);
    if (Number.isNaN(pedidoLineIndex)) {
      if (estricto) return fallo(400, 'La línea del pedido no es válida');
      pedidoLineIndex = null;
    }
    let decision = cruda.decisionFalta == null || cruda.decisionFalta === '' ? null : texto(cruda.decisionFalta);
    if (decision && decision !== 'servida' && decision !== 'pendiente') {
      if (estricto) return fallo(400, 'La decisión de la falta no es válida');
      decision = null;
    }
    const leidos = ['cantidadLeida', 'precioLeido', 'importeLeido', 'precioNetoLeido', 'ivaPctLeido', 'descuentoPctLeido'];
    const lectura = {};
    for (const k of leidos) {
      if (cruda[k] == null || cruda[k] === '') continue;
      const n = finito(cruda[k]);
      if (Number.isNaN(n)) {
        if (estricto) return fallo(400, 'La línea no es válida');
        continue;
      }
      lectura[k] = n;
    }
    lineas.push({
      descripcionLeida: texto(cruda.descripcionLeida).slice(0, 500),
      ...lectura,
      productId: normalizeProductId(cruda.productId),
      purchaseUnitId: texto(cruda.purchaseUnitId),
      cantidad: cantidad == null || Number.isNaN(cantidad) || cantidad < 0 ? 0 : cantidad,
      precio: precio == null || Number.isNaN(precio) || precio < 0 ? 0 : precio,
      descuentoPct: descuento,
      pedidoLineIndex,
      decisionPedida: decision,
      codigoProveedor: texto(cruda.codigoProveedor).replace(/\s+/g, '').toUpperCase().slice(0, 40),
      unidadLeida: texto(cruda.unidadLeida).toUpperCase().slice(0, 20),
      precargada: cruda.precargada === true,
      revisada: cruda.revisada === true,
      lecturaErronea: cruda.lecturaErronea === true,
      equivalenciaAplicada: cruda.equivalenciaAplicada === true,
      manual: cruda.manual === true,
    });
  }

  if (enlazar) {
    aplicarEquivalencias(lineas, input.equivalencias);
    proponerLineas(lineas, pedido, input.formatos);
  }

  const usados = new Set();
  if (pedidoNoEncontrado && estricto && lineas.some((l) => l.pedidoLineIndex != null)) {
    return fallo(400, 'No se encuentra el pedido vinculado');
  }
  for (const l of lineas) {
    if (l.pedidoLineIndex == null) continue;
    if (!input.hayPedido || input.sinPedido === true) {
      if (estricto) return fallo(400, 'No hay pedido al que enlazar la línea');
      l.pedidoLineIndex = null;
      continue;
    }
    if (pedidoNoEncontrado) {
      l.pedidoLineIndex = null;
      continue;
    }
    const ped = porIndice.get(l.pedidoLineIndex);
    if (!ped) {
      if (estricto) return fallo(400, 'La línea del pedido no existe');
      l.pedidoLineIndex = null;
      continue;
    }
    if (l.productId !== ped.productId) {
      if (estricto) return fallo(400, 'El producto no es el de esa línea del pedido');
      l.pedidoLineIndex = null;
      continue;
    }
    if (usados.has(ped.lineIndex)) {
      if (l.productId === ped.productId) {
        l.pedido = ped;
        continue;
      }
      if (estricto) return fallo(400, 'Esa línea del pedido ya está en otra línea');
      l.pedidoLineIndex = null;
      continue;
    }
    usados.add(ped.lineIndex);
    l.pedido = ped;
  }

  const mismo = (l, p) => l.productId && p.productId === l.productId;
  const libre = (pred) => pedido.find((p) => !usados.has(p.lineIndex) && pred(p));
  const sinIndice = lineas.filter((l) => l.pedidoLineIndex == null && l.productId);
  const pases = [
    (l, p) => mismo(l, p) && p.purchaseUnitId === l.purchaseUnitId && pendienteDe(p) > 0,
    (l, p) => mismo(l, p) && pendienteDe(p) > 0,
    (l, p) => mismo(l, p) && p.purchaseUnitId === l.purchaseUnitId,
    (l, p) => mismo(l, p),
  ];
  if (enlazar) {
    for (const pasa of pases) {
      for (const l of sinIndice) {
        if (l.pedido) continue;
        const ped = libre((p) => pasa(l, p));
        if (!ped) continue;
        usados.add(ped.lineIndex);
        l.pedido = ped;
        l.pedidoLineIndex = ped.lineIndex;
      }
    }
    for (const l of sinIndice) {
      if (l.pedido || !l.productId) continue;
      const ped = pedido.find((p) => p.productId === l.productId && pendienteDe(p) > 0)
        || pedido.find((p) => p.productId === l.productId);
      if (!ped) continue;
      usados.add(ped.lineIndex);
      l.pedido = ped;
      l.pedidoLineIndex = ped.lineIndex;
    }
  }

  const faltasEntrada = Array.isArray(input.faltas) ? input.faltas : [];
  if (estricto && faltasEntrada.length && (!input.hayPedido || input.sinPedido === true)) {
    return fallo(400, 'No hay pedido');
  }
  const faltasPorIndice = new Map();
  if (!pedidoNoEncontrado && input.hayPedido && input.sinPedido !== true) {
    for (const f of faltasEntrada) {
      if (!f || typeof f !== 'object') {
        if (estricto) return fallo(400, 'La falta no es válida');
        continue;
      }
      const idx = enteroIndice(f.pedidoLineIndex);
      if (Number.isNaN(idx) || idx == null) {
        if (estricto) return fallo(400, 'La falta no corresponde a una línea del pedido');
        continue;
      }
      if (!porIndice.has(idx)) {
        if (estricto) return fallo(400, 'La falta no corresponde a una línea del pedido');
        continue;
      }
      if (faltasPorIndice.has(idx)) {
        if (estricto) return fallo(400, 'La falta está repetida');
        continue;
      }
      let decision = f.decisionFalta == null || f.decisionFalta === '' ? 'pendiente' : texto(f.decisionFalta);
      if (decision !== 'servida' && decision !== 'pendiente') {
        if (estricto) return fallo(400, 'La decisión de la falta no es válida');
        decision = 'pendiente';
      }
      if (f.sustituye != null && typeof f.sustituye !== 'boolean') {
        if (estricto) return fallo(400, 'La falta no es válida');
        continue;
      }
      faltasPorIndice.set(idx, { decisionFalta: decision, sustituye: f.sustituye === true });
    }
  }

  const vistas = [];
  const persistir = [];
  const cubre = new Set();
  const sumaPorIndice = new Map();
  for (const l of lineas) {
    if (!l.pedido) continue;
    const formato = formatoEfectivo(productoDe(input.formatos, l.productId), l.purchaseUnitId, l.pedido?.purchaseUnitName);
    if (!formato) continue;
    const base = red(l.cantidad * formato.ratio, 6);
    sumaPorIndice.set(l.pedido.lineIndex, red((sumaPorIndice.get(l.pedido.lineIndex) || 0) + base, 6));
  }
  let algunaBloqueada = false;
  for (const l of lineas) {
    const producto = productoDe(input.formatos, l.productId);
    const formato = formatoEfectivo(producto, l.purchaseUnitId, l.pedido?.purchaseUnitName);
    const ratioOk = Boolean(formato);
    const formatoInexistente = (Boolean(l.productId) || Boolean(l.purchaseUnitId)) && !ratioOk;
    const pedidoFmt = l.pedido ? formatoEfectivo(producto, l.pedido.purchaseUnitId, l.pedido.purchaseUnitName) : null;
    const pedidoSinRatio = Boolean(l.pedido) && !pedidoFmt;
    const ratio = formato?.ratio ?? null;
    const cantidadBase = ratio ? red(l.cantidad * ratio, 6) : null;
    const precioBase = ratio ? red(l.precio / ratio, 6) : null;
    let pedidoCantidadBase = null;
    let pedidoPrecioBase = null;
    if (l.pedido && pedidoFmt) {
      pedidoCantidadBase = red(pendienteDe(l.pedido) * pedidoFmt.ratio, 6);
      if (Number.isFinite(l.pedido.price)) pedidoPrecioBase = red(l.pedido.price / pedidoFmt.ratio, 6);
    }
    const cls = clasificar({
      productId: l.productId,
      purchaseUnitId: l.purchaseUnitId,
      pedido: l.pedido,
      cantidadBase,
      precioBase,
      sumaBase: l.pedido ? (sumaPorIndice.get(l.pedido.lineIndex) ?? null) : null,
      pedidoCantidadBase,
      pedidoPrecioBase,
      formatoInexistente,
      pedidoSinRatio,
    }, enlazar || pedidoNoEncontrado, tolPct, margenExceso(config, producto));

    // Aceptar una línea bloqueada no se guarda: el cliente revierte el icono.
    if (estricto && l.revisada === true && cls.bloqueada) {
      return fallo(400, textoLinea({
        bloqueada: true,
        diferencia: cls.diferencia,
        productId: l.productId,
        unidadSinFormato: l.unidadSinFormato === true,
      }));
    }

    const cubreEsta = cls.diferencia === 'exceso'
      ? l.revisada === true
      : lineaConfirmada(l, cantidadBase, pedidoCantidadBase);
    if (l.pedido && pendienteDe(l.pedido) > 0 && cubreEsta) {
      cubre.add(l.pedido.lineIndex);
    }
    const suma = l.pedido ? (sumaPorIndice.get(l.pedido.lineIndex) ?? null) : null;
    const corta = suma != null && pedidoCantidadBase != null && suma < pedidoCantidadBase - EPS_CANTIDAD;
    const decisionFalta = corta ? (l.decisionPedida || 'pendiente') : null;
    const equivalenciaAplicada = l.equivalenciaAplicada || equivalenciaPrevia(l, previas);
    const manual = respetarManual ? l.manual : true;
    const productName = nombreProducto(producto) || l.pedido?.productName || '';
    const purchaseUnitName = formato?.nombre || '';
    const deltaCantidadBase = suma != null && pedidoCantidadBase != null
      ? red(suma - pedidoCantidadBase, 6)
      : null;
    const deltaPrecioPctRaw = variacion(precioBase, pedidoPrecioBase);
    const deltaPrecioPct = deltaPrecioPctRaw == null ? null : red(deltaPrecioPctRaw, 2);
    const pedirEquivalencia = Boolean(normalizarDescripcion(l.descripcionLeida)) && Boolean(l.productId) && ratioOk && !equivalenciaAplicada;

    if (cls.bloqueada) algunaBloqueada = true;
    const vista = {
      descripcionLeida: l.descripcionLeida,
      cantidadLeida: l.cantidadLeida ?? null,
      precioLeido: l.precioLeido ?? null,
      importeLeido: l.importeLeido ?? null,
      precioNetoLeido: l.precioNetoLeido ?? null,
      ivaPctLeido: l.ivaPctLeido ?? null,
      descuentoPctLeido: l.descuentoPctLeido ?? null,
      codigoProveedor: nulo(l.codigoProveedor),
      unidadLeida: nulo(l.unidadLeida),
      lecturaErronea: l.lecturaErronea === true,
      motivoPropuesta: nulo(l.motivoPropuesta),
      cantidad: l.cantidad,
      precio: l.precio,
      productId: nulo(l.productId),
      productName: nulo(productName),
      purchaseUnitId: nulo(l.purchaseUnitId),
      purchaseUnitName: nulo(purchaseUnitName),
      pedidoLineIndex: l.pedidoLineIndex ?? null,
      precargada: l.precargada,
      revisada: l.revisada === true,
      ratioBase: ratio,
      cantidadBase,
      precioBase,
      descuentoPct: l.descuentoPct,
      pedidoCantidadBase,
      pedidoPrecioBase,
      pedidoUnidadNombre: nulo(l.pedido?.purchaseUnitName),
      diferencia: cls.diferencia,
      bloqueada: cls.bloqueada,
      manual,
      decisionFalta,
      equivalenciaAplicada,
      pedirEquivalencia,
      comparacion: {
        deltaCantidadBase,
        deltaPrecioPct,
        texto: textoLinea({
          ...cls,
          productId: l.productId,
          cantidadBase,
          precioBase,
          pedidoCantidadBase,
          pedidoPrecioBase,
          delta: deltaCantidadBase,
          deltaPct: deltaPrecioPct,
          pedidoLineIndex: l.pedidoLineIndex,
          unidadSinFormato: l.unidadSinFormato === true,
          unidadNombre: purchaseUnitName || l.pedido?.purchaseUnitName || '',
        }),
      },
    };
    vistas.push({ ...vista, indice: vistas.length });
    persistir.push(camposLinea(l, {
      productName,
      purchaseUnitName,
      ratio,
      cantidadBase,
      precioBase,
      pedidoCantidadBase,
      pedidoPrecioBase,
      pedidoUnidadNombre: l.pedido?.purchaseUnitName || '',
      diferencia: cls.diferencia,
      bloqueada: cls.bloqueada,
      manual,
      decisionFalta,
      equivalenciaAplicada,
      vatId: numeroONull(l.pedido?.vatId),
      vatRate: numeroONull(l.pedido?.vatRate),
      surchargeRate: numeroONull(l.pedido?.surchargeRate),
    }));
  }

  const faltasGuardadas = [];
  const faltas = [];
  if (enlazar) {
    for (const p of pedido) {
      if (pendienteDe(p) <= 0) continue;
      if (usados.has(p.lineIndex)) continue;
      const pedida = faltasPorIndice.get(p.lineIndex);
      const decisionFalta = pedida?.decisionFalta || 'pendiente';
      const sustituye = pedida?.sustituye === true;
      const producto = productoDe(input.formatos, p.productId);
      const fmt = formatoConRatio(producto, p.purchaseUnitId);
      const pedidaBase = fmt ? red(pendienteDe(p) * fmt.ratio, 6) : null;
      faltasGuardadas.push({ pedidoLineIndex: p.lineIndex, decisionFalta, sustituye });
      faltas.push({
        pedidoLineIndex: p.lineIndex,
        decisionFalta,
        sustituye,
        diferencia: sustituye ? 'sustituye' : 'cantidad',
        productId: nulo(p.productId),
        productName: nulo(p.productName || nombreProducto(producto)),
        cantidadBasePedida: pedidaBase,
        cantidadBaseServida: 0,
      });
    }
  }

  const supplierId = texto(input.supplierId);
  const numero = texto(input.numeroProveedor);
  const pendientesPedido = enlazar ? pedido.filter((p) => pendienteDe(p) > 0) : [];
  const sinConfirmar = pendientesPedido.filter((p) => !cubre.has(p.lineIndex)
    && !faltasGuardadas.some((f) => f.pedidoLineIndex === p.lineIndex));
  const cubiertas = !pedidoNoEncontrado && sinConfirmar.length === 0;
  const puedeListo = !algunaBloqueada && Boolean(supplierId) && Boolean(numero) && cubiertas;
  const diferenciaMala = vistas.some((l) => l.diferencia !== 'ninguna' && l.diferencia !== 'formato');
  const faltaMala = faltas.some((f) => f.diferencia === 'cantidad' || f.diferencia === 'sustituye');
  let estado;
  if (puedeListo) estado = 'listo_confirmar';
  else if (diferenciaMala || faltaMala || algunaBloqueada) estado = 'con_diferencias';
  else if (input.sinPedido === true || input.hayPedido !== true) estado = 'sin_pedido';
  else estado = 'para_revisar';

  const motivosNoListo = [];
  if (algunaBloqueada) motivosNoListo.push('Hay una línea bloqueada');
  if (!supplierId) motivosNoListo.push('Falta el proveedor');
  if (!numero) motivosNoListo.push('Falta el número del albarán');
  if (pedidoNoEncontrado) motivosNoListo.push('No se encuentra el pedido vinculado');
  else if (sinConfirmar.length) {
    const soloPrecarga = sinConfirmar.every((p) => usados.has(p.lineIndex));
    motivosNoListo.push(soloPrecarga
      ? 'Confirma la cantidad recibida de las líneas del pedido'
      : 'Queda alguna línea del pedido sin cubrir');
  }

  const avisosPrecio = avisosDePrecio(vistas, input, tolPct);
  const avisoTotal = avisoDeTotal(vistas, input.totalesLeidos, tolEur);
  const avisoFecha = avisoDeFecha(input.fechaAlbaran, input.fechaProveedor, diasAviso);
  const previos = (Array.isArray(input.avisos) ? input.avisos : []).filter((a) => a?.tipo !== 'entrega_de_mas');
  const avisos = avisosConFecha(previos, avisoFecha);
  for (const v of vistas) {
    if (v.diferencia !== 'exceso') continue;
    const nombre = v.productName || 'Sin producto';
    const detalle = v.comparacion?.texto || 'Llega de más';
    avisos.push({ tipo: 'entrega_de_mas', nivel: 'ambar', texto: `${nombre}: ${detalle}` });
  }

  return {
    error: null,
    lineas: vistas,
    persistir,
    faltas,
    faltasGuardadas,
    estado,
    avisos,
    comparacion: { avisosPrecio, avisoTotal, avisoFecha, puedeListo, motivosNoListo },
  };
}

/**
 * Una línea cargada del pedido no cubre hasta que el usuario indica otra
 * cantidad o la marca como revisada. Una propuesta de cruce tampoco cubre
 * hasta que se acepta (`revisada`).
 */
function lineaConfirmada(l, cantidadBase, pedidoCantidadBase) {
  if (l.revisada === true) return true;
  if (l.precargada !== true) return false;
  if (!l.pedido) return false;
  if (l.purchaseUnitId && l.purchaseUnitId === l.pedido.purchaseUnitId) {
    return Math.abs(Number(l.cantidad) - pendienteDe(l.pedido)) > EPS_CANTIDAD;
  }
  if (cantidadBase != null && pedidoCantidadBase != null) {
    return Math.abs(cantidadBase - pedidoCantidadBase) > EPS_CANTIDAD;
  }
  return false;
}

function aplicarEquivalencias(lineas, lista) {
  const porCodigo = new Map();
  const porDesc = new Map();
  for (const e of lista || []) {
    if (!e?.productId) continue;
    const cod = codigoProveedor(e.codigo || e.codigoProveedor);
    if (cod && !porCodigo.has(cod)) porCodigo.set(cod, e);
    const desc = normalizarDescripcion(e.descripcion);
    if (desc && !porDesc.has(desc)) porDesc.set(desc, e);
  }
  for (const l of lineas) {
    if (l.productId) continue;
    const eq = (l.codigoProveedor && porCodigo.get(codigoProveedor(l.codigoProveedor)))
      || porDesc.get(normalizarDescripcion(l.descripcionLeida));
    if (!eq) continue;
    l.productId = normalizeProductId(eq.productId) || texto(eq.productId);
    if (eq.purchaseUnitId) l.purchaseUnitId = texto(eq.purchaseUnitId);
    l.equivalenciaAplicada = true;
  }
}

function clasificar(l, hayPedido, tolPct, tolExceso = 0) {
  if (l.formatoInexistente || l.pedidoSinRatio) return { diferencia: 'formato_inexistente', bloqueada: true };
  if (!l.productId) return { diferencia: 'no_pedido', bloqueada: true };
  if (!hayPedido) return { diferencia: 'ninguna', bloqueada: false };
  if (!l.pedido) return { diferencia: 'no_pedido', bloqueada: false };
  const suma = l.sumaBase != null ? l.sumaBase : l.cantidadBase;
  const qtyDistinta = suma != null && l.pedidoCantidadBase != null && Math.abs(suma - l.pedidoCantidadBase) > EPS_CANTIDAD;
  const deMenos = suma != null && l.pedidoCantidadBase != null && suma < l.pedidoCantidadBase - EPS_CANTIDAD;
  const exceso = l.purchaseUnitId === l.pedido.purchaseUnitId && esEntregaDeMas(suma, l.pedidoCantidadBase, tolExceso);
  const precioDistinto = seSale(variacion(l.precioBase, l.pedidoPrecioBase), tolPct);
  if (exceso) return { diferencia: 'exceso', bloqueada: false };
  if (l.purchaseUnitId !== l.pedido.purchaseUnitId) {
    if (l.cantidadBase == null || l.pedidoCantidadBase == null || qtyDistinta) return { diferencia: 'formato', bloqueada: false };
    if (precioDistinto) return { diferencia: 'precio', bloqueada: false };
    return { diferencia: 'ninguna', bloqueada: false };
  }
  if (deMenos) return { diferencia: 'cantidad', bloqueada: false };
  if (precioDistinto) return { diferencia: 'precio', bloqueada: false };
  return { diferencia: 'ninguna', bloqueada: false };
}

function textoLinea(l) {
  if (l.bloqueada && l.diferencia === 'formato_inexistente') {
    return l.unidadSinFormato ? 'El formato no existe en Ágora' : 'El formato no existe o no tiene ratio';
  }
  if (!l.productId) return 'Falta el producto';
  if (l.diferencia === 'no_pedido') return 'No está en el pedido';
  if (l.diferencia === 'formato' && l.cantidadBase != null && l.pedidoCantidadBase != null) {
    return `${numEs(l.cantidadBase)} a ${euros(l.precioBase)} € frente a ${numEs(l.pedidoCantidadBase)} a ${euros(l.pedidoPrecioBase)} € del pedido`;
  }
  if (l.diferencia === 'exceso' && l.pedidoCantidadBase != null && l.delta != null) {
    const unidad = l.unidadNombre ? ` ${l.unidadNombre}` : '';
    return `Llega de más: ${numEs(l.pedidoCantidadBase + l.delta)}${unidad} frente a ${numEs(l.pedidoCantidadBase)} pendiente`;
  }
  if (l.diferencia === 'cantidad' && l.delta != null) {
    return l.delta < 0 ? `Faltan ${numEs(-l.delta)} en unidad base` : `Sobran ${numEs(l.delta)} en unidad base`;
  }
  if (l.diferencia === 'precio' && l.deltaPct != null) {
    const signo = l.deltaPct > 0 ? '+' : '';
    return `${euros(l.precioBase)} € frente a ${euros(l.pedidoPrecioBase)} € del pedido (${signo}${numEs(l.deltaPct)} %)`;
  }
  if (l.pedidoLineIndex != null) return 'Coincide con el pedido';
  return 'Sin pedido';
}

function equivalenciaPrevia(l, previas) {
  const desc = normalizarDescripcion(l.descripcionLeida);
  if (!desc || !l.productId || !l.purchaseUnitId) return false;
  return previas.some((p) => p?.equivalenciaAplicada === true
    && normalizarDescripcion(p.descripcionLeida) === desc
    && normalizeProductId(p.productId) === l.productId
    && texto(p.purchaseUnitId) === l.purchaseUnitId);
}

function numeroONull(v) {
  return Number.isFinite(v) ? v : null;
}

function poner(item, clave, valor) {
  if (valor == null || valor === '') return;
  item[clave] = valor;
}

function camposLinea(l, c) {
  const item = {
    cantidad: l.cantidad,
    precio: l.precio,
    descuentoPct: l.descuentoPct,
    diferencia: c.diferencia,
    bloqueada: c.bloqueada,
    manual: c.manual,
  };
  poner(item, 'descripcionLeida', l.descripcionLeida);
  if (l.cantidadLeida != null) item.cantidadLeida = l.cantidadLeida;
  if (l.precioLeido != null) item.precioLeido = l.precioLeido;
  if (l.importeLeido != null) item.importeLeido = l.importeLeido;
  if (l.precioNetoLeido != null) item.precioNetoLeido = l.precioNetoLeido;
  if (l.ivaPctLeido != null) item.ivaPctLeido = l.ivaPctLeido;
  if (l.descuentoPctLeido != null) item.descuentoPctLeido = l.descuentoPctLeido;
  poner(item, 'codigoProveedor', l.codigoProveedor);
  poner(item, 'unidadLeida', l.unidadLeida);
  if (l.lecturaErronea) item.lecturaErronea = true;
  poner(item, 'productId', l.productId);
  poner(item, 'productName', c.productName);
  poner(item, 'purchaseUnitId', l.purchaseUnitId);
  poner(item, 'purchaseUnitName', c.purchaseUnitName);
  if (l.precargada) item.precargada = true;
  if (l.revisada) item.revisada = true;
  if (c.ratio != null) item.ratioBase = c.ratio;
  if (c.cantidadBase != null) item.cantidadBase = c.cantidadBase;
  if (c.precioBase != null) item.precioBase = c.precioBase;
  if (l.pedidoLineIndex != null) item.pedidoLineIndex = l.pedidoLineIndex;
  if (c.pedidoCantidadBase != null) item.pedidoCantidadBase = c.pedidoCantidadBase;
  if (c.pedidoPrecioBase != null) item.pedidoPrecioBase = c.pedidoPrecioBase;
  poner(item, 'pedidoUnidadNombre', c.pedidoUnidadNombre);
  if (c.vatId != null) item.vatId = c.vatId;
  if (c.vatRate != null) item.vatRate = c.vatRate;
  if (c.surchargeRate != null) item.surchargeRate = c.surchargeRate;
  if (c.decisionFalta) item.decisionFalta = c.decisionFalta;
  if (c.equivalenciaAplicada) item.equivalenciaAplicada = true;
  return item;
}

function refPrecio(linea, input) {
  if (linea.pedidoPrecioBase != null) {
    return { ref: linea.pedidoPrecioBase, referencia: 'pedido' };
  }
  const ultima = ultimaDe(input.ultimas, linea.productId);
  if (!ultima || !Number.isFinite(ultima.Price)) return null;
  const producto = productoDe(input.formatos, linea.productId);
  const fmt = formatoConRatio(producto, ultima.PurchaseUnitId);
  if (!fmt) return null;
  return { ref: red(ultima.Price / fmt.ratio, 6), referencia: 'ultima_compra' };
}

function ultimaDe(ultimas, productId) {
  if (!ultimas || !productId) return null;
  if (ultimas instanceof Map) return ultimas.get(productId) || null;
  return ultimas[productId] || null;
}

function avisosDePrecio(lineas, input, tolPct) {
  const porProducto = new Map();
  for (const l of lineas) {
    if (!l.productId || l.precioBase == null) continue;
    const base = refPrecio(l, input);
    if (!base) continue;
    const pct = variacion(l.precioBase, base.ref);
    if (!seSale(pct, tolPct)) continue;
    const aviso = {
      productId: l.productId,
      productName: l.productName || l.productId,
      precioReferenciaBase: red(base.ref, 6),
      precioNuevoBase: l.precioBase,
      variacionPct: red(pct, 2),
      referencia: base.referencia,
      motivo: l.diferencia === 'formato' ? 'formato' : 'tarifa',
      nivel: pct > 0 ? 'aviso' : 'info',
    };
    aviso.texto = textoAviso(aviso);
    const prev = porProducto.get(l.productId);
    if (!prev || Math.abs(aviso.variacionPct) > Math.abs(prev.variacionPct)) porProducto.set(l.productId, aviso);
  }
  return [...porProducto.values()];
}

function textoAviso(a) {
  const origen = a.referencia === 'pedido' ? 'el pedido' : 'la última compra';
  const signo = a.variacionPct > 0 ? '+' : '';
  const extra = a.motivo === 'formato' ? ', otro formato' : '';
  return `${a.productName}: ${euros(a.precioNuevoBase)} € frente a ${euros(a.precioReferenciaBase)} € de ${origen} (${signo}${numEs(a.variacionPct)} %${extra})`;
}

function avisoDeTotal(lineas, totales, tolEur) {
  const impreso = totales?.base != null && Number.isFinite(Number(totales.base))
    ? Number(totales.base)
    : (totales?.total != null && Number.isFinite(Number(totales.total)) ? Number(totales.total) : null);
  if (impreso == null) return null;
  const suma = red(lineas.reduce((s, l) => s + l.cantidad * l.precio * (1 - (Number(l.descuentoPct) || 0) / 100), 0), 2);
  const diferencia = red(suma - impreso, 2);
  if (Math.abs(diferencia) <= tolEur + EPS_PCT) return null;
  return { suma, impreso, diferencia, texto: TEXTO_TOTAL };
}

function avisoDeFecha(fechaAlbaran, fechaProveedor, diasAviso) {
  const a = fechaValida(fechaAlbaran);
  const b = fechaValida(fechaProveedor);
  if (!a || !b) return null;
  const dias = diasEntre(a, b);
  if (dias <= diasAviso) return null;
  return { dias, texto: `La fecha del albarán y la impresa se separan ${dias} días` };
}

function avisosConFecha(avisos, avisoFecha) {
  const out = (Array.isArray(avisos) ? avisos : [])
    .filter((a) => a && a.tipo && a.tipo !== 'fecha_separada')
    .map((a) => ({ tipo: a.tipo, nivel: a.nivel, texto: a.texto }));
  if (avisoFecha) out.push({ tipo: 'fecha_separada', nivel: 'ambar', texto: avisoFecha.texto });
  return out;
}

function entradaDeGuardada(l) {
  return {
    descripcionLeida: l.descripcionLeida,
    cantidadLeida: l.cantidadLeida,
    precioLeido: l.precioLeido,
    importeLeido: l.importeLeido,
    precioNetoLeido: l.precioNetoLeido,
    ivaPctLeido: l.ivaPctLeido,
    descuentoPctLeido: l.descuentoPctLeido,
    codigoProveedor: l.codigoProveedor,
    unidadLeida: l.unidadLeida,
    lecturaErronea: l.lecturaErronea,
    productId: l.productId,
    purchaseUnitId: l.purchaseUnitId,
    cantidad: l.cantidad,
    precio: l.precio,
    descuentoPct: l.descuentoPct,
    pedidoLineIndex: l.pedidoLineIndex,
    decisionFalta: l.decisionFalta,
    precargada: l.precargada,
    revisada: l.revisada,
    equivalenciaAplicada: l.equivalenciaAplicada,
    manual: l.manual,
  };
}

function idsProducto(lineas, pedidoLineas) {
  const ids = [];
  for (const l of lineas || []) if (l?.productId) ids.push(l.productId);
  for (const l of pedidoLineas || []) if (l?.productId) ids.push(l.productId);
  return ids;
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

async function cargarUltimas(ids, warehouseId) {
  if (!ids.length) return new Map();
  try {
    return await queryUltimaCompraPorProductos(ids, { warehouseId });
  } catch (err) {
    console.warn('[albaranes/revision] Sin última compra:', err?.message || err);
    return new Map();
  }
}

function datosRevision(meta, extra) {
  const hayPedido = Boolean(meta.pedido?.serie) && meta.sinPedido !== true;
  return {
    hayPedido,
    sinPedido: meta.sinPedido === true,
    supplierId: meta.supplierId,
    numeroProveedor: extra.numeroProveedor != null ? extra.numeroProveedor : meta.numeroProveedor,
    fechaAlbaran: extra.fechaAlbaran || meta.fechaAlbaran,
    fechaProveedor: meta.fechaProveedor,
    totalesLeidos: meta.totalesLeidos,
    avisos: meta.avisos,
    config: extra.config,
    formatos: extra.formatos,
    ultimas: extra.ultimas || new Map(),
    pedidoLineas: extra.pedido?.lineas || [],
    pedidoNoEncontrado: extra.pedidoNoEncontrado === true,
    previas: extra.previas || [],
  };
}

async function conUltimas(meta, base, calcular) {
  let calc = calcular(new Map());
  if (calc.error) return calc;
  const ids = [...new Set(calc.lineas.filter((l) => l.productId && l.precioBase != null && l.pedidoPrecioBase == null).map((l) => l.productId))];
  if (!ids.length) return calc;
  const ultimas = await cargarUltimas(ids, meta.warehouseId);
  if (!ultimas.size) return calc;
  calc = calcular(ultimas);
  return calc;
}

/** Vista del GET: recalcula y no escribe. */
export async function calcularVista(meta, lineasGuardadas, ctx = {}) {
  const config = ctx.config || await leerConfigAlbaranes();
  const entrada = (lineasGuardadas || []).map(entradaDeGuardada);
  const pedidoLineas = ctx.pedido?.lineas || [];
  const formatos = await cargarProductos(idsProducto(entrada, ctx.pedidoNoEncontrado ? [] : pedidoLineas));
  const equivalencias = await equivalenciasParaLineas(meta.supplierId, entrada);
  const calc = await conUltimas(meta, null, (ultimas) => calcularRevision({
    ...datosRevision(meta, { config, formatos, ultimas, pedido: ctx.pedido, pedidoNoEncontrado: ctx.pedidoNoEncontrado }),
    lineas: entrada,
    equivalencias,
    faltas: Array.isArray(meta.faltas) ? meta.faltas : [],
    estricto: false,
    respetarManual: true,
    previas: lineasGuardadas || [],
  }));
  return calc.error ? { lineas: [], faltas: [], comparacion: comparacionVacia() } : calc;
}

function comparacionVacia() {
  return { avisosPrecio: [], avisoTotal: null, avisoFecha: null, puedeListo: false, motivosNoListo: ['No se ha podido calcular la revisión'] };
}

function parsearCuerpo(body) {
  const b = body || {};
  const fechaAlbaran = fechaValida(b.fechaAlbaran);
  if (!fechaAlbaran) throw error(400, 'La fecha del albarán no es válida');
  if (typeof b.numeroProveedor !== 'string') throw error(400, 'Indica el número del albarán');
  const numeroProveedor = b.numeroProveedor.trim();
  if (numeroProveedor.length > 80) throw error(400, 'El número del albarán es demasiado largo');
  if (!Array.isArray(b.lineas)) throw error(400, 'Las líneas no son válidas');
  if (b.faltas != null && !Array.isArray(b.faltas)) throw error(400, 'Las faltas no son válidas');
  return { fechaAlbaran, numeroProveedor, lineas: b.lineas, faltas: b.faltas || [] };
}

function itemsDe(albaranId, persistir, ahora) {
  const pk = pkAlbaran(albaranId);
  return persistir.map((campos, indice) => ({
    PK: pk,
    SK: skLineaAlbaran(indice),
    indice,
    ...campos,
    actualizadoEn: ahora,
  }));
}

/**
 * Guarda la revisión si el albarán sigue en `version`. `false` si otro se adelantó.
 * @param {object} meta
 * @param {object} body
 * @param {string} usuarioId
 */
export async function aplicarRevision(meta, body, usuarioId) {
  const parsed = parsearCuerpo(body);
  const config = await leerConfigAlbaranes();
  const hayPedido = Boolean(meta.pedido?.serie) && meta.sinPedido !== true;
  let pedido = null;
  let pedidoNoEncontrado = false;
  if (hayPedido) {
    pedido = await getPedido(meta.pedido.serie, meta.pedido.numero);
    if (!pedido) pedidoNoEncontrado = true;
  }
  const previas = await getLineas(meta.albaranId);
  const formatos = await cargarProductos(idsProducto(parsed.lineas, pedidoNoEncontrado ? [] : pedido?.lineas));
  const equivalencias = await equivalenciasParaLineas(meta.supplierId, parsed.lineas);
  const calc = await conUltimas(meta, null, (ultimas) => calcularRevision({
    ...datosRevision(meta, {
      config,
      formatos,
      ultimas,
      pedido,
      pedidoNoEncontrado,
      numeroProveedor: parsed.numeroProveedor,
      fechaAlbaran: parsed.fechaAlbaran,
    }),
    lineas: parsed.lineas,
    equivalencias,
    faltas: parsed.faltas,
    estricto: true,
    respetarManual: false,
    previas,
  }));
  if (calc.error) throw error(calc.error.status, calc.error.message);

  const ahora = new Date().toISOString();
  const set = {
    estado: calc.estado,
    fechaAlbaran: parsed.fechaAlbaran,
    avisos: calc.avisos,
    numAvisos: calc.avisos.length,
  };
  if (usuarioId) set.revisadoPor = usuarioId;
  const remove = ['revisionMarca'];
  const numeroNorm = normDocProveedor(parsed.numeroProveedor);
  if (numeroNorm) {
    set.numeroProveedor = parsed.numeroProveedor;
    set.numeroProveedorNorm = numeroNorm;
  } else {
    remove.push('numeroProveedor', 'numeroProveedorNorm');
  }
  if (calc.faltasGuardadas.length) set.faltas = calc.faltasGuardadas;
  else remove.push('faltas');

  const cambiaDoc = numeroNorm !== normDocProveedor(meta.numeroProveedor) || parsed.fechaAlbaran !== fechaValida(meta.fechaAlbaran);
  if (cambiaDoc) {
    const dup = await comprobarDuplicado({
      ...meta,
      numeroProveedor: numeroNorm ? parsed.numeroProveedor : '',
      fechaAlbaran: parsed.fechaAlbaran,
    }, { config, ahora });
    if (dup) set.duplicado = dup;
    else remove.push('duplicado');
    set.duplicadoComprobadoEn = ahora;
  }

  const claves = clavesAlbaranMeta({
    warehouseId: meta.warehouseId,
    creadoEn: meta.creadoEn,
    supplierId: normalizeSupplierId(meta.supplierId),
    numeroProveedor: numeroNorm ? parsed.numeroProveedor : '',
    estado: calc.estado,
  });
  const ok = await guardarRevision(meta.albaranId, {
    version: meta.actualizadoEn,
    estados: ESTADOS_REVISION,
    set,
    remove,
    claves,
    lineas: itemsDe(meta.albaranId, calc.persistir, ahora),
    reintentar: body?.reintentar === true,
  });
  return { ok };
}
