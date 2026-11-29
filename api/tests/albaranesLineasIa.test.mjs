/**
 * Líneas de albarán con IA: validador de la respuesta y llamada con la IA
 * simulada (nunca se llama a OpenAI).
 */

import test, { afterEach } from 'node:test';
import { strict as assert } from 'node:assert';

process.env.AWS_REGION = process.env.AWS_REGION || 'eu-west-3';

const { docClient, tables } = await import('../lib/db.js');
const { crearDynamoMemoria } = await import('./dynamoMemoria.mjs');
const {
  MAX_LINEAS,
  MAX_PAGINAS_IA,
  fijarIaLineas,
  leerLineasConIa,
  validarRespuestaLineas,
} = await import('../lib/albaranes/lineasIa.js');

const db = crearDynamoMemoria();
db.crearTabla(tables.ajustes, { hashKey: 'PK', rangeKey: 'SK' });
db.instalar(docClient);

let restaurar = null;
afterEach(() => {
  restaurar?.();
  restaurar = null;
});

async function pngBlanco() {
  const sharp = (await import('sharp')).default;
  return sharp({ create: { width: 40, height: 60, channels: 3, background: '#ffffff' } }).png().toBuffer();
}

test('validador: normaliza números con coma y descarta líneas vacías', () => {
  const r = validarRespuestaLineas(JSON.stringify({
    lineas: [
      { descripcion: '  Tomate   triturado ', cantidad: '2', precio: '6,40', importe: '12,80' },
      { descripcion: 'Aceite', cantidad: 1, precio: 25, importe: 25 },
      { descripcion: '', cantidad: null, precio: null, importe: null },
      { descripcion: null, cantidad: 3, precio: null, importe: null },
      'basura',
      { descripcion: 'Caja', cantidad: '1.234,5', precio: 'abc', importe: null },
    ],
    totales: { base: '37,80', iva: 3.78, total: '41.58' },
  }));
  assert.equal(r.ok, true);
  assert.deepEqual(r.lineas, [
    { descripcionLeida: 'Tomate triturado', cantidadLeida: 2, precioLeido: 6.4, importeLeido: 12.8 },
    { descripcionLeida: 'Aceite', cantidadLeida: 1, precioLeido: 25, importeLeido: 25 },
    { descripcionLeida: null, cantidadLeida: 3, precioLeido: null, importeLeido: null },
    { descripcionLeida: 'Caja', cantidadLeida: 1234.5, precioLeido: null, importeLeido: null },
  ]);
  assert.deepEqual(r.totales, { base: 37.8, iva: 3.78, total: 41.58 });
});

test('validador: rechaza lo que no es la forma pedida', () => {
  assert.equal(validarRespuestaLineas('no es json').ok, false);
  assert.equal(validarRespuestaLineas('[]').ok, false);
  assert.equal(validarRespuestaLineas('{"items":[]}').ok, false);
  const sinTotales = validarRespuestaLineas('{"lineas":[],"totales":{"base":null}}');
  assert.equal(sinTotales.ok, true);
  assert.equal(sinTotales.totales, null);
});

test('validador: corta en el máximo de líneas', () => {
  const lineas = Array.from({ length: MAX_LINEAS + 5 }, (_, i) => ({ descripcion: `L${i}`, cantidad: 1 }));
  assert.equal(validarRespuestaLineas(JSON.stringify({ lineas })).lineas.length, MAX_LINEAS);
});

test('IA no disponible: no llama y devuelve no_disponible', async () => {
  let llamadas = 0;
  restaurar = fijarIaLineas({ disponible: () => false, chat: async () => { llamadas += 1; } });
  const r = await leerLineasConIa([await pngBlanco()]);
  assert.deepEqual(r, { ok: false, motivo: 'no_disponible', recortadas: false });
  assert.equal(llamadas, 0);
});

test('IA disponible: manda como mucho 4 imágenes JPEG con el modelo de lectura', async () => {
  const peticiones = [];
  restaurar = fijarIaLineas({
    disponible: () => true,
    chat: async (opts) => {
      peticiones.push(opts);
      return { text: '{"lineas":[{"descripcion":"Aceite","cantidad":1,"precio":25,"importe":25}],"totales":null}', model: 'modelo-falso' };
    },
  });
  const png = await pngBlanco();
  const r = await leerLineasConIa(Array(MAX_PAGINAS_IA + 2).fill(png), { textoApoyo: 'Aceite 1 25,00' });
  assert.equal(r.ok, true);
  assert.equal(r.recortadas, true);
  assert.equal(r.lineas.length, 1);
  assert.equal(peticiones.length, 1);
  assert.equal(peticiones[0].imagenes.length, MAX_PAGINAS_IA);
  assert.match(peticiones[0].imagenes[0].url, /^data:image\/jpeg;base64,/);
  assert.equal(peticiones[0].responseFormat, 'json_object');
  assert.ok(peticiones[0].model);
  assert.match(peticiones[0].user, /Aceite 1 25,00/);
});

test('IA que falla o responde mal: fallo, sin lanzar', async () => {
  const png = await pngBlanco();
  restaurar = fijarIaLineas({ disponible: () => true, chat: async () => { throw new Error('timeout'); } });
  assert.deepEqual(await leerLineasConIa([png]), { ok: false, motivo: 'fallo', recortadas: false });
  restaurar();
  restaurar = fijarIaLineas({ disponible: () => true, chat: async () => ({ text: 'no json' }) });
  assert.deepEqual(await leerLineasConIa([png]), { ok: false, motivo: 'fallo', recortadas: false });
});
