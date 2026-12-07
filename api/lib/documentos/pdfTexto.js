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

/**
 * Agrupa los textos de pdfjs por altura y, dentro de cada fila, de izquierda
 * a derecha. El pegado por el orden del fichero mezcla las columnas.
 */
export function agruparItemsEnLineas(items, tolerancia = 2) {
  const utiles = [];
  for (const it of items || []) {
    const s = String(it?.str ?? '');
    if (!s.trim()) continue;
    const x = Number(it?.transform?.[4]);
    const y = Number(it?.transform?.[5]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    utiles.push({ x, y, s });
  }
  utiles.sort((a, b) => b.y - a.y || a.x - b.x);
  const grupos = [];
  for (const it of utiles) {
    const ultimo = grupos[grupos.length - 1];
    if (ultimo && Math.abs(ultimo.y - it.y) <= tolerancia) ultimo.items.push(it);
    else grupos.push({ y: it.y, items: [it] });
  }
  return grupos
    .map((g) =>
      g.items
        .sort((a, b) => a.x - b.x)
        .map((i) => i.s)
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim(),
    )
    .filter(Boolean);
}

/** Texto embebido de cada página (un elemento por página, en orden del fichero). */
export async function extraerTextoPdfPorPagina(pdfBuffer) {
  const { paginas } = await extraerTextoYLineasPdf(pdfBuffer);
  return paginas;
}

/** Texto en orden del fichero y, aparte, las filas visuales de cada página. */
export async function extraerTextoYLineasPdf(pdfBuffer) {
  const doc = await abrirPdf(pdfBuffer);
  const paginas = [];
  const lineas = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const tc = await page.getTextContent();
    paginas.push(tc.items.map((item) => item.str).join(' '));
    lineas.push(agruparItemsEnLineas(tc.items));
  }
  return { paginas, lineas };
}

/** Filas visuales de cada página, de arriba a abajo. */
export async function extraerLineasPdfPorPagina(pdfBuffer) {
  const { lineas } = await extraerTextoYLineasPdf(pdfBuffer);
  return lineas;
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
