/**
 * El resumen de IVA se busca desde la última página hacia atrás.
 * CIF, fecha y número siguen saliendo del texto unido.
 */

import test from 'node:test';
import { strict as assert } from 'node:assert';
import {
  normalizeImporteFacturaEsp,
  paginasParaResumenIva,
  parseTextoFacturaCompleto,
  textoParaDesglose,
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

const PAGINA_1 = `
Emisor: DISTRIBUCIONES SUR SL
CIF B11223344
Cliente: Grupo Hostelería
Nº factura F-2026/001
Fecha de factura 15/03/2026
BASE IMPONIBLE IVA
21% 100,00 21,00
10% 50,00 5,00
Total 176,00 €
`;

const PAGINA_2 = `
Subtotal de mercancía
Total 500,00 €
`;

const PAGINA_3 = `
Cliente CIF A99887766
BASE IMPONIBLE IVA
21% 1.000,00 210,00
10% 200,00 20,00
Total factura 1.430,00 €
`;

function unir(paginas) {
  return paginas.map((p) => p + '\n').join('');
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

test('una sola página da el mismo resultado que el texto unido', () => {
  const sin = parseTextoFacturaCompleto(UNIDO);
  const con = parseTextoFacturaCompleto(UNIDO, { paginas: [UNIDO] });
  assert.equal(con.proveedor_cif, sin.proveedor_cif);
  assert.equal(con.fecha_emision_probable, sin.fecha_emision_probable);
  assert.equal(con.numFacturas[0], sin.numFacturas[0]);
  assert.equal(con.baseImponible, sin.baseImponible);
  assert.equal(con.totalIva, sin.totalIva);
  assert.equal(con.totalFactura, sin.totalFactura);
});

test('el resumen de la última página manda; CIF, fecha y número no', () => {
  const paginas = [PAGINA_1, PAGINA_2, PAGINA_3];
  const texto = unir(paginas);
  const sin = parseTextoFacturaCompleto(texto);
  const con = parseTextoFacturaCompleto(texto, { paginas });

  assert.equal(con.proveedor_cif, 'B11223344');
  assert.equal(con.fecha_emision_probable, '2026-03-15');
  assert.equal(con.numFacturas[0], 'F-2026/001');
  assert.equal(con.baseImponible, 1200);
  assert.equal(con.totalIva, 230);
  assert.equal(con.totalFactura, 1430);
  assert.equal(con.importes_coherentes, true);

  assert.notEqual(sin.baseImponible, con.baseImponible);
});

test('un total intermedio no cuenta si esa página no tiene fila de IVA', () => {
  const paginas = [PAGINA_1, PAGINA_2, PAGINA_3];
  const elegido = textoParaDesglose(unir(paginas), paginas, normalizeImporteFacturaEsp);
  assert.equal(elegido, PAGINA_3);
  assert.equal(elegido.includes('500,00'), false);
});

test('si ninguna página tiene fila de IVA, se usa el texto unido', () => {
  const paginas = ['Solo un CIF B11223344', 'Total 500,00 €'];
  const texto = unir(paginas);
  assert.equal(textoParaDesglose(texto, paginas, () => 0), texto);
});

test('paginasParaResumenIva ignora un valor que no es una lista con texto', () => {
  assert.equal(paginasParaResumenIva(undefined), null);
  assert.equal(paginasParaResumenIva('última página'), null);
  assert.equal(paginasParaResumenIva(['', '   ']), null);
  assert.deepEqual(paginasParaResumenIva(['página 1', '']), ['página 1', '']);
});
