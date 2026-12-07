/**
 * Si las filas no cuadran, la última página puede aportar el desglose.
 * Textos inventados. Sin CIF real, cuenta ni número de una factura de verdad.
 */

import test from 'node:test';
import { strict as assert } from 'node:assert';
import {
  aplicarOcrUltimaPagina,
  lecturaFiscalCuadra,
} from '../lib/ocrFacturaDesglose.js';

const AVISO_NO_LEIDO = 'no he podido leer el desglose';
const AVISO_NO_CUADRA = 'el desglose no cuadra con el total, revísalo';

function fila(base, porcentaje, cuota) {
  return { tipo: 'iva', base, porcentaje, cuota };
}

test('una lectura que cuadra no se toca', () => {
  const embebido = {
    proveedor_cif: 'PROV-TEST',
    numFacturas: ['2026/9,001'],
    totalFactura: 110,
    baseImponible: 100,
    totalIva: 10,
    desglose_impuestos: [fila(100, 10, 10)],
    desglose_parse_meta: { desglose_aviso: '' },
    importes_coherentes: true,
  };
  const ocr = {
    totalFactura: 50,
    baseImponible: 40,
    totalIva: 10,
    desglose_impuestos: [fila(40, 21, 8.4)],
    desglose_parse_meta: { desglose_aviso: '' },
  };
  assert.equal(lecturaFiscalCuadra(embebido), true);
  assert.equal(aplicarOcrUltimaPagina(embebido, ocr), embebido);
});

test('sin fila, el OCR que cuadra rellena base, IVA y total y conserva el número', () => {
  const embebido = {
    proveedor_cif: 'PROV-TEST',
    numFacturas: ['2026/9,001'],
    fecha_emision_probable: '2026-02-02',
    totalFactura: 150,
    baseImponible: 100,
    totalIva: 50,
    desglose_impuestos: [],
    desglose_parse_meta: { desglose_aviso: AVISO_NO_LEIDO },
    importes_coherentes: false,
  };
  const ocr = {
    proveedor_cif: 'OTRO',
    numFacturas: ['NO-USAR'],
    totalFactura: 110,
    baseImponible: 100,
    totalIva: 10,
    desglose_impuestos: [fila(100, 10, 10)],
    desglose_parse_meta: { desglose_aviso: '' },
    importes_coherentes: true,
  };
  const elegido = aplicarOcrUltimaPagina(embebido, ocr);
  assert.equal(elegido.totalFactura, 110);
  assert.equal(elegido.baseImponible, 100);
  assert.equal(elegido.totalIva, 10);
  assert.equal(elegido.desglose_impuestos[0].cuota, 10);
  assert.equal(elegido.desglose_parse_meta.desglose_aviso, '');
  assert.equal(elegido.proveedor_cif, 'PROV-TEST');
  assert.equal(elegido.numFacturas[0], '2026/9,001');
  assert.equal(elegido.fecha_emision_probable, '2026-02-02');
});

test('un total impreso distinto, con fila ya leída, no se sustituye', () => {
  const embebido = {
    totalFactura: 91.5,
    baseImponible: 80,
    totalIva: 8,
    desglose_impuestos: [fila(80, 10, 8)],
    desglose_parse_meta: { desglose_aviso: AVISO_NO_CUADRA },
  };
  const ocr = {
    totalFactura: 88,
    baseImponible: 80,
    totalIva: 8,
    desglose_impuestos: [fila(80, 10, 8)],
    desglose_parse_meta: { desglose_aviso: '' },
    importes_coherentes: true,
  };
  const elegido = aplicarOcrUltimaPagina(embebido, ocr);
  assert.equal(elegido.totalFactura, 91.5);
  assert.equal(elegido.desglose_parse_meta.desglose_aviso, AVISO_NO_CUADRA);
});

test('si la última página tampoco cuadra, se conserva el aviso', () => {
  const embebido = {
    totalFactura: 150,
    baseImponible: 100,
    totalIva: 0,
    desglose_impuestos: [],
    desglose_parse_meta: { desglose_aviso: AVISO_NO_LEIDO },
  };
  const ocr = {
    totalFactura: 40,
    baseImponible: 40,
    totalIva: 0,
    desglose_impuestos: [],
    desglose_parse_meta: { desglose_aviso: AVISO_NO_LEIDO },
  };
  assert.equal(lecturaFiscalCuadra(ocr), false);
  assert.equal(aplicarOcrUltimaPagina(embebido, ocr), embebido);
});
