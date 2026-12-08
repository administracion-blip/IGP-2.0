/**
 * Revisión del albarán (pura): unidad base, avisos y estado. Sin DynamoDB.
 * Contrato en docs/tasks/albaranes-proveedor-plan-e.md.
 */

import test from 'node:test';
import { strict as assert } from 'node:assert';

process.env.AWS_REGION = process.env.AWS_REGION || 'eu-west-3';

const { calcularRevision } = await import('../lib/albaranes/revision.js');

const CONFIG = { toleranciaLevePct: 1, toleranciaCuadraEur: 5, diasAvisoFecha: 7 };

const TOMATE = {
  nombre: 'Tomate triturado',
  formatos: [
    { id: '31', nombre: 'Lata 3,2 kg', ratio: 3.2 },
    { id: '33', nombre: 'Lata 1 kg', ratio: 1 },
  ],
};
const OTRO = { nombre: 'Otro', formatos: [{ id: '33', nombre: 'Lata 1 kg', ratio: 1 }] };

function mapa(extra = {}) {
  return new Map([['1721', TOMATE], ...Object.entries(extra)]);
}

function revisar(extra = {}) {
  return calcularRevision({
    config: CONFIG,
    formatos: mapa(),
    supplierId: '412',
    numeroProveedor: 'A-1',
    hayPedido: true,
    fechaAlbaran: '2026-12-08',
    fechaProveedor: '2026-12-08',
    lineas: [],
    pedidoLineas: [],
    ...extra,
  });
}

const PEDIDO_LATA = {
  lineIndex: 0,
  productId: '1721',
  productName: 'Tomate triturado',
  purchaseUnitId: '33',
  purchaseUnitName: 'Lata 1 kg',
  orderedQuantity: 3,
  deliveredQuantity: 0,
  price: 2.5,
  vatId: 4,
  vatRate: 0.1,
  surchargeRate: 0.014,
};

test('1 × Lata 3,2 kg a 6,40 € contra 3 × Lata 1 kg a 2,50 €: formato y aviso', () => {
  const r = revisar({
    pedidoLineas: [PEDIDO_LATA],
    lineas: [{ productId: '1721', purchaseUnitId: '31', cantidad: 1, precio: 6.4, descripcionLeida: 'TOMATE', revisada: true }],
  });
  assert.equal(r.error, null);
  const l = r.lineas[0];
  assert.equal(l.diferencia, 'formato');
  assert.equal(l.bloqueada, false);
  assert.equal(l.cantidadBase, 3.2);
  assert.equal(l.precioBase, 2);
  assert.equal(l.pedidoCantidadBase, 3);
  assert.equal(l.pedidoPrecioBase, 2.5);
  assert.equal(l.pedidoUnidadNombre, 'Lata 1 kg');
  assert.equal(r.comparacion.avisosPrecio.length, 1);
  const a = r.comparacion.avisosPrecio[0];
  assert.equal(a.motivo, 'formato');
  assert.equal(a.nivel, 'info');
  assert.equal(a.referencia, 'pedido');
  assert.equal(a.variacionPct, -20);
  assert.equal(a.precioNuevoBase, 2);
  assert.equal(a.precioReferenciaBase, 2.5);
  // Solo formato, cubierto, con proveedor y número: listo, no con_diferencias.
  assert.equal(r.estado, 'listo_confirmar');
  assert.equal(r.persistir[0].vatRate, 0.1);

  const sinNumero = revisar({
    numeroProveedor: '',
    pedidoLineas: [PEDIDO_LATA],
    lineas: [{ productId: '1721', purchaseUnitId: '31', cantidad: 1, precio: 6.4 }],
  });
  assert.equal(sinNumero.estado, 'para_revisar');
  assert.equal(sinNumero.comparacion.puedeListo, false);
});

test('misma unidad: +1 % no avisa; por encima, subida aviso y bajada info', () => {
  const misma = (precio, extra = {}) => revisar({
    pedidoLineas: [PEDIDO_LATA],
    lineas: [{ productId: '1721', purchaseUnitId: '33', cantidad: 3, precio, descripcionLeida: 'TOMATE', revisada: true }],
    ...extra,
  });
  const justo = misma(2.525);
  assert.equal(justo.lineas[0].diferencia, 'ninguna');
  assert.deepEqual(justo.comparacion.avisosPrecio, []);

  const sube = misma(2.55);
  assert.equal(sube.lineas[0].diferencia, 'precio');
  assert.equal(sube.comparacion.avisosPrecio[0].nivel, 'aviso');
  assert.equal(sube.comparacion.avisosPrecio[0].motivo, 'tarifa');
  assert.equal(sube.estado, 'listo_confirmar');

  const baja = misma(2.45);
  assert.equal(baja.lineas[0].diferencia, 'precio');
  assert.equal(baja.comparacion.avisosPrecio[0].nivel, 'info');
  assert.ok(baja.comparacion.avisosPrecio[0].variacionPct < 0);

  const sinNumero = misma(2.55, { numeroProveedor: '' });
  assert.equal(sinNumero.estado, 'con_diferencias');
  assert.equal(sinNumero.comparacion.puedeListo, false);
});

test('total a 5 € no avisa; a 5,01 sí. Fecha a 7 días no; a 8 sí', () => {
  const total = (base) => revisar({
    hayPedido: false,
    lineas: [{ productId: '1721', purchaseUnitId: '33', cantidad: 1, precio: 10 }],
    totalesLeidos: { base },
  });
  assert.equal(total(15).comparacion.avisoTotal, null);
  const mal = total(15.01);
  assert.equal(mal.comparacion.avisoTotal.texto, 'Posible lectura errónea');
  assert.equal(mal.comparacion.avisoTotal.diferencia, -5.01);

  const avisos = [
    { tipo: 'pedido_no_visto', nivel: 'ambar', texto: 'no visto' },
    { tipo: 'pedido_cerrado', nivel: 'ambar', texto: 'cerrado' },
    { tipo: 'fecha_separada', nivel: 'ambar', texto: 'viejo' },
  ];
  const siete = revisar({ hayPedido: false, lineas: [], fechaProveedor: '2026-12-01', avisos });
  assert.equal(siete.comparacion.avisoFecha, null);
  assert.equal(siete.avisos.some((a) => a.tipo === 'fecha_separada'), false);
  assert.deepEqual(siete.avisos.map((a) => a.tipo), ['pedido_no_visto', 'pedido_cerrado']);

  const ocho = revisar({ hayPedido: false, lineas: [], fechaProveedor: '2026-11-30', avisos });
  assert.equal(ocho.comparacion.avisoFecha.dias, 8);
  assert.equal(ocho.avisos.filter((a) => a.tipo === 'fecha_separada').length, 1);
  assert.ok(ocho.avisos.some((a) => a.tipo === 'pedido_no_visto'));
  assert.ok(ocho.avisos.some((a) => a.tipo === 'pedido_cerrado'));
});

test('sin ratio: bloqueada y no listo', () => {
  const r = revisar({
    formatos: new Map([['1721', { nombre: 'Tomate', formatos: [{ id: '33', nombre: 'Lata', ratio: 0 }] }]]),
    pedidoLineas: [PEDIDO_LATA],
    lineas: [{ productId: '1721', purchaseUnitId: '33', cantidad: 1, precio: 2 }],
  });
  assert.equal(r.lineas[0].bloqueada, true);
  assert.equal(r.lineas[0].diferencia, 'formato_inexistente');
  assert.equal(r.comparacion.puedeListo, false);
  assert.equal(r.estado, 'con_diferencias');
  assert.ok(r.comparacion.motivosNoListo.includes('Hay una línea bloqueada'));
});

test('sustitución: la falta es sustituye y la línea nueva, no_pedido', () => {
  const base = {
    formatos: mapa({ 2000: OTRO }),
    pedidoLineas: [PEDIDO_LATA],
    lineas: [{ productId: '2000', purchaseUnitId: '33', cantidad: 3, precio: 2.5, descripcionLeida: 'OTRO' }],
    faltas: [{ pedidoLineIndex: 0, sustituye: true, decisionFalta: 'pendiente' }],
  };
  const r = revisar(base);
  assert.equal(r.lineas[0].diferencia, 'no_pedido');
  assert.equal(r.lineas[0].bloqueada, false);
  assert.equal(r.faltas[0].diferencia, 'sustituye');
  assert.equal(r.faltas[0].cantidadBaseServida, 0);
  assert.equal(r.faltas[0].productId, '1721');
  assert.equal(r.estado, 'listo_confirmar');
  assert.deepEqual(r.faltasGuardadas, [{ pedidoLineIndex: 0, decisionFalta: 'pendiente', sustituye: true }]);

  const sinNumero = revisar({ ...base, numeroProveedor: '' });
  assert.equal(sinNumero.estado, 'con_diferencias');
});

test('índice de otro producto es 400; sin pedido un producto identificado no es no_pedido', () => {
  const mal = revisar({
    formatos: mapa({ 2000: OTRO }),
    pedidoLineas: [PEDIDO_LATA],
    lineas: [{ productId: '2000', purchaseUnitId: '33', cantidad: 1, precio: 1, pedidoLineIndex: 0 }],
  });
  assert.equal(mal.error.status, 400);

  const suelto = revisar({
    hayPedido: false,
    sinPedido: true,
    lineas: [{ productId: '1721', purchaseUnitId: '33', cantidad: 1, precio: 2, descripcionLeida: 'TOMATE' }],
  });
  assert.equal(suelto.lineas[0].diferencia, 'ninguna');
  assert.equal(suelto.lineas[0].bloqueada, false);

  const sinProducto = revisar({
    hayPedido: false,
    lineas: [{ cantidad: 1, precio: 2, descripcionLeida: 'TOMATE' }],
  });
  assert.equal(sinProducto.lineas[0].diferencia, 'no_pedido');
  assert.equal(sinProducto.lineas[0].bloqueada, true);
});

test('sin enlace, el aviso sale de la última compra', () => {
  const r = revisar({
    hayPedido: false,
    lineas: [{ productId: '1721', purchaseUnitId: '33', cantidad: 1, precio: 12, descripcionLeida: 'TOMATE' }],
    ultimas: new Map([['1721', { Price: 10, PurchaseUnitId: '33' }]]),
  });
  const a = r.comparacion.avisosPrecio[0];
  assert.equal(a.referencia, 'ultima_compra');
  assert.equal(a.motivo, 'tarifa');
  assert.equal(a.nivel, 'aviso');
  assert.equal(a.variacionPct, 20);
  assert.equal(a.precioReferenciaBase, 10);
});

test('cantidad corta: decisionFalta por defecto y listo si hay número', () => {
  const r = revisar({
    pedidoLineas: [PEDIDO_LATA],
    lineas: [{ productId: '1721', purchaseUnitId: '33', cantidad: 2, precio: 2.5, revisada: true }],
  });
  assert.equal(r.lineas[0].diferencia, 'cantidad');
  assert.equal(r.lineas[0].decisionFalta, 'pendiente');
  assert.equal(r.lineas[0].pedidoCantidadBase, 3);
  assert.equal(r.lineas[0].cantidadBase, 2);
  assert.equal(r.estado, 'listo_confirmar');
  assert.equal(revisar({
    numeroProveedor: '',
    pedidoLineas: [PEDIDO_LATA],
    lineas: [{ productId: '1721', purchaseUnitId: '33', cantidad: 2, precio: 2.5, decisionFalta: 'servida' }],
  }).lineas[0].decisionFalta, 'servida');
});

test('una línea «Del pedido» no cubre hasta indicar la cantidad o marcarla revisada', () => {
  const linea = {
    productId: '1721',
    purchaseUnitId: '33',
    cantidad: 3,
    precio: 2.5,
    precargada: true,
    pedidoLineIndex: 0,
    descripcionLeida: 'Tomate triturado',
  };
  const base = { pedidoLineas: [PEDIDO_LATA], lineas: [linea] };
  const sin = revisar(base);
  assert.equal(sin.comparacion.puedeListo, false);
  assert.equal(sin.estado, 'para_revisar');
  assert.equal(sin.faltas.length, 0);
  assert.equal(sin.lineas[0].revisada, false);
  assert.ok(sin.comparacion.motivosNoListo.includes('Confirma la cantidad recibida de las líneas del pedido'));

  const marcada = revisar({ ...base, lineas: [{ ...linea, revisada: true }] });
  assert.equal(marcada.comparacion.puedeListo, true);
  assert.equal(marcada.estado, 'listo_confirmar');
  assert.equal(marcada.lineas[0].revisada, true);
  assert.equal(marcada.persistir[0].revisada, true);

  const indicada = revisar({ ...base, lineas: [{ ...linea, cantidad: 2 }] });
  assert.equal(indicada.comparacion.puedeListo, true);
  assert.equal(indicada.estado, 'listo_confirmar');
  assert.equal(indicada.lineas[0].decisionFalta, 'pendiente');
  assert.equal(indicada.faltas.length, 0);
});

test('8 UDS a 2,10 € cruzan con 1 Caja 8 a 16,80 €; sin ese formato, bloqueada', () => {
  const formatos = new Map([['100', {
    nombre: 'Burratina',
    formatos: [
      { id: 'ud', nombre: 'UDS', ratio: 1 },
      { id: 'caja', nombre: 'Caja 8', ratio: 8 },
    ],
  }]]);
  const pedido = [{
    lineIndex: 0,
    productId: '100',
    productName: 'Burratina',
    purchaseUnitId: 'caja',
    purchaseUnitName: 'Caja 8',
    orderedQuantity: 1,
    deliveredQuantity: 0,
    price: 16.8,
  }];
  const linea = {
    descripcionLeida: 'Burratina 125g x8',
    unidadLeida: 'UDS',
    cantidad: 8,
    precio: 2.1,
    revisada: true,
  };
  const r = revisar({ formatos, pedidoLineas: pedido, lineas: [linea] });
  assert.equal(r.error, null);
  const l = r.lineas[0];
  assert.equal(l.productId, '100');
  assert.equal(l.purchaseUnitId, 'ud');
  assert.equal(l.pedidoLineIndex, 0);
  assert.equal(l.cantidadBase, 8);
  assert.equal(l.pedidoCantidadBase, 8);
  assert.equal(l.precioBase, 2.1);
  assert.equal(l.pedidoPrecioBase, 2.1);
  assert.equal(l.diferencia, 'ninguna');
  assert.equal(l.bloqueada, false);
  assert.equal(r.estado, 'listo_confirmar');

  const sinUnidad = revisar({
    formatos: new Map([['100', { nombre: 'Burratina', formatos: [{ id: 'caja', nombre: 'Caja 8', ratio: 8 }] }]]),
    pedidoLineas: pedido,
    lineas: [{ ...linea, revisada: false }],
  });
  assert.equal(sinUnidad.error, null);
  assert.equal(sinUnidad.lineas[0].bloqueada, true);
  assert.equal(sinUnidad.lineas[0].diferencia, 'formato_inexistente');
  assert.equal(sinUnidad.lineas[0].comparacion.texto, 'El formato no existe en Ágora');
  assert.equal(sinUnidad.comparacion.puedeListo, false);

  const aceptada = revisar({
    formatos: new Map([['100', { nombre: 'Burratina', formatos: [{ id: 'caja', nombre: 'Caja 8', ratio: 8 }] }]]),
    pedidoLineas: pedido,
    lineas: [linea],
  });
  assert.equal(aceptada.error?.status, 400);
  assert.match(aceptada.error?.message || '', /formato/i);
});

test('dos líneas del mismo producto sirven la misma del pedido, sumando', () => {
  const r = revisar({
    pedidoLineas: [{ ...PEDIDO_LATA, orderedQuantity: 7, price: 2.5 }],
    lineas: [
      { descripcionLeida: 'Tomate triturado 1kg', cantidad: 4, precio: 2.5, revisada: true },
      { descripcionLeida: 'Tomate triturado 1kg', cantidad: 3, precio: 2.5, revisada: true },
    ],
  });
  assert.equal(r.error, null);
  assert.equal(r.lineas[0].pedidoLineIndex, 0);
  assert.equal(r.lineas[1].pedidoLineIndex, 0);
  assert.equal(r.lineas[0].diferencia, 'ninguna');
  assert.equal(r.lineas[1].diferencia, 'ninguna');
  assert.equal(r.lineas[0].purchaseUnitId, '33');
  assert.equal(r.estado, 'listo_confirmar');
  assert.equal(r.faltas.length, 0);
});

test('una propuesta no cubre el pedido hasta aceptarla', () => {
  const linea = { productId: '1721', purchaseUnitId: '33', cantidad: 3, precio: 2.5 };
  const sin = revisar({ pedidoLineas: [PEDIDO_LATA], lineas: [linea] });
  assert.equal(sin.lineas[0].revisada, false);
  assert.equal(sin.comparacion.puedeListo, false);
  assert.notEqual(sin.estado, 'listo_confirmar');
  const aceptada = revisar({ pedidoLineas: [PEDIDO_LATA], lineas: [{ ...linea, revisada: true }] });
  assert.equal(aceptada.estado, 'listo_confirmar');
});

test('el código de proveedor rellena el producto de la equivalencia', () => {
  const r = revisar({
    equivalencias: [{ codigo: '1001340', descripcion: 'Burratina 125g x8', productId: '1721', purchaseUnitId: '33' }],
    pedidoLineas: [PEDIDO_LATA],
    lineas: [{ codigoProveedor: '1001340', descripcionLeida: 'Burratina 125g x8', cantidad: 3, precio: 2.5 }],
  });
  assert.equal(r.lineas[0].productId, '1721');
  assert.equal(r.lineas[0].purchaseUnitId, '33');
  assert.equal(r.lineas[0].equivalenciaAplicada, true);
  assert.equal(r.lineas[0].pedidoLineIndex, 0);
  assert.equal(r.lineas[0].diferencia, 'ninguna');
});

const PPDI_895 = [
  { lineIndex: 0, productId: '2608', productName: 'queso burrata', purchaseUnitId: '179', purchaseUnitName: 'env. 120gr', orderedQuantity: 7, deliveredQuantity: 0, price: 2.1 },
  { lineIndex: 1, productId: '6610', productName: 'masa pinsa', purchaseUnitId: '53', purchaseUnitName: 'env. 230gr', orderedQuantity: 21, deliveredQuantity: 0, price: 2.2 },
  { lineIndex: 2, productId: '6725', productName: 'mozzarella FIOR DI LATTE', purchaseUnitId: '33', purchaseUnitName: 'env. 2kg', orderedQuantity: 2, deliveredQuantity: 0, price: 8.55 },
  { lineIndex: 3, productId: '6733', productName: 'manga crema gorgonzola', purchaseUnitId: '32', purchaseUnitName: 'env. 500gr', orderedQuantity: 1, deliveredQuantity: 0, price: 11.55 },
  { lineIndex: 4, productId: '6734', productName: 'manga crema tiramisu', purchaseUnitId: '119', purchaseUnitName: 'env. 1kg', orderedQuantity: 7, deliveredQuantity: 0, price: 12.99 },
  { lineIndex: 5, productId: '7037', productName: 'manga crema carbonara', purchaseUnitId: '119', purchaseUnitName: 'env. 1kg', orderedQuantity: 8, deliveredQuantity: 0, price: 18.65 },
  { lineIndex: 6, productId: '7084', productName: 'manga crema pistacho', purchaseUnitId: '32', purchaseUnitName: 'env. 500gr', orderedQuantity: 2, deliveredQuantity: 0, price: 7.15 },
];

function lineaNegrini(codigo, descripcion, cantidad, unidad, precio) {
  return { codigoProveedor: codigo, descripcionLeida: descripcion, unidadLeida: unidad, cantidad, precio };
}

test('Negrini cruza las 9 líneas con los nombres reales de PPDI-895', () => {
  const formatos = new Map(PPDI_895.map((p) => [p.productId, { nombre: p.productName, formatos: [] }]));
  const r = revisar({
    formatos,
    pedidoLineas: PPDI_895,
    lineas: [
      lineaNegrini('1001340', 'Burratina 125g x8', 8, 'UDS', 2.1),
      lineaNegrini('1002692', 'Pinsa romana 230g x18', 36, 'UDS', 2.2),
      lineaNegrini('0202016', 'Mozzarella julienne 2kg x4', 4, 'KG', 8.55),
      lineaNegrini('1000929', 'Crema gorgonzola 500g x8', 1, 'UDS', 11.55),
      lineaNegrini('1000925', 'Crema tiramisú 1kg x4', 4, 'UDS', 12.99),
      lineaNegrini('1000925', 'Crema tiramisú 1kg x4', 3, 'UDS', 12.99),
      lineaNegrini('1001790', 'Crema carbonara 1kg x6', 6, 'UDS', 18.65),
      lineaNegrini('1001790', 'Crema carbonara 1kg x6', 2, 'UDS', 18.65),
      lineaNegrini('1000962', 'Crema pistacho 500g x8', 2, 'UDS', 7.15),
    ],
  });
  assert.equal(r.error, null);
  const esperadas = [
    ['2608', 0, '179'],
    ['6610', 1, '53'],
    ['6725', 2, '33'],
    ['6733', 3, '32'],
    ['6734', 4, '119'],
    ['6734', 4, '119'],
    ['7037', 5, '119'],
    ['7037', 5, '119'],
    ['7084', 6, '32'],
  ];
  esperadas.forEach(([productId, indice, unidad], i) => {
    assert.equal(r.lineas[i].productId, productId, `línea ${i}`);
    assert.equal(r.lineas[i].pedidoLineIndex, indice, `línea ${i}`);
    assert.equal(r.lineas[i].purchaseUnitId, unidad, `línea ${i}`);
    assert.equal(r.lineas[i].bloqueada, false, `línea ${i}`);
    assert.equal(r.lineas[i].equivalenciaAplicada, false, `línea ${i}`);
    assert.equal(r.lineas[i].revisada, false, `línea ${i}`);
    assert.match(r.lineas[i].motivoPropuesta, /precio igual/);
  });
  assert.equal(r.lineas[0].motivoPropuesta, 'precio igual');
  assert.match(r.lineas[1].motivoPropuesta, /nombre 50 %/);
  assert.match(r.lineas[3].motivoPropuesta, /nombre 100 %/);
  assert.match(r.lineas[4].motivoPropuesta, /cantidad igual/);
  assert.match(r.lineas[6].motivoPropuesta, /cantidad igual/);
  assert.equal(r.lineas[4].diferencia, 'ninguna');
  assert.equal(r.lineas[6].diferencia, 'ninguna');
});

test('sin parecido, la línea se queda en blanco; si solo queda una pareja, se propone', () => {
  const formatos = new Map([['2608', { nombre: 'queso burrata', formatos: [] }]]);
  const pedido = [PPDI_895[0], { ...PPDI_895[1] }];
  const suelta = revisar({
    formatos,
    pedidoLineas: pedido,
    lineas: [{ descripcionLeida: 'Tornillo zincado', unidadLeida: 'UDS', cantidad: 4, precio: 0.4 }],
  });
  assert.equal(suelta.lineas[0].productId, null);
  assert.equal(suelta.lineas[0].pedidoLineIndex, null);
  assert.equal(suelta.lineas[0].comparacion.texto, 'Falta el producto');

  const unica = revisar({
    formatos,
    pedidoLineas: [PPDI_895[0]],
    lineas: [{ descripcionLeida: 'Tornillo zincado', unidadLeida: 'UDS', cantidad: 4, precio: 0.4 }],
  });
  assert.equal(unica.lineas[0].productId, '2608');
  assert.equal(unica.lineas[0].pedidoLineIndex, 0);
  assert.match(unica.lineas[0].motivoPropuesta, /única pendiente/);
  assert.equal(unica.lineas[0].equivalenciaAplicada, false);
});

const BACALAO = new Map([['1721', { nombre: 'Bacalao', formatos: [{ id: 'kg', nombre: 'kg', ratio: 1 }] }]]);
const PEDIDO_KG = {
  lineIndex: 0,
  productId: '1721',
  productName: 'Bacalao',
  purchaseUnitId: 'kg',
  purchaseUnitName: 'kg',
  orderedQuantity: 1,
  deliveredQuantity: 0,
  price: 17.96,
};

test('7 contra 1 pendiente avisa y, si se acepta, queda listo', () => {
  const linea = {
    productId: '1721',
    purchaseUnitId: 'kg',
    cantidad: 7,
    precio: 17.96,
    descripcionLeida: 'BACALAO',
    precargada: true,
  };
  const r = revisar({
    formatos: BACALAO,
    pedidoLineas: [PEDIDO_KG],
    avisos: [{ tipo: 'entrega_de_mas', nivel: 'ambar', texto: 'aviso viejo' }],
    lineas: [{ ...linea, revisada: true }],
  });
  assert.equal(r.error, null);
  assert.equal(r.lineas[0].diferencia, 'exceso');
  assert.equal(r.lineas[0].revisada, true);
  assert.equal(r.persistir[0].revisada, true);
  assert.equal(r.estado, 'listo_confirmar');
  assert.equal(r.comparacion.puedeListo, true);
  assert.equal(r.lineas[0].comparacion.texto, 'Llega de más: 7 kg frente a 1 pendiente');
  assert.equal(r.comparacion.motivosNoListo.some((m) => /llega de más/i.test(m)), false);
  assert.deepEqual(
    r.avisos.filter((a) => a.tipo === 'entrega_de_mas'),
    [{ tipo: 'entrega_de_mas', nivel: 'ambar', texto: 'Bacalao: Llega de más: 7 kg frente a 1 pendiente' }],
  );

  const sinAceptar = revisar({
    formatos: BACALAO,
    pedidoLineas: [PEDIDO_KG],
    lineas: [{ ...linea, revisada: false }],
  });
  assert.equal(sinAceptar.lineas[0].diferencia, 'exceso');
  assert.equal(sinAceptar.estado, 'con_diferencias');
  assert.equal(sinAceptar.comparacion.puedeListo, false);
  assert.equal(sinAceptar.avisos.filter((a) => a.tipo === 'entrega_de_mas').length, 1);
});

test('2,5 kg contra 2 pendiente, aceptada, queda listo y avisa', () => {
  const r = revisar({
    formatos: BACALAO,
    pedidoLineas: [{ ...PEDIDO_KG, orderedQuantity: 2 }],
    lineas: [{ productId: '1721', purchaseUnitId: 'kg', cantidad: 2.5, precio: 17.96, revisada: true }],
  });
  assert.equal(r.lineas[0].diferencia, 'exceso');
  assert.equal(r.estado, 'listo_confirmar');
  assert.equal(r.lineas[0].comparacion.texto, 'Llega de más: 2,5 kg frente a 2 pendiente');
  assert.equal(r.avisos.filter((a) => a.tipo === 'entrega_de_mas').length, 1);
});

test('1 contra 1 pendiente sigue listo; una cantidad menor sigue siendo falta', () => {
  const justo = revisar({
    formatos: BACALAO,
    pedidoLineas: [PEDIDO_KG],
    lineas: [{ productId: '1721', purchaseUnitId: 'kg', cantidad: 1, precio: 17.96, revisada: true }],
  });
  assert.equal(justo.lineas[0].diferencia, 'ninguna');
  assert.equal(justo.estado, 'listo_confirmar');

  const corta = revisar({
    formatos: BACALAO,
    pedidoLineas: [{ ...PEDIDO_KG, orderedQuantity: 7 }],
    lineas: [{ productId: '1721', purchaseUnitId: 'kg', cantidad: 1, precio: 17.96, revisada: true }],
  });
  assert.equal(corta.lineas[0].diferencia, 'cantidad');
  assert.notEqual(corta.lineas[0].diferencia, 'exceso');
});

test('dos líneas que suman más que el pedido son exceso; si suman lo pendiente, cuadran', () => {
  const deMas = revisar({
    formatos: BACALAO,
    pedidoLineas: [PEDIDO_KG],
    lineas: [
      { productId: '1721', purchaseUnitId: 'kg', cantidad: 0.6, precio: 17.96, revisada: true },
      { productId: '1721', purchaseUnitId: 'kg', cantidad: 0.6, precio: 17.96, revisada: true },
    ],
  });
  assert.equal(deMas.lineas[0].diferencia, 'exceso');
  assert.equal(deMas.lineas[1].diferencia, 'exceso');
  assert.equal(deMas.estado, 'listo_confirmar');
  assert.equal(deMas.avisos.filter((a) => a.tipo === 'entrega_de_mas').length, 2);

  const justo = revisar({
    formatos: BACALAO,
    pedidoLineas: [PEDIDO_KG],
    lineas: [
      { productId: '1721', purchaseUnitId: 'kg', cantidad: 0.4, precio: 17.96, revisada: true },
      { productId: '1721', purchaseUnitId: 'kg', cantidad: 0.6, precio: 17.96, revisada: true },
    ],
  });
  assert.equal(justo.lineas[0].diferencia, 'ninguna');
  assert.equal(justo.lineas[1].diferencia, 'ninguna');
  assert.equal(justo.estado, 'listo_confirmar');
});

test('lo ya servido del pedido cuenta: 2 contra 1 pendiente es exceso', () => {
  const r = revisar({
    formatos: BACALAO,
    pedidoLineas: [{ ...PEDIDO_KG, orderedQuantity: 3, deliveredQuantity: 2 }],
    lineas: [{ productId: '1721', purchaseUnitId: 'kg', cantidad: 2, precio: 17.96, revisada: true }],
  });
  assert.equal(r.lineas[0].pedidoCantidadBase, 1);
  assert.equal(r.lineas[0].diferencia, 'exceso');
  assert.equal(r.estado, 'listo_confirmar');
  assert.equal(r.avisos.filter((a) => a.tipo === 'entrega_de_mas').length, 1);
});

test('la tolerancia de exceso solo decide el aviso, y el peso usa IsSoldByWeight', () => {
  const peso = new Map([['1721', { nombre: 'Bacalao', IsSoldByWeight: true, formatos: [{ id: 'kg', nombre: 'kg', ratio: 1 }] }]]);
  const dentro = revisar({
    config: { ...CONFIG, toleranciaExcesoPct: { peso: 50, unidad: 0 } },
    formatos: peso,
    pedidoLineas: [PEDIDO_KG],
    lineas: [{ productId: '1721', purchaseUnitId: 'kg', cantidad: 1.2, precio: 17.96, revisada: true }],
  });
  assert.equal(dentro.lineas[0].diferencia, 'ninguna');
  assert.equal(dentro.estado, 'listo_confirmar');
  assert.equal(dentro.avisos.some((a) => a.tipo === 'entrega_de_mas'), false);

  const fuera = revisar({
    config: { ...CONFIG, toleranciaExcesoPct: { peso: 0, unidad: 50 } },
    formatos: peso,
    pedidoLineas: [PEDIDO_KG],
    lineas: [{ productId: '1721', purchaseUnitId: 'kg', cantidad: 1.2, precio: 17.96, revisada: true }],
  });
  assert.equal(fuera.lineas[0].diferencia, 'exceso');
  assert.equal(fuera.estado, 'listo_confirmar');
});

test('aceptar guarda revisada y quitarla no la deja escrita', () => {
  const base = {
    hayPedido: false,
    lineas: [{ productId: '1721', purchaseUnitId: '33', cantidad: 1, precio: 2.5, descripcionLeida: 'TOMATE' }],
  };
  const aceptada = revisar({ ...base, lineas: [{ ...base.lineas[0], revisada: true }] });
  assert.equal(aceptada.error, null);
  assert.equal(aceptada.persistir[0].revisada, true);
  assert.equal(aceptada.lineas[0].revisada, true);

  const quitada = revisar({ ...base, lineas: [{ ...base.lineas[0], revisada: false }] });
  assert.equal(quitada.error, null);
  assert.equal(quitada.persistir[0].revisada, undefined);
  assert.equal(quitada.lineas[0].revisada, false);
});

test('una línea bloqueada no se acepta aunque el cliente lo pida', () => {
  const sinProducto = revisar({
    hayPedido: false,
    lineas: [{ cantidad: 1, precio: 1, revisada: true, descripcionLeida: 'SIN CODIGO' }],
  });
  assert.equal(sinProducto.error?.status, 400);
  assert.match(sinProducto.error?.message || '', /producto/i);
  assert.equal(sinProducto.persistir, undefined);

  const formato = revisar({
    hayPedido: false,
    lineas: [{ productId: '1721', purchaseUnitId: 'no-existe', cantidad: 1, precio: 1, revisada: true }],
  });
  assert.equal(formato.error?.status, 400);
  assert.match(formato.error?.message || '', /formato/i);

  const sinAceptar = revisar({
    hayPedido: false,
    lineas: [{ cantidad: 1, precio: 1, revisada: false, descripcionLeida: 'SIN CODIGO' }],
  });
  assert.equal(sinAceptar.error, null);
  assert.equal(sinAceptar.lineas[0].bloqueada, true);
  assert.equal(sinAceptar.persistir[0].revisada, undefined);

  const yaGuardada = revisar({
    estricto: false,
    hayPedido: false,
    lineas: [{ cantidad: 1, precio: 1, revisada: true, descripcionLeida: 'SIN CODIGO' }],
  });
  assert.equal(yaGuardada.error, null);
  assert.equal(yaGuardada.lineas[0].bloqueada, true);
});

test('la cantidad corta aceptada se queda en dejar pendiente', () => {
  const corta = revisar({
    pedidoLineas: [PEDIDO_LATA],
    lineas: [{
      productId: '1721', purchaseUnitId: '33', cantidad: 1, precio: 2.5, revisada: true, decisionFalta: 'pendiente',
    }],
  });
  assert.equal(corta.error, null);
  assert.equal(corta.lineas[0].diferencia, 'cantidad');
  assert.equal(corta.lineas[0].revisada, true);
  assert.equal(corta.lineas[0].decisionFalta, 'pendiente');
  assert.equal(corta.persistir[0].decisionFalta, 'pendiente');
  assert.equal(corta.estado, 'listo_confirmar');

  const servida = revisar({
    pedidoLineas: [PEDIDO_LATA],
    lineas: [{
      productId: '1721', purchaseUnitId: '33', cantidad: 1, precio: 2.5, revisada: true, decisionFalta: 'servida',
    }],
  });
  assert.equal(servida.lineas[0].decisionFalta, 'servida');
});

test('servida se conserva al quitar la aceptación y volver a aceptar desde el icono', () => {
  const linea = {
    productId: '1721', purchaseUnitId: '33', cantidad: 1, precio: 2.5, decisionFalta: 'servida',
  };
  const aceptada = revisar({ pedidoLineas: [PEDIDO_LATA], lineas: [{ ...linea, revisada: true }] });
  assert.equal(aceptada.error, null);
  assert.equal(aceptada.lineas[0].revisada, true);
  assert.equal(aceptada.lineas[0].decisionFalta, 'servida');
  assert.equal(aceptada.persistir[0].decisionFalta, 'servida');

  const quitada = revisar({ pedidoLineas: [PEDIDO_LATA], lineas: [{ ...linea, revisada: false }] });
  assert.equal(quitada.lineas[0].revisada, false);
  assert.equal(quitada.persistir[0].revisada, undefined);
  assert.equal(quitada.lineas[0].decisionFalta, 'servida');
  assert.equal(quitada.persistir[0].decisionFalta, 'servida');

  const otraVez = revisar({ pedidoLineas: [PEDIDO_LATA], lineas: [{ ...linea, revisada: true }] });
  assert.equal(otraVez.lineas[0].revisada, true);
  assert.equal(otraVez.lineas[0].decisionFalta, 'servida');
  assert.equal(otraVez.persistir[0].decisionFalta, 'servida');
});
