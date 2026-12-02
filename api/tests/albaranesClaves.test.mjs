/**
 * Claves de albaranes de proveedor: formato de PK/SK, normalización de la
 * descripción y atributos de índice que nunca valen ''.
 */

import test from 'node:test';
import { strict as assert } from 'node:assert';

process.env.AWS_REGION = process.env.AWS_REGION || 'eu-west-3';

const k = await import('../lib/albaranes/keys.js');

function sinVacios(claves) {
  for (const [nombre, valor] of Object.entries(claves.set)) {
    assert.ok(nombre.startsWith('gsi_'), `${nombre} no es de índice`);
    assert.notEqual(valor, '', `${nombre} no puede valer ''`);
    assert.ok(valor != null, `${nombre} no puede ser nulo`);
  }
}

test('lote, albarán, líneas, incidencias y avisos de precio', () => {
  assert.equal(k.pkLote('3f2a'), 'LOTE#3f2a');
  assert.equal(k.pkAlbaran(' 8d41 '), 'ALB#8d41');
  assert.equal(k.SK_META, 'META');
  assert.equal(k.skLineaAlbaran(0), 'LINEA#000');
  assert.equal(k.skLineaAlbaran(3), 'LINEA#003');
  assert.equal(k.skLineaAlbaran('12'), 'LINEA#012');
  assert.equal(k.skIncidencia(1), 'INC#001');
  assert.equal(k.skPrecio(1721), 'PRECIO#1721');
});

test('pedido de Ágora: PO#<Serie>#<Number> y LINEA#<LineIndex>', () => {
  assert.equal(k.pkPedido('MIA', 57), 'PO#MIA#57');
  assert.equal(k.pkPedido(' AC ', '0057'), 'PO#AC#57');
  assert.equal(k.skLineaPedido(0), 'LINEA#000');
  assert.equal(k.skLineaPedido(999), 'LINEA#999');
});

test('equivalencia: SUPPLIER#<id> / DESC#<normalizada> y COD#<código>', () => {
  assert.equal(k.pkEquivalencia(412), 'SUPPLIER#412');
  assert.equal(k.skEquivalencia('Tomate triturado lata 1kg'), 'DESC#TOMATE TRITURADO LATA 1KG');
  assert.equal(k.codigoProveedor(' 0202016 '), '0202016');
  assert.equal(k.skEquivalenciaCodigo('1001340'), 'COD#1001340');
  assert.equal(k.skEquivalenciaCodigo(''), '');
  assert.equal(k.codigoProveedor('con espacios raros!'), '');
});

test('la descripción se normaliza: mayúsculas, sin tildes ni signos, espacios colapsados', () => {
  assert.equal(k.normalizarDescripcion('  Jamón   ibérico,  café  '), 'JAMON IBERICO CAFE');
  assert.equal(k.normalizarDescripcion('Piña\tcolada\n(1,5L)'), 'PINA COLADA 1 5L');
  assert.equal(k.normalizarDescripcion('ÁÉÍÓÚ äëïöü'), 'AEIOU AEIOU');
  assert.equal(
    k.normalizarDescripcion('tomate  TRITURADO lata-1kg'),
    k.normalizarDescripcion('Tomate triturado lata 1KG'),
  );
  assert.equal(k.normalizarDescripcion(null), '');
  assert.equal(k.normalizarDescripcion(' ¿¡!? '), '');
});

test('sin dato no hay clave', () => {
  for (const v of [null, undefined, '', '   ']) {
    assert.equal(k.pkLote(v), '');
    assert.equal(k.pkAlbaran(v), '');
    assert.equal(k.pkEquivalencia(v), '');
    assert.equal(k.skEquivalencia(v), '');
    assert.equal(k.skPrecio(v), '');
    assert.equal(k.skLineaAlbaran(v), '');
    assert.equal(k.pkPedido(v, 1), '');
    assert.equal(k.pkPedido('MIA', v), '');
  }
  assert.equal(k.skLineaAlbaran(-1), '');
  assert.equal(k.skLineaAlbaran(1000), '');
  assert.equal(k.skLineaAlbaran(1.5), '');
  assert.equal(k.skIncidencia(0), '');
  assert.equal(k.pkPedido('MIA', 'abc'), '');
});

test('gsi_doc_proveedor: <SupplierId>#<nº normalizado>', () => {
  assert.equal(k.docProveedorClave(412, 'A-2026/01234'), '412#A202601234');
  const c = k.clavesAlbaranMeta({
    warehouseId: 1,
    creadoEn: '2026-11-29T18:05:12.345Z',
    supplierId: '412',
    numeroProveedor: 'a-2026/01234',
    estado: 'para_revisar',
  });
  assert.deepEqual(c.set, {
    gsi_almacen: '000001',
    gsi_creado_en: '2026-11-29T18:05:12.345Z',
    gsi_doc_proveedor: '412#A202601234',
  });
  assert.deepEqual(c.remove, []);
});

test('albarán sin proveedor o descartado: gsi_doc_proveedor se quita, no se escribe vacío', () => {
  const sinProveedor = k.clavesAlbaranMeta({ warehouseId: '1', creadoEn: '2026-11-29T18:05:12.345Z', numeroProveedor: 'A1' });
  sinVacios(sinProveedor);
  assert.ok(sinProveedor.remove.includes('gsi_doc_proveedor'));

  const descartado = k.clavesAlbaranMeta({
    warehouseId: '1', creadoEn: 'x', supplierId: '412', numeroProveedor: 'A1', estado: 'descartado',
  });
  sinVacios(descartado);
  assert.ok(descartado.remove.includes('gsi_doc_proveedor'));

  const vacio = k.clavesAlbaranMeta({});
  sinVacios(vacio);
  assert.deepEqual(vacio.set, {});
  assert.deepEqual(vacio.remove.sort(), ['gsi_almacen', 'gsi_creado_en', 'gsi_doc_proveedor']);
  assert.ok(k.clavesAlbaranMeta({ warehouseId: '0' }).remove.includes('gsi_almacen'));
});

test('pedido META: gsi_proveedor y gsi_fecha `fecha#serie#numero`', () => {
  const c = k.clavesPedidoMeta({ supplierId: 412, fecha: '2026-11-25T00:00:00', serie: 'MIA', numero: 57 });
  assert.deepEqual(c.set, { gsi_proveedor: '412', gsi_fecha: '2026-11-25#MIA#57' });
  for (const malo of [
    { supplierId: '', fecha: '2026-11-25', serie: 'MIA', numero: 57 },
    { supplierId: '412', fecha: 'no es fecha', serie: 'MIA', numero: 57 },
    { supplierId: '412', fecha: '2026-11-25', serie: '', numero: 57 },
    {},
  ]) {
    const r = k.clavesPedidoMeta(malo);
    sinVacios(r);
    assert.ok(r.remove.length > 0);
  }
});

test('incidencias y avisos de precio: gsi_proveedor con el tipo delante', () => {
  const inc = k.clavesIncidencia({ supplierId: 412, albaranFecha: '2026-11-29', albaranId: '8d41', n: 1 });
  assert.deepEqual(inc.set, { gsi_proveedor: 'INC#412', gsi_fecha: '2026-11-29#8d41#001' });
  const precio = k.clavesAvisoPrecio({ supplierId: 412, albaranFecha: '2026-11-29', albaranId: '8d41', productId: 1721 });
  assert.deepEqual(precio.set, { gsi_proveedor: 'PRECIO#412', gsi_fecha: '2026-11-29#8d41#1721' });

  for (const r of [
    k.clavesIncidencia({}),
    k.clavesIncidencia({ supplierId: 412, albaranFecha: '', albaranId: '8d41', n: 1 }),
    k.clavesAvisoPrecio({ supplierId: '', albaranFecha: '2026-11-29', albaranId: '8d41', productId: '' }),
  ]) {
    sinVacios(r);
    assert.ok(r.remove.length > 0);
  }
});
