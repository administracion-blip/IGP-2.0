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
  importeEnteroEs,
  importeEs,
  mediaPorDiaSemana,
  resumenFiltrosCierres,
  totalFacturadoItem,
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

// ─── Por día de la semana ───
// 2026-12-05 es sábado: 07 lun, 08 mar, 09 mié, 10 jue, 11 vie, 12 sáb, 13 dom.

const venta = (pk, dia, importe, pos = '1') => ({
  PK: pk,
  SK: `${dia}#${pos}#1`,
  BusinessDay: dia,
  InvoicePayments: [{ MethodName: 'Efectivo', Amount: importe }],
});

test('semana: sin cierres no hay resumen', () => {
  assert.equal(mediaPorDiaSemana([]), null);
  assert.equal(mediaPorDiaSemana([{ PK: 'A1', BusinessDay: 'no es fecha' }]), null);
});

test('semana: media por día de la semana, mejor y peor', () => {
  const r = mediaPorDiaSemana([
    venta('A1', '2026-12-05', 3000), // sáb
    venta('A1', '2026-12-12', 3200), // sáb  -> media 3100
    venta('A1', '2026-12-09', 1100), // mié  -> 1100
    venta('A1', '2026-12-07', 2000), // lun  -> 2000
  ]);
  assert.ok(r);
  assert.equal(r.mejor.label, 'Sáb');
  assert.equal(r.mejor.media, 3100);
  assert.equal(r.mejor.dias, 2);
  assert.equal(r.peor.label, 'Mié');
  assert.equal(r.peor.media, 1100);
  assert.equal(importeEnteroEs(r.mejor.media), '3.100 €');
});

test('semana: siempre siete días, de lunes a domingo, y los vacíos quedan en null', () => {
  const r = mediaPorDiaSemana([venta('A1', '2026-12-05', 500)]);
  assert.deepEqual(r.dias.map((d) => d.label), ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom']);
  assert.deepEqual(r.dias.map((d) => d.media), [null, null, null, null, null, 500, null]);
  assert.equal(r.mediaSemanal, 500);
});

test('semana: los días sin cierres no cuentan en la media', () => {
  // Dos sábados en el rango, pero solo uno con cierres: la media es la de ese sábado.
  const r = mediaPorDiaSemana([venta('A1', '2026-12-05', 1000)]);
  assert.equal(r.dias[5].media, 1000);
  assert.equal(r.dias[5].dias, 1);
});

test('semana: los cierres del mismo día (locales y TPV) se suman antes de promediar', () => {
  const r = mediaPorDiaSemana([
    venta('A1', '2026-12-05', 1000, '1'),
    venta('A1', '2026-12-05', 500, '2'),
    venta('B2', '2026-12-05', 250, '1'),
    venta('A1', '2026-12-12', 1750),
  ]);
  // sáb 05 = 1750, sáb 12 = 1750
  assert.equal(r.dias[5].media, 1750);
  assert.equal(r.dias[5].dias, 2);
});

test('semana: con empate gana el primero de lunes a domingo', () => {
  const r = mediaPorDiaSemana([
    venta('A1', '2026-12-08', 900), // mar
    venta('A1', '2026-12-10', 900), // jue
    venta('A1', '2026-12-13', 900), // dom
  ]);
  assert.equal(r.mejor.label, 'Mar');
  assert.equal(r.peor.label, 'Mar');
});

test('semana: el empate no se rompe por decimales de coma flotante', () => {
  const r = mediaPorDiaSemana([
    venta('A1', '2026-12-07', 0.1 + 0.2), // lun
    venta('A1', '2026-12-08', 0.3), // mar
  ]);
  assert.equal(r.mejor.label, 'Lun');
  assert.equal(r.peor.label, 'Lun');
});

test('semana: con un solo día (filtro «Sáb») mejor y peor coinciden', () => {
  const r = mediaPorDiaSemana([venta('A1', '2026-12-05', 1200), venta('A1', '2026-12-12', 1400)]);
  assert.equal(r.mejor.label, 'Sáb');
  assert.equal(r.peor.label, 'Sáb');
  assert.equal(r.mejor.media, 1300);
});

test('semana: la media semanal es la de las medias de los días con datos', () => {
  const r = mediaPorDiaSemana([
    venta('A1', '2026-12-07', 1000), // lun
    venta('A1', '2026-12-08', 2000), // mar
    venta('A1', '2026-12-09', 3000), // mié
  ]);
  assert.equal(r.mediaSemanal, 2000);
});

test('semana: el total de un cierre es el de la tarjeta «Total facturado»', () => {
  assert.equal(totalFacturadoItem(venta('A1', '2026-12-05', 12.5)), 12.5);
  assert.equal(totalFacturadoItem({ PK: 'A1' }), 0);
  assert.equal(totalFacturadoItem({ invoicePayments: [{ amount: 2 }, { Amount: 3 }] }), 5);
});

// ─── Móvil: fila resumen de filtros ───

test('móvil: la fila de filtros resume fechas, locales y otros filtros', () => {
  assert.equal(
    resumenFiltrosCierres('2026-10-01', '2026-12-31', 'Todos los locales (5)', 0),
    '01/10/2026 – 31/12/2026 · Todos los locales (5)',
  );
  assert.equal(
    resumenFiltrosCierres('2026-12-01', '2026-12-05', 'Bar Sol', 1),
    '01/12/2026 – 05/12/2026 · Bar Sol · 1 filtro más',
  );
  assert.equal(
    resumenFiltrosCierres('2026-12-01', '2026-12-05', '2 locales', 3),
    '01/12/2026 – 05/12/2026 · 2 locales · 3 filtros más',
  );
});
