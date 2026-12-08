/**
 * Puntuación albarán ↔ pedido (puro): tramos de fecha, importe con tolerancia
 * y con IVA, productos por texto y por equivalencia, renormalización, umbral
 * y margen, y textos de los motivos.
 */

import test from 'node:test';
import { strict as assert } from 'node:assert';

process.env.AWS_REGION = process.env.AWS_REGION || 'eu-west-3';

const {
  comprobacionAlbaran,
  contextoAlbaran,
  elegirPropuesta,
  lineasLeidasComparables,
  puntuarCandidato,
  puntuarFecha,
  puntuarImporte,
  puntuarProductos,
  textoDuplicado,
  tokensDescripcion,
} = await import('../lib/albaranes/vinculo.js');

const CONFIG = { diasVentana: 21, toleranciaCuadraEur: 5, diasAvisoFecha: 7 };

const cerca = (a, b, eps = 1e-4) => assert.ok(Math.abs(a - b) < eps, `${a} ≉ ${b}`);

test('tokensDescripcion: sin palabras cortas, números ni unidades', () => {
  assert.deepEqual([...tokensDescripcion('Tomate triturado LATA 3 kg 1KG de la huerta')], ['TOMATE', 'TRITURADO', 'HUERTA']);
  assert.deepEqual([...tokensDescripcion('Agua mineral 1,5 L caja x 6 uds')], ['AGUA', 'MINERAL']);
});

test('fecha: 0–2 días antes = 1; decae hasta la ventana; posterior decae en 3 días', () => {
  assert.deepEqual(puntuarFecha('2026-11-27', '2026-11-27', 21), { s: 1, motivo: 'Pedido del 27/11, el mismo día del albarán' });
  assert.deepEqual(puntuarFecha('2026-11-27', '2026-11-25', 21), { s: 1, motivo: 'Pedido del 25/11, 2 días antes del albarán' });
  assert.equal(puntuarFecha('2026-11-27', '2026-11-26', 21).motivo, 'Pedido del 26/11, 1 día antes del albarán');
  // Δ = 12 → 1 − 10/19
  cerca(puntuarFecha('2026-11-27', '2026-11-15', 21).s, 1 - 10 / 19);
  assert.equal(puntuarFecha('2026-11-27', '2026-11-06', 21).s, 0);
  assert.equal(puntuarFecha('2026-11-27', '2026-10-01', 21).s, 0);
  const posterior = puntuarFecha('2026-11-27', '2026-11-28', 21);
  cerca(posterior.s, 2 / 3);
  assert.equal(posterior.motivo, 'Pedido 1 día posterior al albarán');
  assert.equal(puntuarFecha('2026-11-27', '2026-11-29', 21).motivo, 'Pedido 2 días posteriores al albarán');
  assert.equal(puntuarFecha('2026-11-27', '2026-11-30', 21).s, 0);
  assert.equal(puntuarFecha('', '2026-11-30', 21), null);
});

test('importe: tolerancia en euros, caída lineal hasta el 50 % y lo pendiente', () => {
  assert.equal(puntuarImporte({ importe: null }, { importe: 100 }, 5), null);
  const dentro = puntuarImporte({ importe: 180.1 }, { importe: 184.2 }, 5);
  assert.equal(dentro.s, 1);
  assert.equal(dentro.motivo, '184,20 € pedidos frente a 180,10 € leídos (−2 %)');
  // 25 % de diferencia → 1 − 0,25/0,5 = 0,5
  cerca(puntuarImporte({ importe: 75 }, { importe: 100 }, 5).s, 0.5);
  assert.equal(puntuarImporte({ importe: 40 }, { importe: 100 }, 5).s, 0);
  // Servido en parte: cuadra con lo pendiente.
  const pend = puntuarImporte({ importe: 50 }, { importe: 100, importePendiente: 50 }, 5);
  assert.equal(pend.s, 1);
  assert.match(pend.motivo, /^50,00 € pendientes frente a 50,00 € leídos/);
});

test('importe con IVA: compara también con P × 1,10 y P × 1,21', () => {
  const iva10 = puntuarImporte({ importe: 110, importeConIva: true }, { importe: 100 }, 1);
  assert.equal(iva10.s, 1);
  assert.equal(iva10.motivo, '110,00 € pedidos con IVA frente a 110,00 € leídos con IVA (0 %)');
  assert.equal(puntuarImporte({ importe: 121, importeConIva: true }, { importe: 100 }, 1).s, 1);
  assert.ok(puntuarImporte({ importe: 121, importeConIva: false }, { importe: 100 }, 1).s < 1);
});

test('contexto: base, o suma de importes leídos, o total con IVA; sin fecha impresa usa fechaAlbaran', () => {
  const base = contextoAlbaran({ totalesLeidos: { base: 100, total: 121 }, fechaProveedor: '2026-11-27', fechaAlbaran: '2026-11-29' }, [], CONFIG);
  assert.equal(base.importe, 100);
  assert.equal(base.importeConIva, false);
  assert.equal(base.fechaRef, '2026-11-27');
  assert.equal(base.sinFechaImpresa, false);
  const suma = contextoAlbaran({ fechaAlbaran: '2026-11-29' }, [
    { importeLeido: 10.1 }, { importeLeido: 5.2 }, { importeLeido: 99, precargada: true },
  ], CONFIG);
  assert.equal(suma.importe, 15.3);
  assert.equal(suma.fechaRef, '2026-11-29');
  assert.equal(suma.sinFechaImpresa, true);
  const total = contextoAlbaran({ totalesLeidos: { total: 121 }, fechaAlbaran: '2026-11-29' }, [], CONFIG);
  assert.equal(total.importe, 121);
  assert.equal(total.importeConIva, true);
});

test('productos: por texto (≥ 60 % de las palabras del pedido) y por equivalencia; las precargadas no cuentan', () => {
  const leidas = lineasLeidasComparables([
    { descripcionLeida: 'TOMATE TRITURADO LATA 3KG' },
    { descripcionLeida: 'ACEITE OLIVA VIRGEN 5L' },
    { descripcionLeida: 'XYZ-889 REF RARA' },
    { descripcionLeida: 'Tomate triturado', precargada: true },
    { cantidadLeida: 3 },
  ]);
  assert.equal(leidas.length, 3);
  const pedido = [
    { productId: '1721', productName: 'Tomate triturado' },
    { productId: '1800', productName: 'Aceite de oliva virgen extra' },
    { productId: '1900', productName: 'Sal gorda' },
  ];
  const sinEq = puntuarProductos(leidas, pedido);
  // Aceite: OLIVA, VIRGEN, ACEITE de ACEITE, OLIVA, VIRGEN, EXTRA = 3/4 ≥ 0,6.
  assert.equal(sinEq.m, 2);
  assert.equal(sinEq.n, 3);
  cerca(sinEq.s, (2 * 2) / (3 + 3));
  assert.equal(sinEq.motivo, '2 de 3 productos en común');

  const eq = new Map([['XYZ 889 REF RARA', '1900']]);
  const conEq = puntuarProductos(leidas, pedido, eq);
  assert.equal(conEq.m, 3);
  assert.equal(conEq.s, 1);
  assert.equal(conEq.motivo, '3 de 3 productos en común (1 por equivalencia)');
  // Uno a uno: dos líneas iguales no emparejan dos veces el mismo producto.
  const repetidas = puntuarProductos(
    [{ descripcionLeida: 'Tomate triturado' }, { descripcionLeida: 'Tomate triturado' }],
    [{ productId: '1', productName: 'Tomate triturado' }],
  );
  assert.equal(repetidas.m, 1);
  assert.equal(puntuarProductos([], pedido), null);
});

const PEDIDO = {
  serie: 'MIA', numero: 57, fecha: '2026-11-25', status: 'Confirmed', origen: 'MIA', importe: 184.2, numLineas: 2,
};
const LINEAS_PEDIDO = [
  { productId: '1721', productName: 'Tomate triturado', orderedQuantity: 2, deliveredQuantity: 0, price: 6.4 },
  { productId: '1800', productName: 'Aceite oliva', orderedQuantity: 1, deliveredQuantity: 0, price: 171.4 },
];

test('candidato: renormaliza con 0 líneas leídas (sin IA) y con solo fecha', () => {
  const sinIa = contextoAlbaran({ fechaProveedor: '2026-11-27', fechaAlbaran: '2026-11-29', totalesLeidos: { base: 180.1 }, iaUsada: false }, [], CONFIG);
  const c = puntuarCandidato(sinIa, PEDIDO, LINEAS_PEDIDO);
  assert.equal(c.desglose.productos, null);
  assert.equal(c.desglose.fecha, 1);
  assert.equal(c.desglose.importe, 1);
  assert.equal(c.puntuacion, 1);
  assert.equal(c.porcentaje, 100);
  assert.deepEqual(c.motivos, [
    'Mismo proveedor y almacén',
    'Pedido del 25/11, 2 días antes del albarán',
    '184,20 € pedidos frente a 180,10 € leídos (−2 %)',
    'Sin líneas leídas: no se comparan productos',
  ]);

  const soloFecha = contextoAlbaran({ fechaAlbaran: '2026-11-29' }, [], CONFIG);
  const f = puntuarCandidato(soloFecha, { ...PEDIDO, fecha: '2026-11-15' });
  assert.deepEqual(f.desglose, { fecha: f.desglose.fecha, productos: null, importe: null });
  cerca(f.puntuacion, 1 - 12 / 19);
  assert.ok(f.motivos.includes('Sin fecha impresa'));
  assert.ok(f.motivos.includes('Sin importe leído'));
});

test('candidato: con IA pondera fecha 0,35, productos 0,40 e importe 0,25; borrador × 0,95', () => {
  const ctx = contextoAlbaran({
    fechaProveedor: '2026-11-27', fechaAlbaran: '2026-11-29', totalesLeidos: { base: 92.1 }, iaUsada: true,
  }, [{ descripcionLeida: 'Tomate triturado lata' }], CONFIG);
  const c = puntuarCandidato(ctx, PEDIDO, LINEAS_PEDIDO);
  // productos: 2·1/(1+2) = 0,6667; importe: |92,1 − 184,2| / 184,2 = 0,5 → 0
  cerca(c.desglose.productos, 2 / 3);
  assert.equal(c.desglose.importe, 0);
  cerca(c.puntuacion, (0.35 * 1 + 0.4 * (2 / 3) + 0.25 * 0) / 1);
  assert.ok(c.motivos.includes('1 de 2 productos en común'));

  const borrador = puntuarCandidato(ctx, { ...PEDIDO, status: 'Draft' }, LINEAS_PEDIDO);
  cerca(borrador.puntuacion, c.puntuacion * 0.95);
  assert.equal(borrador.motivos.at(-1), 'Pedido en borrador');

  const parcial = puntuarCandidato(ctx, { ...PEDIDO, status: 'PartialDelivery', copiadoPor: 'busqueda' }, [
    { ...LINEAS_PEDIDO[0], deliveredQuantity: 1 }, LINEAS_PEDIDO[1],
  ]);
  assert.ok(parcial.motivos.includes('Servido parcialmente'));
  assert.equal(parcial.motivos.at(-1), 'Encontrado buscando en Ágora');
});

const cand = (puntuacion, desglose = { fecha: 1, productos: null, importe: 1 }, extra = {}) => ({
  serie: 'MIA', numero: Math.round(puntuacion * 1000), fecha: '2026-11-25', puntuacion, desglose, ...extra,
});

test('umbral y margen: ≥ 0,60 y 0,15 por encima del segundo, o único; solo fecha exige único', () => {
  assert.equal(elegirPropuesta([]), null);
  assert.equal(elegirPropuesta([cand(0.59)]), null);
  assert.equal(elegirPropuesta([cand(0.6)]).puntuacion, 0.6);
  assert.equal(elegirPropuesta([cand(0.8), cand(0.65)]).puntuacion, 0.8);
  assert.equal(elegirPropuesta([cand(0.8), cand(0.7)]), null);
  assert.equal(elegirPropuesta([cand(0.7), cand(0.9)]).puntuacion, 0.9);
  const soloFecha = { fecha: 1, productos: null, importe: null };
  assert.equal(elegirPropuesta([cand(1, soloFecha)]).puntuacion, 1);
  assert.equal(elegirPropuesta([cand(1, soloFecha), cand(0.1, soloFecha)]), null);
});

test('los umbrales de autovinculación se leen de albaranes_config', async () => {
  const { sanearConfig } = await import('../lib/albaranes/config.js');
  const def = sanearConfig(null);
  assert.equal(def.umbralPropuesta, 0.6);
  assert.equal(def.margenPropuesta, 0.15);
  const bajo = sanearConfig({ umbralPropuesta: 0.5, margenPropuesta: 0.1 });
  assert.equal(bajo.umbralPropuesta, 0.5);
  assert.equal(bajo.margenPropuesta, 0.1);
  const mal = sanearConfig({ umbralPropuesta: 2, margenPropuesta: -1 });
  assert.equal(mal.umbralPropuesta, 0.6);
  assert.equal(mal.margenPropuesta, 0.15);
  assert.deepEqual(def.toleranciaExcesoPct, { peso: 0, unidad: 0 });
  assert.equal(def.envioExceso, 'partir');
  assert.deepEqual(sanearConfig({ toleranciaExcesoPct: { peso: 3 } }).toleranciaExcesoPct, { peso: 3, unidad: 0 });
  assert.deepEqual(sanearConfig({ toleranciaExcesoPct: { peso: -1, unidad: 200 } }).toleranciaExcesoPct, { peso: 0, unidad: 0 });
  assert.equal(sanearConfig({ envioExceso: 'entero' }).envioExceso, 'entero');
  assert.equal(sanearConfig({ envioExceso: 'todo' }).envioExceso, 'partir');

  assert.equal(elegirPropuesta([cand(0.5)]), null);
  assert.equal(elegirPropuesta([cand(0.5)], bajo).puntuacion, 0.5);
  assert.equal(elegirPropuesta([cand(0.8), cand(0.7)], def), null);
  assert.equal(elegirPropuesta([cand(0.8), cand(0.7)], bajo).puntuacion, 0.8);
});

test('comprobación de los datos leídos y texto del duplicado', () => {
  const ok = comprobacionAlbaran({
    supplierId: '412', proveedorNombre: 'SUR', cifLeido: 'B18123455', numeroProveedor: 'A-1',
    fechaProveedor: '2026-11-27', fechaAlbaran: '2026-11-29', totalesLeidos: { base: 10, iva: 2.1, total: 12.1 },
    duplicadoComprobadoEn: '2026-11-29T10:00:00.000Z',
  }, CONFIG);
  assert.deepEqual(ok.map((c) => [c.clave, c.estado]), [
    ['proveedor', 'ok'], ['numero', 'ok'], ['fecha', 'ok'], ['totales', 'ok'], ['duplicado', 'ok'],
  ]);
  assert.equal(ok[0].texto, 'SUR (por el CIF B18123455)');
  assert.equal(ok[3].texto, 'Base 10,00 €, IVA 2,10 €, total 12,10 €');

  const mal = comprobacionAlbaran({
    fechaProveedor: '2026-11-01', fechaAlbaran: '2026-11-29',
    avisos: [{ tipo: 'proveedor_varios' }],
    duplicado: { en: 'agora', referencia: 'A-1', serie: 'AC', numero: 6250, fecha: '2026-11-20' },
  }, CONFIG);
  const porClave = Object.fromEntries(mal.map((c) => [c.clave, c]));
  assert.equal(porClave.proveedor.estado, 'error');
  assert.match(porClave.proveedor.texto, /varios proveedores/);
  assert.equal(porClave.numero.estado, 'aviso');
  assert.equal(porClave.fecha.estado, 'aviso');
  assert.match(porClave.fecha.texto, /a 28 días/);
  assert.equal(porClave.totales.estado, 'aviso');
  assert.equal(porClave.duplicado.estado, 'error');
  assert.equal(porClave.duplicado.texto, 'El albarán nº A-1 de este proveedor ya está en Ágora (AC-6250) del 20/11/2026.');
  assert.equal(
    textoDuplicado({ en: 'igp', referencia: '4410', serie: 'MIAAL', numero: 3 }),
    'El albarán nº 4410 de este proveedor ya está subido en IGP y enviado como MIAAL-3.',
  );
});
