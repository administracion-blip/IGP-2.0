/**
 * Horas por facturación — cálculos puros de la pantalla (RR. HH.).
 * Fijan el comportamiento actual antes del rediseño: el modelo no depende de React.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  acumularResultados,
  contarAgrupacionesActivas,
  diasDelRango,
  filaLocalHoras,
  formatEur,
  formatFecha,
  formatHoras,
  fechasHanCambiado,
  fmtEur,
  fmtHoras,
  fmtMargen,
  horasPosiblesDe,
  importeAPersonal,
  maximoHorasFranjas,
  minutosCuadranteDe,
  numeroEs,
  proporcionBarra,
  ratioPersonalDe,
  resumenFiltrosMovil,
  resumenFranjasDe,
  resumenMargen,
  resumenSeleccionLocales,
  textoAvisoCorto,
  textoAvisoExcluidos,
  textoRangoCorto,
  textoMargen,
  tonoCalor,
  tonoMargen,
  validarRangoFechas,
} from '../../app/components/rrhh/horas-facturacion/modelo.ts';

const local = (id, extra = {}) => ({
  localId: id,
  nombre: id,
  comparativa: 0,
  real: 0,
  minutosCuadrante: null,
  cuadranteSinDato: false,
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

test('minutosCuadranteDe: sin Factorial o sin dato no es 0 h', () => {
  const m = new Map([['A', 0], ['B', 120]]);
  assert.deepEqual(minutosCuadranteDe(true, 'A', m), { minutos: 0, sinDato: false });
  assert.deepEqual(minutosCuadranteDe(true, 'B', m), { minutos: 120, sinDato: false });
  assert.deepEqual(minutosCuadranteDe(true, 'Z', m), { minutos: null, sinDato: true });
  assert.deepEqual(minutosCuadranteDe(false, 'A', m), { minutos: null, sinDato: false });
});

test('resumenMargen: posibles, cuadrante y margen cuentan los mismos locales', () => {
  const r = resumenMargen(
    [
      local('A', { comparativa: 10000, ratioPersonal: 30, minutosCuadrante: 120 * 60 }),
      local('B', { comparativa: 6000, ratioPersonal: 25, minutosCuadrante: 60 * 60 }),
      // Sin ratio: tiene cuadrante, pero no entra; se informa aparte.
      local('C', { comparativa: 4000, ratioPersonal: null, minutosCuadrante: 30 * 60 }),
      local('D', { comparativa: 3000, ratioPersonal: 30, tieneFactorial: false }),
      local('E', { comparativa: 2000, ratioPersonal: 30, cuadranteSinDato: true }),
    ],
    () => 15,
  );
  assert.equal(r.nLocalesEnMargen, 2);
  assert.equal(r.facturadoComparativa, 16000);
  assert.equal(r.horasPosibles, 300);
  assert.equal(r.horasCuadrante, 180);
  assert.equal(r.margen, 120);
  assert.equal(r.horasFueraDelMargen, 30);
  assert.deepEqual(
    r.excluidos.map((e) => [e.localId, e.motivo]),
    [['C', 'sin_ratio'], ['D', 'sin_factorial'], ['E', 'sin_dato_cuadrante']],
  );
});

test('resumenMargen: sin locales válidos todo es null; sin coste el local queda fuera', () => {
  const r = resumenMargen([local('A', { comparativa: 100, ratioPersonal: 30, minutosCuadrante: 60 })], () => 0);
  assert.equal(r.horasPosibles, null);
  assert.equal(r.margen, null);
  assert.equal(r.excluidos[0].motivo, 'sin_coste');
});

test('textoAvisoExcluidos: un motivo por frase con los locales', () => {
  const t = textoAvisoExcluidos([
    { localId: 'A', nombre: 'Alfa', motivo: 'sin_ratio' },
    { localId: 'B', nombre: 'Beta', motivo: 'sin_ratio' },
    { localId: 'C', nombre: 'Gama', motivo: 'sin_factorial' },
  ]);
  assert.match(t, /Sin «Ratio personal \(%\)»: Alfa, Beta\./);
  assert.match(t, /Sin Factorial configurado: Gama\./);
  assert.match(t, /No entran en el margen\.$/);
});

test('tonoMargen y textoMargen: verde, rojo, gris y sin dato', () => {
  assert.equal(tonoMargen(12), 'positivo');
  assert.equal(tonoMargen(-3), 'negativo');
  assert.equal(tonoMargen(0), 'neutro');
  assert.equal(tonoMargen(0.04), 'neutro');
  assert.equal(tonoMargen(null), 'sin_dato');
  assert.equal(textoMargen(1177), 'Aún caben 1.177 horas sin pasarse');
  assert.equal(textoMargen(1), 'Aún caben 1 hora sin pasarse');
  assert.equal(textoMargen(-4.5), 'Te pasas 4,5 horas');
  assert.equal(textoMargen(0), 'Justo las horas posibles');
  assert.equal(textoMargen(null), 'Sin dato para calcular el margen');
});

test('proporcionBarra: tope 100 % y rojo si se pasa', () => {
  assert.deepEqual(proporcionBarra(50, 100), { relleno: 0.5, excedido: false });
  assert.deepEqual(proporcionBarra(100, 100), { relleno: 1, excedido: false });
  assert.deepEqual(proporcionBarra(150, 100), { relleno: 1, excedido: true });
  assert.deepEqual(proporcionBarra(10, 0), { relleno: 1, excedido: true });
  assert.deepEqual(proporcionBarra(null, null), { relleno: 0, excedido: false });
});

test('fechasHanCambiado: compara con el último cálculo', () => {
  const rango = { from: '2026-12-01', to: '2026-12-31' };
  assert.equal(fechasHanCambiado(null, '2026-12-01', '2026-12-31'), false);
  assert.equal(fechasHanCambiado(rango, '2026-12-01', '2026-12-31'), false);
  assert.equal(fechasHanCambiado(rango, '2026-12-02', '2026-12-31'), true);
});

test('resumenSeleccionLocales: texto del desplegable cerrado', () => {
  assert.equal(resumenSeleccionLocales(0, 5), 'Selecciona locales');
  assert.equal(resumenSeleccionLocales(1, 5, 'Alfa'), 'Alfa');
  assert.equal(resumenSeleccionLocales(3, 5), '3 locales');
  assert.equal(resumenSeleccionLocales(5, 5), 'Todos los locales (5)');
});

test('tonoCalor: tercios del máximo; sin valor no pinta', () => {
  assert.equal(tonoCalor(null, 10), 'ninguno');
  assert.equal(tonoCalor(0, 10), 'ninguno');
  assert.equal(tonoCalor(5, 0), 'ninguno');
  assert.equal(tonoCalor(2, 10), 'bajo');
  assert.equal(tonoCalor(5, 10), 'medio');
  assert.equal(tonoCalor(9, 10), 'alto');
});

test('formatos de pantalla: miles con punto, coma decimal y signo del margen', () => {
  assert.equal(numeroEs(1234.56, 2, 2), '1.234,56');
  assert.equal(numeroEs(-0.01, 0, 1), '0');
  assert.equal(fmtEur(1234.5), '1.234,50 €');
  assert.equal(fmtEur(1234567.891), '1.234.567,89 €');
  assert.equal(fmtHoras(1177), '1.177 h');
  assert.equal(fmtHoras(12.34), '12,3 h');
  assert.equal(fmtHoras(null), '—');
  assert.equal(fmtMargen(12.34), '+12,3 h');
  assert.equal(fmtMargen(-4), '−4 h');
  assert.equal(fmtMargen(0.01), '0 h');
  assert.equal(fmtMargen(null), '—');
});
test('textoRangoCorto: el año una sola vez si coincide', () => {
  assert.equal(textoRangoCorto('2026-12-01', '2026-12-31'), '01/12 – 31/12/2026');
  assert.equal(textoRangoCorto('2026-12-04', '2026-12-04'), '04/12/2026');
  assert.equal(textoRangoCorto('2025-12-20', '2026-01-10'), '20/12/2025 – 10/01/2026');
  assert.equal(textoRangoCorto('', '2026-12-31'), 'Elige fechas');
});

test('resumenFiltrosMovil: rango, locales y agrupaciones', () => {
  assert.equal(
    resumenFiltrosMovil('2026-12-01', '2026-12-31', 5, 2),
    '01/12 – 31/12/2026 · 5 locales · 2 agrupaciones',
  );
  assert.equal(resumenFiltrosMovil('2026-12-01', '2026-12-31', 1, 0), '01/12 – 31/12/2026 · 1 local');
  assert.equal(resumenFiltrosMovil('2026-12-01', '2026-12-31', 0, 0), '01/12 – 31/12/2026 · Sin locales');
  assert.match(resumenFiltrosMovil('2026-12-01', '2026-12-31', 3, 1), /· 1 agrupación$/);
});

test('contarAgrupacionesActivas: solo si todos sus locales existentes están elegidos', () => {
  const existentes = new Set(['A', 'B', 'C']);
  const elegidos = new Set(['A', 'B']);
  const n = contarAgrupacionesActivas(
    [
      { localIds: ['A', 'B'] },
      { localIds: ['A', 'C'] },
      { localIds: ['A', 'B', 'Z'] },
      { localIds: ['Z'] },
    ],
    (id) => existentes.has(id),
    (id) => elegidos.has(id),
  );
  assert.equal(n, 2);
});

test('textoAvisoCorto: singular y plural', () => {
  assert.equal(textoAvisoCorto([{ localId: 'A', nombre: 'A', motivo: 'sin_ratio' }]), '1 local no entra en el margen');
  assert.equal(
    textoAvisoCorto([
      { localId: 'A', nombre: 'A', motivo: 'sin_ratio' },
      { localId: 'B', nombre: 'B', motivo: 'sin_factorial' },
    ]),
    '2 locales no entran en el margen',
  );
});

test('maximoHorasFranjas: mayor celda del local, ignorando nulos', () => {
  const dia = (celdas) => ({ fecha: '2026-12-01', fechaComparacion: '2026-12-01', celdas, totalComparativa: 0, totalHorasPosibles: null });
  const loc = {
    localId: 'A', nombre: 'A', ratioPersonal: 30, tieneAgora: true,
    dias: [
      dia([{ comparativa: 1, real: 0, horasPosibles: 2 }, { comparativa: 1, real: 0, horasPosibles: null }]),
      dia([{ comparativa: 1, real: 0, horasPosibles: 7.5 }]),
    ],
  };
  assert.equal(maximoHorasFranjas(loc), 7.5);
  assert.equal(maximoHorasFranjas({ ...loc, dias: [] }), 0);
});