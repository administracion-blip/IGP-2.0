import { DynamoDBClient, DescribeTableCommand } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, DeleteCommand } from '@aws-sdk/lib-dynamodb';

const region = process.env.AWS_REGION || 'eu-west-3';

export const client = new DynamoDBClient({ region });
export const docClient = DynamoDBDocumentClient.from(client);

/** Nombres de tabla (necesarios para borrado legacy). Debe ir antes de deleteItemBySchema. */
export const tables = {
  usuarios: process.env.DDB_USUARIOS || process.env.DYNAMODB_TABLE || 'igp_usuarios',
  locales: process.env.DDB_LOCALES || 'igp_Locales',
  empresas: process.env.DDB_EMPRESAS || 'igp_Empresas',
  productos: process.env.DDB_PRODUCTOS || 'igp_Productos',
  almacenes: process.env.DDB_ALMACENES || 'igp_Almacenes',
  saleCenters: process.env.DDB_SALE_CENTERS_TABLE || 'Igp_SaleCenters',
  /** Plantillas de franjas horarias para "ventas por horas" en Objetivos. PK = "GLOBAL", SK = plantillaId. */
  franjasHorarias: process.env.DDB_FRANJAS_HORARIAS_TABLE || 'Igp_FranjasHorarias',
  agoraProducts: process.env.DDB_AGORA_PRODUCTS_TABLE || 'Igp_AgoraProducts',
  agoraUsuarios: process.env.DDB_AGORA_USUARIOS_TABLE || 'Igp_AgoraUsuarios',
  salesCloseOuts: process.env.DDB_SALES_CLOSEOUTS_TABLE || 'Igp_SalesCloseouts',
  mantenimiento: process.env.DDB_MANTENIMIENTO_TABLE || 'Igp_Mantenimiento',
  rolesPermisos: process.env.DDB_ROLES_PERMISOS_TABLE || 'Igp_RolesPermisos',
  gestionFestivos: process.env.DDB_GESTION_FESTIVOS_TABLE || 'Igp_Gestionfestivosyestimaciones',
  pedidos: process.env.DDB_PEDIDOS || 'Igp_Pedidos',
  pedidosLineas: process.env.DDB_PEDIDOS_LINEAS || 'Igp_PedidosLineas',
  comprasProveedor: process.env.DDB_COMPRAS_PROVEEDOR || 'Igp_ComprasAProveedor',
  acuerdos: process.env.DDB_ACUERDOS || 'Igp_Acuerdos',
  acuerdosDetalles: process.env.DDB_ACUERDOS_DETALLES || 'Igp_AcuerdosDetalles',
  acuerdosImagen: process.env.DDB_ACUERDOS_IMAGEN || 'Igp_AcuerdosImagen',
  facturas: process.env.DDB_FACTURAS || 'Igp_Facturas',
  facturasLineas: process.env.DDB_FACTURAS_LINEAS || 'Igp_FacturasLineas',
  facturasPagos: process.env.DDB_FACTURAS_PAGOS || 'Igp_FacturasPagos',
  facturasSeries: process.env.DDB_FACTURAS_SERIES || 'Igp_FacturasSeries',
  facturasAuditoria: process.env.DDB_FACTURAS_AUDITORIA || 'Igp_FacturasAuditoria',
  ajustes: process.env.DDB_AJUSTES || 'Igp_Ajustes',
  artistas: process.env.DDB_ARTISTAS || 'Igp_Artistas',
  actuaciones: process.env.DDB_ACTUACIONES || 'Igp_Actuaciones',
  arqueosReales: process.env.DDB_ARQUEOS_REALES || 'Igp_ArqueosReales',
  /** Maestro de formas de pago sincronizado desde Ágora. PK = "PM", SK = agoraId. */
  formasPago: process.env.DDB_FORMAS_PAGO || 'Igp_FormasPago',
  /**
   * Movimientos de caja (retiradas de efectivo y transferencias de prepago).
   * PK = workplaceId (agoraCode), SK = `${businessDay}#${posId}#${tipo}#${id}`.
   */
  movimientosCaja: process.env.DDB_MOVIMIENTOS_CAJA || 'Igp_MovimientosCaja',
  /**
   * Cierre de jornada del local: consolida los arqueos de los TPVs de un día.
   * PK = workplaceId (agoraCode), SK = businessDay (YYYY-MM-DD).
   */
  jornadasLocal: process.env.DDB_JORNADAS_LOCAL || 'Igp_JornadasLocal',
  /** Nombre en AWS: Igp_MysteryGuest (DDB_MISTERY_GUEST si difiere). */
  mysteryGuest: process.env.DDB_MISTERY_GUEST || 'Igp_MysteryGuest',
  /** Empleados sincronizados desde Factorial HR. PK = EMPLOYEE#<id>, SK = METADATA. */
  empleados: process.env.DDB_EMPLEADOS || 'Igp_Empleados',
  /** Propuestas del módulo Marketing. PK = id_propuesta. GSIs: Local-Estado-index, Local-Fecha-index, Empresa-Estado-index. */
  marketing: process.env.DDB_MARKETING || 'Igp_Marketing',
  /** Campañas de activación de marcas (ficha maestra). PK = id_activacion. */
  activaciones: process.env.DDB_ACTIVACIONES || 'Igp_Activaciones',
  /** Sesiones programadas de activaciones. PK = id_sesion. GSIs: local-fecha-index, activacion-index. */
  activacionSesiones: process.env.DDB_ACTIVACION_SESIONES || 'Igp_ActivacionSesiones',
  /**
   * Ventas agregadas por producto/día/usuario (sync Ágora).
   * PK = LOCAL#<localId>, SK = DIA#<YYYY-MM-DD>#PROD#<productId>#USER#<agoraUserId>.
   * GSI: ProductId-Fecha-index.
   */
  ventasProducto: process.env.DDB_VENTAS_PRODUCTO_TABLE || 'Igp_VentasProducto',
  /** Campañas de incentivo por producto. PK = campanaId (UUID). */
  campanas: process.env.DDB_CAMPANAS_TABLE || 'Igp_Campanas',
  /**
   * Snapshot mensual Bonus RRHH (desviación + incentivos + fondo).
   * PK = MES#YYYY-MM, SK = META | LOCAL#<id_Locales>.
   */
  bonusMensual: process.env.DDB_BONUS_MENSUAL_TABLE || 'Igp_BonusMensual',
  /** Remesas de pago a proveedores. PK = remesaId (UUID). */
  remesas: process.env.DDB_REMESAS_TABLE || 'Igp_Remesas',
  /** Movimientos cashflow (efectivo fuera TPV). PK LOCAL#id, SK FECHA#date#uuid. */
  cashflow: process.env.DDB_CASHFLOW_TABLE || 'Igp_Cashflow',
  /**
   * Informes generados por el framework de IA. PK = "FUENTE#<clave>",
   * SK = "TS#<ISO>#<informeId>" (historial) o "CACHE#<firma>" (puntero de cache).
   */
  informesIa: process.env.DDB_INFORMES_IA_TABLE || 'Igp_InformesIa',
  /**
   * Plantillas de redacción editables por fuente. PK = "FUENTE#<clave>",
   * SK = "PROMPT#<promptId>".
   */
  iaPrompts: process.env.DDB_IA_PROMPTS_TABLE || 'Igp_IaPrompts',
  /** Limpieza: catálogo de tipos (cómo se limpia). PK = "TIPO", SK = id_tipo. */
  limpiezaTipos: process.env.DDB_LIMPIEZA_TIPOS_TABLE || 'Igp_LimpiezaTipos',
  /**
   * Limpieza: objetos físicos por local (p. ej. las 5 neveras de un local).
   * PK = LOCAL#<localId>, SK = OBJETO#<uuid>. GSI: Tipo-index (tipo_objeto_id).
   */
  limpiezaObjetos: process.env.DDB_LIMPIEZA_OBJETOS_TABLE || 'Igp_LimpiezaObjetos',
  /**
   * Limpieza: reglas de frecuencia y plantillas. PK = LOCAL#<localId>,
   * SK = REGLA#<uuid> | PLANTILLA#<uuid>. GSI: Tipo-Local-index (tipo → local_id).
   */
  limpiezaProgramacion: process.env.DDB_LIMPIEZA_PROGRAMACION_TABLE || 'Igp_LimpiezaProgramacion',
  /**
   * Limpieza: registros por fecha/local. PK = LOCAL#<localId>,
   * SK = FECHA#<YYYY-MM-DD>#<tipo_objeto_id>. GSI: Fecha-Local-index (fecha_programada → local_id).
   */
  limpiezaRegistros: process.env.DDB_LIMPIEZA_REGISTROS_TABLE || 'Igp_LimpiezaRegistros',
  /**
   * Limpieza: incidencias detectadas al limpiar. PK = LOCAL#<localId>,
   * SK = INC#<ISO>#<uuid>. GSI: Registro-index (registro_id).
   */
  limpiezaIncidencias: process.env.DDB_LIMPIEZA_INCIDENCIAS_TABLE || 'Igp_LimpiezaIncidencias',
  /**
   * Venta mayorista: negociaciones.
   * PK = negociacionId (UUID), SK = META | LINEA#<uuid>.
   */
  negociaciones: process.env.DDB_NEGOCIACIONES_TABLE || 'Igp_Negociaciones',
  /**
   * Líneas de refacturación entre sociedades.
   * PK = SOCIEDAD#<empresa_destino_id>, SK = LINEA#<creado_en_iso>#<uuid>.
   * Sin GSI: listado global = Scan filtrado (volumen bajo).
   */
  refacturaciones: process.env.DDB_REFACTURACIONES || 'Igp_Refacturaciones',
  /**
   * Entradas (Coupons Ágora): config por local.
   * PK = LOCAL#<localId>, SK = CONFIG.
   */
  entradasAgoraConfig: process.env.DDB_ENTRADAS_AGORA_CONFIG_TABLE || 'Igp_EntradasAgoraConfig',
  /**
   * Entradas: tipos/plantillas por local.
   * PK = LOCAL#<localId>, SK = TIPO#<tipoId>.
   */
  entradasTipos: process.env.DDB_ENTRADAS_TIPOS_TABLE || 'Igp_EntradasTipos',
  /**
   * Entradas emitidas.
   * PK = LOCAL#<localId>, SK = ENT#<creadoEnISO>#<entradaId>.
   * GSI: Code-index (code + localId), Sync-index (agoraSyncStatus + creadoEn) si existe.
   */
  entradas: process.env.DDB_ENTRADAS_TABLE || 'Igp_Entradas',
  /**
   * Eventos de auditoría de una entrada.
   * PK = ENT#<entradaId>, SK = EVT#<ISO>#<uuid>.
   */
  entradasEventos: process.env.DDB_ENTRADAS_EVENTOS_TABLE || 'Igp_EntradasEventos',
  /**
   * MIA — config + snapshot de stock por almacén/producto.
   * PK = WAREHOUSE#<id>, SK = PRODUCT#<id>. GSI: ProductId-index.
   */
  miaConfigProducto: process.env.DDB_MIA_CONFIG_PRODUCTO_TABLE || 'Igp_MiaConfigProducto',
  /**
   * MIA — calendario informativo de días de pedir.
   * PK = LOCAL#<id>, SK = PROVEEDOR#<id>.
   */
  miaCalendarioPedidos: process.env.DDB_MIA_CALENDARIO_PEDIDOS_TABLE || 'Igp_MiaCalendarioPedidos',
  /**
   * MIA — cabecera de informes de aprovisionamiento.
   * PK = INFORME#<uuid>, SK = META. GSI: WarehouseId-CreadoEn-index.
   */
  miaInformes: process.env.DDB_MIA_INFORMES_TABLE || 'Igp_MiaInformes',
  /**
   * MIA — líneas de informe.
   * PK = INFORME#<uuid>, SK = LINE#<supplierId>#<productId>.
   */
  miaInformeLineas: process.env.DDB_MIA_INFORME_LINEAS_TABLE || 'Igp_MiaInformeLineas',
  /**
   * Inventarios — plantillas, cabeceras y líneas en una sola tabla.
   * PK = PLANTILLA#<id> | INV#<id>
   * SK = META | FAMILIA#<id> | PRODUCTO#<id> | LINE#<productId>
   * GSI WarehouseId-Clave-index (solo los META):
   *   HASH WarehouseId, RANGE Clave = PLANTILLA#<id> | INV#<fecha>#<id>
   */
  inventarios: process.env.DDB_INVENTARIOS_TABLE || 'Igp_Inventarios',
  /**
   * MIA — meta de sincronizaciones (Stocks, etc.).
   * PK = GLOBAL, SK = STOCKS | STOCKS#<warehouseId> | …
   */
  miaSyncMeta: process.env.DDB_MIA_SYNC_META_TABLE || 'Igp_MiaSyncMeta',
  /**
   * Claves de API para integraciones externas (solo lectura).
   * PK = id_clave. GSI GsiKeyHash (HASH = key_hash).
   */
  integracionesApi: process.env.DDB_INTEGRACIONES_API || 'Igp_IntegracionesApi',
  /**
   * Cuentas bancarias de las empresas (N cuentas por empresa).
   * PK = ACCOUNT#<iban>, SK = META.
   * GSI EmpresaId-Iban-index: HASH empresaId, RANGE iban (proyección ALL).
   */
  bankAccounts: process.env.DDB_BANK_ACCOUNTS_TABLE || 'Igp_BankAccounts',
  /**
   * Movimientos bancarios importados de extractos (Norma 43 y, más adelante,
   * Excel/CSV de banco).
   * PK = ACCOUNT#<iban>, SK = TXN#<fechaOperacion>#<movementHash>.
   * GSI EmpresaId-FechaOperacion-index: HASH empresaId, RANGE fechaOperacion (ALL).
   * GSI Estado-FechaOperacion-index: HASH estadoConciliacion, RANGE fechaOperacion (ALL).
   */
  bankMovements: process.env.DDB_BANK_MOVEMENTS_TABLE || 'Igp_BankMovements',
  /**
   * Cargas de extractos bancarios: un ítem por fichero importado, con el
   * resumen de la ingesta. PK = hashFichero.
   * Sin GSI: listado de cargas = Scan filtrado (volumen bajo).
   */
  bankFiles: process.env.DDB_BANK_FILES_TABLE || 'Igp_BankFiles',
  /**
   * Escandallos IGP (receta de plato de venta).
   * PK = PRODUCT#<idVenta>, SK = META | ING#<idIngrediente>.
   * GSI GsiIngrediente: HASH ingredienteId, RANGE PK.
   */
  escandallos: process.env.DDB_ESCANDALLOS_TABLE || 'Igp_Escandallos',
  /**
   * Módulo de dirección — proyectos y sus filas hijas.
   * PK = PROY#<id> | PLANTILLA#<id>, SK = META | MIEMBRO#<id> | COMPRA#<id> | VINC#<tipo>#<id>.
   * GSIs: Estado-index, Departamento-index, Miembro-index, Vinculo-index, Listado-index.
   * Ver docs/tasks/02-modelo-datos.md.
   */
  proyectos: process.env.DDB_PROYECTOS || 'Igp_Proyectos',
  /**
   * Módulo de dirección — tareas.
   * PK = TAREA#<id>, SK = META | ENLACE#<id> | ADJUNTO#<id> | COMENT#<iso>#<uuid> | VINC#<tipo>#<id>.
   * GSIs: Responsable-Vencimiento-index (solo abiertas), Proyecto-index, Padre-index,
   * Reunion-index, Vinculo-index.
   */
  tareas: process.env.DDB_TAREAS || 'Igp_Tareas',
  /**
   * Módulo de dirección — reuniones.
   * PK = REU#<id>, SK = META | ASIST#<id> | PUNTO#<nnn> | ACUERDO#<id> | PROPUESTA#<id> | VINC#<tipo>#<id>.
   * GSIs: Listado-index, Pipeline-index (disperso), Propuesta-Estado-index (disperso),
   * Proyecto-index, Serie-index. Ver docs/tasks/02-modelo-datos.md.
   */
  reuniones: process.env.DDB_REUNIONES || 'Igp_Reuniones',
  /**
   * Módulo de dirección — registro de actividad append-only, transversal a
   * proyectos, tareas, líneas de compra y reuniones.
   * PK = <TIPO>#<id>, SK = ACT#<iso>#<uuid>.
   */
  actividad: process.env.DDB_ACTIVIDAD || 'Igp_Actividad',
  /**
   * Módulo de dirección — avisos por usuario (Fase 3).
   * PK = USER#<id_usuario>, SK = NOTIF#<iso>#<uuid>.
   * GSI NoLeidas-index (disperso KEYS_ONLY): HASH usuario_no_leida, RANGE creado_en.
   */
  notificaciones: process.env.DDB_NOTIFICACIONES || 'Igp_Notificaciones',
  /**
   * Activos — catálogo (categorías CAT# y modelos MOD#).
   * PK / SK. GSI: Listado-index, Categoria-index, Marca-index.
   */
  activosCatalogo: process.env.DDB_ACTIVOS_CATALOGO || 'Igp_ActivosCatalogo',
  /**
   * Activos — unidad o lote. PK = asset_id (sin SK).
   * GSI: CentroEstado-index, Modelo-index, Etiqueta-index, Serie-index,
   * PendienteVerificacion-index, Listado-index.
   */
  activos: process.env.DDB_ACTIVOS || 'Igp_Activos',
  /**
   * Activos — eventos append-only. PK ASSET#<id>, SK EVT#<iso>#<uuid>.
   */
  activosEventos: process.env.DDB_ACTIVOS_EVENTOS || 'Igp_ActivosEventos',
  /**
   * Activos — correlativos de etiqueta por categoría. PK CAT#<id>, SK CONTADOR.
   */
  activosContadores: process.env.DDB_ACTIVOS_CONTADORES || 'Igp_ActivosContadores',
  /**
   * Venta por hora de días cerrados (facturas de Ágora agregadas).
   * PK = workplaceId (agoraCode), SK = businessDay (YYYY-MM-DD). Sin GSI.
   */
  ventasHora: process.env.DDB_VENTAS_HORA_TABLE || 'Igp_VentasHora',
  /**
   * Escenarios guardados de Previsión de ventas por franjas.
   * PK = USER#<id_usuario> | GLOBAL, SK = ESC#<uuid>. Sin GSI.
   */
  previsionEscenarios: process.env.DDB_PREVISION_ESCENARIOS_TABLE || 'Igp_PrevisionEscenarios',
  /**
   * Albaranes de proveedor — bandeja antes de Ágora.
   * PK = LOTE#<id> | ALB#<id>, SK = META | LINEA#<nnn> | INC#<nnn> | PRECIO#<productId>.
   * GSIs: WarehouseId-CreadoEn-index (gsi_almacen, gsi_creado_en; solo albarán META),
   * DocProveedor-index (gsi_doc_proveedor), Proveedor-Fecha-index (gsi_proveedor, gsi_fecha; INC#/PRECIO#).
   */
  albaranesProveedor: process.env.DDB_ALBARANES_PROVEEDOR || 'Igp_AlbaranesProveedor',
  /**
   * Albaranes de proveedor — copia de solo lectura de los pedidos de Ágora.
   * PK = PO#<Serie>#<Number>, SK = META | LINEA#<nnn>.
   * GSI Proveedor-Fecha-index (gsi_proveedor, gsi_fecha; solo META).
   */
  pedidosProveedorAgora: process.env.DDB_PEDIDOS_PROVEEDOR_AGORA || 'Igp_PedidosProveedorAgora',
  /**
   * Albaranes de proveedor — equivalencias descripción → producto/unidad de Ágora.
   * PK = SUPPLIER#<id>, SK = DESC#<descripción normalizada>. Sin GSI.
   */
  equivalenciasProveedor: process.env.DDB_EQUIVALENCIAS_PROVEEDOR || 'Igp_EquivalenciasProveedor',
};

/**
 * Clave DynamoDB para la tabla principal de facturas cuando solo conoces el id (UUID).
 * Usa DescribeTable: la partición puede ser `id_entrada`, `id_factura`, etc.
 */
export async function keyForFacturaPrincipalId(id) {
  const tableName = tables.facturas;
  const schema = await getTableKeySchema(tableName);
  if (schema.rangeKey) {
    throw new Error(`La tabla ${tableName} tiene clave compuesta; no se puede usar solo el id de factura`);
  }
  return { [schema.hashKey]: String(id) };
}

/**
 * Clave para Get/Update/Delete cuando ya tienes el ítem (p. ej. resultado de Scan).
 */
export async function keyForFacturaItem(item) {
  const tableName = tables.facturas;
  const schema = await getTableKeySchema(tableName);
  const Key = buildDynamoKeyFromItem(item, schema);
  if (!Key) {
    throw new Error(
      `El ítem de factura no incluye los atributos de clave (${schema.hashKey}${schema.rangeKey ? `, ${schema.rangeKey}` : ''})`,
    );
  }
  return Key;
}

/** Caché de esquema de clave por nombre de tabla (DescribeTable). */
const tableKeySchemaCache = new Map();

/**
 * Devuelve los nombres de atributo que forman la clave primaria en DynamoDB.
 * @returns {{ hashKey: string, rangeKey?: string }}
 */
export async function getTableKeySchema(tableName) {
  if (tableKeySchemaCache.has(tableName)) {
    return tableKeySchemaCache.get(tableName);
  }
  const out = await client.send(new DescribeTableCommand({ TableName: tableName }));
  const ks = out.Table?.KeySchema || [];
  const hashKey = ks.find((k) => k.KeyType === 'HASH')?.AttributeName;
  const rangeKey = ks.find((k) => k.KeyType === 'RANGE')?.AttributeName;
  if (!hashKey) {
    throw new Error(`DescribeTable: la tabla ${tableName} no tiene clave HASH`);
  }
  const schema = { hashKey, ...(rangeKey ? { rangeKey } : {}) };
  tableKeySchemaCache.set(tableName, schema);
  return schema;
}

function firstDefined(item, names) {
  for (const n of names) {
    if (n && item[n] !== undefined && item[n] !== null && item[n] !== '') {
      return item[n];
    }
  }
  return undefined;
}

function resolveRangeValue(item, rangeKey) {
  let v = item[rangeKey];
  if (v !== undefined && v !== null && v !== '') return v;
  if (rangeKey === 'timestamp_accion') {
    return firstDefined(item, ['timestamp_accion', 'creado_en']);
  }
  if (rangeKey === 'id_pago') return item.id_pago;
  if (rangeKey === 'id_linea') return item.id_linea;
  if (rangeKey === 'id_entrada') {
    return firstDefined(item, ['id_entrada', 'timestamp_accion']);
  }
  return undefined;
}

/**
 * Construye el objeto `Key` para GetItem/DeleteItem a partir de un ítem devuelto por Scan/Query.
 * Usa alias entre id_entrada / id_factura en la partición (mismo UUID en facturas).
 */
export function buildDynamoKeyFromItem(item, schema) {
  if (!item || !schema?.hashKey) return null;
  const hashVal = firstDefined(item, [schema.hashKey, 'id_entrada', 'id_factura', 'PK']);
  if (hashVal === undefined) return null;
  const key = { [schema.hashKey]: hashVal };
  if (schema.rangeKey) {
    const rangeVal = resolveRangeValue(item, schema.rangeKey);
    if (rangeVal === undefined || rangeVal === null || rangeVal === '') return null;
    key[schema.rangeKey] = rangeVal;
  }
  return key;
}

function isSchemaKeyError(e) {
  return (
    e?.name === 'ValidationException' ||
    /schema|key element|does not match/i.test(String(e?.message || ''))
  );
}

/**
 * Intentos de clave sin DescribeTable (datos legacy o permisos limitados).
 */
async function deleteItemLegacy(tableName, item) {
  const fid = item.id_factura || item.id_entrada;
  const candidates = [];

  if (tableName === tables.facturasPagos) {
    if (fid && item.id_pago) candidates.push({ id_factura: fid, id_pago: item.id_pago });
    if (item.id_entrada) candidates.push({ id_entrada: item.id_entrada });
    if (fid && item.id_pago) candidates.push({ id_entrada: `${fid}#${item.id_pago}` });
  } else if (tableName === tables.facturasLineas) {
    if (fid && item.id_linea) candidates.push({ id_factura: fid, id_linea: item.id_linea });
    if (item.id_entrada) candidates.push({ id_entrada: item.id_entrada });
    if (fid && item.id_linea) candidates.push({ id_entrada: `${fid}#${item.id_linea}` });
  } else if (tableName === tables.facturasAuditoria) {
    if (fid && item.id_entrada) candidates.push({ id_factura: fid, id_entrada: item.id_entrada });
    if (fid && item.timestamp_accion) candidates.push({ id_factura: fid, timestamp_accion: item.timestamp_accion });
    if (item.id_entrada) candidates.push({ id_entrada: item.id_entrada });
    if (item.id_entrada && item.timestamp_accion) {
      candidates.push({ id_entrada: item.id_entrada, timestamp_accion: item.timestamp_accion });
    }
  } else if (tableName === tables.facturas) {
    if (item.id_entrada) candidates.push({ id_entrada: item.id_entrada });
    if (item.id_factura) candidates.push({ id_factura: item.id_factura });
  }

  const uniq = [];
  const seen = new Set();
  for (const k of candidates) {
    const s = JSON.stringify(k);
    if (seen.has(s)) continue;
    seen.add(s);
    uniq.push(k);
  }

  let lastErr;
  for (const Key of uniq) {
    try {
      await docClient.send(new DeleteCommand({ TableName: tableName, Key }));
      return;
    } catch (e) {
      lastErr = e;
      if (!isSchemaKeyError(e)) throw e;
    }
  }
  if (lastErr) throw lastErr;
  throw new Error(`deleteItemLegacy: sin candidatos de clave para ${tableName}`);
}

/**
 * DeleteItem: DescribeTable + clave desde ítem; si DescribeTable o Delete fallan por clave, reintento legacy.
 */
export async function deleteItemBySchema(tableName, item) {
  let schema;
  try {
    schema = await getTableKeySchema(tableName);
  } catch (e) {
    console.warn('[deleteItemBySchema] DescribeTable falló, usando claves legacy:', tableName, e?.message);
    return deleteItemLegacy(tableName, item);
  }

  const Key = buildDynamoKeyFromItem(item, schema);
  if (!Key) {
    console.warn('[deleteItemBySchema] ítem sin atributos de clave reconocibles, legacy:', tableName);
    return deleteItemLegacy(tableName, item);
  }

  try {
    await docClient.send(new DeleteCommand({ TableName: tableName, Key }));
  } catch (e) {
    if (isSchemaKeyError(e)) {
      console.warn('[deleteItemBySchema] Delete falló (clave), legacy:', tableName, e?.message);
      return deleteItemLegacy(tableName, item);
    }
    throw e;
  }
}
