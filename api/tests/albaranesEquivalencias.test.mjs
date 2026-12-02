/**
 * Equivalencias por código de proveedor y por descripción.
 */

import test from 'node:test';
import { strict as assert } from 'node:assert';

process.env.AWS_REGION = process.env.AWS_REGION || 'eu-west-3';

const { docClient, tables } = await import('../lib/db.js');
const { crearDynamoMemoria } = await import('./dynamoMemoria.mjs');
const { guardarEquivalencia } = await import('../lib/albaranes/equivalencias.js');

const db = crearDynamoMemoria();
db.crearTabla(tables.agoraProducts, { hashKey: 'PK', rangeKey: 'SK' });
db.crearTabla(tables.equivalenciasProveedor, { hashKey: 'PK', rangeKey: 'SK' });
db.instalar(docClient);
db.sembrar(tables.agoraProducts, {
  PK: 'GLOBAL',
  SK: '1721',
  Name: 'Burratina',
  Formatos: [
    { id: 'ud', nombre: 'UDS', ratio: 1 },
    { id: 'caja', nombre: 'Caja 8', ratio: 8 },
  ],
});

test('con código escribe COD# y DESC#, y recordar sobrescribe las dos', async () => {
  const primera = await guardarEquivalencia({
    supplierId: '412',
    descripcion: 'Burratina 125g x8',
    codigo: '1001340',
    productId: '1721',
    purchaseUnitId: 'caja',
    usuarioId: '000080',
  });
  assert.equal(primera.purchaseUnitId, 'caja');
  assert.equal(primera.codigoProveedor, '1001340');
  const items = db.listar(tables.equivalenciasProveedor);
  assert.equal(items.length, 2);
  const cod = items.find((i) => i.SK === 'COD#1001340');
  const desc = items.find((i) => String(i.SK).startsWith('DESC#'));
  assert.equal(cod.purchaseUnitId, 'caja');
  assert.equal(cod.codigoProveedor, '1001340');
  assert.equal(desc.descripcion, 'Burratina 125g x8');
  assert.equal(desc.purchaseUnitId, 'caja');

  const segunda = await guardarEquivalencia({
    supplierId: '412',
    descripcion: 'Burratina 125g x8',
    codigo: '1001340',
    productId: '1721',
    purchaseUnitId: 'ud',
    usuarioId: '000081',
  });
  assert.equal(segunda.purchaseUnitId, 'ud');
  assert.equal(segunda.descripcion, 'Burratina 125g x8');
  const tras = db.listar(tables.equivalenciasProveedor);
  assert.equal(tras.length, 2);
  assert.equal(tras.every((i) => i.purchaseUnitId === 'ud' && i.productId === '1721'), true);
  assert.equal(tras.find((i) => i.SK === 'COD#1001340').creadoEn, cod.creadoEn);
  assert.equal(tras.find((i) => i.SK === 'COD#1001340').creadoPor, '000080');
});

test('sin código solo hay DESC#', async () => {
  await guardarEquivalencia({
    supplierId: '500',
    descripcion: 'Tomate triturado',
    productId: '1721',
    purchaseUnitId: 'ud',
    usuarioId: '000080',
  });
  const suyas = db.listar(tables.equivalenciasProveedor).filter((i) => i.PK === 'SUPPLIER#500');
  assert.equal(suyas.length, 1);
  assert.equal(String(suyas[0].SK).startsWith('DESC#'), true);
});
