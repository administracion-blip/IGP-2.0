/**
 * Al editar una línea se guardan los totales en la cabecera, con el lineas_rev
 * con el que se calcularon. El listado los usa si ese rev sigue coincidiendo
 * y, si no, vuelve a sumar las líneas.
 */

import test, { after } from 'node:test';
import { strict as assert } from 'node:assert';
import http from 'node:http';
import express from 'express';
import 'express-async-errors';

process.env.AWS_REGION = process.env.AWS_REGION || 'eu-west-3';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'secreto-solo-para-las-pruebas-de-totales-cabecera';

const { docClient, tables } = await import('../lib/db.js');
const { crearDynamoMemoria } = await import('./dynamoMemoria.mjs');
const { invalidarMaestroLocales } = await import('../lib/alcance.js');
const { aplicarClavesGsi, clavesPedido } = await import('../lib/clavesIndice.js');
const { default: pedidosRouter } = await import('../routes/pedidos.js');

const anio = new Date().toISOString().slice(0, 4);
const pedidoId = 'PED-TOTALES';

function pedido(campos) {
  const item = { Notas: '', ...campos };
  aplicarClavesGsi(item, clavesPedido(item));
  return item;
}

const db = crearDynamoMemoria();
db.crearTabla(tables.locales, { hashKey: 'id_Locales' }, [
  { id_Locales: '000020', nombre: 'Bar Sur', empresa: 'Sur SL' },
]);
db.crearTabla(tables.pedidos, {
  hashKey: 'Id',
  indices: {
    'Estado-Fecha-index': { hashKey: 'gsi_estado', rangeKey: 'gsi_fecha' },
    'Local-Fecha-index': { hashKey: 'gsi_local', rangeKey: 'gsi_fecha' },
  },
}, [
  pedido({ Id: pedidoId, LocalId: '000020', Estado: 'Borrador', Fecha: `${anio}-06-10` }),
]);
db.crearTabla(tables.pedidosLineas, { hashKey: 'PedidoId', rangeKey: 'LineaIndex' });
db.instalar(docClient);
invalidarMaestroLocales();

const lecturasLineas = [];
const enviar = docClient.send.bind(docClient);
docClient.send = (cmd) => {
  if (cmd?.constructor?.name === 'QueryCommand' && cmd.input?.TableName === tables.pedidosLineas) {
    lecturasLineas.push(cmd.input.ConsistentRead === true);
  }
  return enviar(cmd);
};

const app = express();
app.use(express.json());
app.use((req, _res, next) => {
  req.user = { sub: '000001', rol: 'Administrador', email: 'admin@test' };
  next();
});
app.use('/api', pedidosRouter);
const servidor = http.createServer(app);
await new Promise((listo) => servidor.listen(0, '127.0.0.1', listo));
const base = `http://127.0.0.1:${servidor.address().port}`;

after(() => {
  servidor?.closeAllConnections?.();
  servidor?.close();
});

function cabecera() {
  return db.obtener(tables.pedidos, { Id: pedidoId });
}

function consultasLineasDesde(marca) {
  return db.operaciones.slice(marca).filter(
    (op) => op.tipo === 'QueryCommand' && op.tabla === tables.pedidosLineas,
  ).length;
}

async function pedir(metodo, ruta, body) {
  const res = await fetch(base + ruta, {
    method: metodo,
    headers: body == null ? undefined : { 'Content-Type': 'application/json' },
    body: body == null ? undefined : JSON.stringify(body),
  });
  const texto = await res.text();
  return { status: res.status, body: texto ? JSON.parse(texto) : {} };
}

test('guardar, usar y descartar los totales de la cabecera', async () => {
  const alta = await pedir('POST', `/api/pedidos/${pedidoId}/lineas`, {
    ProductoNombre: 'Cola',
    Cantidad: 2,
    PrecioUnitario: 10,
  });
  assert.equal(alta.status, 200, JSON.stringify(alta.body));
  assert.deepEqual(lecturasLineas, [false, true]);
  assert.equal(alta.body.ok, true);
  assert.equal(Object.hasOwn(alta.body, 'LineasSuma'), false);
  const totalEscrito = alta.body.linea.TotalLinea;
  let item = cabecera();
  assert.equal(item.LineasSuma, totalEscrito);
  assert.equal(item.LineasNum, 1);
  assert.equal(item.LineasNumPreparadas, 0);
  assert.equal(item.LineasTotalesRev, item.lineas_rev);
  const indice = alta.body.linea.LineaIndex;

  const cambio = await pedir('PUT', `/api/pedidos/${pedidoId}/lineas`, {
    LineaIndex: indice,
    Cantidad: 4,
  });
  assert.equal(cambio.status, 200, JSON.stringify(cambio.body));
  assert.equal(cambio.body.linea.TotalLinea, totalEscrito * 2);
  item = cabecera();
  assert.equal(item.LineasSuma, cambio.body.linea.TotalLinea);
  assert.equal(item.LineasNum, 1);
  assert.equal(item.LineasNumPreparadas, 0);
  assert.equal(item.LineasTotalesRev, item.lineas_rev);

  const preparada = await pedir('PUT', `/api/pedidos/${pedidoId}/lineas`, {
    LineaIndex: indice,
    Preparada: true,
  });
  assert.equal(preparada.status, 200, JSON.stringify(preparada.body));
  item = cabecera();
  assert.equal(item.LineasSuma, cambio.body.linea.TotalLinea);
  assert.equal(item.LineasNum, 1);
  assert.equal(item.LineasNumPreparadas, 1);
  assert.equal(item.LineasTotalesRev, item.lineas_rev);
  const revCoincidente = item.lineas_rev;

  const marca = db.operaciones.length;
  const listado = await pedir('GET', '/api/pedidos');
  assert.equal(listado.status, 200);
  const fila = listado.body.pedidos.find((p) => p.Id === pedidoId);
  assert.equal(fila.TotalAlbaran, item.LineasSuma);
  assert.equal(fila.LineasTotal, 1);
  assert.equal(fila.LineasPreparadas, 1);
  assert.equal(consultasLineasDesde(marca), 0);

  const linea = db.obtener(tables.pedidosLineas, { PedidoId: pedidoId, LineaIndex: indice });
  db.sembrar(tables.pedidosLineas, { ...linea, TotalLinea: 999 });
  const conCache = await pedir('GET', '/api/pedidos');
  const cacheada = conCache.body.pedidos.find((p) => p.Id === pedidoId);
  assert.equal(cacheada.TotalAlbaran, item.LineasSuma);

  const cab = cabecera();
  db.sembrar(tables.pedidos, { ...cab, lineas_rev: revCoincidente + 1 });
  const marcaViva = db.operaciones.length;
  const vivo = await pedir('GET', '/api/pedidos');
  const recalculada = vivo.body.pedidos.find((p) => p.Id === pedidoId);
  assert.equal(recalculada.TotalAlbaran, 999);
  assert.equal(recalculada.LineasTotal, 1);
  assert.equal(recalculada.LineasPreparadas, 1);
  assert.ok(consultasLineasDesde(marcaViva) >= 1);

  const baja = await pedir('DELETE', `/api/pedidos/${pedidoId}/lineas`, { LineaIndex: indice });
  assert.equal(baja.status, 200, JSON.stringify(baja.body));
  assert.deepEqual(baja.body, { ok: true });
  item = cabecera();
  assert.equal(item.LineasSuma, 0);
  assert.equal(item.LineasNum, 0);
  assert.equal(item.LineasNumPreparadas, 0);
  assert.equal(item.LineasTotalesRev, item.lineas_rev);
});
