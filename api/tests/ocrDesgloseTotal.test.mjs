/**
 * El desglose solo se queda si suma el total de la factura.
 * Textos inventados. Sin CIF, cuenta ni número de factura.
 */

import test from 'node:test';
import { strict as assert } from 'node:assert';
import { parseTextoFacturaCompleto } from '../lib/ocrFacturaEntidades.js';
import { mergeExtraccionConIa } from '../lib/ocrEnriquecerIa.js';
import { aplicarPostProcesadoPipeline } from '../lib/ocrFacturaValidacion.js';

function filasIva(parseo) {
  return parseo.desglose_impuestos.filter((l) => l.tipo === 'iva');
}

test('la línea de totales manda sobre las líneas de artículo', () => {
  const texto = [
    'Concepto Cantidad Base Imponible Tipo I.V.A. Cuota I.V.A. Importe',
    'ACEITE 6,50 40,00 21% 8,40 48,40',
    'GASOLINA 5,00 12,00 1,80 20,00 21% 4,20 24,20',
    'DESCUENTO -2,00 21% -0,42 -2,42',
    'Total Factura en Euros 58,00 12,18 70,18',
  ].join('\n');
  const p = parseTextoFacturaCompleto(texto);
  const ivas = filasIva(p);
  assert.equal(ivas.length, 1);
  assert.equal(ivas[0].base, 58);
  assert.equal(ivas[0].porcentaje, 21);
  assert.equal(ivas[0].cuota, 12.18);
  assert.equal(p.baseImponible, 58);
  assert.equal(p.totalIva, 12.18);
  assert.equal(p.totalFactura, 70.18);
  assert.equal(p.desglose_parse_meta.desglose_aviso, '');
});

test('el resumen con 0.00% entre el tipo y la base se lee en filas', () => {
  const lineas = [
    'DOCUMENTO NÚMERO PAG. FECHA',
    'Factura 2026/9,001 1 02/02/2026',
    'Albarán: 2026/8,774, Fecha: 01/02/2026',
    'PIEZA 2,00 25.00 10% 50.00',
    'PIEZA 2,00 25.00 10% 50.00',
    'IMPORTE DESCUENTO PRONTO PAGO TIPO BASE I.V.A.',
    '10 % 0.00 % 100,00 10,00',
    'TOTAL 110,00',
  ];
  const aplastado = [
    '2026/9,001  02/02/2026  DOCUMENTO FECHA NÚMERO 1 Factura',
    'Albarán: 2026/8,774, Fecha: 01/02/2026',
    '€ 50.00 10% 25.00 PIEZA 2,00 € 50.00 10% 25.00 PIEZA 2,00',
    'IMPORTE DESCUENTO BASE TIPO I.V.A. TOTAL 100,00 % 10 10,00 100,00 110,00 % 0.00',
  ].join(' ');

  const mal = parseTextoFacturaCompleto(aplastado);
  assert.equal(mal.desglose_impuestos.length, 0);
  assert.notEqual(mal.totalFactura, 150);
  assert.equal(mal.desglose_parse_meta.desglose_aviso, 'no he podido leer el desglose');

  const p = parseTextoFacturaCompleto(aplastado, { lineas: [lineas] });
  const ivas = filasIva(p);
  assert.equal(ivas.length, 1);
  assert.equal(ivas[0].base, 100);
  assert.equal(ivas[0].porcentaje, 10);
  assert.equal(ivas[0].cuota, 10);
  assert.equal(p.baseImponible, 100);
  assert.equal(p.totalIva, 10);
  assert.equal(p.totalFactura, 110);
  assert.equal(p.numFacturas[0], '2026/9,001');
  assert.equal(p.desglose_parse_meta.desglose_aviso, '');
});

test('si tras la palabra total hay varios importes, manda el que es la suma', () => {
  const p = parseTextoFacturaCompleto('Total factura 10,00 50,00 40,00');
  assert.equal(p.totalFactura, 50);
  assert.equal(p.desglose_impuestos.length, 0);
});

test('los números sueltos de los artículos no tapan el resumen', () => {
  const texto = [
    'BASE IMPONIBLE TIPO IVA CUOTA',
    'PIEZA 6,50 12,00 1,80 18,00 2,00',
    '21% 100,00 21,00',
    'Total factura 121,00 €',
  ].join('\n');
  const p = parseTextoFacturaCompleto(texto);
  const ivas = filasIva(p);
  assert.equal(ivas.length, 1);
  assert.equal(ivas[0].base, 100);
  assert.equal(ivas[0].porcentaje, 21);
  assert.equal(ivas[0].cuota, 21);
});

test('la retención del autónomo sigue igual', () => {
  const texto = [
    'Base imponible: 1.000,00 €',
    'IVA (21%): 210,00 €',
    'Retención IRPF (7%): -70,00 €',
    'TOTAL A PAGAR: 1.140,00 €',
  ].join('\n');
  const p = parseTextoFacturaCompleto(texto);
  const ivas = filasIva(p);
  const rets = p.desglose_impuestos.filter((l) => l.tipo === 'retencion');
  assert.equal(ivas.length, 1);
  assert.equal(ivas[0].base, 1000);
  assert.equal(ivas[0].porcentaje, 21);
  assert.equal(ivas[0].cuota, 210);
  assert.equal(rets.length, 1);
  assert.equal(rets[0].cuota, 70);
  assert.equal(p.desglose_parse_meta.desglose_aviso, '');
});

test('el canon sin IVA se conserva y se marca que no cuadra', () => {
  const texto = [
    'Base imponible: 80,00 €',
    'IVA (10%): 8,00 €',
    'Canon de saneamiento: 3,50 €',
    'TOTAL A PAGAR: 91,50 €',
  ].join('\n');
  const p = parseTextoFacturaCompleto(texto);
  const ivas = filasIva(p);
  assert.equal(ivas.length, 1);
  assert.equal(ivas[0].base, 80);
  assert.equal(ivas[0].porcentaje, 10);
  assert.equal(ivas[0].cuota, 8);
  assert.equal(p.desglose_parse_meta.desglose_aviso, 'el desglose no cuadra con el total, revísalo');
  assert.equal(p.importes_coherentes, false);
  assert.equal(p.baseImponible, 80);
  assert.equal(p.totalIva, 8);
  assert.equal(p.totalFactura, 91.5);

  const datos = {
    base_imponible: p.baseImponible,
    total_iva: p.totalIva,
    retencion: p.retencion,
    total_factura: p.totalFactura,
    desglose_impuestos: p.desglose_impuestos,
    desglose_parse_meta: p.desglose_parse_meta,
    numero_factura_proveedor: '',
    confianza: {},
  };
  aplicarPostProcesadoPipeline(datos, texto);
  assert.equal(datos.total_factura, 91.5);
  assert.equal(datos.base_imponible, 80);
  assert.equal(datos.total_iva, 8);
  assert.ok(
    datos.ocr_pipeline_meta.motivos_revision.some((s) => s.includes('revísalo')),
  );
});

function iaBase(extra) {
  return {
    proveedor_cif: '',
    proveedor_nombre: '',
    proveedor_iban: '',
    numero_factura_proveedor: '',
    fecha_emision: '',
    base_imponible: 0,
    total_iva: 0,
    retencion: 0,
    total_factura: 0,
    recargo_equivalencia_total: 0,
    desglose_impuestos: [],
    lineas_articulos: [],
    confianza_campos: { total_factura: 0.9, base_imponible: 0.9 },
    coherencia_importes: true,
    motivos_revision: [],
    tipo_documento: 'factura',
    ...extra,
  };
}

test('el desglose de la IA entra si cuadra con el total del lector', () => {
  const lector = {
    desglose_impuestos: [],
    total_factura: 121,
    base_imponible: 0,
    total_iva: 0,
    retencion: 0,
    lineas_articulos: [],
  };
  const ia = iaBase({
    total_factura: 121,
    base_imponible: 100,
    total_iva: 21,
    desglose_impuestos: [{ tipo: 'iva', base: 100, porcentaje: 21, cuota: 21 }],
  });
  const merged = mergeExtraccionConIa(lector, ia);
  assert.equal(merged.desglose_impuestos.length, 1);
  assert.equal(merged.desglose_impuestos[0].base, 100);
  assert.equal(merged.desglose_impuestos[0].cuota, 21);
});

test('el desglose de la IA no entra si solo cuadra con un total inventado', () => {
  const lector = {
    desglose_impuestos: [],
    total_factura: 121,
    base_imponible: 0,
    total_iva: 0,
    retencion: 0,
    lineas_articulos: [],
  };
  const ia = iaBase({
    total_factura: 242,
    base_imponible: 200,
    total_iva: 42,
    desglose_impuestos: [{ tipo: 'iva', base: 200, porcentaje: 21, cuota: 42 }],
  });
  const merged = mergeExtraccionConIa(lector, ia);
  assert.deepEqual(merged.desglose_impuestos, []);
});
