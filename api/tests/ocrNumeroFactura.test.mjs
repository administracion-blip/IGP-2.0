/**
 * Nº de factura del proveedor en OCR: no confundir con CIF/NIF.
 */

import test from 'node:test';
import { strict as assert } from 'node:assert';
import { pareceCifNifEspanol } from '../lib/empresaCif.js';
import {
  extraerNumerosFacturaCandidatos,
  parseTextoFacturaCompleto,
} from '../lib/ocrFacturaEntidades.js';
import { sanitizarNumeroFacturaProveedor } from '../lib/ocrFacturaValidacion.js';

test('pareceCifNifEspanol reconoce CIF/NIF típicos', () => {
  assert.equal(pareceCifNifEspanol('B12345674'), true);
  assert.equal(pareceCifNifEspanol('B-12345674'), true);
  assert.equal(pareceCifNifEspanol('12345678A'), true);
  assert.equal(pareceCifNifEspanol('F-2026/001'), false);
  assert.equal(pareceCifNifEspanol('AA976843'), false);
});

test('sanitizar rechaza CIF como nº de factura', () => {
  assert.equal(sanitizarNumeroFacturaProveedor('B12345674').limpio, '');
  assert.equal(sanitizarNumeroFacturaProveedor('12345678A').limpio, '');
  assert.equal(sanitizarNumeroFacturaProveedor('F-2026/001').limpio, 'F-2026/001');
  assert.equal(sanitizarNumeroFacturaProveedor('AA976843').limpio, 'AA976843');
});

test('extraer: FACTURA Nº gana sobre CIF aunque el CIF aparezca antes', () => {
  const texto = `
PROVEEDOR ACME SL
CIF: B12345674
Nº: B12345674
FACTURA Nº: F-2026/001
Base imponible 100,00
`;
  const nums = extraerNumerosFacturaCandidatos(texto, new Set(['B12345674']));
  assert.equal(nums[0], 'F-2026/001');
  assert.ok(!nums.some((n) => pareceCifNifEspanol(n)));
});

test('extraer: etiqueta CIF delante de Nº no cuenta como factura', () => {
  const texto = 'CIF Nº B87654321\nFecha 01/02/2026\nFactura: 2026/0042';
  const nums = extraerNumerosFacturaCandidatos(texto, new Set());
  assert.equal(nums[0], '2026/0042');
  assert.ok(!nums.includes('B87654321'));
});

test('parseTextoFacturaCompleto: numFacturas[0] no es el CIF del proveedor', () => {
  const texto = `
FACTURA
Emisor: DISTRIBUCIONES SUR SL
CIF B11223344
Cliente: Grupo Hostelería
Nº factura F-2026/001
Total: 121,00 €
`;
  const parsed = parseTextoFacturaCompleto(texto);
  assert.equal(parsed.numFacturas[0], 'F-2026/001');
  assert.ok(!parsed.numFacturas.some((n) => pareceCifNifEspanol(n)));
});

test('solo Nº genérico con forma CIF → lista vacía (no inventar)', () => {
  const texto = 'Nº: B99887766\nTotal 50,00';
  const nums = extraerNumerosFacturaCandidatos(texto, new Set(['B99887766']));
  assert.deepEqual(nums, []);
});

test('regresión: lo que ya se leía bien sigue igual', () => {
  const conEtiqueta = `
PROVEEDOR ACME SL
CIF: B12345674
Nº: B12345674
FACTURA Nº: F-2026/001
Fecha de factura 15/03/2026
Base imponible 100,00
Total factura 121,00
`;
  assert.equal(
    extraerNumerosFacturaCandidatos(conEtiqueta, new Set(['B12345674']))[0],
    'F-2026/001',
  );

  const facturaSimple = 'CIF Nº B87654321\nFecha 01/02/2026\nFactura: 2026/0042';
  assert.equal(extraerNumerosFacturaCandidatos(facturaSimple, new Set())[0], '2026/0042');

  const parsed = parseTextoFacturaCompleto(`
FACTURA
Emisor: DISTRIBUCIONES SUR SL
CIF B11223344
Cliente: Grupo Hostelería
Nº factura F-2026/001
Fecha de factura 15/03/2026
Base imponible 100,00 €
Cuota IVA 21,00 €
Total factura 121,00 €
`);
  assert.equal(parsed.numFacturas[0], 'F-2026/001');
  assert.equal(parsed.fecha_emision_probable, '2026-03-15');
  assert.equal(parsed.totalFactura, 121);
  assert.equal(parsed.baseImponible, 100);
  assert.equal(parsed.totalIva, 21);
});

test('lo que va detrás de albarán, total o rectificativa no es el nº de factura', () => {
  const solo = [
    'Albarán nº ALB-77',
    'Pedido nº PED-88',
    'Factura rectificativa nº R-9',
    'Factura rectificada A-20',
    'Rectifica la factura B-3',
    'Anula la factura A-100',
    'Total factura 121,00',
    'Vencimiento nº V-9',
    'Importe factura 40,00',
    'Base factura 30,00',
    'Fecha factura 01/01/2026',
  ];
  for (const texto of solo) {
    assert.deepEqual(extraerNumerosFacturaCandidatos(texto, new Set()), [], texto);
  }
});

test('la etiqueta de factura gana a albarán, pedido, total y rectificativa', () => {
  const texto = `
Albarán nº ALB-77
Pedido nº PED-88
Cliente nº CLI-5
Presupuesto nº PRE-1
Referencia nº REF-2
Contrato nº CON-3
IBAN nº ES00999999999999999999
Teléfono nº 600112233
Código postal nº 28080
Total factura 121,00
Importe factura 40,00
Base factura 30,00
Fecha factura 01/01/2026
Vencimiento nº V-9
Factura rectificativa nº R-9
Anula la factura A-100
Factura nº F-2026/010
`;
  const nums = extraerNumerosFacturaCandidatos(texto, new Set());
  assert.deepEqual(nums, ['F-2026/010']);
});

test('n.º de factura, fra. e invoice no. siguen siendo etiqueta', () => {
  assert.equal(extraerNumerosFacturaCandidatos('n.º de factura: F-10', new Set())[0], 'F-10');
  assert.equal(extraerNumerosFacturaCandidatos('Fra. F-8', new Set())[0], 'F-8');
  assert.equal(extraerNumerosFacturaCandidatos('Invoice no. INV-9', new Set())[0], 'INV-9');
});

test('sin etiqueta de factura se mantiene el nº genérico', () => {
  const nums = extraerNumerosFacturaCandidatos('Nº: ZZ-2026-9', new Set());
  assert.equal(nums[0], 'ZZ-2026-9');
});

test('un candidato sin dígito no cuenta', () => {
  assert.deepEqual(extraerNumerosFacturaCandidatos('Factura: CONTADO', new Set()), []);
  assert.equal(
    extraerNumerosFacturaCandidatos('Factura: CONTADO\nFactura nº A12', new Set())[0],
    'A12',
  );
});

test('el mismo número en cabecera y pie cuenta una sola vez', () => {
  const texto = `Factura nº F-2026/010\n${'x'.repeat(700)}\nFactura nº F-2026/010`;
  assert.deepEqual(extraerNumerosFacturaCandidatos(texto, new Set()), ['F-2026/010']);
});

test('dos números distintos empatados dejan el campo vacío', () => {
  const texto = 'Factura nº AA-10\nFactura nº BB-20';
  assert.deepEqual(extraerNumerosFacturaCandidatos(texto, new Set()), []);
});

test('si solo hay número en el pie, se usa', () => {
  const texto = `${'z'.repeat(700)}\nFactura nº F-777`;
  assert.equal(extraerNumerosFacturaCandidatos(texto, new Set())[0], 'F-777');
});

test('en la cabecera gana el número más cercano a la fecha', () => {
  const texto = [
    'Factura nº AA-10',
    'y'.repeat(180),
    'Fecha de factura 15/03/2026',
    'Factura nº BB-20',
  ].join('\n');
  const parsed = parseTextoFacturaCompleto(texto);
  assert.equal(parsed.numFacturas[0], 'BB-20');
  assert.equal(parsed.fecha_emision_probable, '2026-03-15');
});

test('la fila Factura, número, página y fecha gana al albarán y conserva la coma', () => {
  const lineas = [
    'DOCUMENTO NÚMERO PAG. FECHA',
    'Factura 2026/9,001 1 02/02/2026',
    'Albarán: 2026/8,774, Fecha: 01/02/2026',
  ];
  const aplastado = [
    '2026/9,001  02/02/2026  DOCUMENTO FECHA NÚMERO 1 Factura',
    'Albarán: 2026/8,774, Fecha: 01/02/2026',
  ].join(' ');
  assert.deepEqual(extraerNumerosFacturaCandidatos(aplastado, new Set()), []);
  assert.deepEqual(extraerNumerosFacturaCandidatos(aplastado, new Set(), { lineas }), ['2026/9,001']);
  assert.equal(sanitizarNumeroFacturaProveedor('2026/9,001').limpio, '2026/9,001');
});

test('la cabecera gana al pie cuando los números son distintos', () => {
  const texto = `Factura nº F-100\n${'w'.repeat(700)}\nFactura nº F-200`;
  assert.equal(extraerNumerosFacturaCandidatos(texto, new Set())[0], 'F-100');
});
