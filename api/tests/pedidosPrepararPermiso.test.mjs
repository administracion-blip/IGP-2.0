/**
 * Quién puede dejar un pedido en Completado.
 *
 * El alta solo acepta Borrador. Marcar líneas y pasar a Completado exigen
 * pedidos.preparar, además del alcance del local. Un rechazo no escribe nada.
 */

import test, { after } from 'node:test';
import { strict as assert } from 'node:assert';
import http from 'node:http';
import express from 'express';

process.env.JWT_SECRET = process.env.JWT_SECRET || 'secreto-solo-para-las-pruebas-de-preparar';

const {
  montarEscenario,
  tables,
  empresa,
  local,
  almacen,
  pedido,
  lineaPedido,
  EMPRESA_NORTE,
  EMPRESA_SUR,
} = await import('./escenarioFacturacion.mjs');
const { default: pedidosRouter } = await import('../routes/pedidos.js');
const { olvidarAlmacenGeneralCacheado } = await import('../lib/pedidos/almacenGeneral.js');
const { invalidarContextoAcceso } = await import('../lib/tasks/acceso.js');
const { invalidarMaestroLocales } = await import('../lib/alcance.js');
const { invalidarPermisosRol } = await import('../lib/permisos/cachePermisos.js');

const ADMIN = { email: 'jefe@grupo.test', rol: 'Administrador' };
const LOCAL = { sub: '000042', email: 'local@grupo.test', rol: 'Encargado' };
const PREPARADOR = { sub: '000043', email: 'prepara@grupo.test', rol: 'Preparador' };
const AJENO = { sub: '000044', email: 'ajeno@grupo.test', rol: 'Preparador' };

let usuarioActual = ADMIN;
let servidor = null;
let base = '';

async function api(metodo, ruta, cuerpo, usuario = ADMIN) {
  usuarioActual = usuario;
  if (!servidor) {
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      req.user = usuarioActual;
      next();
    });
    app.use('/api', pedidosRouter);
    servidor = http.createServer(app);
    await new Promise((listo) => servidor.listen(0, '127.0.0.1', listo));
    base = `http://127.0.0.1:${servidor.address().port}`;
  }
  const res = await fetch(base + ruta, {
    method: metodo,
    headers: { 'Content-Type': 'application/json' },
    ...(cuerpo !== undefined && { body: JSON.stringify(cuerpo) }),
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

after(() => {
  servidor?.closeAllConnections?.();
  servidor?.close();
});

function escenario() {
  olvidarAlmacenGeneralCacheado();
  const db = montarEscenario();
  db.crearTabla(tables.rolesPermisos, { hashKey: 'PK', rangeKey: 'SK' });
  db.crearTabla(tables.usuarios, { hashKey: 'id_usuario' });
  db.sembrar(tables.almacenes, almacen('ALM-GEN', 'ALMACEN GENERAL'));
  db.sembrar(tables.almacenes, almacen('ALM-NORTE', 'Almacen Norte'));
  db.sembrar(tables.locales, local('000010', 'Bar Norte', EMPRESA_NORTE, ['Almacen Norte']));
  db.sembrar(tables.locales, local('000020', 'Bar Sur', EMPRESA_SUR));
  db.sembrar(tables.empresas, empresa(EMPRESA_NORTE, 'Norte'));
  db.sembrar(tables.empresas, empresa(EMPRESA_SUR, 'Sur'));
  db.sembrar(tables.usuarios, { id_usuario: LOCAL.sub, Email: LOCAL.email, Rol: LOCAL.rol, Local: ['Bar Norte'] });
  db.sembrar(tables.usuarios, { id_usuario: PREPARADOR.sub, Email: PREPARADOR.email, Rol: PREPARADOR.rol, Local: ['Bar Norte'] });
  db.sembrar(tables.usuarios, { id_usuario: AJENO.sub, Email: AJENO.email, Rol: AJENO.rol, Local: ['Bar Sur'] });
  db.sembrar(tables.rolesPermisos, { PK: 'ROL#Preparador', SK: 'PERMISO#pedidos.preparar' });
  invalidarContextoAcceso();
  invalidarMaestroLocales();
  invalidarPermisosRol();
  return db;
}

const alta = { Fecha: '2026-06-10', LocalId: '000010', AlmacenOrigenId: 'ALM-GEN' };

test('el alta en Borrador se guarda y otro estado se rechaza sin crear el pedido', async () => {
  const db = escenario();
  const ok = await api('POST', '/api/pedidos', { ...alta, Estado: 'Borrador' }, LOCAL);
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.pedido.Estado, 'Borrador');

  const antes = db.listar(tables.pedidos).length;
  for (const Estado of ['Completado', 'Enviado', 'Pendiente']) {
    const r = await api('POST', '/api/pedidos', { ...alta, Estado }, ADMIN);
    assert.equal(r.status, 400, Estado);
    assert.match(r.body.error, /Borrador/);
  }
  assert.equal(db.listar(tables.pedidos).length, antes);
});

test('pasar a Completado exige pedidos.preparar y no escribe si falta', async () => {
  const db = escenario();
  db.sembrar(tables.pedidos, pedido('PED-1', { Estado: 'Borrador', CompletadoEn: undefined, LocalId: '000010' }));

  const no = await api('PUT', '/api/pedidos', { Id: 'PED-1', Estado: 'Completado' }, LOCAL);
  assert.equal(no.status, 403);
  assert.equal(db.obtener(tables.pedidos, { Id: 'PED-1' }).Estado, 'Borrador');
  assert.equal(db.obtener(tables.pedidos, { Id: 'PED-1' }).CompletadoEn, undefined);

  const ajeno = await api('PUT', '/api/pedidos', { Id: 'PED-1', Estado: 'Completado' }, AJENO);
  assert.equal(ajeno.status, 403);
  assert.equal(db.obtener(tables.pedidos, { Id: 'PED-1' }).Estado, 'Borrador');

  const si = await api('PUT', '/api/pedidos', { Id: 'PED-1', Estado: 'Completado' }, PREPARADOR);
  assert.equal(si.status, 200, JSON.stringify(si.body));
  assert.equal(db.obtener(tables.pedidos, { Id: 'PED-1' }).Estado, 'Completado');
});

test('preparar la última línea completa el pedido; sin permiso no se toca la línea', async () => {
  const db = escenario();
  db.sembrar(tables.pedidos, pedido('PED-1', { Estado: 'Enviado', CompletadoEn: undefined, LocalId: '000010' }));
  db.sembrar(tables.pedidosLineas, lineaPedido('PED-1', '0', { Preparada: false }));
  db.sembrar(tables.pedidosLineas, lineaPedido('PED-1', '1', { Preparada: false }));

  const no = await api('PUT', '/api/pedidos/PED-1/lineas', { LineaIndex: '0', Preparada: true }, LOCAL);
  assert.equal(no.status, 403);
  assert.equal(db.obtener(tables.pedidosLineas, { PedidoId: 'PED-1', LineaIndex: '0' }).Preparada, false);
  assert.equal(db.obtener(tables.pedidos, { Id: 'PED-1' }).Estado, 'Enviado');

  const ajeno = await api('PUT', '/api/pedidos/PED-1/lineas', { LineaIndex: '0', Preparada: true }, AJENO);
  assert.equal(ajeno.status, 403);
  assert.equal(db.obtener(tables.pedidosLineas, { PedidoId: 'PED-1', LineaIndex: '0' }).Preparada, false);

  const primera = await api('PUT', '/api/pedidos/PED-1/lineas', { LineaIndex: '0', Preparada: true }, PREPARADOR);
  assert.equal(primera.status, 200, JSON.stringify(primera.body));
  assert.equal(db.obtener(tables.pedidos, { Id: 'PED-1' }).Estado, 'Pendiente');

  const ultima = await api('PUT', '/api/pedidos/PED-1/lineas', { LineaIndex: '1', Preparada: true }, PREPARADOR);
  assert.equal(ultima.status, 200, JSON.stringify(ultima.body));
  assert.equal(ultima.body.estadoPedido, 'Completado');
  assert.equal(db.obtener(tables.pedidos, { Id: 'PED-1' }).Estado, 'Completado');

  const desmarca = await api('PUT', '/api/pedidos/PED-1/lineas', { LineaIndex: '1', Preparada: false }, LOCAL);
  assert.equal(desmarca.status, 403);
  assert.equal(db.obtener(tables.pedidosLineas, { PedidoId: 'PED-1', LineaIndex: '1' }).Preparada, true);
  assert.equal(db.obtener(tables.pedidos, { Id: 'PED-1' }).Estado, 'Completado');
});
