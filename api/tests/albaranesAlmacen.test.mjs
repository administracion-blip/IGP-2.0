/**
 * Cambio de almacén de un albarán escaneado.
 * DynamoDB en memoria. No toca Ágora ni el lote.
 */

import test, { after, beforeEach } from 'node:test';
import { strict as assert } from 'node:assert';
import http from 'node:http';
import express from 'express';

process.env.AWS_REGION = process.env.AWS_REGION || 'eu-west-3';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'secreto-solo-para-las-pruebas-de-albaranes';

const { docClient, tables } = await import('../lib/db.js');
const { crearDynamoMemoria } = await import('./dynamoMemoria.mjs');
const { invalidarContextoAcceso } = await import('../lib/tasks/acceso.js');
const { invalidarMaestroLocales } = await import('../lib/alcance.js');
const { invalidarConfigAlbaranes } = await import('../lib/albaranes/config.js');
const { GSI_ALMACEN_CREADO, GSI_DOC_PROVEEDOR, clavesAlbaranMeta } = await import('../lib/albaranes/keys.js');
const { getAlbaran, listarBandeja } = await import('../lib/albaranes/store.js');
const { cambiarAlmacenAlbaranes } = await import('../lib/albaranes/cambiarAlmacen.js');
const { default: albaranesRouter } = await import('../routes/albaranesProveedor.js');

const ADMIN = { sub: '000001', email: 'admin@grupo.test', rol: 'Administrador' };
const ENCARGADO = { sub: '000080', email: 'centro@grupo.test', rol: 'SuperUser' };
const V = '2026-12-08T10:00:00.000Z';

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
  db.crearTabla(tables.pedidosProveedorAgora, { hashKey: 'PK', rangeKey: 'SK' });
  db.crearTabla(tables.equivalenciasProveedor, { hashKey: 'PK', rangeKey: 'SK' });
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
  db.sembrar(tables.almacenes, { Id: '101', Nombre: 'Almacen Centro' });
  db.sembrar(tables.almacenes, { Id: '202', Nombre: 'Almacen Sur' });
  db.sembrar(tables.locales, { id_Locales: '000010', nombre: 'Bar Centro', 'almacen origen': 'Almacen Centro' });
  db.sembrar(tables.locales, { id_Locales: '000020', nombre: 'Bar Sur', 'almacen origen': 'Almacen Sur' });
  db.sembrar(tables.usuarios, { id_usuario: '000001', Email: ADMIN.email, Rol: 'Administrador', Nombre: 'Admin' });
  db.sembrar(tables.usuarios, { id_usuario: '000080', Email: ENCARGADO.email, Rol: 'SuperUser', Nombre: 'Encargada', Local: ['Bar Centro'] });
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
    loteId: 'lote-1',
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

function sembrarLote() {
  db.sembrar(tables.albaranesProveedor, {
    PK: 'LOTE#lote-1',
    SK: 'META',
    tipo: 'LOTE',
    loteId: 'lote-1',
    warehouseId: '000101',
    estado: 'separado',
    creadoEn: V,
    actualizadoEn: V,
  });
}

function sembrarPedido(warehouseId, numero = 10) {
  db.sembrar(tables.pedidosProveedorAgora, {
    PK: `PO#PC#${numero}`,
    SK: 'META',
    serie: 'PC',
    numero,
    warehouseId,
    supplierId: '412',
    status: 'Confirmed',
  });
}

function idsDe(pagina) {
  return (pagina.albaranes || []).map((a) => a.albaranId).sort();
}

test('el albarán pasa a la bandeja nueva y sale de la vieja', async () => {
  sembrarLote();
  sembrarAlbaran();
  db.sembrar(tables.albaranesProveedor, {
    PK: 'ALB#a1', SK: 'LINEA#000', indice: 0, cantidad: 2, cantidadLeida: 3, precio: 1, descripcionLeida: 'TOMATE',
  });
  db.sembrar(tables.albaranesProveedor, {
    PK: 'ALB#a1', SK: 'INC#001', warehouseId: '000101', tipoIncidencia: 'otro', comentario: 'falta', estado: 'abierta',
  });
  const r = await api('POST', '/api/albaranes-proveedor/albaranes/a1/almacen', { warehouseId: '202' });
  assert.equal(r.status, 200);
  assert.equal(r.body.albaran.warehouseId, '000202');
  assert.equal(r.body.albaran.cambiosAlmacen.length, 1);
  assert.equal(r.body.albaran.cambiosAlmacen[0].desde, '000101');
  assert.equal(r.body.albaran.cambiosAlmacen[0].hacia, '000202');
  assert.equal(r.body.albaran.cambiosAlmacen[0].usuario, '000001');
  assert.deepEqual(idsDe(await listarBandeja({ warehouseId: '000202' })), ['a1']);
  assert.deepEqual(idsDe(await listarBandeja({ warehouseId: '000101' })), []);
  const linea = db.obtener(tables.albaranesProveedor, { PK: 'ALB#a1', SK: 'LINEA#000' });
  assert.equal(linea.cantidad, 2);
  assert.equal(linea.cantidadLeida, 3);
  assert.equal(db.obtener(tables.albaranesProveedor, { PK: 'ALB#a1', SK: 'INC#001' }).warehouseId, '000202');
  assert.equal(db.obtener(tables.albaranesProveedor, { PK: 'LOTE#lote-1', SK: 'META' }).warehouseId, '000101');
  assert.equal((await getAlbaran('a1')).gsi_doc_proveedor, '412#A1');
});

test('enviando, creado en Ágora y descartado no se mueven', async () => {
  for (const estado of ['enviando', 'creado_en_agora', 'descartado']) {
    montar();
    sembrarAlbaran({ estado });
    const r = await api('POST', '/api/albaranes-proveedor/albaranes/a1/almacen', { warehouseId: '202' });
    assert.equal(r.status, 409, estado);
    assert.match(String(r.body.error), /No se ha movido ninguno/);
    assert.equal((await getAlbaran('a1')).warehouseId, '000101');
  }
});

test('sin permiso en el destino o en el origen no se mueve', async () => {
  sembrarAlbaran();
  const destino = await api('POST', '/api/albaranes-proveedor/albaranes/a1/almacen', { warehouseId: '202' }, ENCARGADO);
  assert.equal(destino.status, 403);
  assert.equal((await getAlbaran('a1')).warehouseId, '000101');

  montar();
  sembrarAlbaran({ warehouseId: '000202' });
  const origen = await api('POST', '/api/albaranes-proveedor/albaranes/a1/almacen', { warehouseId: '101' }, ENCARGADO);
  assert.equal(origen.status, 403);
  assert.equal((await getAlbaran('a1')).warehouseId, '000202');
});

test('el pedido de otro almacén se suelta y el del mismo se queda', async () => {
  sembrarPedido('000202', 10);
  sembrarPedido('000101', 11);
  sembrarAlbaran({
    mas: { pedido: { serie: 'PC', numero: 10, supplierId: '412' } },
  });
  sembrarAlbaran({
    albaranId: 'a2',
    numero: 'A-2',
    mas: { pedido: { serie: 'PC', numero: 11, supplierId: '412' } },
  });
  const previo = await api('POST', '/api/albaranes-proveedor/almacen', {
    ids: ['a1', 'a2'], warehouseId: '202', comprobar: true,
  });
  assert.equal(previo.status, 200);
  assert.deepEqual(previo.body.soltaran.map((s) => s.albaranId), ['a2']);

  const r = await api('POST', '/api/albaranes-proveedor/almacen', { ids: ['a1', 'a2'], warehouseId: '202' });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.soltados, ['a2']);
  assert.equal((await getAlbaran('a1')).pedido.numero, 10);
  assert.equal((await getAlbaran('a2')).pedido, undefined);
  assert.equal((await getAlbaran('a1')).warehouseId, '000202');
  assert.equal((await getAlbaran('a2')).warehouseId, '000202');
});

test('si uno de la selección no se puede mover, no se mueve ninguno', async () => {
  sembrarAlbaran({ albaranId: 'a1', numero: 'A-1' });
  sembrarAlbaran({ albaranId: 'a2', numero: 'A-2', estado: 'enviando' });
  const r = await api('POST', '/api/albaranes-proveedor/almacen', { ids: ['a1', 'a2'], warehouseId: '202' });
  assert.equal(r.status, 409);
  assert.match(String(r.body.error), /A-2/);
  assert.equal((await getAlbaran('a1')).warehouseId, '000101');
  assert.equal((await getAlbaran('a2')).warehouseId, '000101');
});

test('si uno cambia a mitad, se deshacen los ya movidos', async () => {
  sembrarAlbaran({ albaranId: 'a1', numero: 'A-1' });
  sembrarAlbaran({ albaranId: 'a2', numero: 'A-2' });
  const primero = await getAlbaran('a1');
  const segundo = await getAlbaran('a2');
  db.sembrar(tables.albaranesProveedor, { ...segundo, actualizadoEn: 'otra-version' });
  await assert.rejects(
    () => cambiarAlmacenAlbaranes([primero, segundo], { warehouseId: '000202', usuarioId: '000001' }),
    (err) => err.status === 409 && /no se ha movido ninguno/i.test(err.message),
  );
  assert.equal((await getAlbaran('a1')).warehouseId, '000101');
  assert.equal((await getAlbaran('a2')).warehouseId, '000101');
  assert.equal((await getAlbaran('a1')).cambiosAlmacen, undefined);
});
