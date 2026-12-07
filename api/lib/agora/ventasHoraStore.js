/**
 * Venta por hora de un local en una jornada, agregada desde las facturas de Ágora.
 *
 * - `agregarFacturasPorHora` es el criterio único (lo usan `/agora/invoices/sales-by-hour`,
 *   Informes IA y la Previsión por franjas): hora del reloj de `Date`/`DateTime`,
 *   suma de `Totals.GrossAmount`, ignora facturas sin hora o con bruto <= 0.
 * - `obtenerVentasHora` sirve días cerrados desde Igp_VentasHora (PK = workplaceId,
 *   SK = businessDay) y, si faltan, los pide a Ágora y los guarda. Hoy y futuros
 *   se devuelven vacíos sin consultar ni persistir.
 */
import { BatchGetCommand, PutCommand } from '@aws-sdk/lib-dynamodb';
import { docClient, tables } from '../db.js';
import { exportInvoices } from './client.js';
import { toNumberSafe } from './excepcionesInvoice.js';
import { jornadaNegocioHoyIso } from '../usuarioLocales.js';

const RE_FECHA = /^\d{4}-\d{2}-\d{2}$/;
const BATCH_GET_MAX = 100;
const BATCH_GET_INTENTOS = 8;

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

/** Extrae la hora (0-23) de una fecha/hora de Ágora (ISO o "YYYY-MM-DD HH:MM:SS"). */
export function horaDesdeFecha(fechaStr) {
  if (!fechaStr) return null;
  const m = String(fechaStr).match(/[T\s](\d{2}):\d{2}/);
  if (!m) return null;
  const h = parseInt(m[1], 10);
  return Number.isInteger(h) && h >= 0 && h <= 23 ? h : null;
}

/** Localiza el array de facturas dentro de la respuesta de Ágora. */
export function extraerFacturas(data) {
  if (!data) return [];
  const unwrap = (d) => d?.Data ?? d?.data ?? d?.Result ?? d?.result ?? d?.Export ?? d?.export ?? d;
  const cur = unwrap(data);
  for (const key of ['Invoices', 'invoices']) {
    const v = cur?.[key];
    if (Array.isArray(v)) return v;
    if (Array.isArray(v?.Items)) return v.Items;
    if (Array.isArray(v?.items)) return v.items;
  }
  return Array.isArray(cur) ? cur : [];
}

/**
 * Agrupa facturas por hora del reloj.
 * `porHora` solo lleva las horas con venta (claves '0'..'23'), sin redondear.
 *
 * @param {object[]} invoices
 * @param {{ toNum?: (v: unknown) => number }} [opciones] conversión del bruto
 * @returns {{ porHora: Record<string, number>, totalDia: number, nFacturas: number }}
 */
export function agregarFacturasPorHora(invoices, { toNum = toNumberSafe } = {}) {
  const porHora = {};
  let totalDia = 0;
  let nFacturas = 0;
  for (const inv of Array.isArray(invoices) ? invoices : []) {
    const hora = horaDesdeFecha(inv?.Date ?? inv?.date ?? inv?.DateTime ?? inv?.dateTime);
    const gross = toNum(
      inv?.Totals?.GrossAmount ?? inv?.totals?.grossAmount ?? inv?.GrossAmount ?? inv?.grossAmount,
    );
    if (hora == null || !(gross > 0)) continue;
    porHora[hora] = (porHora[hora] ?? 0) + gross;
    totalDia += gross;
    nFacturas += 1;
  }
  return { porHora, totalDia, nFacturas };
}

// ─── Persistencia ───

export function claveVentasHora(workplaceId, businessDay) {
  return `${workplaceId}|${businessDay}`;
}

function esTablaInexistente(err) {
  return err?.name === 'ResourceNotFoundException';
}

let tablaAusente = false;
let avisoTablaAusente = false;

function marcarTablaAusente(err) {
  tablaAusente = true;
  if (!avisoTablaAusente) {
    avisoTablaAusente = true;
    console.warn(
      `[ventas-hora] La tabla ${tables.ventasHora} no existe (${err?.message || err}). `
        + 'Se consulta Ágora en vivo sin guardar. Créala con node api/scripts/create-ventas-hora-table.js',
    );
  }
}

/** True si la tabla Igp_VentasHora no existe (detectado en esta ejecución). */
export function ventasHoraSinTabla() {
  return tablaAusente;
}

/** Solo para tests. */
export function _reiniciarEstadoVentasHora() {
  tablaAusente = false;
  avisoTablaAusente = false;
  enVuelo.clear();
}

function normalizarDato(item, origen) {
  const porHora = {};
  const bruto = item?.porHora && typeof item.porHora === 'object' ? item.porHora : {};
  for (const [h, v] of Object.entries(bruto)) {
    const n = Number(v);
    if (Number.isFinite(n) && n !== 0) porHora[String(h)] = n;
  }
  return {
    porHora,
    totalDia: Number(item?.totalDia) || 0,
    nFacturas: Number(item?.nFacturas) || 0,
    definitivo: item?.definitivo === true,
    actualizadoEn: item?.actualizadoEn ?? null,
    origen,
  };
}

/** BatchGet troceado de 100 con reintento de UnprocessedKeys. Map clave → ítem. */
async function leerDeTabla(pares) {
  const out = new Map();
  for (let i = 0; i < pares.length; i += BATCH_GET_MAX) {
    let pendientes = pares.slice(i, i + BATCH_GET_MAX).map((p) => ({ PK: p.workplaceId, SK: p.businessDay }));
    let intentos = 0;
    while (pendientes.length && intentos < BATCH_GET_INTENTOS) {
      intentos += 1;
      if (intentos > 1) await new Promise((r) => setTimeout(r, 50 * 2 ** intentos));
      const r = await docClient.send(new BatchGetCommand({
        RequestItems: { [tables.ventasHora]: { Keys: pendientes } },
      }));
      for (const it of r.Responses?.[tables.ventasHora] || []) {
        out.set(claveVentasHora(String(it.PK), String(it.SK)), it);
      }
      pendientes = r.UnprocessedKeys?.[tables.ventasHora]?.Keys || [];
    }
  }
  return out;
}

async function guardarEnTabla(workplaceId, businessDay, dato) {
  if (tablaAusente) return;
  try {
    await docClient.send(new PutCommand({
      TableName: tables.ventasHora,
      Item: {
        PK: workplaceId,
        SK: businessDay,
        porHora: dato.porHora,
        totalDia: dato.totalDia,
        nFacturas: dato.nFacturas,
        definitivo: true,
        actualizadoEn: dato.actualizadoEn,
        fuente: 'agora',
      },
    }));
  } catch (err) {
    if (esTablaInexistente(err)) {
      marcarTablaAusente(err);
      return;
    }
    console.warn('[ventas-hora] No se pudo guardar', workplaceId, businessDay, err?.message || err);
  }
}

/** Peticiones a Ágora en curso, compartidas entre llamadas concurrentes. */
const enVuelo = new Map();

function idLocalFactura(inv) {
  return String(
    inv?.Workplace?.Id ?? inv?.workplace?.id ?? inv?.WorkplaceId ?? inv?.workplaceId ?? '',
  ).trim();
}

function datoDesdeAgregado(agg) {
  const porHora = {};
  for (const [h, v] of Object.entries(agg.porHora)) porHora[h] = round2(v);
  return {
    porHora,
    totalDia: round2(agg.totalDia),
    nFacturas: agg.nFacturas,
    definitivo: true,
    actualizadoEn: new Date().toISOString(),
  };
}

/** Un intento largo: no se corta a los 2 minutos ni se relanza, para poder guardarlo al terminar. */
const TIMEOUT_AGORA_EN_CURSO_MS = 180_000;
const CORTE_PRESUPUESTO = Symbol('corte-presupuesto');

function idsDia(workplaceIds) {
  return [...new Set(workplaceIds.map((id) => String(id).trim()).filter(Boolean))].sort();
}

function claveDiaAgora(businessDay, workplaceIds) {
  return `${businessDay}|${idsDia(workplaceIds).join(',')}`;
}

/**
 * Una exportación de Ágora para todos los locales de un día. Con un solo local,
 * las facturas sin id se le atribuyen (la petición ya iba filtrada). Con varios,
 * cada factura se queda en su Workplace.Id; un local sin facturas se guarda a cero.
 */
function pedirDiaAAgora(businessDay, workplaceIds, persistir, opcionesAgora) {
  const ids = idsDia(workplaceIds);
  const clave = claveDiaAgora(businessDay, ids);
  const existente = enVuelo.get(clave);
  if (existente) return existente;
  const promesa = (async () => {
    const data = await exportInvoices(businessDay, ids, opcionesAgora);
    const facturas = extraerFacturas(data);
    const porLocal = new Map(ids.map((id) => [id, []]));
    if (ids.length === 1) {
      porLocal.set(ids[0], facturas);
    } else {
      let sinId = 0;
      for (const inv of facturas) {
        const id = idLocalFactura(inv);
        if (!id) {
          sinId += 1;
          continue;
        }
        if (porLocal.has(id)) porLocal.get(id).push(inv);
      }
      if (facturas.length > 0 && sinId === facturas.length) {
        throw new Error('Ágora no indicó el local de las facturas');
      }
    }
    const salida = new Map();
    for (const id of ids) {
      const dato = datoDesdeAgregado(agregarFacturasPorHora(porLocal.get(id)));
      if (persistir) await guardarEnTabla(id, businessDay, dato);
      salida.set(id, { ...dato, origen: 'agora' });
    }
    return salida;
  })().finally(() => {
    if (enVuelo.get(clave) === promesa) enVuelo.delete(clave);
  });
  enVuelo.set(clave, promesa);
  return promesa;
}

/**
 * Venta por hora para pares (local, jornada).
 *
 * @param {{ workplaceId: string, businessDay: string }[]} pares
 * @param {{ maxFetch?: number, concurrencia?: number, force?: boolean, hoyJornada?: string,
 *   presupuestoMs?: number }} [opciones]
 *   `force`: ignora lo guardado y vuelve a pedir a Ágora los días cerrados.
 *   `presupuestoMs`: no espera más de ese tiempo. Lo que Ágora no haya devuelto queda pendiente
 *   y, si la descarga sigue, se guarda al terminar. Un día ya en curso no se vuelve a esperar.
 * @returns {Promise<Map<string, object>>} clave `${wp}|${dia}` →
 *   `{ porHora, totalDia, nFacturas, definitivo, actualizadoEn, origen: 'tabla'|'agora' }`
 *   | `{ noCerrado: true, porHora: {}, totalDia: 0, nFacturas: 0 }` (hoy o futuro)
 *   | `{ pendiente: true }` (superó maxFetch) | `{ error: true }` (Ágora falló).
 */
export async function obtenerVentasHora(pares, opciones = {}) {
  const {
    maxFetch = 120,
    concurrencia = 4,
    force = false,
    hoyJornada = jornadaNegocioHoyIso(),
    presupuestoMs,
  } = opciones;
  const resultado = new Map();

  const unicos = new Map();
  for (const p of Array.isArray(pares) ? pares : []) {
    const workplaceId = String(p?.workplaceId ?? '').trim();
    const businessDay = String(p?.businessDay ?? '').trim();
    if (!workplaceId || !RE_FECHA.test(businessDay)) continue;
    unicos.set(claveVentasHora(workplaceId, businessDay), { workplaceId, businessDay });
  }

  const cerrados = [];
  for (const [clave, p] of unicos) {
    if (p.businessDay < hoyJornada) cerrados.push(p);
    else resultado.set(clave, { noCerrado: true, porHora: {}, totalDia: 0, nFacturas: 0 });
  }
  if (!cerrados.length) return resultado;

  let faltan = cerrados;
  if (!force && !tablaAusente) {
    try {
      const guardados = await leerDeTabla(cerrados);
      faltan = [];
      for (const p of cerrados) {
        const clave = claveVentasHora(p.workplaceId, p.businessDay);
        const item = guardados.get(clave);
        if (item) resultado.set(clave, normalizarDato(item, 'tabla'));
        else faltan.push(p);
      }
    } catch (err) {
      if (!esTablaInexistente(err)) throw err;
      marcarTablaAusente(err);
    }
  }

  const limite = Math.max(0, Number.isFinite(maxFetch) ? maxFetch : faltan.length);
  const aPedir = faltan.slice(0, limite);
  for (const p of faltan.slice(limite)) {
    resultado.set(claveVentasHora(p.workplaceId, p.businessDay), { pendiente: true });
  }

  const grupos = [];
  const grupoPorDia = new Map();
  for (const p of aPedir) {
    let grupo = grupoPorDia.get(p.businessDay);
    if (!grupo) {
      grupo = { businessDay: p.businessDay, workplaceIds: [] };
      grupoPorDia.set(p.businessDay, grupo);
      grupos.push(grupo);
    }
    grupo.workplaceIds.push(p.workplaceId);
  }

  const limiteTiempo = Number.isFinite(presupuestoMs) && presupuestoMs >= 0
    ? Date.now() + presupuestoMs
    : null;
  const opcionesAgora = limiteTiempo != null
    ? { timeoutMs: TIMEOUT_AGORA_EN_CURSO_MS, reintentos: 0 }
    : undefined;
  let cursor = 0;
  const trabajadores = Array.from({ length: Math.max(1, Math.min(concurrencia, grupos.length || 1)) }, async () => {
    while (cursor < grupos.length) {
      if (limiteTiempo != null && Date.now() >= limiteTiempo) return;
      const i = cursor;
      cursor += 1;
      if (i >= grupos.length) return;
      const grupo = grupos[i];
      if (limiteTiempo != null && enVuelo.has(claveDiaAgora(grupo.businessDay, grupo.workplaceIds))) continue;
      const promesa = pedirDiaAAgora(grupo.businessDay, grupo.workplaceIds, !tablaAusente, opcionesAgora);
      let desenganchada = false;
      promesa.catch((err) => {
        if (desenganchada) {
          console.warn('[ventas-hora] Ágora falló en segundo plano para', grupo.businessDay, err?.message || err);
        }
      });
      let timer;
      const restante = limiteTiempo == null ? null : limiteTiempo - Date.now();
      const corte = restante == null
        ? null
        : new Promise((resolve) => {
          timer = setTimeout(() => resolve(CORTE_PRESUPUESTO), Math.max(0, restante));
        });
      try {
        const mapa = corte ? await Promise.race([promesa, corte]) : await promesa;
        if (mapa === CORTE_PRESUPUESTO) {
          desenganchada = true;
          continue;
        }
        for (const id of grupo.workplaceIds) {
          resultado.set(claveVentasHora(id, grupo.businessDay), mapa.get(id));
        }
      } catch (err) {
        console.warn('[ventas-hora] Ágora falló para', grupo.businessDay, err?.message || err);
        const reintentarPorLocal = grupo.workplaceIds.length > 1 && limiteTiempo == null;
        if (!reintentarPorLocal) {
          for (const id of grupo.workplaceIds) {
            resultado.set(claveVentasHora(id, grupo.businessDay), { error: true });
          }
        } else {
          for (const id of grupo.workplaceIds) {
            try {
              const mapa = await pedirDiaAAgora(
                grupo.businessDay,
                [id],
                !tablaAusente,
                { ...(opcionesAgora || {}), reintentos: 0 },
              );
              resultado.set(
                claveVentasHora(id, grupo.businessDay),
                mapa.get(id) || { error: true },
              );
            } catch (errLocal) {
              console.warn(
                '[ventas-hora] Ágora falló para',
                grupo.businessDay,
                'local',
                id,
                errLocal?.message || errLocal,
              );
              resultado.set(claveVentasHora(id, grupo.businessDay), { error: true });
            }
          }
        }
      } finally {
        if (timer) clearTimeout(timer);
      }
    }
  });
  if (grupos.length) await Promise.all(trabajadores);

  for (const grupo of grupos) {
    for (const id of grupo.workplaceIds) {
      const clave = claveVentasHora(id, grupo.businessDay);
      if (!resultado.has(clave)) resultado.set(clave, { pendiente: true });
    }
  }

  return resultado;
}
