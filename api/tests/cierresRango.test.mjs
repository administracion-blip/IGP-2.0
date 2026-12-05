/**
 * GET /api/agora/closeouts exige un día (`businessDay`) o un rango (`desde` + `hasta`)
 * y nunca devuelve todo el histórico. El local no autorizado sigue bloqueado en
 * `alcanceAgoraLecturas.test.mjs` (ya con rango).
 */

import test, { after } from 'node:test';
import { strict as assert } from 'node:assert';
import http from 'node:http';
import express from 'express';
import 'express-async-errors';

process.env.AWS_REGION = process.env.AWS_REGION || 'eu-west-3';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'secreto-solo-para-las-pruebas-de-rango';
delete process.env.AGORA_BASE_URL;
process.env.AGORA_API_BASE_URL = 'http://agora.falso';
process.env.AGORA_API_TOKEN = 'token-de-prueba';

const { docClient, tables } = await import('../lib/db.js');
const { crearDynamoMemoria } = await import('./dynamoMemoria.mjs');
const { invalidarMaestroLocales } = await import('../lib/alcance.js');
const { default: agoraRouter } = await import('../routes/agora.js');
const { leerRangoCierres, MAX_DIAS_RANGO_CIERRES } = await import('../lib/agora/rangoCierres.js');

const cierre = (pk, sk) => ({ PK: pk, SK: sk, PosId: '1', PosName: 'Barra', InvoicePayments: [{ Amount: 10 }] });

// Páginas de 2 elementos para forzar LastEvaluatedKey en cada consulta.
const db = crearDynamoMemoria({ paginaTam: 2 });
db.crearTabla(tables.locales, { hashKey: 'id_Locales' }, [
  { id_Locales: '000001', nombre: 'Bar Uno', agoraCode: 'WP1' },
  { id_Locales: '000002', nombre: 'Bar Dos', agoraCode: 'WP2' },
]);
db.crearTabla(tables.salesCloseOuts, { hashKey: 'PK', rangeKey: 'SK' }, [
  cierre('WP1', '2026-09-30#1#1'),
  cierre('WP1', '2026-10-10#1#1'),
  cierre('WP1', '2026-10-11#1#1'),
  cierre('WP1', '2026-10-12#1#1'),
  cierre('WP1', '2026-10-12#2#1'),
  cierre('WP1', '2026-10-14#1#1'),
  cierre('WP1', '2026-11-01#1#1'),
  cierre('WP2', '2026-10-12#1#1'),
  cierre('WP2', '2026-10-14#1#1'),
  cierre('HUERFANO', '2026-10-12#1#1'),
]);
db.instalar(docClient);
invalidarMaestroLocales();

const app = express();
app.use(express.json());
app.use((req, _res, next) => {
  req.user = { sub: '000001', rol: 'Administrador' };
  next();
});
app.use('/api', agoraRouter);
const servidor = http.createServer(app);
await new Promise((listo) => servidor.listen(0, '127.0.0.1', listo));
const base = `http://127.0.0.1:${servidor.address().port}`;

after(() => {
  servidor?.closeAllConnections?.();
  servidor?.close();
});

async function get(ruta) {
  const res = await fetch(base + ruta);
  return { status: res.status, body: await res.json() };
}

const sks = (body, pk) => body.closeouts.filter((c) => c.PK === pk).map((c) => c.SK);

test('rango de varios días: incluye el primero y el último, deja fuera lo de fuera y pagina', async () => {
  const { status, body } = await get('/api/agora/closeouts?desde=2026-10-10&hasta=2026-10-14');
  assert.equal(status, 200);
  assert.deepEqual(sks(body, 'WP1'), [
    '2026-10-10#1#1',
    '2026-10-11#1#1',
    '2026-10-12#1#1',
    '2026-10-12#2#1',
    '2026-10-14#1#1',
  ]);
  assert.deepEqual(sks(body, 'WP2'), ['2026-10-12#1#1', '2026-10-14#1#1']);
  assert.equal(body.closeouts.some((c) => c.PK === 'HUERFANO'), false);
});

test('rango de un solo día y rango con workplaceId', async () => {
  const dia = await get('/api/agora/closeouts?desde=2026-10-12&hasta=2026-10-12');
  assert.equal(dia.status, 200);
  assert.equal(dia.body.closeouts.length, 3);
  const local = await get('/api/agora/closeouts?desde=2026-10-10&hasta=2026-10-31&workplaceId=WP2');
  assert.equal(local.status, 200);
  assert.deepEqual(local.body.closeouts.map((c) => c.PK), ['WP2', 'WP2']);
});

test('businessDay suelto sigue funcionando', async () => {
  const { status, body } = await get('/api/agora/closeouts?businessDay=2026-10-12');
  assert.equal(status, 200);
  assert.deepEqual(sks(body, 'WP1'), ['2026-10-12#1#1', '2026-10-12#2#1']);
  assert.deepEqual(sks(body, 'WP2'), ['2026-10-12#1#1']);
});

test('sin businessDay ni desde/hasta: 400, nunca todo el histórico', async () => {
  const r = await get('/api/agora/closeouts');
  assert.equal(r.status, 400);
  assert.equal(r.body.error, 'Indica un rango de fechas');
  assert.equal((await get('/api/agora/closeouts?workplaceId=WP1')).status, 400);
  assert.equal((await get('/api/agora/closeouts?businessDay=')).status, 400);
});

test('el rango no puede superar 366 días', async () => {
  assert.equal(MAX_DIAS_RANGO_CIERRES, 366);
  const justo = await get('/api/agora/closeouts?desde=2025-01-01&hasta=2026-01-02');
  assert.equal(justo.status, 200);
  const largo = await get('/api/agora/closeouts?desde=2025-01-01&hasta=2026-01-03');
  assert.equal(largo.status, 400);
  assert.equal(largo.body.error, 'El rango no puede superar un año');
});

test('fechas mal formadas, incompletas o contradictorias dan 400', async () => {
  const malas = [
    'businessDay=basura',
    'businessDay=2026-02-30',
    'desde=2026-10-10',
    'hasta=2026-10-10',
    'desde=2026-10-14&hasta=2026-10-10',
    'desde=2026-02-30&hasta=2026-03-01',
    'desde=10/10/2026&hasta=14/10/2026',
    "desde=2026-10-10'%20OR%20'1'='1&hasta=2026-10-14",
    'desde=2026-10-10&desde=2026-10-11&hasta=2026-10-14',
    'businessDay=2026-10-12&desde=2026-10-10&hasta=2026-10-14',
  ];
  for (const q of malas) {
    const r = await get(`/api/agora/closeouts?${q}`);
    assert.equal(r.status, 400, q);
    assert.equal(typeof r.body.error, 'string', q);
  }
});

test('las peticiones que construye el front las acepta el servidor', async () => {
  const { urlCierres, urlCierresDelDia } = await import('../../app/components/cajas/cierres-teoricos/modelo.ts');
  const unLocal = await get(urlCierres('2026-10-10', '2026-10-14', ['WP2']));
  assert.equal(unLocal.status, 200);
  assert.deepEqual(unLocal.body.closeouts.map((c) => c.PK), ['WP2', 'WP2']);
  const varios = await get(urlCierres('2026-10-10', '2026-10-14', ['WP1', 'WP2']));
  assert.equal(varios.status, 200);
  assert.equal(varios.body.closeouts.length, 7);
  const delDia = await get(urlCierresDelDia('2026-10-12', 'WP1'));
  assert.equal(delDia.status, 200);
  assert.deepEqual(delDia.body.closeouts.map((c) => c.SK), ['2026-10-12#1#1', '2026-10-12#2#1']);
});

test('leerRangoCierres: devuelve las claves de rango de Dynamo', () => {
  assert.deepEqual(leerRangoCierres({ businessDay: ' 2026-10-12 ' }), { skFrom: '2026-10-12', skTo: '2026-10-12\uffff' });
  assert.deepEqual(leerRangoCierres({ desde: '2026-10-01', hasta: '2026-10-31' }), {
    skFrom: '2026-10-01',
    skTo: '2026-10-31\uffff',
  });
  assert.ok(leerRangoCierres({}).error);
  assert.ok(leerRangoCierres({ desde: { a: 1 }, hasta: '2026-10-31' }).error);
});
