import { test } from 'node:test';
import assert from 'node:assert/strict';
import { jsPDF } from 'jspdf';
import {
  extraerTextoPdfPorPagina,
  extraerLineasPdfPorPagina,
  extractTextFromPdfWithPdfjs,
  contarPaginasPdf,
} from '../lib/documentos/pdfTexto.js';
import {
  renderPdfPagesToPngBuffers,
  renderPdfFirstPageToPngBuffer,
  recorrerPaginasPdfPng,
} from '../lib/documentos/pdfRaster.js';

const PNG_FIRMA = Buffer.from([0x89, 0x50, 0x4e, 0x47]);

function pdfDosPaginas() {
  const doc = new jsPDF();
  doc.text('ALBARAN 1001 proveedor uno', 20, 20);
  doc.text('segunda linea', 20, 30);
  doc.addPage();
  doc.text('ALBARAN 1002 proveedor dos', 20, 20);
  return Buffer.from(doc.output('arraybuffer'));
}

const esPng = (b) => Buffer.isBuffer(b) && b.subarray(0, 4).equals(PNG_FIRMA);

test('texto por página: 2 elementos que unidos dan el texto completo', async () => {
  const pdf = pdfDosPaginas();
  const paginas = await extraerTextoPdfPorPagina(pdf);
  assert.equal(paginas.length, 2);
  assert.match(paginas[0], /ALBARAN 1001/);
  assert.match(paginas[1], /ALBARAN 1002/);
  const completo = await extractTextFromPdfWithPdfjs(pdf);
  assert.equal(paginas.map((p) => p + '\n').join(''), completo);
});

test('las filas visuales no mezclan dos líneas de la misma página', async () => {
  const lineas = await extraerLineasPdfPorPagina(pdfDosPaginas());
  assert.equal(lineas.length, 2);
  assert.ok(lineas[0].some((l) => /ALBARAN 1001/.test(l)));
  assert.ok(lineas[0].some((l) => /segunda linea/.test(l)));
  assert.equal(lineas[0].some((l) => /ALBARAN 1001/.test(l) && /segunda linea/.test(l)), false);
});

test('contarPaginasPdf = 2 y lanza con un buffer inválido', async () => {
  assert.equal(await contarPaginasPdf(pdfDosPaginas()), 2);
  await assert.rejects(() => contarPaginasPdf(Buffer.from('no es un pdf')));
});

test('renderPdfPagesToPngBuffers: 1 PNG por defecto, 2 con maxPages amplio', async () => {
  const pdf = pdfDosPaginas();
  const porDefecto = await renderPdfPagesToPngBuffers(pdf);
  assert.equal(porDefecto.length, 1);
  assert.ok(esPng(porDefecto[0]));
  const soloUltima = await renderPdfPagesToPngBuffers(pdf, { maxPages: 0, incluirUltima: true });
  assert.equal(soloUltima.length, 1);
  assert.ok(esPng(soloUltima[0]));
  const todas = await renderPdfPagesToPngBuffers(pdf, { maxPages: Infinity });
  assert.equal(todas.length, 2);
  assert.ok(todas.every(esPng));
  const conUltima = await renderPdfPagesToPngBuffers(pdf, { maxPages: 1, incluirUltima: true });
  assert.equal(conUltima.length, 2);
  assert.ok(esPng(await renderPdfFirstPageToPngBuffer(pdf)));
  assert.deepEqual(await renderPdfPagesToPngBuffers(Buffer.from('no es un pdf')), []);
});

test('recorrerPaginasPdfPng: una llamada por página y lanza con un buffer inválido', async () => {
  const llamadas = [];
  const total = await recorrerPaginasPdfPng(pdfDosPaginas(), async (num, png) => {
    llamadas.push(num);
    assert.ok(esPng(png));
  });
  assert.equal(total, 2);
  assert.deepEqual(llamadas, [1, 2]);
  await assert.rejects(() => recorrerPaginasPdfPng(Buffer.from('no es un pdf'), async () => {}));
});

test('recorrerPaginasPdfPng: el lado mayor no pasa de ladoMax', async () => {
  const lados = [];
  await recorrerPaginasPdfPng(pdfDosPaginas(), async (_num, png) => {
    // Ancho y alto de la cabecera IHDR del PNG.
    lados.push(Math.max(png.readUInt32BE(16), png.readUInt32BE(20)));
  }, { ladoMax: 300 });
  assert.ok(lados.every((l) => l <= 300), `lados: ${lados}`);
  const grandes = [];
  await recorrerPaginasPdfPng(pdfDosPaginas(), async (_num, png) => {
    grandes.push(Math.max(png.readUInt32BE(16), png.readUInt32BE(20)));
  });
  assert.ok(grandes.every((l) => l > 300 && l <= 2500), `lados: ${grandes}`);
});
