/**
 * Aprobación de un proveedor del conteo. Ágora entra solo como mock.
 */

import test, { after } from 'node:test';
import { strict as assert } from 'node:assert';
import http from 'node:http';
import express from 'express';

process.env.AWS_REGION = process.env.AWS_REGION || 'eu-west-3';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'secreto-solo-para-las-pruebas-de-aprobar-conteo';

const fetchReal = globalThis.fetch.bind(globalThis);
globalThis.fetch = async (input, init) => {
  const url = String(input && typeof input === 'object' && 'url' in input ? input.url : input);
  if (url.startsWith('http://127.0.0.1') || url.startsWith('http://localhost')) {
    return fetchReal(input, init);
  }
  throw new Error(`No se llama a Ágora en los tests: ${url}`);
};

const { docClient, tables } = await import('../lib/db.js');
const { crearDynamoMemoria } = await import('./dynamoMemoria.mjs');
const { invalidarContextoAcceso } = await import('../lib/tasks/acceso.js');
const { invalidarMaestroLocales } = await import('../lib/alcance.js');
const { invalidarPermisosRol } = await import('../lib/permisos/cachePermisos.js');
const { PK_CONTADOR, SK_CONTADOR } = await import('../lib/mia/contadorPedido.js');
const {
  MENSAJE_AGORA,
  MENSAJE_EN_CURSO,
  MENSAJE_LECTURA,
  MENSAJE_LINEAS,
  MENSAJE_RECIENTE,
  MENSAJE_SIN_CALCULAR,
  MENSAJE_SIN_LINEAS,
  aprobarPedidoProveedor,
  comprobarPedidoProveedor,
  elegirImpuestoCompra,
} = await import('../lib/mia/aprobarConteo.js');
const { crearConteoStock } = await import('../lib/mia/conteoStock.js');
const { syncEntregasAlmacen } = await import('../lib/mia/syncEntregas.js');
const { default: miaRouter } = await import('../routes/mia.js');

const COMPRADOR = { sub: '000080', email: 'compras@grupo.test', rol: 'SuperUser' };

let usuarioActual = COMPRADOR;
let servidor = null;
let base = '';
let db = null;

async function asegurarServidor() {
  if (servidor) return;
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = usuarioActual;
    req.log = { info() {}, error() {}, warn() {} };
    next();
  });
  app.use('/api', miaRouter);
  servidor = http.createServer(app);
  await new Promise((listo) => servidor.listen(0, '127.0.0.1', listo));
  base = `http://127.0.0.1:${servidor.address().port}`;
}

after(() => {
  servidor?.closeAllConnections?.();
  servidor?.close();
  globalThis.fetch = fetchReal;
});

function montar() {
  db = crearDynamoMemoria();
  db.crearTabla(tables.usuarios, { hashKey: 'id_usuario' });
  db.crearTabla(tables.locales, { hashKey: 'id_Locales' });
  db.crearTabla(tables.almacenes, { hashKey: 'Id' });
  db.crearTabla(tables.rolesPermisos, { hashKey: 'PK', rangeKey: 'SK' });
  db.crearTabla(tables.ajustes, { hashKey: 'PK', rangeKey: 'SK' });
  db.crearTabla(tables.agoraProducts, { hashKey: 'PK', rangeKey: 'SK' });
  db.crearTabla(tables.miaInformes, {
    hashKey: 'PK',
    rangeKey: 'SK',
    indices: { 'WarehouseId-CreadoEn-index': { hashKey: 'WarehouseId', rangeKey: 'CreadoEn' } },
  });
  db.crearTabla(tables.miaInformeLineas, { hashKey: 'PK', rangeKey: 'SK' });
  db.crearTabla(tables.comprasProveedor, {
    hashKey: 'PK',
    rangeKey: 'SK',
    indices: {
      'ProductId-AlbaranFecha-index': { hashKey: 'ProductId', rangeKey: 'AlbaranFecha' },
    },
  });
  db.instalar(docClient);
  for (const p of ['ver', 'aprobar']) {
    db.sembrar(tables.rolesPermisos, { PK: 'ROL#SuperUser', SK: `PERMISO#mia.${p}` });
  }
  db.sembrar(tables.almacenes, { Id: '000101', Nombre: 'Almacen Centro' });
  db.sembrar(tables.locales, { id_Locales: '000010', nombre: 'Bar Centro', 'almacen origen': 'Almacen Centro' });
  db.sembrar(tables.usuarios, { id_usuario: '000080', Email: COMPRADOR.email, Rol: 'SuperUser', Local: ['Bar Centro'] });
  db.sembrar(tables.agoraProducts, { PK: 'GLOBAL', SK: '501', Id: 501, Name: 'Tonica', VatId: 1 });
  db.sembrar(tables.agoraProducts, { PK: 'GLOBAL', SK: '502', Id: 502, Name: 'Agua', VatId: 1 });
  db.sembrar(tables.ajustes, { PK: PK_CONTADOR, SK: SK_CONTADOR, ultimo: 7, serie: 'MIA' });
  invalidarContextoAcceso();
  invalidarMaestroLocales();
  invalidarPermisosRol();
}

function maestros() {
  return async () => ({
    warehouse: { Id: 101, Name: 'Almacen Centro' },
    suppliers: new Map([[42, { Id: 42, FiscalName: 'Distrib' }]]),
    vats: new Map([[1, { Id: 1, VatRate: 21, SurchargeRate: 0 }]]),
  });
}

function hijo(proveedorId = '42') {
  return db.obtener(tables.miaInformes, { PK: 'INFORME#c1', SK: `PROV#${proveedorId}` });
}

function marcarCalculado(informeId) {
  const meta = db.obtener(tables.miaInformes, { PK: `INFORME#${informeId}`, SK: 'META' });
  db.sembrar(tables.miaInformes, { ...meta, calculadoEn: '2026-03-01T00:00:00.000Z' });
}

async function conteoBase(lineas) {
  await crearConteoStock({
    informeId: 'c1',
    warehouseId: '101',
    multiplicador: 1,
    lineas,
  });
  marcarCalculado('c1');
}

const LINEA_OK = {
  productId: '501',
  nombre: 'Tonica',
  proveedorId: '42',
  proveedorNombre: 'Distrib',
  stockReal: 4,
  maximo: 10,
  formatoCompra: 6,
  cantidadPedida: 6,
  purchaseUnitId: '10',
  unit: 'Botella',
  costeUnitario: 2,
  discountRate: 0.1,
  cashDiscountUnitario: 0.05,
};

test('un borrador lleva serie MIA y el número del contador; dos a la vez solo envían uno', async () => {
  montar();
  await conteoBase([LINEA_OK]);
  const payloads = [];
  const importar = async (payload) => {
    payloads.push(payload);
    assert.equal(hijo().estado, 'enviando');
    assert.equal(hijo().serie, 'MIA');
    assert.equal(hijo().number, payload.Number);
    assert.ok(hijo().enviandoDesde);
    await new Promise((resolve) => setTimeout(resolve, 20));
    return { status: 200 };
  };
  const [a, b] = await Promise.all([
    aprobarPedidoProveedor('c1', '42', { importar, cargarMaestros: maestros() }).then((r) => ({ ok: true, r })).catch((err) => ({ ok: false, err })),
    aprobarPedidoProveedor('c1', '42', { importar, cargarMaestros: maestros() }).then((r) => ({ ok: true, r })).catch((err) => ({ ok: false, err })),
  ]);
  const bien = [a, b].filter((x) => x.ok);
  const mal = [a, b].filter((x) => !x.ok);
  assert.equal(bien.length, 1);
  assert.equal(mal.length, 1);
  assert.equal(mal[0].err.status, 409);
  assert.equal(mal[0].err.message, MENSAJE_EN_CURSO);
  assert.equal(payloads.length, 1);
  assert.equal(payloads[0].Serie, 'MIA');
  assert.equal(payloads[0].Number, 8);
  assert.equal(payloads[0].Status, 'Draft');
  assert.equal(payloads[0].Lines.length, 1);
  assert.equal(payloads[0].Lines[0].Price, 2);
  assert.equal(payloads[0].Lines[0].DiscountRate, 0.1);
  assert.equal(payloads[0].Lines[0].CashDiscount, 0.3);
  assert.equal(hijo().estado, 'pedido');
  assert.equal(hijo().serie, 'MIA');
  assert.equal(hijo().number, 8);
});

test('una línea sin unidad o sin cantidad no envía y Ágora caído devuelve el hijo a Generado', async () => {
  montar();
  await conteoBase([{ ...LINEA_OK, purchaseUnitId: '', unit: '' }]);
  let llamadas = 0;
  const importar = async () => {
    llamadas += 1;
    return { status: 200 };
  };
  await assert.rejects(
    () => aprobarPedidoProveedor('c1', '42', { importar, cargarMaestros: maestros() }),
    (err) => {
      assert.equal(err.status, 400);
      assert.equal(err.message, MENSAJE_LINEAS);
      assert.equal(err.lineas[0].nombre, 'Tonica');
      assert.match(err.lineas[0].error, /unidad de compra/);
      return true;
    },
  );
  assert.equal(llamadas, 0);
  assert.equal(hijo().estado, 'generado');

  await crearConteoStock({
    informeId: 'c-qty',
    warehouseId: '101',
    lineas: [{ ...LINEA_OK, cantidadPedida: 0 }],
  });
  marcarCalculado('c-qty');
  await assert.rejects(
    () => aprobarPedidoProveedor('c-qty', '42', { importar, cargarMaestros: maestros() }),
    (err) => {
      assert.equal(err.status, 400);
      assert.equal(err.message, MENSAJE_SIN_LINEAS);
      assert.equal(err.lineas, undefined);
      return true;
    },
  );
  assert.equal(llamadas, 0);
  assert.equal(db.obtener(tables.miaInformes, { PK: 'INFORME#c-qty', SK: 'PROV#42' }).estado, 'generado');

  await crearConteoStock({
    informeId: 'c-sin',
    warehouseId: '101',
    lineas: [LINEA_OK],
  });
  await assert.rejects(
    () => aprobarPedidoProveedor('c-sin', '42', { importar, cargarMaestros: maestros() }),
    (err) => {
      assert.equal(err.status, 409);
      assert.equal(err.message, MENSAJE_SIN_CALCULAR);
      return true;
    },
  );
  assert.equal(llamadas, 0);
  assert.equal(db.obtener(tables.miaInformes, { PK: 'INFORME#c-sin', SK: 'PROV#42' }).estado, 'generado');

  await crearConteoStock({
    informeId: 'c-agora',
    warehouseId: '101',
    lineas: [LINEA_OK],
  });
  marcarCalculado('c-agora');
  const cae = async () => {
    llamadas += 1;
    throw new Error('red');
  };
  await assert.rejects(
    () => aprobarPedidoProveedor('c-agora', '42', { importar: cae, cargarMaestros: maestros() }),
    (err) => {
      assert.equal(err.message, MENSAJE_AGORA);
      return true;
    },
  );
  assert.equal(llamadas, 1);
  const atascado = db.obtener(tables.miaInformes, { PK: 'INFORME#c-agora', SK: 'PROV#42' });
  assert.equal(atascado.estado, 'generado');
  assert.equal(atascado.number ?? null, null);
  assert.equal(atascado.enviandoDesde ?? null, null);
});

test('las líneas con pedir a 0 no se envían y no frenan al resto del proveedor', async () => {
  montar();
  await conteoBase([
    LINEA_OK,
    { ...LINEA_OK, productId: '502', nombre: 'Agua', cantidadPedida: 0, purchaseUnitId: '', unit: '' },
  ]);
  let lineas = null;
  const resultado = await aprobarPedidoProveedor('c1', '42', {
    importar: async (payload) => {
      lineas = payload.Lines;
      return { status: 200 };
    },
    cargarMaestros: maestros(),
  });
  assert.equal(resultado.lineas, 1);
  assert.equal(lineas.length, 1);
  assert.equal(lineas[0].ProductId, 501);
  assert.equal(hijo().estado, 'pedido');
});

test('Confirmed pasa el hijo a Confirmado y sin permiso la ruta no envía', async () => {
  montar();
  await conteoBase([LINEA_OK]);
  const hecho = await aprobarPedidoProveedor('c1', '42', {
    statusAgora: 'Confirmed',
    importar: async (payload) => {
      assert.equal(payload.Status, 'Confirmed');
      return { status: 200 };
    },
    cargarMaestros: maestros(),
  });
  assert.equal(hecho.estado, 'confirmado');
  assert.equal(hijo().estado, 'confirmado');
  assert.equal(hijo().number, 8);

  await crearConteoStock({
    informeId: 'c2',
    warehouseId: '101',
    lineas: [{ ...LINEA_OK, proveedorId: '7', proveedorNombre: 'Bodega' }],
  });
  await asegurarServidor();
  const res = await fetch(`${base}/api/mia/conteos/c2/proveedores/7/aprobar`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ statusAgora: 'Confirmed' }),
  });
  const body = await res.json();
  assert.equal(res.status, 403);
  assert.match(body.error, /confirmado/);
  assert.equal(db.obtener(tables.miaInformes, { PK: 'INFORME#c2', SK: 'PROV#7' }).estado, 'generado');
});

test('la sync lee el hijo del conteo y sigue leyendo el informe antiguo', async () => {
  montar();
  await conteoBase([LINEA_OK]);
  const enviado = await aprobarPedidoProveedor('c1', '42', {
    importar: async () => ({ status: 200 }),
    cargarMaestros: maestros(),
  });
  db.sembrar(tables.miaInformes, {
    PK: 'INFORME#inf-a',
    SK: 'META',
    informeId: 'inf-a',
    WarehouseId: '000101',
    CreadoEn: '2026-10-25T18:00:00.000Z',
    estado: 'aprobado',
    aprobadoEn: '2026-10-25T16:00:00.000Z',
    agoraPurchaseOrderIds: { '20': { serie: 'MIA', number: 3, ok: true } },
  });
  db.sembrar(tables.miaInformeLineas, {
    PK: 'INFORME#inf-a',
    SK: 'LINE#20#6740',
    informeId: 'inf-a',
    productId: '6740',
    proveedorId: '20',
    purchaseUnitId: '185',
    cantidadPedida: 1,
  });
  const dias = [];
  const out = await syncEntregasAlmacen('101', {
    exportPurchaseOrders: async (dia) => {
      dias.push(dia);
      return {
        PurchaseOrders: [
          {
            Serie: 'MIA',
            Number: enviado.number,
            Lines: [{ ProductId: 501, PurchaseUnitId: 10, DeliveredQuantity: 4 }],
          },
          {
            Serie: 'MIA',
            Number: 3,
            Lines: [{ ProductId: 6740, PurchaseUnitId: 185, DeliveredQuantity: 1 }],
          },
        ],
      };
    },
  });
  assert.ok(dias.includes(enviado.fecha));
  assert.ok(dias.includes('2026-10-25'));
  const nueva = db.obtener(tables.miaInformeLineas, { PK: 'INFORME#c1', SK: 'LINE#42#501' });
  const vieja = db.obtener(tables.miaInformeLineas, { PK: 'INFORME#inf-a', SK: 'LINE#20#6740' });
  assert.equal(nueva.cantidadEntregada, 4);
  assert.equal(vieja.cantidadEntregada, 1);
  assert.ok(out.lineasActualizadas >= 2);
});

function dejarEnviando(parche = {}) {
  const actual = hijo();
  db.sembrar(tables.miaInformes, {
    ...actual,
    estado: 'enviando',
    enviandoDesde: '2026-11-03T00:00:00.000Z',
    serie: 'MIA',
    number: 8,
    fecha: '2026-11-03',
    ...parche,
  });
}

test('comprobar: Confirmed al día siguiente pasa a Confirmado y un borrador del día de inicio a Pedido', async () => {
  montar();
  await conteoBase([LINEA_OK]);
  dejarEnviando();
  const dias = [];
  const confirmed = await comprobarPedidoProveedor('c1', '42', {
    exportPurchaseOrders: async (dia) => {
      dias.push(dia);
      if (dia === '2026-11-04') {
        return { PurchaseOrders: [{ Serie: 'MIA', Number: 8, Status: 'Confirmed' }] };
      }
      return { PurchaseOrders: [] };
    },
  });
  assert.deepEqual(dias, ['2026-11-03', '2026-11-04']);
  assert.equal(confirmed.estado, 'confirmado');
  assert.equal(hijo().estado, 'confirmado');
  assert.equal(hijo().number, 8);

  dejarEnviando();
  const soloInicio = [];
  const borrador = await comprobarPedidoProveedor('c1', '42', {
    exportPurchaseOrders: async (dia) => {
      soloInicio.push(dia);
      return { PurchaseOrders: [{ Serie: 'mia', Number: '8', Status: 'Draft' }] };
    },
  });
  assert.deepEqual(soloInicio, ['2026-11-03']);
  assert.equal(borrador.estado, 'pedido');
  assert.equal(hijo().estado, 'pedido');
});

test('comprobar: si Ágora no responde sigue en Enviando; si no está el pedido vuelve a Generado', async () => {
  montar();
  await conteoBase([LINEA_OK]);
  dejarEnviando();
  await assert.rejects(
    () => comprobarPedidoProveedor('c1', '42', {
      exportPurchaseOrders: async (dia) => {
        if (dia === '2026-11-04') throw new Error('timeout');
        return { PurchaseOrders: [] };
      },
    }),
    (err) => {
      assert.equal(err.status, 502);
      assert.equal(err.message, MENSAJE_LECTURA);
      return true;
    },
  );
  assert.equal(hijo().estado, 'enviando');
  assert.equal(hijo().number, 8);

  dejarEnviando({ enviandoDesde: new Date().toISOString() });
  let llamadas = 0;
  await assert.rejects(
    () => comprobarPedidoProveedor('c1', '42', {
      exportPurchaseOrders: async () => {
        llamadas += 1;
        return { PurchaseOrders: [] };
      },
    }),
    (err) => {
      assert.equal(err.message, MENSAJE_RECIENTE);
      return true;
    },
  );
  assert.equal(llamadas, 0);
  assert.equal(hijo().estado, 'enviando');

  dejarEnviando({ serie: null, number: null, fecha: null });
  const sinNumero = await comprobarPedidoProveedor('c1', '42', {
    exportPurchaseOrders: async () => {
      llamadas += 1;
      return { PurchaseOrders: [] };
    },
  });
  assert.equal(llamadas, 0);
  assert.equal(sinNumero.estado, 'generado');
  assert.equal(hijo().estado, 'generado');

  dejarEnviando();
  const ausente = await comprobarPedidoProveedor('c1', '42', {
    exportPurchaseOrders: async () => ({ PurchaseOrders: [] }),
  });
  assert.equal(ausente.estado, 'generado');
  assert.equal(hijo().estado, 'generado');
  assert.equal(hijo().number ?? null, null);
});

test('el IVA de la última compra gana al IVA de venta del producto', async () => {
  const vats = new Map([
    [1, { Id: 1, VatRate: 0.1, SurchargeRate: 0 }],
    [2, { Id: 2, VatRate: 0.21, SurchargeRate: 0 }],
    [3, { Id: 3, VatRate: 0.21, SurchargeRate: 0.052 }],
  ]);
  assert.equal(elegirImpuestoCompra(vats, { VatRate: 0.21, SurchargeRate: 0 }).vatId, 2);
  assert.equal(elegirImpuestoCompra(vats, { VatRate: 21, SurchargeRate: 5.2 }).vatId, 3);
  assert.equal(elegirImpuestoCompra(vats, null), null);

  montar();
  await conteoBase([LINEA_OK]);
  db.sembrar(tables.comprasProveedor, {
    PK: 'ALB#1',
    SK: 'L1',
    ProductId: '501',
    AlbaranFecha: '2026-10-01',
    WarehouseId: '000101',
    Confirmed: true,
    VatRate: 0.21,
    SurchargeRate: 0,
  });
  const payloads = [];
  await aprobarPedidoProveedor('c1', '42', {
    importar: async (payload) => {
      payloads.push(payload);
      return { status: 200 };
    },
    cargarMaestros: async () => ({
      warehouse: { Id: 101, Name: 'Almacen Centro' },
      suppliers: new Map([[42, { Id: 42, FiscalName: 'Distrib' }]]),
      vats,
    }),
  });
  assert.equal(payloads[0].Lines[0].VatId, 2);
  assert.equal(payloads[0].Lines[0].VatRate, 0.21);
  assert.equal(payloads[0].Lines[0].SurchargeRate, 0);
});
