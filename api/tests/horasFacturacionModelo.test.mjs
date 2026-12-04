/**
 * Horas por facturación — cálculos puros de la pantalla (RR. HH.).
 * Fijan el comportamiento actual antes del rediseño: el modelo no depende de React.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  acumularResultados,
  diasDelRango,
  filaLocalHoras,
  formatEur,
  formatFecha,
  formatHoras,
  horasPosiblesDe,
  importeAPersonal,
  ratioPersonalDe,
  resumenFranjasDe,
  validarRangoFechas,
} from '../../app/components/rrhh/horas-facturacion/modelo.ts';

const local = (id, extra = {}) => ({
  localId: id,
  nombre: id,
  comparativa: 0,
  real: 0,
  minutosCuadrante: null,
  ratioPersonal: null,
  tieneAgora: true,
  tieneFactorial: true,
  ...extra,
});

test('ratioPersonalDe: vacío, cero o inválido es null; admite coma decimal', () => {
  assert.equal(ratioPersonalDe({}), null);
  assert.equal(ratioPersonalDe({ ratio_personal: '' }), null);
  assert.equal(ratioPersonalDe({ ratio_personal: '0' }), null);
  assert.equal(ratioPersonalDe({ ratio_personal: 'abc' }), null);
  assert.equal(ratioPersonalDe({ ratio_personal: '12,5' }), 12.5);
  assert.equal(ratioPersonalDe({ ratio_personal: 30 }), 30);
});

test('importeAPersonal y horasPosiblesDe: comparativa × ratio% ÷ €/hora', () => {
  assert.equal(importeAPersonal(10000, 30), 3000);
  assert.equal(importeAPersonal(10000, null), null);
  assert.equal(importeAPersonal(10000, 0), null);
  assert.equal(horasPosiblesDe(10000, 30, 15), 200);
  assert.equal(horasPosiblesDe(10000, null, 15), null);
  assert.equal(horasPosiblesDe(10000, 30, 0), null);
});

test('filaLocalHoras: delta = posibles − cuadrante y solo existe si hay ambos', () => {
  const f = filaLocalHoras(local('A', { comparativa: 10000, ratioPersonal: 30, minutosCuadrante: 180 * 60 }), 15);
  assert.equal(f.horasPosibles, 200);
  assert.equal(f.horasCuadradas, 180);
  assert.equal(f.delta, 20);
  assert.equal(f.costeHora, 15);

  const sinFactorial = filaLocalHoras(local('B', { comparativa: 10000, ratioPersonal: 30, tieneFactorial: false }), 15);
  assert.equal(sinFactorial.horasCuadradas, null);
  assert.equal(sinFactorial.delta, null);

  const sinRatio = filaLocalHoras(local('C', { comparativa: 10000, minutosCuadrante: 600 }), 15);
  assert.equal(sinRatio.horasPosibles, null);
  assert.equal(sinRatio.delta, null);

  assert.equal(filaLocalHoras(local('D'), 0).costeHora, null);
});

test('acumularResultados: suma importes y horas posibles solo de locales con ratio', () => {
  const coste = () => 15;
  const total = acumularResultados(
    [
      local('A', { comparativa: 10000, real: 9000, ratioPersonal: 30, minutosCuadrante: 120 * 60 }),
      local('B', { comparativa: 6000, real: 5000, ratioPersonal: 25, minutosCuadrante: 60 * 60 }),
      local('C', { comparativa: 4000, real: 3500, ratioPersonal: null, minutosCuadrante: 30 * 60 }),
    ],
    coste,
  );
  assert.equal(total.comparativa, 20000);
  assert.equal(total.real, 17500);
  assert.equal(total.importePersonal, 3000 + 1500);
  assert.equal(total.horasPosibles, 200 + 100);
  // Comportamiento actual: el cuadrante suma TODOS los locales con Factorial.
  assert.equal(total.horasCuadradas, 120 + 60 + 30);
});

test('acumularResultados: sin ningún dato válido devuelve null, no 0', () => {
  const total = acumularResultados([local('A', { comparativa: 100, tieneFactorial: false })], () => 15);
  assert.equal(total.importePersonal, null);
  assert.equal(total.horasPosibles, null);
  assert.equal(total.horasCuadradas, null);
});

test('validarRangoFechas y diasDelRango', () => {
  assert.equal(validarRangoFechas('2026-12-01', '2026-12-31'), null);
  assert.match(validarRangoFechas('01/12/2026', '2026-12-31'), /Revisa las fechas/);
  assert.match(validarRangoFechas('2026-12-31', '2026-12-01'), /anterior o igual/);
  assert.deepEqual(diasDelRango('2026-12-30', '2027-01-02'), ['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
  assert.equal(diasDelRango('2026-12-01', '2026-12-01').length, 1);
});

test('formatos: euros, horas y fecha en español', () => {
  assert.equal(formatHoras(null), '—');
  assert.match(formatHoras(1177), /^1\.?177 h$/);
  assert.equal(formatHoras(12.34), '12,3 h');
  assert.match(formatEur(1234.5), /1\.?234,50 €$/);
  assert.equal(formatFecha('2026-12-04'), '04/12/2026');
});

test('resumenFranjasDe: suma por franja y total null si no hay horas válidas', () => {
  const dia = (fecha, celdas) => ({
    fecha,
    fechaComparacion: fecha,
    celdas,
    totalComparativa: 0,
    totalHorasPosibles: null,
  });
  const resumen = resumenFranjasDe(
    [
      {
        localId: 'A',
        nombre: 'A',
        ratioPersonal: 30,
        tieneAgora: true,
        dias: [
          dia('2026-12-01', [
            { comparativa: 100, real: 90, horasPosibles: 2 },
            { comparativa: 50, real: 40, horasPosibles: 1 },
          ]),
          dia('2026-12-02', [
            { comparativa: 200, real: 0, horasPosibles: 4 },
            { comparativa: 0, real: 0, horasPosibles: 0 },
          ]),
        ],
      },
      {
        localId: 'B',
        nombre: 'B',
        ratioPersonal: null,
        tieneAgora: true,
        dias: [dia('2026-12-01', [{ comparativa: 10, real: 0, horasPosibles: null }, { comparativa: 5, real: 0, horasPosibles: null }])],
      },
    ],
    ['Mañana', 'Tarde'],
  );
  assert.deepEqual(resumen[0].horasPorFranja, [6, 1]);
  assert.deepEqual(resumen[0].compPorFranja, [300, 50]);
  assert.equal(resumen[0].totalHoras, 7);
  assert.equal(resumen[1].totalHoras, null);
  assert.equal(resumenFranjasDe(null, ['x']), null);
  assert.equal(resumenFranjasDe([], []), null);
});
