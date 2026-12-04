/**
 * El número de la serie de albaranes (MIAAL) sale de un contador condicional,
 * igual que el de los pedidos de MIA. Dos reservas a la vez no pueden quedarse
 * el mismo número; si la condición falla todas las veces, no hay número.
 */

import test from 'node:test';
import { strict as assert } from 'node:assert';

process.env.AWS_REGION = process.env.AWS_REGION || 'eu-west-3';

const { docClient, tables } = await import('../lib/db.js');
const { crearDynamoMemoria } = await import('./dynamoMemoria.mjs');
const { invalidarConfigAlbaranes, PK_CONFIG, SK_CONFIG } = await import('../lib/albaranes/config.js');
const {
  INTENTOS_CONTADOR,
  MENSAJE_SIN_NUMERO,
  PK_CONTADOR,
  reservarNumeroAlbaran,
} = await import('../lib/albaranes/contador.js');

function preparar() {
  const db = crearDynamoMemoria();
  db.crearTabla(tables.ajustes, { hashKey: 'PK', rangeKey: 'SK' });
  db.instalar(docClient);
  invalidarConfigAlbaranes();
  return db;
}

test('sin configuración usa la serie MIAAL y empieza en 1', async () => {
  const db = preparar();
  const a = await reservarNumeroAlbaran();
  const b = await reservarNumeroAlbaran();
  assert.deepEqual(a, { serie: 'MIAAL', numero: 1 });
  assert.deepEqual(b, { serie: 'MIAAL', numero: 2 });
  assert.deepEqual(db.obtener(tables.ajustes, { PK: PK_CONTADOR, SK: 'MIAAL' }), {
    PK: PK_CONTADOR, SK: 'MIAAL', ultimo: 2, serie: 'MIAAL',
  });
});

test('la serie sale de albaranes_config y el contador sigue desde el último', async () => {
  const db = preparar();
  db.sembrar(tables.ajustes, { PK: PK_CONFIG, SK: SK_CONFIG, serie: 'igpal' });
  db.sembrar(tables.ajustes, { PK: PK_CONTADOR, SK: 'IGPAL', ultimo: 40, serie: 'IGPAL' });
  assert.deepEqual(await reservarNumeroAlbaran(), { serie: 'IGPAL', numero: 41 });
  assert.equal(db.obtener(tables.ajustes, { PK: PK_CONTADOR, SK: 'MIAAL' }), null);
});

test('dos reservas en paralelo no repiten número', async () => {
  preparar();
  const r = await Promise.all([reservarNumeroAlbaran(), reservarNumeroAlbaran(), reservarNumeroAlbaran()]);
  assert.deepEqual(r.map((x) => x.numero).sort((x, y) => x - y), [1, 2, 3]);
});

test('carrera: otra reserva se adelanta entre la lectura y la escritura', async () => {
  const db = preparar();
  let otra = null;
  db.interceptar('UpdateCommand', tables.ajustes, async () => {
    otra = await reservarNumeroAlbaran();
  });
  const mia = await reservarNumeroAlbaran();
  assert.equal(otra.numero, 1);
  assert.equal(mia.numero, 2);
  assert.equal(db.obtener(tables.ajustes, { PK: PK_CONTADOR, SK: 'MIAAL' }).ultimo, 2);
});

test('solo sube: un contador puesto a mano por encima se respeta', async () => {
  const db = preparar();
  db.sembrar(tables.ajustes, { PK: PK_CONTADOR, SK: 'MIAAL', ultimo: 7 });
  assert.equal((await reservarNumeroAlbaran()).numero, 8);
  assert.equal(db.obtener(tables.ajustes, { PK: PK_CONTADOR, SK: 'MIAAL' }).ultimo, 8);
});

test('si la condición falla todos los intentos, aborta sin número', async () => {
  const db = preparar();
  for (let i = 0; i < INTENTOS_CONTADOR; i += 1) {
    db.interceptar('UpdateCommand', tables.ajustes, () => {
      throw Object.assign(new Error('The conditional request failed'), { name: 'ConditionalCheckFailedException' });
    });
  }
  await assert.rejects(reservarNumeroAlbaran(), (err) => err.status === 409 && err.message === MENSAJE_SIN_NUMERO);
  assert.equal(db.obtener(tables.ajustes, { PK: PK_CONTADOR, SK: 'MIAAL' }), null);
});
