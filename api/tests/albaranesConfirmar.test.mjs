/**
 * Confirmación de albaranes de proveedor en Ágora (checkpoint F) con DynamoDB
 * en memoria y Ágora falso. Nada sale de la máquina.
 *
 * - Cuerpo: sin Totals ni TotalAmount, Date = fechaAlbaran, Confirmed: true,
 *   notas de cabecera, DeliveredOrder solo con pedidoLineIndex, faltas sin línea.
 * - 409 sin mover el contador: duplicado, línea bloqueada, serie de almacén,
 *   pedido en Draft, línea enlazada con otra unidad.
 * - Fallo conocido de Ágora (HTTP 500 con texto): listo_confirmar y número gastado.
 * - Tiempo de espera: se queda en enviando; el reintento cierra o reenvía el mismo número.
 * - Éxito: creado_en_agora y PRECIO#; un segundo POST no importa otra vez.
 * - 403 sin permiso y por almacén ajeno; lote.
 * - Cancelar un `enviando` retomable: suelta el número si Ágora no tiene la nota,
 *   cierra si es de este albarán, 504 si Ágora no responde y 409 si el envío es reciente.
 */

import test, { after, beforeEach } from 'node:test';
import { strict as assert } from 'node:assert';
import http from 'node:http';
import express from 'express';

process.env.AWS_REGION = process.env.AWS_REGION || 'eu-west-3';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'secreto-solo-para-las-pruebas-de-albaranes';

const { docClient, tables } = await import('../lib/db.js');
const { crearDynamoMemoria } = await import('./dynamoMemoria.mjs');
const { invalidarContextoAcceso } = await import('../lib/tasks/acceso.js');
const { invalidarMaestroLocales } = await import('../lib/alcance.js');
const { invalidarConfigAlbaranes } = await import('../lib/albaranes/config.js');
const { GSI_ALMACEN_CREADO, GSI_DOC_PROVEEDOR, GSI_PROVEEDOR_FECHA } = await import('../lib/albaranes/keys.js');
const { GSI_COMPRAS_MES_FECHA, GSI_COMPRAS_NAME } = await import('../lib/dynamo/comprasProveedor.js');
const { GSI_EMPRESAS_CIF } = await import('../lib/albaranes/proveedor.js');
const { itemsPedido } = await import('../lib/albaranes/syncPedidos.js');
const {
  construirLineas,
  fijarDependenciasConfirmar,
  MENSAJE_COMPROBAR,
  MENSAJE_EN_CURSO,
  MENSAJE_ENVIO_CANCELADO_SIN_NUMERO,
  mensajeEnvioCancelado,
  mensajeFormatoDistinto,
  mensajeNumeroOcupado,
  mensajePedidoBorrador,
} = await import('../lib/albaranes/confirmar.js');
const { importIncomingDeliveryNote } = await import('../lib/agora/incomingDeliveryNotesImport.js');
const { default: albaranesRouter } = await import('../routes/albaranesProveedor.js');

const ADMIN = { sub: '000001', email: 'admin@grupo.test', rol: 'Administrador' };
const ENCARGADO = { sub: '000080', email: 'centro@grupo.test', rol: 'SuperUser' };
const CAMARERO = { sub: '000090', email: 'camarero@grupo.test', rol: 'Camarero' };

const V = '2026-11-29T10:00:00.000Z';
const FECHA = '2026-11-29';
const FECHA_PEDIDO = '2026-11-28';
const AGORA_URL = 'https://agora.falso';

let db = null;
const restaurar = [];

beforeEach(() => {
  while (restaurar.length) restaurar.pop()();
});

// ─── Servidor ───

let usuarioActual = ADMIN;
let servidor = null;
let base = '';
const fetchReal = globalThis.fetch;

after(() => {
  servidor?.closeAllConnections?.();
  servidor?.close();
});

async function arrancar() {
  if (servidor) return;
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = usuarioActual;
    req.log = { info() {}, error() {}, warn() {} };
    next();
  });
  app.use('/api', albaranesRouter);
  servidor = http.createServer(app);
  await new Promise((listo) => servidor.listen(0, '127.0.0.1', listo));
  base = `http://127.0.0.1:${servidor.address().port}`;
}

async function api(metodo, ruta, cuerpo, usuario = ADMIN) {
  usuarioActual = usuario;
  await arrancar();
  const res = await fetchReal(base + ruta, {
    method: metodo,
    headers: { 'Content-Type': 'application/json' },
    ...(cuerpo !== undefined && { body: JSON.stringify(cuerpo) }),
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

// ─── Datos ───

function montar() {
  db = crearDynamoMemoria();
  db.crearTabla(tables.ajustes, { hashKey: 'PK', rangeKey: 'SK' });
  db.crearTabla(tables.rolesPermisos, { hashKey: 'PK', rangeKey: 'SK' });
  db.crearTabla(tables.usuarios, { hashKey: 'id_usuario' });
  db.crearTabla(tables.locales, { hashKey: 'id_Locales' });
  db.crearTabla(tables.almacenes, { hashKey: 'Id' });
  db.crearTabla(tables.empresas, { hashKey: 'id_empresa', indices: { [GSI_EMPRESAS_CIF]: { hashKey: 'gsi_cif' } } });
  db.crearTabla(tables.agoraProducts, { hashKey: 'PK', rangeKey: 'SK' });
  db.crearTabla(tables.comprasProveedor, {
    hashKey: 'PK',
    rangeKey: 'SK',
    indices: {
      [GSI_COMPRAS_MES_FECHA]: { hashKey: 'gsi_mes', rangeKey: 'gsi_fecha' },
      [GSI_COMPRAS_NAME]: { hashKey: 'ProductId', rangeKey: 'AlbaranFecha' },
    },
  });
  db.crearTabla(tables.albaranesProveedor, {
    hashKey: 'PK',
    rangeKey: 'SK',
    indices: {
      [GSI_ALMACEN_CREADO]: { hashKey: 'gsi_almacen', rangeKey: 'gsi_creado_en' },
      [GSI_DOC_PROVEEDOR]: { hashKey: 'gsi_doc_proveedor' },
    },
  });
  db.crearTabla(tables.pedidosProveedorAgora, {
    hashKey: 'PK',
    rangeKey: 'SK',
    indices: { [GSI_PROVEEDOR_FECHA]: { hashKey: 'gsi_proveedor', rangeKey: 'gsi_fecha' } },
  });
  db.crearTabla(tables.equivalenciasProveedor, { hashKey: 'PK', rangeKey: 'SK' });
  db.instalar(docClient);

  for (const p of ['ver', 'subir', 'confirmar']) {
    db.sembrar(tables.rolesPermisos, { PK: 'ROL#SuperUser', SK: `PERMISO#albaranes.${p}` });
  }
  db.sembrar(tables.rolesPermisos, { PK: 'ROL#Camarero', SK: 'PERMISO#albaranes.ver' });
  db.sembrar(tables.almacenes, { Id: '101', Nombre: 'Almacen Centro' });
  db.sembrar(tables.almacenes, { Id: '202', Nombre: 'Almacen Sur' });
  db.sembrar(tables.locales, { id_Locales: '000010', nombre: 'Bar Centro', 'almacen origen': 'Almacen Centro' });
  db.sembrar(tables.locales, { id_Locales: '000020', nombre: 'Bar Sur', 'almacen origen': 'Almacen Sur' });
  db.sembrar(tables.usuarios, { id_usuario: '000001', Email: ADMIN.email, Rol: 'Administrador', Nombre: 'Admin' });
  db.sembrar(tables.usuarios, { id_usuario: '000080', Email: ENCARGADO.email, Rol: 'SuperUser', Nombre: 'Encargada', Local: ['Bar Centro'] });
  db.sembrar(tables.usuarios, { id_usuario: '000090', Email: CAMARERO.email, Rol: 'Camarero', Local: ['Bar Centro'] });
  db.sembrar(tables.agoraProducts, {
    PK: 'GLOBAL', SK: '1721', Name: 'Tomate triturado', VatId: 4,
    Formatos: [{ id: '33', nombre: 'Lata 1 kg', ratio: 1 }, { id: '34', nombre: 'Caja', ratio: 2 }],
  });
  db.sembrar(tables.agoraProducts, {
    PK: 'GLOBAL', SK: '1800', Name: 'Aceite', VatId: 4, Formatos: [{ id: '40', nombre: 'Garrafa', ratio: 1 }],
  });
  invalidarContextoAcceso();
  invalidarMaestroLocales();
  invalidarConfigAlbaranes();
}

function pedidoAgora({ status = 'Confirmed', unidad = 33, unidadNombre = 'Lata 1 kg' } = {}) {
  return {
    Serie: 'PC', Number: 3829, Date: FECHA_PEDIDO, Status: status,
    Supplier: { Id: 412, FiscalName: 'DISTRIBUCIONES SUR, S.L.' },
    Warehouse: { Id: 101, Name: 'Almacen Centro' },
    Lines: [
      {
        Index: 0, ProductId: 1721, ProductName: 'Tomate triturado', PurchaseUnitId: unidad, PurchaseUnitName: unidadNombre,
        OrderedQuantity: 2, DeliveredQuantity: 0, Price: 2.5, VatId: 4, VatRate: 0.1, SurchargeRate: 0,
      },
      {
        Index: 1, ProductId: 1900, ProductName: 'Sal', PurchaseUnitId: 50, PurchaseUnitName: 'Kilo',
        OrderedQuantity: 1, DeliveredQuantity: 0, Price: 1, VatId: 4, VatRate: 0.1, SurchargeRate: 0,
      },
    ],
  };
}

function sembrarPedidoCopia(po = pedidoAgora()) {
  const r = itemsPedido(po, po.Date, '2026-11-29T08:00:00.000Z');
  for (const it of [r.meta, ...r.lineas]) db.sembrar(tables.pedidosProveedorAgora, it);
}

function sembrarAlbaran({ albaranId = 'a1', warehouseId = '000101', estado = 'listo_confirmar', mas = {}, lineas } = {}) {
  db.sembrar(tables.albaranesProveedor, {
    PK: `ALB#${albaranId}`, SK: 'META', tipo: 'ALBARAN', albaranId, loteId: 'lote-1', warehouseId, estado,
    paginas: [{ archivo: 0, pagina: 1 }], creadoEn: '2026-11-29T09:00:00.000Z', actualizadoEn: V,
    fechaAlbaran: FECHA, fechaProveedor: FECHA, supplierId: '412', proveedorNombre: 'SUR',
    numeroProveedor: 'A-1', numeroProveedorNorm: 'A1',
    pedido: { serie: 'PC', numero: 3829, fecha: FECHA_PEDIDO, supplierId: '412', manual: true },
    faltas: [{ pedidoLineIndex: 1, decisionFalta: 'servida', sustituye: false }],
    gsi_almacen: warehouseId, gsi_creado_en: '2026-11-29T09:00:00.000Z',
    ...mas,
  });
  const porDefecto = [
    {
      productId: '1721', productName: 'Tomate triturado', purchaseUnitId: '33', purchaseUnitName: 'Lata 1 kg',
      cantidad: 2, precio: 3, descuentoPct: 0, pedidoLineIndex: 0, pedidoUnidadNombre: 'Lata 1 kg',
      vatId: 4, vatRate: 0.1, surchargeRate: 0, diferencia: 'precio', bloqueada: false, revisada: true,
    },
    {
      productId: '1800', productName: 'Aceite', purchaseUnitId: '40', purchaseUnitName: 'Garrafa',
      cantidad: 1, precio: 25, descuentoPct: 10, diferencia: 'no_pedido', bloqueada: false,
    },
  ];
  (lineas || porDefecto).forEach((l, indice) => {
    db.sembrar(tables.albaranesProveedor, {
      PK: `ALB#${albaranId}`, SK: `LINEA#${String(indice).padStart(3, '0')}`, indice, ...l,
    });
  });
}

function sembrarIncidencia(albaranId = 'a1') {
  db.sembrar(tables.albaranesProveedor, {
    PK: `ALB#${albaranId}`, SK: 'INC#001', tipoIncidencia: 'producto_defectuoso', comentario: 'Latas abolladas',
    estado: 'abierta', supplierId: '412', warehouseId: '000101', albaranFecha: FECHA,
  });
}

/** Ágora falso. `importar` por defecto responde 200 y guarda la nota para la exportación. */
function agoraFalso({
  almacenes = [{ Id: 101, Name: 'Almacen Centro', IncomingDeliveryNoteSerie: 'AC' }],
  proveedores = [{ Id: 412, FiscalName: 'DISTRIBUCIONES SUR, S.L.', Cif: 'B18123455', ApplySurcharge: false }],
  pedidos = { [FECHA_PEDIDO]: [pedidoAgora()] },
  notas = {},
  vats = [{ Id: 4, VatRate: 0.21, SurchargeRate: 0.052 }],
  importar,
} = {}) {
  const f = { importadas: [], pedidosImportados: [], exportesNotas: [], notas };
  restaurar.push(fijarDependenciasConfirmar({
    exportWarehouses: async () => almacenes,
    exportSuppliers: async () => proveedores,
    exportVats: async () => vats,
    exportPurchaseOrders: async (dia) => ({ PurchaseOrders: pedidos[dia] || [] }),
    exportIncomingDeliveryNotes: async (dia) => {
      f.exportesNotas.push(dia);
      return { IncomingDeliveryNotes: notas[dia] || [] };
    },
    importar: async (nota) => {
      f.importadas.push(structuredClone(nota));
      if (importar) return importar(nota);
      (notas[nota.Date] ||= []).push(nota);
      return { ok: true, status: 200 };
    },
    importarPedido: async (pedido) => {
      f.pedidosImportados.push(structuredClone(pedido));
      return { ok: true };
    },
  }));
  return f;
}

/** `fetch` de Ágora sustituido; el resto (el servidor de pruebas) va al real. */
function fetchAgora(responder) {
  const antes = { url: process.env.AGORA_BASE_URL, token: process.env.AGORA_API_TOKEN };
  process.env.AGORA_BASE_URL = AGORA_URL;
  process.env.AGORA_API_TOKEN = 'token-de-prueba';
  const llamadas = [];
  globalThis.fetch = async (url, opts) => {
    if (!String(url).startsWith(AGORA_URL)) return fetchReal(url, opts);
    llamadas.push({ url: String(url), body: JSON.parse(opts.body) });
    return responder(llamadas.length);
  };
  restaurar.push(() => {
    globalThis.fetch = fetchReal;
    if (antes.url === undefined) delete process.env.AGORA_BASE_URL;
    else process.env.AGORA_BASE_URL = antes.url;
    if (antes.token === undefined) delete process.env.AGORA_API_TOKEN;
    else process.env.AGORA_API_TOKEN = antes.token;
  });
  return llamadas;
}

const meta = (id = 'a1') => db.obtener(tables.albaranesProveedor, { PK: `ALB#${id}`, SK: 'META' });
const contador = () => db.obtener(tables.ajustes, { PK: 'albaranes_contador', SK: 'MIAAL' })?.ultimo ?? null;
const precios = (id = 'a1') => db.listar(tables.albaranesProveedor).filter((it) => it.PK === `ALB#${id}` && String(it.SK).startsWith('PRECIO#'));
const URL = (id = 'a1') => `/api/albaranes-proveedor/albaranes/${id}/confirmar`;

// ─── Éxito y cuerpo ───

test('éxito: cuerpo de Ágora, creado_en_agora, PRECIO# y un segundo POST no importa otra vez', async () => {
  montar();
  sembrarPedidoCopia();
  sembrarIncidencia();
  sembrarAlbaran({
    lineas: [
      {
        productId: '1721', productName: 'Tomate triturado', purchaseUnitId: '33', purchaseUnitName: 'Lata 1 kg',
        cantidad: 2, precio: 3, descuentoPct: 0, pedidoLineIndex: 0, pedidoUnidadNombre: 'Lata 1 kg',
        vatId: 4, vatRate: 0.1, surchargeRate: 0, diferencia: 'precio', bloqueada: false, revisada: true,
      },
      // Sin impuesto en la línea: sale del maestro (VatId 4) y de exportVats, sin recargo.
      {
        productId: '1800', productName: 'Aceite', purchaseUnitId: '40', purchaseUnitName: 'Garrafa',
        cantidad: 1, precio: 25, descuentoPct: 10, diferencia: 'no_pedido', bloqueada: false,
      },
      { productId: '1721', productName: 'Tomate triturado', purchaseUnitId: '33', purchaseUnitName: 'Lata 1 kg', cantidad: 0, precio: 3 },
    ],
  });
  const ag = agoraFalso();

  const get = await api('GET', '/api/albaranes-proveedor/albaranes/a1');
  assert.deepEqual(get.body.confirmable, { ok: true, motivo: null, reintento: false });

  const r = await api('POST', URL(), { version: V });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.albaran.estado, 'creado_en_agora');
  assert.equal(r.body.albaran.agoraSerie, 'MIAAL');
  assert.equal(r.body.albaran.agoraNumero, 1);
  assert.equal(r.body.albaran.confirmadoPor, '000001');
  assert.ok(r.body.albaran.confirmadoEn);
  assert.equal(r.body.confirmable.ok, false);
  assert.ok(Array.isArray(r.body.lineas));

  assert.equal(ag.importadas.length, 1);
  const nota = ag.importadas[0];
  assert.equal(nota.Totals, undefined);
  assert.equal(nota.TotalAmount, undefined);
  assert.equal(nota.Serie, 'MIAAL');
  assert.equal(nota.Number, 1);
  assert.equal(nota.Date, FECHA);
  assert.equal(nota.SupplierDocumentNumber, 'A-1');
  assert.equal(nota.Confirmed, true);
  assert.equal(nota.Invoiced, false);
  assert.equal(nota.Warehouse.Id, 101);
  assert.equal(nota.Supplier.Id, 412);
  assert.deepEqual(nota.Notes.split('\n'), [
    'Escaneado en IGP: MIAAL-1',
    'Incidencia (Producto defectuoso): Latas abolladas',
    'Línea 2 dada por servida (Sal)',
  ]);
  // La falta del META y la línea de cantidad 0 no generan línea.
  assert.equal(nota.Lines.length, 2);
  assert.deepEqual(nota.Lines[0], {
    Index: 0, ProductId: 1721, ProductName: 'Tomate triturado', PurchaseUnitId: 33, PurchaseUnitName: 'Lata 1 kg',
    VatId: 4, VatRate: 0.1, SurchargeRate: 0, Quantity: 2, Price: 3, DiscountRate: 0, CashDiscount: 0, Notes: '',
    DeliveredOrder: { Serie: 'PC', Number: 3829, LineIndex: 0 },
  });
  assert.equal(nota.Lines[1].DeliveredOrder, undefined);
  assert.equal(nota.Lines[1].VatId, 4);
  assert.equal(nota.Lines[1].VatRate, 0.21);
  assert.equal(nota.Lines[1].SurchargeRate, 0);
  assert.equal(nota.Lines[1].DiscountRate, 0.1);

  const m = meta();
  assert.equal(m.estado, 'creado_en_agora');
  assert.equal(m.agoraNumero, 1);
  assert.equal(m.agoraFecha, FECHA);
  assert.equal(m.enviandoDesde, undefined);
  assert.equal(m.agoraNumeroEnviando, undefined);
  assert.equal(contador(), 1);

  const avisos = precios();
  assert.equal(avisos.length, 1);
  assert.equal(avisos[0].SK, 'PRECIO#1721');
  assert.equal(avisos[0].agoraSerie, 'MIAAL');
  assert.equal(avisos[0].agoraNumero, 1);
  assert.equal(avisos[0].referencia, 'pedido');
  assert.equal(avisos[0].variacionPct, 20);
  assert.equal(avisos[0].gsi_proveedor, 'PRECIO#412');
  assert.equal(avisos[0].gsi_fecha, `${FECHA}#a1#1721`);

  // Segundo POST (versión vieja): no importa y repone el PRECIO# que falte.
  await db.enviar({ constructor: { name: 'DeleteCommand' }, input: { TableName: tables.albaranesProveedor, Key: { PK: 'ALB#a1', SK: 'PRECIO#1721' } } });
  const otra = await api('POST', URL(), { version: V });
  assert.equal(otra.status, 200);
  assert.equal(ag.importadas.length, 1);
  assert.equal(contador(), 1);
  assert.equal(precios().length, 1);
});

test('líneas: DeliveredOrder solo con pedidoLineIndex; otra unidad lleva «Pedido: …»', () => {
  const lineas = construirLineas([
    { indice: 0, productId: '1721', productName: 'Tomate', purchaseUnitId: '34', purchaseUnitName: 'Caja', cantidad: 1, precio: 5, pedidoLineIndex: 0, pedidoUnidadNombre: 'Lata 1 kg', vatId: 4, vatRate: 0.1, surchargeRate: 0 },
    { indice: 1, productId: '1800', productName: 'Aceite', purchaseUnitId: '40', purchaseUnitName: 'Garrafa', cantidad: 1, precio: 25, vatId: 4, vatRate: 0.1 },
  ], {
    pedido: { serie: 'PC', numero: 3829 },
    unidadesPedido: new Map([[0, { id: '33', nombre: 'Lata 1 kg' }]]),
  });
  assert.equal(lineas[0].Notes, 'Pedido: Lata 1 kg');
  assert.deepEqual(lineas[0].DeliveredOrder, { Serie: 'PC', Number: 3829, LineIndex: 0 });
  assert.equal(lineas[1].Notes, '');
  assert.equal('DeliveredOrder' in lineas[1], false);
  assert.throws(() => construirLineas([{ indice: 0, productId: '9', productName: 'X', purchaseUnitId: '1', purchaseUnitName: 'U', cantidad: 1, precio: 1 }]), /no tiene impuesto/);
});

// ─── 409 sin mover el contador ───

test('duplicado, línea bloqueada y versión: 409 sin enviar ni mover el contador', async () => {
  montar();
  sembrarPedidoCopia();
  sembrarAlbaran({ albaranId: 'dup', mas: { duplicado: { en: 'agora', serie: 'AC', numero: 6250 } } });
  sembrarAlbaran({
    albaranId: 'blo',
    lineas: [{ productId: '1721', purchaseUnitId: '99', cantidad: 1, precio: 1, bloqueada: true, diferencia: 'formato_inexistente' }],
  });
  sembrarAlbaran({ albaranId: 'ver' });
  const ag = agoraFalso();

  const dup = await api('POST', URL('dup'), { version: V });
  assert.equal(dup.status, 409);
  assert.equal(dup.body.error, 'Este número de albarán ya está en Ágora (AC-6250). No se puede confirmar.');
  const getDup = await api('GET', '/api/albaranes-proveedor/albaranes/dup');
  assert.deepEqual(getDup.body.confirmable, { ok: false, motivo: dup.body.error, reintento: false });

  const blo = await api('POST', URL('blo'), { version: V });
  assert.equal(blo.status, 409);
  assert.match(blo.body.error, /línea bloqueada/);

  assert.equal((await api('POST', URL('ver'), { version: 'vieja' })).status, 409);
  assert.equal((await api('POST', URL('ver'), {})).status, 400);

  assert.equal(ag.importadas.length, 0);
  assert.equal(contador(), null);
  for (const id of ['dup', 'blo', 'ver']) assert.equal(meta(id).estado, 'listo_confirmar');
});

test('duplicado en directo en Ágora: 409, guarda el duplicado y no reserva número', async () => {
  montar();
  sembrarPedidoCopia();
  sembrarAlbaran();
  const ag = agoraFalso({
    notas: { [FECHA]: [{ Serie: 'AC', Number: 77, Date: FECHA, SupplierDocumentNumber: 'a 1', Supplier: { Id: 412 }, Warehouse: { Id: 101 } }] },
  });
  const r = await api('POST', URL(), { version: V });
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'duplicado');
  assert.equal(ag.importadas.length, 0);
  assert.equal(contador(), null);
  const m = meta();
  assert.equal(m.estado, 'listo_confirmar');
  assert.equal(m.duplicado.serie, 'AC');
  assert.equal(m.duplicado.numero, 77);
  assert.equal(m.motivoError, r.body.error);
});

test('serie igual a la de un almacén: 409 y el contador no se mueve', async () => {
  montar();
  sembrarPedidoCopia();
  sembrarAlbaran();
  const ag = agoraFalso({ almacenes: [{ Id: 101, Name: 'Almacen Centro', IncomingDeliveryNoteSerie: 'MIAAL' }] });
  const r = await api('POST', URL(), { version: V });
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'serie_almacen');
  assert.match(r.body.error, /La serie MIAAL es la de albaranes de un almacén/);
  assert.equal(ag.importadas.length, 0);
  assert.equal(contador(), null);
  assert.equal(meta().estado, 'listo_confirmar');
  assert.equal(meta().enviandoDesde, undefined);
});

test('pedido en Draft en Ágora: 409 con el mensaje y el contador no se mueve', async () => {
  montar();
  sembrarPedidoCopia();
  sembrarAlbaran();
  const ag = agoraFalso({ pedidos: { [FECHA_PEDIDO]: [pedidoAgora({ status: 'Draft' })] } });
  const r = await api('POST', URL(), { version: V });
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'pedido_borrador');
  assert.equal(r.body.cuadran, false);
  assert.ok(r.body.diferencias.length > 0);
  assert.equal(r.body.error, mensajePedidoBorrador('PC', 3829, { cuadran: false }));
  assert.equal(ag.importadas.length, 0);
  assert.equal(ag.pedidosImportados.length, 0);
  assert.equal(contador(), null);
  assert.equal(meta().estado, 'listo_confirmar');
  assert.equal(meta().motivoError, r.body.error);
});

test('pedido en Draft que cuadra: la ficha lo confirma y luego crea el albarán', async () => {
  montar();
  sembrarPedidoCopia();
  sembrarAlbaran({
    lineas: [{
      productId: '1721', productName: 'Tomate triturado', purchaseUnitId: '33', purchaseUnitName: 'Lata 1 kg',
      cantidad: 2, precio: 2.5, pedidoLineIndex: 0, vatId: 4, vatRate: 0.1, diferencia: 'ninguna', revisada: true,
    }],
  });
  const ag = agoraFalso({ pedidos: { [FECHA_PEDIDO]: [pedidoAgora({ status: 'Draft' })] } });
  const sin = await api('POST', URL(), { version: V });
  assert.equal(sin.status, 409);
  assert.equal(sin.body.cuadran, true);
  assert.deepEqual(sin.body.diferencias, []);
  assert.equal(ag.pedidosImportados.length, 0);

  const r = await api('POST', URL(), { version: meta().actualizadoEn, confirmarPedidoBorrador: true });
  assert.equal(r.status, 200);
  assert.equal(ag.pedidosImportados.length, 1);
  assert.equal(ag.pedidosImportados[0].Status, 'Confirmed');
  assert.equal(ag.pedidosImportados[0].Lines[0].OrderedQuantity, 2);
  assert.equal(ag.importadas.length, 1);
  assert.equal(meta().estado, 'creado_en_agora');
});

test('pedido en Draft que no cuadra exige aceptarlo; si el albarán falla, el pedido ya quedó confirmado', async () => {
  montar();
  sembrarPedidoCopia();
  sembrarAlbaran();
  const ag = agoraFalso({
    pedidos: { [FECHA_PEDIDO]: [pedidoAgora({ status: 'Draft' })] },
    importar: async () => {
      const err = Object.assign(new Error('rechazo'), { conocido: true, agoraTexto: 'serie mal' });
      throw err;
    },
  });
  const sinMarca = await api('POST', URL(), { version: V, confirmarPedidoBorrador: true });
  assert.equal(sinMarca.status, 409);
  assert.equal(sinMarca.body.cuadran, false);
  assert.equal(ag.pedidosImportados.length, 0);

  const r = await api('POST', URL(), {
    version: meta().actualizadoEn,
    confirmarPedidoBorrador: true,
    aceptarDiferencias: true,
  });
  assert.equal(r.status, 502);
  assert.match(r.body.error, /ya quedó confirmado en Ágora/);
  assert.equal(ag.pedidosImportados.length, 1);
  assert.equal(ag.pedidosImportados[0].Lines[0].OrderedQuantity, 2);
  assert.equal(ag.importadas.length, 1);
  assert.equal(meta().estado, 'listo_confirmar');
});

test('la confirmación en lote no confirma un pedido en borrador', async () => {
  montar();
  sembrarPedidoCopia();
  sembrarAlbaran({ albaranId: 'lote-b' });
  const ag = agoraFalso({ pedidos: { [FECHA_PEDIDO]: [pedidoAgora({ status: 'Draft' })] } });
  const r = await api('POST', '/api/albaranes-proveedor/confirmar', { ids: ['lote-b'] });
  assert.equal(r.status, 200);
  assert.equal(r.body.resultados[0].ok, false);
  assert.match(r.body.resultados[0].error, /borrador/);
  assert.equal(ag.pedidosImportados.length, 0);
  assert.equal(ag.importadas.length, 0);
});

test('servir más de lo pendiente se confirma y el albarán se parte según lo pendiente en Ágora', async () => {
  montar();
  sembrarPedidoCopia(pedidoAgora());
  const linea = {
    productId: '1721', productName: 'Tomate triturado', purchaseUnitId: '33', purchaseUnitName: 'Lata 1 kg',
    cantidad: 7, precio: 2.5, pedidoLineIndex: 0, vatId: 4, vatRate: 0.1, diferencia: 'exceso', revisada: true,
  };
  sembrarAlbaran({ lineas: [linea] });

  const get = await api('GET', '/api/albaranes-proveedor/albaranes/a1');
  assert.equal(get.body.confirmable.ok, true);
  const ag = agoraFalso();
  const r = await api('POST', URL(), { version: V });
  assert.equal(r.status, 200);
  assert.equal(ag.importadas.length, 1);
  const [servida, sobrante] = ag.importadas[0].Lines;
  assert.equal(servida.Quantity, 2);
  assert.deepEqual(servida.DeliveredOrder, { Serie: 'PC', Number: 3829, LineIndex: 0 });
  assert.equal(sobrante.Quantity, 5);
  assert.equal('DeliveredOrder' in sobrante, false);
  assert.equal(servida.Price, sobrante.Price);
  assert.equal(meta().estado, 'creado_en_agora');

  // La copia dice que caben 7, pero Ágora solo tiene 2 pendientes: se parte por el directo.
  montar();
  const ancho = pedidoAgora();
  ancho.Lines[0].OrderedQuantity = 7;
  sembrarPedidoCopia(ancho);
  sembrarAlbaran({ lineas: [linea] });
  const ag2 = agoraFalso();
  const directo = await api('POST', URL(), { version: V });
  assert.equal(directo.status, 200);
  assert.equal(directo.body.code, undefined);
  assert.equal(ag2.importadas[0].Lines[0].Quantity, 2);
  assert.equal(ag2.importadas[0].Lines[1].Quantity, 5);
  assert.equal('DeliveredOrder' in ag2.importadas[0].Lines[1], false);
});

test('partir una entrega de más conserva precio, descuento y los decimales del sobrante', () => {
  const ctx = (pendiente) => ({
    pedido: { serie: 'PC', numero: 3829 },
    unidadesPedido: new Map([[0, { id: '1', nombre: 'kg' }]]),
    pendientes: new Map([[0, pendiente]]),
  });
  const linea = (cantidad, mas = {}) => ({
    indice: 0, productId: '1721', productName: 'Bacalao', purchaseUnitId: '1', purchaseUnitName: 'kg',
    cantidad, precio: 17.96, descuentoPct: 10, pedidoLineIndex: 0, vatId: 4, vatRate: 0.1, ...mas,
  });
  const importe = (l) => l.Quantity * l.Price * (1 - l.DiscountRate);

  const dosYMedio = construirLineas([linea(2.5)], ctx(2));
  assert.equal(dosYMedio.length, 2);
  assert.equal(dosYMedio[0].Quantity, 2);
  assert.deepEqual(dosYMedio[0].DeliveredOrder, { Serie: 'PC', Number: 3829, LineIndex: 0 });
  assert.equal(dosYMedio[1].Quantity, 0.5);
  assert.equal('DeliveredOrder' in dosYMedio[1], false);

  const justo = construirLineas([linea(2)], ctx(2));
  assert.equal(justo.length, 1);
  assert.equal(justo[0].Quantity, 2);
  assert.ok(justo[0].DeliveredOrder);

  const siete = construirLineas([linea(7)], ctx(1));
  assert.deepEqual(siete.map((l) => l.Quantity), [1, 6]);
  assert.ok(siete[0].DeliveredOrder);
  assert.equal('DeliveredOrder' in siete[1], false);

  const fino = construirLineas([linea(2.055)], ctx(2));
  assert.equal(fino[0].Quantity, 2);
  assert.equal(fino[1].Quantity, 0.055);
  assert.equal(fino[0].Price, 17.96);
  assert.equal(fino[1].Price, 17.96);
  assert.equal(fino[0].DiscountRate, 0.1);
  assert.equal(fino[1].DiscountRate, 0.1);
  assert.equal(importe(fino[0]) + importe(fino[1]), importe({ Quantity: 2.055, Price: 17.96, DiscountRate: 0.1 }));
  assert.match(fino[1].Notes, /0,055 kg/);
  assert.match(fino[1].Notes, /sin enlace/);

  const dentro = construirLineas([linea(1.2)], ctx(1));
  assert.deepEqual(dentro.map((l) => l.Quantity), [1, 0.2]);

  const entero = construirLineas([linea(7)], { ...ctx(1), envioExceso: 'entero' });
  assert.equal(entero.length, 1);
  assert.equal(entero[0].Quantity, 7);
  assert.ok(entero[0].DeliveredOrder);

  const compartida = construirLineas([linea(1.5), linea(1.5, { indice: 1 })], ctx(2));
  assert.deepEqual(compartida.map((l) => [l.Quantity, Boolean(l.DeliveredOrder)]), [[1.5, true], [0.5, true], [1, false]]);
  assert.deepEqual(compartida.map((l) => l.Index), [0, 1, 2]);
});

test('línea enlazada con otra unidad que la del pedido: 409 (copia y directo) sin mover el contador', async () => {
  montar();
  sembrarPedidoCopia();
  const caja = {
    productId: '1721', productName: 'Tomate triturado', purchaseUnitId: '34', purchaseUnitName: 'Caja',
    cantidad: 1, precio: 5, pedidoLineIndex: 0, pedidoUnidadNombre: 'Lata 1 kg', vatId: 4, vatRate: 0.1, diferencia: 'formato',
  };
  sembrarAlbaran({ lineas: [caja] });
  const ag = agoraFalso();
  const esperado = 'La línea 1 (Tomate triturado) viene en Caja y el pedido en Lata 1 kg. '
    + 'Ágora aún no se ha probado con un cambio de formato: cambia el formato a la del pedido o quítale el enlace.';
  assert.equal(mensajeFormatoDistinto({ indice: 0, ...caja }, 'Lata 1 kg'), esperado);

  const get = await api('GET', '/api/albaranes-proveedor/albaranes/a1');
  assert.deepEqual(get.body.confirmable, { ok: false, motivo: esperado, reintento: false });
  const r = await api('POST', URL(), { version: V });
  assert.equal(r.status, 409);
  assert.equal(r.body.error, esperado);

  // La copia dice Caja, pero en Ágora el pedido sigue en Lata: se ve en directo.
  montar();
  sembrarPedidoCopia(pedidoAgora({ unidad: 34, unidadNombre: 'Caja' }));
  sembrarAlbaran({ lineas: [caja] });
  const ag2 = agoraFalso();
  const directo = await api('POST', URL(), { version: V });
  assert.equal(directo.status, 409);
  assert.equal(directo.body.code, 'formato_distinto');
  assert.equal(directo.body.error, esperado);
  assert.equal(meta().estado, 'listo_confirmar');
  assert.equal(ag.importadas.length + ag2.importadas.length, 0);
  assert.equal(contador(), null);
});

// ─── Fallo conocido y tiempo de espera (cliente HTTP real con fetch falso) ───

test('HTTP 500 de Ágora con texto: listo_confirmar, número gastado y el siguiente reserva otro', async () => {
  montar();
  sembrarPedidoCopia();
  sembrarAlbaran();
  agoraFalso({ importar: importIncomingDeliveryNote });
  const llamadas = fetchAgora((n) => (n === 1
    ? new Response(JSON.stringify({ Message: "La serie 'MIAAL' no es del tipo adecuado" }), { status: 500 })
    : new Response('', { status: 200 })));

  const r = await api('POST', URL(), { version: V });
  assert.equal(r.status, 502);
  assert.equal(r.body.code, 'agora_rechazo');
  assert.equal(r.body.error, "Ágora ha rechazado el albarán: La serie 'MIAAL' no es del tipo adecuado");
  assert.equal(llamadas[0].url, `${AGORA_URL}/api/import/`);
  assert.equal(llamadas[0].body.IncomingDeliveryNotes[0].Confirmed, true);
  let m = meta();
  assert.equal(m.estado, 'listo_confirmar');
  assert.equal(m.agoraNumeroReservado, 1);
  assert.equal(m.agoraNumero, undefined);
  assert.equal(m.agoraSerie, undefined);
  assert.match(m.motivoError, /no es del tipo adecuado/);

  const r2 = await api('POST', URL(), { version: m.actualizadoEn });
  assert.equal(r2.status, 200, JSON.stringify(r2.body));
  m = meta();
  assert.equal(m.estado, 'creado_en_agora');
  assert.equal(m.agoraNumero, 2);
  assert.equal(llamadas[1].body.IncomingDeliveryNotes[0].Number, 2);
  assert.equal(contador(), 2);
});

test('tiempo de espera: se queda en enviando; el reintento ve el número en Ágora y cierra sin importar', async () => {
  montar();
  sembrarPedidoCopia();
  sembrarAlbaran();
  const ag = agoraFalso({ importar: importIncomingDeliveryNote });
  fetchAgora(() => { throw Object.assign(new Error('aborted'), { name: 'AbortError' }); });

  const r = await api('POST', URL(), { version: V });
  assert.equal(r.status, 504);
  assert.equal(r.body.code, 'agora_sin_respuesta');
  let m = meta();
  assert.equal(m.estado, 'enviando');
  assert.equal(m.agoraNumeroEnviando, 1);
  assert.ok(m.envioIncierto);
  const get = await api('GET', '/api/albaranes-proveedor/albaranes/a1');
  assert.deepEqual(get.body.confirmable, { ok: true, motivo: null, reintento: true });

  // Ágora sí lo había creado: el reintento lo encuentra y cierra.
  ag.notas[FECHA] = [{ Serie: 'MIAAL', Number: 1, Date: FECHA, SupplierDocumentNumber: 'A-1', Supplier: { Id: 412 } }];
  const re = await api('POST', URL(), { version: m.actualizadoEn });
  assert.equal(re.status, 200, JSON.stringify(re.body));
  m = meta();
  assert.equal(m.estado, 'creado_en_agora');
  assert.equal(m.agoraNumero, 1);
  assert.equal(ag.importadas.length, 1);
  assert.equal(contador(), 1);
  assert.equal(precios().length, 1);
});

test('tiempo de espera: si Ágora no lo tiene, el reintento reenvía el mismo número', async () => {
  montar();
  sembrarPedidoCopia();
  sembrarAlbaran();
  let primera = true;
  const ag = agoraFalso({
    importar: async () => {
      if (primera) {
        primera = false;
        throw Object.assign(new Error('Tiempo de espera'), { incierto: true });
      }
      return { ok: true, status: 200 };
    },
  });
  assert.equal((await api('POST', URL(), { version: V })).status, 504);
  const re = await api('POST', URL(), { version: meta().actualizadoEn });
  assert.equal(re.status, 200, JSON.stringify(re.body));
  assert.deepEqual(ag.importadas.map((n) => n.Number), [1, 1]);
  assert.equal(meta().estado, 'creado_en_agora');
  assert.equal(meta().agoraNumero, 1);
  assert.equal(contador(), 1);
});

test('enviando reciente sin respuesta incierta: 409 y no se toca', async () => {
  montar();
  sembrarPedidoCopia();
  sembrarAlbaran({ estado: 'enviando', mas: { enviandoDesde: new Date().toISOString() } });
  const ag = agoraFalso();
  const r = await api('POST', URL(), { version: V });
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'en_curso');
  assert.equal(ag.importadas.length, 0);
  assert.equal(meta().actualizadoEn, V);
});

// ─── Reintentos con número: nunca se suelta ni se reserva otro ───

/** Albarán que se queda en `enviando` con MIAAL-1 tras un tiempo de espera. */
async function dejarIncierto() {
  montar();
  sembrarPedidoCopia();
  sembrarAlbaran();
  let primera = true;
  const ag = agoraFalso({
    importar: async () => {
      if (primera) {
        primera = false;
        throw Object.assign(new Error('Tiempo de espera'), { incierto: true });
      }
      return { ok: true, status: 200 };
    },
  });
  assert.equal((await api('POST', URL(), { version: V })).status, 504);
  assert.equal(meta().agoraNumeroEnviando, 1);
  assert.equal(meta().agoraNotaEnviada.Number, 1);
  return ag;
}

/** Sustituye solo las dependencias indicadas sobre el Ágora falso actual. */
function ademas(deps) {
  restaurar.push(fijarDependenciasConfirmar(deps));
}

test('reintento incierto con exportWarehouses caído: reenvía el cuerpo guardado con el mismo número', async () => {
  const ag = await dejarIncierto();
  ademas({ exportWarehouses: async () => { throw new Error('caído'); } });
  const re = await api('POST', URL(), { version: meta().actualizadoEn });
  assert.equal(re.status, 200, JSON.stringify(re.body));
  assert.deepEqual(ag.importadas.map((n) => n.Number), [1, 1]);
  assert.deepEqual(ag.importadas[1], ag.importadas[0]);
  assert.equal(meta().estado, 'creado_en_agora');
  assert.equal(meta().agoraNotaEnviada, undefined);
  assert.equal(contador(), 1);
});

test('reintento sin cuerpo guardado y comprobaciones caídas: sigue en enviando con el mismo número', async () => {
  const ag = await dejarIncierto();
  const m0 = meta();
  delete m0.agoraNotaEnviada;
  db.sembrar(tables.albaranesProveedor, m0);
  ademas({ exportWarehouses: async () => { throw new Error('caído'); } });

  const re = await api('POST', URL(), { version: meta().actualizadoEn });
  assert.equal(re.status, 502);
  assert.equal(re.body.code, 'agora_caida');
  let m = meta();
  assert.equal(m.estado, 'enviando');
  assert.equal(m.agoraNumeroEnviando, 1);
  assert.equal(m.agoraNumeroReservado, undefined);
  assert.ok(m.envioIncierto);
  assert.equal(contador(), 1);

  // La búsqueda tampoco responde: sigue igual.
  ademas({ exportIncomingDeliveryNotes: async () => { throw new Error('caído'); } });
  assert.equal((await api('POST', URL(), { version: m.actualizadoEn })).status, 504);
  m = meta();
  assert.equal(m.estado, 'enviando');
  assert.equal(m.agoraNumeroEnviando, 1);
  assert.equal(ag.importadas.length, 1);
  assert.equal(contador(), 1);
});

test('reintento: si Ágora ya tiene MIAAL-1 de este albarán no es duplicado, se cierra', async () => {
  const ag = await dejarIncierto();
  const m0 = meta();
  delete m0.agoraNotaEnviada;
  db.sembrar(tables.albaranesProveedor, m0);
  ag.notas[FECHA] = [{ Serie: 'MIAAL', Number: 1, Date: FECHA, SupplierDocumentNumber: 'a-1', Supplier: { Id: 412 } }];
  const re = await api('POST', URL(), { version: meta().actualizadoEn });
  assert.equal(re.status, 200, JSON.stringify(re.body));
  assert.equal(meta().estado, 'creado_en_agora');
  assert.equal(meta().duplicado, undefined);
  assert.equal(ag.importadas.length, 1);
});

test('reenvío rechazado por Ágora: sigue en enviando con el mismo número', async () => {
  const ag = await dejarIncierto();
  ademas({
    importar: async (nota) => {
      ag.importadas.push(nota);
      throw Object.assign(new Error('500'), { conocido: true, agoraStatus: 500, agoraTexto: 'Ya existe' });
    },
  });
  const re = await api('POST', URL(), { version: meta().actualizadoEn });
  assert.equal(re.status, 502);
  assert.equal(re.body.code, 'agora_rechazo');
  const m = meta();
  assert.equal(m.estado, 'enviando');
  assert.equal(m.agoraNumeroEnviando, 1);
  assert.match(m.motivoError, /Ya existe/);
  assert.equal(contador(), 1);
});

// ─── Número ya usado en Ágora ───

test('número reservado que ya existe en Ágora: no se envía, número gastado y el siguiente usa otro', async () => {
  montar();
  sembrarPedidoCopia();
  sembrarAlbaran();
  const ag = agoraFalso({
    notas: { [FECHA]: [{ Serie: 'MIAAL', Number: 1, Date: FECHA, SupplierDocumentNumber: 'Z-9', Supplier: { Id: 999 } }] },
  });
  const r = await api('POST', URL(), { version: V });
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'numero_ocupado');
  assert.equal(r.body.error, 'El número MIAAL-1 ya existe en Ágora. Revisa el contador de la serie.');
  assert.equal(r.body.error, mensajeNumeroOcupado('MIAAL', 1));
  assert.equal(ag.importadas.length, 0);
  let m = meta();
  assert.equal(m.estado, 'listo_confirmar');
  assert.equal(m.agoraNumeroReservado, 1);
  assert.equal(m.agoraNumeroEnviando, undefined);

  const r2 = await api('POST', URL(), { version: m.actualizadoEn });
  assert.equal(r2.status, 200, JSON.stringify(r2.body));
  m = meta();
  assert.equal(m.agoraNumero, 2);
  assert.deepEqual(ag.importadas.map((n) => n.Number), [2]);
});

test('reintento: MIAAL-1 en Ágora es de otro documento → no es nuestro, número gastado', async () => {
  const ag = await dejarIncierto();
  ag.notas[FECHA] = [{ Serie: 'MIAAL', Number: 1, Date: FECHA, SupplierDocumentNumber: 'OTRO-7', Supplier: { Id: 412 } }];
  const re = await api('POST', URL(), { version: meta().actualizadoEn });
  assert.equal(re.status, 409);
  assert.equal(re.body.code, 'numero_ocupado');
  const m = meta();
  assert.equal(m.estado, 'listo_confirmar');
  assert.equal(m.agoraNumeroReservado, 1);
  assert.equal(m.agoraNotaEnviada, undefined);
  assert.equal(ag.importadas.length, 1);
});

// ─── Carreras ───

/** Ejecuta `tras(cmd)` después de cada operación de Dynamo. */
function espiar(tras) {
  const enviar = docClient.send;
  docClient.send = async (cmd) => {
    const r = await enviar(cmd);
    await tras(cmd);
    return r;
  };
}

const esConsultaLineas = (cmd) => cmd?.constructor?.name === 'QueryCommand' && JSON.stringify(cmd.input).includes('LINEA#');

test('guardado grande a medias (revisionMarca): 409 y no se toma el albarán', async () => {
  montar();
  sembrarPedidoCopia();
  sembrarAlbaran({ mas: { revisionMarca: new Date().toISOString() } });
  const ag = agoraFalso();
  const r = await api('POST', URL(), { version: V });
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'guardado_en_curso');
  assert.equal(meta().estado, 'listo_confirmar');
  assert.equal(meta().actualizadoEn, V);

  // La marca aparece entre la lectura y la toma: la condición la ve.
  montar();
  sembrarPedidoCopia();
  sembrarAlbaran();
  let hecho = false;
  espiar(async (cmd) => {
    if (hecho || !esConsultaLineas(cmd)) return;
    hecho = true;
    db.sembrar(tables.albaranesProveedor, { ...meta(), revisionMarca: new Date().toISOString() });
  });
  const r2 = await api('POST', URL(), { version: V });
  assert.equal(r2.status, 409);
  assert.equal(r2.body.code, 'guardado_en_curso');
  assert.equal(meta().estado, 'listo_confirmar');
  assert.equal(ag.importadas.length, 0);
  assert.equal(contador(), null);
});

test('las líneas que se envían se leen después de tomar el albarán', async () => {
  montar();
  sembrarPedidoCopia();
  sembrarAlbaran();
  const ag = agoraFalso();
  let hecho = false;
  espiar(async (cmd) => {
    if (hecho || !esConsultaLineas(cmd)) return;
    hecho = true;
    const linea = db.obtener(tables.albaranesProveedor, { PK: 'ALB#a1', SK: 'LINEA#001' });
    db.sembrar(tables.albaranesProveedor, { ...linea, cantidad: 7 });
  });
  const r = await api('POST', URL(), { version: V });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(ag.importadas[0].Lines[1].Quantity, 7);
});

test('antes del POST se renueva enviandoDesde con el testigo: si otro lo retomó, no se envía', async () => {
  montar();
  sembrarPedidoCopia();
  sembrarAlbaran();
  const ag = agoraFalso({
    importar: async (nota) => {
      const m = meta();
      assert.deepEqual(m.agoraNotaEnviada, nota);
      assert.ok(m.enviandoDesde > V);
      (ag.notas[nota.Date] ||= []).push(nota);
      return { ok: true, status: 200 };
    },
  });
  assert.equal((await api('POST', URL(), { version: V })).status, 200);

  montar();
  sembrarPedidoCopia();
  sembrarAlbaran();
  const ag2 = agoraFalso();
  espiar(async (cmd) => {
    if (cmd?.constructor?.name !== 'UpdateCommand' || !JSON.stringify(cmd.input).includes('agoraNumeroEnviando')) return;
    const m = meta();
    if (m.agoraNumeroEnviando == null || m.agoraNotaEnviada) return;
    db.sembrar(tables.albaranesProveedor, { ...m, actualizadoEn: '2026-12-01T00:00:00.000Z' });
  });
  const r = await api('POST', URL(), { version: V });
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'en_curso');
  assert.equal(ag2.importadas.length, 0);
  assert.equal(meta().estado, 'enviando');
  assert.equal(meta().agoraNumeroEnviando, 1);
});

// ─── Cliente de importación ───

test('cliente de importación: 2xx ok, 500 con texto conocido, 504 o sin cuerpo incierto', async () => {
  const nota = { Serie: 'MIAAL', Number: 1 };
  let respuesta;
  fetchAgora(() => respuesta());
  respuesta = () => new Response('', { status: 200 });
  assert.deepEqual(await importIncomingDeliveryNote(nota), { ok: true, status: 200 });

  respuesta = () => new Response('Para servir cantidades en un pedido el estado debe ser distinto de Draft', { status: 500 });
  await assert.rejects(importIncomingDeliveryNote(nota), (err) => err.conocido === true
    && err.agoraStatus === 500 && /distinto de Draft/.test(err.agoraTexto));

  respuesta = () => new Response('<html>Gateway</html>', { status: 504 });
  await assert.rejects(importIncomingDeliveryNote(nota), (err) => err.incierto === true);
  respuesta = () => new Response('', { status: 500 });
  await assert.rejects(importIncomingDeliveryNote(nota), (err) => err.incierto === true);
  respuesta = () => { throw new TypeError('fetch failed'); };
  await assert.rejects(importIncomingDeliveryNote(nota), (err) => err.incierto === true);
});

// ─── Permisos y lote ───

test('403 sin albaranes.confirmar y por almacén ajeno', async () => {
  montar();
  sembrarPedidoCopia();
  sembrarAlbaran({ albaranId: 'sur', warehouseId: '000202' });
  sembrarAlbaran({ albaranId: 'centro' });
  const ag = agoraFalso();
  assert.equal((await api('POST', URL('centro'), { version: V }, CAMARERO)).status, 403);
  const ajeno = await api('POST', URL('sur'), { version: V }, ENCARGADO);
  assert.equal(ajeno.status, 403);
  assert.equal((await api('POST', '/api/albaranes-proveedor/confirmar', { ids: ['centro'] }, CAMARERO)).status, 403);
  assert.equal(ag.importadas.length, 0);
  assert.equal(meta('sur').estado, 'listo_confirmar');
  assert.equal(meta('centro').estado, 'listo_confirmar');
});

test('lote: cada id por separado; uno que falla no deshace los creados; máximo 20', async () => {
  montar();
  sembrarPedidoCopia();
  sembrarAlbaran({ albaranId: 'b1', mas: { numeroProveedor: 'B-1', numeroProveedorNorm: 'B1' } });
  sembrarAlbaran({ albaranId: 'b2', mas: { duplicado: { en: 'igp', albaranId: 'b9' } } });
  sembrarAlbaran({ albaranId: 'b3', warehouseId: '000202', mas: { numeroProveedor: 'B-3', numeroProveedorNorm: 'B3' } });
  const ag = agoraFalso();

  const muchos = await api('POST', '/api/albaranes-proveedor/confirmar', { ids: Array.from({ length: 21 }, (_, i) => `x${i}`) });
  assert.equal(muchos.status, 400);
  assert.equal((await api('POST', '/api/albaranes-proveedor/confirmar', { ids: [] })).status, 400);

  const r = await api('POST', '/api/albaranes-proveedor/confirmar', { ids: ['b1', 'b2', 'b3', 'nada'] }, ENCARGADO);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.resultados, [
    { albaranId: 'b1', ok: true, agoraSerie: 'MIAAL', agoraNumero: 1 },
    { albaranId: 'b2', ok: false, error: 'Este número de albarán ya está en otro albarán de IGP. No se puede confirmar.' },
    { albaranId: 'b3', ok: false, error: 'No tienes acceso a este local' },
    { albaranId: 'nada', ok: false, error: 'Albarán no encontrado' },
  ]);
  assert.equal(ag.importadas.length, 1);
  assert.equal(meta('b1').estado, 'creado_en_agora');
  assert.equal(meta('b1').confirmadoPor, '000080');
  assert.equal(meta('b2').estado, 'listo_confirmar');
  assert.equal(meta('b3').estado, 'listo_confirmar');
});

// ─── Cancelar un envío atascado en `enviando` ───

const URL_LIBERAR = (id = 'a1') => `/api/albaranes-proveedor/albaranes/${id}/liberar-envio`;

/** `enviando` con MIAAL-`numero` ya anotado. El contador queda en ese número y no debe moverse. */
function sembrarEnviando({
  albaranId = 'a1',
  warehouseId = '000101',
  numero = 4,
  incierto = true,
  reciente = false,
  mas = {},
} = {}) {
  sembrarAlbaran({
    albaranId,
    warehouseId,
    estado: 'enviando',
    mas: {
      agoraSerie: 'MIAAL',
      agoraNumeroEnviando: numero,
      agoraFecha: FECHA,
      enviandoDesde: reciente ? new Date().toISOString() : '2026-11-29T09:00:00.000Z',
      ...(incierto ? { envioIncierto: '2026-11-29T09:05:00.000Z' } : {}),
      agoraNotaEnviada: { Serie: 'MIAAL', Number: numero, Date: FECHA },
      ...mas,
    },
  });
  db.sembrar(tables.ajustes, { PK: 'albaranes_contador', SK: 'MIAAL', ultimo: numero, serie: 'MIAAL' });
}

test('liberar envío incierto: Ágora no tiene la nota, listo_confirmar y el número queda gastado', async () => {
  montar();
  sembrarPedidoCopia();
  sembrarEnviando();
  const ag = agoraFalso();
  const r = await api('POST', URL_LIBERAR(), { version: V });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.albaran.estado, 'listo_confirmar');
  assert.equal(r.body.albaran.agoraNumeroReservado, 4);
  assert.equal(r.body.albaran.motivoError, mensajeEnvioCancelado('MIAAL', 4));
  const m = meta();
  assert.equal(m.estado, 'listo_confirmar');
  assert.equal(m.agoraNumeroReservado, 4);
  assert.equal(m.motivoError, 'Envío cancelado. El número MIAAL-4 no se reutilizará.');
  assert.equal(m.agoraNumeroEnviando, undefined);
  assert.equal(m.agoraSerie, undefined);
  assert.equal(m.agoraFecha, undefined);
  assert.equal(m.agoraNotaEnviada, undefined);
  assert.equal(m.enviandoDesde, undefined);
  assert.equal(m.envioIncierto, undefined);
  assert.equal(m.agoraNumero, undefined);
  assert.equal(contador(), 4);
  assert.equal(ag.importadas.length, 0);
  assert.ok(ag.exportesNotas.includes(FECHA));
});

test('liberar envío: si Ágora tiene la nota de este albarán se cierra y no se libera', async () => {
  montar();
  sembrarPedidoCopia();
  sembrarEnviando();
  const ag = agoraFalso({
    notas: {
      [FECHA]: [{ Serie: 'MIAAL', Number: 4, Date: FECHA, SupplierDocumentNumber: 'A-1', Supplier: { Id: 412 } }],
    },
  });
  const r = await api('POST', URL_LIBERAR(), { version: V });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const m = meta();
  assert.equal(m.estado, 'creado_en_agora');
  assert.equal(m.agoraSerie, 'MIAAL');
  assert.equal(m.agoraNumero, 4);
  assert.equal(m.agoraNumeroReservado, undefined);
  assert.equal(m.agoraNumeroEnviando, undefined);
  assert.equal(m.motivoError, undefined);
  assert.equal(r.body.albaran.estado, 'creado_en_agora');
  assert.equal(contador(), 4);
  assert.equal(ag.importadas.length, 0);
});

test('liberar envío: el serie-número es de otro documento, 409 numero_ocupado y número gastado', async () => {
  montar();
  sembrarPedidoCopia();
  sembrarEnviando();
  agoraFalso({
    notas: {
      [FECHA]: [{ Serie: 'MIAAL', Number: 4, Date: FECHA, SupplierDocumentNumber: 'OTRO-7', Supplier: { Id: 412 } }],
    },
  });
  const r = await api('POST', URL_LIBERAR(), { version: V });
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'numero_ocupado');
  assert.equal(r.body.error, mensajeNumeroOcupado('MIAAL', 4));
  const m = meta();
  assert.equal(m.estado, 'listo_confirmar');
  assert.equal(m.agoraNumeroReservado, 4);
  assert.equal(m.agoraNumeroEnviando, undefined);
  assert.equal(m.motivoError, mensajeNumeroOcupado('MIAAL', 4));
  assert.equal(contador(), 4);
});

test('liberar envío: si Ágora no responde, 504 y sigue enviando con el mismo número', async () => {
  montar();
  sembrarPedidoCopia();
  sembrarEnviando();
  agoraFalso();
  ademas({ exportIncomingDeliveryNotes: async () => { throw new Error('caído'); } });
  const r = await api('POST', URL_LIBERAR(), { version: V });
  assert.equal(r.status, 504);
  assert.equal(r.body.code, 'agora_sin_respuesta');
  assert.equal(r.body.error, MENSAJE_COMPROBAR);
  const m = meta();
  assert.equal(m.estado, 'enviando');
  assert.equal(m.agoraNumeroEnviando, 4);
  assert.equal(m.agoraSerie, 'MIAAL');
  assert.equal(m.agoraNumeroReservado, undefined);
  assert.ok(m.envioIncierto);
  assert.equal(contador(), 4);
});

test('liberar envío reciente sin envioIncierto: 409 en_curso y no cambia', async () => {
  montar();
  sembrarPedidoCopia();
  sembrarEnviando({ incierto: false, reciente: true });
  const ag = agoraFalso();
  const r = await api('POST', URL_LIBERAR(), { version: V });
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'en_curso');
  assert.equal(r.body.error, MENSAJE_EN_CURSO);
  const m = meta();
  assert.equal(m.estado, 'enviando');
  assert.equal(m.actualizadoEn, V);
  assert.equal(m.agoraNumeroEnviando, 4);
  assert.equal(m.envioIncierto, undefined);
  assert.equal(ag.exportesNotas.length, 0);
  assert.equal(ag.importadas.length, 0);
  assert.equal(contador(), 4);

  const otra = await api('POST', URL_LIBERAR(), { version: '2026-01-01T00:00:00.000Z' });
  assert.equal(otra.status, 409);
  assert.equal(otra.body.code, 'version');
  assert.equal(meta().actualizadoEn, V);
  assert.equal((await api('POST', URL_LIBERAR(), {})).status, 400);
});

test('liberar envío sin número anotado: listo_confirmar y no se consulta el número', async () => {
  montar();
  sembrarPedidoCopia();
  sembrarAlbaran({
    estado: 'enviando',
    mas: { enviandoDesde: '2026-11-29T09:00:00.000Z', envioIncierto: '2026-11-29T09:05:00.000Z' },
  });
  const ag = agoraFalso();
  const r = await api('POST', URL_LIBERAR(), { version: V });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const m = meta();
  assert.equal(m.estado, 'listo_confirmar');
  assert.equal(m.motivoError, MENSAJE_ENVIO_CANCELADO_SIN_NUMERO);
  assert.equal(m.agoraNumeroReservado, undefined);
  assert.equal(m.enviandoDesde, undefined);
  assert.equal(m.envioIncierto, undefined);
  assert.equal(contador(), null);
  assert.equal(ag.exportesNotas.length, 0);
});

test('liberar envío: 403 sin albaranes.confirmar', async () => {
  montar();
  sembrarPedidoCopia();
  sembrarEnviando();
  sembrarEnviando({ albaranId: 'sur', warehouseId: '000202' });
  const ag = agoraFalso();
  assert.equal((await api('POST', URL_LIBERAR(), { version: V }, CAMARERO)).status, 403);
  const ajeno = await api('POST', URL_LIBERAR('sur'), { version: V }, ENCARGADO);
  assert.equal(ajeno.status, 403);
  assert.equal(meta().estado, 'enviando');
  assert.equal(meta().agoraNumeroEnviando, 4);
  assert.equal(meta().actualizadoEn, V);
  assert.equal(meta('sur').estado, 'enviando');
  assert.equal(ag.exportesNotas.length, 0);
  assert.equal(contador(), 4);
});
