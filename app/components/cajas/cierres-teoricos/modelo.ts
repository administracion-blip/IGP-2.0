/**
 * Cierres teóricos (Cajas): lógica pura, sin React ni red.
 *
 * Aquí viven el rango de fechas que se pide al servidor y las comprobaciones
 * que evitan pisar un cierre al mover o cambiar su fecha. Se prueba desde
 * `api/tests/cierresTeoricosModelo.test.mjs`.
 */

export type CloseOut = Record<string, unknown>;

/** Mismo tope que el servidor (`MAX_DIAS_RANGO_CIERRES`). */
export const MAX_DIAS_RANGO = 366;

const RE_FECHA = /^\d{4}-\d{2}-\d{2}$/;
const MS_DIA = 24 * 60 * 60 * 1000;

export const MENSAJE_COLISION_DESTINO =
  'Ya existe otro cierre en la fecha destino para ese local y TPV. Libera o mueve ese registro antes de continuar.';

// ─── Claves de un cierre ───

export function getBusinessDay(item: CloseOut): string {
  const v = item.BusinessDay ?? item.businessDay;
  if (v != null && String(v).trim()) return String(v).trim();
  const sk = item.SK ?? item.sk;
  if (typeof sk === 'string' && sk.includes('#')) return sk.split('#')[0];
  return '';
}

/** Clave estable PK+SK para selección (JSON evita ambigüedad con separadores en SK). */
export function stableRowId(item: CloseOut): string {
  const pk = String(item.PK ?? item.pk ?? '').trim();
  const sk = String(item.SK ?? item.sk ?? '').trim();
  return JSON.stringify([pk, sk]);
}

export function subtractOneDayISO(iso: string): string | null {
  if (!iso || !RE_FECHA.test(iso.trim())) return null;
  const [y, m, d] = iso.trim().split('-').map(Number);
  const date = new Date(y, m - 1, d);
  date.setDate(date.getDate() - 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

/** Misma regla que el API (agora closeouts PUT). */
export function buildSkForCloseout(businessDay: string, item: CloseOut): string {
  const posId = item.PosId ?? item.posId;
  const number = String(item.Number ?? item.number ?? '1').trim() || '1';
  if (posId != null && posId !== '' && String(posId) !== '0') {
    return `${businessDay}#${posId}#${number}`;
  }
  return `${businessDay}#${number}`;
}

// ─── Colisiones al mover o cambiar la fecha ───

/**
 * Devuelve mensaje de error si hay colisión, o null si está bien.
 * `allCloseouts` debe contener los cierres de los días de destino: se piden al
 * servidor, porque el rango cargado en pantalla puede no incluirlos.
 */
export function checkShiftDayCollisions(selectedItems: CloseOut[], allCloseouts: CloseOut[]): string | null {
  if (selectedItems.length === 0) return 'No hay registros seleccionados.';
  const selectedSet = new Set(selectedItems.map(stableRowId));
  const targets = new Map<string, CloseOut[]>();
  for (const item of selectedItems) {
    const newBd = subtractOneDayISO(getBusinessDay(item));
    if (!newBd) return 'Algún registro no tiene fecha de negocio válida.';
    const newSk = buildSkForCloseout(newBd, item);
    const pk = String(item.PK ?? item.pk ?? '').trim();
    const key = `${pk}|${newSk}`;
    if (!targets.has(key)) targets.set(key, []);
    targets.get(key)!.push(item);
  }
  for (const [, arr] of targets) {
    if (arr.length > 1) {
      return 'Varios registros seleccionados coincidirían en el mismo local, día y TPV al retroceder un día.';
    }
  }
  for (const item of selectedItems) {
    const newBd = subtractOneDayISO(getBusinessDay(item))!;
    const newSk = buildSkForCloseout(newBd, item);
    const pk = String(item.PK ?? item.pk ?? '').trim();
    const occupant = allCloseouts.find(
      (c) => String(c.PK ?? c.pk ?? '').trim() === pk && String(c.SK ?? c.sk ?? '').trim() === newSk,
    );
    if (!occupant) continue;
    if (stableRowId(occupant) === stableRowId(item)) continue;
    if (!selectedSet.has(stableRowId(occupant))) {
      return MENSAJE_COLISION_DESTINO;
    }
  }
  return null;
}

/**
 * Colisión al guardar una edición que cambia la clave (fecha, TPV o número).
 * `existentes` son los cierres del día de destino en ese local.
 */
export function checkEditCollision(
  editing: CloseOut,
  pk: string,
  nuevoSk: string,
  existentes: CloseOut[],
): string | null {
  const ocupante = existentes.find(
    (c) => String(c.PK ?? c.pk ?? '').trim() === pk && String(c.SK ?? c.sk ?? '').trim() === nuevoSk,
  );
  if (!ocupante) return null;
  return stableRowId(ocupante) === stableRowId(editing) ? null : MENSAJE_COLISION_DESTINO;
}

/**
 * Orden seguro para mover varios cierres un día atrás: del día más antiguo al más
 * reciente. Así el hueco de destino ya está libre cuando le toca al siguiente
 * (si se mueve antes el del día 2 al día 1, pisaría al que sigue en el día 1).
 */
export function ordenarParaRetroceder(items: CloseOut[]): CloseOut[] {
  return [...items].sort((a, b) => getBusinessDay(a).localeCompare(getBusinessDay(b)));
}

// ─── Rango de fechas pedido al servidor ───

export function fechaIsoValida(valor: string): boolean {
  if (!RE_FECHA.test(valor)) return false;
  const [y, m, d] = valor.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function aIso(y: number, m: number, d: number): string {
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** Por defecto: del día 1 del mes anterior al último día del mes de `hoyIso` (jornada de negocio). */
export function rangoDosMesesEnCurso(hoyIso: string): { desde: string; hasta: string } {
  const [y, m] = hoyIso.split('-').map(Number);
  const anterior = new Date(Date.UTC(y, m - 2, 1));
  const ultimoDia = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return {
    desde: aIso(anterior.getUTCFullYear(), anterior.getUTCMonth() + 1, 1),
    hasta: aIso(y, m, ultimoDia),
  };
}

/** Mensaje en español si el rango no se puede pedir; null si es válido. */
export function validarRangoCierres(desde: string, hasta: string): string | null {
  const d = desde.trim();
  const h = hasta.trim();
  if (!d || !h) return 'Indica las fechas Desde y Hasta.';
  if (!fechaIsoValida(d) || !fechaIsoValida(h)) return 'Revisa las fechas: deben ser válidas (dd/mm/aaaa).';
  if (d > h) return 'La fecha Desde debe ser anterior o igual a Hasta.';
  const dias = (Date.parse(`${h}T00:00:00Z`) - Date.parse(`${d}T00:00:00Z`)) / MS_DIA;
  if (dias > MAX_DIAS_RANGO) return 'El rango no puede superar un año.';
  return null;
}

/**
 * Petición del listado. Con exactamente un local se pide solo ese (`workplaceId`);
 * con varios o ninguno se piden todos los permitidos y se recorta en el navegador.
 * Devuelve null si el rango no es válido.
 */
export function urlCierres(desde: string, hasta: string, localesSeleccionados: string[]): string | null {
  if (validarRangoCierres(desde, hasta)) return null;
  const params = [`desde=${encodeURIComponent(desde.trim())}`, `hasta=${encodeURIComponent(hasta.trim())}`];
  if (localesSeleccionados.length === 1) {
    params.push(`workplaceId=${encodeURIComponent(localesSeleccionados[0])}`);
  }
  return `/api/agora/closeouts?${params.join('&')}`;
}

/** Petición de los cierres de un día y local (comprobación de destino). */
export function urlCierresDelDia(businessDay: string, workplaceId: string): string {
  return `/api/agora/closeouts?businessDay=${encodeURIComponent(businessDay)}&workplaceId=${encodeURIComponent(workplaceId)}`;
}

// ─── Formas de pago, formatos y valores de celda ───

export const PAYMENT_KEYS = ['InvoicePayments', 'TicketPayments', 'DeliveryNotePayments', 'SalesOrderPayments'];

export const KNOWN_PAYMENT_ORDER = ['Efectivo', 'Tarjeta', 'Pendiente de cobro', 'Prepago Transferencia', 'AgoraPay'];
const PAYMENT_ALIASES: Record<string, string> = {
  efectivo: 'Efectivo', tarjeta: 'Tarjeta', 'tarjeta manual': 'Tarjeta', card: 'Tarjeta',
  'pendiente de cobro': 'Pendiente de cobro', pending: 'Pendiente de cobro',
  'prepago transferencia': 'Prepago Transferencia', transferencia: 'Prepago Transferencia',
  agorapay: 'AgoraPay',
};
export function normalizePaymentName(name: string): string {
  const k = name.trim().toLowerCase();
  return PAYMENT_ALIASES[k] ?? KNOWN_PAYMENT_ORDER.find((m) => m.toLowerCase() === k) ?? name;
}

/** Parsea dd/mm/yyyy o yyyy-mm-dd y devuelve yyyy-mm-dd para comparación con Business Day. */
export function formatBusinessDayLabel(iso: string): string {
  if (!iso || typeof iso !== 'string') return '—';
  const parts = iso.trim().split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export const DIA_SEMANA_3 = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

export const DIAS_FILTRO: { id: number; label: string }[] = [
  { id: 1, label: 'Lun' },
  { id: 2, label: 'Mar' },
  { id: 3, label: 'Mié' },
  { id: 4, label: 'Jue' },
  { id: 5, label: 'Vie' },
  { id: 6, label: 'Sáb' },
  { id: 0, label: 'Dom' },
];

export function getDiaSemanaId(iso: string): number | null {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso.trim())) return null;
  const [y, m, d] = iso.trim().split('-').map(Number);
  return new Date(y, m - 1, d).getDay();
}

export function getDiaSemana3(iso: string): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso.trim())) return '—';
  const [y, m, d] = iso.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return DIA_SEMANA_3[date.getDay()] ?? '—';
}

export function formatSyncSeconds(sec: number): string {
  if (sec < 60) return `${sec} s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return s > 0 ? `${m} min ${s} s` : `${m} min`;
}

export function findCloseoutByRowId(rowId: string, list: CloseOut[]): CloseOut | null {
  try {
    const [pk, sk] = JSON.parse(rowId) as [string, string];
    return list.find((i) => String(i.PK ?? i.pk ?? '').trim() === pk && String(i.SK ?? i.sk ?? '').trim() === sk) ?? null;
  } catch {
    return null;
  }
}

export function buildPutBodyFromItem(item: CloseOut, newBusinessDay: string, agoraCodeToNombre: Record<string, string>) {
  const pk = String(item.PK ?? item.pk ?? '').trim();
  const arr = item.InvoicePayments ?? item.invoicePayments;
  const invoicePayments = Array.isArray(arr)
    ? arr
        .map((p) => ({
          MethodName: String(p?.MethodName ?? (p as { methodName?: string }).methodName ?? '').trim() || 'Sin nombre',
          Amount: Number(p?.Amount ?? (p as { amount?: number }).amount ?? 0) || 0,
        }))
        .filter((p) => p.MethodName !== 'Sin nombre' && p.Amount > 0)
    : [];
  const grossNum = invoicePayments.reduce((s, p) => s + p.Amount, 0);
  return {
    PK: item.PK ?? item.pk,
    SK: item.SK ?? item.sk,
    BusinessDay: newBusinessDay,
    WorkplaceName: item.WorkplaceName ?? (item as Record<string, unknown>).workplaceName ?? agoraCodeToNombre[pk] ?? pk,
    PosId: item.PosId ?? item.posId ?? null,
    PosName: item.PosName ?? item.posName ?? null,
    Number: String(item.Number ?? item.number ?? '1').trim() || '1',
    InvoicePayments: invoicePayments,
    Amounts: { GrossAmount: grossNum, NetAmount: null, VatAmount: null, SurchargeAmount: null },
  };
}

export function getAmounts(item: CloseOut): Record<string, unknown> | undefined {
  const a = item.Amounts ?? item.amounts;
  if (a != null && typeof a === 'object') return a as Record<string, unknown>;
  return undefined;
}

export function getInvoicePaymentsTotal(item: CloseOut): number {
  const ventas = (item as Record<string, unknown>).Ventas;
  if (ventas != null && (typeof ventas === 'number' || (typeof ventas === 'string' && ventas.trim() !== ''))) {
    const n = typeof ventas === 'number' ? ventas : parseFloat(String(ventas).replace(',', '.'));
    if (!Number.isNaN(n)) return n;
  }
  const arr = item.InvoicePayments ?? item.invoicePayments;
  if (!Array.isArray(arr)) return 0;
  return arr.reduce((s, p) => s + (Number(p?.Amount ?? (p as { amount?: number }).amount ?? 0) || 0), 0);
}

export function getAmountForMethod(item: CloseOut, methodName: string): number {
  const colCanonical = normalizePaymentName(methodName);
  const directKey = ['Efectivo', 'Tarjeta', 'Pendiente de cobro', 'Prepago Transferencia', 'AgoraPay'].find((k) => normalizePaymentName(k) === colCanonical);
  if (directKey) {
    const val = (item as Record<string, unknown>)[directKey];
    if (val != null && (typeof val === 'number' || (typeof val === 'string' && val !== ''))) {
      const n = typeof val === 'number' ? val : parseFloat(String(val).replace(',', '.'));
      if (!Number.isNaN(n)) return n;
    }
  }
  let total = 0;
  for (const key of PAYMENT_KEYS) {
    const arr = item[key as keyof CloseOut];
    if (!Array.isArray(arr)) continue;
    for (const p of arr) {
      const raw = (p?.MethodName ?? (p as { methodName?: string }).methodName ?? '').toString().trim() || 'Sin nombre';
      const name = raw !== 'Sin nombre' ? normalizePaymentName(raw) : raw;
      if (name === colCanonical) total += Number(p?.Amount ?? (p as { amount?: number }).amount ?? 0) || 0;
    }
  }
  return total;
}

export function getUniquePaymentMethods(items: CloseOut[], ordenMap: Record<string, number> = {}): string[] {
  const set = new Set<string>();
  for (const item of items) {
    for (const key of PAYMENT_KEYS) {
      const arr = item[key as keyof CloseOut];
      if (!Array.isArray(arr)) continue;
      for (const p of arr) {
        const raw = (p?.MethodName ?? (p as { methodName?: string }).methodName ?? '').toString().trim() || 'Sin nombre';
        const name = raw !== 'Sin nombre' ? normalizePaymentName(raw) : raw;
        set.add(name);
      }
    }
  }
  // Orden: el del maestro (Igp_FormasPago) si existe; si no, el conocido; el resto, alfabético.
  const ordenDe = (m: string): number => {
    if (ordenMap[m] != null) return ordenMap[m];
    const i = KNOWN_PAYMENT_ORDER.indexOf(m);
    return i >= 0 ? i : 500;
  };
  return Array.from(set).sort((a, b) => {
    const oa = ordenDe(a);
    const ob = ordenDe(b);
    if (oa !== ob) return oa - ob;
    return a.localeCompare(b);
  });
}

/** Forma de pago del maestro persistente Igp_FormasPago. */
export type FormaPago = { agoraId?: number; nombre?: string; canonico?: string | null; arquear?: boolean; orden?: number; activo?: boolean };

export function formatMoneda(value: string | number): string {
  if (value === '' || value === '—' || value == null) return '—';
  const n = typeof value === 'number' ? value : parseFloat(String(value).replace(',', '.').replace(/\s/g, ''));
  if (Number.isNaN(n) || n === 0) return '—';
  const parts = n.toFixed(2).split('.');
  const intPart = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${intPart},${parts[1]} €`;
}

export type LocalItem = { AgoraCode?: string; agoraCode?: string; Nombre?: string; nombre?: string };

export const MENSAJE_COLISION_ALTA =
  'Ya existe un cierre en esa fecha para ese local y TPV. Edítalo en lugar de crear uno nuevo.';

/** Colisión al crear: si ya hay un cierre con la misma clave, el servidor lo pisaría. */
export function checkCreateCollision(pk: string, nuevoSk: string, existentes: CloseOut[]): string | null {
  const hay = existentes.some(
    (c) => String(c.PK ?? c.pk ?? '').trim() === pk && String(c.SK ?? c.sk ?? '').trim() === nuevoSk,
  );
  return hay ? MENSAJE_COLISION_ALTA : null;
}

// ─── Columnas de la tabla ───

/**
 * Las 28 columnas de datos, siempre en este orden (más `__sel`, la casilla). Las formas de
 * pago (`paymentCols`) son dinámicas: solo salen las que tienen datos en el rango.
 */
export function columnasCierres(paymentCols: string[]): string[] {
  const base = ['__sel', 'BusinessDay', 'DiaSemana', 'Local', 'PosName', 'InvoicePayments'];
  const dates = ['OpenDate', 'CloseDate', 'updatedAt'];
  const rest = [
    'GrossAmount', 'NetAmount', 'VatAmount', 'SurchargeAmount', 'PK', 'SK', 'Number', 'WorkplaceId', 'PosId',
    'Documents', 'TicketPayments', 'DeliveryNotePayments', 'SalesOrderPayments', 'createdAt', 'source',
  ];
  return [...base, ...paymentCols, ...dates, ...rest];
}

/** Columnas de Excel y PDF (no cambian con el rediseño). */
export function columnasExportacion(paymentCols: string[]): string[] {
  return ['BusinessDay', 'DiaSemana', 'Local', 'PosName', 'InvoicePayments', ...paymentCols];
}

/**
 * Nombre de cada columna. `PK` es el código del local en Ágora y `WorkplaceId` el identificador
 * interno: antes se llamaban «WorkplaceId» y «Workplace» y parecían la misma columna.
 */
export function etiquetaColumna(col: string): string {
  const labels: Record<string, string> = {
    __sel: '',
    PK: 'Código Ágora', Local: 'Local', SK: 'SK', BusinessDay: 'Business Day', DiaSemana: 'Día', Number: 'Nº',
    WorkplaceId: 'Id. interno', PosId: 'TPV Id', PosName: 'TPV',
    OpenDate: 'Apertura', CloseDate: 'Cierre',
    GrossAmount: 'Bruto', NetAmount: 'Neto', VatAmount: 'IVA', SurchargeAmount: 'Recargo',
    Documents: 'Docs', InvoicePayments: 'Total facturado', TicketPayments: 'Tickets', DeliveryNotePayments: 'Albaranes', SalesOrderPayments: 'Pedidos',
    createdAt: 'Creado', updatedAt: 'Actualizado', source: 'Origen',
  };
  return labels[col] ?? col;
}

export function esColumnaMoneda(col: string, paymentCols: string[]): boolean {
  return ['GrossAmount', 'NetAmount', 'VatAmount', 'SurchargeAmount'].includes(col) || paymentCols.includes(col) ||
    ['InvoicePayments', 'TicketPayments', 'DeliveryNotePayments', 'SalesOrderPayments'].includes(col);
}

export type ContextoCelda = {
  agoraCodeToNombre: Record<string, string>;
  posIdToNombre: Record<string, string>;
  paymentCols: string[];
};

/** Texto de una celda de la tabla (y de Excel/PDF). */
export function valorCelda(item: CloseOut, col: string, ctx: ContextoCelda): string {
  if (col === '__sel') return '';
  if (col === 'DiaSemana') {
    return getDiaSemana3(getBusinessDay(item));
  }
  if (col === 'Local') {
    const pk = String(item.PK ?? item.pk ?? '').trim();
    return ctx.agoraCodeToNombre[pk] ?? '—';
  }
  if (ctx.paymentCols.includes(col)) {
    const amt = getAmountForMethod(item, col);
    return formatMoneda(amt);
  }
  if (col === 'GrossAmount') {
    const ventas = (item as Record<string, unknown>).Ventas;
    if (ventas != null && (typeof ventas === 'number' || (typeof ventas === 'string' && String(ventas).trim() !== ''))) {
      const n = typeof ventas === 'number' ? ventas : parseFloat(String(ventas).replace(',', '.'));
      if (!Number.isNaN(n)) return formatMoneda(n);
    }
    const amounts = getAmounts(item);
    const v = amounts?.GrossAmount ?? amounts?.grossAmount;
    return formatMoneda(v != null ? String(v) : '—');
  }
  if (['NetAmount', 'VatAmount', 'SurchargeAmount'].includes(col)) {
    const amounts = getAmounts(item);
    const v = amounts?.[col] ?? amounts?.[col.charAt(0).toLowerCase() + col.slice(1)];
    return formatMoneda(v != null ? String(v) : '—');
  }
  if (col === 'Documents') {
    const arr = item.Documents ?? item.documents;
    return Array.isArray(arr) ? String(arr.length) : '—';
  }
  if (col === 'InvoicePayments') {
    const total = getInvoicePaymentsTotal(item);
    return formatMoneda(total);
  }
  if (['TicketPayments', 'DeliveryNotePayments', 'SalesOrderPayments'].includes(col)) {
    const arr = item[col as keyof CloseOut] ?? (item as Record<string, unknown>)[col.charAt(0).toLowerCase() + col.slice(1)];
    if (!Array.isArray(arr)) return '—';
    const total = arr.reduce((s, p) => s + (Number(p?.Amount ?? (p as { amount?: number }).amount ?? 0) || 0), 0);
    return formatMoneda(total);
  }
  if (col === 'PosName') {
    const posName = item.PosName ?? item.posName;
    const posId = item.PosId ?? item.posId;
    const nombreFromMap = posId != null ? ctx.posIdToNombre[String(posId)] : undefined;
    return (posName ?? nombreFromMap ?? posId ?? '—').toString();
  }
  const v = item[col as keyof CloseOut] ?? (item as Record<string, unknown>)[col.charAt(0).toLowerCase() + col.slice(1)];
  if (v == null || v === '') return '—';
  if (typeof v === 'object') return JSON.stringify(v).slice(0, 50) + (JSON.stringify(v).length > 50 ? '…' : '');
  return String(v);
}

// ─── Resumen ───

/** `updatedAt` más reciente de los cierres cargados (ISO), o null si ninguno lo trae. */
export function ultimaActualizacion(items: CloseOut[]): string | null {
  let mejor: string | null = null;
  let mejorMs = -Infinity;
  for (const item of items) {
    const raw = item.updatedAt ?? item.UpdatedAt;
    if (typeof raw !== 'string') continue;
    const ms = Date.parse(raw);
    if (Number.isNaN(ms) || ms <= mejorMs) continue;
    mejorMs = ms;
    mejor = raw;
  }
  return mejor;
}

/** dd/mm/aaaa hh:mm en hora local; «—» si la fecha no es válida. */
export function fechaHoraEs(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** 1.234,56 € sin «—» para el cero (a diferencia de `formatMoneda`, que se usa en celdas). */
export function importeEs(n: number): string {
  const [ent, dec] = Math.abs(n).toFixed(2).split('.');
  return `${n < 0 ? '-' : ''}${ent.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${dec} €`;
}

/** 1.234 (miles con punto, sin decimales). */
export function enteroEs(n: number): string {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/**
 * Lo que se ve en el desplegable de locales. Sin ninguno elegido se piden todos los permitidos,
 * así que se dice «Todos».
 */
export function resumenLocalesCierres(
  seleccionados: string[],
  totalLocales: number,
  nombrePorCodigo: Record<string, string>,
): string {
  if (seleccionados.length === 0) return totalLocales > 0 ? `Todos los locales (${totalLocales})` : 'Todos los locales';
  if (seleccionados.length === 1) return nombrePorCodigo[seleccionados[0]] || seleccionados[0];
  return `${seleccionados.length} locales`;
}

/** Total facturado de un cierre: suma de `InvoicePayments` (es lo que suma la tarjeta «Total facturado»). */
export function totalFacturadoItem(item: CloseOut): number {
  const arr = item.InvoicePayments ?? item.invoicePayments;
  if (!Array.isArray(arr)) return 0;
  return arr.reduce((s, p) => s + (Number(p?.Amount ?? (p as { amount?: number }).amount ?? 0) || 0), 0);
}

/** 1.234 € (sin decimales; para cifras de resumen). */
export function importeEnteroEs(n: number): string {
  return `${enteroEs(n)} €`;
}

export type MediaDiaSemana = {
  /** Como `Date.getDay()`: 0 = domingo … 6 = sábado. */
  id: number;
  /** «Lun», «Mar»… */
  label: string;
  /** Media de lo facturado por día de negocio con cierres; null si no hay ninguno en el rango. */
  media: number | null;
  /** Cuántos días con cierres entran en la media. */
  dias: number;
};

export type ResumenDiaSemana = {
  /** Siete entradas, de lunes a domingo. */
  dias: MediaDiaSemana[];
  /** Mayor media. Con empate, el primero de lunes a domingo. */
  mejor: MediaDiaSemana;
  /** Menor media. Con empate, el primero de lunes a domingo. */
  peor: MediaDiaSemana;
  /** Media de las medias de los días de la semana que tienen datos. */
  mediaSemanal: number;
};

/**
 * Facturación media por día de la semana. Para cada día de negocio con al menos un cierre se
 * suma lo facturado de todos sus cierres (locales y TPV); después se promedia por día de la
 * semana. Los días sin cierres no cuentan. Devuelve null si no hay ningún cierre válido.
 */
export function mediaPorDiaSemana(items: CloseOut[]): ResumenDiaSemana | null {
  const totalPorDia = new Map<string, number>();
  for (const item of items) {
    const dia = getBusinessDay(item);
    if (getDiaSemanaId(dia) === null) continue;
    totalPorDia.set(dia, (totalPorDia.get(dia) ?? 0) + totalFacturadoItem(item));
  }
  if (totalPorDia.size === 0) return null;

  const suma = new Map<number, number>();
  const cuenta = new Map<number, number>();
  for (const [dia, total] of totalPorDia) {
    const id = getDiaSemanaId(dia) as number;
    suma.set(id, (suma.get(id) ?? 0) + total);
    cuenta.set(id, (cuenta.get(id) ?? 0) + 1);
  }

  // `DIAS_FILTRO` ya va de lunes a domingo.
  const dias: MediaDiaSemana[] = DIAS_FILTRO.map(({ id, label }) => {
    const n = cuenta.get(id) ?? 0;
    // A céntimos: evita que un empate real se rompa por decimales de coma flotante.
    const media = n > 0 ? Math.round(((suma.get(id) as number) / n) * 100) / 100 : null;
    return { id, label, media, dias: n };
  });

  const conDatos = dias.filter((d) => d.media !== null);
  let mejor = conDatos[0];
  let peor = conDatos[0];
  for (const d of conDatos) {
    if ((d.media as number) > (mejor.media as number)) mejor = d;
    if ((d.media as number) < (peor.media as number)) peor = d;
  }
  const mediaSemanal = conDatos.reduce((s, d) => s + (d.media as number), 0) / conDatos.length;
  return { dias, mejor, peor, mediaSemanal };
}

/**
 * Fila resumen de los filtros en móvil: «01/10/2026 – 31/12/2026 · Todos los locales (5) · 2 filtros más».
 * `extras` cuenta los filtros que no son fechas ni locales (búsqueda, TPV, días de la semana).
 */
export function resumenFiltrosCierres(desde: string, hasta: string, localesTexto: string, extras: number): string {
  const partes = [`${formatBusinessDayLabel(desde)} – ${formatBusinessDayLabel(hasta)}`, localesTexto];
  if (extras > 0) partes.push(`${extras} ${extras === 1 ? 'filtro más' : 'filtros más'}`);
  return partes.join(' · ');
}
