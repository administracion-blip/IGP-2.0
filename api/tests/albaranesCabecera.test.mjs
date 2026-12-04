/**
 * Cabecera de un albarán leída del texto: nº de albarán con las distintas
 * etiquetas, fecha impresa y CIF del proveedor.
 */

import test from 'node:test';
import { strict as assert } from 'node:assert';
import {
  completarCabecera,
  extraerFechaAlbaran,
  extraerNumeroAlbaran,
  leerCabecera,
} from '../lib/albaranes/cabecera.js';

test('nº de albarán con las distintas etiquetas', () => {
  const casos = [
    ['Nº Albarán: A-2024/0012', 'A-2024/0012'],
    ['Num. albarán 778812', '778812'],
    ['Número de albarán: 55-01', '55-01'],
    ['ALBARÁN Nº 4410', '4410'],
    ['Albarán de entrega nº: 9981', '9981'],
    ['Nota de entrega 300123', '300123'],
    ['Nota de entrega nº 300124', '300124'],
    ['Albarán: AB12345', 'AB12345'],
    ['Alb. 7781', '7781'],
  ];
  for (const [texto, esperado] of casos) {
    assert.equal(extraerNumeroAlbaran(texto), esperado, texto);
  }
});

test('nº de albarán: manda la etiqueta más específica y no confunde fecha ni CIF', () => {
  const texto = [
    'ALBARÁN',
    'Fecha albarán: 12/11/2026',
    'Nº albarán: 2026-0045',
  ].join('\n');
  assert.equal(extraerNumeroAlbaran(texto), '2026-0045');

  assert.equal(extraerNumeroAlbaran('Albarán: 12/11/2026\nAlb. 991'), '991');
  assert.equal(extraerNumeroAlbaran('Albarán B18123456\nNº albarán 501', new Set(['B18123456'])), '501');
  assert.equal(extraerNumeroAlbaran(''), '');
});

test('fecha: prefiere «fecha albarán» a vencimiento o pedido', () => {
  const texto = [
    'Fecha pedido: 01/11/2026',
    'Vencimiento: 30/12/2026',
    'Fecha albarán: 12/11/2026',
  ].join('\n');
  assert.equal(extraerFechaAlbaran(texto), '2026-11-12');
  assert.equal(extraerFechaAlbaran('Entregado el 5-3-26'), '2026-03-05');
  assert.equal(extraerFechaAlbaran('31/02/2026'), '');
  assert.equal(extraerFechaAlbaran('sin fecha'), '');
  assert.equal(extraerFechaAlbaran('Cad:12/12/26'), '');
  assert.equal(extraerFechaAlbaran('Cad:12/12/26\n01/12/26'), '2026-12-01');
});

test('nº bajo el título de columna NÚMERO, Nº o Num.', () => {
  assert.equal(extraerNumeroAlbaran('NÚMERO\nALV25247933'), 'ALV25247933');
  assert.equal(extraerNumeroAlbaran('Nº\nALV25247933'), 'ALV25247933');
  assert.equal(extraerNumeroAlbaran('Num.\nALV25247933'), 'ALV25247933');
  assert.equal(extraerNumeroAlbaran('Número\n\nALV25247933'), 'ALV25247933');
});

test('la IA respalda número y fecha solo cuando el texto no los dio', () => {
  const vacia = leerCabecera(['DISTRIBUCIONES SUR\nCad:12/12/26']);
  assert.equal(vacia.numeroProveedor, null);
  assert.equal(vacia.fechaProveedor, null);
  const conRespaldo = completarCabecera(vacia, { numero: 'ALV25247933', fecha: '2026-12-01' });
  assert.equal(conRespaldo.numeroProveedor, 'ALV25247933');
  assert.equal(conRespaldo.fechaProveedor, '2026-12-01');

  const ya = leerCabecera(['Albarán nº 4410\nFecha albarán: 12/11/2026']);
  const noPisa = completarCabecera(ya, { numero: 'ALV25247933', fecha: '01/12/26' });
  assert.equal(noPisa.numeroProveedor, '4410');
  assert.equal(noPisa.fechaProveedor, '2026-11-12');
});

test('leerCabecera junta las páginas y deja null lo que no lee', () => {
  const cab = leerCabecera([
    'DISTRIBUCIONES SUR, S.L.\nCIF: B18123456\nAlbarán nº 4410\nFecha albarán: 12/11/2026',
    'Base imponible: 100,00\nIVA 10%: 10,00\nTotal: 110,00',
  ]);
  assert.equal(cab.cifLeido, 'B18123456');
  assert.equal(cab.numeroProveedor, '4410');
  assert.equal(cab.numeroProveedorNorm, '4410');
  assert.equal(cab.fechaProveedor, '2026-11-12');

  const vacia = leerCabecera(['', '   ']);
  assert.deepEqual(vacia, {
    cifLeido: null,
    proveedorNombreLeido: null,
    numeroProveedor: null,
    numeroProveedorNorm: null,
    fechaProveedor: null,
    totalesLeidos: null,
  });
});
