/**
 * Cierres teóricos (Cajas), lógica pura de la pantalla rediseñada: columnas y cabeceras,
 * comprobación al dar de alta, tarjetas de resumen y formatos en español.
 */

import test from 'node:test';
import { strict as assert } from 'node:assert';
import {
  MENSAJE_COLISION_ALTA,
  buildSkForCloseout,
  checkCreateCollision,
  columnasCierres,
  columnasExportacion,
  enteroEs,
  esColumnaMoneda,
  etiquetaColumna,
  fechaHoraEs,
  importeEs,
  resumenLocalesCierres,
  ultimaActualizacion,
  valorCelda,
} from '../../app/components/cajas/cierres-teoricos/modelo.ts';

// ─── Columnas: las 28 de siempre, en el mismo orden ───

const FIJAS_ANTES = ['__sel', 'BusinessDay', 'DiaSemana', 'Local', 'PosName', 'InvoicePayments'];
const FECHAS = ['OpenDate', 'CloseDate', 'updatedAt'];
const RESTO = [
  'GrossAmount', 'NetAmount', 'VatAmount', 'SurchargeAmount', 'PK', 'SK', 'Number', 'WorkplaceId', 'PosId',
  'Documents', 'TicketPayments', 'DeliveryNotePayments', 'SalesOrderPayments', 'createdAt', 'source',
];

test('columnas: sin formas de pago hay 24 + las dinámicas, con el orden de siempre', () => {
  assert.deepEqual(columnasCierres([]), [...FIJAS_ANTES, ...FECHAS, ...RESTO]);
});

test('columnas: las formas de pago van entre el total facturado y las fechas', () => {
  const cols = columnasCierres(['Efectivo', 'Tarjeta']);
  assert.deepEqual(cols.slice(0, 8), [...FIJAS_ANTES, 'Efectivo', 'Tarjeta']);
  assert.deepEqual(cols.slice(8, 11), FECHAS);
  assert.equal(cols.length, FIJAS_ANTES.length + 2 + FECHAS.length + RESTO.length);
});

test('columnas: con las cinco formas de pago conocidas salen las 28 de datos + la casilla', () => {
  const cinco = ['Efectivo', 'Tarjeta', 'Pendiente de cobro', 'Prepago Transferencia', 'AgoraPay'];
  const cols = columnasCierres(cinco);
  assert.equal(cols.filter((c) => c !== '__sel').length, 28);
});

test('cabeceras: solo cambian PK y WorkplaceId', () => {
  assert.equal(etiquetaColumna('PK'), 'Código Ágora');
  assert.equal(etiquetaColumna('WorkplaceId'), 'Id. interno');
  assert.equal(etiquetaColumna('BusinessDay'), 'Business Day');
  assert.equal(etiquetaColumna('InvoicePayments'), 'Total facturado');
  assert.equal(etiquetaColumna('FormaDePagoNueva'), 'FormaDePagoNueva');
});

test('importes: las columnas de dinero se alinean a la derecha', () => {
  assert.equal(esColumnaMoneda('GrossAmount', []), true);
  assert.equal(esColumnaMoneda('Efectivo', ['Efectivo']), true);
  assert.equal(esColumnaMoneda('TicketPayments', []), true);
  assert.equal(esColumnaMoneda('Local', []), false);
  assert.equal(esColumnaMoneda('Documents', []), false);
});

test('exportación: Excel y PDF no cambian de columnas', () => {
  assert.deepEqual(columnasExportacion(['Efectivo']), ['BusinessDay', 'DiaSemana', 'Local', 'PosName', 'InvoicePayments', 'Efectivo']);
});

// ─── Valores de celda ───

const CTX = { agoraCodeToNombre: { A1: 'Bar Sol' }, posIdToNombre: { 7: 'Barra' }, paymentCols: ['Efectivo'] };

test('celda: local, día de la semana y TPV', () => {
  const item = { PK: 'A1', SK: '2026-12-05#7#1', BusinessDay: '2026-12-05', PosId: 7 };
  assert.equal(valorCelda(item, 'Local', CTX), 'Bar Sol');
  assert.equal(valorCelda(item, 'DiaSemana', CTX), 'Sáb');
  assert.equal(valorCelda(item, 'PosName', CTX), 'Barra');
  assert.equal(valorCelda(item, 'source', CTX), '—');
});

test('celda: el total facturado y las formas de pago salen en formato español', () => {
  const item = {
    PK: 'A1',
    InvoicePayments: [
      { MethodName: 'Efectivo', Amount: 1000.5 },
      { MethodName: 'Tarjeta', Amount: 234.25 },
    ],
  };
  assert.equal(valorCelda(item, 'InvoicePayments', CTX), '1.234,75 €');
  assert.equal(valorCelda(item, 'Efectivo', CTX), '1.000,50 €');
});

// ─── Alta: comprobación de colisión ───

test('alta: si ya existe el mismo local, día, TPV y número, se avisa', () => {
  const existente = { PK: 'A1', SK: '2026-12-05#7#1' };
  const nuevoSk = buildSkForCloseout('2026-12-05', { PosId: '7', Number: '1' });
  assert.equal(checkCreateCollision('A1', nuevoSk, [existente]), MENSAJE_COLISION_ALTA);
});

test('alta: otro TPV, otro número u otro local no chocan', () => {
  const existente = { PK: 'A1', SK: '2026-12-05#7#1' };
  assert.equal(checkCreateCollision('A1', buildSkForCloseout('2026-12-05', { PosId: '8', Number: '1' }), [existente]), null);
  assert.equal(checkCreateCollision('A1', buildSkForCloseout('2026-12-05', { PosId: '7', Number: '2' }), [existente]), null);
  assert.equal(checkCreateCollision('B2', buildSkForCloseout('2026-12-05', { PosId: '7', Number: '1' }), [existente]), null);
  assert.equal(checkCreateCollision('A1', '2026-12-05#7#1', []), null);
});

// ─── Resumen ───

test('última actualización: la más reciente de lo cargado', () => {
  const items = [
    { updatedAt: '2026-12-01T10:00:00.000Z' },
    { updatedAt: '2026-12-04T08:30:00.000Z' },
    { updatedAt: 'no es fecha' },
    {},
  ];
  assert.equal(ultimaActualizacion(items), '2026-12-04T08:30:00.000Z');
  assert.equal(ultimaActualizacion([]), null);
  assert.equal(ultimaActualizacion([{}, { updatedAt: 'x' }]), null);
});

test('formatos: importe, entero y fecha con hora en español', () => {
  assert.equal(importeEs(1234.5), '1.234,50 €');
  assert.equal(importeEs(0), '0,00 €');
  assert.equal(importeEs(-12.3), '-12,30 €');
  assert.equal(enteroEs(0), '0');
  assert.equal(enteroEs(1234567), '1.234.567');
  assert.equal(fechaHoraEs('no es fecha'), '—');
  assert.match(fechaHoraEs('2026-12-04T08:30:00'), /^04\/12\/2026 08:30$/);
});

test('locales: el texto del desplegable', () => {
  const nombres = { A1: 'Bar Sol', B2: 'Luna' };
  assert.equal(resumenLocalesCierres([], 5, nombres), 'Todos los locales (5)');
  assert.equal(resumenLocalesCierres([], 0, nombres), 'Todos los locales');
  assert.equal(resumenLocalesCierres(['A1'], 5, nombres), 'Bar Sol');
  assert.equal(resumenLocalesCierres(['ZZ'], 5, nombres), 'ZZ');
  assert.equal(resumenLocalesCierres(['A1', 'B2'], 5, nombres), '2 locales');
});
