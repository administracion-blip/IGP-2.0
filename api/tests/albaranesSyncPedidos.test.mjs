/**
 * Sincronización «Pedidos a proveedor» con Ágora simulado.
 *
 * - Copia META y líneas; la segunda pasada actualiza y borra las líneas que ya
 *   no vienen.
 * - Un día que falla se cuenta y no para los demás.
 * - Dos ejecuciones no se solapan (en memoria y con el cerrojo de Igp_Ajustes).
 * - Selecciona los albaranes para rehacer propuestas y reintentar lecturas por
 *   índice, sin ningún Scan.
 */

import test, { after } from 'node:test';
import { strict as assert } from 'node:assert';
import http from 'node:http';
import express from 'express';

process.env.AWS_REGION = process.env.AWS_REGION || 'eu-west-3';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'secreto-solo-para-las-pruebas-de-pedidos-proveedor';

const { docClient, tables } = await import('../lib/db.js');
const { crearDynamoMemoria } = await import('./dynamoMemoria.mjs');
const { invalidarConfigAlbaranes, PK_CONFIG, SK_CONFIG } = await import('../lib/albaranes/config.js');
const {
  MENSAJE_CERROJO_PERDIDO,
  MENSAJE_EN_CURSO,
  PK_CERROJO,
  SK_CERROJO,
  sincronizarPedidosProveedor,
} = await import('../lib/albaranes/syncPedidos.js');
const { GSI_ALMACEN_CREADO, GSI_DOC_PROVEEDOR, GSI_PROVEEDOR_FECHA } = await import('../lib/albaranes/keys.js');
const { PK_ESTADO_SYNC, SK_ESTADO_SYNC } = await import('../lib/albaranes/pedidosCopia.js');
const { fijarFuentesSync } = await import('../lib/albaranes/syncPedidos.js');
const { fijarFuentesDuplicados } = await import('../lib/albaranes/duplicados.js');
const { default: albaranesRouter } = await import('../routes/albaranesProveedor.js');

const AHORA = '2026-11-29T12:00:00.000Z';
const DIAS = ['2026-11-27', '2026-11-28', '2026-11-29'];

function preparar({ diasVentana = 3 } = {}) {
  const db = crearDynamoMemoria({ paginaTam: 2 });
  db.crearTabla(tables.ajustes, { hashKey: 'PK', rangeKey: 'SK' });
  db.crearTabla(tables.rolesPermisos, { hashKey: 'PK', rangeKey: 'SK' });
  db.crearTabla(tables.pedidosProveedorAgora, {
    hashKey: 'PK',
    rangeKey: 'SK',
    indices: { [GSI_PROVEEDOR_FECHA]: { hashKey: 'gsi_proveedor', rangeKey: 'gsi_fecha' } },
  });
  db.crearTabla(tables.albaranesProveedor, {
    hashKey: 'PK',
    rangeKey: 'SK',
    indices: {
      [GSI_ALMACEN_CREADO]: { hashKey: 'gsi_almacen', rangeKey: 'gsi_creado_en' },
      [GSI_DOC_PROVEEDOR]: { hashKey: 'gsi_doc_proveedor' },
    },
  });
  db.crearTabla(tables.equivalenciasProveedor, { hashKey: 'PK', rangeKey: 'SK' });
  if (diasVentana != null) db.sembrar(tables.ajustes, { PK: PK_CONFIG, SK: SK_CONFIG, diasVentana });
  db.instalar(docClient);
  invalidarConfigAlbaranes();
  return db;
}

function pedido({ serie = 'MIA', numero = 57, fecha = '2026-11-28', status = 'Confirmed', lineas } = {}) {
  return {
    Serie: serie,
    Number: numero,
    Date: fecha,
    Status: status,
    Supplier: { Id: 412, FiscalName: 'DISTRIBUCIONES SUR, S.L.', Cif: 'b-18123456' },
    Warehouse: { Id: 1, Name: 'Almacén General' },
    Lines: lineas ?? [
      { Index: 0, ProductId: 1721, ProductName: 'Tomate triturado', PurchaseUnitId: 31, PurchaseUnitName: 'Lata 3,2 kg', OrderedQuantity: 2, DeliveredQuantity: 0, Price: 6.4, VatId: 4, VatRate: 0.1, SurchargeRate: 0.014 },
      { Index: 1, ProductId: 1800, ProductName: 'Aceite', PurchaseUnitId: 40, PurchaseUnitName: 'Garrafa 5 l', OrderedQuantity: 1, DeliveredQuantity: 0, Price: 25 },
    ],
  };
}

/** Ágora simulado: `porDia[dia]` es la lista de pedidos o una función que lanza. */
function agora(porDia) {
  const llamadas = [];
  const exportPurchaseOrders = async (dia) => {
    llamadas.push(dia);
    const v = porDia[dia];
    if (typeof v === 'function') return v();
    return { PurchaseOrders: v ?? [] };
  };
  return { llamadas, exportPurchaseOrders };
}

function opciones(exportar, extra = {}) {
  return {
    exportPurchaseOrders: exportar.exportPurchaseOrders,
    listarAlmacenes: async () => ['1'],
    ahora: AHORA,
    pausaEntreDiasMs: 0,
    ...extra,
  };
}

function scans(db) {
  return db.operaciones.filter((o) => o.tipo === 'ScanCommand').length;
}

test('pedidos nuevos: META con sus índices y líneas sin índices', async () => {
  const db = preparar();
  const ag = agora({
    '2026-11-28': [pedido(), pedido({ serie: 'AC', numero: 9, status: 'Delivered', lineas: [
      { Index: 0, ProductId: 5, ProductName: 'Sal', PurchaseUnitId: 1, PurchaseUnitName: 'Kg', OrderedQuantity: 3, DeliveredQuantity: 3, Price: 1 },
    ] })],
  });
  const r = await sincronizarPedidosProveedor(opciones(ag));

  assert.deepEqual(ag.llamadas, DIAS);
  assert.equal(r.ok, true);
  assert.equal(r.leidos, 2);
  assert.equal(r.nuevos, 2);
  assert.equal(r.actualizados, 0);
  assert.equal(r.lineasBorradas, 0);
  assert.equal(r.diasConError, 0);
  assert.equal(r.propuestasRehechas, 0);
  assert.equal(r.reintentados, 0);
  assert.equal(r.mensaje, '2 pedidos: 2 nuevos, 0 actualizados');

  const meta = db.obtener(tables.pedidosProveedorAgora, { PK: 'PO#MIA#57', SK: 'META' });
  assert.equal(meta.serie, 'MIA');
  assert.equal(meta.numero, 57);
  assert.equal(meta.origen, 'MIA');
  assert.equal(meta.fecha, '2026-11-28');
  assert.equal(meta.status, 'Confirmed');
  assert.equal(meta.supplierId, '412');
  assert.equal(meta.supplierName, 'DISTRIBUCIONES SUR, S.L.');
  assert.equal(meta.supplierCif, 'B18123456');
  assert.equal(meta.warehouseId, '000001');
  assert.equal(meta.warehouseName, 'Almacén General');
  assert.equal(meta.numLineas, 2);
  assert.equal(meta.importe, 37.8);
  assert.equal(meta.pendiente, true);
  assert.equal(meta.sincronizadoEn, AHORA);
  assert.equal(meta.gsi_proveedor, '412');
  assert.equal(meta.gsi_fecha, '2026-11-28#MIA#57');

  const otro = db.obtener(tables.pedidosProveedorAgora, { PK: 'PO#AC#9', SK: 'META' });
  assert.equal(otro.origen, 'AGORA');
  assert.equal(otro.pendiente, false);

  const linea = db.obtener(tables.pedidosProveedorAgora, { PK: 'PO#MIA#57', SK: 'LINEA#000' });
  assert.deepEqual(linea, {
    PK: 'PO#MIA#57', SK: 'LINEA#000', lineIndex: 0,
    productId: '1721', productName: 'Tomate triturado',
    purchaseUnitId: '31', purchaseUnitName: 'Lata 3,2 kg',
    orderedQuantity: 2, deliveredQuantity: 0, price: 6.4,
    vatId: 4, vatRate: 0.1, surchargeRate: 0.014,
    sincronizadoEn: AHORA,
  });
  for (const it of db.listar(tables.pedidosProveedorAgora)) {
    const gsi = Object.keys(it).filter((c) => c.startsWith('gsi_'));
    if (it.SK === 'META') assert.ok(gsi.every((c) => it[c] !== ''));
    else assert.deepEqual(gsi, [], `${it.PK}/${it.SK} no debe entrar en el índice`);
  }
  assert.equal(db.obtener(tables.ajustes, { PK: PK_CERROJO, SK: SK_CERROJO }), null, 'el cerrojo se suelta');
});

test('segunda pasada: actualiza estado y entregado y borra las líneas que ya no vienen', async () => {
  const db = preparar();
  await sincronizarPedidosProveedor(opciones(agora({ '2026-11-28': [pedido()] })));
  const r = await sincronizarPedidosProveedor(opciones(agora({
    '2026-11-28': [pedido({
      status: 'PartialDelivery',
      lineas: [{ Index: 0, ProductId: 1721, ProductName: 'Tomate triturado', PurchaseUnitId: 31, PurchaseUnitName: 'Lata 3,2 kg', OrderedQuantity: 2, DeliveredQuantity: 1, Price: 6.4 }],
    })],
  })));

  assert.equal(r.leidos, 1);
  assert.equal(r.nuevos, 0);
  assert.equal(r.actualizados, 1);
  assert.equal(r.lineasBorradas, 1);
  assert.match(r.mensaje, /1 pedidos: 0 nuevos, 1 actualizados · 1 líneas borradas/);
  const meta = db.obtener(tables.pedidosProveedorAgora, { PK: 'PO#MIA#57', SK: 'META' });
  assert.equal(meta.status, 'PartialDelivery');
  assert.equal(meta.numLineas, 1);
  assert.equal(db.obtener(tables.pedidosProveedorAgora, { PK: 'PO#MIA#57', SK: 'LINEA#000' }).deliveredQuantity, 1);
  assert.equal(db.obtener(tables.pedidosProveedorAgora, { PK: 'PO#MIA#57', SK: 'LINEA#001' }), null);

  const sinCambios = await sincronizarPedidosProveedor(opciones(agora({
    '2026-11-28': [pedido({ status: 'PartialDelivery', lineas: [{ Index: 0, ProductId: 1721, OrderedQuantity: 2, DeliveredQuantity: 1 }] })],
  })));
  assert.equal(sinCambios.lineasBorradas, 0);
  assert.equal(db.listar(tables.pedidosProveedorAgora).length, 2);
});

test('un pedido repetido en la respuesta del día se escribe una vez (vale el último)', async () => {
  const db = preparar();
  const enviar = docClient.send;
  const clavesPorLote = [];
  docClient.send = (cmd) => {
    if (cmd?.constructor?.name === 'BatchWriteCommand') {
      for (const lista of Object.values(cmd.input.RequestItems)) {
        clavesPorLote.push(lista.map((p) => `${p.PutRequest.Item.PK}|${p.PutRequest.Item.SK}`));
      }
    }
    return enviar(cmd);
  };
  try {
    const r = await sincronizarPedidosProveedor(opciones(agora({
      '2026-11-28': [pedido({ status: 'Confirmed' }), pedido({ status: 'PartialDelivery' })],
    })));
    assert.equal(r.leidos, 1);
    assert.equal(r.nuevos, 1);
    assert.equal(r.actualizados, 0);
  } finally {
    docClient.send = enviar;
  }
  assert.ok(clavesPorLote.length > 0);
  for (const claves of clavesPorLote) assert.equal(new Set(claves).size, claves.length, 'claves repetidas en el BatchWrite');
  assert.equal(db.obtener(tables.pedidosProveedorAgora, { PK: 'PO#MIA#57', SK: 'META' }).status, 'PartialDelivery');
});

test('si otra ejecución se queda el cerrojo, se abandona sin pasos posteriores ni tocar su cerrojo', async () => {
  const db = preparar();
  const ajeno = { PK: PK_CERROJO, SK: SK_CERROJO, ejecucion: 'otra', expiraEn: '2999-01-01T00:00:00.000Z' };
  const ag = agora({
    '2026-11-27': () => {
      db.sembrar(tables.ajustes, ajeno);
      return { PurchaseOrders: [pedido({ fecha: '2026-11-27' })] };
    },
    '2026-11-28': [pedido({ serie: 'AC', numero: 9 })],
  });
  db.sembrar(tables.albaranesProveedor, {
    PK: 'ALB#a1', SK: 'META', estado: 'para_revisar', gsi_almacen: '000001', gsi_creado_en: '2026-11-28T10:00:00.000Z',
  });
  let pasos = 0;
  const r = await sincronizarPedidosProveedor(opciones(ag, {
    rehacerPropuestas: async () => { pasos += 1; return 1; },
    reintentarLecturas: async () => { pasos += 1; return 1; },
  }));
  assert.equal(r.ok, false);
  assert.equal(r.mensaje, MENSAJE_CERROJO_PERDIDO);
  assert.equal(r.error, MENSAJE_CERROJO_PERDIDO);
  assert.equal(r.leidos, 1);
  assert.deepEqual(ag.llamadas, ['2026-11-27']);
  assert.equal(pasos, 0);
  assert.equal(db.operaciones.filter((o) => o.tabla === tables.albaranesProveedor).length, 0);
  assert.equal(db.obtener(tables.pedidosProveedorAgora, { PK: 'PO#AC#9', SK: 'META' }), null);
  assert.deepEqual(db.obtener(tables.ajustes, { PK: PK_CERROJO, SK: SK_CERROJO }), ajeno);
});

test('un día que falla se cuenta y no para los demás', async () => {
  const db = preparar();
  const ag = agora({
    '2026-11-27': () => { throw new Error('Ágora respondió 503'); },
    '2026-11-28': [pedido()],
    '2026-11-29': () => ({ algo: 'raro' }),
  });
  const r = await sincronizarPedidosProveedor(opciones(ag));
  assert.deepEqual(ag.llamadas, DIAS);
  assert.equal(r.ok, true);
  assert.equal(r.diasConError, 2);
  assert.equal(r.leidos, 1);
  assert.deepEqual(r.errores.map((e) => e.dia), ['2026-11-27', '2026-11-29']);
  assert.match(r.mensaje, /2 de 3 días con error/);
  assert.ok(db.obtener(tables.pedidosProveedorAgora, { PK: 'PO#MIA#57', SK: 'META' }));
});

test('si fallan todos los días: ok false con mensaje', async () => {
  preparar();
  const falla = () => { throw new Error('caído'); };
  const r = await sincronizarPedidosProveedor(opciones(agora({ '2026-11-27': falla, '2026-11-28': falla, '2026-11-29': falla })));
  assert.equal(r.ok, false);
  assert.equal(r.diasConError, 3);
  assert.equal(r.error, r.mensaje);
});

test('sin configuración usa la ventana por defecto de 21 días', async () => {
  preparar({ diasVentana: null });
  const ag = agora({});
  await sincronizarPedidosProveedor(opciones(ag));
  assert.equal(ag.llamadas.length, 21);
  assert.equal(ag.llamadas[0], '2026-11-09');
  assert.equal(ag.llamadas.at(-1), '2026-11-29');
});

test('con otra sincronización en curso (cerrojo vigente) no arranca', async () => {
  const db = preparar();
  const cerrojo = { PK: PK_CERROJO, SK: SK_CERROJO, ejecucion: 'otra', expiraEn: '2999-01-01T00:00:00.000Z' };
  db.sembrar(tables.ajustes, cerrojo);
  const ag = agora({ '2026-11-28': [pedido()] });
  const r = await sincronizarPedidosProveedor(opciones(ag));
  assert.deepEqual(r, { ok: true, omitido: 'en_curso', mensaje: MENSAJE_EN_CURSO });
  assert.deepEqual(ag.llamadas, []);
  assert.deepEqual(db.obtener(tables.ajustes, { PK: PK_CERROJO, SK: SK_CERROJO }), cerrojo, 'el cerrojo ajeno no se toca');
});

test('un cerrojo caducado (proceso muerto) no bloquea', async () => {
  const db = preparar();
  db.sembrar(tables.ajustes, { PK: PK_CERROJO, SK: SK_CERROJO, ejecucion: 'muerta', expiraEn: '2000-01-01T00:00:00.000Z' });
  const r = await sincronizarPedidosProveedor(opciones(agora({ '2026-11-28': [pedido()] })));
  assert.equal(r.ok, true);
  assert.equal(r.nuevos, 1);
  assert.equal(db.obtener(tables.ajustes, { PK: PK_CERROJO, SK: SK_CERROJO }), null);
});

test('dos llamadas a la vez en el mismo proceso: la segunda se omite', async () => {
  preparar();
  let soltar;
  const bloqueo = new Promise((r) => { soltar = r; });
  const ag = agora({ '2026-11-27': async () => { await bloqueo; return { PurchaseOrders: [] }; } });
  const primera = sincronizarPedidosProveedor(opciones(ag));
  const segunda = await sincronizarPedidosProveedor(opciones(ag));
  assert.equal(segunda.omitido, 'en_curso');
  soltar();
  assert.equal((await primera).ok, true);
  assert.equal(ag.llamadas.filter((d) => d === '2026-11-27').length, 1);
});

test('selecciona albaranes para propuestas y reintentos por índice, sin ningún Scan', async () => {
  const db = preparar();
  const alb = (id, estado, creadoEn, extra = {}) => ({
    PK: `ALB#${id}`, SK: 'META', tipo: 'ALBARAN', albaranId: id, estado,
    warehouseId: extra.almacen || '000001', creadoEn,
    gsi_almacen: extra.almacen || '000001', gsi_creado_en: creadoEn, ...extra.mas,
  });
  for (const it of [
    alb('a1', 'para_revisar', '2026-11-28T10:00:00.000Z'),
    alb('a2', 'sin_pedido', '2026-11-28T10:00:00.000Z', { mas: { sinPedido: true } }),
    alb('a3', 'con_diferencias', '2026-11-28T10:00:00.000Z', { mas: { pedido: { serie: 'MIA', numero: 57, manual: true } } }),
    alb('a4', 'con_diferencias', '2026-11-29T08:00:00.000Z'),
    alb('a5', 'para_revisar', '2026-10-01T10:00:00.000Z'),
    alb('a6', 'para_revisar', '2026-11-28T10:00:00.000Z', { almacen: '000009' }),
    // La ventana empieza en el instante exacto: ahora − 3 días = 2026-11-26T12:00Z.
    alb('a7', 'para_revisar', '2026-11-26T12:30:00.000Z'),
    alb('a8', 'para_revisar', '2026-11-26T11:30:00.000Z'),
    alb('b1', 'error_lectura', '2026-11-28T10:00:00.000Z'),
    alb('b2', 'leyendo', '2026-11-29T11:00:00.000Z', { mas: { leyendoDesde: '2026-11-29T11:00:00.000Z' } }),
    alb('b3', 'leyendo', '2026-11-29T11:58:00.000Z', { mas: { leyendoDesde: '2026-11-29T11:58:00.000Z' } }),
    alb('b4', 'creado_en_agora', '2026-11-28T10:00:00.000Z'),
    alb('b5', 'pendiente_separacion', '2026-11-29T11:00:00.000Z', { mas: { actualizadoEn: '2026-11-29T11:30:00.000Z' } }),
    alb('b6', 'pendiente_separacion', '2026-11-29T11:55:00.000Z', { mas: { actualizadoEn: '2026-11-29T11:55:00.000Z', loteId: 'l6' } }),
    // Agotó los reintentos automáticos / error de formato permanente: no se toman
    // (pero su lote sí va a la red de seguridad).
    alb('b7', 'error_lectura', '2026-11-28T10:00:00.000Z', { mas: { intentos: 3, loteId: 'l7' } }),
    alb('b8', 'error_lectura', '2026-11-28T10:00:00.000Z', { mas: { motivoError: 'Formato HEIC no soportado, sube JPG' } }),
  ]) db.sembrar(tables.albaranesProveedor, it);
  db.sembrar(tables.albaranesProveedor, { PK: 'LOTE#l1', SK: 'META', tipo: 'LOTE', estado: 'error', warehouseId: '000001', creadoEn: '2026-11-28T10:00:00.000Z' });

  const vistos = {};
  const r = await sincronizarPedidosProveedor(opciones(agora({}), {
    listarAlmacenes: async () => ['1', '000001', '2'],
    rehacerPropuestas: async (albaranes, ctx) => {
      vistos.propuestas = albaranes.map((a) => a.albaranId).sort();
      vistos.ctx = ctx;
      return albaranes.length;
    },
    reintentarLecturas: async (albaranes, ctx) => {
      vistos.reintentos = albaranes.map((a) => a.albaranId).sort();
      vistos.lotes = [...ctx.lotesPorRevisar].sort();
      return albaranes.length;
    },
  }));

  // El motor recibe todo ESTADOS_VINCULO de la ventana: lo que no se repropone
  // (elección manual, sinPedido) lo filtra `proponerVinculo`.
  assert.deepEqual(vistos.propuestas, ['a1', 'a2', 'a3', 'a4', 'a7']);
  assert.deepEqual(vistos.reintentos, ['b1', 'b2', 'b5']);
  assert.deepEqual(vistos.lotes, ['l6', 'l7']);
  assert.equal(vistos.ctx.config.diasVentana, 3);
  assert.equal(vistos.ctx.estadoSync.sincronizadoEn, AHORA);
  assert.equal(r.propuestasRehechas, 5);
  assert.equal(r.reintentados, 3);
  assert.match(r.mensaje, /5 propuestas rehechas · 3 albaranes reintentados/);
  assert.equal(scans(db), 0);
});

test('sin ningún atascado, los lotes de los albaranes sin leer van igualmente a la red de seguridad', async () => {
  const db = preparar();
  db.sembrar(tables.albaranesProveedor, {
    PK: 'ALB#c1', SK: 'META', albaranId: 'c1', loteId: 'l9', estado: 'leyendo', leyendoDesde: '2026-11-29T11:59:00.000Z',
    gsi_almacen: '000001', gsi_creado_en: '2026-11-29T11:00:00.000Z',
  });
  const vistos = {};
  await sincronizarPedidosProveedor(opciones(agora({}), {
    listarAlmacenes: async () => ['000001'],
    reintentarLecturas: async (albaranes, ctx) => {
      vistos.albaranes = albaranes.length;
      vistos.lotes = ctx.lotesPorRevisar;
      return 0;
    },
  }));
  assert.deepEqual(vistos, { albaranes: 0, lotes: ['l9'] });
  assert.equal(scans(db), 0);
});

test('por defecto los pasos posteriores no hacen nada; un fallo en ellos no tumba la sync', async () => {
  const db = preparar();
  db.sembrar(tables.albaranesProveedor, {
    PK: 'ALB#a1', SK: 'META', estado: 'para_revisar', gsi_almacen: '000001', gsi_creado_en: '2026-11-28T10:00:00.000Z',
  });
  const porDefecto = await sincronizarPedidosProveedor(opciones(agora({})));
  assert.equal(porDefecto.propuestasRehechas, 0);
  assert.equal(porDefecto.reintentados, 0);

  const conFallo = await sincronizarPedidosProveedor(opciones(agora({}), {
    rehacerPropuestas: async () => { throw new Error('motor roto'); },
  }));
  assert.equal(conFallo.ok, true);
  assert.equal(conFallo.propuestasRehechas, 0);
  assert.deepEqual(conFallo.errores.map((e) => e.paso), ['propuestas']);
  assert.equal(scans(db), 0);
});

test('estado_sync_pedidos: se guarda solo sin días con error y con el cerrojo propio', async () => {
  const db = preparar();
  const clave = { PK: PK_ESTADO_SYNC, SK: SK_ESTADO_SYNC };
  await sincronizarPedidosProveedor(opciones(agora({ '2026-11-27': () => { throw new Error('503'); } })));
  assert.equal(db.obtener(tables.ajustes, clave), null, 'con un día con error no se guarda');

  await sincronizarPedidosProveedor(opciones(agora({ '2026-11-28': [pedido()] })));
  const estado = db.obtener(tables.ajustes, clave);
  assert.equal(estado.sincronizadoEn, AHORA);
  assert.equal(estado.desde, '2026-11-27');
  assert.equal(estado.hasta, '2026-11-29');
  assert.ok(estado.ejecucion);
  assert.equal(db.obtener(tables.pedidosProveedorAgora, { PK: 'PO#MIA#57', SK: 'META' }).copiadoPor, 'sync');

  // Cerrojo perdido durante los días: no se pisa el estado anterior.
  const ajeno = { PK: PK_CERROJO, SK: SK_CERROJO, ejecucion: 'otra', expiraEn: '2999-01-01T00:00:00.000Z' };
  const r = await sincronizarPedidosProveedor(opciones(agora({
    '2026-11-29': () => { db.sembrar(tables.ajustes, ajeno); return { PurchaseOrders: [] }; },
  }), { ahora: '2026-11-29T18:00:00.000Z' }));
  assert.equal(r.ok, false);
  assert.deepEqual(db.obtener(tables.ajustes, clave), estado);
});

// ─── Ruta ───

let usuarioActual = null;
let servidor = null;
let base = '';

after(() => {
  servidor?.closeAllConnections?.();
  servidor?.close();
});

async function post(usuario) {
  usuarioActual = usuario;
  if (!servidor) {
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      if (usuarioActual === 'interno') req.isInternal = true;
      else if (usuarioActual) req.user = usuarioActual;
      next();
    });
    app.use('/api', albaranesRouter);
    servidor = http.createServer(app);
    await new Promise((listo) => servidor.listen(0, '127.0.0.1', listo));
    base = `http://127.0.0.1:${servidor.address().port}`;
  }
  const res = await fetch(`${base}/api/albaranes-proveedor/pedidos/sync`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

test('ruta: sin permiso 403 y no se toma el cerrojo; con cerrojo ajeno, omitido', async () => {
  const db = preparar();
  const sinPermiso = await post({ sub: '000009', email: 'c@grupo.test', rol: 'Camarero' });
  assert.equal(sinPermiso.status, 403);
  assert.equal(db.operaciones.filter((o) => o.tabla === tables.ajustes && o.tipo === 'PutCommand').length, 0);

  db.sembrar(tables.rolesPermisos, { PK: 'ROL#Administracion', SK: 'PERMISO#ajustes.sincronizaciones.pedidos_proveedor' });
  db.sembrar(tables.ajustes, { PK: PK_CERROJO, SK: SK_CERROJO, ejecucion: 'otra', expiraEn: '2999-01-01T00:00:00.000Z' });
  const conPermiso = await post({ sub: '000020', email: 'a@grupo.test', rol: 'Administracion' });
  assert.equal(conPermiso.status, 200);
  assert.deepEqual(conPermiso.body, { ok: true, omitido: 'en_curso', mensaje: MENSAJE_EN_CURSO });

  const interno = await post('interno');
  assert.equal(interno.status, 200);
  assert.equal(interno.body.omitido, 'en_curso');
});

test('ruta: inyecta rehacerPropuestas y el albarán recibe el pedido copiado', async () => {
  const db = preparar();
  const hoy = new Date().toISOString().slice(0, 10);
  const ag = agora({ [hoy]: [pedido({ fecha: hoy })] });
  const restaurar = [
    fijarFuentesSync({ exportPurchaseOrders: ag.exportPurchaseOrders, listarAlmacenes: async () => ['1'] }),
    fijarFuentesDuplicados({ queryComprasPorMesFecha: async () => [] }),
  ];
  const creadoEn = new Date().toISOString();
  db.sembrar(tables.albaranesProveedor, {
    PK: 'ALB#a1', SK: 'META', tipo: 'ALBARAN', albaranId: 'a1', estado: 'para_revisar', warehouseId: '000001',
    supplierId: '412', fechaAlbaran: hoy, creadoEn, actualizadoEn: creadoEn,
    gsi_almacen: '000001', gsi_creado_en: creadoEn,
  });
  try {
    const r = await post('interno');
    assert.equal(r.status, 200);
    assert.equal(r.body.ok, true);
    assert.equal(r.body.propuestasRehechas, 1);
  } finally {
    for (const f of restaurar) f();
  }
  const meta = db.obtener(tables.albaranesProveedor, { PK: 'ALB#a1', SK: 'META' });
  assert.equal(meta.estado, 'para_revisar');
  assert.equal(meta.pedido.serie, 'MIA');
  assert.equal(meta.pedido.numero, 57);
  assert.equal(meta.pedido.manual, false);
  assert.equal(meta.numCandidatos, 1);
  assert.equal(meta.lineasPrecargadas, 'MIA#57');
  assert.equal(db.obtener(tables.albaranesProveedor, { PK: 'ALB#a1', SK: 'LINEA#000' }).precargada, true);
  assert.equal(scans(db), 0);
});
