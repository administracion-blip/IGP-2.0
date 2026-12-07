import { responderError } from '../lib/http/responderError.js';
import { Router } from 'express';
import {
  ScanCommand,
  GetCommand,
  PutCommand,
  DeleteCommand,
  QueryCommand,
  UpdateCommand,
  TransactWriteCommand,
} from '@aws-sdk/lib-dynamodb';
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  CopyObjectCommand,
  ListObjectsV2Command,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { docClient, tables, deleteItemBySchema, keyForFacturaPrincipalId, keyForFacturaItem } from '../lib/db.js';
import {
  queryLineasByFactura,
  queryPagosByFactura,
  queryAuditoriaByFactura,
} from '../lib/dynamo/facturasRelacionadas.js';
import { batchWriteTodos } from '../lib/dynamo/lotes.js';
import {
  normalizeCif,
  cifDigitsOnly,
  getCifFromEmpresaItem,
  getNombreFromEmpresaItem,
  getIdEmpresaFromItem,
  esEmpresaSedeGrupoParipe,
  cifsNormalizadosSedeGrupoParipe,
} from '../lib/empresaCif.js';
import {
  parseTextoFacturaCompleto,
  reconciliarFacturaOcr,
  ibanValidoONada,
  elegirEntidadProveedorExcluyendoGrupo,
  ibanUnicoEnEntidadesGrupo,
  AVISO_CIF_PROVEEDOR_GRUPO_PARIPE,
} from '../lib/ocrFacturaEntidades.js';
import { elegirSociedadGrupo } from '../lib/ocrSociedadGrupo.js';
import { ibanPredeterminadoDeEmpresa } from '../lib/empresaIban.js';
import {
  buscarEmpresaPorIdEmpresa,
  ibanPredeterminadoPorIdEmpresa,
  ibansCongeladosDeFactura,
} from '../lib/facturacion/ibanCongelado.js';
import {
  enriquecerFacturaOcrConOpenAI,
  mergeExtraccionConIa,
  isIaEnriquecimientoDisponible,
} from '../lib/ocrEnriquecerIa.js';
import { aplicarPostProcesadoPipeline } from '../lib/ocrFacturaValidacion.js';
import {
  conservarFilasDesglose,
  lecturaFiscalCuadra,
  aplicarOcrUltimaPagina,
} from '../lib/ocrFacturaDesglose.js';
import { registrarPagoFactura, estadoTrasSaldoFirmado, excesoSegunSigno } from '../lib/facturacion/registrarPago.js';
import { eliminarPagoFactura } from '../lib/facturacion/eliminarPago.js';
import {
  conReintentoFactura,
  errorFacturaCambiada,
  esConflictoEscritura,
  putFacturaVersionada,
  updateFacturaVersionado,
} from '../lib/facturacion/versionFactura.js';
import { aplicarClavesFactura, aplicarClavesPago, conClavesFactura, fechaIndiceIso } from '../lib/facturacion/clavesIndice.js';
import {
  cargarDeudaProveedores,
  cargarDetalleProveedor,
  hoyMadridIso,
  superaRangoMaximo,
  MAX_ANIOS_RANGO_DEUDA,
} from '../lib/facturacion/deudaProveedores.js';
import {
  facturasPorEmisor,
  facturasPorEstado,
  facturasPorProveedor,
  facturasPorTipo,
  pagosPorListado,
  remesasActivas,
} from '../lib/facturacion/consultaIndice.js';
import {
  indexRemesasActivasPorFactura,
  findRemesaActivaDeFactura,
} from '../lib/remesas/facturaEnRemesa.js';
import {
  filtrarFacturasCompensables,
  registrarPagoCompensacion,
  METODO_PAGO_COMPENSACION,
  etiquetaFacturaCompensable,
  saldoFirmadoFactura,
  enriquecerPagosCompensacion,
} from '../lib/facturacion/compensacionFactura.js';
import {
  filtrarFacturasConExceso,
  aplicarExcesoPago,
  etiquetaFacturaExceso,
  excesoPendienteEfectivo,
  recalcularExcesoPendiente,
  assertSinAplicacionesExcesoEnFactura,
  METODO_PAGO_APLICACION_EXCESO,
} from '../lib/facturacion/excesoPago.js';
import {
  cargarCreditoSinAplicar,
  MAX_IDS_CREDITO_REMESA,
} from '../lib/facturacion/creditoRemesa.js';
import { emitirOValidarFacturaPorId } from '../lib/facturacion/emitirFactura.js';
import { completarVencimientoFactura } from '../lib/facturacion/plazoProveedor.js';
import {
  getSerieConfig,
  buildNumeroFactura,
  calcNextNumeroPorScan,
  peekNextNumero,
  errorSerieTipoIncompatible,
  existeCorrelativoDuplicado,
  serieRectificativaPorDefecto,
} from '../lib/facturacion/series.js';
import {
  construirFacturaConLineas,
  buildImpuestosResumenFromLineas,
} from '../lib/facturacion/construirFactura.js';
import {
  nombreFicheroAdjuntoFacturaRecibida,
  fechaEmisionFacturaAIso,
} from '../lib/facturacion/idDocumento.js';
import { anioEmisionFactura, esDuplicadoFacturaProveedor } from '../lib/facturacion/duplicadosProveedor.js';
import { errorFechaEmisionDemasiadoFutura } from '../lib/facturacion/fechaEmisionLimite.js';
import {
  ERROR_PROVEEDOR_IGUAL_SOCIEDAD,
  proveedorCoincideConSociedad,
} from '../lib/facturacion/validarProveedorSociedad.js';
import { limpiarMarcasFacturacionPeriodica } from '../lib/facturacion/marcasPeriodicas.js';
import {
  sanitizeAlbaranesConciliados,
  numeroFacturaParaConciliacion,
} from '../lib/facturacion/albaranesConciliados.js';
import { sanitizeAlbaranesFaltantes } from '../lib/facturacion/albaranesFaltantes.js';
import { requirePermission, requireAnyPermission } from '../middleware/auth.js';
import {
  empresasPermitidasDelUsuario,
  facturaEmisorPermitido,
  formatId6,
} from '../lib/usuarioLocales.js';
import { cargarAlcance, permiteEmpresa, filtrarPorEmpresa, MENSAJE_SIN_ACCESO_EMPRESA } from '../lib/alcance.js';
import { filtrarLecturaPorEmpresa } from '../lib/alcanceSociedad.js';
import { emisoresDeFacturas } from '../lib/facturacion/emisorDeFacturas.js';
import crypto from 'crypto';
import { enviarEmail, escapeHtml, textoPlanoAHtml, errorDestinatarioRechazado } from '../lib/email.js';
import { logger } from '../lib/logger.js';
import multer from 'multer';
import {
  multerFacturaFileFilter,
  assertBufferMimeAllowed,
  normalizeUploadBuffer,
  sanitizeUploadFileName,
} from '../lib/uploadAllowlist.js';
import { validarClaveS3 } from '../lib/s3/claves.js';
import { extraerTextoYLineasPdf } from '../lib/documentos/pdfTexto.js';
import { renderPdfPagesToPngBuffers, renderPdfFirstPageToPngBuffer } from '../lib/documentos/pdfRaster.js';
import {
  ocrWithTesseract,
  isTesseractWorkerReady,
  prewarmTesseractWorker,
} from '../lib/documentos/tesseract.js';

const router = Router();

/** [SEC S-08] 404 si el usuario no puede acceder a la factura por emisor (sociedad del grupo). */
async function rejectFacturaEmisorNoPermitido(req, factura, res) {
  const empresasOk = await empresasPermitidasDelUsuario(req.user);
  if (!facturaEmisorPermitido(factura, empresasOk)) {
    res.status(404).json({ error: 'Factura no encontrada' });
    return true;
  }
  return false;
}

const S3_BUCKET = process.env.S3_BUCKET || 'igp-2.0-files';
const s3 = new S3Client({ region: process.env.AWS_REGION || 'eu-west-3' });
/** Único prefijo del que los endpoints OCR aceptan claves enviadas por el cliente. */
const OCR_TEMP_PREFIX = 'facturas/ocr-temp/';
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: multerFacturaFileFilter, // [SEC S-06]
});

// ─── Helpers ───

function uuid() {
  return crypto.randomUUID();
}

function now() {
  return new Date().toISOString();
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

/** Copia el fichero en S3 a `facturas/{id}/…` para asociarlo de forma estable a la factura. */
/** Elimina todos los objetos bajo `facturas/{idFactura}/` (best-effort). */
async function eliminarArchivosS3Factura(idFactura) {
  const prefix = `facturas/${idFactura}/`;
  try {
    let continuationToken;
    do {
      const out = await s3.send(
        new ListObjectsV2Command({
          Bucket: S3_BUCKET,
          Prefix: prefix,
          ContinuationToken: continuationToken,
        })
      );
      for (const obj of out.Contents || []) {
        if (obj.Key) await s3.send(new DeleteObjectCommand({ Bucket: S3_BUCKET, Key: obj.Key }));
      }
      continuationToken = out.IsTruncated ? out.NextContinuationToken : undefined;
    } while (continuationToken);
  } catch (e) {
    console.error('[eliminar factura IN] S3:', e.message);
  }
}

async function copiarDocumentoAFactura(sourceKey, idFactura, nombreOriginal) {
  if (!sourceKey || typeof sourceKey !== 'string' || !sourceKey.startsWith('facturas/')) {
    throw new Error('Origen de documento inválido');
  }
  const m = String(nombreOriginal || '').match(/\.([a-zA-Z0-9]{1,8})$/);
  const ext = m ? m[1] : 'pdf';
  const destKey = `facturas/${idFactura}/${Date.now()}_${uuid().slice(0, 8)}.${ext}`;
  const copySource = `${S3_BUCKET}/${sourceKey.split('/').map(encodeURIComponent).join('/')}`;
  await s3.send(
    new CopyObjectCommand({
      Bucket: S3_BUCKET,
      Key: destKey,
      CopySource: copySource,
    })
  );
  return destKey;
}

/** Normaliza fecha a yyyy-mm-dd (ISO). Acepta ya ISO o dd/mm/aaaa (u opcional dd/mm/yy). */
function fechaToIsoGuardada(val) {
  if (val == null || val === '') return '';
  const s = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})$/);
  if (m) {
    const d = m[1].padStart(2, '0');
    const mo = m[2].padStart(2, '0');
    let y = m[3];
    if (y.length === 2) y = '20' + y;
    return `${y}-${mo}-${d}`;
  }
  return s;
}

function computeHash(factura) {
  const payload = JSON.stringify({
    id: factura.id_factura,
    serie: factura.serie,
    numero: factura.numero,
    tipo: factura.tipo,
    empresa_cif: factura.empresa_cif,
    fecha_emision: factura.fecha_emision,
    base_imponible: factura.base_imponible,
    total_iva: factura.total_iva,
    total_factura: factura.total_factura,
  });
  return crypto.createHash('sha256').update(payload).digest('hex');
}

async function scanAll(tableName, filterExpr, exprValues, exprNames) {
  const items = [];
  let lastKey = null;
  do {
    const params = {
      TableName: tableName,
      ...(lastKey && { ExclusiveStartKey: lastKey }),
      ...(filterExpr && { FilterExpression: filterExpr }),
      ...(exprValues && { ExpressionAttributeValues: exprValues }),
      ...(exprNames && { ExpressionAttributeNames: exprNames }),
    };
    const result = await docClient.send(new ScanCommand(params));
    items.push(...(result.Items || []));
    lastKey = result.LastEvaluatedKey || null;
  } while (lastKey);
  return items;
}

async function queryByPK(tableName, pkName, pkValue) {
  const items = [];
  let lastKey = null;
  do {
    const result = await docClient.send(
      new QueryCommand({
        TableName: tableName,
        KeyConditionExpression: '#pk = :pk',
        ExpressionAttributeNames: { '#pk': pkName },
        ExpressionAttributeValues: { ':pk': pkValue },
        ...(lastKey && { ExclusiveStartKey: lastKey }),
      })
    );
    items.push(...(result.Items || []));
    lastKey = result.LastEvaluatedKey || null;
  } while (lastKey);
  return items;
}

async function registrarAuditoria(id_factura, accion, usuario_id, usuario_nombre, detalle) {
  const id_entrada = `AUD-${id_factura}-${Date.now()}`;
  await docClient.send(
    new PutCommand({
      TableName: tables.facturasAuditoria,
      Item: {
        id_entrada,
        id_factura,
        timestamp_accion: now(),
        accion,
        usuario_id: usuario_id || '',
        usuario_nombre: usuario_nombre || '',
        detalle: typeof detalle === 'string' ? detalle : JSON.stringify(detalle || {}),
      },
    })
  );
}

/**
 * Usuario para la auditoría en rutas autenticadas: el id sale del token (el body
 * puede no venir, p. ej. al emitir desde el listado) y el nombre visible del body
 * si lo trae, porque el token solo lleva el email.
 */
function usuarioAuditoria(req) {
  const body = req.body || {};
  return {
    usuario_id: req.user?.sub || body.usuario_id || '',
    usuario_nombre: req.user?.Nombre || body.usuario_nombre || req.user?.email || '',
  };
}

// ─── SERIES ───

// [SEC S-01]
router.get('/facturacion/series', requirePermission('facturacion.series'), async (_req, res) => {
  try {
    const items = await scanAll(tables.facturasSeries);
    const configOnly = items.filter((s) => !(s.serie || '').includes('#'));
    res.json({ series: configOnly });
  } catch (err) {
    responderError(res, err);
  }
});

// [SEC S-01]
router.get('/facturacion/series/next-number', requireAnyPermission('facturacion.series', 'facturacion.crear', 'facturacion.emitir'), async (req, res) => {
  const { serie, emisor_id, emisor_cif, fecha_emision } = req.query;
  if (!serie) return res.status(400).json({ error: 'serie es obligatorio' });
  try {
    // El correlativo es por serie, año y sociedad emisora: sin el emisor el
    // preview mostraría el número de otra sociedad.
    const result = await peekNextNumero(serie, fecha_emision || '', { emisor_id, emisor_cif });
    if (!result) return res.status(404).json({ error: 'Serie no encontrada' });

    // Se devuelve `emisor_id` tal cual llegó para no romper el contrato del frontend.
    res.json({ serie: result.serie, emisor_id: emisor_id || 'DEFAULT', ultimo_numero: result.ultimo_numero - 1, next_numero: result.ultimo_numero, num_digitos: result.num_digitos || 6 });
  } catch (err) {
    responderError(res, err);
  }
});

// [SEC S-01]
router.post('/facturacion/series', requirePermission('facturacion.series'), async (req, res) => {
  const { serie, descripcion, tipo, prefijo_formato, activa, notas, reinicio_anual, num_digitos } = req.body || {};
  if (!serie || !tipo) return res.status(400).json({ error: 'serie y tipo son obligatorios' });
  // El carácter "#" está reservado para los ítems contador de correlativo.
  if (String(serie).includes('#')) return res.status(400).json({ error: 'El nombre de la serie no puede contener el carácter "#"' });
  try {
    const existing = await docClient.send(new GetCommand({ TableName: tables.facturasSeries, Key: { serie } }));
    if (existing.Item) return res.status(409).json({ error: `La serie "${serie}" ya existe` });
    const item = {
      serie,
      descripcion: descripcion || '',
      tipo,
      prefijo_formato: prefijo_formato || `${serie}-{YYYY}-`,
      ultimo_numero: 0,
      ultimo_anio: new Date().getFullYear(),
      activa: activa !== false,
      notas: notas || '',
      reinicio_anual: reinicio_anual !== false,
      num_digitos: num_digitos || 6,
    };
    await docClient.send(new PutCommand({ TableName: tables.facturasSeries, Item: item }));
    res.json({ ok: true, serie: item });
  } catch (err) {
    responderError(res, err);
  }
});

// [SEC S-01]
router.put('/facturacion/series', requirePermission('facturacion.series'), async (req, res) => {
  const { serie, descripcion, prefijo_formato, activa, notas, reinicio_anual, num_digitos } = req.body || {};
  if (!serie) return res.status(400).json({ error: 'serie es obligatorio' });
  try {
    const existing = await docClient.send(new GetCommand({ TableName: tables.facturasSeries, Key: { serie } }));
    if (!existing.Item) return res.status(404).json({ error: 'Serie no encontrada' });
    const updated = { ...existing.Item };
    if (descripcion !== undefined) updated.descripcion = descripcion;
    if (prefijo_formato !== undefined) updated.prefijo_formato = prefijo_formato;
    if (activa !== undefined) updated.activa = activa;
    if (notas !== undefined) updated.notas = notas;
    if (reinicio_anual !== undefined) updated.reinicio_anual = reinicio_anual;
    if (num_digitos !== undefined) updated.num_digitos = num_digitos;
    await docClient.send(new PutCommand({ TableName: tables.facturasSeries, Item: updated }));
    res.json({ ok: true, serie: updated });
  } catch (err) {
    responderError(res, err);
  }
});

// [SEC S-01]
router.delete('/facturacion/series', requirePermission('facturacion.series'), async (req, res) => {
  const { serie } = req.body || {};
  if (!serie) return res.status(400).json({ error: 'serie es obligatorio' });
  // Los ítems contador de correlativo llevan "#": no son series borrables.
  if (String(serie).includes('#')) return res.status(400).json({ error: 'El nombre de la serie no puede contener el carácter "#"' });
  try {
    await docClient.send(new DeleteCommand({ TableName: tables.facturasSeries, Key: { serie } }));
    res.json({ ok: true });
  } catch (err) {
    responderError(res, err);
  }
});

const RE_DIA = /^\d{4}-\d{2}-\d{2}$/;

function isoDiaLocal(fecha) {
  const y = fecha.getFullYear();
  const m = String(fecha.getMonth() + 1).padStart(2, '0');
  const d = String(fecha.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Primer día del mes `mesesAtras` antes de `ancla`, y último día del mes de `ancla`. */
function rangoMesesLocal(ancla, meses) {
  const inicio = new Date(ancla.getFullYear(), ancla.getMonth() - (meses - 1), 1);
  const fin = new Date(ancla.getFullYear(), ancla.getMonth() + 1, 0);
  return { desde: isoDiaLocal(inicio), hasta: isoDiaLocal(fin) };
}

/**
 * Facturas del mismo par emisor+proveedor. Con CIF de proveedor se lee
 * Proveedor-Fecha; si no hay CIF, Emisor-Fecha. El otro lado del par se filtra
 * después, en JS.
 */
async function facturasDelPar(factura) {
  const cifProveedor = normalizeCif(factura?.empresa_cif);
  if (cifProveedor) return facturasPorProveedor(cifProveedor);
  const idEmisor = String(factura?.emisor_id || '').trim();
  if (idEmisor) return facturasPorEmisor(formatId6(idEmisor));
  const cifEmisor = normalizeCif(factura?.emisor_cif);
  if (cifEmisor) return facturasPorEmisor(`CIF#${cifEmisor}`);
  return [];
}

async function facturasTipoFecha(desde, hasta) {
  const [entradas, salidas] = await Promise.all([
    facturasPorTipo('IN', desde, hasta),
    facturasPorTipo('OUT', desde, hasta),
  ]);
  return [...entradas, ...salidas];
}

/**
 * El listado siempre va por rango de `gsi_fecha`. Sin fechas, el año en curso
 * completo (1 de enero a 31 de diciembre, UTC como `now()`).
 */
function rangoListadoFacturas(query) {
  const anio = now().slice(0, 4);
  const desde = String(query.fechaDesde || '').trim();
  const hasta = String(query.fechaHasta || '').trim();
  if (!desde && !hasta) return { desde: `${anio}-01-01`, hasta: `${anio}-12-31` };
  if (!RE_DIA.test(desde) || !RE_DIA.test(hasta) || desde > hasta) {
    return { error: 'fechaDesde y fechaHasta deben ser YYYY-MM-DD, y desde no puede ser posterior a hasta' };
  }
  return { desde, hasta };
}

// ─── FACTURAS ───

// [SEC S-01]
router.get('/facturacion/facturas', requirePermission('facturacion.ver'), async (req, res) => {
  try {
    const rango = rangoListadoFacturas(req.query);
    if (rango.error) return res.status(400).json({ error: rango.error });

    const tipo = String(req.query.tipo || '').trim().toUpperCase();
    const tipos = tipo ? [tipo] : ['IN', 'OUT'];
    let items = [];
    for (const t of tipos) {
      items.push(...await facturasPorTipo(t, rango.desde, rango.hasta));
    }
    items.sort((a, b) => (b.fecha_emision || '').localeCompare(a.fecha_emision || ''));

    const remesas = await remesasActivas();
    const idxRemesas = indexRemesasActivasPorFactura(remesas);
    items = items.map((f) => {
      const conRemesa = f.tipo === 'OUT'
        ? { ...f, remesaActiva: null }
        : { ...f, remesaActiva: idxRemesas.get(f.id_factura) || null };
      // Backfill: facturas antiguas sin campo / campo stale → exceso efectivo.
      return { ...conRemesa, exceso_pendiente: excesoPendienteEfectivo(conRemesa) };
    });

    // [SEC S-08]
    const empresasOk = await empresasPermitidasDelUsuario(req.user);
    items = items.filter((f) => facturaEmisorPermitido(f, empresasOk));

    const estado = String(req.query.estado || '').trim();
    if (estado) items = items.filter((f) => f.estado === estado);
    const empresaId = String(req.query.empresaId || '').trim();
    if (empresaId) items = items.filter((f) => String(f.emisor_id || '').trim() === empresaId);
    const busqueda = String(req.query.busqueda || req.query.q || '').trim().toLowerCase();
    if (busqueda) {
      items = items.filter((f) =>
        [f.numero_factura, f.numero_factura_proveedor, f.empresa_nombre, f.empresa_cif]
          .some((v) => String(v || '').toLowerCase().includes(busqueda)),
      );
    }

    res.json({ facturas: items, rango: { desde: rango.desde, hasta: rango.hasta } });
  } catch (err) {
    responderError(res, err);
  }
});

/**
 * Rango de la deuda con proveedores. Sin fechas, del 1 de enero del año en curso
 * a hoy (Madrid). Mismo formato que el listado y como mucho tres años.
 */
function rangoDeudaProveedores(query, hoy) {
  const sinFechas = !String(query.fechaDesde || '').trim() && !String(query.fechaHasta || '').trim();
  const rango = sinFechas ? { desde: `${hoy.slice(0, 4)}-01-01`, hasta: hoy } : rangoListadoFacturas(query);
  if (rango.error) return rango;
  if (!fechaIndiceIso(rango.desde) || !fechaIndiceIso(rango.hasta)) {
    return { error: 'fechaDesde y fechaHasta deben ser fechas válidas (YYYY-MM-DD)' };
  }
  if (superaRangoMaximo(rango.desde, rango.hasta)) {
    return { error: `El rango de fechas no puede superar ${MAX_ANIOS_RANGO_DEUDA} años` };
  }
  return rango;
}

// [SEC S-01]
router.get('/facturacion/deuda-proveedores', requirePermission('facturacion.ver'), async (req, res) => {
  try {
    const hoy = hoyMadridIso();
    const rango = rangoDeudaProveedores(req.query, hoy);
    if (rango.error) return res.status(400).json({ error: rango.error });
    // [SEC S-08]
    const empresasOk = await empresasPermitidasDelUsuario(req.user);
    const incluir = String(req.query.incluirFacturas || '').trim().toLowerCase();
    res.json(await cargarDeudaProveedores({
      desde: rango.desde,
      hasta: rango.hasta,
      empresasOk,
      emisorId: String(req.query.emisorId || '').trim(),
      q: String(req.query.proveedor || '').trim(),
      hoy,
      incluirFacturas: incluir === '1' || incluir === 'true',
    }));
  } catch (err) {
    responderError(res, err);
  }
});

// [SEC S-01]
router.get('/facturacion/deuda-proveedores/facturas', requirePermission('facturacion.ver'), async (req, res) => {
  try {
    const clave = String(req.query.clave || '').trim();
    if (!/^(CIF|ID|NOM):/.test(clave) || clave === 'CIF:' || clave === 'ID:') {
      return res.status(400).json({ error: 'clave de proveedor obligatoria (CIF:..., ID:... o NOM:...)' });
    }
    const hoy = hoyMadridIso();
    const rango = rangoDeudaProveedores(req.query, hoy);
    if (rango.error) return res.status(400).json({ error: rango.error });
    // [SEC S-08]
    const empresasOk = await empresasPermitidasDelUsuario(req.user);
    res.json(await cargarDetalleProveedor({
      clave,
      desde: rango.desde,
      hasta: rango.hasta,
      empresasOk,
      emisorId: String(req.query.emisorId || '').trim(),
      hoy,
    }));
  } catch (err) {
    responderError(res, err);
  }
});

/**
 * Crédito sin aplicar (exceso o abono) de los proveedores de las facturas
 * que se van a meter en una remesa, misma sociedad emisora.
 */
// [SEC S-01]
router.post('/facturacion/remesas/credito-sin-aplicar', requirePermission('facturacion.ver'), async (req, res) => {
  try {
    const facturaIds = req.body?.facturaIds;
    if (!Array.isArray(facturaIds) || facturaIds.length > MAX_IDS_CREDITO_REMESA) {
      return res.status(400).json({
        error: `facturaIds debe ser un array de como máximo ${MAX_IDS_CREDITO_REMESA} ids`,
      });
    }
    // [SEC S-08]
    const empresasOk = await empresasPermitidasDelUsuario(req.user);
    res.json(await cargarCreditoSinAplicar(facturaIds, empresasOk));
  } catch (err) {
    responderError(res, err);
  }
});

// [SEC S-01]
router.get('/facturacion/facturas/:id', requirePermission('facturacion.ver'), async (req, res) => {
  try {
    const result = await docClient.send(
      new GetCommand({ TableName: tables.facturas, Key: await keyForFacturaPrincipalId(req.params.id) })
    );
    if (!result.Item) return res.status(404).json({ error: 'Factura no encontrada' });
    // [SEC S-08]
    if (await rejectFacturaEmisorNoPermitido(req, result.Item, res)) return;
    const lineas = await queryLineasByFactura(req.params.id);
    lineas.sort((a, b) => (a.id_linea || '').localeCompare(b.id_linea || ''));
    const pagos = await enriquecerPagosCompensacion(await queryPagosByFactura(req.params.id));
    pagos.sort((a, b) => (a.fecha || '').localeCompare(b.fecha || ''));
    const auditoria = await queryAuditoriaByFactura(req.params.id);
    auditoria.sort((a, b) => (b.timestamp_accion || '').localeCompare(a.timestamp_accion || ''));
    const remesaActiva = result.Item.tipo === 'OUT'
      ? null
      : await findRemesaActivaDeFactura(req.params.id);
    const factura = { ...result.Item };
    // Backfill / coherencia: exponer exceso efectivo (no ocultar crédito con campo stale).
    factura.exceso_pendiente = excesoPendienteEfectivo(factura);
    res.json({ factura, lineas, pagos, auditoria, remesaActiva });
  } catch (err) {
    responderError(res, err);
  }
});

/** Límite de operaciones de una TransactWriteItems. */
const MAX_OPERACIONES_TRANSACCION = 100;
const MENSAJE_ERROR_GUARDAR_FACTURA = 'No se ha podido guardar la factura';

// [SEC S-01]
router.post('/facturacion/facturas', requirePermission('facturacion.crear'), async (req, res) => {
  const body = req.body || {};
  // El resto de campos del cuerpo los normaliza `construirFacturaConLineas`.
  const {
    tipo, serie, emisor_nombre, emisor_cif, empresa_nombre, empresa_cif,
    fecha_emision, usuario_id, usuario_nombre,
  } = body;

  if (!tipo || !serie) return res.status(400).json({ error: 'tipo y serie son obligatorios' });
  if (!emisor_nombre && !emisor_cif) return res.status(400).json({ error: 'Datos del emisor son obligatorios' });
  if (!empresa_nombre && !empresa_cif) return res.status(400).json({ error: 'Datos de empresa son obligatorios' });

  const errorFechaFutura = errorFechaEmisionDemasiadoFutura(fecha_emision);
  if (errorFechaFutura) return res.status(400).json({ error: errorFechaFutura });

  try {
    // [SEC S-08]
    const empresasOk = await empresasPermitidasDelUsuario(req.user);
    if (empresasOk != null) {
      const emisorId = formatId6(body.emisor_id);
      if (!emisorId || emisorId === '000000' || !empresasOk.has(emisorId)) {
        return res.status(403).json({ error: 'No tienes permiso para crear facturas con esta sociedad emisora' });
      }
    }

    const serieConfig = await getSerieConfig(serie);
    if (!serieConfig) return res.status(404).json({ error: `Serie "${serie}" no encontrada` });
    const errorTipoSerie = errorSerieTipoIncompatible(serieConfig, tipo);
    if (errorTipoSerie) return res.status(400).json({ error: errorTipoSerie });

    // Ventas (OUT): el número se reserva al emitir, no al crear el borrador, para
    // no dejar huecos en el correlativo si el borrador se descarta.
    let numero = 0;
    let numero_factura = '';
    if (tipo !== 'OUT') {
      const serieData = await calcNextNumeroPorScan(serie, fecha_emision, body);
      if (!serieData) return res.status(404).json({ error: `Serie "${serie}" no encontrada` });
      numero = serieData.ultimo_numero;
      numero_factura = buildNumeroFactura(serieData, numero, fecha_emision);

      // El mismo número en otra sociedad emisora no es duplicado: la numeración
      // es correlativa por serie, año y emisor.
      const duplicado = await existeCorrelativoDuplicado(
        { serieConfig: serieData, numero, numero_factura, fecha_emision, emisor_id: body.emisor_id, emisor_cif },
        '',
      );
      if (duplicado) {
        return res.status(409).json({ error: `El número de factura ${numero_factura} ya existe para esta sociedad. Esto puede ocurrir si se registraron dos facturas simultáneamente. Por favor, inténtelo de nuevo.` });
      }
    }

    const id_entrada = uuid();

    // El IBAN de emisor y receptor se congela desde el maestro, no desde el
    // cuerpo: este solo vale de respaldo si la empresa no tiene ninguna cuenta.
    const { factura, lineas: lineasToSave } = construirFacturaConLineas({
      id_factura: id_entrada,
      numero,
      numero_factura,
      datos: { ...body, ...(await ibansCongeladosDeFactura(body)) },
    });
    const total_factura = factura.total_factura;

    aplicarClavesFactura(factura);
    const putCabecera = { TableName: tables.facturas, Item: factura };

    // Nunca una cabecera sin todas sus líneas: no cuadraría con su total y, en
    // gastos, un reintento tomaría el número siguiente y duplicaría la deuda.
    if (1 + lineasToSave.length <= MAX_OPERACIONES_TRANSACCION) {
      try {
        await docClient.send(new TransactWriteCommand({
          TransactItems: [
            { Put: putCabecera },
            ...lineasToSave.map((Item) => ({ Put: { TableName: tables.facturasLineas, Item } })),
          ],
        }));
      } catch (err) {
        logger.error({ err, id_factura: id_entrada }, '[facturacion/facturas] no se ha podido guardar la factura');
        return responderError(res, err, { mensaje: MENSAJE_ERROR_GUARDAR_FACTURA });
      }
    } else {
      // Líneas primero y cabecera al final: las líneas solo se leen por
      // id_factura, así que sin cabecera quedan huérfanas pero invisibles.
      try {
        await batchWriteTodos(tables.facturasLineas, lineasToSave);
      } catch (err) {
        logger.error(
          {
            err,
            id_factura: id_entrada,
            lineasPendientes: (err?.pendientes || []).map((l) => l.id_linea),
          },
          '[facturacion/facturas] no se han podido guardar todas las líneas; no se crea la factura',
        );
        return responderError(res, err, { mensaje: 'No se han podido guardar todas las líneas de la factura' });
      }
      try {
        await docClient.send(new PutCommand(putCabecera));
      } catch (err) {
        logger.error({ err, id_factura: id_entrada }, '[facturacion/facturas] líneas guardadas pero no la cabecera');
        return responderError(res, err, { mensaje: MENSAJE_ERROR_GUARDAR_FACTURA });
      }
    }

    await registrarAuditoria(id_entrada, 'creacion', usuario_id, usuario_nombre, { tipo, serie, numero_factura, total_factura });

    res.json({ ok: true, factura, lineas: lineasToSave });
  } catch (err) {
    responderError(res, err);
  }
});

// [SEC S-01]
router.put('/facturacion/facturas/:id', requirePermission('facturacion.editar'), async (req, res) => {
  const id = req.params.id;
  const body = req.body || {};

  try {
    // Lectura fuerte: la versión leída es la que protege las líneas (ver el reintento más abajo).
    const existing = await docClient.send(new GetCommand({
      TableName: tables.facturas, Key: await keyForFacturaPrincipalId(id), ConsistentRead: true,
    }));
    if (!existing.Item) return res.status(404).json({ error: 'Factura no encontrada' });

    const factura = existing.Item;
    // [SEC S-08]
    if (await rejectFacturaEmisorNoPermitido(req, factura, res)) return;
    // [SEC S-08] Tampoco se puede llevar la factura a una sociedad ajena.
    if (
      body.emisor_id !== undefined
      && formatId6(body.emisor_id) !== formatId6(factura.emisor_id)
      && !permiteEmpresa(await cargarAlcance(req), body.emisor_id)
    ) {
      return res.status(403).json({ error: MENSAJE_SIN_ACCESO_EMPRESA });
    }
    const esGasto = factura.tipo === 'IN';
    const estadoOriginal = factura.estado;
    // `factura` se modifica con el body más abajo; para detectar en el reintento
    // que otra petición cambió el emisor hay que compararlo con el leído.
    const emisorOriginal = String(factura.emisor_id ?? '');

    if (estadoOriginal === 'anulada') {
      return res.status(400).json({ error: 'No se pueden editar facturas anuladas' });
    }
    if (!esGasto && !['borrador', 'pendiente_revision'].includes(estadoOriginal)) {
      return res.status(400).json({ error: 'Solo se pueden editar facturas en estado borrador o pendiente de revisión' });
    }

    /**
     * `emisor_iban_alternativo` y `empresa_iban_alternativo` quedan fuera a
     * propósito: ya no se emiten, pero las facturas antiguas los llevan
     * congelados y son el último recurso al resolver a qué cuenta se paga.
     * Editar una factura ya emitida no debe poder borrarlos.
     */
    const editableFields = [
      'emisor_id', 'emisor_nombre', 'emisor_cif', 'emisor_direccion',
      'emisor_cp', 'emisor_municipio', 'emisor_provincia', 'emisor_email',
      'emisor_iban',
      'empresa_id', 'empresa_nombre', 'empresa_cif', 'empresa_direccion',
      'empresa_cp', 'empresa_municipio', 'empresa_provincia', 'empresa_email',
      'empresa_iban',
      'fecha_emision', 'fecha_operacion', 'fecha_vencimiento',
      'condiciones_pago', 'forma_pago', 'observaciones', 'local_id',
      'numero_factura_proveedor', 'fecha_contabilizacion',
    ];

    const changes = {};
    for (const field of editableFields) {
      if (body[field] !== undefined) {
        changes[field] = body[field];
        factura[field] = body[field];
      }
    }

    // Solo en borrador/revisión se acepta body.estado. En IN ya validada se ignora
    // para que no pueda saltarse el recálculo de pago (p. ej. forzar 'borrador').
    if (
      body.estado !== undefined &&
      ['borrador', 'pendiente_revision'].includes(estadoOriginal)
    ) {
      changes.estado = body.estado;
      factura.estado = body.estado;
    }

    // `es_abono` va aparte de la lista genérica porque es una bandera que decide
    // una validación fiscal (un documento de venta solo puede ir en negativo si es
    // un abono), y la lista genérica copia el valor tal cual: un "false" de texto
    // habría pasado por verdadero. Sin este campo no había forma de emitir un
    // abono manual desde la interfaz.
    if (body.es_abono !== undefined) {
      const esAbono = body.es_abono === true || body.es_abono === 'true';
      changes.es_abono = esAbono;
      factura.es_abono = esAbono;
    }

    let totalesLineas = null;
    let operacionesLineas = [];
    if (Array.isArray(body.lineas)) {
      const oldLineas = await queryLineasByFactura(id, { consistente: true });

      let base_imponible = 0;
      let total_iva = 0;
      let total_retencion = 0;

      const nuevasLineas = body.lineas.map((l, i) => {
        const cantidad = Number(l.cantidad) || 0;
        const precio = Number(l.precio_unitario) || 0;
        const descuento = Number(l.descuento_pct) || 0;
        const tipoIva = Number(l.tipo_iva) || 0;
        const retencionPct = Number(l.retencion_pct) || 0;

        const base = round2(cantidad * precio * (1 - descuento / 100));
        const iva = round2(base * tipoIva / 100);
        const retencion = round2(base * retencionPct / 100);
        const total = round2(base + iva - retencion);

        base_imponible += base;
        total_iva += iva;
        total_retencion += retencion;

        return {
          id_factura: id,
          id_linea: `L${String(i + 1).padStart(3, '0')}`,
          producto_id: l.producto_id || '',
          producto_ref: l.producto_ref || '',
          descripcion: l.descripcion || '',
          cantidad,
          precio_unitario: precio,
          descuento_pct: descuento,
          tipo_iva: tipoIva,
          iva_nombre: l.iva_nombre || `${tipoIva}%`,
          retencion_pct: retencionPct,
          base_linea: base,
          iva_linea: iva,
          retencion_linea: retencion,
          total_linea: total,
        };
      });

      // Reemplazo atómico: los Put sobrescriben L001..LNNN y solo se borran las
      // líneas antiguas sobrantes. Antes se borraba todo y se reinsertaba en un
      // bucle sin transacción: un fallo a mitad dejaba la factura sin líneas.
      // Se escriben junto con la cabecera (más abajo): si la cabecera choca con
      // otra escritura, las líneas no cambian.
      const idsNuevos = new Set(nuevasLineas.map((l) => l.id_linea));
      operacionesLineas = [
        ...nuevasLineas.map((item) => ({ Put: { TableName: tables.facturasLineas, Item: item } })),
        ...oldLineas
          .filter((ol) => !idsNuevos.has(ol.id_linea))
          .map((ol) => ({
            Delete: { TableName: tables.facturasLineas, Key: { id_factura: id, id_linea: ol.id_linea } },
          })),
      ];

      totalesLineas = {
        base_imponible: round2(base_imponible),
        total_iva: round2(total_iva),
        total_retencion: round2(total_retencion),
        total_factura: round2(base_imponible + total_iva - total_retencion),
        impuestos_resumen: buildImpuestosResumenFromLineas(body.lineas),
      };
    }

    /** Aplica la edición sobre una lectura de la factura; `estadoLeido` es su estado antes de editar. */
    const aplicarEdicion = (f, estadoLeido) => {
      Object.assign(f, changes);
      if (totalesLineas) {
        Object.assign(f, totalesLineas);
        f.saldo_pendiente = round2(f.total_factura - (f.total_cobrado || 0));
        // Gasto (IN) ya validado: al cambiar totales, recalcular estado de pago.
        // Usa el estado leído (no f.estado) para no depender de body.estado.
        if (esGasto && !['borrador', 'pendiente_revision', 'anulada'].includes(estadoLeido)) {
          const saldo = f.saldo_pendiente;
          f.saldo_pendiente = Math.max(0, saldo);
          if (saldo <= 0) {
            f.estado = 'pagada';
          } else if ((f.total_cobrado || 0) > 0) {
            f.estado = 'parcialmente_pagada';
          } else {
            f.estado = 'pendiente_pago';
          }
        }
        recalcularExcesoPendiente(f);
      }
      f.modificado_por = body.usuario_id || f.modificado_por;
      f.modificado_en = now();
    };

    // Un pago registrado entre la lectura y el guardado no se pisa: se relee y se
    // vuelve a aplicar la edición sobre su total_cobrado. Si la petición trae
    // líneas no se reintenta: las operaciones de líneas salen de la lectura
    // inicial y, si otra edición las cambió, reaplicarlas dejaría huérfanas o
    // totales de otra versión; el usuario tiene que ver los cambios del otro.
    let guardada = existing.Item;
    let lineasPendientes = [];
    const intentos = Array.isArray(body.lineas) ? 1 : undefined;
    await conReintentoFactura(async (intento) => {
      let estadoLeido = estadoOriginal;
      if (intento > 1) {
        const fresca = await docClient.send(
          new GetCommand({ TableName: tables.facturas, Key: await keyForFacturaPrincipalId(id), ConsistentRead: true }),
        );
        if (!fresca.Item) throw Object.assign(new Error('Factura no encontrada'), { status: 404 });
        const cambioDeFondo = fresca.Item.estado === 'anulada'
          || (!esGasto && fresca.Item.estado !== estadoOriginal)
          || String(fresca.Item.emisor_id ?? '') !== emisorOriginal;
        if (cambioDeFondo) throw errorFacturaCambiada();
        guardada = fresca.Item;
        estadoLeido = guardada.estado;
      }
      const versionLeida = guardada.version;
      aplicarEdicion(guardada, estadoLeido);
      const cabecera = putFacturaVersionada(guardada, versionLeida);
      // Cabecera y líneas en la misma transacción (máx. 100 operaciones).
      if (operacionesLineas.length === 0) {
        await docClient.send(new PutCommand(cabecera));
      } else if (operacionesLineas.length < 100) {
        await docClient.send(new TransactWriteCommand({ TransactItems: [{ Put: cabecera }, ...operacionesLineas] }));
      } else {
        await docClient.send(new PutCommand(cabecera));
        lineasPendientes = operacionesLineas;
      }
    }, intentos);
    // Solo con más de 99 líneas: van después de la cabecera ya guardada.
    for (let i = 0; i < lineasPendientes.length; i += 100) {
      await docClient.send(new TransactWriteCommand({ TransactItems: lineasPendientes.slice(i, i + 100) }));
    }
    await registrarAuditoria(id, 'modificacion', body.usuario_id, body.usuario_nombre, changes);

    res.json({ ok: true, factura: guardada });
  } catch (err) {
    responderError(res, err);
  }
});

// ─── EMITIR factura (cambia estado + genera hash VERI*FACTU) ───

/** Validación masiva de facturas IN en pendiente_revision (p. ej. tras OCR). */
// [SEC S-01]
router.post('/facturacion/facturas/validar-revision', requirePermission('facturacion.emitir'), async (req, res) => {
  const { facturaIds } = req.body || {};
  const { usuario_id, usuario_nombre } = usuarioAuditoria(req);
  const ids = Array.isArray(facturaIds)
    ? [...new Set(facturaIds.map((x) => String(x).trim()).filter(Boolean))]
    : [];
  if (ids.length === 0) {
    return res.status(400).json({ error: 'facturaIds debe ser un array no vacío' });
  }

  try {
    const validadas = [];
    const fallidas = [];
    // [SEC S-08]
    const alcance = await cargarAlcance(req);
    const cachePlazos = new Map();

    for (const id of ids) {
      if (!alcance.global) {
        const got = await docClient.send(
          new GetCommand({ TableName: tables.facturas, Key: await keyForFacturaPrincipalId(id) }),
        );
        if (!got.Item || !permiteEmpresa(alcance, got.Item.emisor_id)) {
          fallidas.push({ id_factura: id, motivo: 'Factura no encontrada' });
          continue;
        }
      }
      const result = await emitirOValidarFacturaPorId(id, {
        usuario_id, usuario_nombre, soloRevision: true, cachePlazos,
      });
      if (result.ok) {
        validadas.push({ id_factura: id, estado: result.factura.estado });
      } else {
        fallidas.push({
          id_factura: id,
          motivo: result.errores?.join(' · ') || result.error || 'Error al validar',
        });
      }
    }

    res.json({
      ok: true,
      validadas: validadas.length,
      fallidas: fallidas.length,
      detalleValidadas: validadas,
      detalleFallidas: fallidas,
    });
  } catch (err) {
    responderError(res, err);
  }
});

// [SEC S-01]
router.post('/facturacion/facturas/:id/emitir', requirePermission('facturacion.emitir'), async (req, res) => {
  const id = req.params.id;
  const { usuario_id, usuario_nombre } = usuarioAuditoria(req);

  try {
    const existing = await docClient.send(
      new GetCommand({ TableName: tables.facturas, Key: await keyForFacturaPrincipalId(id) }),
    );
    if (!existing.Item) return res.status(404).json({ error: 'Factura no encontrada' });
    // [SEC S-08]
    if (await rejectFacturaEmisorNoPermitido(req, existing.Item, res)) return;

    const result = await emitirOValidarFacturaPorId(id, { usuario_id, usuario_nombre });
    if (!result.ok) {
      return res.status(result.status).json({
        error: result.error,
        ...(result.errores ? { errores: result.errores } : {}),
      });
    }
    res.json({ ok: true, factura: result.factura });
  } catch (err) {
    responderError(res, err);
  }
});

// ─── ANULAR factura ───

// [SEC S-01]
router.post('/facturacion/facturas/:id/anular', requirePermission('facturacion.anular'), async (req, res) => {
  const id = req.params.id;
  const { motivo, usuario_id, usuario_nombre } = req.body || {};

  try {
    const existing = await docClient.send(new GetCommand({ TableName: tables.facturas, Key: await keyForFacturaPrincipalId(id) }));
    if (!existing.Item) return res.status(404).json({ error: 'Factura no encontrada' });
    const factura = existing.Item;
    // [SEC S-08]
    if (await rejectFacturaEmisorNoPermitido(req, factura, res)) return;

    if (factura.estado === 'anulada') return res.status(400).json({ error: 'La factura ya está anulada' });
    if (factura.estado === 'borrador') {
      await docClient.send(new DeleteCommand({ TableName: tables.facturas, Key: await keyForFacturaPrincipalId(id) }));
      const lineas = await queryLineasByFactura(id);
      for (const l of lineas) {
        await docClient.send(new DeleteCommand({ TableName: tables.facturasLineas, Key: { id_factura: id, id_linea: l.id_linea } }));
      }
      await registrarAuditoria(id, 'eliminacion', usuario_id, usuario_nombre, { motivo });
      return res.json({ ok: true, eliminada: true });
    }

    const versionLeida = factura.version;
    factura.estado = 'anulada';
    factura.modificado_por = usuario_id || '';
    factura.modificado_en = now();
    factura.verifactu_registro_anulacion = JSON.stringify({
      id_factura: factura.id_factura,
      motivo: motivo || '',
      timestamp: now(),
    });

    try {
      await docClient.send(new PutCommand(putFacturaVersionada(factura, versionLeida)));
    } catch (err) {
      if (esConflictoEscritura(err)) throw errorFacturaCambiada();
      throw err;
    }
    await registrarAuditoria(id, 'anulacion', usuario_id, usuario_nombre, { motivo });

    res.json({ ok: true, factura });
  } catch (err) {
    responderError(res, err);
  }
});

/** Eliminación física solo para facturas de gasto (IN): pagos, líneas, auditoría y registro. */
// [SEC S-01]
router.delete('/facturacion/facturas/:id', requirePermission('facturacion.editar'), async (req, res) => {
  const id = req.params.id;
  const { usuario_id, usuario_nombre } = req.body || {};

  try {
    const existing = await docClient.send(new GetCommand({ TableName: tables.facturas, Key: await keyForFacturaPrincipalId(id) }));
    if (!existing.Item) return res.status(404).json({ error: 'Factura no encontrada' });
    const factura = existing.Item;
    // [SEC S-08]
    if (await rejectFacturaEmisorNoPermitido(req, factura, res)) return;

    if (factura.tipo !== 'IN') {
      return res.status(403).json({
        error: 'Solo se pueden eliminar facturas de gasto (recibidas). Las facturas de venta deben anularse.',
      });
    }

    const pagos = await queryPagosByFactura(id);
    for (const p of pagos) {
      await deleteItemBySchema(tables.facturasPagos, p);
    }

    const lineas = await queryLineasByFactura(id);
    for (const l of lineas) {
      await deleteItemBySchema(tables.facturasLineas, l);
    }

    const audits = await queryAuditoriaByFactura(id);
    for (const a of audits) {
      await deleteItemBySchema(tables.facturasAuditoria, a);
    }

    await deleteItemBySchema(tables.facturas, factura);

    await registrarAuditoria(id, 'eliminacion', usuario_id, usuario_nombre, {
      tipo: 'IN',
      motivo: 'borrado_definitivo_gasto',
      estado_previo: factura.estado,
    });

    await eliminarArchivosS3Factura(id);

    res.json({ ok: true, eliminada: true });
  } catch (err) {
    console.error('[DELETE /facturacion/facturas/:id]', id, err?.message, err?.stack);
    responderError(res, err, { mensaje: 'Error al eliminar la factura' });
  }
});

// ─── DUPLICAR factura ───

// [SEC S-01]
router.post('/facturacion/facturas/:id/duplicar', requirePermission('facturacion.crear'), async (req, res) => {
  const id = req.params.id;
  const { serie, usuario_id, usuario_nombre } = req.body || {};

  try {
    const existing = await docClient.send(new GetCommand({ TableName: tables.facturas, Key: await keyForFacturaPrincipalId(id) }));
    if (!existing.Item) return res.status(404).json({ error: 'Factura no encontrada' });
    const original = existing.Item;
    // [SEC S-08]
    if (await rejectFacturaEmisorNoPermitido(req, original, res)) return;

    const targetSerie = serie || original.serie;
    const nuevaFechaEmision = now().slice(0, 10);
    const serieConfig = await getSerieConfig(targetSerie);
    if (!serieConfig) return res.status(404).json({ error: `Serie "${targetSerie}" no encontrada` });
    const errorTipoSerie = errorSerieTipoIncompatible(serieConfig, original.tipo);
    if (errorTipoSerie) return res.status(400).json({ error: errorTipoSerie });

    // La copia nace en borrador: en ventas (OUT) sin número hasta la emisión.
    let numero = 0;
    let nuevo_numero_factura = '';
    if (original.tipo !== 'OUT') {
      // La copia conserva la sociedad emisora de la original, que es la que
      // manda en el correlativo.
      const serieData = await calcNextNumeroPorScan(targetSerie, nuevaFechaEmision, original);
      if (!serieData) return res.status(404).json({ error: `Serie "${targetSerie}" no encontrada` });
      numero = serieData.ultimo_numero;
      nuevo_numero_factura = buildNumeroFactura(serieData, numero, nuevaFechaEmision);
    }
    const nuevo_id = uuid();

    const nueva = { ...original };
    nueva.id_entrada = nuevo_id;
    nueva.id_factura = nuevo_id;
    nueva.numero_factura = nuevo_numero_factura;
    nueva.serie = targetSerie;
    nueva.numero = numero;
    nueva.estado = 'borrador';
    nueva.fecha_emision = nuevaFechaEmision;
    nueva.fecha_operacion = '';
    nueva.fecha_vencimiento = '';
    nueva.total_cobrado = 0;
    nueva.saldo_pendiente = nueva.total_factura;
    nueva.creado_por = usuario_id || '';
    nueva.creado_en = now();
    nueva.modificado_por = usuario_id || '';
    nueva.modificado_en = now();
    nueva.version = 1;
    nueva.verifactu_hash = '';
    nueva.verifactu_hash_anterior = '';
    nueva.verifactu_qr_data = '';
    nueva.verifactu_registro_alta = '';
    nueva.verifactu_registro_anulacion = '';
    nueva.verifactu_estado = 'no_enviado';
    nueva.es_rectificativa = false;
    nueva.factura_rectificada_id = '';
    nueva.motivo_rectificacion = '';
    nueva.rectificativa_tipo = '';
    limpiarMarcasFacturacionPeriodica(nueva);
    if (nueva.tipo === 'IN') {
      nueva.fecha_contabilizacion = now();
      nueva.contabilizado_por = usuario_nombre || '';
      nueva.contabilizado_por_id = usuario_id || '';
    }

    aplicarClavesFactura(nueva);
    await docClient.send(new PutCommand({ TableName: tables.facturas, Item: nueva }));

    const lineas = await queryLineasByFactura(id);
    for (const l of lineas) {
      await docClient.send(
        new PutCommand({
          TableName: tables.facturasLineas,
          Item: { ...l, id_entrada: `${nuevo_id}#${l.id_linea}`, id_factura: nuevo_id },
        })
      );
    }

    await registrarAuditoria(nuevo_id, 'creacion', usuario_id, usuario_nombre, { duplicada_de: id });

    res.json({ ok: true, factura: nueva });
  } catch (err) {
    responderError(res, err);
  }
});

// ─── RECTIFICATIVA ───

// [SEC S-01]
router.post('/facturacion/facturas/:id/rectificar', requirePermission('facturacion.emitir'), async (req, res) => {
  const id = req.params.id;
  const { serie_rectificativa, motivo, usuario_id, usuario_nombre } = req.body || {};

  try {
    const existing = await docClient.send(new GetCommand({ TableName: tables.facturas, Key: await keyForFacturaPrincipalId(id) }));
    if (!existing.Item) return res.status(404).json({ error: 'Factura no encontrada' });
    const original = existing.Item;
    // [SEC S-08]
    if (await rejectFacturaEmisorNoPermitido(req, original, res)) return;

    if (original.estado === 'borrador' || original.estado === 'anulada') {
      return res.status(400).json({ error: 'No se puede rectificar una factura en borrador o anulada' });
    }

    // Sin serie explícita se elige una compatible con el tipo de la original: la
    // 'FR' de siempre es serie de venta y bloqueaba rectificar gastos. Criterio
    // definitivo (serie propia de rectificativas por tipo) pendiente de decidir.
    const targetSerie = serie_rectificativa || (await serieRectificativaPorDefecto(original.tipo, original.serie));
    if (!targetSerie) return res.status(400).json({ error: 'No hay ninguna serie disponible para la rectificativa' });
    const rectFechaEmision = now().slice(0, 10);
    const serieConfig = await getSerieConfig(targetSerie);
    if (!serieConfig) return res.status(404).json({ error: `Serie "${targetSerie}" no encontrada` });
    const errorTipoSerie = errorSerieTipoIncompatible(serieConfig, original.tipo);
    if (errorTipoSerie) return res.status(400).json({ error: errorTipoSerie });

    // La rectificativa nace en borrador: en ventas (OUT) sin número hasta la emisión.
    let numero = 0;
    let nuevo_numero_factura = '';
    if (original.tipo !== 'OUT') {
      // La rectificativa la emite la misma sociedad que la factura original.
      const serieData = await calcNextNumeroPorScan(targetSerie, rectFechaEmision, original);
      if (!serieData) return res.status(404).json({ error: `Serie "${targetSerie}" no encontrada` });
      numero = serieData.ultimo_numero;
      nuevo_numero_factura = buildNumeroFactura(serieData, numero, rectFechaEmision);
    }
    const nuevo_id = uuid();

    const rectificativa = { ...original };
    rectificativa.id_entrada = nuevo_id;
    rectificativa.id_factura = nuevo_id;
    rectificativa.numero_factura = nuevo_numero_factura;
    rectificativa.serie = targetSerie;
    rectificativa.numero = numero;
    rectificativa.estado = 'borrador';
    rectificativa.es_rectificativa = true;
    rectificativa.factura_rectificada_id = id;
    rectificativa.motivo_rectificacion = motivo || '';
    // Rectificar desde aquí es siempre **por sustitución**: se copia una factura
    // concreta para rehacerla, y queda señalada en `factura_rectificada_id`. Hay
    // que fijarlo y no heredarlo: rectificar un abono de rappel —que nace con
    // `rectificativa_tipo: 'diferencias'` y sin factura señalada— arrastraría ese
    // valor y produciría la combinación imposible "por diferencias con factura
    // concreta", que es justo la que distingue los dos tipos ante VERI*FACTU.
    rectificativa.rectificativa_tipo = 'sustitucion';
    limpiarMarcasFacturacionPeriodica(rectificativa);
    rectificativa.fecha_emision = rectFechaEmision;
    rectificativa.total_cobrado = 0;
    rectificativa.saldo_pendiente = rectificativa.total_factura;
    rectificativa.creado_por = usuario_id || '';
    rectificativa.creado_en = now();
    rectificativa.modificado_por = usuario_id || '';
    rectificativa.modificado_en = now();
    rectificativa.version = 1;
    rectificativa.verifactu_hash = '';
    rectificativa.verifactu_hash_anterior = '';
    rectificativa.verifactu_registro_alta = '';
    rectificativa.verifactu_registro_anulacion = '';
    rectificativa.verifactu_estado = 'no_enviado';

    aplicarClavesFactura(rectificativa);
    await docClient.send(new PutCommand({ TableName: tables.facturas, Item: rectificativa }));

    const lineas = await queryLineasByFactura(id);
    for (const l of lineas) {
      await docClient.send(
        new PutCommand({
          TableName: tables.facturasLineas,
          Item: { ...l, id_entrada: `${nuevo_id}#${l.id_linea}`, id_factura: nuevo_id },
        })
      );
    }

    await registrarAuditoria(nuevo_id, 'rectificacion', usuario_id, usuario_nombre, { rectifica_a: id, motivo });

    res.json({ ok: true, factura: rectificativa });
  } catch (err) {
    responderError(res, err);
  }
});

// ─── PAGOS / COBROS ───

// [SEC S-01]
router.get('/facturacion/pagos', requirePermission('facturacion.cobrar_pagar'), async (req, res) => {
  try {
    let items = await pagosPorListado();
    // [SEC S-08]
    if (!(await cargarAlcance(req)).global) {
      const emisores = await emisoresDeFacturas(items.map((p) => p.id_factura));
      items = await filtrarLecturaPorEmpresa(req, items, (p) => emisores.get(String(p.id_factura ?? '')) ?? '');
    }
    items.sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''));
    res.json({ pagos: items });
  } catch (err) {
    responderError(res, err);
  }
});

// [SEC S-01]
router.get('/facturacion/facturas/:id/pagos', requirePermission('facturacion.ver'), async (req, res) => {
  try {
    const existing = await docClient.send(
      new GetCommand({ TableName: tables.facturas, Key: await keyForFacturaPrincipalId(req.params.id) }),
    );
    if (!existing.Item) return res.status(404).json({ error: 'Factura no encontrada' });
    // [SEC S-08]
    if (await rejectFacturaEmisorNoPermitido(req, existing.Item, res)) return;

    const pagos = await enriquecerPagosCompensacion(await queryPagosByFactura(req.params.id));
    pagos.sort((a, b) => (a.fecha || '').localeCompare(b.fecha || ''));
    res.json({ pagos });
  } catch (err) {
    responderError(res, err);
  }
});

/** Facturas IN compensables con la origen (misma sociedad + proveedor, saldo ≠ 0). */
// [SEC S-01]
router.get('/facturacion/facturas/:id/compensables', requirePermission('facturacion.cobrar_pagar'), async (req, res) => {
  try {
    const id = String(req.params.id);
    const origenResult = await docClient.send(
      new GetCommand({ TableName: tables.facturas, Key: await keyForFacturaPrincipalId(id) }),
    );
    if (!origenResult.Item) return res.status(404).json({ error: 'Factura no encontrada' });
    const origen = origenResult.Item;
    // [SEC S-08]
    if (await rejectFacturaEmisorNoPermitido(req, origen, res)) return;
    if (origen.tipo !== 'IN') {
      return res.status(400).json({ error: 'La compensación solo aplica a facturas de gasto' });
    }

    const todas = await facturasDelPar(origen);
    const candidatas = filtrarFacturasCompensables(origen, todas).map((f) => ({
      id_factura: f.id_factura,
      numero_factura: f.numero_factura || '',
      numero_factura_proveedor: f.numero_factura_proveedor || '',
      empresa_nombre: f.empresa_nombre || '',
      emisor_nombre: f.emisor_nombre || '',
      fecha_emision: f.fecha_emision || '',
      estado: f.estado || '',
      total_factura: f.total_factura,
      saldo_pendiente: saldoFirmadoFactura(f),
      etiqueta: etiquetaFacturaCompensable(f),
    }));
    candidatas.sort((a, b) => String(b.fecha_emision || '').localeCompare(String(a.fecha_emision || '')));
    res.json({ ok: true, facturas: candidatas });
  } catch (err) {
    responderError(res, err, { mensaje: 'Error al listar compensables' });
  }
});

/** Facturas IN con exceso pendiente (misma sociedad + proveedor) aplicables a la destino. */
// [SEC S-01]
router.get('/facturacion/facturas/:id/excesos-disponibles', requirePermission('facturacion.cobrar_pagar'), async (req, res) => {
  try {
    const id = String(req.params.id);
    const destinoResult = await docClient.send(
      new GetCommand({ TableName: tables.facturas, Key: await keyForFacturaPrincipalId(id) }),
    );
    if (!destinoResult.Item) return res.status(404).json({ error: 'Factura no encontrada' });
    const destino = destinoResult.Item;
    // [SEC S-08]
    if (await rejectFacturaEmisorNoPermitido(req, destino, res)) return;
    if (destino.tipo !== 'IN') {
      return res.status(400).json({ error: 'La aplicación de exceso solo aplica a facturas de gasto' });
    }

    const todas = await facturasDelPar(destino);
    const candidatas = filtrarFacturasConExceso(destino, todas).map((f) => ({
      id_factura: f.id_factura,
      numero_factura: f.numero_factura || '',
      numero_factura_proveedor: f.numero_factura_proveedor || '',
      empresa_nombre: f.empresa_nombre || '',
      emisor_nombre: f.emisor_nombre || '',
      fecha_emision: f.fecha_emision || '',
      estado: f.estado || '',
      total_factura: f.total_factura,
      total_cobrado: f.total_cobrado,
      exceso_pendiente: excesoPendienteEfectivo(f),
      etiqueta: etiquetaFacturaExceso(f),
    }));
    candidatas.sort((a, b) => String(b.fecha_emision || '').localeCompare(String(a.fecha_emision || '')));
    res.json({ ok: true, facturas: candidatas });
  } catch (err) {
    responderError(res, err, { mensaje: 'Error al listar excesos disponibles' });
  }
});

// [SEC S-01]
router.post('/facturacion/facturas/:id/pagos/compensacion', requirePermission('facturacion.cobrar_pagar'), async (req, res) => {
  const b = req.body || {};
  const { usuario_id, usuario_nombre } = usuarioAuditoria(req);
  try {
    const origenResult = await docClient.send(
      new GetCommand({ TableName: tables.facturas, Key: await keyForFacturaPrincipalId(req.params.id) }),
    );
    if (!origenResult.Item) return res.status(404).json({ error: 'Factura no encontrada' });
    // [SEC S-08]
    if (await rejectFacturaEmisorNoPermitido(req, origenResult.Item, res)) return;

    const remesaActiva = await findRemesaActivaDeFactura(req.params.id);
    if (remesaActiva) {
      return res.status(409).json({
        error: `Esta factura está en la remesa «${remesaActiva.nombre || remesaActiva.remesaId}»`,
        code: 'FACTURA_EN_REMESA',
        remesaActiva,
      });
    }
    const idsDestino = [...new Set(
      (Array.isArray(b.facturas_compensar) ? b.facturas_compensar : [])
        .map((x) => String(x).trim())
        .filter(Boolean),
    )];
    for (const idDestino of idsDestino) {
      const remesaDestino = await findRemesaActivaDeFactura(idDestino);
      if (remesaDestino) {
        return res.status(409).json({
          error: `La factura destino está en la remesa «${remesaDestino.nombre || remesaDestino.remesaId}»`,
          code: 'FACTURA_EN_REMESA',
          remesaActiva: remesaDestino,
        });
      }
    }
    const result = await registrarPagoCompensacion({
      id_factura_origen: req.params.id,
      facturas_compensar: b.facturas_compensar,
      importe: b.importe,
      fecha: b.fecha,
      observaciones: b.observaciones,
      usuario_id,
      usuario_nombre,
    });
    res.json(result);
  } catch (err) {
    responderError(res, err, { mensaje: 'Error al registrar compensación' });
  }
});

// [SEC S-01]
router.post('/facturacion/facturas/:id/pagos/aplicacion-exceso', requirePermission('facturacion.cobrar_pagar'), async (req, res) => {
  const b = req.body || {};
  const { usuario_id, usuario_nombre } = usuarioAuditoria(req);
  try {
    const destinoResult = await docClient.send(
      new GetCommand({ TableName: tables.facturas, Key: await keyForFacturaPrincipalId(req.params.id) }),
    );
    if (!destinoResult.Item) return res.status(404).json({ error: 'Factura no encontrada' });
    // [SEC S-08]
    if (await rejectFacturaEmisorNoPermitido(req, destinoResult.Item, res)) return;

    const remesaDestino = await findRemesaActivaDeFactura(req.params.id);
    if (remesaDestino) {
      return res.status(409).json({
        error: `Esta factura está en la remesa «${remesaDestino.nombre || remesaDestino.remesaId}»`,
        code: 'FACTURA_EN_REMESA',
        remesaActiva: remesaDestino,
      });
    }
    const idExceso = String(b.id_factura_exceso || '').trim();
    if (idExceso) {
      const remesaOrigen = await findRemesaActivaDeFactura(idExceso);
      if (remesaOrigen) {
        return res.status(409).json({
          error: `La factura con exceso está en la remesa «${remesaOrigen.nombre || remesaOrigen.remesaId}»`,
          code: 'FACTURA_EN_REMESA',
          remesaActiva: remesaOrigen,
        });
      }
    }

    const result = await aplicarExcesoPago({
      id_factura: req.params.id,
      id_factura_exceso: b.id_factura_exceso,
      importe: b.importe,
      fecha: b.fecha,
      observaciones: b.observaciones,
      usuario_id,
      usuario_nombre,
    });
    res.json(result);
  } catch (err) {
    responderError(res, err, { mensaje: 'Error al aplicar exceso' });
  }
});

/** Acepta JSON o multipart/form-data (campo archivo `recibo`). */
function maybeUploadReciboPago(req, res, next) {
  const ct = req.headers['content-type'] || '';
  if (ct.includes('multipart/form-data')) {
    return upload.single('recibo')(req, res, next);
  }
  next();
}

// [SEC S-01]
router.post('/facturacion/facturas/:id/pagos', requirePermission('facturacion.cobrar_pagar'), maybeUploadReciboPago, async (req, res) => {
  const id_factura = req.params.id;
  const b = req.body || {};
  const fechaRaw = b.fecha;
  const importe = b.importe;
  const metodo_pago = b.metodo_pago;
  const cuenta_caja = b.cuenta_caja;
  const referencia = b.referencia;
  const observaciones = b.observaciones;
  const { usuario_id, usuario_nombre } = usuarioAuditoria(req);

  try {
    const remesaActiva = await findRemesaActivaDeFactura(id_factura);
    if (remesaActiva) {
      return res.status(409).json({
        error: `Esta factura está en la remesa «${remesaActiva.nombre || remesaActiva.remesaId}»`,
        code: 'FACTURA_EN_REMESA',
        remesaActiva,
      });
    }

    const existing = await docClient.send(new GetCommand({ TableName: tables.facturas, Key: await keyForFacturaPrincipalId(id_factura) }));
    if (!existing.Item) return res.status(404).json({ error: 'Factura no encontrada' });
    // [SEC S-08]
    if (await rejectFacturaEmisorNoPermitido(req, existing.Item, res)) return;

    let recibo_file_key = '';
    let recibo_nombre = '';
    if (req.file && req.file.buffer) {
      const buf = normalizeUploadBuffer(req.file.buffer); // [SEC S-06]
      const detectedMime = assertBufferMimeAllowed(buf, req.file.mimetype); // [SEC S-06]
      const safeName = sanitizeUploadFileName(req.file.originalname); // [SEC S-06]
      const ext = safeName.includes('.') ? safeName.split('.').pop() : 'bin';
      recibo_file_key = `facturas/${id_factura}/recibos/${Date.now()}_${uuid().slice(0, 8)}.${ext}`;
      await s3.send(
        new PutObjectCommand({
          Bucket: S3_BUCKET,
          Key: recibo_file_key,
          Body: buf,
          ContentType: detectedMime || req.file.mimetype || 'application/octet-stream',
        })
      );
      recibo_nombre = safeName;
    }

    const result = await registrarPagoFactura({
      id_factura,
      fecha: fechaRaw,
      importe,
      metodo_pago,
      cuenta_caja,
      referencia,
      observaciones,
      usuario_id,
      usuario_nombre,
      permitirSobrepago: true,
      saldar_abono: b.saldar_abono === true || b.saldar_abono === 'true',
      recibo_file_key,
      recibo_nombre,
    });
    res.json(result);
  } catch (err) {
    responderError(res, err);
  }
});

/**
 * Un intento de guardar la edición de un pago: recalcula el saldo sobre la
 * factura leída y escribe pago y factura juntos, con la versión leída como
 * condición. Muta `factura` con el resultado.
 */
async function guardarEdicionPago(pagoLeido, factura, { fechaIso, importeNum, metodo_pago, referencia, observaciones, usuario_id }) {
  const versionLeida = factura.version;
  const importeAnterior = round2(Number(pagoLeido.importe) || 0);
  const delta = round2(importeNum - importeAnterior);
  const saldar = pagoLeido.saldar_abono === true;
  if (saldar) {
    const saldoReal = round2((Number(factura.total_factura) || 0) - (Number(factura.total_cobrado) || 0));
    const credito = round2((saldoReal < 0 ? -saldoReal : 0) + importeAnterior);
    if (importeNum > credito + 0.001) {
      throw Object.assign(
        new Error(`Importe ${importeNum} supera el crédito del abono (${credito})`),
        { status: 400 },
      );
    }
  }
  const nuevoTotalCobrado = saldar
    ? round2((Number(factura.total_cobrado) || 0) - delta)
    : round2(Math.max(0, (Number(factura.total_cobrado) || 0) + delta));
  const nuevoSaldo = round2(factura.total_factura - nuevoTotalCobrado);

  let nuevoEstado = factura.estado;
  if (saldar) {
    nuevoEstado = estadoTrasSaldoFirmado(factura, nuevoTotalCobrado, nuevoSaldo);
  } else if (nuevoSaldo <= 0 && factura.estado !== 'anulada') {
    nuevoEstado = factura.tipo === 'OUT' ? 'cobrada' : 'pagada';
  } else if (nuevoTotalCobrado <= 0 && factura.estado !== 'anulada') {
    nuevoEstado = factura.tipo === 'OUT' ? 'emitida' : 'pendiente_pago';
  } else if (nuevoTotalCobrado > 0 && nuevoSaldo > 0) {
    nuevoEstado = factura.tipo === 'OUT' ? 'parcialmente_cobrada' : 'parcialmente_pagada';
  }

  const pagoActualizado = {
    ...pagoLeido,
    fecha: fechaIso,
    importe: importeNum,
    metodo_pago: metodo_pago || '',
    referencia: referencia || '',
    observaciones: observaciones || '',
    modificado_por: usuario_id || '',
    modificado_en: now(),
  };

  factura.total_cobrado = nuevoTotalCobrado;
  factura.saldo_pendiente = saldar
    ? (Math.abs(nuevoSaldo) <= 0.001 ? 0 : nuevoSaldo)
    : Math.max(0, nuevoSaldo);
  factura.estado = nuevoEstado;
  if (saldar) factura.exceso_pendiente = excesoSegunSigno(factura.total_factura, nuevoTotalCobrado);
  else recalcularExcesoPendiente(factura);
  factura.modificado_por = usuario_id || '';
  factura.modificado_en = now();

  await docClient.send(new TransactWriteCommand({
    TransactItems: [
      { Put: putFacturaVersionada(factura, versionLeida) },
      {
        Put: {
          TableName: tables.facturasPagos,
          Item: aplicarClavesPago(pagoActualizado),
          ConditionExpression: 'attribute_exists(id_pago)',
        },
      },
    ],
  }));
  return { pagoActualizado, importeAnterior, nuevoEstado };
}

// [SEC S-01]
router.put('/facturacion/pagos/:id_factura/:id_pago', requirePermission('facturacion.cobrar_pagar'), async (req, res) => {
  const { id_factura, id_pago } = req.params;
  const b = req.body || {};
  const fechaRaw = b.fecha;
  const importe = b.importe;
  const metodo_pago = b.metodo_pago;
  const referencia = b.referencia;
  const observaciones = b.observaciones;
  const usuario_id = b.usuario_id;
  const usuario_nombre = b.usuario_nombre;

  const fechaIso = fechaToIsoGuardada(fechaRaw);
  if (!fechaIso || !/^\d{4}-\d{2}-\d{2}$/.test(fechaIso)) {
    return res.status(400).json({ error: 'La fecha es obligatoria (AAAA-MM-DD o dd/mm/aaaa)' });
  }

  const importeNum = round2(Number(importe));
  if (!importe || Number.isNaN(importeNum) || importeNum <= 0) {
    return res.status(400).json({ error: 'Importe debe ser mayor que 0' });
  }

  try {
    const remesaActiva = await findRemesaActivaDeFactura(id_factura);
    if (remesaActiva) {
      return res.status(409).json({
        error: `Esta factura está en la remesa «${remesaActiva.nombre || remesaActiva.remesaId}»`,
        code: 'FACTURA_EN_REMESA',
        remesaActiva,
      });
    }

    const pagoResult = await docClient.send(
      new GetCommand({ TableName: tables.facturasPagos, Key: { id_factura, id_pago } }),
    );
    if (!pagoResult.Item) return res.status(404).json({ error: 'Pago no encontrado' });
    if (String(pagoResult.Item.metodo_pago || '') === METODO_PAGO_COMPENSACION) {
      return res.status(400).json({
        error: 'Los pagos por compensación no se pueden editar. Contacta con administración si necesitas corregirlos.',
      });
    }
    if (String(pagoResult.Item.metodo_pago || '') === METODO_PAGO_APLICACION_EXCESO) {
      return res.status(400).json({
        error: 'Los pagos por aplicación de exceso no se pueden editar. Contacta con administración si necesitas corregirlos.',
      });
    }
    await assertSinAplicacionesExcesoEnFactura(id_factura);
    const metodoNorm = String(metodo_pago || '').trim().toLowerCase();
    if (metodoNorm === METODO_PAGO_COMPENSACION) {
      return res.status(400).json({
        error: 'La compensación entre facturas debe registrarse desde el flujo dedicado de compensación',
      });
    }
    if (metodoNorm === METODO_PAGO_APLICACION_EXCESO) {
      return res.status(400).json({
        error: 'La aplicación de exceso debe registrarse desde el flujo dedicado de aplicación de exceso',
      });
    }

    const facResult = await docClient.send(
      new GetCommand({ TableName: tables.facturas, Key: await keyForFacturaPrincipalId(id_factura) }),
    );
    if (!facResult.Item) return res.status(404).json({ error: 'Factura no encontrada' });
    let factura = facResult.Item;
    // [SEC S-08]
    if (await rejectFacturaEmisorNoPermitido(req, factura, res)) return;

    const cambios = { fechaIso, importeNum, metodo_pago, referencia, observaciones, usuario_id };
    const { pagoActualizado, importeAnterior, nuevoEstado } = await conReintentoFactura(async (intento) => {
      if (intento === 1) return guardarEdicionPago(pagoResult.Item, factura, cambios);
      const [pagoFresco, facturaFresca] = await Promise.all([
        docClient.send(new GetCommand({
          TableName: tables.facturasPagos, Key: { id_factura, id_pago }, ConsistentRead: true,
        })),
        docClient.send(new GetCommand({
          TableName: tables.facturas, Key: await keyForFacturaPrincipalId(id_factura), ConsistentRead: true,
        })),
      ]);
      if (!pagoFresco.Item) throw Object.assign(new Error('Pago no encontrado'), { status: 404 });
      if (!facturaFresca.Item) throw Object.assign(new Error('Factura no encontrada'), { status: 404 });
      // El alcance por sociedad se comprobó con la primera lectura.
      if (String(facturaFresca.Item.emisor_id ?? '') !== String(factura.emisor_id ?? '')) throw errorFacturaCambiada();
      factura = facturaFresca.Item;
      return guardarEdicionPago(pagoFresco.Item, factura, cambios);
    });
    await registrarAuditoria(id_factura, 'editar_pago', usuario_id, usuario_nombre, {
      id_pago,
      importe_anterior: importeAnterior,
      importe_nuevo: importeNum,
      metodo_pago,
      nuevo_estado: nuevoEstado,
    });

    res.json({ ok: true, pago: pagoActualizado, factura });
  } catch (err) {
    responderError(res, err);
  }
});

// [SEC S-01]
router.delete('/facturacion/pagos/:id_factura/:id_pago', requirePermission('facturacion.cobrar_pagar'), async (req, res) => {
  const { id_factura, id_pago } = req.params;
  const { usuario_id, usuario_nombre } = req.body || {};

  try {
    const facResult = await docClient.send(
      new GetCommand({ TableName: tables.facturas, Key: await keyForFacturaPrincipalId(id_factura) }),
    );
    if (!facResult.Item) return res.status(404).json({ error: 'Factura no encontrada' });
    // [SEC S-08]
    if (await rejectFacturaEmisorNoPermitido(req, facResult.Item, res)) return;

    // El borrado y el recálculo del estado viven en `lib/facturacion/eliminarPago.js`:
    // los comparte con deshacer una conciliación bancaria.
    const { factura } = await eliminarPagoFactura({
      id_factura,
      id_pago,
      usuario_id,
      usuario_nombre,
      factura: facResult.Item,
    });
    res.json({ ok: true, factura });
  } catch (err) {
    responderError(res, err, { extra: err.remesaActiva && { remesaActiva: err.remesaActiva } });
  }
});

// ─── MÉTRICAS / RESUMEN ───

// [SEC S-01]
router.get('/facturacion/metricas', requirePermission('facturacion.ver'), async (req, res) => {
  try {
    const empresaIdFiltro = String(req.query.empresaId || '').trim();
    const anioQ = parseInt(String(req.query.anio || ''), 10);
    const mesQ = parseInt(String(req.query.mes || ''), 10);
    const tieneAnio = Number.isFinite(anioQ) && anioQ >= 1970 && anioQ <= 2100;
    const tieneFiltroMes = tieneAnio && Number.isFinite(mesQ) && mesQ >= 1 && mesQ <= 12;
    const prefijoMes = tieneFiltroMes
      ? `${anioQ}-${String(mesQ).padStart(2, '0')}`
      : null;
    const prefijoAnio = (!tieneFiltroMes && tieneAnio) ? `${anioQ}-` : null;

    let desdeIndice;
    let hastaIndice;
    if (tieneFiltroMes) {
      const ancla = new Date(anioQ, mesQ - 1, 1);
      ({ desde: desdeIndice, hasta: hastaIndice } = rangoMesesLocal(ancla, 12));
    } else if (tieneAnio) {
      desdeIndice = `${anioQ}-01-01`;
      hastaIndice = `${anioQ}-12-31`;
    } else {
      ({ desde: desdeIndice, hasta: hastaIndice } = rangoMesesLocal(new Date(), 12));
    }
    let facturas = await facturasTipoFecha(desdeIndice, hastaIndice);
    // [SEC S-08]
    const empresasOk = await empresasPermitidasDelUsuario(req.user);
    facturas = facturas.filter((f) => facturaEmisorPermitido(f, empresasOk));

    let out = facturas.filter((f) => f.tipo === 'OUT');
    let inF = facturas.filter((f) => f.tipo === 'IN');
    if (empresaIdFiltro) {
      out = out.filter((f) => String(f.emisor_id || '').trim() === empresaIdFiltro);
      inF = inF.filter((f) => String(f.emisor_id || '').trim() === empresaIdFiltro);
    }
    if (prefijoMes) {
      const enMes = (f) => (f.fecha_emision || '').startsWith(prefijoMes);
      out = out.filter(enMes);
      inF = inF.filter(enMes);
    } else if (prefijoAnio) {
      const enAnio = (f) => (f.fecha_emision || '').startsWith(prefijoAnio);
      out = out.filter(enAnio);
      inF = inF.filter(enAnio);
    }

    const activas = (arr) => arr.filter((f) => f.estado !== 'borrador' && f.estado !== 'anulada');

    const totalEmitido = activas(out).reduce((s, f) => s + (f.total_factura || 0), 0);
    const totalCobrado = out.reduce((s, f) => s + (f.total_cobrado || 0), 0);
    const totalPendienteCobro = out.filter((f) => !['anulada', 'borrador', 'cobrada'].includes(f.estado)).reduce((s, f) => s + (f.saldo_pendiente || 0), 0);
    const facturasVencidas = out.filter((f) => f.estado === 'vencida');

    const totalGastos = activas(inF).reduce((s, f) => s + (f.total_factura || 0), 0);
    const totalPagado = inF.reduce((s, f) => s + (f.total_cobrado || 0), 0);
    const totalPendientePago = inF.filter((f) => !['anulada', 'borrador', 'pagada'].includes(f.estado)).reduce((s, f) => s + (f.saldo_pendiente || 0), 0);

    const pad2 = (n) => String(n).padStart(2, '0');
    const meses = [];
    if (prefijoMes) {
      for (let i = 11; i >= 0; i--) {
        const d = new Date(anioQ, mesQ - 1 - i, 1);
        meses.push(`${d.getFullYear()}-${pad2(d.getMonth() + 1)}`);
      }
    } else if (prefijoAnio) {
      for (let m = 0; m < 12; m++) {
        meses.push(`${anioQ}-${pad2(m + 1)}`);
      }
    } else {
      const hoy = new Date();
      for (let i = 11; i >= 0; i--) {
        const d = new Date(hoy.getFullYear(), hoy.getMonth() - i, 1);
        meses.push(`${d.getFullYear()}-${pad2(d.getMonth() + 1)}`);
      }
    }

    const tieneFiltroPeriodo = !!(prefijoMes || prefijoAnio);
    const outBase = tieneFiltroPeriodo ? facturas.filter((f) => f.tipo === 'OUT') : out;
    const inBase = tieneFiltroPeriodo ? facturas.filter((f) => f.tipo === 'IN') : inF;
    let outChart = outBase;
    let inChart = inBase;
    if (empresaIdFiltro) {
      outChart = outChart.filter((f) => String(f.emisor_id || '').trim() === empresaIdFiltro);
      inChart = inChart.filter((f) => String(f.emisor_id || '').trim() === empresaIdFiltro);
    }

    const mensual = meses.map((mesKey) => {
      const outMes = activas(outChart).filter((f) => (f.fecha_emision || '').startsWith(mesKey));
      const inMes = activas(inChart).filter((f) => (f.fecha_emision || '').startsWith(mesKey));
      return {
        mes: mesKey,
        ingresos: round2(outMes.reduce((s, f) => s + (f.total_factura || 0), 0)),
        gastos: round2(inMes.reduce((s, f) => s + (f.total_factura || 0), 0)),
        cobrado: round2(outMes.reduce((s, f) => s + (f.total_cobrado || 0), 0)),
        pagado: round2(inMes.reduce((s, f) => s + (f.total_cobrado || 0), 0)),
        numOut: outMes.length,
        numIn: inMes.length,
      };
    });

    // Top 5 clientes por facturación
    const porCliente = {};
    activas(out).forEach((f) => {
      const k = f.empresa_nombre || 'Sin cliente';
      if (!porCliente[k]) porCliente[k] = { nombre: k, total: 0, count: 0 };
      porCliente[k].total += f.total_factura || 0;
      porCliente[k].count++;
    });
    const topClientes = Object.values(porCliente).sort((a, b) => b.total - a.total).slice(0, 5)
      .map((c) => ({ nombre: c.nombre, total: round2(c.total), count: c.count }));

    // Top 5 proveedores por gasto
    const porProveedor = {};
    activas(inF).forEach((f) => {
      const k = f.empresa_nombre || 'Sin proveedor';
      if (!porProveedor[k]) porProveedor[k] = { nombre: k, total: 0, count: 0 };
      porProveedor[k].total += f.total_factura || 0;
      porProveedor[k].count++;
    });
    const topProveedores = Object.values(porProveedor).sort((a, b) => b.total - a.total).slice(0, 5)
      .map((p) => ({ nombre: p.nombre, total: round2(p.total), count: p.count }));

    // Distribución por estado
    const estadosOut = {};
    out.forEach((f) => { estadosOut[f.estado] = (estadosOut[f.estado] || 0) + 1; });
    const estadosIn = {};
    inF.forEach((f) => { estadosIn[f.estado] = (estadosIn[f.estado] || 0) + 1; });

    res.json({
      empresaId: empresaIdFiltro || null,
      anio: tieneAnio ? anioQ : null,
      mes: tieneFiltroMes ? mesQ : null,
      metricas: {
        totalEmitido: round2(totalEmitido),
        totalCobrado: round2(totalCobrado),
        totalPendienteCobro: round2(totalPendienteCobro),
        facturasVencidasCount: facturasVencidas.length,
        facturasVencidasImporte: round2(facturasVencidas.reduce((s, f) => s + (f.saldo_pendiente || 0), 0)),
        totalGastos: round2(totalGastos),
        totalPagado: round2(totalPagado),
        totalPendientePago: round2(totalPendientePago),
        countOut: out.length,
        countIn: inF.length,
        margenNeto: round2(totalEmitido - totalGastos),
        mensual,
        topClientes,
        topProveedores,
        estadosOut,
        estadosIn,
      },
    });
  } catch (err) {
    responderError(res, err);
  }
});

// ─── ENVÍO EMAIL CON PDF ───

// [SEC S-01]
router.post('/facturacion/facturas/:id/enviar-email', requirePermission('facturacion.editar'), async (req, res) => {
  const id = req.params.id;
  const { destinatario, asunto, cuerpo, pdf_base64, usuario_id, usuario_nombre } = req.body || {};

  if (!destinatario) return res.status(400).json({ error: 'Falta destinatario' });
  if (!process.env.SMTP_USER) return res.status(500).json({ error: 'SMTP no configurado. Define SMTP_HOST, SMTP_USER y SMTP_PASS en variables de entorno.' });

  try {
    const existing = await docClient.send(new GetCommand({ TableName: tables.facturas, Key: await keyForFacturaPrincipalId(id) }));
    if (!existing.Item) return res.status(404).json({ error: 'Factura no encontrada' });
    const factura = existing.Item;
    // [SEC S-08]
    if (await rejectFacturaEmisorNoPermitido(req, factura, res)) return;

    const mailOptions = {
      from: process.env.SMTP_FROM || process.env.SMTP_USER,
      to: destinatario,
      subject: asunto || `Factura ${factura.numero_factura || id}`,
      html: cuerpo ? textoPlanoAHtml(cuerpo) : `
        <p>Estimado/a <strong>${escapeHtml(factura.empresa_nombre || 'cliente')}</strong>,</p>
        <p>Adjuntamos la factura <strong>${escapeHtml(factura.numero_factura || id)}</strong> por un total de <strong>${(factura.total_factura || 0).toFixed(2)} €</strong>.</p>
        <p>Quedamos a su disposición para cualquier consulta.</p>
        <p>Un saludo,<br/>IPG Hostelería</p>
      `,
      attachments: pdf_base64
        ? [{
            filename: `${factura.numero_factura || id}.pdf`,
            content: Buffer.from(pdf_base64, 'base64'),
            contentType: 'application/pdf',
          }]
        : [],
    };

    await enviarEmail(mailOptions);

    await registrarAuditoria(id, 'envio_email', usuario_id, usuario_nombre, {
      destinatario,
      asunto: mailOptions.subject,
    });

    res.json({ ok: true, message: `Email enviado a ${destinatario}` });
  } catch (err) {
    const rechazo = errorDestinatarioRechazado(err);
    if (rechazo) {
      logger.warn(
        { smtp: { code: err.code, responseCode: err.responseCode, command: err.command }, id_factura: id },
        '[enviar-email] destinatario rechazado por el SMTP',
      );
    }
    responderError(res, rechazo || err);
  }
});

// ─── MÉTRICAS AVANZADAS (cuadro de mando) ───

// [SEC S-01]
router.get('/facturacion/metricas-avanzadas', requirePermission('facturacion.ver'), async (req, res) => {
  try {
    const hoy = new Date();
    const { desde: desdeIndice, hasta: hastaIndice } = rangoMesesLocal(hoy, 24);
    let facturas = await facturasTipoFecha(desdeIndice, hastaIndice);
    // [SEC S-08]
    const empresasOk = await empresasPermitidasDelUsuario(req.user);
    facturas = facturas.filter((f) => facturaEmisorPermitido(f, empresasOk));

    const pagos = await pagosPorListado({ desde: desdeIndice, hasta: hastaIndice });
    const anioActual = hoy.getFullYear();
    const mesActual = hoy.getMonth();

    const activas = facturas.filter((f) => f.estado !== 'anulada');
    const out = activas.filter((f) => f.tipo === 'OUT');
    const inF = activas.filter((f) => f.tipo === 'IN');

    const empresaIdFiltro = String(req.query.empresaId || '').trim();
    const outS = empresaIdFiltro ? out.filter((f) => String(f.emisor_id || '').trim() === empresaIdFiltro) : out;
    /** Recibidas: misma sociedad del grupo que en emitidas (emisor = empresa receptora del gasto). */
    const inS = empresaIdFiltro ? inF.filter((f) => String(f.emisor_id || '').trim() === empresaIdFiltro) : inF;

    const empMap = new Map();
    for (const f of activas) {
      const id = String(f.emisor_id || '').trim();
      if (!id) continue;
      const nombre = String(f.emisor_nombre || '').trim() || id;
      if (!empMap.has(id)) empMap.set(id, nombre);
    }
    const empresasOpciones = [...empMap.entries()]
      .map(([id, nombre]) => ({ id, nombre }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));

    const idsFacturasScope = new Set();
    for (const f of outS) {
      if (f.id_factura) idsFacturasScope.add(f.id_factura);
    }
    for (const f of inS) {
      if (f.id_factura) idsFacturasScope.add(f.id_factura);
    }

    // Desglose mensual últimos 24 meses
    const meses24 = [];
    for (let i = 23; i >= 0; i--) {
      const d = new Date(anioActual, mesActual - i, 1);
      meses24.push(d.toISOString().slice(0, 7));
    }

    const mensual = meses24.map((mes) => {
      const oM = outS.filter((f) => f.estado !== 'borrador' && (f.fecha_emision || '').startsWith(mes));
      const iM = inS.filter((f) => f.estado !== 'borrador' && (f.fecha_emision || '').startsWith(mes));
      const ingresos = round2(oM.reduce((s, f) => s + (f.total_factura || 0), 0));
      const gastos = round2(iM.reduce((s, f) => s + (f.total_factura || 0), 0));
      return {
        mes,
        ingresos,
        gastos,
        margen: round2(ingresos - gastos),
        cobrado: round2(oM.reduce((s, f) => s + (f.total_cobrado || 0), 0)),
        pagado: round2(iM.reduce((s, f) => s + (f.total_cobrado || 0), 0)),
        numOut: oM.length,
        numIn: iM.length,
        baseIva: round2(oM.reduce((s, f) => s + (f.total_iva || 0), 0)),
        ivaSoportado: round2(iM.reduce((s, f) => s + (f.total_iva || 0), 0)),
      };
    });

    // Desglose trimestral año actual
    const trimestres = [0, 1, 2, 3].map((q) => {
      const mStart = q * 3;
      const mesesQ = [0, 1, 2].map((i) => {
        const d = new Date(anioActual, mStart + i, 1);
        return d.toISOString().slice(0, 7);
      });
      const oQ = outS.filter((f) => f.estado !== 'borrador' && mesesQ.some((m) => (f.fecha_emision || '').startsWith(m)));
      const iQ = inS.filter((f) => f.estado !== 'borrador' && mesesQ.some((m) => (f.fecha_emision || '').startsWith(m)));
      const ing = round2(oQ.reduce((s, f) => s + (f.total_factura || 0), 0));
      const gas = round2(iQ.reduce((s, f) => s + (f.total_factura || 0), 0));
      return {
        trimestre: `T${q + 1}`,
        ingresos: ing,
        gastos: gas,
        margen: round2(ing - gas),
        ivaRepercutido: round2(oQ.reduce((s, f) => s + (f.total_iva || 0), 0)),
        ivaSoportado: round2(iQ.reduce((s, f) => s + (f.total_iva || 0), 0)),
      };
    });

    // Año actual vs anterior
    const anioAnt = String(anioActual - 1);
    const anioCur = String(anioActual);
    const outAnt = outS.filter((f) => f.estado !== 'borrador' && (f.fecha_emision || '').startsWith(anioAnt));
    const outCur = outS.filter((f) => f.estado !== 'borrador' && (f.fecha_emision || '').startsWith(anioCur));
    const inAnt = inS.filter((f) => f.estado !== 'borrador' && (f.fecha_emision || '').startsWith(anioAnt));
    const inCur = inS.filter((f) => f.estado !== 'borrador' && (f.fecha_emision || '').startsWith(anioCur));

    const comparativa = {
      anioActual: {
        ingresos: round2(outCur.reduce((s, f) => s + (f.total_factura || 0), 0)),
        gastos: round2(inCur.reduce((s, f) => s + (f.total_factura || 0), 0)),
        numOut: outCur.length,
        numIn: inCur.length,
      },
      anioAnterior: {
        ingresos: round2(outAnt.reduce((s, f) => s + (f.total_factura || 0), 0)),
        gastos: round2(inAnt.reduce((s, f) => s + (f.total_factura || 0), 0)),
        numOut: outAnt.length,
        numIn: inAnt.length,
      },
    };

    // Aging (antigüedad deuda)
    const hoyStr = hoy.toISOString().slice(0, 10);
    const pendientes = outS.filter((f) => (f.saldo_pendiente || 0) > 0 && !['anulada', 'borrador', 'cobrada'].includes(f.estado));
    const aging = { corriente: 0, '30d': 0, '60d': 0, '90d': 0, mas90: 0 };
    pendientes.forEach((f) => {
      const fv = f.fecha_vencimiento || f.fecha_emision || '';
      if (!fv) { aging.corriente += f.saldo_pendiente || 0; return; }
      const dias = Math.floor((new Date(hoyStr).getTime() - new Date(fv).getTime()) / 86400000);
      if (dias <= 0) aging.corriente += f.saldo_pendiente || 0;
      else if (dias <= 30) aging['30d'] += f.saldo_pendiente || 0;
      else if (dias <= 60) aging['60d'] += f.saldo_pendiente || 0;
      else if (dias <= 90) aging['90d'] += f.saldo_pendiente || 0;
      else aging.mas90 += f.saldo_pendiente || 0;
    });
    Object.keys(aging).forEach((k) => { aging[k] = round2(aging[k]); });

    // Desglose IVA trimestral (para modelo 303)
    const ivaResumen = trimestres.map((t) => ({
      trimestre: t.trimestre,
      repercutido: t.ivaRepercutido,
      soportado: t.ivaSoportado,
      diferencia: round2(t.ivaRepercutido - t.ivaSoportado),
    }));

    // Actividad reciente (últimos pagos)
    const pagosRecientes = pagos
      .filter((p) => idsFacturasScope.has(p.id_factura))
      .sort((a, b) => (b.creado_en || '').localeCompare(a.creado_en || ''))
      .slice(0, 10)
      .map((p) => ({
        id_pago: p.id_pago,
        id_factura: p.id_factura,
        fecha: p.fecha,
        importe: p.importe,
        metodo_pago: p.metodo_pago,
        creado_por: p.creado_por_nombre || '',
      }));

    res.json({
      mensual,
      trimestres,
      comparativa,
      aging,
      ivaResumen,
      pagosRecientes,
      empresasOpciones,
      empresaId: empresaIdFiltro || null,
    });
  } catch (err) {
    responderError(res, err);
  }
});

// ─── Automatización: marcar facturas vencidas ───

// [SEC S-01]
const ESTADOS_REVISION_VENCIMIENTO = ['emitida', 'parcialmente_cobrada', 'pendiente_pago', 'parcialmente_pagada'];

router.post('/facturacion/check-vencimientos', requirePermission('facturacion.editar'), async (req, res) => {
  try {
    const hoy = now().slice(0, 10);
    const leidas = [];
    for (const estado of ESTADOS_REVISION_VENCIMIENTO) {
      leidas.push(...await facturasPorEstado(estado, { hasta: hoy }));
    }
    // [SEC S-08] Internas y globales revisan todo; el resto, solo sus sociedades.
    const facturas = filtrarPorEmpresa(await cargarAlcance(req), leidas, (f) => f.emisor_id);

    const pendientes = facturas.filter(
      (f) =>
        f.fecha_vencimiento &&
        f.fecha_vencimiento < hoy &&
        ESTADOS_REVISION_VENCIMIENTO.includes(f.estado),
    );

    let actualizadas = 0;
    let omitidas = 0;
    for (const f of pendientes) {
      // Solo si sigue en el estado leído: un pago que la deja pagada
      // entretanto no se convierte en 'vencida'.
      try {
        await docClient.send(
          new UpdateCommand(updateFacturaVersionado(conClavesFactura({
            Key: await keyForFacturaItem(f),
            UpdateExpression: 'SET estado = :e, actualizado_en = :ts',
            ConditionExpression: '#estado = :estadoLeido',
            ExpressionAttributeNames: { '#estado': 'estado' },
            ExpressionAttributeValues: { ':e': 'vencida', ':ts': now(), ':estadoLeido': f.estado },
          }, { ...f, estado: 'vencida' }))),
        );
      } catch (err) {
        if (err?.name !== 'ConditionalCheckFailedException') throw err;
        omitidas++;
        continue;
      }
      await registrarAuditoria(f.id_factura, 'vencimiento_auto', 'sistema', 'Sistema', {
        estado_anterior: f.estado,
        fecha_vencimiento: f.fecha_vencimiento,
      });
      actualizadas++;
    }

    res.json({ ok: true, revisadas: facturas.length, actualizadas, omitidas });
  } catch (err) {
    responderError(res, err);
  }
});

// ─── CONCILIACIÓN ALBARÁN ↔ FACTURA IN ───

/** Reemplaza el array completo `albaranes_conciliados` de una factura IN. */
// [SEC S-01]
router.put('/facturacion/facturas/:id/albaranes-conciliados', requirePermission('facturacion.emitir'), async (req, res) => {
  const id = req.params.id;
  const body = req.body || {};
  const { usuario_id, usuario_nombre } = usuarioAuditoria(req);

  try {
    const existing = await docClient.send(
      new GetCommand({ TableName: tables.facturas, Key: await keyForFacturaPrincipalId(id) }),
    );
    if (!existing.Item) return res.status(404).json({ error: 'Factura no encontrada' });
    // [SEC S-08]
    if (await rejectFacturaEmisorNoPermitido(req, existing.Item, res)) return;

    const factura = existing.Item;
    if (String(factura.tipo || '').toUpperCase() !== 'IN') {
      return res.status(400).json({ error: 'Solo facturas de tipo IN admiten albaranes conciliados' });
    }
    if (String(factura.estado || '').toLowerCase() !== 'pendiente_revision') {
      return res.status(409).json({
        error: 'No se pueden modificar albaranes conciliados tras validar la factura',
      });
    }

    const fechaFactura =
      fechaEmisionFacturaAIso(factura.fecha_emision) || fechaToIsoGuardada(factura.fecha_emision) || '';
    const sanitized = sanitizeAlbaranesConciliados(body.albaranes_conciliados, {
      id_factura: factura.id_factura || id,
      numero_factura: numeroFacturaParaConciliacion(factura),
      fecha_factura: fechaFactura,
      ahoraIso: now(),
      asignado_por: usuario_nombre,
      asignado_por_id: usuario_id,
    });
    if (!sanitized.ok) {
      return res.status(400).json({ error: sanitized.error });
    }

    const ts = now();
    await docClient.send(
      new UpdateCommand(updateFacturaVersionado(conClavesFactura({
        Key: await keyForFacturaPrincipalId(id),
        UpdateExpression: 'SET albaranes_conciliados = :a, actualizado_en = :ts',
        ExpressionAttributeValues: { ':a': sanitized.items, ':ts': ts },
      }, factura))),
    );

    await registrarAuditoria(id, 'albaranes_conciliados', usuario_id, usuario_nombre, {
      count: sanitized.items.length,
      keys: sanitized.items.map((x) => x.key),
    });

    res.json({
      ok: true,
      albaranes_conciliados: sanitized.items,
      factura: {
        id_factura: factura.id_factura || id,
        albaranes_conciliados: sanitized.items,
        actualizado_en: ts,
      },
    });
  } catch (err) {
    responderError(res, err);
  }
});

/**
 * Reemplaza el array `albaranes_faltantes` de una factura IN (albaranes citados
 * en la factura que no están en Ágora). A diferencia de los conciliados, se
 * puede anotar después de validar la factura.
 */
// [SEC S-01]
router.put('/facturacion/facturas/:id/albaranes-faltantes', requirePermission('facturacion.emitir'), async (req, res) => {
  const id = req.params.id;
  const body = req.body || {};
  const { usuario_id, usuario_nombre } = usuarioAuditoria(req);

  try {
    const existing = await docClient.send(
      new GetCommand({ TableName: tables.facturas, Key: await keyForFacturaPrincipalId(id) }),
    );
    if (!existing.Item) return res.status(404).json({ error: 'Factura no encontrada' });
    // [SEC S-08]
    if (await rejectFacturaEmisorNoPermitido(req, existing.Item, res)) return;

    const factura = existing.Item;
    if (String(factura.tipo || '').toUpperCase() !== 'IN') {
      return res.status(400).json({ error: 'Solo facturas de tipo IN admiten albaranes que faltan' });
    }
    if (String(factura.estado || '').toLowerCase() === 'anulada') {
      return res.status(409).json({ error: 'No se pueden anotar albaranes que faltan en una factura anulada' });
    }

    const sanitized = sanitizeAlbaranesFaltantes(body.albaranes_faltantes, {
      ahoraIso: now(),
      creado_por: req.user?.Nombre || req.user?.email || '',
      creado_por_id: req.user?.sub || '',
      previos: factura.albaranes_faltantes,
    });
    if (!sanitized.ok) {
      return res.status(400).json({ error: sanitized.error });
    }

    const versionEsperada = body.version ?? null;
    if (versionEsperada !== null && !(Number.isInteger(versionEsperada) && versionEsperada >= 1)) {
      return res.status(400).json({ error: 'version debe ser un entero mayor o igual que 1' });
    }

    const ts = now();
    let escrito;
    try {
      escrito = await docClient.send(
        new UpdateCommand(updateFacturaVersionado(conClavesFactura({
          Key: await keyForFacturaPrincipalId(id),
          UpdateExpression: 'SET albaranes_faltantes = :a, actualizado_en = :ts',
          ...(versionEsperada !== null && {
            ConditionExpression: '#ver = :vEsp OR (attribute_not_exists(#ver) AND :vEsp = :verUno)',
          }),
          ExpressionAttributeValues: {
            ':a': sanitized.items,
            ':ts': ts,
            ...(versionEsperada !== null && { ':vEsp': versionEsperada }),
          },
          ReturnValues: 'UPDATED_NEW',
        }, factura))),
      );
    } catch (err) {
      if (versionEsperada !== null && esConflictoEscritura(err)) throw errorFacturaCambiada();
      throw err;
    }

    await registrarAuditoria(id, 'albaranes_faltantes', usuario_id, usuario_nombre, {
      count: sanitized.items.length,
      numeros: sanitized.items.map((x) => x.numero_norm),
    });

    res.json({ ok: true, albaranes_faltantes: sanitized.items, version: escrito?.Attributes?.version });
  } catch (err) {
    responderError(res, err);
  }
});

// ─── ADJUNTOS (S3) ───

// [SEC S-01]
router.post('/facturacion/facturas/:id/adjuntos', requirePermission('facturacion.editar'), upload.single('file'), async (req, res) => {
  const id = req.params.id;
  if (!req.file) return res.status(400).json({ error: 'No se recibió archivo' });

  try {
    const buf = normalizeUploadBuffer(req.file.buffer); // [SEC S-06]
    const detectedMime = assertBufferMimeAllowed(buf, req.file.mimetype); // [SEC S-06]
    const safeName = sanitizeUploadFileName(req.file.originalname); // [SEC S-06]

    const existing = await docClient.send(new GetCommand({ TableName: tables.facturas, Key: await keyForFacturaPrincipalId(id) }));
    if (!existing.Item) return res.status(404).json({ error: 'Factura no encontrada' });
    // [SEC S-08]
    if (await rejectFacturaEmisorNoPermitido(req, existing.Item, res)) return;

    const ext = safeName.includes('.') ? safeName.split('.').pop() : 'bin';
    const fileKey = `facturas/${id}/${Date.now()}_${uuid().slice(0, 8)}.${ext}`;

    await s3.send(new PutObjectCommand({
      Bucket: S3_BUCKET,
      Key: fileKey,
      Body: buf,
      ContentType: detectedMime || req.file.mimetype,
    }));

    const nuevo = {
      id: uuid(),
      fileKey,
      nombre: safeName,
      tipo: detectedMime || req.file.mimetype,
      size: buf.length,
      subido_en: now(),
      subido_por: req.body.usuario_nombre || '',
    };
    let adjuntos;
    try {
      ({ adjuntos } = await reescribirAdjuntosFactura(id, existing.Item, (lista) => ({ adjuntos: [...lista, nuevo] })));
    } catch (err) {
      // Sin la entrada en la lista, el fichero subido no lo ve nadie.
      await s3.send(new DeleteObjectCommand({ Bucket: S3_BUCKET, Key: fileKey })).catch((e) => {
        logger.error({ err: e, fileKey }, '[facturacion/adjuntos] no se pudo borrar el fichero huérfano');
      });
      throw err;
    }

    await registrarAuditoria(id, 'adjunto_subido', req.body.usuario_id, req.body.usuario_nombre, {
      nombre: safeName,
      fileKey,
    });

    res.json({ ok: true, adjuntos });
  } catch (err) {
    responderError(res, err);
  }
});

/**
 * Sustituye un adjunto por otro fichero, en el mismo sitio de la lista, y borra
 * el anterior en S3. Si era el documento de la factura (`documento_file_key` o
 * el primero), el puntero pasa al fichero nuevo. No modifica fechas ni importes.
 */
// [SEC S-01]
router.put('/facturacion/facturas/:id/adjuntos/:adjId', requirePermission('facturacion.editar'), upload.single('file'), async (req, res) => {
  const { id, adjId } = req.params;
  if (!req.file) return res.status(400).json({ error: 'No se recibió archivo' });

  let fileKeyNuevo = '';
  let guardado = false;
  try {
    const buf = normalizeUploadBuffer(req.file.buffer); // [SEC S-06]
    const detectedMime = assertBufferMimeAllowed(buf, req.file.mimetype); // [SEC S-06]
    const safeName = sanitizeUploadFileName(req.file.originalname); // [SEC S-06]

    const existing = await docClient.send(new GetCommand({ TableName: tables.facturas, Key: await keyForFacturaPrincipalId(id) }));
    if (!existing.Item) return res.status(404).json({ error: 'Factura no encontrada' });
    // [SEC S-08]
    if (await rejectFacturaEmisorNoPermitido(req, existing.Item, res)) return;

    const ext = safeName.includes('.') ? safeName.split('.').pop() : 'bin';
    fileKeyNuevo = `facturas/${id}/${Date.now()}_${uuid().slice(0, 8)}.${ext}`;

    await s3.send(new PutObjectCommand({
      Bucket: S3_BUCKET,
      Key: fileKeyNuevo,
      Body: buf,
      ContentType: detectedMime || req.file.mimetype,
    }));

    const nuevo = {
      fileKey: fileKeyNuevo,
      nombre: safeName,
      tipo: detectedMime || req.file.mimetype,
      size: buf.length,
      subido_en: now(),
      subido_por: req.body.usuario_nombre || '',
    };

    const { adjuntos, clavesABorrar, nombreAnterior, version } = await reescribirAdjuntosFactura(id, existing.Item, (lista, factura) => (
      sustituirAdjuntoEnLista(lista, factura, adjId, nuevo)
    ));
    guardado = true;

    for (const key of clavesABorrar) {
      await s3.send(new DeleteObjectCommand({ Bucket: S3_BUCKET, Key: key })).catch((e) => {
        logger.error({ err: e, fileKey: key }, '[facturacion/adjuntos] no se pudo borrar el fichero sustituido');
      });
    }

    await registrarAuditoria(id, 'adjunto_sustituido', req.body.usuario_id, req.body.usuario_nombre, {
      nombre_anterior: nombreAnterior,
      nombre: safeName,
      fileKey: fileKeyNuevo,
    });

    res.json({ ok: true, adjuntos, version });
  } catch (err) {
    if (fileKeyNuevo && !guardado) {
      await s3.send(new DeleteObjectCommand({ Bucket: S3_BUCKET, Key: fileKeyNuevo })).catch((e) => {
        logger.error({ err: e, fileKey: fileKeyNuevo }, '[facturacion/adjuntos] no se pudo borrar el fichero huérfano');
      });
    }
    responderError(res, err);
  }
});

// [SEC S-01]
router.get('/facturacion/facturas/:id/adjuntos', requirePermission('facturacion.ver'), async (req, res) => {
  const id = req.params.id;
  try {
    const existing = await docClient.send(new GetCommand({ TableName: tables.facturas, Key: await keyForFacturaPrincipalId(id) }));
    if (!existing.Item) return res.status(404).json({ error: 'Factura no encontrada' });
    // [SEC S-08]
    if (await rejectFacturaEmisorNoPermitido(req, existing.Item, res)) return;

    let adjuntos = Array.isArray(existing.Item.adjuntos) ? [...existing.Item.adjuntos] : [];
    if (adjuntos.length === 0 && existing.Item.documento_file_key) {
      adjuntos = [
        {
          id: 'documento',
          fileKey: existing.Item.documento_file_key,
          nombre: existing.Item.documento_nombre || '',
          tipo: 'application/octet-stream',
          size: 0,
        },
      ];
    }
    const withUrls = await Promise.all(
      adjuntos.map(async (a) => {
        const cmd = new GetObjectCommand({ Bucket: S3_BUCKET, Key: a.fileKey });
        const url = await getSignedUrl(s3, cmd, { expiresIn: 3600 });
        return { ...a, url };
      })
    );

    res.json({ adjuntos: withUrls });
  } catch (err) {
    responderError(res, err);
  }
});

// [SEC S-01]
router.delete('/facturacion/facturas/:id/adjuntos/:adjId', requirePermission('facturacion.editar'), async (req, res) => {
  const { id, adjId } = req.params;
  const { usuario_id, usuario_nombre } = req.body || {};

  try {
    const existing = await docClient.send(new GetCommand({ TableName: tables.facturas, Key: await keyForFacturaPrincipalId(id) }));
    if (!existing.Item) return res.status(404).json({ error: 'Factura no encontrada' });
    // [SEC S-08]
    if (await rejectFacturaEmisorNoPermitido(req, existing.Item, res)) return;

    const { adj } = await reescribirAdjuntosFactura(id, existing.Item, (lista) => {
      const encontrado = lista.find((a) => a.id === adjId);
      if (!encontrado) throw Object.assign(new Error('Adjunto no encontrado'), { status: 404 });
      return { adjuntos: lista.filter((a) => a.id !== adjId), adj: encontrado };
    });

    // Primero sale de la lista: si el borrado en S3 falla, queda un fichero sin
    // referencia en vez de una entrada que apunta a un fichero borrado.
    await s3.send(new DeleteObjectCommand({ Bucket: S3_BUCKET, Key: adj.fileKey })).catch((e) => {
      logger.error({ err: e, fileKey: adj.fileKey }, '[facturacion/adjuntos] no se pudo borrar el fichero en S3');
    });

    await registrarAuditoria(id, 'adjunto_eliminado', usuario_id, usuario_nombre, { nombre: adj.nombre });

    res.json({ ok: true });
  } catch (err) {
    responderError(res, err);
  }
});

/**
 * Guarda la lista de adjuntos que devuelve `cambiar(lista, factura)` (`{ adjuntos, ... }`),
 * condicionada a la versión leída: si otra subida o borrado escribió entretanto, se
 * relee y se vuelve a aplicar sobre su lista en vez de pisarla.
 */
async function reescribirAdjuntosFactura(id, leida, cambiar) {
  const Key = await keyForFacturaPrincipalId(id);
  return conReintentoFactura(async (intento) => {
    let factura = leida;
    if (intento > 1) {
      const fresca = await docClient.send(new GetCommand({ TableName: tables.facturas, Key, ConsistentRead: true }));
      if (!fresca.Item) throw Object.assign(new Error('Factura no encontrada'), { status: 404 });
      factura = fresca.Item;
    }
    const resultado = cambiar(Array.isArray(factura.adjuntos) ? [...factura.adjuntos] : [], factura);
    const tieneVersion = factura.version !== undefined && factura.version !== null;
    const recolocaDocumento = resultado.documento_file_key !== undefined;
    await docClient.send(new UpdateCommand(updateFacturaVersionado(conClavesFactura({
      Key,
      UpdateExpression: recolocaDocumento
        ? 'SET adjuntos = :adj, actualizado_en = :ts, documento_file_key = :dfk, documento_nombre = :dn'
        : 'SET adjuntos = :adj, actualizado_en = :ts',
      ConditionExpression: `attribute_exists(#pk) AND ${tieneVersion ? '#ver = :verLeida' : 'attribute_not_exists(#ver)'}`,
      ExpressionAttributeNames: { '#pk': Object.keys(Key)[0] },
      ExpressionAttributeValues: {
        ':adj': resultado.adjuntos,
        ':ts': now(),
        ...(tieneVersion && { ':verLeida': factura.version }),
        ...(recolocaDocumento && {
          ':dfk': resultado.documento_file_key,
          ':dn': resultado.documento_nombre ?? '',
        }),
      },
    }, factura))));
    resultado.version = (Number(factura.version) || 1) + 1;
    return resultado;
  });
}

/**
 * Deja el fichero nuevo en el hueco de `adjId`. El id `'documento'` cubre las
 * facturas antiguas que solo tienen `documento_file_key`.
 */
function sustituirAdjuntoEnLista(lista, factura, adjId, nuevo) {
  const docKey = String(factura.documento_file_key || '');
  const virtual = lista.length === 0 && adjId === 'documento' && docKey;
  let idx = lista.findIndex((a) => a.id === adjId);
  let anterior;
  let adjuntos;
  if (virtual) {
    anterior = { fileKey: docKey, nombre: factura.documento_nombre || '' };
    adjuntos = [{ id: uuid(), ...nuevo }];
    idx = 0;
  } else {
    if (idx < 0) throw Object.assign(new Error('Adjunto no encontrado'), { status: 404 });
    anterior = lista[idx];
    adjuntos = lista.slice();
    adjuntos[idx] = {
      ...anterior,
      fileKey: nuevo.fileKey,
      nombre: nuevo.nombre,
      tipo: nuevo.tipo,
      size: nuevo.size,
      subido_en: nuevo.subido_en,
      subido_por: nuevo.subido_por,
    };
  }
  const esElDocumento = idx === 0 || (docKey && anterior.fileKey === docKey);
  const clavesABorrar = new Set([anterior.fileKey]);
  if (esElDocumento && docKey) clavesABorrar.add(docKey);
  clavesABorrar.delete(nuevo.fileKey);
  return {
    adjuntos,
    nombreAnterior: anterior.nombre || '',
    clavesABorrar: [...clavesABorrar],
    ...(esElDocumento && docKey ? { documento_file_key: nuevo.fileKey, documento_nombre: nuevo.nombre } : {}),
  };
}

function adjuntosDeFacturaItem(item) {
  let adjuntos = Array.isArray(item.adjuntos) ? [...item.adjuntos] : [];
  if (adjuntos.length === 0 && item.documento_file_key) {
    adjuntos = [
      {
        id: 'documento',
        fileKey: item.documento_file_key,
        nombre: item.documento_nombre || '',
        tipo: 'application/octet-stream',
        size: 0,
      },
    ];
  }
  return adjuntos;
}

// [SEC S-01]
router.get('/facturacion/facturas/:id/adjuntos/:adjId/descargar', requirePermission('facturacion.ver'), async (req, res) => {
  const { id, adjId } = req.params;
  try {
    const existing = await docClient.send(new GetCommand({ TableName: tables.facturas, Key: await keyForFacturaPrincipalId(id) }));
    if (!existing.Item) return res.status(404).json({ error: 'Factura no encontrada' });
    // [SEC S-08]
    if (await rejectFacturaEmisorNoPermitido(req, existing.Item, res)) return;

    const adjuntos = adjuntosDeFacturaItem(existing.Item);
    const indice = adjuntos.findIndex((a) => a.id === adjId);
    if (indice < 0) return res.status(404).json({ error: 'Adjunto no encontrado' });
    const adj = adjuntos[indice];

    const filename =
      existing.Item.tipo === 'IN'
        ? nombreFicheroAdjuntoFacturaRecibida(existing.Item, adj, indice)
        : (adj.nombre || `adjunto-${adjId}`).replace(/[/\\:*?"<>|]/g, '_');

    const obj = await s3.send(new GetObjectCommand({ Bucket: S3_BUCKET, Key: adj.fileKey }));
    const chunks = [];
    for await (const chunk of obj.Body) chunks.push(chunk);
    const buffer = Buffer.concat(chunks);

    const contentType = obj.ContentType || adj.tipo || 'application/octet-stream';
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  } catch (err) {
    responderError(res, err);
  }
});

// ─── OCR / REGISTRO MASIVO ───

// [SEC S-01]
router.get('/facturacion/ocr/status', requirePermission('facturacion.crear'), (_req, res) => {
  res.json({ ready: isTesseractWorkerReady() });
});

// [SEC S-01]
router.post('/facturacion/ocr/prewarm', requirePermission('facturacion.crear'), async (_req, res) => {
  try {
    await prewarmTesseractWorker();
    res.json({ ok: true, ready: isTesseractWorkerReady() });
  } catch (err) {
    responderError(res, err, { extra: { ready: false } });
  }
});

// [SEC S-01]
router.post('/facturacion/ocr/extraer', requirePermission('facturacion.crear'), upload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No se recibió archivo' });

  try {
    const buf = normalizeUploadBuffer(req.file.buffer); // [SEC S-06]
    const detectedMime = assertBufferMimeAllowed(buf, req.file.mimetype); // [SEC S-06]
    const safeName = sanitizeUploadFileName(req.file.originalname); // [SEC S-06]

    const alcance = await cargarAlcance(req);
    const extracted = await extraerDatosBasicos(buf, detectedMime || req.file.mimetype, safeName, {
      permiteEmpresa: (id) => permiteEmpresa(alcance, id),
    });

    const fileKey = `${OCR_TEMP_PREFIX}${Date.now()}_${uuid().slice(0, 8)}_${safeName}`;
    await s3.send(new PutObjectCommand({
      Bucket: S3_BUCKET,
      Key: fileKey,
      Body: buf,
      ContentType: detectedMime || req.file.mimetype,
    }));

    const cmd = new GetObjectCommand({ Bucket: S3_BUCKET, Key: fileKey });
    const previewUrl = await getSignedUrl(s3, cmd, { expiresIn: 3600 });

    res.json({
      ok: true,
      datos: extracted,
      archivo: {
        fileKey,
        nombre: safeName,
        tipo: detectedMime || req.file.mimetype,
        size: buf.length,
        previewUrl,
      },
    });
  } catch (err) {
    responderError(res, err);
  }
});

/** Tras elegir sociedad receptora: separar proveedor y opcionalmente ajustar importes (respeta campos_manuales). */
// [SEC S-01]
router.post('/facturacion/ocr/reconciliar', requirePermission('facturacion.crear'), async (req, res) => {
  try {
    const datos = await ejecutarReconciliarFacturaOcr(req.body || {});
    res.json({ ok: true, datos });
  } catch (err) {
    responderError(res, err);
  }
});

/**
 * Capa IA opcional: normaliza y valida datos ya extraídos (requiere OPENAI_API_KEY en el servidor).
 * POST body: { datos: object, texto_extraido?: string }
 */
// [SEC S-01]
router.post('/facturacion/ocr/enriquecer-ia', requirePermission('facturacion.crear'), async (req, res) => {
  try {
    const { datos, texto_extraido } = req.body || {};
    if (!datos || typeof datos !== 'object') {
      return res.status(400).json({ error: 'Falta objeto datos' });
    }
    if (!isIaEnriquecimientoDisponible()) {
      return res.json({
        ok: true,
        skipped: true,
        reason: 'Configure OPENAI_API_KEY en el servidor para activar la capa IA.',
        datos,
      });
    }

    const texto = texto_extraido != null ? String(texto_extraido) : String(datos.texto_extraido || '');
    const iaParsed = await enriquecerFacturaOcrConOpenAI(datos, texto);
    let merged = mergeExtraccionConIa(datos, iaParsed);

    merged.texto_extraido = datos.texto_extraido;
    merged.metodo_extraccion = datos.metodo_extraccion;
    merged.entidades_candidatas = Array.isArray(datos.entidades_candidatas) ? datos.entidades_candidatas : [];
    merged.ambiguedad_proveedor = datos.ambiguedad_proveedor;

    let sustituyoGrupo = false;
    if (merged.proveedor_cif) {
      const maestro = await maestroEmpresasParaOcr();
      const esGrupo = maestro.esCifGrupoParipe;
      const cifIa = normalizeCif(merged.proveedor_cif) || '';
      if (cifIa && esGrupo(cifIa)) {
        sustituyoGrupo = true;
        const elegido = elegirEntidadProveedorExcluyendoGrupo(merged.entidades_candidatas, esGrupo);
        if (elegido) {
          merged.proveedor_cif = normalizeCif(elegido.cif) || '';
          merged.proveedor_nombre = elegido.nombre_candidato || '';
          merged.proveedor_iban = ibanValidoONada(elegido.iban_candidato)
            || ibanUnicoEnEntidadesGrupo(merged.entidades_candidatas, esGrupo);
          merged.empresa_id = '';
          merged.proveedor_en_maestros = false;
          merged.nombre_sugerido_ocr = elegido.nombre_candidato || '';
        } else {
          merged.proveedor_cif = '';
          merged.proveedor_nombre = '';
          merged.empresa_id = '';
          merged.proveedor_en_maestros = false;
          merged.nombre_sugerido_ocr = '';
          merged.proveedor_iban = '';
        }
        if (merged.ia_meta && typeof merged.ia_meta === 'object') {
          const motivos = Array.isArray(merged.ia_meta.motivos) ? merged.ia_meta.motivos : [];
          merged.ia_meta = {
            ...merged.ia_meta,
            revision_sugerida: true,
            motivos: motivos.includes(AVISO_CIF_PROVEEDOR_GRUPO_PARIPE)
              ? motivos
              : [...motivos, AVISO_CIF_PROVEEDOR_GRUPO_PARIPE],
          };
        }
      }

      if (merged.proveedor_cif) {
        try {
          const emp = await buscarEmpresaPorCif(
            merged.proveedor_cif,
            Array.isArray(maestro.items) ? maestro.items : undefined,
          );
          if (emp && esEmpresaSedeGrupoParipe(emp)) {
            merged.proveedor_cif = '';
            merged.proveedor_nombre = '';
            merged.empresa_id = '';
            merged.proveedor_en_maestros = false;
            merged.nombre_sugerido_ocr = '';
            merged.proveedor_iban = '';
          } else if (emp) {
            merged.proveedor_nombre = getNombreFromEmpresaItem(emp);
            merged.empresa_id = getIdEmpresaFromItem(emp);
            merged.proveedor_en_maestros = true;
            merged.nombre_sugerido_ocr = '';
            merged.proveedor_iban = '';
            merged.confianza = {
              ...merged.confianza,
              proveedor_nombre: 'alta',
              proveedor_cif: 'alta',
            };
          } else {
            merged.proveedor_en_maestros = false;
            merged.empresa_id = '';
            merged.nombre_sugerido_ocr = sustituyoGrupo
              ? (merged.proveedor_nombre || '')
              : (merged.proveedor_nombre || datos.nombre_sugerido_ocr || inferProveedorNombre(texto, merged.proveedor_cif) || '');
            merged.proveedor_iban = sustituyoGrupo
              ? ibanValidoONada(merged.proveedor_iban)
              : ibanValidoONada(merged.proveedor_iban || datos.proveedor_iban);
          }
        } catch (e) {
          console.error('[OCR IA] buscarEmpresaPorCif:', e.message);
        }
      } else {
        merged.proveedor_en_maestros = false;
        merged.empresa_id = '';
        merged.proveedor_nombre = '';
        merged.nombre_sugerido_ocr = '';
        merged.proveedor_iban = '';
      }
    } else {
      merged.proveedor_en_maestros = false;
      merged.empresa_id = '';
      merged.proveedor_iban = '';
      // Sin CIF, un nombre que sea el de una sociedad del grupo no sirve de sugerencia:
      // la extracción lo había vaciado y la IA puede volver a escribirlo.
      const maestroNombre = await maestroEmpresasParaOcr();
      if (nombreEsDeSociedadGrupo(merged.proveedor_nombre, maestroNombre.items)) {
        merged.proveedor_nombre = '';
      }
      if (nombreEsDeSociedadGrupo(merged.nombre_sugerido_ocr, maestroNombre.items)) {
        merged.nombre_sugerido_ocr = '';
      }
    }

    aplicarPostProcesadoPipeline(merged, texto);
    const filasIa = conservarFilasDesglose(datos.desglose_impuestos, merged.desglose_impuestos);
    merged.desglose_impuestos = filasIa;
    if (merged.extraction_snapshot && typeof merged.extraction_snapshot === 'object') {
      merged.extraction_snapshot = {
        ...merged.extraction_snapshot,
        desglose_impuestos: filasIa,
        proveedor_cif: merged.proveedor_cif || '',
      };
    }
    if (!Array.isArray(merged.lineas_articulos)) {
      merged.lineas_articulos = [];
    }

    res.json({ ok: true, datos: merged });
  } catch (err) {
    console.error('[OCR IA]', err?.detalle || err?.message || err);
    responderError(res, err, { mensaje: 'No se ha podido leer la factura con IA. Complétala a mano.' });
  }
});

// ─── OCR POR ZONA (selección manual tipo a3) ───

// [SEC S-01]
router.post('/facturacion/ocr/extraer-zona', requirePermission('facturacion.crear'), async (req, res) => {
  const { fileKey, x, y, width, height, pageWidth, pageHeight } = req.body || {};
  if (!fileKey || width == null || height == null) {
    return res.status(400).json({ error: 'Faltan parámetros (fileKey, x, y, width, height)' });
  }
  if (!validarClaveS3(fileKey, [OCR_TEMP_PREFIX]).ok) {
    return res.status(400).json({ error: 'fileKey inválido' });
  }

  try {
    const sharp = (await import('sharp')).default;

    const obj = await s3.send(new GetObjectCommand({ Bucket: S3_BUCKET, Key: fileKey }));
    const chunks = [];
    for await (const chunk of obj.Body) chunks.push(chunk);
    const fileBuffer = Buffer.concat(chunks);

    const mimetype = obj.ContentType || '';
    const isImage = IMAGE_MIMES.includes(mimetype);
    const isPdf = isPdfMime(mimetype, fileKey);

    let imgBuffer;
    if (isImage) {
      imgBuffer = fileBuffer;
    } else if (isPdf) {
      imgBuffer = await renderPdfFirstPageToPngBuffer(fileBuffer);
      if (!imgBuffer) return res.status(500).json({ error: 'No se pudo rasterizar el PDF' });
    } else {
      return res.status(400).json({ error: 'Tipo de archivo no soportado' });
    }

    const meta = await sharp(imgBuffer).metadata();
    const imgW = meta.width || 1;
    const imgH = meta.height || 1;

    const scaleX = imgW / (pageWidth || imgW);
    const scaleY = imgH / (pageHeight || imgH);

    const left = Math.max(0, Math.round(x * scaleX));
    const top = Math.max(0, Math.round(y * scaleY));
    const cropW = Math.min(Math.round(width * scaleX), imgW - left);
    const cropH = Math.min(Math.round(height * scaleY), imgH - top);

    if (cropW < 5 || cropH < 5) {
      return res.status(400).json({ error: 'Zona demasiado pequeña' });
    }

    let croppedPipeline = sharp(imgBuffer)
      .extract({ left, top, width: cropW, height: cropH });

    const MIN_OCR_WIDTH = 1000;
    if (cropW < MIN_OCR_WIDTH) {
      const upscale = Math.ceil(MIN_OCR_WIDTH / cropW);
      croppedPipeline = croppedPipeline.resize(cropW * upscale, cropH * upscale, {
        kernel: 'lanczos3',
        fit: 'fill',
      });
      console.log(`[OCR-zona] Upscale x${upscale} → ${cropW * upscale}x${cropH * upscale}`);
    }

    const croppedBuffer = await croppedPipeline
      .sharpen()
      .png()
      .toBuffer();

    const text = await ocrWithTesseract(croppedBuffer);
    const cleaned = (text || '').trim().replace(/\n+/g, ' ');
    console.log(`[OCR-zona] Extraído de zona (${cropW}x${cropH}): ${cleaned.length} caracteres`);

    res.json({ ok: true, texto: cleaned });
  } catch (err) {
    console.error('[OCR-zona] Error:', err.message);
    responderError(res, err);
  }
});

/** Vista previa PNG página 1 (PDF) o imagen normalizada — para modo selección de zona en el cliente (<img> no puede mostrar PDF). */
// [SEC S-01]
router.get('/facturacion/ocr/preview-png', requirePermission('facturacion.crear'), async (req, res) => {
  const fileKey = req.query.fileKey;
  if (!validarClaveS3(fileKey, [OCR_TEMP_PREFIX]).ok) {
    return res.status(400).json({ error: 'fileKey inválido' });
  }

  try {
    const obj = await s3.send(new GetObjectCommand({ Bucket: S3_BUCKET, Key: fileKey }));
    const chunks = [];
    for await (const chunk of obj.Body) chunks.push(chunk);
    const fileBuffer = Buffer.concat(chunks);
    const mimetype = obj.ContentType || '';
    const isImage = IMAGE_MIMES.includes(mimetype);
    const isPdf = isPdfMime(mimetype, fileKey);

    let pngBuffer;
    if (isPdf) {
      pngBuffer = await renderPdfFirstPageToPngBuffer(fileBuffer);
      if (!pngBuffer) return res.status(500).json({ error: 'No se pudo rasterizar el PDF' });
    } else if (isImage) {
      const sharp = (await import('sharp')).default;
      pngBuffer = await sharp(fileBuffer).png().toBuffer();
    } else {
      return res.status(400).json({ error: 'Tipo de archivo no soportado para vista previa' });
    }

    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'private, max-age=120');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    return res.send(pngBuffer);
  } catch (err) {
    console.error('[OCR preview-png] Error:', err.message);
    return responderError(res, err);
  }
});

export { isTesseractWorkerReady, prewarmTesseractWorker };

/** Normaliza importes factura ES (miles con `.`, decimales con `,`) y fallback OCR/PDF (ej. 160.00). */
function normalizeImporteFacturaEsp(raw) {
  if (raw == null || raw === '') return NaN;
  let s = String(raw).trim();
  s = s.replace(/€/g, '').replace(/\u00A0/g, '').replace(/\s+/g, '');
  s = s.replace(/[^\d.,\-]/g, '');
  if (!s || s === '-') return NaN;

  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');

  // Español: 1.234,56 — la coma decimal va después del último punto
  if (lastComma > lastDot) {
    const n = parseFloat(s.replace(/\./g, '').replace(',', '.'));
    return Number.isFinite(n) ? n : NaN;
  }
  // US: 1,234.56
  if (lastDot > lastComma && lastComma >= 0) {
    const n = parseFloat(s.replace(/,/g, ''));
    return Number.isFinite(n) ? n : NaN;
  }
  // Solo coma: 160,00
  if (lastComma !== -1 && lastDot === -1) {
    const n = parseFloat(s.replace(',', '.'));
    return Number.isFinite(n) ? n : NaN;
  }
  // Solo puntos: 160.00 (decimal) o 1.234 (miles ES)
  if (lastDot !== -1 && lastComma === -1) {
    const parts = s.split('.');
    if (parts.length === 2 && parts[1].length <= 2) {
      return parseFloat(s);
    }
    if (parts.length > 2) {
      const sign = s.startsWith('-') ? -1 : 1;
      const n = parseFloat(s.replace(/^-/, '').split('.').join(''));
      return Number.isFinite(n) ? sign * n : NaN;
    }
    if (parts.length === 2 && parts[1].length === 3) {
      return parseFloat(s.replace('.', ''));
    }
    return parseFloat(s);
  }
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : NaN;
}

function inferProveedorNombre(text, cifProveedor) {
  if (!text) return '';
  const RECEPTOR_LABELS = /\b(cliente|destinatario|adquiriente|receptor|facturar\s*a|bill\s*to|comprador)\b/i;
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const cifNorm = (cifProveedor || '').replace(/\s/g, '');

  if (cifNorm) {
    const idx = lines.findIndex((l) => l.replace(/\s/g, '').includes(cifNorm));
    if (idx >= 0) {
      const nearbyBefore = lines.slice(Math.max(0, idx - 4), idx + 1).join(' ');
      const isReceptorZone = RECEPTOR_LABELS.test(nearbyBefore);
      if (!isReceptorZone && idx > 0) {
        for (let i = idx - 1; i >= Math.max(0, idx - 3); i--) {
          const candidate = lines[i];
          if (candidate.length >= 3 && candidate.length < 120 &&
              !/^\d{1,2}[\/\-]/.test(candidate) &&
              !/^[A-Z0-9]{8,}$/i.test(candidate) &&
              !RECEPTOR_LABELS.test(candidate) &&
              !/^\d+[.,]\d{2}\s*€?$/.test(candidate)) {
            return candidate.replace(/^[\s\-–—]+/, '').slice(0, 120);
          }
        }
      }
    }
  }

  const sl = text.match(
    /([A-ZÁÉÍÓÚÑ][A-Za-zÁÉÍÓÚáéíóúñ0-9\s.,&\-]{3,80}(?:S\.?L\.?U\.?|S\.?L\.?|S\.?A\.?|S\.?C\.?O\.?O\.?P\.?))\.?/i
  );
  if (sl) {
    const slPos = text.indexOf(sl[0]);
    const ctxBefore = text.slice(Math.max(0, slPos - 120), slPos);
    if (!RECEPTOR_LABELS.test(ctxBefore)) {
      return sl[1].trim().replace(/\s+/g, ' ').slice(0, 120);
    }
  }
  return '';
}

function confianzaToScore(level) {
  if (level === 'alta') return 0.85;
  if (level === 'media') return 0.55;
  return 0.25;
}

function averageOcrConfidence(conf) {
  const vals = Object.values(conf).filter((v) => typeof v === 'string');
  if (!vals.length) return 0;
  const sum = vals.reduce((a, v) => a + confianzaToScore(v), 0);
  return Math.round((sum / vals.length) * 100) / 100;
}

/**
 * Busca en `igp_Empresas` por CIF/NIF.
 * 1) Coincidencia exacta tras normalizar (incl. homóglifos y atributo Cif/NIF).
 * 2) Fallback: mismos dígitos (≥7) por si difiere letra de control / OCR.
 * Si no hay match, log de diagnóstico en consola del API.
 */
/** Un Scan de `igp_Empresas` por petición. El filtro de sede y el match de CIF comparten esta lista. */
async function cargarEmpresasMaestro() {
  const items = [];
  let lastKey = null;
  do {
    const result = await docClient.send(
      new ScanCommand({
        TableName: tables.empresas,
        ...(lastKey && { ExclusiveStartKey: lastKey }),
      })
    );
    items.push(...(result.Items || []));
    lastKey = result.LastEvaluatedKey || null;
  } while (lastKey);
  return items;
}

/**
 * Misma coincidencia que `buscarEmpresaPorCif` (exacta y, si no, dígitos únicos).
 * `log: false` cuando se consulta cada candidato del filtro de sede.
 */
function buscarEmpresaEnItems(items, cifRaw, { log = true } = {}) {
  const cif = normalizeCif(cifRaw);
  if (!cif) return null;
  const lista = Array.isArray(items) ? items : [];
  const normFromItem = (item) => normalizeCif(getCifFromEmpresaItem(item));

  let found = lista.find((item) => normFromItem(item) === cif);

  if (!found) {
    const dOcr = cifDigitsOnly(cif);
    if (dOcr.length >= 7) {
      const digitMatches = lista.filter((item) => {
        const ni = normFromItem(item);
        if (!ni) return false;
        return cifDigitsOnly(ni) === dOcr;
      });
      if (digitMatches.length === 1) {
        found = digitMatches[0];
        if (log) {
          console.log(
            `[OCR-maestro] Coincidencia por dígitos del CIF/NIF (OCR="${cif}" vs maestro="${normFromItem(found)}") id=${getIdEmpresaFromItem(found)}`,
          );
        }
      } else if (digitMatches.length > 1 && log) {
        console.warn(
          `[OCR-maestro] Varios registros comparten los mismos dígitos (${dOcr}); no se aplica fallback. ids=${digitMatches.map(getIdEmpresaFromItem).join(',')}`,
        );
      }
    }
  }

  if (!found && log) {
    const withCif = lista
      .map((item) => ({ item, n: normFromItem(item) }))
      .filter((x) => x.n);
    const muestra = withCif.slice(0, 8).map((x) => x.n);
    console.warn(
      `[OCR-maestro] Sin coincidencia para CIF buscado (raw="${String(cifRaw).slice(0, 32)}" → normalizado="${cif}"). Tabla=${tables.empresas} filas=${lista.length} con_CIF_normalizado=${withCif.length}. Muestra primeros CIF en maestro: ${JSON.stringify(muestra)}`,
    );
  }

  return found || null;
}

/**
 * CIF que corresponde a una empresa de sede GRUPO PARIPE.
 * Exacto por CIF normalizado y, si no, el mismo fallback por dígitos que el maestro.
 * El predicado recibe el CIF ya normalizado.
 */
function criterioCifGrupoParipe(items) {
  const directos = cifsNormalizadosSedeGrupoParipe(items);
  return (cifNorm) => {
    const n = normalizeCif(cifNorm);
    if (!n) return false;
    if (directos.has(n)) return true;
    const emp = buscarEmpresaEnItems(items, n, { log: false });
    return Boolean(emp && esEmpresaSedeGrupoParipe(emp));
  };
}

function normNombreEmpresa(val) {
  return String(val ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[.,]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** El nombre leído es exactamente el de una empresa con sede GRUPO PARIPE. */
function nombreEsDeSociedadGrupo(nombre, items) {
  const n = normNombreEmpresa(nombre);
  if (n.length < 4 || !Array.isArray(items)) return false;
  return items.some(
    (item) => esEmpresaSedeGrupoParipe(item) && normNombreEmpresa(getNombreFromEmpresaItem(item)) === n,
  );
}

/** Una lectura del maestro por petición OCR. Si falla, no se excluye sede (el OCR sigue). */
async function maestroEmpresasParaOcr() {
  try {
    const items = await cargarEmpresasMaestro();
    return { items, esCifGrupoParipe: criterioCifGrupoParipe(items) };
  } catch (e) {
    console.error('[OCR] No se pudo leer el maestro de empresas para excluir sede GRUPO PARIPE:', e.message);
    return { items: null, esCifGrupoParipe: () => false };
  }
}

/**
 * Busca en `igp_Empresas` por CIF/NIF.
 * 1) Coincidencia exacta tras normalizar (incl. homóglifos y atributo Cif/NIF).
 * 2) Fallback: mismos dígitos (≥7) por si difiere letra de control / OCR.
 * Si no hay match, log de diagnóstico en consola del API.
 * `itemsPrecargados`: lista ya leída en esta petición; si no, un Scan.
 */
async function buscarEmpresaPorCif(cifRaw, itemsPrecargados) {
  const cif = normalizeCif(cifRaw);
  if (!cif) return null;
  const items = Array.isArray(itemsPrecargados) ? itemsPrecargados : await cargarEmpresasMaestro();
  return buscarEmpresaEnItems(items, cifRaw);
}

/**
 * IBAN del proveedor que se congela en la factura: manda la cuenta
 * predeterminada del maestro (por id y, si no, por CIF). Lo que trae el borrador
 * OCR queda de respaldo para proveedores que todavía no están dados de alta.
 */
async function ibanProveedorParaFactura(b) {
  let emp = await buscarEmpresaPorIdEmpresa(b?.empresa_id);
  if (!emp && b?.proveedor_cif) {
    emp = await buscarEmpresaPorCif(b.proveedor_cif);
  }
  const delMaestro = ibanPredeterminadoDeEmpresa(emp);
  if (delMaestro) return delMaestro;
  return String(b?.empresa_iban ?? '').trim();
}

const IMAGE_MIMES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/tiff', 'image/bmp'];
const MIN_TEXT_THRESHOLD = 50;

function isPdfMime(mimetype, filename) {
  if (mimetype === 'application/pdf') return true;
  const n = (filename || '').toLowerCase();
  if (n.endsWith('.pdf')) {
    if (!mimetype || mimetype === 'application/octet-stream' || mimetype === 'binary/octet-stream') return true;
  }
  return mimetype === 'application/octet-stream' && n.endsWith('.pdf');
}

/** Alias: parseo completo con entidades candidatas y retención (ver api/lib/ocrFacturaEntidades.js). */
function parsearTextoFactura(text, paginas, lineas) {
  const opciones = {};
  if (paginas) opciones.paginas = paginas;
  if (lineas) opciones.lineas = lineas;
  return parseTextoFacturaCompleto(text, opciones);
}

/** Puntúa la calidad de un parseo para comparar texto embebido vs OCR. */
function scoreParseo(p) {
  let s = 0;
  if (p.proveedor_cif) s += 3;
  if (p.totalFactura > 0) s += 3;
  if (p.baseImponible > 0) s += 2;
  if (p.totalIva > 0) s += 1;
  if (p.retencion > 0 || (p.retencionMatches && p.retencionMatches.length > 0)) s += 1;
  if (p.fechas.length > 0) s += 2;
  if (p.numFacturas.length > 0) s += 2;
  if (Array.isArray(p.desglose_impuestos) && p.desglose_impuestos.length > 1) s += 2;
  return s;
}

async function extraerDatosBasicos(buffer, mimetype, filename, opciones = {}) {
  const permiteEmpresaId = typeof opciones.permiteEmpresa === 'function' ? opciones.permiteEmpresa : () => false;
  let text = '';
  let metodo_extraccion = 'pdf_text';
  let parseo;
  const isImage = IMAGE_MIMES.includes(mimetype);
  const isPdf = isPdfMime(mimetype, filename);

  // ── IMAGEN: OCR directo ──
  if (isImage) {
    metodo_extraccion = 'image_ocr';
    console.log('[OCR] Imagen detectada, ejecutando Tesseract OCR…');
    try {
      text = await ocrWithTesseract(buffer);
      console.log(`[OCR] Tesseract extrajo ${text.length} caracteres`);
    } catch (e) {
      console.error('[OCR] Tesseract falló en imagen:', e.message);
    }
    parseo = parsearTextoFactura(text);

  // ── PDF: texto embebido primero → fallback OCR si el parseo es pobre ──
  } else if (isPdf) {
    let paginasPdf = null;
    let lineasPdf = null;
    try {
      const extraido = await extraerTextoYLineasPdf(buffer);
      paginasPdf = extraido.paginas;
      lineasPdf = extraido.lineas;
      // Mismo pegado que extractTextFromPdfWithPdfjs: un salto de línea por página.
      text = paginasPdf.map((p) => p + '\n').join('');
    } catch (e) {
      console.error('[OCR] pdfjs texto embebido falló, usando fallback regex:', e.message);
      text = extractTextFromPdfBufferFallback(buffer);
      paginasPdf = null;
      lineasPdf = null;
    }

    metodo_extraccion = 'pdf_text';
    parseo = parsearTextoFactura(text, paginasPdf, lineasPdf);
    const scoreTxt = scoreParseo(parseo);
    console.log(`[OCR] PDF texto embebido: ${text.trim().length} chars, score parseo=${scoreTxt}`);

    const necesitaFallback = text.trim().length < MIN_TEXT_THRESHOLD || scoreTxt < 4;

    if (necesitaFallback) {
      console.log('[OCR] Texto embebido insuficiente o parseo pobre — intentando OCR por imagen…');
      // Hasta 2 primeras páginas + última: en facturas escaneadas largas los
      // totales suelen ir al final y antes solo se OCR-izaba la página 1.
      const pngs = await renderPdfPagesToPngBuffers(buffer, { maxPages: 2, incluirUltima: true });
      if (pngs.length > 0) {
        try {
          const ocrPaginas = [];
          let ocrText = '';
          for (const png of pngs) {
            const trozo = await ocrWithTesseract(png);
            ocrPaginas.push(trozo);
            ocrText += trozo + '\n';
          }
          ocrText = ocrText.trim();
          console.log(`[OCR] Tesseract (PDF rasterizado, ${pngs.length} pág.) extrajo ${ocrText.length} caracteres`);
          if (ocrText) {
            const parseoOcr = parsearTextoFactura(ocrText, ocrPaginas);
            const scoreOcr = scoreParseo(parseoOcr);
            console.log(`[OCR] Score texto embebido=${scoreTxt}, score OCR imagen=${scoreOcr}`);
            const textoEmbebidoCorto = text.trim().length < MIN_TEXT_THRESHOLD;
            const ocrMasLargo =
              ocrText.length >= MIN_TEXT_THRESHOLD && ocrText.length > text.trim().length;
            if (scoreOcr > scoreTxt) {
              text = ocrText;
              parseo = parseoOcr;
              metodo_extraccion = 'pdf_ocr_fallback';
              console.log('[OCR] Usando resultado OCR (mejor score que texto embebido)');
            } else if (textoEmbebidoCorto && ocrMasLargo) {
              // Texto largo para la IA; se conserva el parseo embebido (score OCR no mejora).
              text = ocrText;
              metodo_extraccion = 'pdf_ocr_fallback';
              console.log(
                '[OCR] Usando texto OCR (PDF escaneado: embebido corto, OCR más largo); parseo embebido conservado',
              );
            } else {
              console.log('[OCR] Texto embebido igual o mejor que OCR, manteniendo texto embebido');
            }
          }
        } catch (e) {
          console.error('[OCR] Tesseract en PDF rasterizado falló:', e.message);
        }
      }
    } else if (!lecturaFiscalCuadra(parseo)) {
      // Las filas no cuadran y el texto embebido ya era «suficiente»:
      // solo la última página, que es donde suele estar el cuadro de IVA.
      console.log('[OCR] El desglose no cuadra — OCR solo de la última página');
      const pngs = await renderPdfPagesToPngBuffers(buffer, { maxPages: 0, incluirUltima: true });
      if (pngs.length > 0) {
        try {
          const ocrText = String(await ocrWithTesseract(pngs[pngs.length - 1]) || '').trim();
          console.log(`[OCR] Tesseract (última página) extrajo ${ocrText.length} caracteres`);
          if (ocrText) {
            const parseoOcr = parsearTextoFactura(ocrText);
            const elegido = aplicarOcrUltimaPagina(parseo, parseoOcr);
            if (elegido !== parseo) {
              parseo = elegido;
              metodo_extraccion = 'pdf_ocr_ultima';
              console.log('[OCR] La última página cuadra; se usan su base, IVA y total');
            } else {
              console.log('[OCR] La última página tampoco cuadra; se conserva la lectura de las filas');
            }
          }
        } catch (e) {
          console.error('[OCR] Tesseract de la última página falló:', e.message);
        }
      }
    }
  } else {
    parseo = parsearTextoFactura(text);
  }

  console.log(`[OCR] Método final: ${metodo_extraccion} — Texto: ${text.length} chars`);

  const {
    cifs,
    entidades_candidatas,
    ambiguedad_proveedor,
    fechas,
    fecha_emision_probable,
    totalFactura,
    baseImponible,
    base_imponible_total,
    totalIva,
    retencion,
    recargo_equivalencia_total,
    desglose_impuestos,
    desglose_parse_meta,
    totalMatches,
    baseMatches,
    ivaMatches,
    retencionMatches,
    numFacturas,
    importes_coherentes,
  } = parseo;

  // El parseo puro no consulta Dynamo. El filtro de sede va aquí, con el maestro ya leído.
  let proveedor_cif = parseo.proveedor_cif || '';
  let empresasMaestro = null;
  let omitioCifGrupo = false;
  let entidadElegida = null;
  let esCifGrupo = null;
  const cifParseo = normalizeCif(proveedor_cif) || '';
  const hayCandidatos = Array.isArray(entidades_candidatas) && entidades_candidatas.length > 0;
  if (cifParseo || hayCandidatos) {
    const maestro = await maestroEmpresasParaOcr();
    empresasMaestro = maestro.items;
    if (Array.isArray(empresasMaestro) && cifParseo && maestro.esCifGrupoParipe(cifParseo)) {
      esCifGrupo = maestro.esCifGrupoParipe;
      entidadElegida = elegirEntidadProveedorExcluyendoGrupo(entidades_candidatas, esCifGrupo);
      proveedor_cif = entidadElegida ? (normalizeCif(entidadElegida.cif) || '') : '';
      omitioCifGrupo = true;
    }
  }

  // Al saltar el CIF del grupo no se usa el primer «S.L.» del texto: suele ser la sociedad receptora.
  const nombreOcrSugerido = omitioCifGrupo
    ? String(entidadElegida?.nombre_candidato || '').trim()
    : inferProveedorNombre(text, proveedor_cif);

  let proveedor_nombre = '';
  let empresa_id = '';
  let proveedor_en_maestros = false;
  if (proveedor_cif) {
    try {
      const emp = await buscarEmpresaPorCif(
        proveedor_cif,
        Array.isArray(empresasMaestro) ? empresasMaestro : undefined,
      );
      if (emp && esEmpresaSedeGrupoParipe(emp)) {
        proveedor_cif = '';
        omitioCifGrupo = true;
      } else if (emp) {
        proveedor_nombre = getNombreFromEmpresaItem(emp);
        empresa_id = getIdEmpresaFromItem(emp);
        proveedor_en_maestros = true;
      }
    } catch (e) {
      console.error('[OCR] Error buscando empresa por CIF:', e.message);
    }
  }

  console.log('[OCR] Resultados:', {
    proveedor_cif,
    proveedor_en_maestros,
    fechas,
    totalFactura,
    baseImponible,
    totalIva,
    numFacturas: numFacturas.slice(0, 3),
    metodo_extraccion,
  });

  const confianza = {
    proveedor_cif: proveedor_cif ? (cifs.length === 1 ? 'alta' : 'media') : 'baja',
    proveedor_nombre: proveedor_en_maestros ? 'alta' : proveedor_cif ? 'baja' : 'baja',
    fecha: fechas.length > 0 ? (fechas.length === 1 ? 'alta' : 'media') : 'baja',
    total: totalFactura > 0 ? (totalMatches.length > 0 ? 'alta' : 'media') : 'baja',
    numero_factura: numFacturas.length > 0 ? 'media' : 'baja',
    base_imponible: baseImponible > 0 ? (baseMatches.length > 0 ? 'alta' : 'media') : 'baja',
    total_iva: totalIva > 0 ? (ivaMatches.length > 0 ? 'alta' : 'media') : 'baja',
    retencion: retencion > 0 || (retencionMatches && retencionMatches.length > 0) ? 'alta' : 'baja',
  };

  const ocr_confianza_global = averageOcrConfidence(confianza);

  const proveedorCifCanon = proveedor_cif ? normalizeCif(proveedor_cif) : '';
  if (proveedorCifCanon && proveedorCifCanon !== proveedor_cif) {
    console.log(`[OCR] CIF normalizado para respuesta: "${proveedor_cif}" → "${proveedorCifCanon}"`);
  }

  /** IBAN de la entidad elegida como proveedor (ya validado en el parseo). */
  const entidadProveedor = (entidades_candidatas || []).find(
    (e) => normalizeCif(e.cif || '') === (proveedorCifCanon || normalizeCif(proveedor_cif || '')),
  );
  let ibanOcrSugerido = ibanValidoONada(entidadProveedor?.iban_candidato);
  if (!ibanOcrSugerido && omitioCifGrupo && esCifGrupo && proveedor_cif) {
    ibanOcrSugerido = ibanUnicoEnEntidadesGrupo(entidades_candidatas, esCifGrupo);
  }

  const result = {
    proveedor_cif: proveedorCifCanon || proveedor_cif || '',
    proveedor_nombre: proveedor_nombre || '',
    empresa_id: empresa_id || '',
    proveedor_en_maestros,
    nombre_sugerido_ocr: !proveedor_en_maestros && proveedor_cif ? nombreOcrSugerido || '' : '',
    /** Solo para alta rápida de empresa: si ya está en maestros manda su cuenta registrada. */
    proveedor_iban: !proveedor_en_maestros && proveedor_cif ? ibanOcrSugerido : '',
    numero_factura_proveedor: numFacturas[0] || '',
    fecha_emision: fecha_emision_probable || fechas[0] || '',
    total_factura: totalFactura,
    base_imponible: baseImponible,
    base_imponible_total: base_imponible_total ?? baseImponible,
    total_iva: totalIva,
    retencion,
    recargo_equivalencia_total: recargo_equivalencia_total ?? 0,
    desglose_impuestos: Array.isArray(desglose_impuestos) ? desglose_impuestos : [],
    lineas_articulos: [],
    desglose_parse_meta:
      desglose_parse_meta && typeof desglose_parse_meta === 'object' ? desglose_parse_meta : undefined,
    confianza,
    texto_extraido: text.slice(0, 8000),
    metodo_extraccion,
    ocr_confianza_global,
    entidades_candidatas,
    ambiguedad_proveedor,
    importes_coherentes,
    proveedor_resuelto_por: 'extraccion',
    receptor_resuelto_por: null,
    match_por: null,
    extraction_snapshot: {
      proveedor_cif: proveedorCifCanon || proveedor_cif || '',
      numero_factura_proveedor: numFacturas[0] || '',
      fecha_emision: fecha_emision_probable || fechas[0] || '',
      base_imponible: baseImponible,
      total_iva: totalIva,
      retencion,
      total_factura: totalFactura,
      confianza,
      base_imponible_total: base_imponible_total ?? baseImponible,
      recargo_equivalencia_total: recargo_equivalencia_total ?? 0,
      desglose_impuestos: Array.isArray(desglose_impuestos) ? desglose_impuestos : [],
      desglose_parse_meta:
        desglose_parse_meta && typeof desglose_parse_meta === 'object' ? desglose_parse_meta : undefined,
    },
  };

  aplicarPostProcesadoPipeline(result, text);
  if (omitioCifGrupo && result.ocr_pipeline_meta) {
    const prev = Array.isArray(result.ocr_pipeline_meta.motivos_revision)
      ? result.ocr_pipeline_meta.motivos_revision
      : [];
    if (!prev.includes(AVISO_CIF_PROVEEDOR_GRUPO_PARIPE)) {
      result.ocr_pipeline_meta = {
        ...result.ocr_pipeline_meta,
        motivos_revision: [...prev, AVISO_CIF_PROVEEDOR_GRUPO_PARIPE],
      };
    }
  }
  const filasLeidas = conservarFilasDesglose(
    result.extraction_snapshot?.desglose_impuestos,
    result.desglose_impuestos,
  );
  result.desglose_impuestos = filasLeidas;
  if (result.extraction_snapshot && typeof result.extraction_snapshot === 'object') {
    result.extraction_snapshot = {
      ...result.extraction_snapshot,
      desglose_impuestos: filasLeidas,
    };
  }
  const sociedad = elegirSociedadGrupo(result.entidades_candidatas, empresasMaestro, permiteEmpresaId);
  result.sociedad_grupo_id = sociedad?.id || '';
  result.sociedad_grupo_nombre = sociedad?.nombre || '';
  result.sociedad_grupo_cif = sociedad?.cif || '';
  return result;
}

async function ejecutarReconciliarFacturaOcr(body) {
  const maestro = await maestroEmpresasParaOcr();
  return reconciliarFacturaOcr(body, {
    buscarEmpresaPorCif: (cif) =>
      buscarEmpresaPorCif(cif, Array.isArray(maestro.items) ? maestro.items : undefined),
    getNombreFromEmpresaItem,
    getIdEmpresaFromItem,
    esCifGrupoParipe: maestro.esCifGrupoParipe,
  });
}

function extractTextFromPdfBufferFallback(buffer) {
  const str = buffer.toString('latin1');
  const texts = [];
  const streamRegex = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let sm;
  while ((sm = streamRegex.exec(str)) !== null) {
    const content = sm[1];
    const tjRegex = /\(([^)]*)\)\s*Tj/g;
    let tm;
    while ((tm = tjRegex.exec(content)) !== null) {
      texts.push(tm[1]);
    }
    const tjArrayRegex = /\[((?:\([^)]*\)|[^\]])*)\]\s*TJ/gi;
    while ((tm = tjArrayRegex.exec(content)) !== null) {
      const inner = tm[1];
      const parts = [];
      const partRegex = /\(([^)]*)\)/g;
      let pm;
      while ((pm = partRegex.exec(inner)) !== null) {
        parts.push(pm[1]);
      }
      if (parts.length) texts.push(parts.join(''));
    }
  }
  return texts.join(' ').replace(/\s+/g, ' ').trim();
}

// [SEC S-01]
router.post('/facturacion/ocr/confirmar', requirePermission('facturacion.crear'), async (req, res) => {
  const { borradores, usuario_id, usuario_nombre } = req.body || {};
  if (!Array.isArray(borradores) || borradores.length === 0) {
    return res.status(400).json({ error: 'No se recibieron borradores' });
  }

  try {
    // [SEC S-08]
    const empresasOk = await empresasPermitidasDelUsuario(req.user);

    const activos = borradores.filter((b) => !b.descartado);
    for (const b of activos) {
      const emisorId = b.sociedad_grupo_id || b.emisor_id || '';
      const emisorNombre = b.sociedad_grupo_nombre || b.emisor_nombre || '';
      if (!emisorId && !emisorNombre) {
        return res.status(400).json({
          error: 'Falta la empresa del grupo (GRUPO PARIPE) en uno o más borradores. Selecciónala antes de confirmar.',
        });
      }
      if (empresasOk != null) {
        const emisorFmt = formatId6(emisorId);
        if (!emisorFmt || emisorFmt === '000000' || !empresasOk.has(emisorFmt)) {
          return res.status(403).json({ error: 'No tienes permiso para crear facturas con esta sociedad emisora' });
        }
      }
      if (proveedorCoincideConSociedad(b)) {
        return res.status(400).json({ error: ERROR_PROVEEDOR_IGUAL_SOCIEDAD });
      }
      if (b.archivo && b.archivo.fileKey && !validarClaveS3(String(b.archivo.fileKey), [OCR_TEMP_PREFIX]).ok) {
        return res.status(400).json({ error: 'Documento adjunto inválido en uno o más borradores' });
      }
      const fechaEmisionNorm = fechaToIsoGuardada(b.fecha_emision) || b.fecha_emision;
      const errorFechaFutura = errorFechaEmisionDemasiadoFutura(fechaEmisionNorm);
      if (errorFechaFutura) {
        const ref =
          String(b.proveedor_nombre || b.numero_factura_proveedor || '').trim() ||
          `índice ${borradores.indexOf(b) + 1}`;
        return res.status(400).json({ error: `${errorFechaFutura} (${ref})` });
      }
    }

    const creados = [];
    const ibanEmisorCache = new Map();
    const plazoProveedorCache = new Map();
    for (const b of borradores) {
      if (b.descartado) continue;

      const desgArr = Array.isArray(b.desglose_impuestos) ? b.desglose_impuestos : [];
      const partesImp = [];
      if (
        desgArr.length > 1 ||
        desgArr.some((x) => x && x.tipo === 'recargo_equivalencia')
      ) {
        for (const L of desgArr) {
          if (!L || !L.tipo) continue;
          if (L.tipo === 'iva' && L.porcentaje != null && !Number.isNaN(Number(L.porcentaje))) {
            partesImp.push(`IVA ${L.porcentaje}%`);
          }
          if (
            L.tipo === 'recargo_equivalencia' &&
            L.porcentaje != null &&
            !Number.isNaN(Number(L.porcentaje))
          ) {
            partesImp.push(`R.E. ${L.porcentaje}%`);
          }
          if (L.tipo === 'retencion') partesImp.push('Retención');
        }
      } else {
        const tipoIvaPct = Number(b.tipo_iva_pct);
        const retPct = Number(b.retencion_pct);
        if (!Number.isNaN(tipoIvaPct)) partesImp.push(`IVA ${tipoIvaPct}%`);
        if (!Number.isNaN(retPct) && retPct > 0) partesImp.push(`Ret ${retPct}%`);
      }
      const impuestosResumenOcr = [...new Set(partesImp)].join(' · ') || '';

      const id_factura = uuid();
      const emisorId = b.sociedad_grupo_id || b.emisor_id || '';
      const emisorNombre = b.sociedad_grupo_nombre || b.emisor_nombre || '';
      const emisorCif = b.sociedad_grupo_cif || b.emisor_cif || '';

      let adjuntos = [];
      let documento_file_key = '';
      let documento_nombre = '';
      if (b.archivo && b.archivo.fileKey) {
        let fileKeyFinal = String(b.archivo.fileKey);
        documento_nombre = b.archivo.nombre != null ? String(b.archivo.nombre) : '';
        try {
          fileKeyFinal = await copiarDocumentoAFactura(fileKeyFinal, id_factura, documento_nombre);
        } catch (e) {
          console.error('[OCR confirmar] Copia S3 falló, se mantiene clave origen:', e.message);
        }
        documento_file_key = fileKeyFinal;
        adjuntos = [
          {
            id: uuid(),
            fileKey: fileKeyFinal,
            nombre: documento_nombre,
            tipo: b.archivo.tipo != null ? String(b.archivo.tipo) : '',
            size: Number(b.archivo.size) || 0,
            subido_en: now(),
            subido_por: usuario_nombre || '',
          },
        ];
      }

      // Se congela la cuenta predeterminada del maestro en el momento de emitir.
      // Los IBAN alternativos ya no se congelan (el campo se guarda vacío).
      const empresaIban = await ibanProveedorParaFactura(b);
      const emisorIban = await ibanPredeterminadoPorIdEmpresa(emisorId, ibanEmisorCache)
        || String(b.emisor_iban || '');

      const factura = {
        id_entrada: id_factura,
        id_factura,
        tipo: 'IN',
        estado: 'pendiente_revision',
        serie: b.serie || '',
        numero: 0,
        numero_factura: '',
        fecha_emision: fechaToIsoGuardada(b.fecha_emision) || '',
        fecha_vencimiento: fechaToIsoGuardada(b.fecha_vencimiento) || '',
        emisor_id: emisorId,
        emisor_nombre: emisorNombre,
        emisor_cif: emisorCif,
        emisor_direccion: b.emisor_direccion || '',
        emisor_cp: b.emisor_cp || '',
        emisor_municipio: b.emisor_municipio || '',
        emisor_provincia: b.emisor_provincia || '',
        emisor_email: b.emisor_email || '',
        emisor_iban: emisorIban,
        emisor_iban_alternativo: '',
        empresa_id: b.empresa_id || '',
        empresa_nombre: b.proveedor_nombre || '',
        empresa_cif: b.proveedor_cif || '',
        empresa_direccion: '',
        empresa_cp: '',
        empresa_municipio: '',
        empresa_provincia: '',
        empresa_email: '',
        empresa_iban: empresaIban,
        empresa_iban_alternativo: '',
        numero_factura_proveedor: b.numero_factura_proveedor || '',
        base_imponible: round2(b.base_imponible || 0),
        base_imponible_total: round2(b.base_imponible_total ?? b.base_imponible ?? 0),
        total_iva: round2(b.total_iva || 0),
        total_retencion: round2(b.retencion ?? b.total_retencion ?? 0),
        recargo_equivalencia_total: round2(b.recargo_equivalencia_total ?? 0),
        desglose_impuestos: Array.isArray(b.desglose_impuestos) ? b.desglose_impuestos : [],
        total_factura: round2(b.total_factura || 0),
        total_cobrado: 0,
        saldo_pendiente: round2(b.total_factura || 0),
        forma_pago: b.forma_pago || '',
        condiciones_pago: b.condiciones_pago || '',
        observaciones: String(b.observaciones ?? '').trim(),
        local_id: b.local_id || '',
        documento_file_key,
        documento_nombre,
        adjuntos,
        version: 1,
        creado_por: usuario_id || '',
        creado_en: now(),
        modificado_por: '',
        modificado_en: '',
        origen: 'ocr',
        ocr_confianza: b.confianza || {},
        ...(b.ia_meta && typeof b.ia_meta === 'object' ? { ocr_ia_meta: b.ia_meta } : {}),
        ...(b.ocr_pipeline_meta && typeof b.ocr_pipeline_meta === 'object'
          ? { ocr_pipeline_meta: b.ocr_pipeline_meta }
          : {}),
        impuestos_resumen: impuestosResumenOcr,
        fecha_contabilizacion: now(),
        contabilizado_por: usuario_nombre || '',
        contabilizado_por_id: usuario_id || '',
      };

      // Sin vencimiento en el documento: emisión + plazo (condiciones del
      // documento o, si no, el `Vencimiento` del proveedor en el maestro).
      await completarVencimientoFactura(factura, { cache: plazoProveedorCache });

      aplicarClavesFactura(factura);
      await docClient.send(new PutCommand({ TableName: tables.facturas, Item: factura }));
      await registrarAuditoria(id_factura, 'creacion_ocr', usuario_id, usuario_nombre, {
        archivo: b.archivo?.nombre,
        confianza: b.confianza,
      });

      creados.push(id_factura);
    }

    res.json({ ok: true, creados: creados.length, ids: creados });
  } catch (err) {
    responderError(res, err);
  }
});

// ─── RECORDATORIOS COBRO ───

// [SEC S-01]
router.post('/facturacion/enviar-recordatorios', requirePermission('facturacion.editar'), async (req, res) => {
  if (!process.env.SMTP_USER) return res.status(500).json({ error: 'SMTP no configurado' });

  try {
    // [SEC S-08]
    const facturas = filtrarPorEmpresa(
      await cargarAlcance(req),
      await facturasPorEstado('vencida'),
      (f) => f.emisor_id,
    );
    const vencidas = facturas.filter(
      (f) => f.tipo === 'OUT' && f.estado === 'vencida' && f.empresa_email && (f.saldo_pendiente || 0) > 0
    );

    let enviados = 0;
    for (const f of vencidas) {
      const ultimoRecordatorio = f.ultimo_recordatorio || '';
      const hoy = now().slice(0, 10);
      if (ultimoRecordatorio === hoy) continue;

      try {
        await enviarEmail({
          to: f.empresa_email,
          subject: `Recordatorio: Factura ${f.numero_factura || f.id_factura} pendiente de pago`,
          html: `
            <p>Estimado/a <strong>${escapeHtml(f.empresa_nombre || 'cliente')}</strong>,</p>
            <p>Le recordamos que la factura <strong>${escapeHtml(f.numero_factura || f.id_factura)}</strong> emitida el ${escapeHtml(f.fecha_emision || '—')}
            con vencimiento ${escapeHtml(f.fecha_vencimiento || '—')} tiene un saldo pendiente de <strong>${(f.saldo_pendiente || 0).toFixed(2)} €</strong>.</p>
            <p>Le rogamos proceda a su abono a la mayor brevedad posible.</p>
            <p>Un saludo,<br/>IPG Hostelería</p>
          `,
        });

        await docClient.send(new UpdateCommand(updateFacturaVersionado(conClavesFactura({
          Key: await keyForFacturaItem(f),
          UpdateExpression: 'SET ultimo_recordatorio = :h',
          ExpressionAttributeValues: { ':h': hoy },
        }, f))));

        await registrarAuditoria(f.id_entrada, 'recordatorio_cobro', 'sistema', 'Sistema', {
          destinatario: f.empresa_email,
          saldo: f.saldo_pendiente,
        });

        enviados++;
      } catch {
        // Si falla un email, continuar con el siguiente
      }
    }

    res.json({ ok: true, vencidas: vencidas.length, enviados });
  } catch (err) {
    responderError(res, err);
  }
});

// ─── DETECCIÓN DUPLICADOS ───

// [SEC S-01]
router.post('/facturacion/check-duplicados', requirePermission('facturacion.crear'), async (req, res) => {
  const { proveedor_cif, numero_factura_proveedor, fecha_emision } = req.body || {};
  try {
    const ref = { proveedor_cif, numero_factura_proveedor, fecha_emision };
    const cif = normalizeCif(proveedor_cif);
    const anio = anioEmisionFactura(fecha_emision);
    const facturas = cif && anio
      ? await facturasPorProveedor(cif, { prefijo: `${anio}-` })
      : [];
    // [SEC S-08]
    const posibles = await filtrarLecturaPorEmpresa(
      req,
      facturas.filter((f) => esDuplicadoFacturaProveedor(ref, f)),
      (f) => f.emisor_id,
    );

    res.json({
      duplicados: posibles.map((f) => ({
        id_factura: f.id_factura,
        numero_factura: f.numero_factura,
        numero_factura_proveedor: f.numero_factura_proveedor,
        empresa_nombre: f.empresa_nombre,
        empresa_cif: f.empresa_cif,
        total_factura: f.total_factura,
        fecha_emision: f.fecha_emision,
      })),
    });
  } catch (err) {
    responderError(res, err);
  }
});

/** Precalienta OCR al arranque del módulo (no bloquea peticiones). */
prewarmTesseractWorker().catch(() => {});

export default router;
