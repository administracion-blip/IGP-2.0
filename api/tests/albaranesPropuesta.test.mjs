/**
 * Propuesta de vínculo albarán ↔ pedido (DynamoDB en memoria, Ágora falso).
 *
 * - Propone el pedido único; sin candidatos → sin_pedido; sin proveedor no
 *   cambia el estado.
 * - Un META de la copia no vigente no es candidato (y el vinculado avisa).
 * - Precarga lo pendiente sin IA y sin líneas, y la cambia si cambia el pedido.
 * - La sync no pisa una elección manual, `sinPedido` ni `revisadoPor`, ni toca
 *   enviando / creado_en_agora / descartado.
 * - Una transición que pierde no escribe nada.
 */

import test, { beforeEach } from 'node:test';
import { strict as assert } from 'node:assert';

process.env.AWS_REGION = process.env.AWS_REGION || 'eu-west-3';

const { docClient, tables } = await import('../lib/db.js');
const { crearDynamoMemoria } = await import('./dynamoMemoria.mjs');
const { invalidarConfigAlbaranes } = await import('../lib/albaranes/config.js');
const { GSI_ALMACEN_CREADO, GSI_DOC_PROVEEDOR, GSI_PROVEEDOR_FECHA } = await import('../lib/albaranes/keys.js');
const { itemsPedido } = await import('../lib/albaranes/syncPedidos.js');
const { PK_ESTADO_SYNC, SK_ESTADO_SYNC } = await import('../lib/albaranes/pedidosCopia.js');
const { fijarFuentesDuplicados } = await import('../lib/albaranes/duplicados.js');
const { proponerVinculo, rehacerPropuestas } = await import('../lib/albaranes/propuesta.js');

const SYNC_EN = '2026-11-29T08:00:00.000Z';
const VERSION = '2026-11-29T10:00:00.000Z';
const restaurar = [];
let db;

beforeEach(() => {
  while (restaurar.length) restaurar.pop()();
  db = crearDynamoMemoria({ paginaTam: 2 });
  db.crearTabla(tables.ajustes, { hashKey: 'PK', rangeKey: 'SK' });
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
  invalidarConfigAlbaranes();
  restaurar.push(fijarFuentesDuplicados({ queryComprasPorMesFecha: async () => [] }));
});

function pedido({ serie = 'MIA', numero = 57, fecha = '2026-11-28', supplierId = 412, warehouseId = 1, sincronizadoEn = SYNC_EN, lineas } = {}) {
  const r = itemsPedido({
    Serie: serie, Number: numero, Date: fecha, Status: 'Confirmed',
    Supplier: { Id: supplierId, FiscalName: 'SUR' }, Warehouse: { Id: warehouseId },
    Lines: lineas ?? [
      { Index: 0, ProductId: 1721, ProductName: 'Tomate triturado', OrderedQuantity: 2, DeliveredQuantity: 0, Price: 6.4 },
      { Index: 1, ProductId: 1800, ProductName: 'Aceite', OrderedQuantity: 3, DeliveredQuantity: 1, Price: 25 },
    ],
  }, fecha, sincronizadoEn);
  for (const it of [{ ...r.meta, copiadoPor: 'sync' }, ...r.lineas]) db.sembrar(tables.pedidosProveedorAgora, it);
}

function albaran(id, extra = {}) {
  const meta = {
    PK: `ALB#${id}`, SK: 'META', tipo: 'ALBARAN', albaranId: id, loteId: 'l1', warehouseId: '000001',
    estado: 'para_revisar', supplierId: '412', fechaAlbaran: '2026-11-29', iaUsada: false,
    creadoEn: '2026-11-29T09:00:00.000Z', actualizadoEn: VERSION,
    gsi_almacen: '000001', gsi_creado_en: '2026-11-29T09:00:00.000Z', ...extra,
  };
  db.sembrar(tables.albaranesProveedor, meta);
  return meta;
}

const leer = (id) => db.obtener(tables.albaranesProveedor, { PK: `ALB#${id}`, SK: 'META' });
const lineas = (id) => db.listar(tables.albaranesProveedor).filter((it) => it.PK === `ALB#${id}` && it.SK.startsWith('LINEA#'));
const escriturasAlbaranes = () => db.operaciones.filter((o) => o.tabla === tables.albaranesProveedor
  && /^(Put|Update|Delete|BatchWrite|TransactWrite)Command$/.test(o.tipo)).length;

test('lectura con pedido único: para revisar con el pedido propuesto y lo pendiente precargado', async () => {
  pedido();
  albaran('a1');
  const r = await proponerVinculo('a1', { origen: 'lectura' });
  assert.deepEqual(r, { ok: true, cambiado: true, estado: 'para_revisar' });
  const m = leer('a1');
  assert.equal(m.estado, 'para_revisar');
  assert.deepEqual(
    { serie: m.pedido.serie, numero: m.pedido.numero, manual: m.pedido.manual, supplierId: m.pedido.supplierId },
    { serie: 'MIA', numero: 57, manual: false, supplierId: '412' },
  );
  assert.ok(m.pedido.elegidoEn);
  assert.equal(m.numCandidatos, 1);
  assert.equal(m.candidatos[0].numero, 57);
  assert.ok(m.vinculoCalculadoEn);
  assert.ok(m.duplicadoComprobadoEn);
  assert.equal(m.duplicado, undefined);
  assert.equal(m.lineasPrecargadas, 'MIA#57');
  assert.deepEqual(lineas('a1').map((l) => [l.productId, l.cantidad, l.precio, l.precargada, l.pedidoLineIndex]), [
    ['1721', 2, 6.4, true, 0],
    ['1800', 2, 25, true, 1],
  ]);
  assert.equal(db.operaciones.filter((o) => o.tipo === 'ScanCommand').length, 0);
});

test('sin candidatos → sin_pedido; sin proveedor el estado no cambia', async () => {
  pedido({ supplierId: 500 });
  albaran('a1');
  assert.equal((await proponerVinculo('a1')).estado, 'sin_pedido');
  assert.equal(leer('a1').numCandidatos, 0);
  assert.equal(leer('a1').pedido, undefined);

  albaran('a2', { supplierId: undefined });
  const r = await proponerVinculo('a2');
  assert.equal(r.ok, true);
  assert.equal(leer('a2').estado, 'para_revisar');
  assert.deepEqual(leer('a2').candidatos, []);
});

test('un META no vigente (sincronizado antes de la última sync del rango) no es candidato y el vinculado avisa', async () => {
  db.sembrar(tables.ajustes, {
    PK: PK_ESTADO_SYNC, SK: SK_ESTADO_SYNC, sincronizadoEn: SYNC_EN, desde: '2026-11-09', hasta: '2026-11-29', ejecucion: 'e',
  });
  pedido({ sincronizadoEn: '2026-11-28T08:00:00.000Z' });
  albaran('a1');
  assert.equal((await proponerVinculo('a1')).estado, 'sin_pedido');

  albaran('a2', { pedido: { serie: 'MIA', numero: 57, manual: true, supplierId: '412' } });
  await proponerVinculo('a2');
  const m = leer('a2');
  assert.equal(m.pedido.numero, 57, 'la elección manual se mantiene');
  assert.deepEqual(m.avisos.map((a) => a.tipo), ['pedido_no_visto']);
  assert.equal(m.numAvisos, 1);
});

test('cambia de pedido: sustituye las precargadas del anterior; con IA o líneas manuales no precarga', async () => {
  pedido();
  albaran('a1', { pedido: { serie: 'MIA', numero: 50, manual: false, supplierId: '412' }, lineasPrecargadas: 'MIA#50' });
  db.sembrar(tables.albaranesProveedor, { PK: 'ALB#a1', SK: 'LINEA#000', indice: 0, productId: '9', cantidad: 1, precio: 1, precargada: true });
  const r = await proponerVinculo('a1');
  assert.equal(r.cambiado, true);
  assert.equal(leer('a1').pedido.numero, 57);
  assert.equal(leer('a1').lineasPrecargadas, 'MIA#57');
  assert.deepEqual(lineas('a1').map((l) => l.productId), ['1721', '1800']);

  albaran('a2', { iaUsada: true });
  db.sembrar(tables.albaranesProveedor, { PK: 'ALB#a2', SK: 'LINEA#000', indice: 0, descripcionLeida: 'Tomate triturado', cantidad: 2, precio: 6.4 });
  await proponerVinculo('a2');
  assert.equal(leer('a2').pedido.numero, 57);
  assert.equal(leer('a2').lineasPrecargadas, undefined);
  assert.deepEqual(lineas('a2').map((l) => l.descripcionLeida), ['Tomate triturado']);

  albaran('a3', { pedido: { serie: 'MIA', numero: 50, manual: false }, lineasPrecargadas: 'MIA#50' });
  db.sembrar(tables.albaranesProveedor, { PK: 'ALB#a3', SK: 'LINEA#000', indice: 0, productId: '9', cantidad: 5, precargada: true, manual: true });
  await proponerVinculo('a3');
  assert.equal(leer('a3').lineasPrecargadas, undefined);
  assert.deepEqual(lineas('a3').map((l) => [l.productId, l.cantidad]), [['9', 5]], 'la tocada a mano se queda');
});

test('la sync no pisa la elección del usuario ni toca estados fuera del vínculo', async () => {
  pedido();
  pedido({ numero: 58, fecha: '2026-11-01' });
  const manual = albaran('m1', { estado: 'con_diferencias', pedido: { serie: 'MIA', numero: 58, manual: true, supplierId: '412', elegidoPor: '000080' } });
  const sin = albaran('s1', { estado: 'sin_pedido', sinPedido: true });
  const revisado = albaran('r1', { revisadoPor: '000080' });
  const n = await rehacerPropuestas([manual, sin, revisado]);
  assert.equal(n, 0);
  assert.equal(leer('m1').pedido.numero, 58);
  assert.equal(leer('m1').pedido.elegidoPor, '000080');
  assert.equal(leer('m1').estado, 'con_diferencias');
  assert.equal(leer('s1').estado, 'sin_pedido');
  assert.equal(leer('s1').pedido, undefined);
  assert.equal(leer('r1').pedido, undefined);
  assert.equal(leer('r1').estado, 'para_revisar');
  // Los candidatos sí se recalculan.
  assert.ok(leer('s1').numCandidatos >= 1);

  const antes = escriturasAlbaranes();
  const fuera = ['enviando', 'creado_en_agora', 'descartado'].map((estado, i) => albaran(`x${i}`, { estado }));
  assert.equal(await rehacerPropuestas(fuera), 0);
  assert.equal(escriturasAlbaranes(), antes);
  for (const [i, estado] of ['enviando', 'creado_en_agora', 'descartado'].entries()) {
    assert.deepEqual(leer(`x${i}`), fuera[i], estado);
  }
});

test('listo_confirmar solo recibe duplicado y avisos', async () => {
  pedido();
  albaran('a1', { estado: 'listo_confirmar', pedido: { serie: 'MIA', numero: 99, manual: false, supplierId: '412' } });
  await proponerVinculo('a1');
  const m = leer('a1');
  assert.equal(m.estado, 'listo_confirmar');
  assert.equal(m.pedido.numero, 99);
  assert.equal(m.candidatos, undefined);
  assert.deepEqual(m.avisos.map((a) => a.tipo), ['pedido_no_visto']);
});

test('si otro se adelanta, la propuesta pierde y no escribe nada', async () => {
  pedido();
  albaran('a1', { iaUsada: true });
  const intruso = { ...leer('a1'), actualizadoEn: '2026-11-29T11:00:00.000Z', supplierId: '500' };
  db.interceptar('UpdateCommand', tables.albaranesProveedor, () => db.sembrar(tables.albaranesProveedor, intruso));
  const r = await proponerVinculo('a1');
  assert.equal(r.ok, false);
  assert.deepEqual(leer('a1'), intruso);

  // Con precarga: pierde al tomar la marca y no deja líneas.
  albaran('a2');
  const intruso2 = { ...leer('a2'), actualizadoEn: '2026-11-29T11:00:00.000Z' };
  db.interceptar('UpdateCommand', tables.albaranesProveedor, () => db.sembrar(tables.albaranesProveedor, intruso2));
  assert.equal((await proponerVinculo('a2')).ok, false);
  assert.deepEqual(leer('a2'), intruso2);
  assert.deepEqual(lineas('a2'), []);
});
