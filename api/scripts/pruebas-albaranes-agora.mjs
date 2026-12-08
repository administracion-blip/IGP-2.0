#!/usr/bin/env node
/**
 * Pruebas P1–P4 del módulo de albaranes de proveedor contra Ágora.
 * Ver docs/tasks/albaranes-proveedor-investigacion.md (1.4) y
 * docs/tasks/albaranes-proveedor-tablas.md (8).
 *
 * Script puntual, fuera de la app. Hace falta un almacén, un proveedor y un
 * artículo de prueba, un pedido de prueba creado a mano en Ágora y una serie
 * de albaranes de prueba ya creada en Ágora (p. ej. IGPT). Cada importación
 * mueve stock: para devolverlo, usa --prueba deshacer.
 *
 * Por defecto no escribe: lee el pedido y los maestros de Ágora e imprime el
 * albarán que enviaría. Con --aplicar lo importa y vuelve a exportar el
 * albarán y el pedido para ver qué ha cambiado.
 *
 * Uso (desde la carpeta api):
 *   node scripts/pruebas-albaranes-agora.mjs --prueba p1 \
 *     --almacen 99 --proveedor 412 --articulo 1721 \
 *     --pedido-serie IGPTP --pedido-numero 1 --fecha-pedido 2026-12-01 \
 *     --serie IGPT --numero 1 [--cantidad 1] [--precio 1] [--fecha 2026-12-01] \
 *     [--unidad-alt 33] [--unidad-alt-nombre "Lata 1 kg"] \
 *     [--confirmado no] [--con-enlace] [--sobrescribir] [--aplicar]
 *
 * Pruebas:
 *   p1        Sirve la línea del pedido con su misma unidad.
 *   p2        Sirve la misma línea con otra unidad (--unidad-alt).
 *   p3        Igual que p1; avisa si el pedido no está en Draft.
 *   p4        Igual que p1; compara --confirmado si / no.
 *   p5        Sirve más cantidad que lo pendiente, misma unidad. Sin --cantidad
 *             usa lo pendiente + 1. El pedido no puede estar en Draft.
 *   deshacer  El mismo producto y unidad en negativo, con otro número.
 *             Sin DeliveredOrder salvo --con-enlace. Para devolver una p2,
 *             pasa la misma --unidad-alt.
 *
 * Reglas:
 *   - Nunca usa la serie MIAAL ni una serie de albaranes de un almacén.
 *   - El número se pasa a mano. Si serie + número ya existe (en la copia de
 *     compras o en Ágora el día del albarán, el del pedido u hoy), no
 *     importa salvo --sobrescribir: Ágora
 *     sobrescribiría ese albarán y su stock.
 *   - No envía Totals ni TotalAmount.
 */

import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const dir = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(dir, '..', '.env.local'), quiet: true });
dotenv.config({ path: path.join(dir, '..', '.env'), quiet: true });

const PRUEBAS = ['p1', 'p2', 'p3', 'p4', 'p5', 'deshacer'];
const SERIES_PROHIBIDAS = ['MIAAL'];
const TIMEOUT_IMPORT_MS = 60_000;
const ESPERA_REEXPORT_MS = 3000;

function leerArgs(argv) {
  const out = { banderas: new Set() };
  for (let i = 2; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith('--')) throw new Error(`Argumento no reconocido: ${arg}`);
    const nombre = arg.slice(2);
    if (['aplicar', 'con-enlace', 'sobrescribir'].includes(nombre)) {
      out.banderas.add(nombre);
      continue;
    }
    const valor = argv[i + 1];
    if (valor == null || valor.startsWith('--')) throw new Error(`--${nombre} necesita un valor`);
    out[nombre] = valor;
    i += 1;
  }
  return out;
}

function entero(valor, nombre) {
  const n = Number(valor);
  if (!Number.isInteger(n) || n <= 0) throw new Error(`--${nombre} debe ser un entero mayor que 0`);
  return n;
}

function numero(valor, nombre, porDefecto) {
  if (valor == null) return porDefecto;
  const n = Number(String(valor).replace(',', '.'));
  if (!Number.isFinite(n) || n <= 0) throw new Error(`--${nombre} debe ser un número mayor que 0`);
  return n;
}

function dia(valor, nombre, porDefecto) {
  const v = valor ?? porDefecto;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(v || ''))) throw new Error(`--${nombre} debe ser YYYY-MM-DD`);
  return v;
}

function hoyMadrid() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date());
}

function texto(v) {
  return v == null ? '' : String(v).trim();
}

function mismoId(a, b) {
  return Number(a) === Number(b);
}

function parametros(args) {
  const prueba = texto(args.prueba).toLowerCase();
  if (!PRUEBAS.includes(prueba)) throw new Error(`--prueba debe ser una de: ${PRUEBAS.join(', ')}`);
  const serie = texto(args.serie);
  if (!serie) throw new Error('--serie es obligatoria (serie de albaranes de prueba)');
  if (SERIES_PROHIBIDAS.includes(serie.toUpperCase())) {
    throw new Error(`La serie ${serie} es la de IGP en producción. Usa una serie de prueba.`);
  }
  const confirmado = texto(args.confirmado || 'no').toLowerCase();
  if (!['si', 'no'].includes(confirmado)) throw new Error('--confirmado debe ser si o no');
  const p = {
    prueba,
    aplicar: args.banderas.has('aplicar'),
    conEnlace: prueba === 'deshacer' ? args.banderas.has('con-enlace') : true,
    sobrescribir: args.banderas.has('sobrescribir'),
    almacen: entero(args.almacen, 'almacen'),
    proveedor: entero(args.proveedor, 'proveedor'),
    articulo: entero(args.articulo, 'articulo'),
    pedidoSerie: texto(args['pedido-serie']),
    pedidoNumero: entero(args['pedido-numero'], 'pedido-numero'),
    fechaPedido: dia(args['fecha-pedido'], 'fecha-pedido'),
    serie,
    numero: entero(args.numero, 'numero'),
    cantidad: numero(args.cantidad, 'cantidad', 1),
    precio: args.precio == null ? null : numero(args.precio, 'precio'),
    fecha: dia(args.fecha, 'fecha', hoyMadrid()),
    unidadAlt: args['unidad-alt'] == null ? null : entero(args['unidad-alt'], 'unidad-alt'),
    unidadAltNombre: texto(args['unidad-alt-nombre']),
    confirmado: confirmado === 'si',
  };
  if (!p.pedidoSerie) throw new Error('--pedido-serie es obligatoria');
  if (p.prueba === 'p2' && p.unidadAlt == null) throw new Error('p2 necesita --unidad-alt');
  if (p.prueba === 'p5' && args.cantidad == null) p.cantidad = null;
  if (p.unidadAlt != null && !['p2', 'deshacer'].includes(p.prueba)) {
    throw new Error('--unidad-alt solo vale en p2 y en deshacer (para devolver una p2)');
  }
  return p;
}

function listaDe(data, clave) {
  const v = data?.[clave] ?? data?.[clave[0].toLowerCase() + clave.slice(1)];
  if (Array.isArray(v)) return v;
  return Array.isArray(data) ? data : [];
}

function resumenLineaPedido(ln) {
  return {
    Index: ln.Index,
    ProductId: ln.ProductId,
    ProductName: ln.ProductName,
    PurchaseUnitId: ln.PurchaseUnitId,
    PurchaseUnitName: ln.PurchaseUnitName,
    OrderedQuantity: ln.OrderedQuantity,
    DeliveredQuantity: ln.DeliveredQuantity,
    Price: ln.Price,
  };
}

async function leerPedido(agora, p) {
  const pedidos = listaDe(await agora.exportPurchaseOrders(p.fechaPedido), 'PurchaseOrders');
  const pedido = pedidos.find((po) => texto(po.Serie) === p.pedidoSerie && mismoId(po.Number, p.pedidoNumero));
  if (!pedido) {
    throw new Error(`No hay pedido ${p.pedidoSerie}-${p.pedidoNumero} con fecha ${p.fechaPedido} en Ágora`);
  }
  if (!mismoId(pedido.Warehouse?.Id, p.almacen)) {
    throw new Error(`El pedido es del almacén ${pedido.Warehouse?.Id}, no del ${p.almacen}`);
  }
  if (!mismoId(pedido.Supplier?.Id, p.proveedor)) {
    throw new Error(`El pedido es del proveedor ${pedido.Supplier?.Id}, no del ${p.proveedor}`);
  }
  const linea = (pedido.Lines || []).find((ln) => mismoId(ln.ProductId, p.articulo));
  if (!linea) throw new Error(`El pedido no tiene una línea del artículo ${p.articulo}`);
  return { pedido, linea };
}

function almacenAgora(w, id) {
  return {
    Id: id,
    Name: texto(w?.Name) || `Almacén ${id}`,
    Street: texto(w?.Street),
    City: texto(w?.City),
    Region: texto(w?.Region),
    ZipCode: texto(w?.ZipCode),
    Cif: texto(w?.Cif ?? w?.FiscalInfo?.Cif),
    FiscalName: texto(w?.FiscalName ?? w?.FiscalInfo?.FiscalName),
  };
}

function proveedorAgora(s, id) {
  return {
    Id: id,
    FiscalName: texto(s?.FiscalName) || `Proveedor ${id}`,
    Cif: texto(s?.Cif),
    Street: texto(s?.Street),
    City: texto(s?.City),
    Region: texto(s?.Region),
    ZipCode: texto(s?.ZipCode),
    ApplySurcharge: s?.ApplySurcharge === true,
    AccountCode: texto(s?.AccountCode),
  };
}

async function leerMaestros(agora, p) {
  const [almacenes, proveedores] = await Promise.all([agora.exportWarehouses(), agora.exportSuppliers()]);
  const seriesAlmacen = new Set(
    (almacenes || [])
      .map((w) => texto(w?.IncomingDeliveryNoteSerie).toUpperCase())
      .filter(Boolean),
  );
  if (seriesAlmacen.has(p.serie.toUpperCase())) {
    throw new Error(`La serie ${p.serie} es la de albaranes de un almacén. Usa una serie de prueba propia.`);
  }
  const w = (almacenes || []).find((x) => mismoId(x?.Id, p.almacen));
  if (!w) throw new Error(`No hay almacén ${p.almacen} en Ágora`);
  const s = (proveedores || []).find((x) => mismoId(x?.Id, p.proveedor));
  if (!s) throw new Error(`No hay proveedor ${p.proveedor} en Ágora`);
  return { warehouse: almacenAgora(w, p.almacen), supplier: proveedorAgora(s, p.proveedor) };
}

/** Formatos y ratio guardados en la copia de productos (Igp_AgoraProducts). */
async function formatosProducto(db, p) {
  const { GetCommand } = await import('@aws-sdk/lib-dynamodb');
  const r = await db.docClient.send(new GetCommand({
    TableName: db.tables.agoraProducts,
    Key: { PK: 'GLOBAL', SK: String(p.articulo) },
    ProjectionExpression: 'SK, #n, Formatos, BaseSaleFormatId',
    ExpressionAttributeNames: { '#n': 'Name' },
  }));
  return Array.isArray(r.Item?.Formatos) ? r.Item.Formatos : [];
}

async function yaExisteEnCopia(db, p) {
  const { QueryCommand } = await import('@aws-sdk/lib-dynamodb');
  const r = await db.docClient.send(new QueryCommand({
    TableName: db.tables.comprasProveedor,
    KeyConditionExpression: 'PK = :pk',
    ExpressionAttributeValues: { ':pk': `${p.serie}#${p.numero}` },
    ProjectionExpression: 'PK, AlbaranFecha',
    Limit: 1,
  }));
  return r.Items?.[0] || null;
}

async function buscarAlbaran(agora, fecha, serie, num) {
  const notas = listaDe(await agora.exportIncomingDeliveryNotes(fecha), 'IncomingDeliveryNotes');
  return notas.find((n) => texto(n.Serie) === serie && mismoId(n.Number, num)) || null;
}

function unidadDeLinea(p, linea, formatos) {
  if (p.unidadAlt == null) {
    return { id: Number(linea.PurchaseUnitId), nombre: texto(linea.PurchaseUnitName) };
  }
  const f = formatos.find((x) => mismoId(x?.id, p.unidadAlt));
  const nombre = p.unidadAltNombre || texto(f?.nombre);
  if (!nombre) {
    throw new Error(`La unidad ${p.unidadAlt} no está en los formatos del artículo; pasa --unidad-alt-nombre`);
  }
  return { id: p.unidadAlt, nombre };
}

function construirAlbaran(p, { pedido, linea, warehouse, supplier, unidad }) {
  const vatId = Number(linea.VatId);
  const vatRate = Number(linea.VatRate);
  const surchargeRate = Number(linea.SurchargeRate ?? 0);
  if (!Number.isInteger(vatId) || vatId <= 0 || !Number.isFinite(vatRate)) {
    throw new Error('La línea del pedido no trae impuesto (VatId / VatRate)');
  }
  const precio = p.precio ?? Number(linea.Price);
  const cantidad = p.prueba === 'deshacer' ? -p.cantidad : p.cantidad;
  const lineaAlbaran = {
    Index: 0,
    ProductId: p.articulo,
    ProductName: texto(linea.ProductName),
    PurchaseUnitId: unidad.id,
    PurchaseUnitName: unidad.nombre,
    VatId: vatId,
    VatRate: vatRate,
    SurchargeRate: Number.isFinite(surchargeRate) ? surchargeRate : 0,
    Quantity: cantidad,
    Price: Number.isFinite(precio) && precio >= 0 ? precio : 0,
    DiscountRate: 0,
    CashDiscount: 0,
    Notes: p.unidadAlt != null ? `Pedido: ${texto(linea.PurchaseUnitName)}` : '',
  };
  if (p.conEnlace) {
    lineaAlbaran.DeliveredOrder = {
      Serie: texto(pedido.Serie),
      Number: Number(pedido.Number),
      LineIndex: Number(linea.Index),
    };
  }
  return {
    Serie: p.serie,
    Number: p.numero,
    Date: p.fecha,
    SupplierDocumentNumber: `PRUEBA-${p.prueba.toUpperCase()}-${p.numero}`,
    Warehouse: warehouse,
    Supplier: supplier,
    Notes: `Prueba ${p.prueba.toUpperCase()} de IGP. No es un albarán real.`,
    Confirmed: p.confirmado,
    Invoiced: false,
    Lines: [lineaAlbaran],
  };
}

async function importar(nota) {
  const { validateAgoraBaseUrl } = await import('../lib/agora/couponsImport.js');
  const base = validateAgoraBaseUrl(
    (process.env.AGORA_BASE_URL || process.env.AGORA_API_BASE_URL || '').replace(/\/$/, ''),
  );
  const token = process.env.AGORA_API_TOKEN || '';
  if (!token) throw new Error('Falta AGORA_API_TOKEN');
  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), TIMEOUT_IMPORT_MS);
  try {
    const res = await fetch(`${base}/api/import/`, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Api-Token': token,
        Accept: 'application/json; charset=utf-8',
        'Content-Type': 'application/json; charset=utf-8',
      },
      body: JSON.stringify({ IncomingDeliveryNotes: [nota] }),
    });
    const cuerpo = await res.text();
    return { status: res.status, ok: res.ok, cuerpo: cuerpo.slice(0, 2000) };
  } finally {
    clearTimeout(t);
  }
}

function imprimir(titulo, valor) {
  console.log(`\n== ${titulo} ==`);
  console.log(typeof valor === 'string' ? valor : JSON.stringify(valor, null, 2));
}

async function main() {
  const p = parametros(leerArgs(process.argv));
  const agora = await import('../lib/agora/client.js');
  const db = await import('../lib/db.js');

  console.log(p.aplicar
    ? `Modo APLICAR: se importará el albarán ${p.serie}-${p.numero} en Ágora.`
    : 'Modo simulación: solo lee de Ágora. Usa --aplicar para importar.');

  const { pedido, linea } = await leerPedido(agora, p);
  imprimir('Pedido antes', {
    Serie: pedido.Serie,
    Number: pedido.Number,
    Date: pedido.Date,
    Status: pedido.Status,
    linea: resumenLineaPedido(linea),
  });
  if (p.prueba === 'p3' && pedido.Status !== 'Draft') {
    console.warn(`\nAVISO: P3 necesita un pedido en Draft y este está en ${pedido.Status}.`);
  }
  if (p.prueba === 'p5') {
    if (pedido.Status === 'Draft') {
      throw new Error('P5 necesita un pedido confirmado. Ágora rechaza servir un Draft.');
    }
    const pendiente = Math.max(0, Number(linea.OrderedQuantity) - Number(linea.DeliveredQuantity || 0));
    if (p.cantidad == null) p.cantidad = pendiente + 1;
    if (!(p.cantidad > pendiente)) {
      throw new Error(`P5 tiene que servir más de lo pendiente (${pendiente}). Pasa --cantidad mayor, o quítala para usar ${pendiente + 1}.`);
    }
    console.log(`\nP5: se sirven ${p.cantidad} frente a ${pendiente} pendiente.`);
  }

  const { warehouse, supplier } = await leerMaestros(agora, p);
  const formatos = await formatosProducto(db, p);
  imprimir('Formatos del artículo en Igp_AgoraProducts (id, nombre, ratio)', formatos);
  const unidad = unidadDeLinea(p, linea, formatos);

  // La copia de compras no tiene las pruebas de hoy hasta la siguiente
  // sincronización: en Ágora se mira también el día del pedido y hoy.
  const enCopia = await yaExisteEnCopia(db, p);
  const diasAgora = [...new Set([p.fecha, p.fechaPedido, hoyMadrid()])];
  let diaEnAgora = null;
  for (const d of diasAgora) {
    if (await buscarAlbaran(agora, d, p.serie, p.numero)) {
      diaEnAgora = d;
      break;
    }
  }
  if ((enCopia || diaEnAgora) && !p.sobrescribir) {
    throw new Error(
      `Ya existe ${p.serie}-${p.numero}${enCopia ? ` (copia de compras, ${enCopia.AlbaranFecha})` : ''}${diaEnAgora ? ` (Ágora, ${diaEnAgora})` : ''}. `
      + 'Usa otro número. Importarlo lo sobrescribiría con su stock.',
    );
  }
  console.log(`\n${p.serie}-${p.numero} no aparece en Ágora los días ${diasAgora.join(', ')} ni en la copia de compras. `
    + 'Si lo usaste otro día, cambia de número.');

  const nota = construirAlbaran(p, { pedido, linea, warehouse, supplier, unidad });
  imprimir('Albarán que se envía', { IncomingDeliveryNotes: [nota] });

  if (!p.aplicar) {
    console.log('\nNo se ha enviado nada.');
    return;
  }

  let r;
  try {
    r = await importar(nota);
  } catch (err) {
    console.error(`\nERROR al enviar: ${err?.message || err}`);
    console.error(`AVISO: Ágora puede haber importado ${p.serie}-${p.numero} y movido stock aunque no haya respondido. `
      + `Antes de reintentar o deshacer, compruébalo en Ágora o vuelve a lanzar esta orden sin --aplicar.`);
    process.exitCode = 1;
    return;
  }
  imprimir(`Respuesta de Ágora (HTTP ${r.status})`, r.cuerpo || '(vacía)');
  if (!r.ok) {
    process.exitCode = 1;
    return;
  }

  await new Promise((res) => setTimeout(res, ESPERA_REEXPORT_MS));
  const exportado = await buscarAlbaran(agora, p.fecha, p.serie, p.numero);
  imprimir('Albarán exportado después', exportado
    ? {
      Serie: exportado.Serie,
      Number: exportado.Number,
      Date: exportado.Date,
      Confirmed: exportado.Confirmed,
      Invoiced: exportado.Invoiced,
      Totals: exportado.Totals,
      Lines: exportado.Lines,
    }
    : `No aparece en la exportación del ${p.fecha}`);

  const despues = await leerPedido(agora, p);
  imprimir('Pedido después', {
    Status: despues.pedido.Status,
    linea: resumenLineaPedido(despues.linea),
  });
  console.log('\nApunta en docs/tasks/albaranes-proveedor-investigacion.md (1.4): respuesta, DeliveredOrder exportado, Status y DeliveredQuantity.');
  console.log('Para devolver el stock: la misma orden con --prueba deshacer y otro --numero.');
}

try {
  await main();
} catch (err) {
  console.error(`\nERROR: ${err?.message || err}`);
  process.exit(1);
}
