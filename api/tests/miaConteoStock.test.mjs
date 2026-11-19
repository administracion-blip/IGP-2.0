/**
 * Documento de conteo por stock máximo: cabecera, líneas y un estado por proveedor.
 */

import test from 'node:test';
import { strict as assert } from 'node:assert';

process.env.AWS_REGION = process.env.AWS_REGION || 'eu-west-3';

const { docClient, tables } = await import('../lib/db.js');
const { crearDynamoMemoria } = await import('./dynamoMemoria.mjs');
const { añadirProductoConteo, crearConteoStock, leerConteo, listarPedidosProveedor, marcarPedidoProveedor, valorCalculado } = await import('../lib/mia/conteoStock.js');

function preparar() {
  const db = crearDynamoMemoria();
  db.crearTabla(tables.miaInformes, { hashKey: 'PK', rangeKey: 'SK' });
  db.crearTabla(tables.miaInformeLineas, { hashKey: 'PK', rangeKey: 'SK' });
  db.instalar(docClient);
  return db;
}

const LINEAS = [
  { productId: '501', nombre: 'Tónica', proveedorId: '42', proveedorNombre: 'Mahou', stockReal: 4, maximo: 12, cantidadPedida: 8 },
  { productId: '502', nombre: 'Hielo', proveedorId: 'SIN_PROVEEDOR', proveedorNombre: '', stockReal: null, maximo: 40 },
];

test('crear guarda el tipo, el stock vacío como null y un pedido generado por proveedor', async () => {
  const db = preparar();
  const { meta, pedidos } = await crearConteoStock({
    informeId: 'c1',
    warehouseId: '20',
    semanasDesde: '2026-11-02',
    semanasHasta: '2026-11-08',
    ficheroNombre: 'inventario_almacen.xlsx',
    lineas: LINEAS,
    previsionImporte: 28450,
    multiplicador: 2,
    previsionAviso: null,
  });
  assert.equal(meta.tipo, 'stock_maximo');
  assert.equal(meta.WarehouseId, '000020');
  assert.equal(meta.previsionImporte, 28450);
  assert.equal(meta.multiplicador, 2);
  assert.equal(pedidos.length, 2);
  assert.ok(pedidos.every((p) => p.estado === 'generado' && p.number == null));

  const hielo = db.obtener(tables.miaInformeLineas, { PK: 'INFORME#c1', SK: 'LINE#SIN_PROVEEDOR#502' });
  assert.equal(hielo.stockReal, null);
  const tonica = db.obtener(tables.miaInformeLineas, { PK: 'INFORME#c1', SK: 'LINE#42#501' });
  assert.equal(tonica.stockReal, 4);
  assert.equal((await listarPedidosProveedor('c1')).length, 2);
});

test('el pedido pasa a pedido solo con serie y número, y no vuelve atrás', async () => {
  preparar();
  await crearConteoStock({ informeId: 'c1', warehouseId: '1', lineas: LINEAS });
  await assert.rejects(
    marcarPedidoProveedor('c1', '42', { estado: 'pedido' }),
    /serie y número/,
  );
  const marcado = await marcarPedidoProveedor('c1', '42', { estado: 'pedido', serie: 'MIA', number: 7, importe: 120 });
  assert.equal(marcado.estado, 'pedido');
  assert.equal(marcado.number, 7);
  await assert.rejects(
    marcarPedidoProveedor('c1', '42', { estado: 'generado' }),
    /No se puede pasar/,
  );
  const confirmado = await marcarPedidoProveedor('c1', '42', { estado: 'confirmado', serie: 'MIA', number: 7 });
  assert.equal(confirmado.estado, 'confirmado');
});

function sembrarProducto(db, id, nombre) {
  db.crearTabla(tables.agoraProducts, { hashKey: 'PK', rangeKey: 'SK' });
  db.sembrar(tables.agoraProducts, {
    PK: 'GLOBAL',
    SK: id,
    Id: id,
    Name: nombre,
    BaseSaleFormatId: '1',
    FormatoBaseNombre: 'Unidad',
  });
}

test('sin unidad de compra el formato no pide latas sueltas', async () => {
  const { calcularLineaStock, cerrarPedidoSinUnidadCompra, AVISO_SIN_UNIDAD } = await import('../lib/mia/calculoStock.js');
  const calculada = calcularLineaStock(
    { productId: '1', stockReal: 18 },
    { maximo: 36, formatoCompra: 24 },
    1,
  );
  assert.equal(calculada.cantidadPedida, 36);
  const lata = cerrarPedidoSinUnidadCompra({
    ...calculada, unidadOrigen: 'base', purchaseUnitId: '1', unit: 'Lata', cantidadManual: true, cantidadPedida: 10,
  });
  assert.equal(lata.cantidadPedida, 0);
  assert.equal(lata.cantidadManual, false);
  assert.equal(lata.aviso, AVISO_SIN_UNIDAD);
  const caja = cerrarPedidoSinUnidadCompra({ ...calculada, unidadOrigen: 'ultima', purchaseUnitId: '11', unit: 'Caja' });
  assert.equal(caja.cantidadPedida, 36);
  assert.equal(caja.aviso, null);
});

test('el formato pasa el stock del inventario a unidades de compra', () => {
  const redBull = valorCalculado({ maximo: 36, stockReal: 18, formatoCompra: 24 }, 1);
  assert.equal(redBull.maximoFinal, 36);
  assert.equal(redBull.cantidadPedida, 36);
  assert.equal(valorCalculado({ maximo: 36, stockReal: 864, formatoCompra: 24 }, 1).cantidadPedida, 0);
  assert.equal(valorCalculado({ maximo: 10, stockReal: 4, formatoCompra: 1 }, 1).cantidadPedida, 6);
  assert.equal(valorCalculado({ maximo: 10, stockReal: 4, formatoCompra: null }, 1).cantidadPedida, 6);
});

test('añadir producto acepta stock 0, no duplica y rechaza un id desconocido', async () => {
  const db = preparar();
  sembrarProducto(db, '503', 'Cola');
  await crearConteoStock({ informeId: 'c1', warehouseId: '20', lineas: LINEAS });
  const vista = await añadirProductoConteo('c1', { productId: '503', stockReal: '0' });
  const cola = vista.lineas.find((ln) => ln.productId === '503');
  assert.equal(cola.stockReal, 0);
  assert.equal(cola.cantidadPedida, null);
  assert.equal(cola.proveedorId, 'SIN_PROVEEDOR');
  assert.equal(cola.unit, 'Unidad');
  assert.equal(vista.lineasContadas, 2);
  await assert.rejects(() => añadirProductoConteo('c1', { productId: '503', stockReal: 1 }), /ya está/);
  await assert.rejects(() => añadirProductoConteo('c1', { productId: '501', stockReal: 1 }), /ya está/);
  await assert.rejects(() => añadirProductoConteo('c1', { productId: '999', stockReal: 1 }), /no está en Ágora/);
  await assert.rejects(() => añadirProductoConteo('c1', { productId: '503', stockReal: '' }), /stock real/);
  await assert.rejects(() => añadirProductoConteo('c1', { productId: '503', stockReal: -1 }), /negativo/);
});

test('el producto añadido hereda proveedor y máximo, y pide calcular si el conteo ya estaba calculado', async () => {
  const db = preparar();
  db.crearTabla(tables.agoraProducts, { hashKey: 'PK', rangeKey: 'SK' });
  db.sembrar(tables.agoraProducts, { PK: 'GLOBAL', SK: '504', Id: '504', Name: 'Cerveza', BaseSaleFormatId: '1', FormatoBaseNombre: 'Unidad' });
  db.crearTabla(tables.miaConfigProducto, { hashKey: 'PK', rangeKey: 'SK' });
  db.sembrar(tables.miaConfigProducto, {
    PK: 'WAREHOUSE#000020',
    SK: 'PRODUCT#504',
    ProductId: '504',
    proveedorId: '42',
    proveedorNombre: 'Mahou',
    maximo: 10,
    formatoCompra: 6,
    purchaseUnitId: '11',
    purchaseUnitName: 'Caja',
  });
  await crearConteoStock({ informeId: 'c1', warehouseId: '20', lineas: LINEAS });
  const vista = await añadirProductoConteo('c1', { productId: '504', stockReal: 0 });
  const cerveza = vista.lineas.find((ln) => ln.productId === '504');
  assert.equal(cerveza.proveedorId, '42');
  assert.equal(cerveza.unit, 'Caja');
  assert.equal(cerveza.maximo, 10);
  assert.equal(cerveza.formatoCompra, 6);
  assert.equal(cerveza.cantidadPedida, null);
  assert.equal(valorCalculado(cerveza, 1).cantidadPedida, 10);

  const meta = db.obtener(tables.miaInformes, { PK: 'INFORME#c1', SK: 'META' });
  db.sembrar(tables.miaInformes, { ...meta, calculadoEn: '2026-11-09T10:00:00.000Z' });
  const releido = await leerConteo('c1');
  assert.ok(releido.motivosRecalculo.includes('linea_nueva'));
});

test('no añade el producto si el pedido de ese proveedor ya no está generado', async () => {
  const db = preparar();
  db.crearTabla(tables.agoraProducts, { hashKey: 'PK', rangeKey: 'SK' });
  db.sembrar(tables.agoraProducts, { PK: 'GLOBAL', SK: '504', Id: '504', Name: 'Cerveza' });
  db.crearTabla(tables.miaConfigProducto, { hashKey: 'PK', rangeKey: 'SK' });
  db.sembrar(tables.miaConfigProducto, {
    PK: 'WAREHOUSE#000020',
    SK: 'PRODUCT#504',
    ProductId: '504',
    proveedorId: '42',
    proveedorNombre: 'Mahou',
    maximo: 10,
  });
  await crearConteoStock({ informeId: 'c1', warehouseId: '20', lineas: LINEAS });
  await marcarPedidoProveedor('c1', '42', { estado: 'pedido', serie: 'MIA', number: 7 });
  await assert.rejects(
    () => añadirProductoConteo('c1', { productId: '504', stockReal: 0 }),
    /Generado/,
  );
  const vista = await leerConteo('c1');
  assert.equal(vista.lineas.some((ln) => ln.productId === '504'), false);
});
