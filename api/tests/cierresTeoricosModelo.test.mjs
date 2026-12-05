/**
 * Cierres teóricos (Cajas), lógica pura del front: rango pedido al servidor y
 * comprobaciones de colisión al mover o cambiar una fecha.
 */

import test from 'node:test';
import { strict as assert } from 'node:assert';
import {
  MAX_DIAS_RANGO,
  MENSAJE_COLISION_DESTINO,
  checkEditCollision,
  checkShiftDayCollisions,
  ordenarParaRetroceder,
  rangoDosMesesEnCurso,
  stableRowId,
  urlCierres,
  urlCierresDelDia,
  validarRangoCierres,
} from '../../app/components/cajas/cierres-teoricos/modelo.ts';

const cierre = (pk, dia, pos = '1', numero = '1') => ({
  PK: pk,
  SK: `${dia}#${pos}#${numero}`,
  BusinessDay: dia,
  PosId: pos,
  Number: numero,
});

// ─── Rango por defecto ───

test('rango por defecto: del día 1 del mes anterior al último día del mes actual', () => {
  assert.deepEqual(rangoDosMesesEnCurso('2026-12-05'), { desde: '2026-11-01', hasta: '2026-12-31' });
  assert.deepEqual(rangoDosMesesEnCurso('2026-03-01'), { desde: '2026-02-01', hasta: '2026-03-31' });
  assert.deepEqual(rangoDosMesesEnCurso('2026-04-30'), { desde: '2026-03-01', hasta: '2026-04-30' });
});

test('rango por defecto: cruza el año y respeta febrero bisiesto', () => {
  assert.deepEqual(rangoDosMesesEnCurso('2026-01-15'), { desde: '2025-12-01', hasta: '2026-01-31' });
  assert.deepEqual(rangoDosMesesEnCurso('2028-02-10'), { desde: '2028-01-01', hasta: '2028-02-29' });
});

test('el rango por defecto es siempre válido y cabe en el límite', () => {
  for (const hoy of ['2026-01-01', '2026-03-31', '2026-07-31', '2026-12-31', '2028-02-29']) {
    const { desde, hasta } = rangoDosMesesEnCurso(hoy);
    assert.equal(validarRangoCierres(desde, hasta), null, hoy);
  }
});

// ─── Validación y petición ───

test('validarRangoCierres rechaza vacío, mal formado, invertido y de más de un año', () => {
  assert.equal(validarRangoCierres('2026-10-01', '2026-10-31'), null);
  assert.equal(validarRangoCierres('2026-10-01', '2026-10-01'), null);
  assert.ok(validarRangoCierres('', '2026-10-31'));
  assert.ok(validarRangoCierres('2026-10-01', ''));
  assert.ok(validarRangoCierres('2026-02-30', '2026-03-01'));
  assert.ok(validarRangoCierres('01/10/2026', '31/10/2026'));
  assert.ok(validarRangoCierres('2026-10-31', '2026-10-01'));
  assert.equal(MAX_DIAS_RANGO, 366);
  assert.equal(validarRangoCierres('2025-01-01', '2026-01-02'), null);
  assert.equal(validarRangoCierres('2025-01-01', '2026-01-03'), 'El rango no puede superar un año.');
});

test('urlCierres: con un local pide solo ese; con varios o ninguno pide todos', () => {
  const base = '/api/agora/closeouts?desde=2026-11-01&hasta=2026-12-31';
  assert.equal(urlCierres('2026-11-01', '2026-12-31', []), base);
  assert.equal(urlCierres('2026-11-01', '2026-12-31', ['101']), `${base}&workplaceId=101`);
  assert.equal(urlCierres('2026-11-01', '2026-12-31', ['101', '202']), base);
  assert.equal(urlCierres('2026-11-01', '2026-12-31', ['101', '202', '303']), base);
});

test('urlCierres: varios locales distintos dan la misma petición (no se vuelve a pedir)', () => {
  assert.equal(urlCierres('2026-11-01', '2026-12-31', ['1', '2']), urlCierres('2026-11-01', '2026-12-31', ['1', '2', '3']));
  assert.notEqual(urlCierres('2026-11-01', '2026-12-31', ['1']), urlCierres('2026-11-01', '2026-12-31', ['2']));
});

test('urlCierres: rango inválido no genera petición; el código del local se escapa', () => {
  assert.equal(urlCierres('', '2026-12-31', []), null);
  assert.equal(urlCierres('2026-12-31', '2026-11-01', ['101']), null);
  assert.equal(urlCierres('2024-01-01', '2026-12-31', []), null);
  assert.ok(urlCierres('2026-11-01', '2026-12-31', ['a&b=1']).endsWith('workplaceId=a%26b%3D1'));
});

test('urlCierresDelDia pide un día y un local', () => {
  assert.equal(
    urlCierresDelDia('2026-11-30', '101'),
    '/api/agora/closeouts?businessDay=2026-11-30&workplaceId=101',
  );
});

// ─── Colisiones al mover con «−1 día» ───

test('−1 día: si el destino ya existe, bloquea (esté o no dentro del rango cargado)', () => {
  const mover = cierre('101', '2026-12-01');
  // El servidor devuelve los cierres del 30 de noviembre, aunque el rango cargado empiece el 1 de diciembre.
  const enDestino = [cierre('101', '2026-11-30')];
  assert.equal(checkShiftDayCollisions([mover], enDestino), MENSAJE_COLISION_DESTINO);
});

test('−1 día: si el destino está libre, deja mover', () => {
  const mover = cierre('101', '2026-12-01');
  assert.equal(checkShiftDayCollisions([mover], []), null);
  // Otro local, otra TPV u otro número en el día de destino no chocan.
  assert.equal(checkShiftDayCollisions([mover], [cierre('202', '2026-11-30')]), null);
  assert.equal(checkShiftDayCollisions([mover], [cierre('101', '2026-11-30', '2')]), null);
  assert.equal(checkShiftDayCollisions([mover], [cierre('101', '2026-11-30', '1', '2')]), null);
});

test('−1 día: el destino ocupado por otro cierre también marcado no bloquea', () => {
  const a = cierre('101', '2026-12-02');
  const b = cierre('101', '2026-12-01');
  assert.equal(checkShiftDayCollisions([a, b], [b]), null);
});

test('−1 día: dos marcados que acabarían en el mismo sitio bloquean', () => {
  const sinTpv1 = { PK: '101', SK: '2026-12-01#1', BusinessDay: '2026-12-01', Number: '1' };
  const sinTpv2 = { PK: '101', SK: '2026-12-01#1', BusinessDay: '2026-12-01', Number: '1', PosId: '0' };
  assert.match(checkShiftDayCollisions([sinTpv1, sinTpv2], []), /Varios registros/);
});

test('−1 día: sin selección o sin fecha válida da aviso', () => {
  assert.equal(checkShiftDayCollisions([], []), 'No hay registros seleccionados.');
  assert.match(checkShiftDayCollisions([{ PK: '101', SK: 'x' }], []), /fecha de negocio válida/);
});

test('−1 día: se mueve del día más antiguo al más reciente para no pisar al siguiente', () => {
  const dia2 = cierre('101', '2026-12-02');
  const dia1 = cierre('101', '2026-12-01');
  const dia3 = cierre('101', '2026-12-03');
  const orden = ordenarParaRetroceder([dia3, dia1, dia2]).map((i) => i.BusinessDay);
  assert.deepEqual(orden, ['2026-12-01', '2026-12-02', '2026-12-03']);
  // No altera el arreglo original.
  const original = [dia2, dia1];
  ordenarParaRetroceder(original);
  assert.deepEqual(original.map((i) => i.BusinessDay), ['2026-12-02', '2026-12-01']);
});

// ─── Colisiones al editar la fecha ───

test('editar: el destino ocupado por otro cierre bloquea con el mismo aviso', () => {
  const editando = cierre('101', '2026-12-01');
  const ocupante = cierre('101', '2026-11-30');
  assert.equal(checkEditCollision(editando, '101', ocupante.SK, [ocupante]), MENSAJE_COLISION_DESTINO);
});

test('editar: destino libre, o el ocupante es el propio cierre, no bloquea', () => {
  const editando = cierre('101', '2026-12-01');
  assert.equal(checkEditCollision(editando, '101', '2026-11-30#1#1', []), null);
  assert.equal(checkEditCollision(editando, '101', '2026-11-30#1#1', [cierre('202', '2026-11-30')]), null);
  assert.equal(checkEditCollision(editando, '101', editando.SK, [editando]), null);
  assert.equal(stableRowId(editando), JSON.stringify(['101', '2026-12-01#1#1']));
});
