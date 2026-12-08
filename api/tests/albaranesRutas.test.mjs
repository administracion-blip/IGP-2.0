/**
 * Rutas de albaranes de proveedor (checkpoint C2) con DynamoDB en memoria y
 * S3, IA, OCR y Ágora falsos. Nada sale de la máquina.
 *
 * - Permisos y alcance por almacén (403), cursor de otro almacén (400).
 * - Subida 202 con S3 falso; PDF dañado 400 sin escribir nada.
 * - Separación: 409 mientras se lee, 409 con versión vieja, transición que pierde.
 * - Proveedor elegido a mano: solo de Ágora, 409 si alguien se adelanta.
 * - Flujo completo: PDF de 2 albaranes → separación → lectura → `para_revisar`.
 * - Ninguna respuesta lleva PK/SK/gsi_*; ningún módulo nuevo usa ScanCommand.
 */

import test, { after, beforeEach } from 'node:test';
import { strict as assert } from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { jsPDF } from 'jspdf';

process.env.AWS_REGION = process.env.AWS_REGION || 'eu-west-3';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'secreto-solo-para-las-pruebas-de-albaranes';

const { docClient, tables } = await import('../lib/db.js');
const { crearDynamoMemoria } = await import('./dynamoMemoria.mjs');
const { invalidarContextoAcceso } = await import('../lib/tasks/acceso.js');
const { invalidarMaestroLocales } = await import('../lib/alcance.js');
const { invalidarConfigAlbaranes } = await import('../lib/albaranes/config.js');
const { GSI_ALMACEN_CREADO, GSI_DOC_PROVEEDOR, GSI_PROVEEDOR_FECHA } = await import('../lib/albaranes/keys.js');
const { fijarFuentesDuplicados } = await import('../lib/albaranes/duplicados.js');
const { fijarDependenciasBusqueda, reiniciarBusquedaAgora } = await import('../lib/albaranes/busquedaAgora.js');
const { GSI_COMPRAS_MES_FECHA, GSI_COMPRAS_NAME } = await import('../lib/dynamo/comprasProveedor.js');
const { GSI_EMPRESAS_CIF, fijarFuentesProveedor } = await import('../lib/albaranes/proveedor.js');
const { fijarS3Albaranes } = await import('../lib/albaranes/s3.js');
const { fijarIaLineas } = await import('../lib/albaranes/lineasIa.js');
const {
  encolar,
  esperarCola,
  fijarDependenciasLectura,
  procesarLote,
  reintentarAtascados,
} = await import('../lib/albaranes/lectura.js');
const { esLecturaAtascada, itemsPedido } = await import('../lib/albaranes/syncPedidos.js');
const { default: albaranesRouter } = await import('../routes/albaranesProveedor.js');

const DIR = path.dirname(fileURLToPath(import.meta.url));

const ADMIN = { sub: '000001', email: 'admin@grupo.test', rol: 'Administrador' };
const ENCARGADO = { sub: '000080', email: 'centro@grupo.test', rol: 'SuperUser' };
const CAMARERO = { sub: '000090', email: 'camarero@grupo.test', rol: 'Camarero' };

const CIF_SUR = 'B18123455';
const CIF_NORTE = 'A28000008';
const PROVEEDORES = [
  { Id: 412, FiscalName: 'DISTRIBUCIONES SUR, S.L.', Cif: CIF_SUR },
  { Id: 500, FiscalName: 'BEBIDAS NORTE, S.A.', Cif: CIF_NORTE },
];
const LINEAS_IA = '{"lineas":[{"descripcion":"Tomate triturado","cantidad":2,"precio":6.4,"importe":12.8}],"totales":null}';

let db = null;
let s3 = null;
const restaurar = [];
/** Todas las respuestas, para comprobar al final que ninguna lleva claves internas. */
const respuestas = [];

function montar({ ia = true, paginaTam = 0 } = {}) {
  db = crearDynamoMemoria({ paginaTam });
  db.crearTabla(tables.ajustes, { hashKey: 'PK', rangeKey: 'SK' });
  db.crearTabla(tables.rolesPermisos, { hashKey: 'PK', rangeKey: 'SK' });
  db.crearTabla(tables.usuarios, { hashKey: 'id_usuario' });
  db.crearTabla(tables.locales, { hashKey: 'id_Locales' });
  db.crearTabla(tables.almacenes, { hashKey: 'Id' });
  db.crearTabla(tables.empresas, {
    hashKey: 'id_empresa',
    indices: { [GSI_EMPRESAS_CIF]: { hashKey: 'gsi_cif' } },
  });
  db.crearTabla(tables.agoraProducts, { hashKey: 'PK', rangeKey: 'SK' });
  db.crearTabla(tables.comprasProveedor, {
    hashKey: 'PK',
    rangeKey: 'SK',
    indices: {
      [GSI_COMPRAS_MES_FECHA]: { hashKey: 'gsi_mes', rangeKey: 'gsi_fecha' },
      [GSI_COMPRAS_NAME]: { hashKey: 'ProductId', rangeKey: 'AlbaranFecha' },
    },
  });
  db.crearTabla(tables.albaranesProveedor, {
    hashKey: 'PK',
    rangeKey: 'SK',
    indices: {
      [GSI_ALMACEN_CREADO]: { hashKey: 'gsi_almacen', rangeKey: 'gsi_creado_en' },
      [GSI_DOC_PROVEEDOR]: { hashKey: 'gsi_doc_proveedor' },
    },
  });
  db.crearTabla(tables.pedidosProveedorAgora, {
    hashKey: 'PK',
    rangeKey: 'SK',
    indices: { [GSI_PROVEEDOR_FECHA]: { hashKey: 'gsi_proveedor', rangeKey: 'gsi_fecha' } },
  });
  db.crearTabla(tables.equivalenciasProveedor, { hashKey: 'PK', rangeKey: 'SK' });
  db.instalar(docClient);

  for (const p of ['ver', 'subir']) {
    db.sembrar(tables.rolesPermisos, { PK: 'ROL#SuperUser', SK: `PERMISO#albaranes.${p}` });
  }
  db.sembrar(tables.almacenes, { Id: '101', Nombre: 'Almacen Centro' });
  db.sembrar(tables.almacenes, { Id: '202', Nombre: 'Almacen Sur' });
  db.sembrar(tables.locales, { id_Locales: '000010', nombre: 'Bar Centro', 'almacen origen': 'Almacen Centro' });
  db.sembrar(tables.locales, { id_Locales: '000020', nombre: 'Bar Sur', 'almacen origen': 'Almacen Sur' });
  db.sembrar(tables.usuarios, { id_usuario: '000001', Email: ADMIN.email, Rol: 'Administrador', Nombre: 'Admin' });
  db.sembrar(tables.usuarios, { id_usuario: '000080', Email: ENCARGADO.email, Rol: 'SuperUser', Nombre: 'Encargada Centro', Local: ['Bar Centro'] });
  db.sembrar(tables.usuarios, { id_usuario: '000090', Email: CAMARERO.email, Rol: 'Camarero', Local: ['Bar Centro'] });
  db.sembrar(tables.empresas, { id_empresa: '000007', Nombre: 'Distribuciones Sur SL', Cif: CIF_SUR, gsi_cif: CIF_SUR });
  invalidarContextoAcceso();
  invalidarMaestroLocales();
  invalidarConfigAlbaranes();

  s3 = new Map();
  restaurar.push(fijarS3Albaranes({
    subir: async (key, body, tipo) => { s3.set(key, { body: Buffer.from(body), tipo }); },
    bajar: async (key) => {
      if (!s3.has(key)) throw new Error(`No existe ${key}`);
      return s3.get(key).body;
    },
    urlFirmada: async (key) => `https://s3.falso/${key}`,
  }));
  restaurar.push(fijarFuentesProveedor({ exportSuppliers: async () => PROVEEDORES }));
  restaurar.push(fijarIaLineas({ disponible: () => ia, chat: async () => ({ text: LINEAS_IA, model: 'falso' }) }));
  restaurar.push(fijarDependenciasLectura({ ocr: async () => '', lanzar: () => {} }));
  restaurar.push(fijarFuentesDuplicados({ queryComprasPorMesFecha: async () => [] }));
  reiniciarBusquedaAgora();
  restaurar.push(reiniciarBusquedaAgora);
}

beforeEach(async () => {
  await esperarCola();
  while (restaurar.length) restaurar.pop()();
});

// ─── Servidor ───

let usuarioActual = ADMIN;
let servidor = null;
let base = '';

after(() => {
  servidor?.closeAllConnections?.();
  servidor?.close();
});

async function arrancar() {
  if (servidor) return;
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = usuarioActual;
    req.log = { info() {}, error() {}, warn() {} };
    next();
  });
  app.use('/api', albaranesRouter);
  servidor = http.createServer(app);
  await new Promise((listo) => servidor.listen(0, '127.0.0.1', listo));
  base = `http://127.0.0.1:${servidor.address().port}`;
}

async function api(metodo, ruta, cuerpo, usuario = ADMIN) {
  usuarioActual = usuario;
  await arrancar();
  const esForm = cuerpo instanceof FormData;
  const res = await fetch(base + ruta, {
    method: metodo,
    ...(!esForm && { headers: { 'Content-Type': 'application/json' } }),
    ...(cuerpo !== undefined && { body: esForm ? cuerpo : JSON.stringify(cuerpo) }),
  });
  const body = await res.json().catch(() => ({}));
  respuestas.push(body);
  return { status: res.status, body };
}

function pdf(paginas) {
  // eslint-disable-next-line new-cap
  const doc = new jsPDF();
  paginas.forEach((lineas, i) => {
    if (i > 0) doc.addPage();
    lineas.forEach((l, k) => doc.text(l, 15, 20 + k * 10));
  });
  return Buffer.from(doc.output('arraybuffer'));
}

const PAGINA_SUR = [
  'DISTRIBUCIONES SUR, S.L.',
  `CIF: ${CIF_SUR}`,
  'Albaran n 4410',
  'Nº Albarán: 4410',
  'Fecha albarán: 12/11/2026',
  'Tomate triturado lata 3 kg   2   6,40   12,80',
];
const PAGINA_NORTE = [
  'BEBIDAS NORTE, S.A.',
  `CIF: ${CIF_NORTE}`,
  'Nº Albarán: 9001',
  'Fecha albarán: 13/11/2026',
  'Agua mineral 1,5 l caja de 6   4   3,10   12,40',
];

function formulario(warehouseId, archivos) {
  const f = new FormData();
  if (warehouseId != null) f.append('warehouseId', warehouseId);
  for (const a of archivos) f.append('archivos', new Blob([a.buf], { type: a.tipo || 'application/pdf' }), a.nombre);
  return f;
}

// ─── Fixtures de lote ya separado ───

function sembrarLote({
  loteId = 'lote-1', warehouseId = '000101', estado = 'separado', albaranes,
  actualizadoEn = '2026-11-29T10:00:00.000Z', creadoEn = '2026-11-29T09:00:00.000Z',
}) {
  const numPaginas = albaranes.reduce((n, a) => n + a.paginas.length, 0);
  db.sembrar(tables.albaranesProveedor, {
    PK: `LOTE#${loteId}`, SK: 'META', tipo: 'LOTE', loteId, warehouseId, estado,
    creadoEn, actualizadoEn, creadoPor: '000001',
    archivos: [{ clave: `albaranes/lotes/${loteId}/01.pdf`, nombre: 'a.pdf', tipo: 'application/pdf', bytes: 10, paginas: numPaginas }],
    numPaginas, numAlbaranes: albaranes.length, numLeidos: albaranes.length, numError: 0,
    separacion: albaranes.map((a) => ({ albaranId: a.albaranId, paginas: a.paginas })),
    paginasLeidas: [],
  });
  for (const a of albaranes) {
    db.sembrar(tables.albaranesProveedor, {
      PK: `ALB#${a.albaranId}`, SK: 'META', tipo: 'ALBARAN', albaranId: a.albaranId, loteId, warehouseId,
      estado: a.estado || 'para_revisar', paginas: a.paginas,
      creadoEn: '2026-11-29T09:00:00.000Z', actualizadoEn: a.actualizadoEn || '2026-11-29T10:00:00.000Z',
      fechaAlbaran: '2026-11-29', gsi_almacen: warehouseId, gsi_creado_en: '2026-11-29T09:00:00.000Z',
      ...a.mas,
    });
  }
  return loteId;
}

const pag = (n) => ({ archivo: 0, pagina: n });

// ─── Permisos y alcance ───

test('sin permiso 403; con permiso pero almacén ajeno 403 sin escribir nada', async () => {
  montar();
  const sinPermiso = await api('GET', '/api/albaranes-proveedor/albaranes?warehouseId=101', undefined, CAMARERO);
  assert.equal(sinPermiso.status, 403);

  const ajeno = await api('GET', '/api/albaranes-proveedor/albaranes?warehouseId=202', undefined, ENCARGADO);
  assert.equal(ajeno.status, 403);
  assert.equal(ajeno.body.error, 'No tienes acceso a este local');

  const subida = await api('POST', '/api/albaranes-proveedor/lotes', formulario('202', [{ buf: pdf([PAGINA_SUR]), nombre: 'a.pdf' }]), ENCARGADO);
  assert.equal(subida.status, 403);
  assert.equal(s3.size, 0);
  assert.equal(db.listar(tables.albaranesProveedor).length, 0);

  sembrarLote({ warehouseId: '000202', albaranes: [{ albaranId: 'a1', paginas: [pag(1)] }] });
  assert.equal((await api('GET', '/api/albaranes-proveedor/lotes/lote-1', undefined, ENCARGADO)).status, 403);
  assert.equal((await api('GET', '/api/albaranes-proveedor/albaranes/a1', undefined, ENCARGADO)).status, 403);
  assert.equal((await api('PUT', '/api/albaranes-proveedor/albaranes/a1/proveedor', { supplierId: '412' }, ENCARGADO)).status, 403);
  assert.equal((await api('POST', '/api/albaranes-proveedor/albaranes/a1/reintentar', {}, ENCARGADO)).status, 403);

  const almacenes = await api('GET', '/api/albaranes-proveedor/almacenes', undefined, ENCARGADO);
  assert.equal(almacenes.status, 200);
  assert.deepEqual(almacenes.body, { almacenes: [{ warehouseId: '000101', nombre: 'Almacen Centro' }] });
});

test('404 de lote y albarán inexistentes', async () => {
  montar();
  const l = await api('GET', '/api/albaranes-proveedor/lotes/no-existe');
  assert.equal(l.status, 404);
  assert.equal(l.body.error, 'Lote no encontrado');
  const a = await api('GET', '/api/albaranes-proveedor/albaranes/no-existe');
  assert.equal(a.status, 404);
  assert.equal(a.body.error, 'Albarán no encontrado');
});

test('bandeja: filtra por estado, pagina con cursor y rechaza el cursor de otro almacén', async () => {
  // El doble pagina de 2 en 2 como haría DynamoDB con `Limit` antes del filtro.
  montar({ paginaTam: 2 });
  sembrarLote({
    albaranes: [
      { albaranId: 'a1', paginas: [pag(1)], mas: { gsi_creado_en: '2026-11-29T09:00:01.000Z' } },
      { albaranId: 'a2', paginas: [pag(2)], mas: { gsi_creado_en: '2026-11-29T09:00:02.000Z' } },
      { albaranId: 'a3', paginas: [pag(3)], estado: 'error_lectura', mas: { gsi_creado_en: '2026-11-29T09:00:03.000Z' } },
    ],
  });
  const p1 = await api('GET', '/api/albaranes-proveedor/albaranes?warehouseId=101&estado=para_revisar&limite=1');
  assert.equal(p1.status, 200);
  assert.deepEqual(p1.body.albaranes.map((a) => a.albaranId), ['a2']);
  assert.ok(p1.body.cursor);
  assert.equal(p1.body.lotes['lote-1'].loteId, 'lote-1');
  const p2 = await api('GET', `/api/albaranes-proveedor/albaranes?warehouseId=101&estado=para_revisar&limite=1&cursor=${p1.body.cursor}`);
  assert.deepEqual(p2.body.albaranes.map((a) => a.albaranId), ['a1']);
  assert.equal(p2.body.cursor, null);

  const ajeno = Buffer.from(JSON.stringify({
    PK: 'ALB#x', SK: 'META', gsi_almacen: '000202', gsi_creado_en: '2026-11-29T09:00:00.000Z',
  })).toString('base64url');
  const r = await api('GET', `/api/albaranes-proveedor/albaranes?warehouseId=101&cursor=${ajeno}`);
  assert.equal(r.status, 400);
  assert.equal(r.body.error, 'El cursor es de otro almacén');
  assert.equal((await api('GET', '/api/albaranes-proveedor/albaranes?warehouseId=101&cursor=basura')).status, 400);
  assert.equal((await api('GET', '/api/albaranes-proveedor/albaranes?warehouseId=101&estado=inventado')).status, 400);
  assert.equal((await api('GET', '/api/albaranes-proveedor/albaranes')).status, 400);
});

// ─── Subida ───

test('subida: 202 con lote y marcadores; originales en S3 falso', async () => {
  montar();
  const r = await api('POST', '/api/albaranes-proveedor/lotes', formulario('101', [
    { buf: pdf([PAGINA_SUR, PAGINA_NORTE]), nombre: 'dos.pdf' },
    { buf: pdf([PAGINA_SUR]), nombre: 'uno.pdf' },
  ]), ENCARGADO);
  assert.equal(r.status, 202);
  assert.equal(r.body.ok, true);
  assert.equal(r.body.lote.loteId, r.body.loteId);
  assert.equal(r.body.lote.estado, 'subido');
  assert.equal(r.body.lote.numPaginas, 3);
  assert.equal(r.body.lote.creadoPorNombre, 'Encargada Centro');
  assert.equal(r.body.albaranes.length, 2);
  assert.ok(r.body.albaranes.every((a) => a.estado === 'pendiente_separacion' && a.warehouseId === '000101'));

  const lote = db.obtener(tables.albaranesProveedor, { PK: `LOTE#${r.body.loteId}`, SK: 'META' });
  assert.deepEqual(lote.archivos.map((a) => [a.nombre, a.tipo, a.paginas]), [['dos.pdf', 'application/pdf', 2], ['uno.pdf', 'application/pdf', 1]]);
  assert.ok(s3.has(`albaranes/lotes/${r.body.loteId}/01.pdf`));
  assert.ok(s3.has(`albaranes/lotes/${r.body.loteId}/02.pdf`));
  const marcador = db.obtener(tables.albaranesProveedor, { PK: `ALB#${r.body.albaranes[0].albaranId}`, SK: 'META' });
  assert.equal(marcador.gsi_almacen, '000101');
  assert.equal(marcador.gsi_doc_proveedor, undefined);
});

test('subida: PDF dañado, sin archivos o sin almacén → 400 sin escribir nada', async () => {
  montar();
  const danado = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(200, 0x41)]);
  const r = await api('POST', '/api/albaranes-proveedor/lotes', formulario('101', [{ buf: danado, nombre: 'roto.pdf' }]));
  assert.equal(r.status, 400);
  assert.match(r.body.error, /protegido o dañado/);
  assert.equal((await api('POST', '/api/albaranes-proveedor/lotes', formulario('101', []))).status, 400);
  assert.equal((await api('POST', '/api/albaranes-proveedor/lotes', formulario(null, [{ buf: pdf([PAGINA_SUR]), nombre: 'a.pdf' }]))).status, 400);
  assert.equal(s3.size, 0);
  assert.equal(db.listar(tables.albaranesProveedor).length, 0);
});

// ─── Separación ───

test('PUT separación: 409 mientras se lee y 409 con versión distinta', async () => {
  montar();
  sembrarLote({ albaranes: [{ albaranId: 'a1', paginas: [pag(1), pag(2)], estado: 'leyendo' }] });
  const leyendo = await api('PUT', '/api/albaranes-proveedor/lotes/lote-1/separacion', {
    version: '2026-11-29T10:00:00.000Z',
    grupos: [{ albaranId: 'a1', paginas: [pag(1)] }, { albaranId: null, paginas: [pag(2)] }],
  });
  assert.equal(leyendo.status, 409);

  montar();
  sembrarLote({ albaranes: [{ albaranId: 'a1', paginas: [pag(1), pag(2)] }] });
  const vieja = await api('PUT', '/api/albaranes-proveedor/lotes/lote-1/separacion', {
    version: '2026-11-29T08:00:00.000Z',
    grupos: [{ albaranId: 'a1', paginas: [pag(1)] }, { albaranId: null, paginas: [pag(2)] }],
  });
  assert.equal(vieja.status, 409);
  assert.equal(db.obtener(tables.albaranesProveedor, { PK: 'ALB#a1', SK: 'META' }).paginas.length, 2);
});

test('PUT separación: si un albarán cambia en medio, la transacción pierde y no se escribe nada', async () => {
  montar();
  sembrarLote({ albaranes: [{ albaranId: 'a1', paginas: [pag(1), pag(2)] }] });
  const antes = db.listar(tables.albaranesProveedor);
  db.interceptar('TransactWriteCommand', undefined, () => {
    const a1 = db.obtener(tables.albaranesProveedor, { PK: 'ALB#a1', SK: 'META' });
    db.sembrar(tables.albaranesProveedor, { ...a1, estado: 'listo_confirmar' });
  });
  const r = await api('PUT', '/api/albaranes-proveedor/lotes/lote-1/separacion', {
    version: '2026-11-29T10:00:00.000Z',
    grupos: [{ albaranId: 'a1', paginas: [pag(1)] }, { albaranId: null, paginas: [pag(2)] }],
  });
  assert.equal(r.status, 409);
  const despues = db.listar(tables.albaranesProveedor);
  assert.equal(despues.length, antes.length);
  assert.deepEqual(db.obtener(tables.albaranesProveedor, { PK: 'LOTE#lote-1', SK: 'META' }).separacion, antes[0].separacion);
});

test('PUT separación: al releer borra sinPedido y el vínculo calculado; el pedido manual se queda', async () => {
  montar();
  sembrarLote({
    albaranes: [
      { albaranId: 'a1', paginas: [pag(1), pag(2)], estado: 'sin_pedido', mas: { sinPedido: true, numCandidatos: 2, candidatos: [], vinculoCalculadoEn: 'x' } },
      { albaranId: 'a2', paginas: [pag(3)], mas: { pedido: { serie: 'MIA', numero: 57, manual: true } } },
    ],
  });
  restaurar.push(fijarDependenciasLectura({ lanzar: () => {} }));
  const r = await api('PUT', '/api/albaranes-proveedor/lotes/lote-1/separacion', {
    version: '2026-11-29T10:00:00.000Z',
    grupos: [{ albaranId: 'a1', paginas: [pag(1)] }, { albaranId: 'a2', paginas: [pag(2), pag(3)] }],
  });
  assert.equal(r.status, 200);
  const a1 = db.obtener(tables.albaranesProveedor, { PK: 'ALB#a1', SK: 'META' });
  assert.equal(a1.estado, 'leyendo');
  for (const k of ['sinPedido', 'numCandidatos', 'candidatos', 'vinculoCalculadoEn']) assert.equal(a1[k], undefined, k);
  assert.equal(db.obtener(tables.albaranesProveedor, { PK: 'ALB#a2', SK: 'META' }).pedido.manual, true);
});

test('PUT separación: parte un albarán, borra otro y lanza la lectura de los cambiados', async () => {
  montar();
  sembrarLote({
    // 23:30 UTC del 5 de octubre ya es día 6 en Madrid.
    creadoEn: '2026-10-05T23:30:00.000Z',
    albaranes: [
      { albaranId: 'a1', paginas: [pag(1), pag(2)], mas: { numeroProveedor: '4410', cifLeido: CIF_SUR, supplierId: '412', gsi_doc_proveedor: '412#4410' } },
      { albaranId: 'a2', paginas: [pag(3)] },
    ],
  });
  db.sembrar(tables.albaranesProveedor, { PK: 'ALB#a1', SK: 'LINEA#000', indice: 0, cantidad: 1, precio: 1 });
  db.sembrar(tables.albaranesProveedor, { PK: 'ALB#a2', SK: 'LINEA#000', indice: 0, cantidad: 1, precio: 1 });
  const lecturas = [];
  restaurar.push(fijarDependenciasLectura({ lanzar: (fn) => lecturas.push(fn) }));

  const r = await api('PUT', '/api/albaranes-proveedor/lotes/lote-1/separacion', {
    version: '2026-11-29T10:00:00.000Z',
    grupos: [{ albaranId: 'a1', paginas: [pag(1)] }, { albaranId: null, paginas: [pag(2)] }],
  });
  assert.equal(r.status, 200);
  assert.equal(r.body.lote.editable, false);
  assert.notEqual(r.body.lote.version, '2026-11-29T10:00:00.000Z');
  assert.deepEqual(r.body.lote.paginasQuitadas, [pag(3)]);
  assert.equal(r.body.albaranes.length, 2);
  assert.ok(r.body.albaranes.every((a) => a.estado === 'leyendo'));
  assert.equal(r.body.paginas.length, 3);

  const a1 = db.obtener(tables.albaranesProveedor, { PK: 'ALB#a1', SK: 'META' });
  assert.deepEqual(a1.paginas, [pag(1)]);
  assert.equal(a1.numeroProveedor, undefined);
  assert.equal(a1.supplierId, undefined);
  assert.equal(a1.gsi_doc_proveedor, undefined);
  assert.equal(db.obtener(tables.albaranesProveedor, { PK: 'ALB#a1', SK: 'LINEA#000' }), null);
  assert.equal(db.obtener(tables.albaranesProveedor, { PK: 'ALB#a2', SK: 'META' }), null);
  assert.equal(db.obtener(tables.albaranesProveedor, { PK: 'ALB#a2', SK: 'LINEA#000' }), null);
  assert.equal(lecturas.length, 2);
  const nuevo = r.body.albaranes.find((a) => a.albaranId !== 'a1');
  assert.equal(nuevo.fechaAlbaran, '2026-10-06');
});

// ─── Proveedor ───

test('PUT proveedor: rechaza un supplierId que no está en Ágora; con uno válido lo fija a mano', async () => {
  montar();
  sembrarLote({
    albaranes: [{
      albaranId: 'a1', paginas: [pag(1)],
      mas: { numeroProveedor: '4410', cifLeido: 'B00000000', avisos: [{ tipo: 'proveedor_no_encontrado', nivel: 'ambar', texto: 'x' }, { tipo: 'fecha_no_leida', nivel: 'ambar', texto: 'y' }], numAvisos: 2 },
    }],
  });
  const desconocido = await api('PUT', '/api/albaranes-proveedor/albaranes/a1/proveedor', { supplierId: '999' });
  assert.equal(desconocido.status, 400);

  const ok = await api('PUT', '/api/albaranes-proveedor/albaranes/a1/proveedor', { supplierId: '412' });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.ok, true);
  assert.equal(ok.body.albaran.supplierId, '412');
  assert.equal(ok.body.albaran.proveedorManual, true);
  // Tras fijar el proveedor se propone: sin pedidos en la copia queda sin pedido.
  assert.equal(ok.body.albaran.estado, 'sin_pedido');
  assert.deepEqual(ok.body.albaran.avisos.map((a) => a.tipo), ['fecha_no_leida']);
  const meta = db.obtener(tables.albaranesProveedor, { PK: 'ALB#a1', SK: 'META' });
  assert.equal(meta.gsi_doc_proveedor, '412#4410');
  assert.equal(meta.empresaId, '000007');
});

test('PUT proveedor: borra «Sin pedido» del proveedor anterior y la propuesta decide el estado', async () => {
  montar();
  sembrarPedido(pedidoAgora());
  sembrarLote({
    albaranes: [
      { albaranId: 'a1', paginas: [pag(1)], estado: 'sin_pedido', mas: { supplierId: '500', sinPedido: true, iaUsada: false } },
      { albaranId: 'a2', paginas: [pag(2)], estado: 'sin_pedido', mas: { supplierId: '412', sinPedido: true, iaUsada: false } },
    ],
  });
  const ok = await api('PUT', '/api/albaranes-proveedor/albaranes/a1/proveedor', { supplierId: '412' });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.albaran.sinPedido, false);
  assert.equal(ok.body.albaran.estado, 'para_revisar');
  assert.equal(ok.body.albaran.pedido.numero, 57);
  assert.equal(db.obtener(tables.albaranesProveedor, { PK: 'ALB#a1', SK: 'META' }).sinPedido, undefined);

  // Sin pedidos del nuevo proveedor: la propuesta lo deja sin pedido, pero ya no por elección del usuario.
  const otro = await api('PUT', '/api/albaranes-proveedor/albaranes/a2/proveedor', { supplierId: '500' });
  assert.equal(otro.body.albaran.estado, 'sin_pedido');
  assert.equal(otro.body.albaran.sinPedido, false);
});

test('PUT proveedor: 409 si no es editable o si otro se adelanta (transición que pierde)', async () => {
  montar();
  sembrarLote({ albaranes: [{ albaranId: 'a1', paginas: [pag(1)], estado: 'enviando' }, { albaranId: 'a2', paginas: [pag(2)] }] });
  assert.equal((await api('PUT', '/api/albaranes-proveedor/albaranes/a1/proveedor', { supplierId: '412' })).status, 409);

  db.interceptar('UpdateCommand', tables.albaranesProveedor, () => {
    const a2 = db.obtener(tables.albaranesProveedor, { PK: 'ALB#a2', SK: 'META' });
    db.sembrar(tables.albaranesProveedor, { ...a2, estado: 'listo_confirmar', actualizadoEn: '2026-11-29T11:00:00.000Z' });
  });
  const r = await api('PUT', '/api/albaranes-proveedor/albaranes/a2/proveedor', { supplierId: '412' });
  assert.equal(r.status, 409);
  assert.equal(db.obtener(tables.albaranesProveedor, { PK: 'ALB#a2', SK: 'META' }).supplierId, undefined);
});

test('candidatos por CIF y buscador de proveedores de Ágora', async () => {
  montar();
  sembrarLote({ albaranes: [{ albaranId: 'a1', paginas: [pag(1)], mas: { cifLeido: CIF_SUR } }] });
  const c = await api('GET', '/api/albaranes-proveedor/albaranes/a1/proveedores-candidatos');
  assert.equal(c.status, 200);
  assert.deepEqual(c.body, {
    cifLeido: CIF_SUR,
    motivo: 'unico',
    candidatos: [{ supplierId: '412', nombre: 'DISTRIBUCIONES SUR, S.L.', cif: CIF_SUR, origen: 'agora', empresaId: '000007' }],
  });
  const q = await api('GET', '/api/albaranes-proveedor/proveedores?q=bebidas');
  assert.deepEqual(q.body, { proveedores: [{ supplierId: '500', nombre: 'BEBIDAS NORTE, S.A.', cif: CIF_NORTE }] });

  // Historial: el 777 ya no está en Ágora (fuera); el 500 sí, con otro CIF en Ágora (dentro).
  const hoy = new Date().toISOString().slice(0, 10);
  const compra = (sk, SupplierId, SupplierCif) => ({
    PK: 'COMPRA#1', SK: sk, gsi_mes: hoy.slice(0, 7), gsi_fecha: hoy, SupplierId, SupplierCif, SupplierName: 'Histórico',
  });
  db.sembrar(tables.comprasProveedor, compra('L1', 777, CIF_SUR));
  db.sembrar(tables.comprasProveedor, compra('L2', 500, 'B99999998'));
  restaurar.push(fijarFuentesProveedor({ exportSuppliers: async () => PROVEEDORES }));
  const conHistorial = await api('GET', '/api/albaranes-proveedor/albaranes/a1/proveedores-candidatos');
  assert.deepEqual(conHistorial.body.candidatos.map((x) => x.supplierId), ['412']);
  sembrarLote({ loteId: 'lote-2', albaranes: [{ albaranId: 'b1', paginas: [pag(1)], mas: { cifLeido: 'B99999998' } }] });
  const soloHistorial = await api('GET', '/api/albaranes-proveedor/albaranes/b1/proveedores-candidatos');
  assert.deepEqual(soloHistorial.body.candidatos, [
    { supplierId: '500', nombre: 'BEBIDAS NORTE, S.A.', cif: CIF_NORTE, origen: 'historial', empresaId: null },
  ]);

  const todos = await api('GET', '/api/albaranes-proveedor/proveedores?limite=1');
  assert.equal(todos.body.proveedores.length, 1);
  assert.equal((await api('GET', '/api/albaranes-proveedor/proveedores', undefined, CAMARERO)).status, 403);
});

// ─── Reintentos ───

test('reintentar: 202 desde error_lectura; 409 si está para revisar', async () => {
  montar();
  sembrarLote({
    albaranes: [
      { albaranId: 'a1', paginas: [pag(1)], estado: 'error_lectura', mas: { faseError: 'lectura', motivoError: 'x' } },
      { albaranId: 'a2', paginas: [pag(2)] },
    ],
  });
  const r = await api('POST', '/api/albaranes-proveedor/albaranes/a1/reintentar', {});
  assert.equal(r.status, 202);
  assert.deepEqual(r.body, { ok: true, albaranId: 'a1', estado: 'leyendo' });
  const a1 = db.obtener(tables.albaranesProveedor, { PK: 'ALB#a1', SK: 'META' });
  assert.equal(a1.estado, 'leyendo');
  assert.ok(a1.leyendoDesde);
  assert.equal(a1.faseError, undefined);
  assert.equal(a1.intentos, 0);
  assert.equal((await api('POST', '/api/albaranes-proveedor/albaranes/a2/reintentar', {})).status, 409);
});

test('releer: borra las líneas, conserva el pedido manual y 409 si la versión no coincide', async () => {
  montar();
  sembrarLote({
    albaranes: [{
      albaranId: 'a1',
      paginas: [pag(1)],
      mas: {
        numeroProveedor: 'VIEJO',
        pedido: { serie: 'PPDI', numero: 895, manual: true },
        sinPedido: false,
        revisadoPor: '000001',
      },
    }],
  });
  db.sembrar(tables.albaranesProveedor, {
    PK: 'ALB#a1', SK: 'LINEA#000', indice: 0, cantidad: 1, precio: 1.785, descripcionLeida: 'Burratina',
  });
  const vieja = await api('POST', '/api/albaranes-proveedor/albaranes/a1/releer', { version: 'otra' });
  assert.equal(vieja.status, 409);
  assert.ok(db.obtener(tables.albaranesProveedor, { PK: 'ALB#a1', SK: 'LINEA#000' }));

  const r = await api('POST', '/api/albaranes-proveedor/albaranes/a1/releer', { version: '2026-11-29T10:00:00.000Z' });
  assert.equal(r.status, 202);
  assert.equal(r.body.estado, 'leyendo');
  const meta = db.obtener(tables.albaranesProveedor, { PK: 'ALB#a1', SK: 'META' });
  assert.equal(meta.estado, 'leyendo');
  assert.equal(meta.numeroProveedor, undefined);
  assert.equal(meta.revisadoPor, undefined);
  assert.equal(meta.sinPedido, false);
  assert.deepEqual(meta.pedido, { serie: 'PPDI', numero: 895, manual: true });
  assert.equal(db.obtener(tables.albaranesProveedor, { PK: 'ALB#a1', SK: 'LINEA#000' }), null);
  assert.equal((await api('POST', '/api/albaranes-proveedor/albaranes/a1/releer', {})).status, 409);
});

test('reintentar: devuelve el estado real (pendiente_separacion si falló al separar) y el manual no tiene tope', async () => {
  montar();
  sembrarLote({
    albaranes: [{
      albaranId: 'a1', paginas: [pag(1)], estado: 'error_lectura',
      mas: { faseError: 'separacion', motivoError: 'Formato HEIC no soportado, sube JPG', intentos: 3 },
    }],
  });
  const r = await api('POST', '/api/albaranes-proveedor/albaranes/a1/reintentar', {});
  assert.equal(r.status, 202);
  assert.deepEqual(r.body, { ok: true, albaranId: 'a1', estado: 'pendiente_separacion' });
  const a1 = db.obtener(tables.albaranesProveedor, { PK: 'ALB#a1', SK: 'META' });
  assert.equal(a1.estado, 'pendiente_separacion');
  assert.equal(a1.intentos, 0);
  assert.equal(a1.motivoError, undefined);
});

test('reintentarAtascados (sync): toma leyendo viejo y relanza el lote pendiente una sola vez', async () => {
  montar();
  const lanzados = [];
  restaurar.push(fijarDependenciasLectura({ lanzar: (fn) => lanzados.push(fn) }));
  sembrarLote({
    albaranes: [
      // intentos solo limita los error_lectura: un leyendo atascado se retoma siempre y no suma.
      { albaranId: 'a1', paginas: [pag(1)], estado: 'leyendo', mas: { leyendoDesde: '2026-11-29T09:00:00.000Z', intentos: 3 } },
      { albaranId: 'a2', paginas: [pag(2)], estado: 'pendiente_separacion', actualizadoEn: '2026-11-29T09:00:00.000Z' },
      { albaranId: 'a3', paginas: [pag(3)], estado: 'pendiente_separacion', actualizadoEn: '2026-11-29T09:00:00.000Z' },
    ],
  });
  const metas = ['a1', 'a2', 'a3'].map((id) => db.obtener(tables.albaranesProveedor, { PK: `ALB#${id}`, SK: 'META' }));
  const n = await reintentarAtascados(metas, { ahora: new Date('2026-11-29T12:00:00.000Z') });
  assert.equal(n, 2);
  assert.equal(lanzados.length, 2);
  const a1 = db.obtener(tables.albaranesProveedor, { PK: 'ALB#a1', SK: 'META' });
  assert.equal(a1.leyendoDesde, '2026-11-29T12:00:00.000Z');
  assert.equal(a1.intentos, 3);
  assert.equal(db.obtener(tables.albaranesProveedor, { PK: 'ALB#a2', SK: 'META' }).intentos, undefined);
});

test('lote cortado cuyos albaranes no se reintentan (intentos=3, leyendo reciente): se relanza por lotesPorRevisar y se cierra', async () => {
  montar({ ia: false });
  restaurar.push(fijarDependenciasLectura({ lanzar: (fn) => fn() }));
  sembrarLote({
    estado: 'separando',
    actualizadoEn: '2020-01-01T00:00:00.000Z',
    albaranes: [
      { albaranId: 'a1', paginas: [pag(1)], estado: 'error_lectura', mas: { faseError: 'lectura', intentos: 3 } },
      { albaranId: 'a2', paginas: [pag(2)], estado: 'leyendo', mas: { leyendoDesde: new Date().toISOString() } },
    ],
  });
  const lote = db.obtener(tables.albaranesProveedor, { PK: 'LOTE#lote-1', SK: 'META' });
  db.sembrar(tables.albaranesProveedor, { ...lote, separandoDesde: '2020-01-01T00:00:00.000Z' });

  // Lo que hace la sync: ninguno pasa el filtro de atascados, pero el lote sí va a la red.
  const metas = ['a1', 'a2'].map((id) => db.obtener(tables.albaranesProveedor, { PK: `ALB#${id}`, SK: 'META' }));
  const atascados = metas.filter((a) => esLecturaAtascada(a, Date.now()));
  assert.deepEqual(atascados, []);
  assert.equal(await reintentarAtascados(atascados, { lotesPorRevisar: ['lote-1'] }), 0);
  await esperarCola();

  const despues = db.obtener(tables.albaranesProveedor, { PK: 'LOTE#lote-1', SK: 'META' });
  assert.equal(despues.estado, 'separado');
  assert.equal(despues.separandoDesde, undefined);
  assert.equal(db.obtener(tables.albaranesProveedor, { PK: 'ALB#a1', SK: 'META' }).estado, 'error_lectura');
});

test('red de seguridad: un lote reciente o ya separado no se relanza', async () => {
  montar();
  const lanzados = [];
  restaurar.push(fijarDependenciasLectura({ lanzar: (fn) => lanzados.push(fn) }));
  sembrarLote({ loteId: 'l-sep', albaranes: [{ albaranId: 'a1', paginas: [pag(1)] }] });
  sembrarLote({ loteId: 'l-nuevo', estado: 'separando', actualizadoEn: new Date().toISOString(), albaranes: [{ albaranId: 'a2', paginas: [pag(1)], estado: 'leyendo', mas: { leyendoDesde: new Date().toISOString() } }] });
  await reintentarAtascados([], { lotesPorRevisar: ['l-sep', 'l-nuevo', 'no-existe'] });
  assert.equal(lanzados.length, 0);
});

test('reintentarAtascados: no toma los que agotaron los intentos ni los errores de formato', async () => {
  montar();
  const lanzados = [];
  restaurar.push(fijarDependenciasLectura({ lanzar: (fn) => lanzados.push(fn) }));
  sembrarLote({
    albaranes: [
      { albaranId: 'a1', paginas: [pag(1)], estado: 'error_lectura', mas: { faseError: 'lectura', intentos: 3 } },
      { albaranId: 'a2', paginas: [pag(2)], estado: 'error_lectura', mas: { faseError: 'separacion', motivoError: 'Formato HEIC no soportado, sube JPG' } },
      { albaranId: 'a3', paginas: [pag(3)], estado: 'error_lectura', mas: { faseError: 'lectura', intentos: 2 } },
    ],
  });
  const metas = ['a1', 'a2', 'a3'].map((id) => db.obtener(tables.albaranesProveedor, { PK: `ALB#${id}`, SK: 'META' }));
  assert.equal(await reintentarAtascados(metas), 1);
  assert.equal(lanzados.length, 1);
  assert.equal(db.obtener(tables.albaranesProveedor, { PK: 'ALB#a1', SK: 'META' }).estado, 'error_lectura');
  assert.equal(db.obtener(tables.albaranesProveedor, { PK: 'ALB#a2', SK: 'META' }).estado, 'error_lectura');
  const a3 = db.obtener(tables.albaranesProveedor, { PK: 'ALB#a3', SK: 'META' });
  assert.equal(a3.estado, 'leyendo');
  assert.equal(a3.intentos, 3);
});

test('lote cortado en separando sin marcadores pendientes: la sync lo relanza y se cierra', async () => {
  montar({ ia: false });
  restaurar.push(fijarDependenciasLectura({ lanzar: (fn) => fn() }));
  sembrarLote({
    estado: 'separando',
    actualizadoEn: '2020-01-01T00:00:00.000Z',
    albaranes: [{ albaranId: 'a1', paginas: [pag(1)], estado: 'leyendo', mas: { leyendoDesde: '2020-01-01T00:00:00.000Z' } }],
  });
  const lote = db.obtener(tables.albaranesProveedor, { PK: 'LOTE#lote-1', SK: 'META' });
  db.sembrar(tables.albaranesProveedor, { ...lote, separandoDesde: '2020-01-01T00:00:00.000Z' });

  const metas = [db.obtener(tables.albaranesProveedor, { PK: 'ALB#a1', SK: 'META' })];
  assert.equal(await reintentarAtascados(metas), 1);
  await esperarCola();
  const despues = db.obtener(tables.albaranesProveedor, { PK: 'LOTE#lote-1', SK: 'META' });
  assert.equal(despues.estado, 'separado');
  assert.equal(despues.separandoDesde, undefined);
  assert.equal(db.obtener(tables.albaranesProveedor, { PK: 'ALB#a1', SK: 'META' }).estado, 'para_revisar');
});

test('separación atómica: si falla la transacción del archivo no queda nada a medias y el reintento completa', async () => {
  montar();
  const r = await api('POST', '/api/albaranes-proveedor/lotes', formulario('101', [
    { buf: pdf([PAGINA_SUR, PAGINA_NORTE]), nombre: 'dos-albaranes.pdf' },
  ]), ENCARGADO);
  const { loteId } = r.body;
  const marcadorId = r.body.albaranes[0].albaranId;
  db.interceptar('TransactWriteCommand', undefined, () => {
    throw new Error('Conexión perdida a mitad');
  });
  assert.deepEqual(await procesarLote(loteId), { separados: 0, fallidos: 1 });

  const albaranes = db.listar(tables.albaranesProveedor).filter((it) => it.tipo === 'ALBARAN');
  assert.deepEqual(albaranes.map((a) => a.albaranId), [marcadorId]);
  assert.equal(albaranes[0].estado, 'error_lectura');
  assert.equal(albaranes[0].faseError, 'separacion');
  const lote = db.obtener(tables.albaranesProveedor, { PK: `LOTE#${loteId}`, SK: 'META' });
  assert.deepEqual(lote.separacion.map((g) => g.albaranId), [marcadorId]);
  assert.equal(lote.estado, 'error');
  assert.equal(lote.separandoDesde, undefined);

  restaurar.push(fijarDependenciasLectura({ lanzar: (fn) => fn() }));
  const re = await api('POST', `/api/albaranes-proveedor/albaranes/${marcadorId}/reintentar`, {});
  assert.equal(re.body.estado, 'pendiente_separacion');
  await esperarCola();

  const vista = await api('GET', `/api/albaranes-proveedor/lotes/${loteId}`);
  assert.equal(vista.body.lote.estado, 'separado');
  // Leídos y con proveedor; sin pedidos en la copia la propuesta los deja sin pedido.
  assert.deepEqual(vista.body.albaranes.map((a) => [a.numeroProveedor, a.estado]).sort(), [['4410', 'sin_pedido'], ['9001', 'sin_pedido']]);
  assert.equal(db.listar(tables.albaranesProveedor).filter((it) => it.tipo === 'ALBARAN').length, 2);
});

test('separación: reprocesar un archivo cuyos grupos ya existen no los duplica', async () => {
  montar();
  const r = await api('POST', '/api/albaranes-proveedor/lotes', formulario('101', [
    { buf: pdf([PAGINA_SUR, PAGINA_NORTE]), nombre: 'dos-albaranes.pdf' },
  ]), ENCARGADO);
  const { loteId } = r.body;
  const marcadorId = r.body.albaranes[0].albaranId;
  await procesarLote(loteId);
  await esperarCola();
  const grupo = db.listar(tables.albaranesProveedor).find((it) => it.tipo === 'ALBARAN' && it.albaranId !== marcadorId);

  // Estado de antes del arreglo: grupo creado y marcador aún pendiente.
  const marcador = db.obtener(tables.albaranesProveedor, { PK: `ALB#${marcadorId}`, SK: 'META' });
  db.sembrar(tables.albaranesProveedor, { ...marcador, estado: 'pendiente_separacion' });
  const lote = db.obtener(tables.albaranesProveedor, { PK: `LOTE#${loteId}`, SK: 'META' });
  db.sembrar(tables.albaranesProveedor, { ...lote, separacion: [{ albaranId: marcadorId, paginas: [pag(1), pag(2)] }] });

  assert.deepEqual(await procesarLote(loteId), { separados: 1, fallidos: 0 });
  await esperarCola();
  const despues = db.obtener(tables.albaranesProveedor, { PK: `LOTE#${loteId}`, SK: 'META' });
  assert.deepEqual(despues.separacion.map((g) => g.albaranId), [marcadorId, grupo.albaranId]);
  assert.equal(db.listar(tables.albaranesProveedor).filter((it) => it.tipo === 'ALBARAN').length, 2);
  assert.equal(db.obtener(tables.albaranesProveedor, { PK: `ALB#${grupo.albaranId}`, SK: 'META' }).estado, 'sin_pedido');
});

test('cola: una tarea colgada se corta por tope y la siguiente se ejecuta', async () => {
  montar();
  restaurar.push(fijarDependenciasLectura({ topeTareaMs: 50 }));
  const avisos = [];
  const original = console.warn;
  console.warn = (...args) => avisos.push(args.join(' '));
  try {
    const colgada = encolar(() => new Promise(() => {}), 'colgada');
    const siguiente = encolar(async () => 'hecho', 'siguiente');
    assert.equal(await colgada, null);
    assert.equal(await siguiente, 'hecho');
    await esperarCola();
  } finally {
    console.warn = original;
  }
  assert.ok(avisos.some((a) => /colgada sigue tras 50 ms/.test(a)));
});

test('cola: la separación (sinTope) no se corta y la siguiente espera a que termine', async () => {
  montar();
  restaurar.push(fijarDependenciasLectura({ topeTareaMs: 20 }));
  const orden = [];
  const lenta = encolar(async () => {
    await new Promise((r) => setTimeout(r, 80));
    orden.push('lote');
    return 'separado';
  }, 'lote:lento', { sinTope: true });
  const siguiente = encolar(async () => { orden.push('lectura'); return 'leido'; }, 'lectura');
  assert.equal(await lenta, 'separado');
  assert.equal(await siguiente, 'leido');
  assert.deepEqual(orden, ['lote', 'lectura']);
});

// ─── Vínculo con el pedido ───

const HOY = new Date().toISOString().slice(0, 10);

function pedidoAgora({ serie = 'MIA', numero = 57, fecha = '2026-11-28', supplierId = 412, warehouseId = 101, status = 'Confirmed' } = {}) {
  return {
    Serie: serie, Number: numero, Date: fecha, Status: status,
    Supplier: { Id: supplierId, FiscalName: 'DISTRIBUCIONES SUR, S.L.', Cif: CIF_SUR },
    Warehouse: { Id: warehouseId, Name: 'Almacen Centro' },
    Lines: [
      { Index: 0, ProductId: 1721, ProductName: 'Tomate triturado', PurchaseUnitId: 31, PurchaseUnitName: 'Lata', OrderedQuantity: 2, DeliveredQuantity: 0, Price: 6.4 },
      { Index: 1, ProductId: 1800, ProductName: 'Aceite', OrderedQuantity: 1, DeliveredQuantity: 1, Price: 25 },
    ],
  };
}

function sembrarPedido(po, dia = po.Date) {
  const r = itemsPedido(po, dia, '2026-11-29T08:00:00.000Z');
  for (const it of [{ ...r.meta, copiadoPor: 'sync' }, ...r.lineas]) db.sembrar(tables.pedidosProveedorAgora, it);
}

/** Ágora del buscador simulado: `porDia[dia]` = pedidos, o función que lanza. */
function buscador(porDia, extra = {}) {
  const llamadas = [];
  restaurar.push(fijarDependenciasBusqueda({
    exportPurchaseOrders: async (dia) => {
      llamadas.push(dia);
      const v = porDia[dia];
      if (typeof v === 'function') return v();
      return { PurchaseOrders: v ?? [] };
    },
    ...extra,
  }));
  return llamadas;
}

const ALB_VINCULO = { supplierId: '412', proveedorNombre: 'DISTRIBUCIONES SUR, S.L.', iaUsada: false };

test('vínculo: 403 sin albaranes.subir o con almacén ajeno en los endpoints nuevos', async () => {
  montar();
  buscador({});
  sembrarLote({ warehouseId: '000202', albaranes: [{ albaranId: 'a1', paginas: [pag(1)], mas: ALB_VINCULO }] });
  sembrarLote({ loteId: 'lote-2', albaranes: [{ albaranId: 'b1', paginas: [pag(1)], mas: ALB_VINCULO }] });
  const v = '2026-11-29T10:00:00.000Z';
  for (const [usuario, id] of [[ENCARGADO, 'a1'], [CAMARERO, 'b1']]) {
    assert.equal((await api('PUT', `/api/albaranes-proveedor/albaranes/${id}/vinculo`, { version: v, modo: 'sin_pedido' }, usuario)).status, 403);
    assert.equal((await api('POST', `/api/albaranes-proveedor/albaranes/${id}/vinculo/recalcular`, {}, usuario)).status, 403);
    assert.equal((await api('GET', `/api/albaranes-proveedor/albaranes/${id}/pedidos-agora?dia=${HOY}`, undefined, usuario)).status, 403);
  }
  assert.equal(db.obtener(tables.albaranesProveedor, { PK: 'ALB#a1', SK: 'META' }).estado, 'para_revisar');
  assert.equal(db.obtener(tables.albaranesProveedor, { PK: 'ALB#b1', SK: 'META' }).estado, 'para_revisar');
});

test('vínculo manual: validación, 409 de versión y estado, otro almacén u otro proveedor', async () => {
  montar();
  sembrarPedido(pedidoAgora());
  sembrarPedido(pedidoAgora({ numero: 58, warehouseId: 202 }));
  sembrarPedido(pedidoAgora({ numero: 59, supplierId: 500 }));
  sembrarLote({
    albaranes: [
      { albaranId: 'a1', paginas: [pag(1)], mas: ALB_VINCULO },
      { albaranId: 'a2', paginas: [pag(2)], estado: 'enviando', mas: ALB_VINCULO },
    ],
  });
  const url = '/api/albaranes-proveedor/albaranes/a1/vinculo';
  const v = '2026-11-29T10:00:00.000Z';
  assert.equal((await api('PUT', url, { modo: 'auto' })).status, 400);
  assert.equal((await api('PUT', url, { version: v, modo: 'otro' })).status, 400);
  assert.equal((await api('PUT', url, { version: v, modo: 'pedido', serie: 'MIA' })).status, 400);
  const diaMalo = await api('PUT', url, { version: v, modo: 'pedido', serie: 'MIA', numero: 57, dia: '2020-01-01' });
  assert.equal(diaMalo.status, 400);
  assert.match(diaMalo.body.error, /Día no válido/);
  assert.equal((await api('PUT', url, { version: 'vieja', modo: 'sin_pedido' })).status, 409);
  assert.equal((await api('PUT', '/api/albaranes-proveedor/albaranes/a2/vinculo', { version: v, modo: 'sin_pedido' })).status, 409);

  const almacen = await api('PUT', url, { version: v, modo: 'pedido', serie: 'MIA', numero: 58 });
  assert.equal(almacen.status, 400);
  assert.equal(almacen.body.error, 'El pedido es de otro almacén');
  const proveedor = await api('PUT', url, { version: v, modo: 'pedido', serie: 'MIA', numero: 59 });
  assert.equal(proveedor.status, 400);
  assert.equal(proveedor.body.error, 'El pedido es de otro proveedor. Cambia antes el proveedor del albarán');
  const noEsta = await api('PUT', url, { version: v, modo: 'pedido', serie: 'MIA', numero: 999 });
  assert.equal(noEsta.status, 400);
  assert.equal(db.obtener(tables.albaranesProveedor, { PK: 'ALB#a1', SK: 'META' }).actualizadoEn, v, 'nada escrito');
});

test('vínculo manual: elige pedido (precarga lo pendiente), GET con pedidoVinculado, sin pedido y automático', async () => {
  montar();
  sembrarPedido(pedidoAgora());
  sembrarLote({ albaranes: [{ albaranId: 'a1', paginas: [pag(1)], mas: ALB_VINCULO }] });
  const url = '/api/albaranes-proveedor/albaranes/a1/vinculo';

  const elegido = await api('PUT', url, { version: '2026-11-29T10:00:00.000Z', modo: 'pedido', serie: 'MIA', numero: 57 }, ENCARGADO);
  assert.equal(elegido.status, 200);
  assert.equal(elegido.body.albaran.estado, 'para_revisar');
  assert.equal(elegido.body.albaran.pedido.manual, true);
  assert.equal(elegido.body.albaran.pedido.serie, 'MIA');
  assert.equal(elegido.body.albaran.lineasPrecargadas, 'MIA#57');
  // Solo la línea con algo pendiente (la del aceite ya está servida).
  assert.deepEqual(elegido.body.lineas.map((l) => [l.productId, l.cantidad, l.precio, l.precargada, l.pedidoLineIndex]), [['1721', 2, 6.4, true, 0]]);
  const meta = db.obtener(tables.albaranesProveedor, { PK: 'ALB#a1', SK: 'META' });
  assert.equal(meta.pedido.elegidoPor, '000080');

  const get = await api('GET', '/api/albaranes-proveedor/albaranes/a1', undefined, ENCARGADO);
  assert.equal(get.body.pedidoVinculado.serie, 'MIA');
  assert.equal(get.body.pedidoVinculado.numero, 57);
  assert.ok(Array.isArray(get.body.pedidoVinculado.lineas));

  const sin = await api('PUT', url, { version: get.body.albaran.actualizadoEn, modo: 'sin_pedido' });
  assert.equal(sin.status, 200);
  assert.equal(sin.body.albaran.estado, 'sin_pedido');
  assert.equal(sin.body.albaran.sinPedido, true);
  assert.equal(sin.body.albaran.pedido, null);
  assert.equal(sin.body.albaran.lineasPrecargadas, null);
  assert.deepEqual(sin.body.lineas, []);
  assert.equal(sin.body.pedidoVinculado, null);

  // Automático: el pedido del 28/11 es el único candidato (fecha del albarán 29/11) → propuesto.
  const auto = await api('PUT', url, { version: sin.body.albaran.actualizadoEn, modo: 'auto' });
  assert.equal(auto.status, 200);
  assert.equal(auto.body.albaran.sinPedido, false);
  assert.equal(auto.body.albaran.estado, 'para_revisar');
  assert.equal(auto.body.albaran.pedido.manual, false);
  assert.equal(auto.body.albaran.numCandidatos, 1);
  assert.equal(auto.body.albaran.candidatos[0].numero, 57);
});

test('recalcular: 409 fuera de los estados de vínculo; propone el pedido de la copia', async () => {
  montar();
  sembrarPedido(pedidoAgora());
  sembrarLote({
    albaranes: [
      { albaranId: 'a1', paginas: [pag(1)], mas: ALB_VINCULO },
      { albaranId: 'a2', paginas: [pag(2)], estado: 'creado_en_agora', mas: ALB_VINCULO },
    ],
  });
  assert.equal((await api('POST', '/api/albaranes-proveedor/albaranes/a2/vinculo/recalcular', {})).status, 409);
  const r = await api('POST', '/api/albaranes-proveedor/albaranes/a1/vinculo/recalcular', {});
  assert.equal(r.status, 200);
  assert.equal(r.body.albaran.pedido.serie, 'MIA');
  assert.equal(r.body.albaran.pedido.manual, false);
  assert.equal(r.body.pedidoVinculado.numero, 57);
});

test('buscador de Ágora: filtra por almacén y proveedor, marca enCopia; 400, 429 y 502', async () => {
  montar();
  const llamadas = buscador({
    [HOY]: [
      pedidoAgora({ fecha: HOY }),
      pedidoAgora({ numero: 60, fecha: HOY, supplierId: 500 }),
      pedidoAgora({ numero: 61, fecha: HOY, warehouseId: 202 }),
      pedidoAgora({ serie: 'AC', numero: 3, fecha: HOY }),
    ],
  }, { maxBusquedas: 2 });
  sembrarPedido(pedidoAgora({ fecha: HOY }));
  sembrarLote({ albaranes: [{ albaranId: 'a1', paginas: [pag(1)], mas: ALB_VINCULO }] });
  const url = (q) => `/api/albaranes-proveedor/albaranes/a1/pedidos-agora?${q}`;

  assert.equal((await api('GET', url('dia=2020-01-01'))).status, 400);
  assert.equal((await api('GET', url('dia=hoy'))).status, 400);

  const r = await api('GET', url(`dia=${HOY}`));
  assert.equal(r.status, 200);
  assert.equal(r.body.dia, HOY);
  assert.equal(r.body.filtradoPorProveedor, true);
  assert.deepEqual(r.body.pedidos.map((p) => [p.serie, p.numero, p.enCopia]), [['AC', 3, false], ['MIA', 57, true]]);
  assert.deepEqual(Object.keys(r.body.pedidos[0]).sort(), [
    'enCopia', 'fecha', 'importe', 'numLineas', 'numero', 'pendiente', 'serie', 'status', 'supplierId', 'supplierName', 'warehouseId',
  ]);

  const todos = await api('GET', url(`dia=${HOY}&todos=1`));
  assert.equal(todos.body.filtradoPorProveedor, false);
  assert.deepEqual(todos.body.pedidos.map((p) => p.numero), [3, 57, 60]);
  assert.deepEqual(llamadas, [HOY], 'el día cacheado no vuelve a Ágora');

  const ayer = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  const antes = new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10);
  assert.equal((await api('GET', url(`dia=${ayer}`))).status, 200);
  const limite = await api('GET', url(`dia=${antes}`));
  assert.equal(limite.status, 429);
  assert.equal(limite.body.error, 'Demasiadas búsquedas en Ágora; espera unos minutos');
  // El cacheado no cuenta para el límite.
  assert.equal((await api('GET', url(`dia=${HOY}`))).status, 200);

  buscador({ [antes]: () => { throw new Error('Ágora 503 con detalles internos'); } });
  const caido = await api('GET', url(`dia=${antes}`));
  assert.equal(caido.status, 502);
  assert.doesNotMatch(caido.body.error, /internos/);
});

test('vínculo manual desde el buscador: copia el pedido (copiadoPor busqueda); 429 al pasar el límite', async () => {
  montar();
  const ayer = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  const antes = new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10);
  buscador({ [ayer]: [pedidoAgora({ serie: 'AC', numero: 77, fecha: ayer })] }, { maxBusquedas: 1 });
  sembrarLote({
    albaranes: [
      { albaranId: 'a1', paginas: [pag(1)], mas: ALB_VINCULO },
      { albaranId: 'a2', paginas: [pag(2)], mas: ALB_VINCULO },
    ],
  });
  const r = await api('PUT', '/api/albaranes-proveedor/albaranes/a1/vinculo', {
    version: '2026-11-29T10:00:00.000Z', modo: 'pedido', serie: 'AC', numero: 77, dia: ayer,
  });
  assert.equal(r.status, 200);
  assert.equal(r.body.albaran.pedido.serie, 'AC');
  assert.equal(r.body.albaran.pedido.manual, true);
  assert.equal(r.body.pedidoVinculado.numero, 77);
  const copia = db.obtener(tables.pedidosProveedorAgora, { PK: 'PO#AC#77', SK: 'META' });
  assert.equal(copia.copiadoPor, 'busqueda');
  assert.equal(copia.gsi_proveedor, '412');

  const limite = await api('PUT', '/api/albaranes-proveedor/albaranes/a2/vinculo', {
    version: '2026-11-29T10:00:00.000Z', modo: 'pedido', serie: 'AC', numero: 78, dia: antes,
  });
  assert.equal(limite.status, 429);
  assert.equal(db.obtener(tables.albaranesProveedor, { PK: 'ALB#a2', SK: 'META' }).pedido, undefined);
});

test('vínculo manual desde el buscador: otro almacén u otro proveedor → 400 sin copiar nada', async () => {
  montar();
  const ayer = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  buscador({
    [ayer]: [
      pedidoAgora({ serie: 'AC', numero: 80, fecha: ayer, warehouseId: 202 }),
      pedidoAgora({ serie: 'AC', numero: 81, fecha: ayer, supplierId: 500 }),
    ],
  });
  sembrarLote({
    albaranes: [
      { albaranId: 'a1', paginas: [pag(1)], mas: ALB_VINCULO },
      { albaranId: 'a2', paginas: [pag(2)], mas: { ...ALB_VINCULO, supplierId: undefined } },
    ],
  });
  const url = (id) => `/api/albaranes-proveedor/albaranes/${id}/vinculo`;
  const v = '2026-11-29T10:00:00.000Z';
  const almacen = await api('PUT', url('a1'), { version: v, modo: 'pedido', serie: 'AC', numero: 80, dia: ayer });
  assert.equal(almacen.status, 400);
  assert.equal(almacen.body.error, 'El pedido es de otro almacén');
  const proveedor = await api('PUT', url('a1'), { version: v, modo: 'pedido', serie: 'AC', numero: 81, dia: ayer });
  assert.equal(proveedor.status, 400);
  assert.equal(proveedor.body.error, 'El pedido es de otro proveedor. Cambia antes el proveedor del albarán');
  const sinProveedor = await api('PUT', url('a2'), { version: v, modo: 'pedido', serie: 'AC', numero: 81, dia: ayer });
  assert.equal(sinProveedor.status, 400);
  assert.deepEqual(db.listar(tables.pedidosProveedorAgora), [], 'nada en la copia');
  assert.equal(db.operaciones.filter((o) => o.tabla === tables.pedidosProveedorAgora && /Write|Put|Delete/.test(o.tipo)).length, 0);
  assert.equal(db.obtener(tables.albaranesProveedor, { PK: 'ALB#a1', SK: 'META' }).actualizadoEn, v);
});

test('vínculo automático: si la propuesta falla tras borrar la elección, 200 con aviso', async () => {
  montar();
  sembrarPedido(pedidoAgora());
  sembrarLote({ albaranes: [{ albaranId: 'a1', paginas: [pag(1)], estado: 'sin_pedido', mas: { ...ALB_VINCULO, sinPedido: true } }] });
  db.interceptar('QueryCommand', tables.pedidosProveedorAgora, () => { throw new Error('Dynamo caído'); });
  const avisos = [];
  const original = console.warn;
  console.warn = (...a) => avisos.push(a.join(' '));
  let r;
  try {
    r = await api('PUT', '/api/albaranes-proveedor/albaranes/a1/vinculo', { version: '2026-11-29T10:00:00.000Z', modo: 'auto' });
  } finally {
    console.warn = original;
  }
  assert.equal(r.status, 200);
  assert.match(r.body.aviso, /próxima sincronización/);
  assert.equal(r.body.albaran.sinPedido, false);
  assert.ok(avisos.some((a) => /Falló la propuesta automática/.test(a) && /Dynamo caído/.test(a)));
});

// ─── Flujo completo ───

async function subirYProcesar() {
  const r = await api('POST', '/api/albaranes-proveedor/lotes', formulario('101', [
    { buf: pdf([PAGINA_SUR, PAGINA_NORTE]), nombre: 'dos-albaranes.pdf' },
  ]), ENCARGADO);
  assert.equal(r.status, 202);
  const resultado = await procesarLote(r.body.loteId);
  await esperarCola();
  return { loteId: r.body.loteId, resultado };
}

test('flujo completo: PDF con 2 albaranes → 2 albaranes para revisar con cabecera y líneas', async () => {
  montar();
  const { loteId, resultado } = await subirYProcesar();
  assert.deepEqual(resultado, { separados: 1, fallidos: 0 });

  const lote = await api('GET', `/api/albaranes-proveedor/lotes/${loteId}`, undefined, ENCARGADO);
  assert.equal(lote.status, 200);
  assert.equal(lote.body.lote.estado, 'separado');
  assert.equal(lote.body.lote.numAlbaranes, 2);
  assert.equal(lote.body.lote.editable, true);
  assert.equal(lote.body.lote.archivos[0].url, `https://s3.falso/albaranes/lotes/${loteId}/01.pdf`);
  assert.equal(lote.body.paginas.length, 2);
  assert.ok(lote.body.paginas.every((p) => p.miniaturaUrl && p.imagenUrl && p.ocr === false));
  assert.deepEqual(lote.body.paginas.map((p) => p.numero), ['4410', '9001']);

  const porNumero = Object.fromEntries(lote.body.albaranes.map((a) => [a.numeroProveedor, a]));
  assert.deepEqual(Object.keys(porNumero).sort(), ['4410', '9001']);
  const sur = porNumero['4410'];
  const norte = porNumero['9001'];
  // Con proveedor y sin pedidos en la copia, la propuesta tras la lectura los deja sin pedido.
  assert.equal(sur.estado, 'sin_pedido');
  assert.equal(sur.numCandidatos, 0);
  assert.equal(sur.pedido, null);
  assert.equal(sur.duplicado, null);
  assert.equal(sur.cifLeido, CIF_SUR);
  assert.equal(sur.supplierId, '412');
  assert.equal(sur.fechaProveedor, '2026-11-12');
  assert.equal(sur.iaUsada, true);
  assert.equal(norte.estado, 'sin_pedido');
  assert.equal(norte.cifLeido, CIF_NORTE);
  assert.equal(norte.supplierId, '500');
  assert.equal(norte.fechaProveedor, '2026-11-13');

  const detalle = await api('GET', `/api/albaranes-proveedor/albaranes/${sur.albaranId}`, undefined, ENCARGADO);
  assert.equal(detalle.status, 200);
  assert.equal(detalle.body.albaran.empresaId, '000007');
  assert.equal(detalle.body.albaran.numeroProveedorNorm, '4410');
  assert.deepEqual(detalle.body.lineas, [{
    indice: 0, descripcionLeida: 'Tomate triturado', cantidadLeida: 2, precioLeido: 6.4, importeLeido: 12.8, cantidad: 2, precio: 6.4,
    productId: null, productName: null, purchaseUnitId: null, purchaseUnitName: null, pedidoLineIndex: null, precargada: false, revisada: false,
    precioNetoLeido: null, ivaPctLeido: null, descuentoPctLeido: null, codigoProveedor: null, unidadLeida: null, lecturaErronea: false,
    ratioBase: null, cantidadBase: null, precioBase: null, descuentoPct: 0,
    pedidoCantidadBase: null, pedidoPrecioBase: null, pedidoUnidadNombre: null,
    diferencia: 'no_pedido', bloqueada: true, manual: false, decisionFalta: null,
    equivalenciaAplicada: false, pedirEquivalencia: false, motivoPropuesta: null,
    comparacion: { deltaCantidadBase: null, deltaPrecioPct: null, texto: 'Falta el producto' },
  }]);
  assert.ok(detalle.body.comparacion);
  assert.deepEqual(detalle.body.incidencias, []);
  assert.deepEqual(detalle.body.lote, { loteId, estado: 'separado' });
  assert.equal(detalle.body.paginas.length, 1);
  assert.equal(detalle.body.pedidoVinculado, null);
  assert.deepEqual(detalle.body.albaran.candidatos, []);
  assert.ok(detalle.body.albaran.vinculoCalculadoEn);
  assert.deepEqual(detalle.body.albaran.comprobacion.map((c) => c.clave), ['proveedor', 'numero', 'fecha', 'totales', 'duplicado']);

  const meta = db.obtener(tables.albaranesProveedor, { PK: `ALB#${sur.albaranId}`, SK: 'META' });
  assert.equal(meta.gsi_doc_proveedor, '412#4410');
  assert.equal(meta.leyendoDesde, undefined);
  assert.ok(meta.duplicadoComprobadoEn);
  const bandeja = await api('GET', '/api/albaranes-proveedor/albaranes?warehouseId=101&estado=sin_pedido', undefined, ENCARGADO);
  assert.equal(bandeja.body.albaranes.length, 2);
});

test('flujo completo sin IA: sin pedido con aviso ia_no_disponible y 0 líneas', async () => {
  montar({ ia: false });
  const { loteId } = await subirYProcesar();
  const lote = await api('GET', `/api/albaranes-proveedor/lotes/${loteId}`);
  assert.equal(lote.body.albaranes.length, 2);
  for (const a of lote.body.albaranes) {
    assert.equal(a.estado, 'sin_pedido');
    assert.equal(a.iaUsada, false);
    assert.ok(a.avisos.some((x) => x.tipo === 'ia_no_disponible'));
    const d = await api('GET', `/api/albaranes-proveedor/albaranes/${a.albaranId}`);
    assert.deepEqual(d.body.lineas, []);
  }
});

// ─── Revisión (checkpoint E) ───

const V = '2026-11-29T10:00:00.000Z';
const MENSAJE_REVISION = 'El albarán ha cambiado mientras lo editabas: recárgalo';

function sembrarTomate() {
  db.sembrar(tables.agoraProducts, {
    PK: 'GLOBAL', SK: '1721', Name: 'Tomate triturado',
    Formatos: [
      { id: '33', nombre: 'Lata 1 kg', ratio: 1 },
      { id: '34', nombre: 'Caja', ratio: 2 },
      { id: '99', nombre: 'Sin ratio' },
    ],
  });
}

test('revisión: 403 sin permiso y por almacén ajeno', async () => {
  montar();
  sembrarLote({ warehouseId: '000202', albaranes: [{ albaranId: 'a1', paginas: [pag(1)], mas: { supplierId: '412' } }] });
  sembrarLote({ loteId: 'lote-2', albaranes: [{ albaranId: 'b1', paginas: [pag(1)], mas: { supplierId: '412' } }] });
  const cuerpo = { version: V, fechaAlbaran: '2026-11-29', numeroProveedor: 'A-1', lineas: [] };
  for (const [usuario, id] of [[ENCARGADO, 'a1'], [CAMARERO, 'b1']]) {
    assert.equal((await api('PUT', `/api/albaranes-proveedor/albaranes/${id}/revision`, cuerpo, usuario)).status, 403);
    assert.equal((await api('POST', `/api/albaranes-proveedor/albaranes/${id}/incidencias`, { ...cuerpo, tipoIncidencia: 'otro', comentario: 'x' }, usuario)).status, 403);
    assert.equal((await api('PUT', `/api/albaranes-proveedor/albaranes/${id}/equivalencia`, { descripcion: 'TOMATE', productId: '1721', purchaseUnitId: '33' }, usuario)).status, 403);
  }
  assert.equal(db.obtener(tables.albaranesProveedor, { PK: 'ALB#a1', SK: 'META' }).actualizadoEn, V);
  assert.equal(db.listar(tables.equivalenciasProveedor).length, 0);
});

test('revisión: 409 por versión y por estado cerrado', async () => {
  montar();
  sembrarLote({
    albaranes: [
      { albaranId: 'a1', paginas: [pag(1)], mas: { supplierId: '412' } },
      { albaranId: 'a2', paginas: [pag(1)], estado: 'creado_en_agora', mas: { supplierId: '412' } },
      { albaranId: 'a3', paginas: [pag(1)], estado: 'error_lectura', mas: { supplierId: '412' } },
    ],
  });
  const cuerpo = { fechaAlbaran: '2026-11-29', numeroProveedor: 'A-1', lineas: [] };
  const vieja = await api('PUT', '/api/albaranes-proveedor/albaranes/a1/revision', { ...cuerpo, version: 'vieja' }, ENCARGADO);
  assert.equal(vieja.status, 409);
  assert.equal(vieja.body.error, MENSAJE_REVISION);
  const cerrado = await api('PUT', '/api/albaranes-proveedor/albaranes/a2/revision', { ...cuerpo, version: V }, ENCARGADO);
  assert.equal(cerrado.status, 409);
  assert.equal(cerrado.body.error, MENSAJE_REVISION);
  const lectura = await api('PUT', '/api/albaranes-proveedor/albaranes/a3/revision', { ...cuerpo, version: V }, ENCARGADO);
  assert.equal(lectura.status, 409);
  assert.equal(db.obtener(tables.albaranesProveedor, { PK: 'ALB#a1', SK: 'META' }).revisadoPor, undefined);
  assert.equal(db.obtener(tables.albaranesProveedor, { PK: 'ALB#a2', SK: 'META' }).estado, 'creado_en_agora');
});

test('PUT revisión: revisadoPor, duplicado, sin PRECIO#; el GET trae comparacion', async () => {
  montar();
  sembrarTomate();
  sembrarLote({
    albaranes: [
      { albaranId: 'a1', paginas: [pag(1)], mas: { supplierId: '412', proveedorNombre: 'SUR', fechaProveedor: '2026-11-20' } },
      {
        albaranId: 'dup', paginas: [pag(1)],
        mas: { supplierId: '412', numeroProveedor: 'A-1', numeroProveedorNorm: 'A1', gsi_doc_proveedor: '412#A1' },
      },
    ],
  });
  const guardado = await api('PUT', '/api/albaranes-proveedor/albaranes/a1/revision', {
    version: V,
    fechaAlbaran: '2026-11-29',
    numeroProveedor: 'A-1',
    lineas: [{ descripcionLeida: 'Tomate', productId: '1721', purchaseUnitId: '33', cantidad: 2, precio: 2.5 }],
    faltas: [],
  }, ENCARGADO);
  assert.equal(guardado.status, 200);
  assert.equal(guardado.body.albaran.revisadoPor, '000080');
  assert.equal(guardado.body.albaran.estado, 'listo_confirmar');
  assert.equal(guardado.body.comparacion.puedeListo, true);
  assert.equal(guardado.body.albaran.numeroProveedor, 'A-1');
  assert.equal(guardado.body.albaran.duplicado.en, 'igp');
  assert.equal(guardado.body.albaran.duplicado.albaranId, 'dup');
  assert.equal(guardado.body.lineas[0].manual, true);
  assert.equal(guardado.body.lineas[0].productName, 'Tomate triturado');
  assert.equal(guardado.body.lineas[0].ratioBase, 1);
  assert.ok(guardado.body.comparacion);
  assert.equal(db.obtener(tables.albaranesProveedor, { PK: 'ALB#a1', SK: 'META' }).revisadoPor, '000080');
  assert.equal(db.obtener(tables.albaranesProveedor, { PK: 'ALB#a1', SK: 'META' }).gsi_doc_proveedor, '412#A1');
  assert.equal(db.listar(tables.albaranesProveedor).some((it) => String(it.SK).startsWith('PRECIO#')), false);

  const get = await api('GET', '/api/albaranes-proveedor/albaranes/a1', undefined, ENCARGADO);
  assert.equal(get.status, 200);
  assert.deepEqual(Object.keys(get.body.comparacion).sort(), ['avisoFecha', 'avisoTotal', 'avisosPrecio', 'motivosNoListo', 'puedeListo']);
  assert.equal(get.body.albaran.faltas.length, 0);

  const quitado = await api('PUT', '/api/albaranes-proveedor/albaranes/a1/revision', {
    version: get.body.albaran.actualizadoEn,
    fechaAlbaran: '2026-11-29',
    numeroProveedor: '',
    lineas: [{ descripcionLeida: 'Tomate', productId: '1721', purchaseUnitId: '33', cantidad: 2, precio: 2.5 }],
  }, ENCARGADO);
  assert.equal(quitado.status, 200);
  assert.equal(quitado.body.albaran.numeroProveedor, null);
  assert.equal(quitado.body.albaran.duplicado, null);
  assert.equal(db.obtener(tables.albaranesProveedor, { PK: 'ALB#a1', SK: 'META' }).gsi_doc_proveedor, undefined);
  assert.equal(db.obtener(tables.albaranesProveedor, { PK: 'ALB#a1', SK: 'META' }).numeroProveedor, undefined);
});

test('guardado largo: un corte a mitad no cambia la versión y el reintento la termina', async () => {
  montar();
  sembrarTomate();
  sembrarLote({ albaranes: [{ albaranId: 'a1', paginas: [pag(1)], mas: { supplierId: '412' } }] });
  db.sembrar(tables.albaranesProveedor, { PK: 'ALB#a1', SK: 'LINEA#100', indice: 100, cantidad: 9, precio: 9 });
  db.sembrar(tables.albaranesProveedor, { PK: 'ALB#a1', SK: 'LINEA#101', indice: 101, cantidad: 9, precio: 9 });
  const lineas = Array.from({ length: 100 }, () => ({
    descripcionLeida: 'Tomate', productId: '1721', purchaseUnitId: '33', cantidad: 1, precio: 1,
  }));
  const cuerpo = { version: V, fechaAlbaran: '2026-11-29', numeroProveedor: 'B-9', lineas };
  const enviar = docClient.send.bind(docClient);
  let lotes = 0;
  docClient.send = async (cmd) => {
    if (cmd?.constructor?.name === 'BatchWriteCommand') {
      lotes += 1;
      if (lotes === 2) throw new Error('corte de prueba');
    }
    return enviar(cmd);
  };
  let primero;
  try {
    primero = await api('PUT', '/api/albaranes-proveedor/albaranes/a1/revision', cuerpo, ENCARGADO);
  } finally {
    docClient.send = enviar;
  }
  assert.equal(primero.status, 500);
  const meta = () => db.obtener(tables.albaranesProveedor, { PK: 'ALB#a1', SK: 'META' });
  assert.equal(meta().actualizadoEn, V);
  assert.equal(meta().estado, 'para_revisar');
  assert.equal(meta().numeroProveedor, undefined);
  assert.ok(meta().revisionMarca);
  assert.ok(db.obtener(tables.albaranesProveedor, { PK: 'ALB#a1', SK: 'LINEA#000' }));
  assert.equal(db.obtener(tables.albaranesProveedor, { PK: 'ALB#a1', SK: 'LINEA#025' }), null);
  assert.equal(db.obtener(tables.albaranesProveedor, { PK: 'ALB#a1', SK: 'LINEA#100' }).cantidad, 9);

  const ocupado = await api('PUT', '/api/albaranes-proveedor/albaranes/a1/revision', cuerpo, ENCARGADO);
  assert.equal(ocupado.status, 409);
  assert.equal(ocupado.body.error, 'Hay un guardado en curso');
  assert.equal(meta().actualizadoEn, V);
  assert.equal(db.obtener(tables.albaranesProveedor, { PK: 'ALB#a1', SK: 'LINEA#100' }).cantidad, 9);

  const segundo = await api('PUT', '/api/albaranes-proveedor/albaranes/a1/revision', { ...cuerpo, reintentar: true }, ENCARGADO);
  assert.equal(segundo.status, 200);
  assert.equal(segundo.body.lineas.length, 100);
  assert.notEqual(meta().actualizadoEn, V);
  assert.equal(meta().revisionMarca, undefined);
  assert.equal(meta().revisadoPor, '000080');
  assert.equal(meta().estado, 'listo_confirmar');
  assert.equal(db.obtener(tables.albaranesProveedor, { PK: 'ALB#a1', SK: 'LINEA#100' }), null);
  assert.equal(db.listar(tables.albaranesProveedor).filter((it) => it.PK === 'ALB#a1' && String(it.SK).startsWith('LINEA#')).length, 100);
});

test('guardado largo: más de 100 operaciones, sin revisionMarca y sin PRECIO#', async () => {
  montar();
  sembrarTomate();
  sembrarLote({ albaranes: [{ albaranId: 'a1', paginas: [pag(1)], mas: { supplierId: '412' } }] });
  const lineas = Array.from({ length: 100 }, () => ({
    descripcionLeida: 'Tomate', productId: '1721', purchaseUnitId: '33', cantidad: 1, precio: 1,
  }));
  const r = await api('PUT', '/api/albaranes-proveedor/albaranes/a1/revision', {
    version: V, fechaAlbaran: '2026-11-29', numeroProveedor: 'B-9', lineas,
  }, ENCARGADO);
  assert.equal(r.status, 200);
  assert.equal(r.body.lineas.length, 100);
  const items = db.listar(tables.albaranesProveedor).filter((it) => it.PK === 'ALB#a1');
  assert.equal(items.filter((it) => String(it.SK).startsWith('LINEA#')).length, 100);
  assert.equal(items.some((it) => String(it.SK).startsWith('PRECIO#')), false);
  assert.equal(items.find((it) => it.SK === 'META').revisionMarca, undefined);
  assert.equal(items.find((it) => it.SK === 'META').revisadoPor, '000080');
});

test('icono de aceptar: guarda y quita revisada; la bloqueada no se escribe y la equivalencia va por su ruta', async () => {
  montar();
  sembrarTomate();
  sembrarLote({ albaranes: [{ albaranId: 'a1', paginas: [pag(1)], mas: { supplierId: '412' } }] });
  const linea = () => db.listar(tables.albaranesProveedor).find((it) => it.PK === 'ALB#a1' && String(it.SK).startsWith('LINEA#'));
  const cuerpo = {
    fechaAlbaran: '2026-11-29',
    numeroProveedor: 'A-9',
    lineas: [{ descripcionLeida: 'Tomate', productId: '1721', purchaseUnitId: '33', cantidad: 2, precio: 2.5, revisada: true }],
  };
  const aceptar = await api('PUT', '/api/albaranes-proveedor/albaranes/a1/revision', { ...cuerpo, version: V }, ENCARGADO);
  assert.equal(aceptar.status, 200);
  assert.equal(linea().revisada, true);

  const eq = await api('PUT', '/api/albaranes-proveedor/albaranes/a1/equivalencia', {
    descripcion: 'Tomate', productId: '1721', purchaseUnitId: '33',
  }, ENCARGADO);
  assert.equal(eq.status, 200);
  assert.equal(db.listar(tables.equivalenciasProveedor).length, 1);

  const quitar = await api('PUT', '/api/albaranes-proveedor/albaranes/a1/revision', {
    version: aceptar.body.albaran.actualizadoEn,
    fechaAlbaran: '2026-11-29',
    numeroProveedor: 'A-9',
    lineas: [{ ...cuerpo.lineas[0], revisada: false }],
  }, ENCARGADO);
  assert.equal(quitar.status, 200);
  assert.equal(linea().revisada, undefined);

  const antes = linea().actualizadoEn;
  const bloqueada = await api('PUT', '/api/albaranes-proveedor/albaranes/a1/revision', {
    version: quitar.body.albaran.actualizadoEn,
    fechaAlbaran: '2026-11-29',
    numeroProveedor: 'A-9',
    lineas: [{ descripcionLeida: 'Tomate', cantidad: 2, precio: 2.5, revisada: true }],
  }, ENCARGADO);
  assert.equal(bloqueada.status, 400);
  assert.match(String(bloqueada.body.error), /producto/i);
  assert.equal(linea().revisada, undefined);
  assert.equal(linea().productId, '1721');
  assert.equal(linea().actualizadoEn, antes);
  assert.equal(db.listar(tables.equivalenciasProveedor).length, 1);
});

test('incidencia sin comentario 400; equivalencia sin ratio 400', async () => {
  montar();
  sembrarTomate();
  sembrarLote({ albaranes: [{ albaranId: 'a1', paginas: [pag(1)], mas: { supplierId: '412', fechaAlbaran: '2026-11-29' } }] });
  const sin = await api('POST', '/api/albaranes-proveedor/albaranes/a1/incidencias', {
    version: V, tipoIncidencia: 'otro', comentario: '   ',
  }, ENCARGADO);
  assert.equal(sin.status, 400);
  assert.equal(db.listar(tables.albaranesProveedor).some((it) => String(it.SK).startsWith('INC#')), false);

  const creada = await api('POST', '/api/albaranes-proveedor/albaranes/a1/incidencias', {
    version: V, tipoIncidencia: 'producto_defectuoso', comentario: 'Latas abolladas', lineaIndice: 0, productId: '1721',
  }, ENCARGADO);
  assert.equal(creada.status, 200);
  assert.equal(creada.body.incidencias.length, 1);
  assert.equal(creada.body.incidencias[0].estado, 'abierta');
  assert.equal(creada.body.incidencias[0].n, 1);
  assert.equal(creada.body.albaran.numIncidencias, 1);
  const inc = db.obtener(tables.albaranesProveedor, { PK: 'ALB#a1', SK: 'INC#001' });
  assert.equal(inc.gsi_proveedor, 'INC#412');
  assert.equal(inc.gsi_fecha, '2026-11-29#a1#001');
  assert.equal(db.listar(tables.albaranesProveedor).some((it) => String(it.SK).startsWith('PRECIO#')), false);

  const sinRatio = await api('PUT', '/api/albaranes-proveedor/albaranes/a1/equivalencia', {
    descripcion: 'Tomate triturado', productId: '1721', purchaseUnitId: '99',
  }, ENCARGADO);
  assert.equal(sinRatio.status, 400);
  assert.equal(db.listar(tables.equivalenciasProveedor).length, 0);

  const eq = await api('PUT', '/api/albaranes-proveedor/albaranes/a1/equivalencia', {
    descripcion: 'Tomate triturado', productId: '1721', purchaseUnitId: '33',
  }, ENCARGADO);
  assert.equal(eq.status, 200);
  assert.equal(eq.body.equivalencia.productName, 'Tomate triturado');
  assert.equal(eq.body.equivalencia.purchaseUnitName, 'Lata 1 kg');
  const guardada = db.listar(tables.equivalenciasProveedor)[0];
  assert.equal(guardada.creadoPor, '000080');
  assert.equal(guardada.PK.startsWith('SUPPLIER#'), true);
  assert.equal(String(guardada.SK).startsWith('DESC#'), true);

  const cambiada = await api('PUT', '/api/albaranes-proveedor/albaranes/a1/equivalencia', {
    descripcion: 'tomate, triturado', productId: '1721', purchaseUnitId: '34',
  }, ENCARGADO);
  assert.equal(cambiada.status, 200);
  assert.equal(cambiada.body.equivalencia.purchaseUnitId, '34');
  assert.equal(cambiada.body.equivalencia.descripcion, 'Tomate triturado');
  const tras = db.listar(tables.equivalenciasProveedor);
  assert.equal(tras.length, 1);
  assert.equal(tras[0].creadoEn, guardada.creadoEn);
  assert.equal(tras[0].usos, undefined);
});

// ─── Transversales ───

function clavesInternas(valor, ruta = '$', out = []) {
  if (Array.isArray(valor)) valor.forEach((v, i) => clavesInternas(v, `${ruta}[${i}]`, out));
  else if (valor && typeof valor === 'object') {
    for (const [k, v] of Object.entries(valor)) {
      if (k === 'PK' || k === 'SK' || k.startsWith('gsi_')) out.push(`${ruta}.${k}`);
      clavesInternas(v, `${ruta}.${k}`, out);
    }
  }
  return out;
}

test('ninguna respuesta incluye PK, SK ni gsi_*', () => {
  assert.ok(respuestas.length > 20);
  assert.deepEqual(respuestas.flatMap((r) => clavesInternas(r)), []);
});

test('ningún módulo nuevo de albaranes usa ScanCommand', () => {
  const dirLib = path.join(DIR, '..', 'lib', 'albaranes');
  const ficheros = [
    ...fs.readdirSync(dirLib).filter((f) => f.endsWith('.js')).map((f) => path.join(dirLib, f)),
    path.join(DIR, '..', 'routes', 'albaranesProveedor.js'),
  ];
  assert.ok(ficheros.length >= 10);
  for (const f of ficheros) {
    assert.doesNotMatch(fs.readFileSync(f, 'utf8'), /ScanCommand/, path.basename(f));
  }
});
