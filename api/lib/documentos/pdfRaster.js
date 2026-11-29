/**
 * Rasterizado de páginas PDF a PNG (requiere @napi-rs/canvas + pdfjs-dist).
 */

async function abrirPdfParaRaster(pdfBuffer) {
  const { createCanvas } = await import('@napi-rs/canvas');
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');

  class NodeCanvasFactory {
    create(width, height) {
      const canvas = createCanvas(width, height);
      return { canvas, context: canvas.getContext('2d') };
    }
    reset(pair, width, height) {
      pair.canvas.width = width;
      pair.canvas.height = height;
    }
    destroy(pair) {
      pair.canvas.width = 0;
      pair.canvas.height = 0;
      pair.canvas = null;
      pair.context = null;
    }
  }

  const buf = Buffer.isBuffer(pdfBuffer) ? pdfBuffer : Buffer.from(pdfBuffer);
  const canvasFactory = new NodeCanvasFactory();
  const doc = await pdfjs.getDocument({
    data: new Uint8Array(buf),
    disableWorker: true,
    useSystemFonts: true,
    canvasFactory,
  }).promise;
  return { doc, createCanvas };
}

async function renderPaginaPng(doc, createCanvas, num, scale) {
  const page = await doc.getPage(num);
  const viewport = page.getViewport({ scale });
  const w = Math.ceil(viewport.width);
  const h = Math.ceil(viewport.height);
  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d');
  await page.render({ canvasContext: ctx, viewport }).promise;
  return canvas.toBuffer('image/png');
}

/**
 * Rasteriza páginas del PDF a PNG para OCR.
 * Devuelve hasta `maxPages` páginas desde la primera y, si el documento es
 * más largo e `incluirUltima` está activo, añade también la última página
 * (donde suelen ir los totales de facturas multipágina).
 * Si falla, registra el error y devuelve `[]`.
 */
export async function renderPdfPagesToPngBuffers(pdfBuffer, { maxPages = 1, incluirUltima = false } = {}) {
  try {
    const { doc, createCanvas } = await abrirPdfParaRaster(pdfBuffer);
    if (doc.numPages < 1) return [];

    const paginas = [];
    for (let i = 1; i <= Math.min(doc.numPages, maxPages); i++) paginas.push(i);
    if (incluirUltima && doc.numPages > maxPages) paginas.push(doc.numPages);

    const buffers = [];
    for (const num of paginas) {
      buffers.push(await renderPaginaPng(doc, createCanvas, num, 2));
    }
    return buffers;
  } catch (e) {
    console.error('[OCR] No se pudo rasterizar PDF para OCR:', e.message);
    return [];
  }
}

/** Rasteriza solo la página 1 (vista previa y zona OCR). */
export async function renderPdfFirstPageToPngBuffer(pdfBuffer) {
  const pages = await renderPdfPagesToPngBuffers(pdfBuffer, { maxPages: 1 });
  return pages[0] || null;
}

/**
 * Rasteriza todas las páginas de una en una y llama a `onPagina(num, png)`
 * (num empieza en 1) sin acumular los PNG. Lanza si el PDF o el callback fallan.
 * Devuelve el número de páginas.
 */
export async function recorrerPaginasPdfPng(pdfBuffer, onPagina, { escala = 2 } = {}) {
  const { doc, createCanvas } = await abrirPdfParaRaster(pdfBuffer);
  for (let num = 1; num <= doc.numPages; num++) {
    const png = await renderPaginaPng(doc, createCanvas, num, escala);
    await onPagina(num, png);
  }
  return doc.numPages;
}
