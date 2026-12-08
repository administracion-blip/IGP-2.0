/**
 * Descarte y recuperación de albaranes de proveedor.
 * DynamoDB en memoria. No borra registros ni llama a Ágora.
 */

import test, { after, beforeEach } from 'node:test';
import { strict as assert } from 'node:assert';
import http from 'node:http';
import express from 'express';
import { GetCommand } from '@aws-sdk/lib-dynamodb';

process.env.AWS_REGION = process.env.AWS_REGION || 'eu-west-3';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'secreto-solo-para-las-pruebas-de-albaranes';

const { docClient, tables } = await import('../lib/db.js');
const { crearDynamoMemoria } = await import('./dynamoMemoria.mjs');
const { invalidarContextoAcceso } = await import('../lib/tasks/acceso.js');
const { invalidarMaestroLocales } = await import('../lib/alcance.js');
const { invalidarConfigAlbaranes } = await import('../lib/albaranes/config.js');
const { GSI_ALMACEN_CREADO, GSI_DOC_PROVEEDOR, clavesAlbaranMeta } = await import('../lib/albaranes/keys.js');
const { progresoDe } = await import('../lib/albaranes/store.js');
const { ESTADOS_REINTENTO, ESTADOS_VINCULO, esLecturaAtascada } = await import('../lib/albaranes/syncPedidos.js');
const { descartarAlbaranes } = await import('../lib/albaranes/descartar.js');
const { duplicadoIgp } = await import('../lib/albaranes/duplicados.js');
const { default: albaranesRouter } = await import('../routes/albaranesProveedor.js');

const ADMIN = { sub: '000001', email: 'admin@grupo.test', rol: 'Administrador' };
const ENCARGADO = { sub: '000080', email: 'centro@grupo.test', rol: 'SuperUser' };
const CAMARERO = { sub: '000090', email: 'camarero@grupo.test', rol: 'Camarero' };
const V = '2026-12-03T10:00:00.000Z';

let db = null;
let usuarioActual = ADMIN;
let servidor = null;
let base = '';

function montar() {
  db = crearDynamoMemoria();
  db.crearTabla(tables.ajustes, { hashKey: 'PK', rangeKey: 'SK' });
  db.crearTabla(tables.rolesPermisos, { hashKey: 'PK', rangeKey: 'SK' });
  db.crearTabla(tables.usuarios, { hashKey: 'id_usuario' });
  db.crearTabla(tables.locales, { hashKey: 'id_Locales' });
  db.crearTabla(tables.almacenes, { hashKey: 'Id' });
  db.crearTabla(tables.albaranesProveedor, {
    hashKey: 'PK',
    rangeKey: 'SK',
    indices: {
      [GSI_ALMACEN_CREADO]: { hashKey: 'gsi_almacen', rangeKey: 'gsi_creado_en' },
      [GSI_DOC_PROVEEDOR]: { hashKey: 'gsi_doc_proveedor' },
    },
  });
  db.instalar(docClient);
  for (const p of ['ver', 'subir']) {
    db.sembrar(tables.rolesPermisos, { PK: 'ROL#SuperUser', SK: `PERMISO#albaranes.${p}` });
  }
  db.sembrar(tables.rolesPermisos, { PK: 'ROL#Camarero', SK: 'PERMISO#albaranes.ver' });
  db.sembrar(tables.almacenes, { Id: '101', Nombre: 'Almacen Centro' });
  db.sembrar(tables.almacenes, { Id: '202', Nombre: 'Almacen Sur' });
  db.sembrar(tables.locales, { id_Locales: '000010', nombre: 'Bar Centro', 'almacen origen': 'Almacen Centro' });
  db.sembrar(tables.locales, { id_Locales: '000020', nombre: 'Bar Sur', 'almacen origen': 'Almacen Sur' });
  db.sembrar(tables.usuarios, { id_usuario: '000001', Email: ADMIN.email, Rol: 'Administrador', Nombre: 'Admin' });
  db.sembrar(tables.usuarios, { id_usuario: '000080', Email: ENCARGADO.email, Rol: 'SuperUser', Nombre: 'Encargada', Local: ['Bar Centro'] });
  db.sembrar(tables.usuarios, { id_usuario: '000090', Email: CAMARERO.email, Rol: 'Camarero', Local: ['Bar Centro'] });
  invalidarContextoAcceso();
  invalidarMaestroLocales();
  invalidarConfigAlbaranes();
}

beforeEach(() => {
  montar();
});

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
  const res = await fetch(base + ruta, {
    method: metodo,
    headers: { 'Content-Type': 'application/json' },
    ...(cuerpo !== undefined && { body: JSON.stringify(cuerpo) }),
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

function sembrarAlbaran({
  albaranId = 'a1',
  warehouseId = '000101',
  estado = 'para_revisar',
  loteId = 'lote-1',
  numero = 'A-1',
  mas = {},
} = {}) {
  const claves = clavesAlbaranMeta({
    warehouseId,
    creadoEn: V,
    supplierId: '412',
    numeroProveedor: numero,
    estado,
  });
  db.sembrar(tables.albaranesProveedor, {
    PK: `ALB#${albaranId}`,
    SK: 'META',
    tipo: 'ALBARAN',
    albaranId,
    loteId,
    warehouseId,
    estado,
    creadoEn: V,
    actualizadoEn: V,
    supplierId: '412',
    numeroProveedor: numero,
    ...claves.set,
    ...mas,
  });
}

function sembrarLote(ids, warehouseId = '000101') {
  db.sembrar(tables.albaranesProveedor, {
    PK: 'LOTE#lote-1',
    SK: 'META',
    tipo: 'LOTE',
    loteId: 'lote-1',
    warehouseId,
    estado: 'separado',
    creadoEn: V,
    actualizadoEn: V,
    separacion: ids.map((albaranId) => ({ albaranId, paginas: [] })),
    numAlbaranes: ids.length,
    numLeidos: ids.length,
    numError: 0,
  });
}

async function meta(id) {
  const r = await docClient.send(new GetCommand({
    TableName: tables.albaranesProveedor,
    Key: { PK: `ALB#${id}`, SK: 'META' },
  }));
  return r.Item;
}

const MOTIVO = { motivo: 'escaneo_erroneo' };

test('descartar quita el duplicado y guarda el estado anterior; recuperar lo devuelve', async () => {
  sembrarAlbaran();
  const r = await api('POST', '/api/albaranes-proveedor/albaranes/a1/descartar', MOTIVO);
  assert.equal(r.status, 200);
  assert.equal(r.body.albaran.estado, 'descartado');
  assert.equal(r.body.albaran.descarte.motivo, 'escaneo_erroneo');
  assert.equal(r.body.albaran.descarte.estadoAnterior, 'para_revisar');
  assert.equal(r.body.albaran.descarte.usuario, '000001');
  const guardado = await meta('a1');
  assert.equal(guardado.gsi_doc_proveedor, undefined);
  assert.equal(await duplicadoIgp(guardado), null);

  const vuelve = await api('POST', '/api/albaranes-proveedor/albaranes/a1/recuperar', {});
  assert.equal(vuelve.status, 200);
  assert.equal(vuelve.body.albaran.estado, 'para_revisar');
  assert.equal(vuelve.body.albaran.descarte, null);
  assert.ok((await meta('a1')).gsi_doc_proveedor);
});

test('un enviando o uno ya en Ágora no se descarta', async () => {
  sembrarAlbaran({ estado: 'enviando' });
  const envio = await api('POST', '/api/albaranes-proveedor/albaranes/a1/descartar', MOTIVO);
  assert.equal(envio.status, 409);
  assert.equal((await meta('a1')).estado, 'enviando');

  sembrarAlbaran({ albaranId: 'a2', estado: 'creado_en_agora', numero: 'A-2' });
  const agora = await api('POST', '/api/albaranes-proveedor/albaranes/a2/descartar', MOTIVO);
  assert.equal(agora.status, 409);
  assert.equal((await meta('a2')).estado, 'creado_en_agora');
});

test('sin permiso de subida o de otro almacén no se descarta', async () => {
  sembrarAlbaran();
  const ver = await api('POST', '/api/albaranes-proveedor/albaranes/a1/descartar', MOTIVO, CAMARERO);
  assert.equal(ver.status, 403);
  assert.equal((await meta('a1')).estado, 'para_revisar');

  sembrarAlbaran({ albaranId: 'sur', warehouseId: '000202', numero: 'S-1' });
  const ajeno = await api('POST', '/api/albaranes-proveedor/albaranes/sur/descartar', MOTIVO, ENCARGADO);
  assert.equal(ajeno.status, 403);
  assert.equal((await meta('sur')).estado, 'para_revisar');
});

test('otro exige comentario', async () => {
  sembrarAlbaran();
  const r = await api('POST', '/api/albaranes-proveedor/albaranes/a1/descartar', { motivo: 'otro' });
  assert.equal(r.status, 400);
  assert.equal((await meta('a1')).estado, 'para_revisar');
  const ok = await api('POST', '/api/albaranes-proveedor/albaranes/a1/descartar', { motivo: 'otro', comentario: 'Página en blanco' });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.albaran.descarte.comentario, 'Página en blanco');
});

test('recuperar sin estado anterior vuelve a para revisar y avisa de un duplicado sin bloquear', async () => {
  sembrarAlbaran({ estado: 'descartado', numero: 'A-1', mas: { descarteMotivo: 'duplicado' } });
  sembrarAlbaran({ albaranId: 'vivo', numero: 'A-1' });
  const r = await api('POST', '/api/albaranes-proveedor/albaranes/a1/recuperar', {});
  assert.equal(r.status, 200);
  assert.equal(r.body.albaran.estado, 'para_revisar');
  assert.match(r.body.aviso, /duplicado/i);
  assert.equal(r.body.albaran.duplicado.albaranId, 'vivo');
  assert.equal((await meta('vivo')).estado, 'para_revisar');
});

test('un lote con uno en envío no descarta ninguno; si todos se pueden, se saltan los ya descartados', async () => {
  sembrarLote(['a1', 'a2']);
  sembrarAlbaran({ albaranId: 'a1', estado: 'para_revisar' });
  sembrarAlbaran({ albaranId: 'a2', estado: 'enviando', numero: 'A-2' });
  const bloqueado = await api('POST', '/api/albaranes-proveedor/lotes/lote-1/descartar', MOTIVO);
  assert.equal(bloqueado.status, 409);
  assert.equal((await meta('a1')).estado, 'para_revisar');
  assert.equal((await meta('a2')).estado, 'enviando');

  sembrarAlbaran({ albaranId: 'a2', estado: 'descartado', numero: 'A-2', mas: { descarteMotivo: 'duplicado', estadoAnterior: 'error_lectura' } });
  const ok = await api('POST', '/api/albaranes-proveedor/lotes/lote-1/descartar', { motivo: 'no_es_albaran' });
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.body.descartados, ['a1']);
  assert.equal((await meta('a1')).estado, 'descartado');
  assert.equal((await meta('a2')).descarteMotivo, 'duplicado');
});

test('la selección no descarta nada si uno no se puede; una carrera deja hechos los que sí cambiaron', async () => {
  sembrarAlbaran({ albaranId: 'a1' });
  sembrarAlbaran({ albaranId: 'a2', estado: 'creado_en_agora', numero: 'A-2' });
  const bloqueado = await api('POST', '/api/albaranes-proveedor/descartar', { ids: ['a1', 'a2'], ...MOTIVO });
  assert.equal(bloqueado.status, 409);
  assert.equal((await meta('a1')).estado, 'para_revisar');

  sembrarAlbaran({ albaranId: 'b1', numero: 'B-1' });
  sembrarAlbaran({ albaranId: 'b2', estado: 'enviando', numero: 'B-2' });
  const viejo = { ...(await meta('b2')), estado: 'para_revisar' };
  const primero = await meta('b1');
  await assert.rejects(
    () => descartarAlbaranes([primero, viejo], MOTIVO),
    (err) => err.status === 409 && /b2/.test(err.message),
  );
  assert.equal((await meta('b1')).estado, 'descartado');
  assert.equal((await meta('b2')).estado, 'enviando');
});

test('un descartado no entra en el progreso, ni en el vínculo, ni se reintenta', () => {
  const p = progresoDe([
    { estado: 'para_revisar' },
    { estado: 'descartado' },
    { estado: 'error_lectura' },
  ]);
  assert.deepEqual(p, { total: 2, leidos: 1, error: 1, enCurso: 0 });
  assert.equal(ESTADOS_VINCULO.includes('descartado'), false);
  assert.equal(ESTADOS_REINTENTO.includes('descartado'), false);
  assert.equal(esLecturaAtascada({ estado: 'descartado', motivoError: 'corte' }, Date.now(), { manual: true }), false);
});
