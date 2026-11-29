/**
 * Texto embebido de PDFs con pdfjs-dist (sin OCR).
 */

async function abrirPdf(pdfBuffer) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const buf = Buffer.isBuffer(pdfBuffer) ? pdfBuffer : Buffer.from(pdfBuffer);
  return pdfjs.getDocument({
    data: new Uint8Array(buf),
    disableWorker: true,
    useSystemFonts: true,
  }).promise;
}

/** Texto embebido de cada página (un elemento por página, en orden). */
export async function extraerTextoPdfPorPagina(pdfBuffer) {
  const doc = await abrirPdf(pdfBuffer);
  const paginas = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const tc = await page.getTextContent();
    paginas.push(tc.items.map((item) => item.str).join(' '));
  }
  return paginas;
}

/** Extrae el texto embebido de un PDF usando pdfjs-dist (sin necesidad de pdf-parse). */
export async function extractTextFromPdfWithPdfjs(pdfBuffer) {
  const paginas = await extraerTextoPdfPorPagina(pdfBuffer);
  return paginas.map((p) => p + '\n').join('');
}

/** Número de páginas del PDF. Lanza si el PDF está dañado o protegido. */
export async function contarPaginasPdf(pdfBuffer) {
  const doc = await abrirPdf(pdfBuffer);
  return doc.numPages;
}
