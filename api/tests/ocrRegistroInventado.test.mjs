/**
 * Una factura inventada de varias páginas, leída como en el registro masivo:
 * filas del PDF, número, desglose y Empresa. Sin CIF, cuenta ni número reales.
 */

import test from 'node:test';
import { strict as assert } from 'node:assert';
import { jsPDF } from 'jspdf';
import { extraerTextoYLineasPdf } from '../lib/documentos/pdfTexto.js';
import { parseTextoFacturaCompleto } from '../lib/ocrFacturaEntidades.js';
import {
  aplicarSugerenciaSociedad,
  elegirSociedadGrupo,
} from '../lib/ocrSociedadGrupo.js';
import { aplicarPostProcesadoPipeline } from '../lib/ocrFacturaValidacion.js';
import { lecturaFiscalCuadra } from '../lib/ocrFacturaDesglose.js';

const FICHA = {
  id_empresa: '000101',
  Nombre: 'Sociedad Alfa',
  Cif: 'B10000018',
  Sede: 'GRUPO PARIPE',
};
const PROVEEDOR = {
  id_empresa: '000201',
  Nombre: 'Proveedor Externo',
  Cif: 'B10000037',
  Sede: 'Madrid',
};

function pdfVariasPaginas() {
  const doc = new jsPDF();
  doc.text('Proveedor Externo', 20, 20);
  doc.text('CIF B10000037', 20, 28);
  doc.text('Sociedad Alfa', 120, 20);
  doc.text('CIF B10000018', 120, 28);
  // La fila se dibuja desordenada a propósito: el lector la recompone por posición.
  doc.text('02/02/2026', 150, 48);
  doc.text('2026/9,001', 70, 48);
  doc.text('1', 120, 48);
  doc.text('Factura', 20, 48);
  doc.text('Albaran 2026/8,774', 20, 70);

  doc.addPage();
  doc.text('Albaran 2026/8,774', 20, 20);
  doc.text('50,00', 20, 32);
  doc.text('30,00', 20, 44);

  doc.addPage();
  doc.text('10,00', 130, 40);
  doc.text('100,00', 80, 40);
  doc.text('0.00%', 48, 40);
  doc.text('10%', 20, 40);
  doc.text('110,00', 70, 64);
  doc.text('TOTAL', 20, 64);
  return Buffer.from(doc.output('arraybuffer'));
}

function pdfUnaSolaLinea() {
  const doc = new jsPDF();
  doc.text('Factura F-2026/004', 20, 20);
  doc.text('Fecha 02/02/2026', 20, 30);
  doc.text('CIF B10000037', 20, 40);
  doc.text('Base imponible 80,00', 20, 60);
  doc.text('IVA 21% 16,80', 20, 72);
  doc.text('Total 96,80', 20, 84);
  return Buffer.from(doc.output('arraybuffer'));
}

async function leer(pdf) {
  const { paginas, lineas } = await extraerTextoYLineasPdf(pdf);
  const text = paginas.map((p) => p + '\n').join('');
  return parseTextoFacturaCompleto(text, { paginas, lineas });
}

test('varias páginas: número, base, IVA y total salen del resumen, no del albarán', async () => {
  const parseo = await leer(pdfVariasPaginas());
  assert.equal(parseo.numFacturas[0], '2026/9,001');
  assert.equal(parseo.baseImponible, 100);
  assert.equal(parseo.totalIva, 10);
  assert.equal(parseo.totalFactura, 110);
  assert.equal(parseo.desglose_impuestos.filter((l) => l.tipo === 'iva').length, 1);
  assert.equal(parseo.desglose_parse_meta.desglose_aviso, '');
  assert.equal(lecturaFiscalCuadra(parseo), true);

  const datos = {
    numero_factura_proveedor: parseo.numFacturas[0],
    base_imponible: parseo.baseImponible,
    total_iva: parseo.totalIva,
    retencion: parseo.retencion,
    total_factura: parseo.totalFactura,
    desglose_impuestos: parseo.desglose_impuestos,
    desglose_parse_meta: parseo.desglose_parse_meta,
  };
  aplicarPostProcesadoPipeline(datos, '');
  assert.equal(datos.numero_factura_proveedor, '2026/9,001');
  assert.equal(datos.total_factura, 110);
  assert.equal(datos.importes_coherentes, true);

  const sociedad = elegirSociedadGrupo(
    parseo.entidades_candidatas,
    [FICHA, PROVEEDOR],
    (id) => id === '000101' || id === '000201',
  );
  assert.deepEqual(sociedad, { id: '000101', nombre: 'Sociedad Alfa', cif: 'B10000018' });

  const aMano = aplicarSugerenciaSociedad(
    { id: '000102', nombre: 'Sociedad Beta', cif: 'B10000029' },
    sociedad,
    true,
  );
  assert.equal(aMano.id, '000102');
});

test('una sola página con el IVA ya en línea sigue saliendo igual', async () => {
  const parseo = await leer(pdfUnaSolaLinea());
  assert.equal(parseo.numFacturas[0], 'F-2026/004');
  assert.equal(parseo.baseImponible, 80);
  assert.equal(parseo.totalIva, 16.8);
  assert.equal(parseo.totalFactura, 96.8);
  assert.equal(lecturaFiscalCuadra(parseo), true);
});
