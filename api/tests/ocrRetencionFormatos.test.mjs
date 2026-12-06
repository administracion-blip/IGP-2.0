/**
 * Retención con un porcentaje en medio y con el importe en negativo.
 * Textos inventados. Sin CIF, cuenta ni número de factura.
 */

import test from 'node:test';
import { strict as assert } from 'node:assert';
import { parseTextoFacturaCompleto } from '../lib/ocrFacturaEntidades.js';

const CASO_TEXTO_Y_NEGATIVO = [
  'Base imponible: 1.000,00 €',
  'IVA (21%): 210,00 €',
  'Retención IRPF (7%): -70,00 €',
  'TOTAL A PAGAR: 1.140,00 €',
].join('\n');

const CASO_PEGADA = [
  'Base imponible: 800,00 €',
  'IVA (21%): 168,00 €',
  'Retención: 80,00 €',
  'TOTAL A PAGAR: 888,00 €',
].join('\n');

const CASO_SIN_RETENCION = [
  'Base imponible: 800,00 €',
  'IVA (21%): 168,00 €',
  'TOTAL A PAGAR: 968,00 €',
].join('\n');

function filas(parseo, tipo) {
  return parseo.desglose_impuestos.filter((l) => l.tipo === tipo);
}

test('retención con porcentaje en medio e importe negativo', () => {
  const p = parseTextoFacturaCompleto(CASO_TEXTO_Y_NEGATIVO);
  const ivas = filas(p, 'iva');
  const rets = filas(p, 'retencion');

  assert.equal(ivas.length, 1);
  assert.equal(ivas[0].base, 1000);
  assert.equal(ivas[0].porcentaje, 21);
  assert.equal(ivas[0].cuota, 210);

  assert.equal(rets.length, 1);
  assert.equal(rets[0].cuota, 70);
  assert.ok(rets[0].cuota > 0);
  assert.equal(p.retencion, 70);
  assert.equal(p.totalFactura, 1140);
});

test('retención pegada a la palabra sigue igual', () => {
  const p = parseTextoFacturaCompleto(CASO_PEGADA);
  const ivas = filas(p, 'iva');
  const rets = filas(p, 'retencion');

  assert.equal(ivas.length, 1);
  assert.equal(ivas[0].base, 800);
  assert.equal(ivas[0].porcentaje, 21);
  assert.equal(ivas[0].cuota, 168);

  assert.equal(rets.length, 1);
  assert.equal(rets[0].cuota, 80);
  assert.equal(p.retencion, 80);
});

test('sin retención no se inventa una fila', () => {
  const p = parseTextoFacturaCompleto(CASO_SIN_RETENCION);
  assert.equal(filas(p, 'retencion').length, 0);
  assert.equal(p.retencion, 0);
  const ivas = filas(p, 'iva');
  assert.equal(ivas.length, 1);
  assert.equal(ivas[0].base, 800);
  assert.equal(ivas[0].cuota, 168);
});
