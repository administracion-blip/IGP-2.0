/**
 * Resumen de IVA con tipo, etiqueta y los dos importes en la misma línea.
 * Texto inventado. Sin CIF, cuenta ni número de factura.
 */

import test from 'node:test';
import { strict as assert } from 'node:assert';
import { parseTextoFacturaCompleto } from '../lib/ocrFacturaEntidades.js';

const CASO_MISMA_LINEA = [
  'I.V.A al 10 % BASE IMPONIBLE: 500,00 50,00',
  'SUBTOTAL: 550,00',
].join('\n');

const CASO_TABLA = [
  'BASE IMPONIBLE IVA',
  '21% 1.000,00 210,00',
  'Total factura 1.210,00 €',
].join('\n');

function filasIva(parseo) {
  return parseo.desglose_impuestos.filter((l) => l.tipo === 'iva');
}

test('resumen de IVA en una sola línea', () => {
  const p = parseTextoFacturaCompleto(CASO_MISMA_LINEA);
  const ivas = filasIva(p);
  assert.equal(ivas.length, 1);
  assert.equal(ivas[0].base, 500);
  assert.equal(ivas[0].porcentaje, 10);
  assert.equal(ivas[0].cuota, 50);
  assert.equal(ivas[0].origen, 'faseD_misma_linea');
});

test('el resumen de la última página gana a los albaranes', () => {
  const pagina1 = 'Albaran de entrega\nVino tinto 100,00 21,00 21,00\n';
  const pagina2 = 'Albaran de entrega\nAgua 200,00 10,00 20,00\n';
  const pagina3 = 'Linea suelta 100,00 21,00 21,00 BASE IMPONIBLE % IVA 500,00 10,00 50,00\n';
  const texto = [pagina1, pagina2, pagina3].map((p) => p + '\n').join('');
  const p = parseTextoFacturaCompleto(texto, { paginas: [pagina1, pagina2, pagina3] });
  const ivas = filasIva(p);
  assert.equal(ivas.length, 1);
  assert.equal(ivas[0].base, 500);
  assert.equal(ivas[0].porcentaje, 10);
  assert.equal(ivas[0].cuota, 50);
  assert.equal(ivas.some((l) => l.base === 100 || l.base === 200), false);
});

test('la tabla de resumen en la línea siguiente sigue igual', () => {
  const p = parseTextoFacturaCompleto(CASO_TABLA);
  const ivas = filasIva(p);
  assert.equal(ivas.length, 1);
  assert.equal(ivas[0].base, 1000);
  assert.equal(ivas[0].porcentaje, 21);
  assert.equal(ivas[0].cuota, 210);
  assert.equal(ivas[0].origen, 'faseD_tabla_resumen');
});
