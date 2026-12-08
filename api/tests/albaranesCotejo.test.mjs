/**
 * Cruce de un candidato con las líneas leídas: producto y precio, sin el vínculo actual.
 */

import test from 'node:test';
import { strict as assert } from 'node:assert';

process.env.AWS_REGION = process.env.AWS_REGION || 'eu-west-3';

const { cotejarPedido } = await import('../lib/albaranes/cruce.js');

const FORMATOS = new Map([['1721', { formatos: [{ id: '1', nombre: 'kg', ratio: 1 }] }]]);

const BACALAO = {
  lineIndex: 0,
  productId: '1721',
  productName: 'Bacalao',
  purchaseUnitId: '1',
  purchaseUnitName: 'kg',
  orderedQuantity: 2,
  deliveredQuantity: 0,
  price: 17.96,
};

test('mismo producto y precio es ambos; otro precio es uno; lo que no cuadra no se marca', () => {
  const r = cotejarPedido([
    { descripcionLeida: 'BACALAO', productId: '1721', purchaseUnitId: '1', cantidad: 2, precio: 17.96, pedidoLineIndex: 9 },
    { descripcionLeida: 'BACALAO FRESCO', productId: '1721', purchaseUnitId: '1', cantidad: 1, precio: 20 },
    { descripcionLeida: 'ACEITE DE OLIVA', cantidad: 1, precio: 25, unidadLeida: 'GARRAFA' },
  ], [
    BACALAO,
    { lineIndex: 2, productId: '1900', productName: 'Sal', purchaseUnitId: '2', purchaseUnitName: 'kg', orderedQuantity: 1, deliveredQuantity: 0, price: 1 },
  ], FORMATOS, 1);

  assert.deepEqual(r.albaran[0], { marca: 'ambos', lineIndex: 0 });
  assert.deepEqual(r.albaran[1], { marca: 'uno', lineIndex: 0 });
  assert.deepEqual(r.albaran[2], { marca: null, lineIndex: null });
  assert.equal(r.pedido.find((p) => p.lineIndex === 0).marca, 'ambos');
  assert.equal(r.pedido.find((p) => p.lineIndex === 2).marca, null);
});

test('sin producto identificado, el nombre y el precio siguen el cruce de la revisión', () => {
  const r = cotejarPedido(
    [{ descripcionLeida: 'BACALAO', cantidad: 2.5, precio: 17.96, unidadLeida: 'KG' }],
    [BACALAO],
    FORMATOS,
    1,
  );
  assert.deepEqual(r.albaran[0], { marca: 'ambos', lineIndex: 0 });
  assert.equal(r.pedido[0].marca, 'ambos');
});

test('solo el precio, sin el producto, queda en uno', () => {
  const r = cotejarPedido(
    [{ descripcionLeida: 'ACEITE DE OLIVA', cantidad: 1, precio: 17.96 }],
    [BACALAO],
    FORMATOS,
    1,
  );
  assert.equal(r.albaran[0].marca, 'uno');
  assert.equal(r.albaran[0].lineIndex, 0);
  assert.equal(r.pedido[0].marca, 'uno');
});
