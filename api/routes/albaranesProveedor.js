/**
 * Albaranes de proveedor (subida, lectura, vínculo con pedido, revisión y envío a Ágora).
 * Contrato en docs/tasks/albaranes-proveedor-plan-c.md, el vínculo en el plan D
 * y la revisión frente al pedido en docs/tasks/albaranes-proveedor-plan-e.md.
 *
 * Permisos:
 *  - albaranes.ver
 *  - albaranes.subir
 *  - albaranes.confirmar (escribe en Ágora; incluye la confirmación rápida en lote
 *    y cancelar un envío que se quedó en `enviando`)
 *  - albaranes.configurar
 *  - ajustes.sincronizaciones.pedidos_proveedor (tarjeta de Ajustes → Sincronizaciones)
 *
 * Primero el permiso; después el alcance por almacén con `permiteAlmacen`, con
 * el almacén del lote o del albarán (403 con `MENSAJE_SIN_ACCESO_LOCAL`).
 * Solo la confirmación (plan F, `albaranes.confirmar`) escribe en Ágora.
 */
import crypto from 'node:crypto';
import { Router } from 'express';
import { requireAnyPermission, requirePermission } from '../middleware/auth.js';
import { mensajeSeguro, responderError } from '../lib/http/responderError.js';
import { MENSAJE_SIN_ACCESO_LOCAL } from '../lib/alcance.js';
import { permiteAlmacen } from '../lib/alcanceAlmacenes.js';
import { buildMapaLocalAlmacen } from '../lib/mia/localAlmacen.js';
import { multerPerfil, validarSubidas } from '../lib/seguridad/subidas.js';
import { cargarContextoAcceso } from '../lib/tasks/acceso.js';
import { contarPaginasPdf } from '../lib/documentos/pdfTexto.js';
import { normalizeCif } from '../lib/empresaCif.js';
import { diaIso } from '../lib/clavesIndice.js';
import { leerConfigAlbaranes } from '../lib/albaranes/config.js';
import { ESTADOS_VINCULO, itemsPedido, sincronizarPedidosProveedor } from '../lib/albaranes/syncPedidos.js';
import { aPedidoVista, getPedido, leerEstadoSync } from '../lib/albaranes/pedidosCopia.js';
import { vistaCandidato } from '../lib/albaranes/vistaCandidato.js';
import {
  MENSAJE_CAMBIADO,
  MENSAJE_ESTADO,
  aplicarVinculoManual,
  proponerVinculo,
  quitarLineasPrecargadas,
  rehacerPropuestas,
} from '../lib/albaranes/propuesta.js';
import {
  MENSAJE_DEMASIADAS,
  diaEnCache,
  filtrarBusqueda,
  pedidosAgoraDelDia,
  permitirBusqueda,
} from '../lib/albaranes/busquedaAgora.js';
import {
  ESTADOS,
  ESTADOS_EDITABLES,
  ESTADOS_LOTE,
  LISTA_ESTADOS,
  esConflicto,
  hoyMadrid,
  transicionAlbaran,
} from '../lib/albaranes/estados.js';
import {
  SK_META,
  TIPO_LOTE,
  clavesAlbaranMeta,
  normalizeSupplierId,
  normalizeWarehouseId,
  pkLote,
  pkPedido,
} from '../lib/albaranes/keys.js';
import { batchGetTodos } from '../lib/dynamo/lotes.js';
import { tables } from '../lib/db.js';
import {
  claveMiniatura,
  claveOriginal,
  clavePagina,
  subir,
  urlFirmada,
} from '../lib/albaranes/s3.js';
import {
  claveRef,
  loteEditable,
  paginasQuitadas,
  todasLasPaginas,
  validarNuevaSeparacion,
} from '../lib/albaranes/separacion.js';
import {
  aDetalle,
  aLoteResumen,
  aResumen,
  aplicarSeparacion,
  batchGetAlbaranes,
  batchGetLotes,
  borrarAlbaran,
  borrarLineas,
  crearLote,
  getAlbaran,
  getIncidencias,
  getLineas,
  getLote,
  itemAlbaranMeta,
  listarBandeja,
  recalcularContadoresLote,
} from '../lib/albaranes/store.js';
import {
  MAX_PAGINAS_LOTE,
  lanzarLectura,
  lanzarLote,
  reintentarAlbaran,
  reintentarAtascados,
  volverALeer,
} from '../lib/albaranes/lectura.js';
import { empresaPorCif, proveedoresAgora, resolverProveedor } from '../lib/albaranes/proveedor.js';
import { guardarEquivalencia } from '../lib/albaranes/equivalencias.js';
import {
  MAX_DESCARTAR,
  albaranesDelLote,
  descartarAlbaranes,
  errorMotivoDescarte,
  recuperarAlbaran,
} from '../lib/albaranes/descartar.js';
import {
  MAX_CAMBIAR_ALMACEN,
  cambiarAlmacenAlbaranes,
  planCambioAlmacen,
} from '../lib/albaranes/cambiarAlmacen.js';
import {
  actualizarIncidencia,
  aIncidencia,
  borrarIncidencia,
  crearIncidencia,
} from '../lib/albaranes/incidencias.js';
import {
  ESTADOS_REVISION,
  MENSAJE_REVISION,
  aplicarRevision,
  calcularVista,
} from '../lib/albaranes/revision.js';
import { MAX_LOTE, confirmableVista, confirmarAlbaran, liberarEnvio } from '../lib/albaranes/confirmar.js';

const router = Router();

const BASE = '/albaranes-proveedor';
const MAX_ARCHIVOS = 10;
const LIMITE_POR_DEFECTO = 50;
const LIMITE_MAXIMO = 200;
const MENSAJE_ALBARAN_NO_ENCONTRADO = 'Albarán no encontrado';
const MENSAJE_LOTE_NO_ENCONTRADO = 'Lote no encontrado';

/** Lo que se borra al volver a leer un albarán tras cambiar sus páginas. */
const CAMPOS_LECTURA = [
  'cifLeido',
  'proveedorNombreLeido',
  'numeroProveedor',
  'numeroProveedorNorm',
  'fechaProveedor',
  'totalesLeidos',
  'iaUsada',
  'avisos',
  'numAvisos',
  'motivoError',
  'faseError',
  'intentos',
];
const CAMPOS_PROVEEDOR = ['supplierId', 'proveedorNombre', 'empresaId'];
/** Lo que se borra del vínculo al releer (el pedido, solo si no es manual). */
const CAMPOS_VINCULO = [
  'candidatos',
  'numCandidatos',
  'duplicado',
  'duplicadoComprobadoEn',
  'vinculoCalculadoEn',
  'lineasPrecargadas',
  'sinPedido',
];
/** Días hacia atrás y hacia delante que admite el buscador de pedidos en Ágora. */
const DIAS_BUSQUEDA_ATRAS = 365;
const DIAS_BUSQUEDA_DELANTE = 7;

function sinAcceso(res) {
  return res.status(403).json({ error: MENSAJE_SIN_ACCESO_LOCAL });
}

function idValido(valor) {
  const s = String(valor ?? '');
  return /^[A-Za-z0-9-]{1,64}$/.test(s) ? s : '';
}

function warehouseIdValido(valor) {
  const wid = normalizeWarehouseId(valor);
  return wid && wid !== '000000' ? wid : '';
}

function sumarDias(dia, n) {
  const [y, m, d] = dia.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** `YYYY-MM-DD` entre hoy − 365 y hoy + 7 (Madrid); '' si no. */
function diaBusquedaValido(valor) {
  const s = String(valor ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || diaIso(s) !== s) return '';
  const hoy = hoyMadrid();
  return s >= sumarDias(hoy, -DIAS_BUSQUEDA_ATRAS) && s <= sumarDias(hoy, DIAS_BUSQUEDA_DELANTE) ? s : '';
}

function usuarioId(req) {
  return String(req.user?.sub ?? req.user?.id_usuario ?? '');
}

// ─── Vistas ───

async function paginasVista(lote, refs) {
  const leidas = new Map((lote?.paginasLeidas || []).map((p) => [claveRef(p), p]));
  return Promise.all((refs || []).map(async (r) => {
    const p = leidas.get(claveRef(r));
    return {
      archivo: r.archivo,
      pagina: r.pagina,
      miniaturaUrl: p ? await urlFirmada(claveMiniatura(lote.loteId, r.archivo, r.pagina)) : null,
      imagenUrl: p ? await urlFirmada(clavePagina(lote.loteId, r.archivo, r.pagina)) : null,
      cif: p?.cif ?? null,
      numero: p?.numero ?? null,
      fecha: p?.fecha ?? null,
      ocr: p ? p.ocr === true : null,
    };
  }));
}

async function vistaLote(lote) {
  const albaranes = await batchGetAlbaranes((lote.separacion || []).map((g) => g.albaranId));
  const archivos = await Promise.all((lote.archivos || []).map(async (a, indice) => ({
    indice,
    nombre: a.nombre,
    tipo: a.tipo,
    bytes: a.bytes,
    paginas: a.paginas,
    url: await urlFirmada(a.clave),
  })));
  return {
    lote: {
      ...aLoteResumen(lote, albaranes),
      version: lote.actualizadoEn,
      archivos,
      separacion: (lote.separacion || []).map((g) => ({
        albaranId: g.albaranId,
        paginas: (g.paginas || []).map((r) => ({ archivo: r.archivo, pagina: r.pagina })),
      })),
      paginasQuitadas: paginasQuitadas(lote),
      editable: loteEditable(lote, albaranes),
    },
    albaranes: albaranes.map(aResumen),
    paginas: await paginasVista(lote, todasLasPaginas(lote)),
  };
}

/** Lote por id con permiso de almacén; responde 404/403 y devuelve `null` si no sigue. */
async function loteConAcceso(req, res) {
  const id = idValido(req.params.loteId);
  const lote = id ? await getLote(id) : null;
  if (!lote) {
    res.status(404).json({ error: MENSAJE_LOTE_NO_ENCONTRADO });
    return null;
  }
  if (!(await permiteAlmacen(req, lote.warehouseId))) {
    sinAcceso(res);
    return null;
  }
  return lote;
}

async function albaranConAcceso(req, res) {
  const id = idValido(req.params.albaranId);
  const meta = id ? await getAlbaran(id) : null;
  if (!meta) {
    res.status(404).json({ error: MENSAJE_ALBARAN_NO_ENCONTRADO });
    return null;
  }
  if (!(await permiteAlmacen(req, meta.warehouseId))) {
    sinAcceso(res);
    return null;
  }
  return meta;
}

// ─── Sincronización de pedidos (checkpoint B) ───

router.post(
  `${BASE}/pedidos/sync`,
  requireAnyPermission('ajustes.sincronizaciones.pedidos_proveedor', 'albaranes.configurar'),
  async (req, res) => {
    try {
      const result = await sincronizarPedidosProveedor({
        rehacerPropuestas,
        reintentarLecturas: reintentarAtascados,
      });
      req.log?.info?.(
        { ...result, errores: result.errores?.length },
        '[albaranes-proveedor/pedidos/sync] Completado',
      );
      if (!result.ok) return res.status(502).json(result);
      return res.json(result);
    } catch (err) {
      return responderError(res, err, {
        mensaje: 'Error sincronizando pedidos a proveedor',
        status: 502,
        extra: { ok: false },
      });
    }
  },
);

// ─── Subida ───

const multerArchivos = multerPerfil('documento', { maxFicheros: MAX_ARCHIVOS }).array('archivos', MAX_ARCHIVOS);

function recibirArchivos(req, res, next) {
  multerArchivos(req, res, (err) => {
    if (!err) return next();
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ error: 'Un archivo supera el tamaño máximo (20 MB)' });
    }
    if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') {
      return res.status(400).json({ error: `Como máximo ${MAX_ARCHIVOS} archivos por lote` });
    }
    return res.status(400).json({ error: 'No se ha podido recibir la subida' });
  });
}

async function comprobarAlmacenSubida(req, res, next) {
  try {
    const wid = warehouseIdValido(req.body?.warehouseId);
    if (!wid) return res.status(400).json({ error: 'warehouseId es obligatorio' });
    if (!(await permiteAlmacen(req, wid))) return sinAcceso(res);
    req.albaranesWarehouseId = wid;
    return next();
  } catch (err) {
    return responderError(res, err, { mensaje: 'Error comprobando el almacén' });
  }
}

function nombreArchivo(f, i) {
  const n = String(f?.originalname ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 200);
  return n || `archivo-${i + 1}`;
}

router.post(
  `${BASE}/lotes`,
  requirePermission('albaranes.subir'),
  recibirArchivos,
  comprobarAlmacenSubida,
  validarSubidas('documento'),
  async (req, res) => {
    try {
      const files = Array.isArray(req.files) ? req.files : [];
      if (files.length === 0) return res.status(400).json({ error: 'No se recibió ningún archivo' });

      const archivosInfo = [];
      for (let i = 0; i < files.length; i += 1) {
        const f = files[i];
        let paginas = 1;
        if (f.mimetype === 'application/pdf') {
          try {
            paginas = await contarPaginasPdf(f.buffer);
          } catch {
            return res.status(400).json({ error: `El PDF «${nombreArchivo(f, i)}» está protegido o dañado` });
          }
          if (!Number.isInteger(paginas) || paginas < 1) {
            return res.status(400).json({ error: `El PDF «${nombreArchivo(f, i)}» no tiene páginas` });
          }
        }
        archivosInfo.push({ f, paginas });
      }
      const numPaginas = archivosInfo.reduce((s, a) => s + a.paginas, 0);
      if (numPaginas > MAX_PAGINAS_LOTE) {
        return res.status(400).json({ error: `Como máximo ${MAX_PAGINAS_LOTE} páginas por lote (hay ${numPaginas})` });
      }

      const warehouseId = req.albaranesWarehouseId;
      const loteId = crypto.randomUUID();
      const archivos = archivosInfo.map(({ f, paginas }, i) => ({
        clave: claveOriginal(loteId, i, f.extDetectada),
        nombre: nombreArchivo(f, i),
        tipo: f.mimetype,
        bytes: f.buffer.length,
        paginas,
      }));
      for (let i = 0; i < archivos.length; i += 1) {
        await subir(archivos[i].clave, archivosInfo[i].f.buffer, archivos[i].tipo);
      }

      const ahora = new Date().toISOString();
      const ctx = await cargarContextoAcceso(req.user).catch(() => null);
      const creadoPor = String(req.user?.sub ?? req.user?.id_usuario ?? '');
      const creadoPorNombre = ctx?.nombre || String(req.user?.email ?? '');
      const base = { loteId, warehouseId };
      const marcadores = archivos.map((a, archivo) => itemAlbaranMeta(base, {
        albaranId: crypto.randomUUID(),
        paginas: Array.from({ length: a.paginas }, (_, k) => ({ archivo, pagina: k + 1 })),
        estado: ESTADOS.PENDIENTE_SEPARACION,
        ahora,
        fechaAlbaran: hoyMadrid(),
      }));
      const lote = {
        PK: pkLote(loteId),
        SK: SK_META,
        tipo: TIPO_LOTE,
        loteId,
        warehouseId,
        creadoPor,
        ...(creadoPorNombre && { creadoPorNombre }),
        creadoEn: ahora,
        actualizadoEn: ahora,
        estado: ESTADOS_LOTE.SUBIDO,
        archivos,
        numPaginas,
        numAlbaranes: marcadores.length,
        numLeidos: 0,
        numError: 0,
        separacion: marcadores.map((m) => ({ albaranId: m.albaranId, paginas: m.paginas })),
        paginasLeidas: [],
      };
      await crearLote(lote, marcadores);
      res.status(202).json({
        ok: true,
        loteId,
        lote: aLoteResumen(lote, marcadores),
        albaranes: marcadores.map(aResumen),
      });
      lanzarLote(loteId);
      return undefined;
    } catch (err) {
      return responderError(res, err, { mensaje: 'Error subiendo los albaranes' });
    }
  },
);

// ─── Bandeja ───

router.get(`${BASE}/albaranes`, requirePermission('albaranes.ver'), async (req, res) => {
  try {
    const wid = warehouseIdValido(req.query.warehouseId);
    if (!wid) return res.status(400).json({ error: 'warehouseId es obligatorio' });
    const estados = String(req.query.estado ?? '').split(',').map((e) => e.trim()).filter(Boolean);
    if (estados.some((e) => !LISTA_ESTADOS.includes(e))) {
      return res.status(400).json({ error: 'Estado no válido' });
    }
    const n = Number.parseInt(String(req.query.limite ?? ''), 10);
    const limite = Number.isFinite(n) && n >= 1 ? Math.min(n, LIMITE_MAXIMO) : LIMITE_POR_DEFECTO;
    if (!(await permiteAlmacen(req, wid))) return sinAcceso(res);
    const cursor = req.query.cursor ? String(req.query.cursor) : null;

    const pagina = await listarBandeja({ warehouseId: wid, estados: [...new Set(estados)], limite, cursor });
    const loteIds = [...new Set(pagina.albaranes.map((a) => a.loteId).filter(Boolean))];
    const lotes = {};
    for (const l of await batchGetLotes(loteIds)) lotes[l.loteId] = aLoteResumen(l);
    return res.json({ albaranes: pagina.albaranes.map(aResumen), cursor: pagina.cursor, lotes });
  } catch (err) {
    return responderError(res, err, { mensaje: 'Error listando albaranes' });
  }
});

router.get(`${BASE}/almacenes`, requirePermission('albaranes.ver'), async (req, res) => {
  try {
    const mapa = await buildMapaLocalAlmacen();
    const almacenes = [];
    for (const a of mapa.almacenes) {
      if (await permiteAlmacen(req, a.id)) almacenes.push({ warehouseId: a.id, nombre: a.nombre });
    }
    almacenes.sort((x, y) => x.nombre.localeCompare(y.nombre, 'es'));
    return res.json({ almacenes });
  } catch (err) {
    return responderError(res, err, { mensaje: 'Error listando almacenes' });
  }
});

// ─── Lote ───

router.get(`${BASE}/lotes/:loteId`, requirePermission('albaranes.ver'), async (req, res) => {
  try {
    const lote = await loteConAcceso(req, res);
    if (!lote) return undefined;
    return res.json(await vistaLote(lote));
  } catch (err) {
    return responderError(res, err, { mensaje: 'Error leyendo el lote' });
  }
});

router.put(`${BASE}/lotes/:loteId/separacion`, requirePermission('albaranes.subir'), async (req, res) => {
  try {
    const lote = await loteConAcceso(req, res);
    if (!lote) return undefined;
    const version = req.body?.version;
    if (typeof version !== 'string' || !version) {
      return res.status(400).json({ error: 'Falta la versión del lote' });
    }
    if (version !== lote.actualizadoEn) {
      return res.status(409).json({ error: 'El lote ha cambiado mientras lo editabas: recárgalo' });
    }
    const albaranes = await batchGetAlbaranes((lote.separacion || []).map((g) => g.albaranId));
    const r = validarNuevaSeparacion(lote, albaranes, req.body?.grupos);
    if (r.cambiados.length === 0 && r.nuevos.length === 0 && r.borrados.length === 0) {
      return res.json(await vistaLote(lote));
    }

    const porId = new Map(albaranes.map((a) => [a.albaranId, a]));
    const ahora = new Date().toISOString();
    const nuevosIds = new Map(r.nuevos.map((i) => [i, crypto.randomUUID()]));
    const separacion = r.grupos.map((g, i) => ({ albaranId: g.albaranId ?? nuevosIds.get(i), paginas: g.paginas }));
    const paginasDe = new Map(separacion.map((g) => [g.albaranId, g.paginas]));

    const actualizar = r.cambiados.map((id) => {
      const a = porId.get(id);
      const manual = a?.proveedorManual === true;
      return {
        albaranId: id,
        estadoVisto: a.estado,
        set: { estado: ESTADOS.LEYENDO, leyendoDesde: ahora, paginas: paginasDe.get(id), actualizadoEn: ahora },
        remove: [
          ...CAMPOS_LECTURA,
          ...(manual ? [] : CAMPOS_PROVEEDOR),
          ...CAMPOS_VINCULO,
          ...(a?.pedido?.manual === true ? [] : ['pedido']),
        ],
        claves: { set: {}, remove: ['gsi_doc_proveedor'] },
      };
    });
    const crear = r.nuevos.map((i) => itemAlbaranMeta(lote, {
      albaranId: nuevosIds.get(i),
      paginas: r.grupos[i].paginas,
      estado: ESTADOS.LEYENDO,
      leyendoDesde: ahora,
      ahora,
      fechaAlbaran: hoyMadrid(new Date(lote.creadoEn || ahora)),
    }));
    const borrar = r.borrados
      .filter((id) => porId.has(id))
      .map((id) => ({ albaranId: id, estadoVisto: porId.get(id).estado }));

    await aplicarSeparacion({
      lote,
      version,
      set: { separacion, numAlbaranes: separacion.length, actualizadoEn: ahora },
      actualizar,
      crear,
      borrar,
    });
    for (const id of r.cambiados) await borrarLineas(id);
    for (const b of borrar) await borrarAlbaran(b.albaranId);
    await recalcularContadoresLote(lote.loteId);
    for (const id of [...r.cambiados, ...nuevosIds.values()]) lanzarLectura(id, ahora);

    return res.json(await vistaLote(await getLote(lote.loteId)));
  } catch (err) {
    return responderError(res, err, { mensaje: 'Error guardando la separación' });
  }
});

// ─── Albarán ───

/** Pedido vinculado tal como está en la copia; `null` si no hay o no se encuentra. */
async function datosPedido(meta) {
  if (!meta.pedido?.serie) return { vista: null, pedido: null, noEncontrado: false };
  try {
    const [p, estadoSync] = await Promise.all([getPedido(meta.pedido.serie, meta.pedido.numero), leerEstadoSync()]);
    return {
      vista: p ? aPedidoVista(p.meta, p.lineas, estadoSync) : null,
      pedido: p,
      noEncontrado: !p,
    };
  } catch (err) {
    console.warn('[albaranes-proveedor] No se pudo leer el pedido vinculado de', meta.albaranId, ':', err?.message || err);
    return { vista: null, pedido: null, noEncontrado: true };
  }
}

/** Cuerpo de `GET /albaranes/:albaranId` (también la respuesta de la revisión y del vínculo). */
async function vistaAlbaran(meta) {
  const [lote, lineas, config, incidencias, pedido] = await Promise.all([
    getLote(meta.loteId),
    getLineas(meta.albaranId),
    leerConfigAlbaranes(),
    getIncidencias(meta.albaranId),
    datosPedido(meta),
  ]);
  const revision = await calcularVista(meta, lineas, {
    config,
    pedido: pedido.pedido,
    pedidoNoEncontrado: pedido.noEncontrado && meta.sinPedido !== true,
  });
  return {
    albaran: aDetalle(meta, { config }),
    lineas: revision.lineas,
    paginas: lote ? await paginasVista(lote, meta.paginas || []) : [],
    lote: { loteId: meta.loteId, estado: lote?.estado ?? null },
    pedidoVinculado: pedido.vista,
    incidencias: incidencias.map(aIncidencia),
    faltas: revision.faltas,
    comparacion: revision.comparacion,
    confirmable: confirmableVista(meta, lineas, pedido.pedido, {
      pedidoNoEncontrado: pedido.noEncontrado && meta.sinPedido !== true,
    }),
  };
}

/** 400 si falta la versión; 409 si no coincide o el estado no es editable. `true` si ya respondió. */
function conflictoRevision(meta, version, res) {
  if (typeof version !== 'string' || !version) {
    res.status(400).json({ error: 'Falta la versión del albarán' });
    return true;
  }
  if (version !== meta.actualizadoEn || !ESTADOS_REVISION.includes(meta.estado)) {
    res.status(409).json({ error: MENSAJE_REVISION });
    return true;
  }
  return false;
}

router.get(`${BASE}/albaranes/:albaranId`, requirePermission('albaranes.ver'), async (req, res) => {
  try {
    const meta = await albaranConAcceso(req, res);
    if (!meta) return undefined;
    return res.json(await vistaAlbaran(meta));
  } catch (err) {
    return responderError(res, err, { mensaje: 'Error leyendo el albarán' });
  }
});

// ─── Vínculo con el pedido ───

const MODOS_VINCULO = ['pedido', 'sin_pedido', 'auto'];

router.put(`${BASE}/albaranes/:albaranId/vinculo`, requirePermission('albaranes.subir'), async (req, res) => {
  try {
    const meta = await albaranConAcceso(req, res);
    if (!meta) return undefined;
    const body = req.body || {};
    if (typeof body.version !== 'string' || !body.version) {
      return res.status(400).json({ error: 'Falta la versión del albarán' });
    }
    if (!MODOS_VINCULO.includes(body.modo)) return res.status(400).json({ error: 'Modo de vínculo no válido' });
    const eleccion = { modo: body.modo };
    if (body.modo === 'pedido') {
      eleccion.serie = String(body.serie ?? '').trim();
      eleccion.numero = Number(body.numero);
      if (!pkPedido(eleccion.serie, body.numero) || !Number.isInteger(eleccion.numero)) {
        return res.status(400).json({ error: 'Indica la serie y el número del pedido' });
      }
      if (body.dia != null && body.dia !== '') {
        eleccion.dia = diaBusquedaValido(body.dia);
        if (!eleccion.dia) return res.status(400).json({ error: 'Día no válido: entre hace un año y dentro de 7 días' });
      }
    }
    if (body.version !== meta.actualizadoEn) {
      return res.status(409).json({ error: 'El albarán ha cambiado mientras lo editabas: recárgalo' });
    }
    if (!ESTADOS_VINCULO.includes(meta.estado)) return res.status(409).json({ error: MENSAJE_ESTADO });
    if (eleccion.dia && !diaEnCache(eleccion.dia) && !(await getPedido(eleccion.serie, eleccion.numero))
      && !permitirBusqueda(usuarioId(req))) {
      return res.status(429).json({ error: MENSAJE_DEMASIADAS });
    }
    const r = await aplicarVinculoManual(meta, eleccion, req.user);
    const vista = await vistaAlbaran(await getAlbaran(meta.albaranId));
    return res.json(r?.aviso ? { ...vista, aviso: r.aviso } : vista);
  } catch (err) {
    if (esConflicto(err)) return res.status(409).json({ error: MENSAJE_CAMBIADO });
    return responderError(res, err, { mensaje: 'Error guardando el vínculo con el pedido' });
  }
});

router.post(
  `${BASE}/albaranes/:albaranId/vinculo/recalcular`,
  requirePermission('albaranes.subir'),
  async (req, res) => {
    try {
      const meta = await albaranConAcceso(req, res);
      if (!meta) return undefined;
      if (!ESTADOS_VINCULO.includes(meta.estado)) return res.status(409).json({ error: MENSAJE_ESTADO });
      const r = await proponerVinculo(meta.albaranId, { origen: 'recalcular', meta });
      if (!r.ok) return res.status(409).json({ error: MENSAJE_CAMBIADO });
      return res.json(await vistaAlbaran(await getAlbaran(meta.albaranId)));
    } catch (err) {
      return responderError(res, err, { mensaje: 'Error calculando el vínculo con el pedido' });
    }
  },
);

router.get(
  `${BASE}/albaranes/:albaranId/pedidos-agora`,
  requirePermission('albaranes.subir'),
  async (req, res) => {
    try {
      const meta = await albaranConAcceso(req, res);
      if (!meta) return undefined;
      const dia = diaBusquedaValido(req.query.dia);
      if (!dia) return res.status(400).json({ error: 'Día no válido: entre hace un año y dentro de 7 días' });
      const todos = String(req.query.todos ?? '') === '1';
      const supplierId = normalizeSupplierId(meta.supplierId);
      const filtradoPorProveedor = !todos && Boolean(supplierId);
      if (!diaEnCache(dia) && !permitirBusqueda(usuarioId(req))) {
        return res.status(429).json({ error: MENSAJE_DEMASIADAS });
      }
      let brutos;
      try {
        brutos = await pedidosAgoraDelDia(dia);
      } catch (err) {
        return responderError(res, err, { mensaje: 'No se ha podido consultar Ágora', status: 502 });
      }
      const ahora = new Date().toISOString();
      const convertidos = brutos.map((po) => itemsPedido(po, dia, ahora)).filter(Boolean);
      const filtrados = filtrarBusqueda(convertidos, {
        warehouseId: meta.warehouseId,
        supplierId,
        todos: !filtradoPorProveedor,
      });
      const enCopia = new Set((await batchGetTodos(
        tables.pedidosProveedorAgora,
        filtrados.map((p) => ({ PK: p.meta.PK, SK: SK_META })),
        { projection: 'PK' },
      )).map((it) => it.PK));
      const pedidos = filtrados
        .map(({ meta: m }) => ({
          serie: m.serie,
          numero: m.numero,
          fecha: m.fecha,
          status: m.status || null,
          supplierId: m.supplierId || null,
          supplierName: m.supplierName || null,
          warehouseId: m.warehouseId,
          numLineas: m.numLineas,
          importe: m.importe,
          pendiente: m.pendiente === true,
          enCopia: enCopia.has(m.PK),
        }))
        .sort((a, b) => String(a.serie).localeCompare(String(b.serie)) || a.numero - b.numero);
      return res.json({ dia, filtradoPorProveedor, pedidos });
    } catch (err) {
      return responderError(res, err, { mensaje: 'Error buscando pedidos en Ágora' });
    }
  },
);

router.get(
  `${BASE}/albaranes/:albaranId/pedido-copia`,
  requirePermission('albaranes.ver'),
  async (req, res) => {
    try {
      const meta = await albaranConAcceso(req, res);
      if (!meta) return undefined;
      const serie = String(req.query.serie ?? '').trim();
      const numero = Number(req.query.numero);
      if (!pkPedido(serie, numero)) {
        return res.status(400).json({ error: 'Indica la serie y el número del pedido' });
      }
      return res.json(await vistaCandidato(meta.albaranId, serie, numero));
    } catch (err) {
      return responderError(res, err, { mensaje: 'Error leyendo el pedido de la copia' });
    }
  },
);

router.get(
  `${BASE}/albaranes/:albaranId/proveedores-candidatos`,
  requirePermission('albaranes.subir'),
  async (req, res) => {
    try {
      const meta = await albaranConAcceso(req, res);
      if (!meta) return undefined;
      const r = await resolverProveedor(meta.cifLeido);
      return res.json({
        cifLeido: meta.cifLeido || null,
        motivo: r.motivo,
        candidatos: r.candidatos.map((c) => ({
          supplierId: c.supplierId,
          nombre: c.nombre,
          cif: c.cif,
          origen: c.origen,
          empresaId: c.empresaId ?? null,
        })),
      });
    } catch (err) {
      return responderError(res, err, { mensaje: 'Error buscando proveedores' });
    }
  },
);

router.put(`${BASE}/albaranes/:albaranId/proveedor`, requirePermission('albaranes.subir'), async (req, res) => {
  try {
    const meta = await albaranConAcceso(req, res);
    if (!meta) return undefined;
    const supplierId = normalizeSupplierId(req.body?.supplierId);
    if (!supplierId) return res.status(400).json({ error: 'Indica el proveedor' });
    if (!ESTADOS_EDITABLES.includes(meta.estado)) {
      return res.status(409).json({ error: 'El albarán no se puede editar en este estado' });
    }
    const proveedor = (await proveedoresAgora()).find((p) => p.supplierId === supplierId);
    if (!proveedor) return res.status(400).json({ error: 'El proveedor no existe en Ágora' });
    const empresa = proveedor.cif ? await empresaPorCif(proveedor.cif) : null;

    const avisos = (Array.isArray(meta.avisos) ? meta.avisos : []).filter((a) => !String(a?.tipo).startsWith('proveedor_'));
    // Un pedido de otro proveedor se quita aunque fuera manual.
    const quitarPedido = Boolean(meta.pedido) && normalizeSupplierId(meta.pedido.supplierId) !== supplierId;
    const ok = await transicionAlbaran(meta.albaranId, {
      desde: meta.estado,
      actualizadoEn: meta.actualizadoEn,
      set: {
        supplierId,
        proveedorManual: true,
        avisos,
        numAvisos: avisos.length,
        ...(proveedor.nombre && { proveedorNombre: proveedor.nombre }),
        ...(empresa?.empresaId && { empresaId: empresa.empresaId }),
        ...(quitarPedido && meta.estado === ESTADOS.CON_DIFERENCIAS && { estado: ESTADOS.PARA_REVISAR }),
      },
      remove: [
        ...(proveedor.nombre ? [] : ['proveedorNombre']),
        ...(empresa?.empresaId ? [] : ['empresaId']),
        ...(quitarPedido ? ['pedido'] : []),
        // «Sin pedido» se eligió para el proveedor anterior: decide la propuesta.
        'sinPedido',
      ],
      claves: clavesAlbaranMeta({
        warehouseId: meta.warehouseId,
        creadoEn: meta.creadoEn,
        supplierId,
        numeroProveedor: meta.numeroProveedor,
        estado: meta.estado,
      }),
    });
    if (!ok) return res.status(409).json({ error: 'El albarán ha cambiado: recárgalo' });
    // El proveedor ya está guardado: lo que sigue no hace fallar la petición.
    try {
      if (quitarPedido) {
        const tras = await getAlbaran(meta.albaranId);
        if (tras && !(await quitarLineasPrecargadas(tras))) {
          console.warn('[albaranes-proveedor] El albarán cambió al quitar las líneas precargadas:', meta.albaranId);
        }
      }
      await proponerVinculo(meta.albaranId, { origen: 'proveedor' });
    } catch (err) {
      console.warn('[albaranes-proveedor] No se pudo proponer el pedido tras cambiar el proveedor:', err?.message || err);
    }
    return res.json({ ok: true, albaran: aResumen(await getAlbaran(meta.albaranId)) });
  } catch (err) {
    return responderError(res, err, { mensaje: 'Error guardando el proveedor' });
  }
});

router.post(`${BASE}/albaranes/:albaranId/reintentar`, requirePermission('albaranes.subir'), async (req, res) => {
  try {
    const meta = await albaranConAcceso(req, res);
    if (!meta) return undefined;
    const estado = await reintentarAlbaran(meta.albaranId, meta);
    return res.status(202).json({ ok: true, albaranId: meta.albaranId, estado });
  } catch (err) {
    if (esConflicto(err)) return res.status(409).json({ error: 'El albarán ha cambiado: recárgalo' });
    return responderError(res, err, { mensaje: 'Error reintentando la lectura' });
  }
});

router.post(`${BASE}/albaranes/:albaranId/releer`, requirePermission('albaranes.subir'), async (req, res) => {
  try {
    const meta = await albaranConAcceso(req, res);
    if (!meta) return undefined;
    if (typeof req.body?.version === 'string' && req.body.version !== meta.actualizadoEn) {
      return res.status(409).json({ error: 'El albarán ha cambiado: recárgalo' });
    }
    const estado = await volverALeer(meta);
    return res.status(202).json({ ok: true, albaranId: meta.albaranId, estado });
  } catch (err) {
    if (esConflicto(err)) return res.status(409).json({ error: 'El albarán ha cambiado: recárgalo' });
    return responderError(res, err, { mensaje: 'Error volviendo a leer el albarán' });
  }
});

// ─── Revisión (checkpoint E) ───

router.put(`${BASE}/albaranes/:albaranId/revision`, requirePermission('albaranes.subir'), async (req, res) => {
  try {
    const meta = await albaranConAcceso(req, res);
    if (!meta) return undefined;
    if (conflictoRevision(meta, req.body?.version, res)) return undefined;
    const r = await aplicarRevision(meta, req.body, usuarioId(req));
    if (!r.ok) return res.status(409).json({ error: MENSAJE_REVISION });
    return res.json(await vistaAlbaran(await getAlbaran(meta.albaranId)));
  } catch (err) {
    return responderError(res, err, { mensaje: 'Error guardando la revisión' });
  }
});

router.post(`${BASE}/albaranes/:albaranId/incidencias`, requirePermission('albaranes.subir'), async (req, res) => {
  try {
    const meta = await albaranConAcceso(req, res);
    if (!meta) return undefined;
    if (conflictoRevision(meta, req.body?.version, res)) return undefined;
    const ok = await crearIncidencia(meta, req.body, usuarioId(req), ESTADOS_REVISION);
    if (!ok) return res.status(409).json({ error: MENSAJE_REVISION });
    return res.json(await vistaAlbaran(await getAlbaran(meta.albaranId)));
  } catch (err) {
    return responderError(res, err, { mensaje: 'Error guardando la incidencia' });
  }
});

router.patch(`${BASE}/albaranes/:albaranId/incidencias/:n`, requirePermission('albaranes.subir'), async (req, res) => {
  try {
    const meta = await albaranConAcceso(req, res);
    if (!meta) return undefined;
    if (conflictoRevision(meta, req.body?.version, res)) return undefined;
    const ok = await actualizarIncidencia(meta, req.params.n, req.body, usuarioId(req), ESTADOS_REVISION);
    if (!ok) return res.status(409).json({ error: MENSAJE_REVISION });
    return res.json(await vistaAlbaran(await getAlbaran(meta.albaranId)));
  } catch (err) {
    return responderError(res, err, { mensaje: 'Error guardando la incidencia' });
  }
});

router.delete(`${BASE}/albaranes/:albaranId/incidencias/:n`, requirePermission('albaranes.subir'), async (req, res) => {
  try {
    const meta = await albaranConAcceso(req, res);
    if (!meta) return undefined;
    if (conflictoRevision(meta, req.body?.version, res)) return undefined;
    const ok = await borrarIncidencia(meta, req.params.n, ESTADOS_REVISION);
    if (!ok) return res.status(409).json({ error: MENSAJE_REVISION });
    return res.json(await vistaAlbaran(await getAlbaran(meta.albaranId)));
  } catch (err) {
    return responderError(res, err, { mensaje: 'Error borrando la incidencia' });
  }
});

router.put(`${BASE}/albaranes/:albaranId/equivalencia`, requirePermission('albaranes.subir'), async (req, res) => {
  try {
    const meta = await albaranConAcceso(req, res);
    if (!meta) return undefined;
    const equivalencia = await guardarEquivalencia({
      supplierId: meta.supplierId,
      descripcion: req.body?.descripcion,
      codigo: req.body?.codigo,
      productId: req.body?.productId,
      purchaseUnitId: req.body?.purchaseUnitId,
      usuarioId: usuarioId(req),
    });
    return res.json({ equivalencia });
  } catch (err) {
    return responderError(res, err, { mensaje: 'Error guardando la equivalencia' });
  }
});

// ─── Descarte ───

function motivoDelCuerpo(body) {
  const motivo = typeof body?.motivo === 'string' ? body.motivo.trim() : '';
  const comentario = body?.comentario == null ? '' : String(body.comentario);
  const error = errorMotivoDescarte(motivo, comentario);
  if (error) {
    const err = new Error(error);
    err.status = 400;
    err.expose = true;
    throw err;
  }
  return { motivo, comentario: comentario.trim() };
}

function errorDescarte(res, err, mensaje) {
  const extra = {};
  if (Array.isArray(err?.albaranIds)) extra.albaranIds = err.albaranIds;
  if (Array.isArray(err?.fallos)) extra.fallos = err.fallos;
  return responderError(res, err, { mensaje, extra });
}

router.post(`${BASE}/albaranes/:albaranId/descartar`, requirePermission('albaranes.subir'), async (req, res) => {
  try {
    const meta = await albaranConAcceso(req, res);
    if (!meta) return undefined;
    const { motivo, comentario } = motivoDelCuerpo(req.body);
    if (meta.estado === ESTADOS.DESCARTADO) return res.json(await vistaAlbaran(meta));
    await descartarAlbaranes([meta], { motivo, comentario, usuarioId: usuarioId(req) });
    return res.json(await vistaAlbaran(await getAlbaran(meta.albaranId)));
  } catch (err) {
    return errorDescarte(res, err, 'Error descartando el albarán');
  }
});

async function metasParaMover(req, res, ids) {
  const metas = [];
  for (const id of ids) {
    const meta = await getAlbaran(id);
    if (!meta) {
      res.status(404).json({ error: 'No se ha encontrado un albarán de la selección.' });
      return null;
    }
    if (!(await permiteAlmacen(req, meta.warehouseId))) {
      sinAcceso(res);
      return null;
    }
    metas.push(meta);
  }
  return metas;
}

router.post(`${BASE}/albaranes/:albaranId/almacen`, requirePermission('albaranes.subir'), async (req, res) => {
  try {
    const meta = await albaranConAcceso(req, res);
    if (!meta) return undefined;
    const wid = warehouseIdValido(req.body?.warehouseId);
    if (!wid) return res.status(400).json({ error: 'El almacén no es válido.' });
    if (!(await permiteAlmacen(req, wid))) return sinAcceso(res);
    if (req.body?.comprobar === true) return res.json(await planCambioAlmacen([meta], wid));
    await cambiarAlmacenAlbaranes([meta], { warehouseId: wid, usuarioId: usuarioId(req) });
    return res.json(await vistaAlbaran(await getAlbaran(meta.albaranId)));
  } catch (err) {
    return errorDescarte(res, err, 'Error cambiando el almacén');
  }
});

router.post(`${BASE}/almacen`, requirePermission('albaranes.subir'), async (req, res) => {
  try {
    const ids = Array.isArray(req.body?.ids) ? [...new Set(req.body.ids.map((id) => String(id ?? '').trim()).filter(Boolean))] : [];
    if (!ids.length) return res.status(400).json({ error: 'Indica los albaranes a mover.' });
    if (ids.length > MAX_CAMBIAR_ALMACEN) return res.status(400).json({ error: `Máximo ${MAX_CAMBIAR_ALMACEN} albaranes a la vez.` });
    const wid = warehouseIdValido(req.body?.warehouseId);
    if (!wid) return res.status(400).json({ error: 'El almacén no es válido.' });
    if (!(await permiteAlmacen(req, wid))) return sinAcceso(res);
    const metas = await metasParaMover(req, res, ids);
    if (!metas) return undefined;
    if (req.body?.comprobar === true) return res.json(await planCambioAlmacen(metas, wid));
    const { movidos, soltados } = await cambiarAlmacenAlbaranes(metas, { warehouseId: wid, usuarioId: usuarioId(req) });
    return res.json({ movidos: movidos.map((m) => m.albaranId), soltados });
  } catch (err) {
    return errorDescarte(res, err, 'Error cambiando el almacén');
  }
});

router.post(`${BASE}/albaranes/:albaranId/recuperar`, requirePermission('albaranes.subir'), async (req, res) => {
  try {
    const meta = await albaranConAcceso(req, res);
    if (!meta) return undefined;
    const { meta: fresco, aviso } = await recuperarAlbaran(meta);
    return res.json({ ...(await vistaAlbaran(fresco)), ...(aviso && { aviso }) });
  } catch (err) {
    return errorDescarte(res, err, 'Error recuperando el albarán');
  }
});

router.post(`${BASE}/descartar`, requirePermission('albaranes.subir'), async (req, res) => {
  try {
    const ids = Array.isArray(req.body?.ids) ? [...new Set(req.body.ids.map((id) => String(id ?? '').trim()).filter(Boolean))] : [];
    if (!ids.length) return res.status(400).json({ error: 'Indica los albaranes a descartar.' });
    if (ids.length > MAX_DESCARTAR) return res.status(400).json({ error: `Máximo ${MAX_DESCARTAR} albaranes a la vez.` });
    const { motivo, comentario } = motivoDelCuerpo(req.body);
    const metas = [];
    for (const id of ids) {
      const meta = await getAlbaran(id);
      if (!meta) return res.status(404).json({ error: 'No se ha encontrado un albarán de la selección.' });
      if (!(await permiteAlmacen(req, meta.warehouseId))) return sinAcceso(res);
      metas.push(meta);
    }
    const hechos = await descartarAlbaranes(metas, { motivo, comentario, usuarioId: usuarioId(req) });
    return res.json({ descartados: hechos.map((m) => m.albaranId) });
  } catch (err) {
    return errorDescarte(res, err, 'Error descartando los albaranes');
  }
});

router.post(`${BASE}/lotes/:loteId/descartar`, requirePermission('albaranes.subir'), async (req, res) => {
  try {
    const lote = await loteConAcceso(req, res);
    if (!lote) return undefined;
    const { motivo, comentario } = motivoDelCuerpo(req.body);
    const hechos = await descartarAlbaranes(await albaranesDelLote(lote), { motivo, comentario, usuarioId: usuarioId(req) });
    return res.json({ descartados: hechos.map((m) => m.albaranId) });
  } catch (err) {
    return errorDescarte(res, err, 'Error descartando el lote');
  }
});

// ─── Confirmación en Ágora (checkpoint F) ───

router.post(`${BASE}/albaranes/:albaranId/confirmar`, requirePermission('albaranes.confirmar'), async (req, res) => {
  try {
    const meta = await albaranConAcceso(req, res);
    if (!meta) return undefined;
    const version = req.body?.version;
    if (typeof version !== 'string' || !version) {
      return res.status(400).json({ error: 'Falta la versión del albarán' });
    }
    await confirmarAlbaran(meta, {
      version,
      usuarioId: usuarioId(req),
      confirmarPedidoBorrador: req.body?.confirmarPedidoBorrador === true,
      aceptarDiferencias: req.body?.aceptarDiferencias === true,
    });
    return res.json(await vistaAlbaran(await getAlbaran(meta.albaranId)));
  } catch (err) {
    const extra = err?.code === 'pedido_borrador'
      ? { cuadran: err.cuadran === true, diferencias: Array.isArray(err.diferencias) ? err.diferencias : [] }
      : undefined;
    return responderError(res, err, { mensaje: 'Error confirmando el albarán', extra });
  }
});

router.post(`${BASE}/albaranes/:albaranId/liberar-envio`, requirePermission('albaranes.confirmar'), async (req, res) => {
  try {
    const meta = await albaranConAcceso(req, res);
    if (!meta) return undefined;
    const version = req.body?.version;
    if (typeof version !== 'string' || !version) {
      return res.status(400).json({ error: 'Falta la versión del albarán' });
    }
    await liberarEnvio(meta, { version, usuarioId: usuarioId(req) });
    return res.json(await vistaAlbaran(await getAlbaran(meta.albaranId)));
  } catch (err) {
    return responderError(res, err, { mensaje: 'Error cancelando el envío' });
  }
});

router.post(`${BASE}/confirmar`, requirePermission('albaranes.confirmar'), async (req, res) => {
  try {
    const ids = req.body?.ids;
    if (!Array.isArray(ids) || ids.length === 0) return res.status(400).json({ error: 'Indica los albaranes' });
    if (ids.length > MAX_LOTE) return res.status(400).json({ error: `Como máximo ${MAX_LOTE} albaranes a la vez` });
    const validos = ids.map(idValido);
    if (validos.some((id) => !id)) return res.status(400).json({ error: 'Id de albarán no válido' });

    const resultados = [];
    for (const albaranId of [...new Set(validos)]) {
      try {
        const meta = await getAlbaran(albaranId);
        if (!meta) {
          resultados.push({ albaranId, ok: false, error: MENSAJE_ALBARAN_NO_ENCONTRADO });
          continue;
        }
        if (!(await permiteAlmacen(req, meta.warehouseId))) {
          resultados.push({ albaranId, ok: false, error: MENSAJE_SIN_ACCESO_LOCAL });
          continue;
        }
        await confirmarAlbaran(meta, { usuarioId: usuarioId(req), comprobarVersion: false });
        const tras = await getAlbaran(albaranId);
        resultados.push({ albaranId, ok: true, agoraSerie: tras?.agoraSerie ?? null, agoraNumero: tras?.agoraNumero ?? null });
      } catch (err) {
        if (!err?.expose) req.log?.error?.({ err, albaranId }, '[albaranes-proveedor/confirmar] Error en el lote');
        resultados.push({ albaranId, ok: false, error: mensajeSeguro(err, 'Error confirmando el albarán') });
      }
    }
    return res.json({ resultados });
  } catch (err) {
    return responderError(res, err, { mensaje: 'Error confirmando los albaranes' });
  }
});

// ─── Proveedores ───

function normTexto(v) {
  return String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

router.get(`${BASE}/proveedores`, requirePermission('albaranes.subir'), async (req, res) => {
  try {
    const q = normTexto(req.query.q);
    const qCif = normalizeCif(req.query.q);
    const n = Number.parseInt(String(req.query.limite ?? ''), 10);
    const limite = Number.isFinite(n) && n >= 1 ? Math.min(n, LIMITE_MAXIMO) : LIMITE_POR_DEFECTO;
    const todos = await proveedoresAgora();
    const filtrados = q
      ? todos.filter((p) => normTexto(p.nombre).includes(q) || (qCif && p.cif.includes(qCif)))
      : todos;
    const proveedores = [...filtrados]
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
      .slice(0, limite)
      .map((p) => ({ supplierId: p.supplierId, nombre: p.nombre, cif: p.cif }));
    return res.json({ proveedores });
  } catch (err) {
    return responderError(res, err, { mensaje: 'No se han podido cargar los proveedores de Ágora', status: 502 });
  }
});

export default router;
