import { createRequire } from 'module';

// Sin desestructurar: los tests sustituyen Tesseract.createWorker antes de importar el router.
const Tesseract = createRequire(import.meta.url)('tesseract.js');

/**
 * Worker Tesseract compartido: crear/terminar uno por petición añadía varios
 * segundos por documento en el registro masivo. Se serializan los trabajos
 * con una cola simple y, si el worker falla, se descarta para recrearlo.
 */
let tesseractWorkerPromise = null;
let tesseractWorkerReady = false;
let tesseractQueue = Promise.resolve();

/** True cuando el worker Tesseract terminó de cargar (spa+eng). */
export function isTesseractWorkerReady() {
  return tesseractWorkerReady;
}

/** Precarga el worker Tesseract en segundo plano (evita timeout en la 1ª factura escaneada). */
export function prewarmTesseractWorker() {
  if (tesseractWorkerReady && tesseractWorkerPromise) {
    return tesseractWorkerPromise;
  }
  if (tesseractWorkerPromise) return tesseractWorkerPromise;
  tesseractWorkerPromise = Tesseract.createWorker('spa+eng')
    .then((worker) => {
      tesseractWorkerReady = true;
      return worker;
    })
    .catch((e) => {
      tesseractWorkerPromise = null;
      tesseractWorkerReady = false;
      console.warn('[OCR] Precarga Tesseract falló:', e.message);
      throw e;
    });
  return tesseractWorkerPromise;
}

export async function ocrWithTesseract(imageBuffer) {
  const run = async () => {
    try {
      if (!tesseractWorkerPromise) {
        tesseractWorkerPromise = Tesseract.createWorker('spa+eng').then((worker) => {
          tesseractWorkerReady = true;
          return worker;
        });
      }
      const worker = await tesseractWorkerPromise;
      const { data } = await worker.recognize(imageBuffer);
      return data.text || '';
    } catch (e) {
      const pendiente = tesseractWorkerPromise;
      tesseractWorkerPromise = null;
      tesseractWorkerReady = false;
      try {
        const w = await pendiente;
        await w?.terminate();
      } catch { /* worker ya roto */ }
      throw e;
    }
  };
  const p = tesseractQueue.then(run, run);
  tesseractQueue = p.then(() => {}, () => {});
  return p;
}
