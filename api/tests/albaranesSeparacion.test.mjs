/**
 * Separación de un lote en albaranes: datos por página, agrupación y
 * validación de la separación que manda el usuario.
 */

import test from 'node:test';
import { strict as assert } from 'node:assert';
import {
  agruparPaginas,
  datosPagina,
  loteEditable,
  paginasQuitadas,
  todasLasPaginas,
  validarNuevaSeparacion,
} from '../lib/albaranes/separacion.js';

const p = (archivo, pagina, cif = null, numero = null) => ({ archivo, pagina, cif, numero });
const refs = (g) => g.paginas.map((r) => `${r.archivo}:${r.pagina}`);

test('datosPagina lee CIF, nº y fecha; null en lo que falta', () => {
  const d = datosPagina('DISTRIBUCIONES SUR, S.L.\nCIF: B18123456\nAlbarán nº 4410\nFecha albarán: 12/11/2026');
  assert.equal(d.cif, 'B18123456');
  assert.equal(d.numero, '4410');
  assert.equal(d.fecha, '2026-11-12');
  assert.deepEqual(datosPagina(''), { cif: null, numero: null, fecha: null });
});

test('agrupar: nº distinto abre albarán; página sin datos se une a la anterior', () => {
  const grupos = agruparPaginas([
    p(0, 1, 'B18123456', '100'),
    p(0, 2),
    p(0, 3, 'B18123456', '101'),
    p(0, 4, null, '101'),
  ]);
  assert.deepEqual(grupos.map(refs), [['0:1', '0:2'], ['0:3', '0:4']]);
});

test('agrupar: CIF distinto abre albarán aunque no haya nº', () => {
  const grupos = agruparPaginas([p(0, 1, 'B18123456'), p(0, 2, 'A28000001'), p(0, 3)]);
  assert.deepEqual(grupos.map(refs), [['0:1'], ['0:2', '0:3']]);
});

test('agrupar: un grupo sin nº adopta el de la primera página que lo trae', () => {
  const grupos = agruparPaginas([p(0, 1), p(0, 2, null, '7'), p(0, 3, null, '7'), p(0, 4, null, '8')]);
  assert.deepEqual(grupos.map(refs), [['0:1', '0:2', '0:3'], ['0:4']]);
  assert.equal(grupos[0].numero, '7');
});

function lote(separacion, estado = 'separado') {
  return {
    loteId: 'l1',
    estado,
    archivos: [{ paginas: 3 }, { paginas: 1 }],
    separacion,
  };
}
const alb = (albaranId, paginas, estado = 'para_revisar', extra = {}) => ({ albaranId, paginas, estado, ...extra });

test('todasLasPaginas y paginasQuitadas', () => {
  const l = lote([{ albaranId: 'a', paginas: [{ archivo: 0, pagina: 1 }, { archivo: 0, pagina: 2 }] }]);
  assert.equal(todasLasPaginas(l).length, 4);
  assert.deepEqual(paginasQuitadas(l), [{ archivo: 0, pagina: 3 }, { archivo: 1, pagina: 1 }]);
});

test('loteEditable: separado, todos editables y sin error de separación', () => {
  const a = alb('a', []);
  assert.equal(loteEditable(lote([]), [a]), true);
  assert.equal(loteEditable(lote([], 'separando'), [a]), false);
  assert.equal(loteEditable(lote([]), [a, alb('b', [], 'leyendo')]), false);
  assert.equal(loteEditable(lote([]), [alb('b', [], 'error_lectura', { faseError: 'separacion' })]), false);
  assert.equal(loteEditable(lote([]), [alb('b', [], 'error_lectura', { faseError: 'lectura' })]), true);
});

test('validarNuevaSeparacion: sin cambios, cambiados, nuevos, borrados y quitadas', () => {
  const pa = [{ archivo: 0, pagina: 1 }, { archivo: 0, pagina: 2 }];
  const pb = [{ archivo: 0, pagina: 3 }];
  const pc = [{ archivo: 1, pagina: 1 }];
  const l = lote([{ albaranId: 'a', paginas: pa }, { albaranId: 'b', paginas: pb }, { albaranId: 'c', paginas: pc }]);
  const actuales = [alb('a', pa), alb('b', pb), alb('c', pc)];

  const r = validarNuevaSeparacion(l, actuales, [
    { albaranId: 'a', paginas: [{ archivo: 0, pagina: 1 }] },
    { albaranId: null, paginas: [{ archivo: 0, pagina: 2 }] },
    { albaranId: 'b', paginas: pb },
  ]);
  assert.deepEqual(r.sinCambios, ['b']);
  assert.deepEqual(r.cambiados, ['a']);
  assert.deepEqual(r.nuevos, [1]);
  assert.deepEqual(r.borrados, ['c']);
  assert.deepEqual(r.quitadas, [{ archivo: 1, pagina: 1 }]);
});

test('validarNuevaSeparacion: rechazos', () => {
  const pa = [{ archivo: 0, pagina: 1 }];
  const l = lote([{ albaranId: 'a', paginas: pa }]);
  const actuales = [alb('a', pa)];
  const falla = (grupos, status, patron, albs = actuales, lt = l) => assert.throws(
    () => validarNuevaSeparacion(lt, albs, grupos),
    (err) => err.status === status && patron.test(err.message),
  );
  falla([], 400, /al menos un albarán/);
  falla([{ albaranId: 'a', paginas: [] }], 400, /al menos una página/);
  falla([{ albaranId: 'a', paginas: [{ archivo: 0, pagina: 9 }] }], 400, /no existe/);
  falla([{ albaranId: 'a', paginas: [{ archivo: 5, pagina: 1 }] }], 400, /no existe/);
  falla([{ albaranId: 'a', paginas: pa }, { albaranId: null, paginas: pa }], 400, /dos albaranes/);
  falla([{ albaranId: 'otro', paginas: pa }], 400, /no es de este lote/);
  falla([{ albaranId: 'a', paginas: pa }, { albaranId: 'a', paginas: [{ archivo: 0, pagina: 2 }] }], 400, /dos veces/);
  falla([{ albaranId: 'a', paginas: pa }], 409, /no se puede editar/, [alb('a', pa, 'leyendo')]);
  falla([{ albaranId: 'a', paginas: pa }], 409, /no se puede editar/, actuales, lote(l.separacion, 'separando'));
});
