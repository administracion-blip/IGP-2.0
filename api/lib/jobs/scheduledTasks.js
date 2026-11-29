import { QueryCommand, GetCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { docClient, tables } from '../db.js';
import { internalSyncFetchHeaders } from '../internalSync.js';
import { logger } from '../logger.js';
import { INFORME_AJUSTE_PK, INFORME_AJUSTE_SK } from '../informes/informeDiario.js';
import { crearTrabajoFacturacionPeriodica } from './facturacionPeriodicaJob.js';
import {
  hayGeneracionEnCurso as hayGeneracionMantenimientoEnCurso,
  leerAjustesFacturacion as leerAjustesFacturacionMantenimiento,
  marcarIntentoGeneracion as marcarIntentoGeneracionMantenimiento,
} from '../facturacion/facturarMantenimiento.js';
import {
  hayGeneracionEnCurso as hayGeneracionVentasInternasEnCurso,
  leerAjustesFacturacion as leerAjustesFacturacionVentasInternas,
  marcarIntentoGeneracion as marcarIntentoGeneracionVentasInternas,
} from '../facturacion/facturarVentasInternas.js';
import {
  hayGeneracionEnCurso as hayGeneracionRappelEnCurso,
  leerAjustesRappel,
  marcarIntentoGeneracion as marcarIntentoGeneracionRappel,
} from '../facturacion/facturarRappel.js';
import {
  enviarAvisosVencimiento,
  esHoraDeAvisar,
  leerAjustesAvisos,
} from '../tasks/avisos.js';
import { leerAjustesPipeline } from '../tasks/reuniones/pipelineTick.js';
import { arrastrarTareasVencidas } from '../tasks/arrastreVencimiento.js';
import { fechaHoyMadrid } from '../tasks/tareas.js';
import { traerCambiosDesdeCalendar } from '../tasks/syncCalendarEntrante.js';
import { jornadaNegocioHoyIso } from '../usuarioLocales.js';
import { sumarDias } from '../prevision/franjas.js';

const tableAjustesName = tables.ajustes;

export const SYNC_CLOSEOUTS_INTERVAL_MS = parseInt(process.env.SYNC_CLOSEOUTS_INTERVAL_MS || '120000', 10) || 120000;
export const SYNC_CLOSEOUTS_RECENT_DAYS = parseInt(process.env.SYNC_CLOSEOUTS_RECENT_DAYS || '7', 10) || 7;
export const SYNC_CLOSEOUTS_ENABLED = process.env.SYNC_CLOSEOUTS_ENABLED === 'true';

export async function runCloseoutsSync(port) {
  if (!SYNC_CLOSEOUTS_ENABLED) return;
  const today = new Date().toISOString().slice(0, 10);
  const dateFrom = new Date(Date.now() - SYNC_CLOSEOUTS_RECENT_DAYS * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    const res = await fetch(`${baseUrl}/api/agora/closeouts/full-sync`, {
      method: 'POST',
      headers: internalSyncFetchHeaders(),
      body: JSON.stringify({ dateFrom, dateTo: today, deleteOutOfRange: false }),
    });
    const data = await res.json();
    if (res.ok) {
      logger.info(
        { dateFrom, dateTo: today, upserted: data.totalUpserted ?? 0 },
        `[closeouts/sync] OK: ${dateFrom} → ${today} | upserted: ${data.totalUpserted ?? 0}`,
      );
    } else {
      logger.error(
        { status: res.status, error: data.error || res.statusText },
        '[closeouts/sync] Error',
      );
    }
  } catch (err) {
    logger.error({ err }, '[closeouts/sync]');
  }
}

export const SYNC_SCHEDULER_INTERVAL_MS = 60 * 1000;

const SYNC_ENDPOINTS = {
  agora_productos: { path: '/api/agora/products/sync', body: { force: true } },
  agora_usuarios: { path: '/api/agora/users/sync', body: { force: true } },
  compras_proveedor: { path: '/api/agora/purchases/sync', body: {} },
  closeouts: { path: '/api/agora/closeouts/sync', body: {} },
  ventas_producto: { path: '/api/agora/sales-lines/sync', body: {} },
  almacenes: { path: '/api/agora/warehouses/sync', body: {} },
  formas_pago: { path: '/api/agora/payment-methods/sync', body: {} },
  mia_stocks: { path: '/api/mia/stocks/sync', body: { force: true } },
  pedidos_proveedor: { path: '/api/albaranes-proveedor/pedidos/sync', body: {} },
  // Recalcula los 3 últimos días cerrados de todos los locales. Solo corre si se
  // activa en Ajustes (Igp_Ajustes PK 'sincronizaciones', SK 'ventas_hora').
  ventas_hora: {
    path: '/api/prevision-franjas/ventas-hora/sync',
    body: () => {
      const hoy = jornadaNegocioHoyIso();
      return { fechaDesde: sumarDias(hoy, -3), fechaHasta: sumarDias(hoy, -1), force: true };
    },
  },
};

const DAY_MAP = { 0: 'sun', 1: 'mon', 2: 'tue', 3: 'wed', 4: 'thu', 5: 'fri', 6: 'sat' };
const syncLastRun = {};

export async function checkAutoSyncs(port) {
  try {
    const Items = [];
    let lastKey = null;
    do {
      const r = await docClient.send(new QueryCommand({
        TableName: tableAjustesName,
        KeyConditionExpression: 'PK = :pk',
        ExpressionAttributeValues: { ':pk': 'sincronizaciones' },
        ...(lastKey && { ExclusiveStartKey: lastKey }),
      }));
      // Solo el booleano true, como haría el filtro `Enabled = true` de DynamoDB.
      Items.push(...(r.Items || []).filter((item) => item.Enabled === true));
      lastKey = r.LastEvaluatedKey || null;
    } while (lastKey);

    const now = new Date();
    const dayKey = DAY_MAP[now.getDay()];
    const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

    for (const item of Items) {
      const sk = item.SK;
      const ep = SYNC_ENDPOINTS[sk];
      if (!ep) continue;
      if (!Array.isArray(item.Days) || !item.Days.includes(dayKey)) continue;
      if (!Array.isArray(item.Times) || !item.Times.includes(hhmm)) continue;

      const runKey = `${sk}_${hhmm}`;
      const today = now.toISOString().slice(0, 10);
      if (syncLastRun[runKey] === today) continue;

      syncLastRun[runKey] = today;
      logger.info({ sk, hhmm }, `[auto-sync] Ejecutando ${sk} (${hhmm})`);

      try {
        const r = await fetch(`http://127.0.0.1:${port}${ep.path}`, {
          method: 'POST',
          headers: internalSyncFetchHeaders(),
          body: JSON.stringify(typeof ep.body === 'function' ? ep.body() : ep.body),
        });
        const d = await r.json();

        const resultado = d.ok ? 'OK' : (d.error || 'Error');
        await docClient.send(new UpdateCommand({
          TableName: tableAjustesName,
          Key: { PK: 'sincronizaciones', SK: sk },
          UpdateExpression: 'SET UltimaSync = :u, Estado = :e, Resultado = :r, updatedAt = :t',
          ExpressionAttributeValues: {
            ':u': now.toISOString(),
            ':e': d.ok ? 'ok' : 'error',
            ':r': resultado,
            ':t': new Date().toISOString(),
          },
        }));
        logger.info({ sk, resultado }, `[auto-sync] ${sk} → ${resultado}`);
      } catch (err) {
        logger.error({ err, sk }, `[auto-sync] ${sk} error`);
      }
    }
  } catch (err) {
    logger.error({ err }, '[auto-sync] scheduler error');
  }
}

const informeLastRun = {};

/**
 * Job del informe diario: revisa la config en Igp_Ajustes (PK='informes',
 * SK='informe_diario'); si está habilitada y coincide día/hora, dispara el envío
 * llamando al endpoint interno (mismo que usa el botón "Forzar envío").
 */
export async function checkInformeDiario(port) {
  try {
    const r = await docClient.send(new GetCommand({
      TableName: tableAjustesName,
      Key: { PK: INFORME_AJUSTE_PK, SK: INFORME_AJUSTE_SK },
    }));
    const item = r?.Item;
    if (!item || item.Enabled !== true) return;
    if (!Array.isArray(item.Days) || !Array.isArray(item.Times)) return;

    const now = new Date();
    const dayKey = DAY_MAP[now.getDay()];
    const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    if (!item.Days.includes(dayKey) || !item.Times.includes(hhmm)) return;

    const today = now.toISOString().slice(0, 10);
    const runKey = `informe_${hhmm}`;
    if (informeLastRun[runKey] === today) return;
    informeLastRun[runKey] = today;

    logger.info({ hhmm }, `[informe-diario] Ejecutando envío (${hhmm})`);
    const res = await fetch(`http://127.0.0.1:${port}/api/informes/diario/enviar`, {
      method: 'POST',
      headers: internalSyncFetchHeaders(),
      body: JSON.stringify({}),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      logger.info({ enviados: data.enviados ?? 0, total: data.total ?? 0 }, `[informe-diario] OK: ${data.enviados ?? 0}/${data.total ?? 0}`);
    } else {
      logger.error({ status: res.status, error: data.error }, '[informe-diario] Error en envío');
    }
  } catch (err) {
    logger.error({ err }, '[informe-diario] scheduler error');
  }
}

export const VENCIMIENTOS_INTERVAL_MS = 60 * 60 * 1000;

/** Sync nocturno de ventas por producto (día anterior). */
export const SYNC_SALES_LINES_ENABLED = process.env.SYNC_SALES_LINES_ENABLED !== 'false';

export async function runSalesLinesSync(port) {
  if (!SYNC_SALES_LINES_ENABLED) return;
  const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    const res = await fetch(`${baseUrl}/api/agora/sales-lines/sync`, {
      method: 'POST',
      headers: internalSyncFetchHeaders(),
      body: JSON.stringify({ businessDay: yesterday, force: true }),
    });
    const data = await res.json();
    if (res.ok) {
      logger.info(
        { businessDay: yesterday, items: data.items ?? 0, locales: data.locales ?? 0 },
        `[sales-lines/sync] OK: ${yesterday} | items: ${data.items ?? 0}`,
      );
    } else {
      logger.error(
        { status: res.status, error: data.error || res.statusText },
        '[sales-lines/sync] Error',
      );
    }
  } catch (err) {
    logger.error({ err }, '[sales-lines/sync]');
  }
}

/**
 * Resync semanal de ventas por producto.
 * Se ejecuta en la madrugada del lunes y recopia la semana anterior completa
 * (lunes anterior → domingo) desde Ágora vía full-sync (idempotente: borra y
 * reescribe cada día, sin duplicar). Sirve de red de seguridad frente a fallos
 * puntuales del sync nocturno y anulaciones tardías.
 */
export const SYNC_SALES_LINES_WEEKLY_ENABLED =
  process.env.SYNC_SALES_LINES_WEEKLY_ENABLED !== 'false';
export const SYNC_SALES_LINES_WEEKLY_HOUR =
  parseInt(process.env.SYNC_SALES_LINES_WEEKLY_HOUR || '5', 10) || 5;

let weeklyResyncLastRun = null;

export async function checkWeeklySalesLinesResync(port) {
  if (!SYNC_SALES_LINES_WEEKLY_ENABLED) return;

  const now = new Date();
  // 1 = lunes (madrugada de domingo a lunes)
  if (now.getDay() !== 1) return;
  if (now.getHours() !== SYNC_SALES_LINES_WEEKLY_HOUR) return;

  const today = now.toISOString().slice(0, 10);
  if (weeklyResyncLastRun === today) return;
  weeklyResyncLastRun = today;

  // Semana anterior completa: lunes anterior (hoy - 7 días) → ayer (domingo).
  const fechaInicio = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
  const fechaFin = new Date(Date.now() - 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);

  const baseUrl = `http://127.0.0.1:${port}`;
  logger.info(
    { fechaInicio, fechaFin },
    `[sales-lines/weekly-resync] Iniciando resync semanal ${fechaInicio} → ${fechaFin}`,
  );
  try {
    const res = await fetch(`${baseUrl}/api/agora/sales-lines/full-sync`, {
      method: 'POST',
      headers: internalSyncFetchHeaders(),
      body: JSON.stringify({ fechaInicio, fechaFin }),
    });
    const data = await res.json();
    if (res.ok) {
      logger.info(
        {
          fechaInicio,
          fechaFin,
          daysProcessed: data.daysProcessed ?? 0,
          totalItems: data.totalItems ?? 0,
          errors: data.errors?.length ?? 0,
        },
        `[sales-lines/weekly-resync] OK: ${fechaInicio} → ${fechaFin} | items: ${data.totalItems ?? 0}`,
      );
    } else {
      logger.error(
        { status: res.status, error: data.error || res.statusText },
        '[sales-lines/weekly-resync] Error',
      );
    }
  } catch (err) {
    logger.error({ err }, '[sales-lines/weekly-resync]');
  }
}

/**
 * Facturación mensual de reparaciones de mantenimiento.
 *
 * La mecánica (recuperación de meses perdidos, espera tras un fallo, protección
 * frente a tandas solapadas) vive en `facturacionPeriodicaJob.js` y la comparte
 * con la facturación de ventas internas; aquí solo va la configuración de este
 * dominio.
 */
export const checkFacturacionMantenimiento = crearTrabajoFacturacionPeriodica({
  etiqueta: 'facturacion-mantenimiento',
  ruta: '/api/mantenimiento/facturacion/generar',
  leerAjustes: leerAjustesFacturacionMantenimiento,
  marcarIntentoGeneracion: marcarIntentoGeneracionMantenimiento,
  hayGeneracionEnCurso: hayGeneracionMantenimientoEnCurso,
  mensajeSinSecreto:
    'La generación automática está activada pero el servidor no tiene configurado INTERNAL_SYNC_SECRET, así que la llamada interna no puede autenticarse. Configúralo y reinicia la API.',
  datosLogOk: (data) => ({ partes: data.total_partes ?? 0 }),
});

/**
 * Facturación mensual de las ventas internas del grupo: los pedidos servidos
 * desde un almacén a los locales, facturados entre la sociedad que sirve y la
 * que recibe. Mismo mecanismo que el de mantenimiento, con su propia
 * configuración (`Igp_Ajustes`, PK 'compras' / SK 'facturacion'), su propio
 * cerrojo y su propio endpoint.
 */
export const checkFacturacionVentasInternas = crearTrabajoFacturacionPeriodica({
  etiqueta: 'facturacion-ventas-internas',
  ruta: '/api/compras/facturacion/generar',
  leerAjustes: leerAjustesFacturacionVentasInternas,
  marcarIntentoGeneracion: marcarIntentoGeneracionVentasInternas,
  hayGeneracionEnCurso: hayGeneracionVentasInternasEnCurso,
  mensajeSinSecreto:
    'La generación automática está activada pero el servidor no tiene configurado INTERNAL_SYNC_SECRET, así que la llamada interna no puede autenticarse. Configúralo y reinicia la API.',
  datosLogOk: (data) => ({ pedidos: data.total_pedidos ?? 0 }),
});

/**
 * Liquidación mensual del rappel como abono. **Pasada aparte** de la de ventas
 * internas, aunque las dos recorran los mismos pedidos y lean el mismo ítem de
 * configuración.
 *
 * Dos pasadas y no una porque las dos marcas del pedido son independientes por
 * diseño (`factura_ventas_id` y `factura_rappel_id`) y sus documentos no deben
 * compartir suerte: si el abono no se puede emitir —un IVA sin resolver en una
 * línea con rappel, un mes en que las devoluciones superan a las compras— la
 * venta de la mercancía tiene que facturarse igual, y al revés. Con una sola
 * pasada habría un único marcador de periodo y un fallo en la mitad del proceso
 * obligaría a elegir entre dar el mes por hecho (perdiendo el documento que
 * falló) o repetirlo entero. Con dos, cada uno lleva su marcador
 * (`ultimo_periodo_generado` y `ultimo_periodo_generado_rappel`), su cerrojo y su
 * estado de último intento, y el que falla se reintenta solo.
 *
 * El coste de la segunda pasada es un recorrido más de `Igp_Pedidos` al mes.
 */
export const checkFacturacionRappel = crearTrabajoFacturacionPeriodica({
  etiqueta: 'facturacion-rappel',
  ruta: '/api/compras/facturacion/rappel/generar',
  leerAjustes: leerAjustesRappel,
  marcarIntentoGeneracion: marcarIntentoGeneracionRappel,
  hayGeneracionEnCurso: hayGeneracionRappelEnCurso,
  mensajeSinSecreto:
    'La generación automática está activada pero el servidor no tiene configurado INTERNAL_SYNC_SECRET, así que la llamada interna no puede autenticarse. Configúralo y reinicia la API.',
  datosLogOk: (data) => ({ pedidos: data.total_pedidos ?? 0 }),
  nombreDocumento: 'abono',
});

/**
 * Aviso diario por email de las tareas vencidas o que vencen hoy, a cada
 * responsable (Fase 1A del módulo de dirección).
 *
 * Config en Igp_Ajustes (PK='tareas', SK='avisos_vencimiento'): `Enabled` y
 * `hora`. Nace **desactivado**.
 *
 * A diferencia del informe diario, no pasa por un endpoint interno: la lógica
 * vive en `api/lib/tasks/avisos.js` y se llama directamente, así no hay que
 * abrir superficie HTTP para algo que solo dispara el propio servidor.
 *
 * Tampoco lleva marca de última ejecución en memoria: el día se reclama con una
 * escritura condicional en DynamoDB, así que ni un reinicio ni dos instancias
 * mandan el aviso dos veces. La comprobación de aquí solo evita intentarlo cada
 * minuto una vez enviado.
 */
/**
 * Pasa a hoy las tareas abiertas con vencimiento anterior. Una vez por día de
 * Madrid; el reclamo vive en Dynamo para que dos instancias no lo hagan dos veces.
 * En memoria solo se evita repetir el intento cada minuto cuando ya se reclamó.
 */
let arrastreEnVuelo = false;
let arrastreDiaHecho = '';

export async function checkArrastreTareas() {
  const dia = fechaHoyMadrid();
  if (arrastreDiaHecho === dia || arrastreEnVuelo) return;
  arrastreEnVuelo = true;
  try {
    const r = await arrastrarTareasVencidas({ hoy: dia });
    if (r.reclamado || r.motivo === 'ya') arrastreDiaHecho = dia;
    if (r.arrastradas > 0 || r.fallidas > 0 || r.calendarioFallido > 0) {
      logger.info(
        {
          dia: r.dia,
          arrastradas: r.arrastradas,
          fallidas: r.fallidas,
          calendarioFallido: r.calendarioFallido,
        },
        `[tareas-arrastre] ${r.arrastradas} tarea(s) pasada(s) a hoy` +
          (r.fallidas > 0 ? `, ${r.fallidas} fallida(s)` : '') +
          (r.calendarioFallido > 0 ? `, ${r.calendarioFallido} sin Calendar` : ''),
      );
    }
  } catch (err) {
    logger.error({ err }, '[tareas-arrastre] scheduler error');
  } finally {
    arrastreEnVuelo = false;
  }
}

/** Cambios de Google → app. Cada 5 minutos; no importa eventos nuevos. */
const INTERVALO_CALENDAR_ENTRANTE_MS = 5 * 60 * 1000;
let calendarEntranteEnVuelo = false;
let calendarEntranteUltimo = 0;

export async function checkSyncCalendarEntrante() {
  if (calendarEntranteEnVuelo) return;
  if (Date.now() - calendarEntranteUltimo < INTERVALO_CALENDAR_ENTRANTE_MS) return;
  calendarEntranteEnVuelo = true;
  calendarEntranteUltimo = Date.now();
  try {
    const r = await traerCambiosDesdeCalendar();
    if (r.aplicadas > 0 || r.fallidas > 0) {
      logger.info(
        { aplicadas: r.aplicadas, ignoradas: r.ignoradas, fallidas: r.fallidas },
        `[calendar-entrante] ${r.aplicadas} cambio(s) copiado(s) desde Google` +
          (r.fallidas > 0 ? `, ${r.fallidas} fallido(s)` : ''),
      );
    }
  } catch (err) {
    logger.error({ err }, '[calendar-entrante] scheduler error');
  } finally {
    calendarEntranteEnVuelo = false;
  }
}

export async function checkAvisosTareas() {
  try {
    const ajustes = await leerAjustesAvisos();
    if (!esHoraDeAvisar(ajustes)) return;

    const r = await enviarAvisosVencimiento({ origen: 'programado' });
    if (r.enviados > 0 || r.fallidos > 0) {
      logger.info(
        { dia: r.dia, enviados: r.enviados, fallidos: r.fallidos, tareas: r.tareas },
        `[tareas-avisos] ${r.enviados} aviso(s) enviado(s) sobre ${r.tareas} tarea(s)` +
          (r.fallidos > 0 ? `, ${r.fallidos} fallido(s)` : ''),
      );
    }
  } catch (err) {
    logger.error({ err }, '[tareas-avisos] scheduler error');
  }
}

/**
 * Poller del pipeline de audio/transcripción de reuniones (Fase 2B).
 *
 * Cadencia ~60 s (misma que el scheduler). Config en Igp_Ajustes
 * (PK `reuniones`, SK `pipeline`, `Enabled`) o env `REUNIONES_PIPELINE_ENABLED=true`.
 * Nace desactivado. Flag en memoria + cerrojo Dynamo (`cerrojo_pipeline`).
 */
export const PIPELINE_REUNIONES_INTERVAL_MS = 60 * 1000;

let pipelineReunionesEnVuelo = false;
let pipelineSecretoAvisado = false;

export async function checkPipelineReuniones(port) {
  try {
    const ajustes = await leerAjustesPipeline();
    if (!ajustes.enabled) return;

    if (!process.env.INTERNAL_SYNC_SECRET) {
      if (!pipelineSecretoAvisado) {
        pipelineSecretoAvisado = true;
        logger.error(
          '[reuniones-pipeline] Falta INTERNAL_SYNC_SECRET: el poller no puede autenticarse. Configúralo y reinicia la API.',
        );
      }
      return;
    }

    if (pipelineReunionesEnVuelo) return;
    pipelineReunionesEnVuelo = true;
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/reuniones/pipeline/tick`, {
        method: 'POST',
        headers: internalSyncFetchHeaders(),
        body: JSON.stringify({}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        logger.error(
          { status: res.status, error: data.error || res.statusText },
          '[reuniones-pipeline] Error en tick',
        );
        return;
      }
      if ((data.procesadas ?? 0) > 0 || (data.errores?.length ?? 0) > 0) {
        logger.info(
          {
            procesadas: data.procesadas ?? 0,
            omitidas: data.omitidas ?? 0,
            errores: data.errores?.length ?? 0,
            motivo: data.motivo,
          },
          `[reuniones-pipeline] tick OK: ${data.procesadas ?? 0} procesada(s)`,
        );
      }
    } finally {
      pipelineReunionesEnVuelo = false;
    }
  } catch (err) {
    pipelineReunionesEnVuelo = false;
    logger.error({ err }, '[reuniones-pipeline] scheduler error');
  }
}

export async function checkVencimientosFacturas(port) {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/facturacion/check-vencimientos`, {
      method: 'POST',
      headers: internalSyncFetchHeaders(),
    });
    const data = await res.json();
    if (data.actualizadas > 0) {
      logger.info(
        { actualizadas: data.actualizadas },
        `[vencimientos] ${data.actualizadas} factura(s) marcada(s) como vencida(s)`,
      );
    }
  } catch (err) {
    logger.error({ err }, '[vencimientos]');
  }

  if (process.env.SMTP_USER) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/facturacion/enviar-recordatorios`, {
        method: 'POST',
        headers: internalSyncFetchHeaders(),
      });
      const data = await res.json();
      if (data.enviados > 0) {
        logger.info(
          { enviados: data.enviados },
          `[recordatorios] ${data.enviados} recordatorio(s) de cobro enviado(s)`,
        );
      }
    } catch (err) {
      logger.error({ err }, '[recordatorios]');
    }
  }
}
