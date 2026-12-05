/**
 * Checkpoint B: el parseo acepta el texto por páginas, pero CIF, proveedor,
 * fecha, número e importes siguen saliendo del texto unido.
 */

import test from 'node:test';
import { strict as assert } from 'node:assert';
import {
  paginasParaResumenIva,
  parseTextoFacturaCompleto,
  textoUnidoParaDesglose,
} from '../lib/ocrFacturaEntidades.js';

const UNIDO = `
Emisor: DISTRIBUCIONES SUR SL
CIF B11223344
Cliente: Grupo Hostelería
Nº factura F-2026/001
Fecha de factura 15/03/2026
Base imponible 100,00 €
Cuota IVA 21,00 €
Total factura 121,00 €
`;

/** Páginas que, si se usaran ya, cambiarían el proveedor, la fecha y el total. */
const PAGINAS_TRAMPA = [
  'Cliente CIF A99887766 Factura ZZ-9 Fecha de factura 01/01/2020 Total factura 1,00 €',
  'Base imponible 9.999,00 € Cuota IVA 2.099,79 € Total factura 12.098,79 €',
];

function identidad(p) {
  return {
    proveedor_cif: p.proveedor_cif,
    fecha: p.fecha_emision_probable,
    numero: p.numFacturas[0] || '',
    base: p.baseImponible,
    iva: p.totalIva,
    total: p.totalFactura,
  };
}

test('sin páginas, el texto unido sigue mandando', () => {
  const p = parseTextoFacturaCompleto(UNIDO);
  assert.equal(p.proveedor_cif, 'B11223344');
  assert.equal(p.fecha_emision_probable, '2026-03-15');
  assert.equal(p.numFacturas[0], 'F-2026/001');
  assert.equal(p.baseImponible, 100);
  assert.equal(p.totalIva, 21);
  assert.equal(p.totalFactura, 121);
});

test('pasar páginas no cambia CIF, fecha, número ni importes', () => {
  const sin = parseTextoFacturaCompleto(UNIDO);
  const con = parseTextoFacturaCompleto(UNIDO, { paginas: PAGINAS_TRAMPA });
  assert.deepEqual(identidad(con), identidad(sin));
});

test('paginasParaResumenIva ignora un valor que no es una lista con texto', () => {
  assert.equal(paginasParaResumenIva(undefined), null);
  assert.equal(paginasParaResumenIva('última página'), null);
  assert.equal(paginasParaResumenIva(['', '   ']), null);
  assert.deepEqual(paginasParaResumenIva(['página 1', '']), ['página 1', '']);
});

test('el resumen, de momento, sigue leyéndose en el texto unido', () => {
  const paginas = paginasParaResumenIva(PAGINAS_TRAMPA);
  assert.equal(textoUnidoParaDesglose(UNIDO, paginas), UNIDO);
});
