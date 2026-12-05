/**
 * Duplicados de albaranes (DynamoDB en memoria y compras de Ágora falsas).
 *
 * - `A-2026/01234` es el mismo nº que `A202601234`.
 * - El propio albarán no cuenta: ni en IGP ni su MIAAL ya sincronizado en Ágora.
 * - Un albarán `descartado` no cuenta.
 * - Ágora: los meses de la fecha del albarán ±2 y caché por mes.
 */

import test, { beforeEach } from 'node:test';
import { strict as assert } from 'node:assert';

process.env.AWS_REGION = process.env.AWS_REGION || 'eu-west-3';

const { docClient, tables } = await import('../lib/db.js');
const { crearDynamoMemoria } = await import('./dynamoMemoria.mjs');
const { GSI_DOC_PROVEEDOR } = await import('../lib/albaranes/keys.js');
const { invalidarConfigAlbaranes } = await import('../lib/albaranes/config.js');
const {
  comprobarDuplicado,
  duplicadoAgora,
  duplicadoIgp,
  fijarFuentesDuplicados,
} = await import('../lib/albaranes/duplicados.js');

const restaurar = [];
let db;

beforeEach(() => {
  while (restaurar.length) restaurar.pop()();
  db = crearDynamoMemoria({ paginaTam: 1 });
  db.crearTabla(tables.ajustes, { hashKey: 'PK', rangeKey: 'SK' });
  db.crearTabla(tables.albaranesProveedor, {
    hashKey: 'PK',
    rangeKey: 'SK',
    indices: { [GSI_DOC_PROVEEDOR]: { hashKey: 'gsi_doc_proveedor' } },
  });
  db.instalar(docClient);
  invalidarConfigAlbaranes();
});

function albaran(id, extra = {}) {
  return {
    PK: `ALB#${id}`, SK: 'META', albaranId: id, warehouseId: '000001', estado: 'para_revisar',
    supplierId: '412', numeroProveedor: 'A-2026/01234', fechaProveedor: '2026-11-27', fechaAlbaran: '2026-11-29',
    gsi_doc_proveedor: '412#A202601234', ...extra,
  };
}

/** Compras falsas: `porMes[YYYY-MM]` = líneas; registra los meses pedidos. */
function compras(porMes) {
  const llamadas = [];
  restaurar.push(fijarFuentesDuplicados({
    queryComprasPorMesFecha: async (desde, hasta, opts) => {
      llamadas.push({ desde, hasta, projection: opts?.projection });
      return porMes[desde.slice(0, 7)] || [];
    },
  }));
  return llamadas;
}

test('IGP: A-2026/01234 = A202601234; el propio y los descartados no cuentan', async () => {
  const propio = albaran('a1');
  db.sembrar(tables.albaranesProveedor, propio);
  db.sembrar(tables.albaranesProveedor, albaran('a0', { estado: 'descartado' }));
  assert.equal(await duplicadoIgp(propio), null);

  db.sembrar(tables.albaranesProveedor, albaran('a2', {
    numeroProveedor: 'A202601234', estado: 'creado_en_agora', agoraSerie: 'MIAAL', agoraNumero: 3,
  }));
  const d = await duplicadoIgp(propio, { ahora: '2026-11-29T10:00:00.000Z' });
  assert.deepEqual(d, {
    en: 'igp', referencia: 'A-2026/01234', albaranId: 'a2', estado: 'creado_en_agora',
    serie: 'MIAAL', numero: 3, fecha: '2026-11-27', warehouseId: '000001', comprobadoEn: '2026-11-29T10:00:00.000Z',
  });
  assert.equal(await duplicadoIgp({ ...propio, supplierId: undefined }), null);
  assert.equal(db.operaciones.filter((o) => o.tipo === 'ScanCommand').length, 0);
});

test('Ágora: meses ±2 con la proyección mínima; mismo proveedor o mismo CIF y nº normalizado', async () => {
  const llamadas = compras({
    '2026-09': [{ SupplierId: 999, SupplierCif: 'b-18123455', SupplierDocumentNumber: 'a 2026 01234', AlbaranSerie: 'AC', AlbaranNumero: 6250, AlbaranFecha: '2026-09-20', WarehouseId: 1 }],
    '2026-11': [{ SupplierId: 7, SupplierCif: 'X', SupplierDocumentNumber: 'A202601234', AlbaranSerie: 'AP', AlbaranNumero: 1 }],
  });
  const meta = albaran('a1', { cifLeido: 'B18123455' });
  const d = await duplicadoAgora(meta, { serie: 'MIAAL', cif: 'B18123455', ahora: 'T' });
  assert.deepEqual(llamadas.map((l) => [l.desde, l.hasta]), [
    ['2026-09-01', '2026-09-30'], ['2026-10-01', '2026-10-31'], ['2026-11-01', '2026-11-30'],
    ['2026-12-01', '2026-12-31'], ['2027-01-01', '2027-01-31'],
  ]);
  assert.equal(llamadas[0].projection, 'SupplierId, SupplierCif, SupplierDocumentNumber, AlbaranSerie, AlbaranNumero, AlbaranFecha, WarehouseId');
  assert.deepEqual(d, {
    en: 'agora', referencia: 'a 2026 01234', albaranId: null, estado: null, serie: 'AC', numero: 6250,
    fecha: '2026-09-20', warehouseId: '000001', comprobadoEn: 'T',
  });

  // Sin CIF solo cuenta el mismo SupplierId: el 7 es otro proveedor.
  assert.equal(await duplicadoAgora({ ...meta, cifLeido: undefined }, { serie: 'MIAAL' }), null);
});

test('Ágora: su propio MIAAL ya sincronizado no cuenta; caché por mes', async () => {
  const llamadas = compras({
    '2026-11': [{ SupplierId: 412, SupplierDocumentNumber: 'A-2026/01234', AlbaranSerie: 'MIAAL', AlbaranNumero: 3 }],
  });
  const meta = albaran('a1', { agoraSerie: 'MIAAL', agoraNumero: 3 });
  assert.equal(await duplicadoAgora(meta, { serie: 'MIAAL' }), null);
  assert.equal(llamadas.length, 5);
  // Otro albarán del mismo proveedor y nº, aún sin enviar: sí es duplicado, y sin volver a consultar.
  const otro = await duplicadoAgora(albaran('a9'), { serie: 'MIAAL' });
  assert.equal(otro.serie, 'MIAAL');
  assert.equal(otro.numero, 3);
  assert.equal(llamadas.length, 5);
  // Un mes nuevo sí se consulta.
  await duplicadoAgora(albaran('a9', { fechaProveedor: '2027-02-10' }), { serie: 'MIAAL' });
  assert.deepEqual(llamadas.slice(5).map((l) => l.desde.slice(0, 7)), ['2027-02', '2027-03', '2027-04']);
});

test('comprobarDuplicado: primero IGP; si Ágora falla conserva el de Ágora anterior', async () => {
  compras({
    '2026-11': [{ SupplierId: 412, SupplierDocumentNumber: 'A202601234', AlbaranSerie: 'AC', AlbaranNumero: 9 }],
  });
  const meta = albaran('a1');
  db.sembrar(tables.albaranesProveedor, meta);
  const agora = await comprobarDuplicado(meta);
  assert.equal(agora.en, 'agora');
  db.sembrar(tables.albaranesProveedor, albaran('a2'));
  assert.equal((await comprobarDuplicado(meta)).en, 'igp');

  db.sembrar(tables.albaranesProveedor, albaran('a2', { estado: 'descartado' }));
  restaurar.push(fijarFuentesDuplicados({ queryComprasPorMesFecha: async () => { throw new Error('caído'); } }));
  const avisos = [];
  const original = console.warn;
  console.warn = (...a) => avisos.push(a.join(' '));
  try {
    assert.deepEqual(await comprobarDuplicado({ ...meta, duplicado: agora }), agora);
    assert.equal(await comprobarDuplicado({ ...meta, duplicado: { en: 'igp', albaranId: 'a2' } }), null);
  } finally {
    console.warn = original;
  }
  assert.ok(avisos.some((a) => /No se pudo comprobar en Ágora/.test(a)));
});
