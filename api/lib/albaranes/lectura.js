/**
 * Separación y lectura de los lotes de albaranes en segundo plano.
 *
 * - Todo corre en el proceso de la API, en una cola de una en una (Tesseract y
 *   la IA son caros y Tesseract se comparte con facturación). `enVuelo` evita
 *   encolar dos veces el mismo trabajo.
 * - Cada paso es una transición condicional: si la API se reinicia o hay varias
 *   instancias, solo una se queda cada lote (`separandoDesde`) y cada albarán
 *   (`leyendoDesde`). Lo cortado lo recupera la sincronización programada
 *   (`reintentarAtascados`).
 * - Nada de esto escribe en Ágora: solo lee proveedores.
 */

import crypto from 'node:crypto';
import { TransactWriteCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { docClient, tables } from '../db.js';
import { extraerTextoPdfPorPagina } from '../documentos/pdfTexto.js';
import { recorrerPaginasPdfPng } from '../documentos/pdfRaster.js';
import { ocrWithTesseract } from '../documentos/tesseract.js';
import { leerConfigAlbaranes } from './config.js';
import { completarCabecera, leerCabecera } from './cabecera.js';
import {
  ESTADOS,
  ESTADOS_LOTE,
  FASE_ERROR,
  MENSAJE_HEIC,
  esConflicto,
  expresionUpdate,
  hoyMadrid,
  transicionAlbaran,
} from './estados.js';
import { SK_META, clavesAlbaranMeta, pkAlbaran, pkLote, skLineaAlbaran } from './keys.js';
import { leerLineasConIa, MAX_LINEAS, MAX_PAGINAS_IA, iaLineasDisponible } from './lineasIa.js';
import { TEXTOS_AVISO_VINCULO, proponerVinculo } from './propuesta.js';
import { resolverProveedor } from './proveedor.js';
import { bajar, bajarTexto, claveMiniatura, clavePagina, claveTexto, subir } from './s3.js';
import { agruparPaginas, datosPagina } from './separacion.js';
import {
  MAX_TRANSACCION,
  borrarLineas,
  batchGetAlbaranes,
  batchGetLotes,
  getAlbaran,
  getLote,
  guardarLectura,
  itemAlbaranMeta,
  recalcularContadoresLote,
} from './store.js';
import { MINUTOS_LECTURA_ATASCADA, esLecturaAtascada } from './syncPedidos.js';

export const MAX_PAGINAS_LOTE = 60;
/** Por debajo de esto (sin espacios) la página se pasa por Tesseract. */
export const MIN_CARACTERES_TEXTO = 50;
const LADO_MINIATURA = 240;
const T_MS = MINUTOS_LECTURA_ATASCADA * 60 * 1000;
/** Tope de una lectura en la cola: pasado, la cola sigue con la siguiente. La separación no lo tiene. */
export const TOPE_TAREA_MS = 5 * 60 * 1000;
/** Tope del OCR de una página (Tesseract se comparte con facturación). */
export const TOPE_OCR_MS = 90 * 1000;

export { MENSAJE_HEIC };
const MENSAJE_SEPARACION = 'No se ha podido separar el archivo';
const MENSAJE_LECTURA = 'No se ha podido leer el albarán';

export const TEXTOS_AVISO = Object.freeze({
  proveedor_sin_cif: 'No se ha leído el CIF del proveedor: elige el proveedor.',
  proveedor_no_encontrado: 'El CIF leído no es de ningún proveedor de Ágora: elige el proveedor.',
  proveedor_varios: 'Hay varios proveedores de Ágora con este CIF: elige el correcto.',
  numero_no_leido: 'No se ha leído el número de albarán del proveedor.',
  fecha_no_leida: 'No se ha leído la fecha del albarán.',
  ia_no_disponible: 'La lectura de líneas con IA no está disponible: añade las líneas a mano.',
  ia_fallo: 'No se han podido leer las líneas con IA: revísalas a mano.',
  totales_no_cuadran: 'Los totales leídos no cuadran con las líneas.',
  paginas_ia_recortadas: `La IA solo ha leído las ${MAX_PAGINAS_IA} primeras páginas del albarán.`,
  sin_datos: 'No se ha podido leer texto en el albarán.',
  ...TEXTOS_AVISO_VINCULO,
});

export function aviso(tipo) {
  return { tipo, nivel: 'ambar', texto: TEXTOS_AVISO[tipo] };
}

let deps = {
  ocr: ocrWithTesseract,
  lanzar: (fn) => setImmediate(fn),
  topeTareaMs: TOPE_TAREA_MS,
  topeOcrMs: TOPE_OCR_MS,
};

/**
 * Sustituye el OCR, el lanzador del segundo plano o los topes (pruebas).
 * Devuelve una función que restaura lo anterior.
 * @param {{ ocr?: (png: Buffer) => Promise<string>, lanzar?: (fn: () => void) => void,
 *   topeTareaMs?: number, topeOcrMs?: number }} nuevas
 */
export function fijarDependenciasLectura(nuevas = {}) {
  const anterior = deps;
  deps = { ...deps, ...nuevas };
  return () => {
    deps = anterior;
  };
}

// ─── Cola ───

let cola = Promise.resolve();
let pendientes = 0;
const enVuelo = new Set();

/** Rechaza con `{ tope: true }` si `promesa` no termina en `ms`. */
function conTope(promesa, ms, mensaje) {
  let temporizador;
  const tope = new Promise((_, rechazar) => {
    temporizador = setTimeout(() => rechazar(Object.assign(new Error(mensaje), { tope: true })), ms);
    temporizador.unref?.();
  });
  return Promise.race([promesa, tope]).finally(() => clearTimeout(temporizador));
}

/**
 * Encola `fn` detrás de lo que haya. Con `clave`, no se encola dos veces lo
 * mismo mientras esté pendiente. Nunca rechaza: los errores van al log.
 * Una tarea que pasa de `topeTareaMs` libera la cola (sigue corriendo, pero
 * sus escrituras son condicionales: si otra la releva, no pisa nada). Con
 * `{ sinTope: true }` (la separación de un lote, que ya tiene tope por página
 * y renueva su marca) se espera a que termine, para no correr dos a la vez.
 * @returns {Promise<unknown> | null} `null` si ya estaba en cola.
 */
export function encolar(fn, clave, { sinTope = false } = {}) {
  if (clave && enVuelo.has(clave)) return null;
  if (clave) enVuelo.add(clave);
  pendientes += 1;
  const p = cola.then(async () => {
    try {
      const tarea = Promise.resolve().then(fn);
      return await (sinTope ? tarea : conTope(tarea, deps.topeTareaMs, 'Tarea de albaranes sin terminar'));
    } catch (err) {
      if (err?.tope) {
        console.warn(`[albaranes/lectura] ${clave || 'Tarea'} sigue tras ${deps.topeTareaMs} ms: se libera la cola`);
      } else {
        console.error('[albaranes/lectura] Error en segundo plano:', err?.message || err);
      }
      return null;
    } finally {
      pendientes -= 1;
      if (clave) enVuelo.delete(clave);
    }
  });
  cola = p;
  return p;
}

/** Espera a que la cola quede vacía (incluido lo que se encole mientras tanto). */
export async function esperarCola() {
  while (pendientes > 0) await cola;
}

export function lanzarLote(loteId) {
  deps.lanzar(() => encolar(() => procesarLote(loteId), `lote:${loteId}`, { sinTope: true }));
}

export function lanzarLectura(albaranId, leyendoDesde) {
  deps.lanzar(() => encolar(() => leerAlbaran(albaranId, leyendoDesde), `alb:${albaranId}:${leyendoDesde}`));
}

// ─── Separación ───

class LotePerdido extends Error {}

/** Id estable por lote y primera página: reintentar la separación no duplica albaranes. */
function idGrupo(loteId, ref) {
  const h = crypto.createHash('sha256').update(`${loteId}#${ref.archivo}#${ref.pagina}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

async function miniatura(png) {
  const sharp = (await import('sharp')).default;
  return sharp(png)
    .resize({ width: LADO_MINIATURA, height: LADO_MINIATURA, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 70 })
    .toBuffer();
}

async function imagenAPng(buf, tipo) {
  const sharp = (await import('sharp')).default;
  try {
    return await sharp(buf).rotate().png().toBuffer();
  } catch (err) {
    if (tipo === 'image/heic') throw Object.assign(new Error(MENSAJE_HEIC), { motivo: MENSAJE_HEIC, cause: err });
    throw err;
  }
}

/**
 * Actualiza el lote si sigue siendo de esta ejecución. Renueva `separandoDesde`
 * o, con `soltar`, lo borra.
 * @returns {Promise<boolean>}
 */
async function actualizarLoteMio(ctx, set, { soltar = false, remove = [] } = {}) {
  const nueva = new Date().toISOString();
  const u = expresionUpdate(
    { ...set, ...(!soltar && { separandoDesde: nueva }), actualizadoEn: nueva },
    soltar ? [...remove, 'separandoDesde'] : remove,
  );
  try {
    await docClient.send(new UpdateCommand({
      TableName: tables.albaranesProveedor,
      Key: { PK: pkLote(ctx.loteId), SK: SK_META },
      UpdateExpression: u.expr,
      ConditionExpression: '#mio = :mio',
      ExpressionAttributeNames: { ...u.nombres, '#mio': 'separandoDesde' },
      ExpressionAttributeValues: { ...u.valores, ':mio': ctx.marca },
    }));
    ctx.marca = nueva;
    return true;
  } catch (err) {
    if (esConflicto(err)) return false;
    throw err;
  }
}

/**
 * OCR de una página con tope. Si no responde o falla, la página queda sin
 * texto (el albarán sale con aviso `sin_datos`); no para la separación.
 */
async function ocrConTope(png) {
  try {
    const texto = await conTope(Promise.resolve().then(() => deps.ocr(png)), deps.topeOcrMs, 'OCR sin respuesta');
    return String(texto || '');
  } catch (err) {
    console.warn('[albaranes/lectura] OCR sin resultado:', err?.message || err);
    return '';
  }
}

/** Rasteriza, guarda y lee cada página del archivo. Devuelve sus `paginasLeidas`. */
async function separarArchivo(ctx, lote, archivo) {
  const info = lote.archivos[archivo];
  const buf = await bajar(info.clave);
  const leidas = [];

  const procesarPagina = async (num, png, textoEmbebido) => {
    await subir(clavePagina(lote.loteId, archivo, num), png, 'image/png');
    await subir(claveMiniatura(lote.loteId, archivo, num), await miniatura(png), 'image/jpeg');
    let texto = String(textoEmbebido || '');
    let ocr = false;
    if (texto.replace(/\s+/g, '').length < MIN_CARACTERES_TEXTO) {
      texto = await ocrConTope(png);
      ocr = true;
    }
    await subir(claveTexto(lote.loteId, archivo, num), Buffer.from(texto, 'utf8'), 'text/plain; charset=utf-8');
    const d = datosPagina(texto);
    const entrada = { archivo, pagina: num, cif: d.cif, numero: d.numero, fecha: d.fecha, ocr };
    const i = ctx.paginasLeidas.findIndex((p) => p.archivo === archivo && p.pagina === num);
    if (i >= 0) ctx.paginasLeidas[i] = entrada;
    else ctx.paginasLeidas.push(entrada);
    leidas.push(entrada);
    if (!(await actualizarLoteMio(ctx, { paginasLeidas: ctx.paginasLeidas }))) throw new LotePerdido();
  };

  if (info.tipo === 'application/pdf') {
    const textos = await extraerTextoPdfPorPagina(buf);
    await recorrerPaginasPdfPng(buf, (num, png) => procesarPagina(num, png, textos[num - 1]));
  } else {
    await procesarPagina(1, await imagenAPng(buf, info.tipo), '');
  }
  return leidas;
}

/**
 * Deja hecho un archivo en una sola TransactWriteItems: Put de los albaranes
 * 2…n (`attribute_not_exists`), el marcador a `leyendo` (si sigue en el estado
 * visto) y la nueva `separacion` del lote (si el lote sigue siendo de esta
 * ejecución). O todo o nada: un reinicio a mitad no deja huérfanos.
 *
 * Los ids de los grupos son deterministas: si alguno ya existe en este lote
 * (de un intento anterior que sí se completó), no se vuelve a crear y se
 * conserva tal cual.
 *
 * @returns {Promise<{ cambiado: true } | { separacion: object[], lecturas: Array<[string, string]> }>}
 * @throws LotePerdido si el lote ya no es de esta ejecución.
 */
async function confirmarArchivo(ctx, lote, marcador, grupos, separacion) {
  const tabla = tables.albaranesProveedor;
  const leyendoDesde = new Date().toISOString();
  const fechaAlbaran = hoyMadrid(new Date(lote.creadoEn || leyendoDesde));
  const resto = grupos.slice(1).map((g) => ({ id: idGrupo(lote.loteId, g.paginas[0]), paginas: g.paginas }));
  const existentes = new Map((await batchGetAlbaranes(resto.map((g) => g.id))).map((a) => [a.albaranId, a]));

  const ops = [];
  const entradas = [{ albaranId: marcador.albaranId, paginas: grupos[0].paginas }];
  const lecturas = [[marcador.albaranId, leyendoDesde]];
  for (const g of resto) {
    const previo = existentes.get(g.id);
    if (previo) {
      if (previo.loteId !== lote.loteId) throw new Error('Id de albarán ocupado por otro lote');
      entradas.push({ albaranId: g.id, paginas: previo.paginas || g.paginas });
      if (previo.estado === ESTADOS.LEYENDO && previo.leyendoDesde) lecturas.push([g.id, previo.leyendoDesde]);
      continue;
    }
    entradas.push({ albaranId: g.id, paginas: g.paginas });
    lecturas.push([g.id, leyendoDesde]);
    ops.push({
      Put: {
        TableName: tabla,
        Item: itemAlbaranMeta(lote, {
          albaranId: g.id,
          paginas: g.paginas,
          estado: ESTADOS.LEYENDO,
          leyendoDesde,
          ahora: leyendoDesde,
          fechaAlbaran,
        }),
        ConditionExpression: 'attribute_not_exists(PK)',
      },
    });
  }

  const um = expresionUpdate(
    { estado: ESTADOS.LEYENDO, leyendoDesde, paginas: grupos[0].paginas, actualizadoEn: leyendoDesde },
    ['motivoError', 'faseError'],
  );
  const condMarcador = ['#estado = :visto'];
  const valoresMarcador = { ...um.valores, ':visto': marcador.estado };
  if (marcador.estado === ESTADOS.ERROR_LECTURA) {
    condMarcador.push('#act = :act');
    valoresMarcador[':act'] = marcador.actualizadoEn;
  }
  ops.push({
    Update: {
      TableName: tabla,
      Key: { PK: pkAlbaran(marcador.albaranId), SK: SK_META },
      UpdateExpression: um.expr,
      ConditionExpression: condMarcador.join(' AND '),
      ExpressionAttributeNames: {
        ...um.nombres,
        '#estado': 'estado',
        ...(marcador.estado === ESTADOS.ERROR_LECTURA && { '#act': 'actualizadoEn' }),
      },
      ExpressionAttributeValues: valoresMarcador,
    },
  });

  const nuevaSeparacion = [...separacion];
  const idx = nuevaSeparacion.findIndex((g) => g.albaranId === marcador.albaranId);
  const ocupados = new Set(entradas.map((e) => e.albaranId));
  const sinRepetir = nuevaSeparacion.filter((g, i) => i === idx || !ocupados.has(g.albaranId));
  const pos = sinRepetir.findIndex((g) => g.albaranId === marcador.albaranId);
  if (pos >= 0) sinRepetir.splice(pos, 1, ...entradas);
  else sinRepetir.push(...entradas);
  const nueva = leyendoDesde;
  const ul = expresionUpdate({
    separacion: sinRepetir,
    numAlbaranes: sinRepetir.length,
    paginasLeidas: ctx.paginasLeidas,
    separandoDesde: nueva,
    actualizadoEn: nueva,
  });
  ops.push({
    Update: {
      TableName: tabla,
      Key: { PK: pkLote(lote.loteId), SK: SK_META },
      UpdateExpression: ul.expr,
      ConditionExpression: '#mio = :mio',
      ExpressionAttributeNames: { ...ul.nombres, '#mio': 'separandoDesde' },
      ExpressionAttributeValues: { ...ul.valores, ':mio': ctx.marca },
    },
  });
  if (ops.length > MAX_TRANSACCION) throw new Error('Demasiados albaranes en un archivo');

  try {
    await docClient.send(new TransactWriteCommand({ TransactItems: ops }));
  } catch (err) {
    if (!esConflicto(err)) throw err;
    const [loteAhora, marcadorAhora] = await Promise.all([getLote(lote.loteId), getAlbaran(marcador.albaranId)]);
    if (loteAhora?.separandoDesde !== ctx.marca) throw new LotePerdido();
    if (marcadorAhora?.estado !== marcador.estado || marcadorAhora?.actualizadoEn !== marcador.actualizadoEn) {
      return { cambiado: true };
    }
    throw err;
  }
  ctx.marca = nueva;
  return { separacion: sinRepetir, lecturas };
}

function esMarcadorPendiente(a) {
  return a.estado === ESTADOS.PENDIENTE_SEPARACION
    || (a.estado === ESTADOS.ERROR_LECTURA && a.faseError === FASE_ERROR.SEPARACION);
}

/**
 * Separa los archivos del lote cuyo marcador esté en `pendiente_separacion` (o
 * en `error_lectura` por la separación) y encola la lectura de cada albarán.
 * @returns {Promise<{ omitido?: true, perdido?: true, separados?: number, fallidos?: number }>}
 */
export async function procesarLote(loteId) {
  const marca = new Date().toISOString();
  const limite = new Date(Date.now() - T_MS).toISOString();
  try {
    await docClient.send(new UpdateCommand({
      TableName: tables.albaranesProveedor,
      Key: { PK: pkLote(loteId), SK: SK_META },
      UpdateExpression: 'SET #estado = :sep, separandoDesde = :m, actualizadoEn = :m',
      ConditionExpression: 'attribute_exists(PK) AND (attribute_not_exists(separandoDesde) OR separandoDesde < :lim)',
      ExpressionAttributeNames: { '#estado': 'estado' },
      ExpressionAttributeValues: { ':sep': ESTADOS_LOTE.SEPARANDO, ':m': marca, ':lim': limite },
    }));
  } catch (err) {
    if (esConflicto(err)) return { omitido: true };
    throw err;
  }

  const lote = await getLote(loteId);
  const ctx = { loteId, marca, paginasLeidas: [...(lote.paginasLeidas || [])] };
  let separacion = [...(lote.separacion || [])];
  const albaranes = await batchGetAlbaranes(separacion.map((g) => g.albaranId));
  const marcadores = albaranes.filter(esMarcadorPendiente);
  const lecturas = [];
  let separados = 0;
  let fallidos = 0;

  for (const m of marcadores) {
    const archivo = m.paginas?.[0]?.archivo;
    try {
      if (!Number.isInteger(archivo) || !lote.archivos?.[archivo]) throw new Error('Marcador sin archivo');
      const leidas = await separarArchivo(ctx, lote, archivo);
      const grupos = lote.archivos[archivo].tipo === 'application/pdf'
        ? agruparPaginas(leidas)
        : [{ paginas: leidas.map((p) => ({ archivo: p.archivo, pagina: p.pagina })) }];
      const r = await confirmarArchivo(ctx, lote, m, grupos, separacion);
      if (r.cambiado) {
        console.warn('[albaranes/lectura] El marcador cambió durante la separación:', m.albaranId);
        continue;
      }
      separacion = r.separacion;
      lecturas.push(...r.lecturas);
      separados += 1;
    } catch (err) {
      if (err instanceof LotePerdido) {
        console.warn('[albaranes/lectura] Otra ejecución se ha quedado el lote', loteId);
        return { perdido: true };
      }
      fallidos += 1;
      console.warn('[albaranes/lectura] Falló la separación de', m.albaranId, ':', err?.message || err);
      await transicionAlbaran(m.albaranId, {
        desde: m.estado,
        set: {
          estado: ESTADOS.ERROR_LECTURA,
          faseError: FASE_ERROR.SEPARACION,
          motivoError: err?.motivo || MENSAJE_SEPARACION,
        },
        remove: ['leyendoDesde'],
      }).catch((e) => console.warn('[albaranes/lectura] No se pudo marcar el error:', e?.message || e));
    }
  }

  const finales = await batchGetAlbaranes(separacion.map((g) => g.albaranId));
  const todosFallan = finales.length > 0
    && finales.every((a) => a.estado === ESTADOS.ERROR_LECTURA && a.faseError === FASE_ERROR.SEPARACION);
  const cerrado = await actualizarLoteMio(
    ctx,
    todosFallan
      ? { estado: ESTADOS_LOTE.ERROR, motivoError: 'No se ha podido separar ningún archivo' }
      : { estado: ESTADOS_LOTE.SEPARADO },
    { soltar: true, remove: todosFallan ? [] : ['motivoError'] },
  );
  if (!cerrado) return { perdido: true };
  await recalcularContadoresLote(loteId);
  for (const [id, ld] of lecturas) encolar(() => leerAlbaran(id, ld), `alb:${id}:${ld}`);
  return { separados, fallidos };
}

// ─── Lectura ───

const CAMPOS_LEIDOS = [
  'cifLeido',
  'proveedorNombreLeido',
  'numeroProveedor',
  'numeroProveedorNorm',
  'fechaProveedor',
  'totalesLeidos',
];

function redondear2(n) {
  return Math.round(n * 100) / 100;
}

/** `null` → REMOVE; el resto → SET. */
function partirNulos(campos) {
  const set = {};
  const remove = [];
  for (const [k, v] of Object.entries(campos)) {
    if (v == null) remove.push(k);
    else set[k] = v;
  }
  return { set, remove };
}

function totalesFinales(regex, ia) {
  const t = {
    base: regex?.base ?? ia?.base ?? null,
    iva: regex?.iva ?? ia?.iva ?? null,
    total: regex?.total ?? ia?.total ?? null,
  };
  return t.base != null || t.iva != null || t.total != null ? t : null;
}

function totalesNoCuadran(totales, lineas, toleranciaEur) {
  if (!totales) return false;
  const { base, iva, total } = totales;
  if (base != null && iva != null && total != null && Math.abs(base + iva - total) > 0.05) return true;
  const importes = lineas.map((l) => l.importeLeido).filter((v) => v != null);
  if (base != null && importes.length > 0) {
    const suma = importes.reduce((s, v) => s + v, 0);
    if (Math.abs(suma - base) > toleranciaEur) return true;
  }
  return false;
}

function itemLinea(pk, indice, l, ahora) {
  const cantidad = l.cantidadLeida ?? 0;
  const precio = l.precioLeido
    ?? l.precioNetoLeido
    ?? (l.importeLeido != null && cantidad ? redondear2(l.importeLeido / cantidad) : null)
    ?? 0;
  const item = { PK: pk, SK: skLineaAlbaran(indice), indice, cantidad, precio, actualizadoEn: ahora };
  for (const k of ['descripcionLeida', 'cantidadLeida', 'precioLeido', 'importeLeido', 'precioNetoLeido', 'ivaPctLeido']) {
    if (l[k] != null) item[k] = l[k];
  }
  if (l.codigoProveedor) item.codigoProveedor = l.codigoProveedor;
  if (l.unidadLeida) item.unidadLeida = l.unidadLeida;
  if (l.descuentoPctLeido != null) {
    item.descuentoPct = l.descuentoPctLeido;
    item.descuentoPctLeido = l.descuentoPctLeido;
  }
  if (l.lecturaErronea) item.lecturaErronea = true;
  return item;
}

/**
 * Lee un albarán en `leyendo` con la marca `leyendoDesde`: cabecera por texto,
 * proveedor por CIF y líneas con IA si está disponible. Termina siempre en
 * `para_revisar` (con avisos) o, si algo lanza, en `error_lectura`.
 * @returns {Promise<boolean>} `false` si el albarán ya no es de esta lectura.
 */
export async function leerAlbaran(albaranId, leyendoDesde) {
  const meta = await getAlbaran(albaranId);
  if (!meta || meta.estado !== ESTADOS.LEYENDO || meta.leyendoDesde !== leyendoDesde) return false;
  try {
    const paginas = Array.isArray(meta.paginas) ? meta.paginas : [];
    const textos = await Promise.all(
      paginas.map((r) => bajarTexto(claveTexto(meta.loteId, r.archivo, r.pagina))),
    );
    const avisos = [];
    const sinTexto = textos.every((t) => !t.replace(/\s+/g, ''));
    if (sinTexto) avisos.push(aviso('sin_datos'));
    const cabTexto = leerCabecera(textos);

    const proveedor = {};
    if (meta.proveedorManual !== true) {
      let r;
      try {
        r = await resolverProveedor(cabTexto.cifLeido);
      } catch (err) {
        console.warn('[albaranes/lectura] No se pudo resolver el proveedor:', err?.message || err);
        r = { motivo: cabTexto.cifLeido ? 'ninguno' : 'sin_cif' };
      }
      proveedor.supplierId = r.supplierId ?? null;
      proveedor.proveedorNombre = r.proveedorNombre ?? null;
      proveedor.empresaId = r.empresaId ?? null;
      if (r.motivo === 'sin_cif') avisos.push(aviso('proveedor_sin_cif'));
      else if (r.motivo === 'ninguno') avisos.push(aviso('proveedor_no_encontrado'));
      else if (r.motivo === 'varios') avisos.push(aviso('proveedor_varios'));
    }

    let lineas = [];
    let totalesIa = null;
    let iaUsada = false;
    let cab = cabTexto;
    if (!iaLineasDisponible()) {
      avisos.push(aviso('ia_no_disponible'));
    } else {
      const pngs = [];
      for (const r of paginas.slice(0, MAX_PAGINAS_IA)) {
        pngs.push(await bajar(clavePagina(meta.loteId, r.archivo, r.pagina)));
      }
      const ia = await leerLineasConIa(pngs, { textoApoyo: textos.join('\n') });
      if (paginas.length > MAX_PAGINAS_IA) avisos.push(aviso('paginas_ia_recortadas'));
      if (ia.ok) {
        iaUsada = true;
        lineas = ia.lineas.slice(0, MAX_LINEAS);
        totalesIa = ia.totales;
        cab = completarCabecera(cabTexto, ia.cabecera);
      } else {
        avisos.push(aviso(ia.motivo === 'no_disponible' ? 'ia_no_disponible' : 'ia_fallo'));
      }
    }
    if (!sinTexto) {
      if (!cab.numeroProveedor) avisos.push(aviso('numero_no_leido'));
      if (!cab.fechaProveedor) avisos.push(aviso('fecha_no_leida'));
    }

    const totales = totalesFinales(cab.totalesLeidos, totalesIa);
    const config = await leerConfigAlbaranes();
    if (totalesNoCuadran(totales, lineas, config.toleranciaCuadraEur)) avisos.push(aviso('totales_no_cuadran'));

    const supplierId = meta.proveedorManual === true ? meta.supplierId : proveedor.supplierId;
    const campos = partirNulos({
      ...Object.fromEntries(CAMPOS_LEIDOS.map((k) => [k, k === 'totalesLeidos' ? totales : cab[k]])),
      ...(meta.proveedorManual !== true && proveedor),
    });
    const ahora = new Date().toISOString();
    const ok = await guardarLectura(
      albaranId,
      leyendoDesde,
      {
        set: {
          ...campos.set,
          estado: ESTADOS.PARA_REVISAR,
          iaUsada,
          avisos,
          numAvisos: avisos.length,
          actualizadoEn: ahora,
        },
        remove: [...campos.remove, 'motivoError', 'faseError', 'intentos'],
        claves: clavesAlbaranMeta({
          warehouseId: meta.warehouseId,
          creadoEn: meta.creadoEn,
          supplierId,
          numeroProveedor: cab.numeroProveedor,
          estado: ESTADOS.PARA_REVISAR,
        }),
      },
      lineas.map((l, i) => itemLinea(meta.PK, i, l, ahora)),
    );
    if (ok) {
      await recalcularContadoresLote(meta.loteId);
      // La propuesta nunca hace fallar la lectura: si falla, la rehace la sync.
      try {
        await proponerVinculo(albaranId, { origen: 'lectura' });
      } catch (err) {
        console.warn('[albaranes/lectura] No se pudo proponer el pedido de', albaranId, ':', err?.message || err);
      }
    }
    return ok;
  } catch (err) {
    console.warn('[albaranes/lectura] Falló la lectura de', albaranId, ':', err?.message || err);
    const ok = await transicionAlbaran(albaranId, {
      desde: ESTADOS.LEYENDO,
      leyendoDesde,
      set: { estado: ESTADOS.ERROR_LECTURA, faseError: FASE_ERROR.LECTURA, motivoError: MENSAJE_LECTURA },
      remove: ['leyendoDesde'],
    });
    if (ok) await recalcularContadoresLote(meta.loteId).catch(() => {});
    return false;
  }
}

// ─── Reintentos ───

/**
 * Toma un albarán para reintentarlo con transición condicional y lanza el
 * trabajo. `error_lectura` por separación vuelve a `pendiente_separacion` y
 * reprocesa el lote; el resto pasa a `leyendo` con marca nueva.
 *
 * `intentos`: el automático lo incrementa solo al retomar desde `error_lectura`
 * (la sync deja de tomar al llegar a `MAX_INTENTOS_AUTOMATICOS`); retomar un
 * `leyendo` o `pendiente_separacion` atascado no lo toca. El manual lo pone a
 * 0, así que tras un reintento manual la sync vuelve a tener sus intentos.
 *
 * @param {object} meta
 * @param {number} [ahoraMs]
 * @param {{ manual?: boolean }} [opts]
 * @returns {Promise<'leyendo'|'pendiente_separacion'|null>} estado en que queda; `null` si no se tomó.
 */
export async function tomarParaReintento(meta, ahoraMs = Date.now(), { manual = false } = {}) {
  if (!meta || !esLecturaAtascada(meta, ahoraMs, { manual })) return null;
  const intentos = manual ? 0 : (Number(meta.intentos) || 0) + 1;
  const reinicio = manual ? { intentos: 0 } : {};
  if (meta.estado === ESTADOS.PENDIENTE_SEPARACION) {
    // Solo renueva `actualizadoEn`: dos syncs a la vez no relanzan el lote dos veces.
    const ok = await transicionAlbaran(meta.albaranId, {
      desde: ESTADOS.PENDIENTE_SEPARACION,
      actualizadoEn: meta.actualizadoEn,
      set: reinicio,
    });
    if (!ok) return null;
    lanzarLote(meta.loteId);
    return ESTADOS.PENDIENTE_SEPARACION;
  }
  if (meta.estado === ESTADOS.ERROR_LECTURA && meta.faseError === FASE_ERROR.SEPARACION) {
    const ok = await transicionAlbaran(meta.albaranId, {
      desde: ESTADOS.ERROR_LECTURA,
      actualizadoEn: meta.actualizadoEn,
      set: { estado: ESTADOS.PENDIENTE_SEPARACION, intentos },
      remove: ['motivoError', 'faseError'],
    });
    if (!ok) return null;
    await recalcularContadoresLote(meta.loteId).catch(() => {});
    lanzarLote(meta.loteId);
    return ESTADOS.PENDIENTE_SEPARACION;
  }
  const leyendoDesde = new Date(ahoraMs).toISOString();
  let ok = false;
  if (meta.estado === ESTADOS.ERROR_LECTURA) {
    ok = await transicionAlbaran(meta.albaranId, {
      desde: ESTADOS.ERROR_LECTURA,
      actualizadoEn: meta.actualizadoEn,
      set: { estado: ESTADOS.LEYENDO, leyendoDesde, intentos },
      remove: ['motivoError', 'faseError'],
    });
  } else if (meta.estado === ESTADOS.LEYENDO) {
    ok = await transicionAlbaran(meta.albaranId, {
      desde: ESTADOS.LEYENDO,
      leyendoDesde: meta.leyendoDesde ?? null,
      leyendoDesdeOAusente: true,
      set: { leyendoDesde, ...reinicio },
    });
  }
  if (!ok) return null;
  await recalcularContadoresLote(meta.loteId).catch(() => {});
  lanzarLectura(meta.albaranId, leyendoDesde);
  return ESTADOS.LEYENDO;
}

/**
 * Reintento manual: desde `error_lectura` (también los de formato y los que
 * agotaron los automáticos) o `leyendo` / `pendiente_separacion` atascados.
 * @returns {Promise<'leyendo'|'pendiente_separacion'>} estado real en que queda.
 * @throws 404 si no existe; 409 si no se puede reintentar ahora.
 */
export async function reintentarAlbaran(albaranId, meta = null) {
  const actual = meta || (await getAlbaran(albaranId));
  if (!actual) throw Object.assign(new Error('Albarán no encontrado'), { status: 404 });
  const reintentable = actual.estado === ESTADOS.ERROR_LECTURA
    || ((actual.estado === ESTADOS.LEYENDO || actual.estado === ESTADOS.PENDIENTE_SEPARACION)
      && esLecturaAtascada(actual, Date.now(), { manual: true }));
  const estado = reintentable ? await tomarParaReintento(actual, Date.now(), { manual: true }) : null;
  if (!estado) {
    throw Object.assign(
      new Error('Solo se puede reintentar un albarán con error de lectura o atascado'),
      { status: 409 },
    );
  }
  return estado;
}

/**
 * Vuelve a leer un albarán ya revisable. Borra las líneas leídas y los datos
 * de cabecera leídos. Conserva el proveedor, el pedido (también el elegido a
 * mano) y «Sin pedido». Las equivalencias viven en otra tabla y no se tocan.
 * @returns {Promise<'leyendo'>}
 * @throws 404 si no existe; 409 si el estado no admite la relectura o alguien se adelantó.
 */
export async function volverALeer(meta) {
  if (!meta) throw Object.assign(new Error('Albarán no encontrado'), { status: 404 });
  if (!['para_revisar', 'con_diferencias', 'sin_pedido', 'listo_confirmar'].includes(meta.estado)) {
    throw Object.assign(new Error('En este estado no se puede volver a leer'), { status: 409 });
  }
  const leyendoDesde = new Date().toISOString();
  const ok = await transicionAlbaran(meta.albaranId, {
    desde: meta.estado,
    actualizadoEn: meta.actualizadoEn,
    set: { estado: ESTADOS.LEYENDO, leyendoDesde, intentos: 0 },
    remove: [
      'cifLeido', 'proveedorNombreLeido',
      'numeroProveedor', 'numeroProveedorNorm',
      'fechaProveedor', 'totalesLeidos',
      'iaUsada', 'avisos', 'numAvisos',
      'motivoError', 'faseError', 'intentos',
      'faltas', 'revisadoPor',
      'duplicado', 'duplicadoComprobadoEn',
      'lineasPrecargadas', 'vinculoCalculadoEn',
    ],
    claves: { remove: ['gsi_doc_proveedor'] },
  });
  if (!ok) throw Object.assign(new Error('El albarán ha cambiado: recárgalo'), { status: 409 });
  await borrarLineas(meta.albaranId);
  await recalcularContadoresLote(meta.loteId).catch(() => {});
  lanzarLectura(meta.albaranId, leyendoDesde);
  return ESTADOS.LEYENDO;
}

/** Lote que se quedó en `subido`/`separando` sin nadie que lo termine (reinicio a mitad). */
export function loteCortado(lote, ahoraMs) {
  if (lote?.estado !== ESTADOS_LOTE.SUBIDO && lote?.estado !== ESTADOS_LOTE.SEPARANDO) return false;
  const t = Date.parse(lote.separandoDesde || lote.actualizadoEn || '');
  return !Number.isFinite(t) || ahoraMs - t >= T_MS;
}

/**
 * Paso de reintentos de la sincronización programada: toma cada albarán con
 * transición condicional, encola el trabajo y vuelve sin esperarlo.
 *
 * Red de seguridad sin Scan: los lotes de `ctx.lotesPorRevisar` (la sync pasa
 * los `loteId` de todos los albaranes en `pendiente_separacion`, `leyendo` o
 * `error_lectura` de la ventana, sin filtrar por intentos ni por atasco) o, si
 * no viene, los de `albaranes`, se leen con BatchGet; los que sigan en
 * `subido`/`separando` sin renovar desde hace el umbral se relanzan aunque no
 * les quede ningún marcador pendiente. Un lote cortado siempre conserva algún
 * albarán en esos estados (lo que dejó la última transacción de archivo).
 *
 * @param {object[]} albaranes META de `pendiente_separacion`, `leyendo` o `error_lectura` atascados.
 * @param {{ ahora?: Date|string, lotesPorRevisar?: string[] }} [ctx]
 * @returns {Promise<number>} cuántos albaranes se han tomado.
 */
export async function reintentarAtascados(albaranes, ctx = {}) {
  const ahoraMs = ctx.ahora ? new Date(ctx.ahora).getTime() : Date.now();
  const lotesLanzados = new Set();
  let n = 0;
  for (const a of albaranes || []) {
    try {
      if (a.estado === ESTADOS.PENDIENTE_SEPARACION && lotesLanzados.has(a.loteId)) continue;
      const estado = await tomarParaReintento(a, ahoraMs);
      if (!estado) continue;
      n += 1;
      if (estado === ESTADOS.PENDIENTE_SEPARACION) lotesLanzados.add(a.loteId);
    } catch (err) {
      console.warn('[albaranes/lectura] No se pudo reintentar', a?.albaranId, ':', err?.message || err);
    }
  }
  try {
    const candidatos = Array.isArray(ctx.lotesPorRevisar)
      ? ctx.lotesPorRevisar
      : (albaranes || []).map((a) => a?.loteId);
    const otros = [...new Set(candidatos.filter(Boolean))].filter((id) => !lotesLanzados.has(id));
    for (const lote of await batchGetLotes(otros)) {
      if (loteCortado(lote, ahoraMs)) lanzarLote(lote.loteId);
    }
  } catch (err) {
    console.warn('[albaranes/lectura] No se pudieron revisar los lotes cortados:', err?.message || err);
  }
  return n;
}
