import { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  TouchableOpacity,
  TextInput,
  Modal,
  Pressable,
  PanResponder,
  Platform,
  Switch,
} from 'react-native';
import { useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { InputFecha } from '../../components/InputFecha';
import { SelectorDesplegable } from '../../components/SelectorDesplegable';
import { fechaJornadaNegocioIso } from '../../lib/jornadaNegocio';
import {
  buildSkForCloseout,
  checkEditCollision,
  checkShiftDayCollisions,
  getBusinessDay,
  ordenarParaRetroceder,
  rangoDosMesesEnCurso,
  stableRowId,
  subtractOneDayISO,
  urlCierres,
  urlCierresDelDia,
  validarRangoCierres,
  type CloseOut,
} from '../../components/cajas/cierres-teoricos/modelo';
import * as XLSX from 'xlsx-js-style';
import { apiFetch } from '../../utils/api';
import { useAuth } from '../../contexts/AuthContext';
import { useConfirmar } from '../../hooks/useConfirmar';
import {
  colors,
  fontFamily,
  fontSizes,
  radius,
  statusColors,
  typography,
  SPACING,
} from '../../constants/theme';

/** Refresco silencioso del rango cargado: el servidor solo trae datos nuevos de Ágora cada ~2 min. */
const REFETCH_INTERVAL_MS = 60_000;
const PAGE_SIZE = 100;
const DEFAULT_COL_WIDTH = 72;
const MIN_COL_WIDTH = 50;
const MAX_COL_WIDTH = 180;


/** Parsea respuesta como JSON de forma segura. Evita "Unexpected token '<'" cuando el servidor devuelve HTML. */
async function safeJson<T = unknown>(res: Response): Promise<T> {
  const text = await res.text();
  const trimmed = text.trim();
  if (!trimmed || trimmed.startsWith('<')) {
    throw new Error(res.ok ? 'Respuesta no válida del servidor' : `Error ${res.status}: ${res.statusText || 'Servidor no disponible'}`);
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(res.ok ? 'Respuesta no válida del servidor' : `Error ${res.status}: ${res.statusText || 'Servidor no disponible'}`);
  }
}

const PAYMENT_KEYS = ['InvoicePayments', 'TicketPayments', 'DeliveryNotePayments', 'SalesOrderPayments'];

/** Celda con tooltip al pasar el ratón (solo web). Muestra el texto completo en etiqueta amarillo pastel. */
function CellWithTooltip({
  fullText,
  cellStyle,
  textStyle,
}: {
  fullText: string;
  cellStyle: object;
  textStyle: object;
}) {
  const [showTooltip, setShowTooltip] = useState(false);
  const isWeb = Platform.OS === 'web';
  return (
    <View
      style={[styles.cell, cellStyle]}
      {...(isWeb && {
        onMouseEnter: () => setShowTooltip(true),
        onMouseLeave: () => setShowTooltip(false),
      } as object)}
    >
      <Text style={textStyle} numberOfLines={1}>
        {fullText}
      </Text>
      {isWeb && showTooltip && String(fullText).trim() !== '' && (
        <View style={styles.cellTooltip} pointerEvents="none">
          <Text style={styles.cellTooltipText} numberOfLines={10}>
            {fullText}
          </Text>
        </View>
      )}
    </View>
  );
}
const KNOWN_PAYMENT_ORDER = ['Efectivo', 'Tarjeta', 'Pendiente de cobro', 'Prepago Transferencia', 'AgoraPay'];
const PAYMENT_ALIASES: Record<string, string> = {
  efectivo: 'Efectivo', tarjeta: 'Tarjeta', 'tarjeta manual': 'Tarjeta', card: 'Tarjeta',
  'pendiente de cobro': 'Pendiente de cobro', pending: 'Pendiente de cobro',
  'prepago transferencia': 'Prepago Transferencia', transferencia: 'Prepago Transferencia',
  agorapay: 'AgoraPay',
};
function normalizePaymentName(name: string): string {
  const k = name.trim().toLowerCase();
  return PAYMENT_ALIASES[k] ?? KNOWN_PAYMENT_ORDER.find((m) => m.toLowerCase() === k) ?? name;
}

/** Parsea dd/mm/yyyy o yyyy-mm-dd y devuelve yyyy-mm-dd para comparación con Business Day. */
function formatBusinessDayLabel(iso: string): string {
  if (!iso || typeof iso !== 'string') return '—';
  const parts = iso.trim().split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

const DIA_SEMANA_3 = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

const DIAS_FILTRO: { id: number; label: string }[] = [
  { id: 1, label: 'Lun' },
  { id: 2, label: 'Mar' },
  { id: 3, label: 'Mié' },
  { id: 4, label: 'Jue' },
  { id: 5, label: 'Vie' },
  { id: 6, label: 'Sáb' },
  { id: 0, label: 'Dom' },
];

function getDiaSemanaId(iso: string): number | null {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso.trim())) return null;
  const [y, m, d] = iso.trim().split('-').map(Number);
  return new Date(y, m - 1, d).getDay();
}

function getDiaSemana3(iso: string): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso.trim())) return '—';
  const [y, m, d] = iso.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return DIA_SEMANA_3[date.getDay()] ?? '—';
}

function formatSyncSeconds(sec: number): string {
  if (sec < 60) return `${sec} s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return s > 0 ? `${m} min ${s} s` : `${m} min`;
}

function findCloseoutByRowId(rowId: string, list: CloseOut[]): CloseOut | null {
  try {
    const [pk, sk] = JSON.parse(rowId) as [string, string];
    return list.find((i) => String(i.PK ?? i.pk ?? '').trim() === pk && String(i.SK ?? i.sk ?? '').trim() === sk) ?? null;
  } catch {
    return null;
  }
}

function buildPutBodyFromItem(item: CloseOut, newBusinessDay: string, agoraCodeToNombre: Record<string, string>) {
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

function getAmounts(item: CloseOut): Record<string, unknown> | undefined {
  const a = item.Amounts ?? item.amounts;
  if (a != null && typeof a === 'object') return a as Record<string, unknown>;
  return undefined;
}

function getInvoicePaymentsTotal(item: CloseOut): number {
  const ventas = (item as Record<string, unknown>).Ventas;
  if (ventas != null && (typeof ventas === 'number' || (typeof ventas === 'string' && ventas.trim() !== ''))) {
    const n = typeof ventas === 'number' ? ventas : parseFloat(String(ventas).replace(',', '.'));
    if (!Number.isNaN(n)) return n;
  }
  const arr = item.InvoicePayments ?? item.invoicePayments;
  if (!Array.isArray(arr)) return 0;
  return arr.reduce((s, p) => s + (Number(p?.Amount ?? (p as { amount?: number }).amount ?? 0) || 0), 0);
}

function getAmountForMethod(item: CloseOut, methodName: string): number {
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

function getUniquePaymentMethods(items: CloseOut[], ordenMap: Record<string, number> = {}): string[] {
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
type FormaPago = { agoraId?: number; nombre?: string; canonico?: string | null; arquear?: boolean; orden?: number; activo?: boolean };

function formatMoneda(value: string | number): string {
  if (value === '' || value === '—' || value == null) return '—';
  const n = typeof value === 'number' ? value : parseFloat(String(value).replace(',', '.').replace(/\s/g, ''));
  if (Number.isNaN(n) || n === 0) return '—';
  const parts = n.toFixed(2).split('.');
  const intPart = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${intPart},${parts[1]} €`;
}

type LocalItem = { AgoraCode?: string; agoraCode?: string; Nombre?: string; nombre?: string };

export default function CierresTeoricosScreen() {
  const router = useRouter();
  const { localPermitido, user, hasPermiso } = useAuth();
  const { confirmar, ConfirmarView } = useConfirmar();
  const puedeCrear = hasPermiso('cierres.crear');
  const puedeEditar = hasPermiso('cierres.editar');
  const puedeBorrar = hasPermiso('cierres.borrar');
  const puedeSincronizar = hasPermiso('cierres.sincronizar') || hasPermiso('ajustes.sincronizaciones.closeouts');
  const [closeouts, setCloseouts] = useState<CloseOut[]>([]);
  const [formasPago, setFormasPago] = useState<FormaPago[]>([]);
  const [locales, setLocales] = useState<LocalItem[]>([]);
  const [saleCenters, setSaleCenters] = useState<{ Id?: number; Nombre?: string; Local?: string; Activo?: boolean }[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filtroBusquedaInput, setFiltroBusquedaInput] = useState('');
  const [filtroBusqueda, setFiltroBusqueda] = useState('');
  const [showSyncModal, setShowSyncModal] = useState(false);
  const [showFilterPanel, setShowFilterPanel] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncProgress, setSyncProgress] = useState(0);
  const [syncTotalDays, setSyncTotalDays] = useState(0);
  const [syncCurrentDay, setSyncCurrentDay] = useState(0);
  const [syncElapsedSeconds, setSyncElapsedSeconds] = useState(0);
  const [syncEstimatedRemainingSeconds, setSyncEstimatedRemainingSeconds] = useState<number | null>(null);
  const syncStartTimeRef = useRef<number | null>(null);
  const syncElapsedIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [syncFechaDesde, setSyncFechaDesde] = useState(() => fechaJornadaNegocioIso());
  const [syncFechaHasta, setSyncFechaHasta] = useState(() => fechaJornadaNegocioIso());
  /** Rango pedido al servidor: por defecto, el mes anterior y el actual. */
  const [filtroFechaDesde, setFiltroFechaDesde] = useState(() => rangoDosMesesEnCurso(fechaJornadaNegocioIso()).desde);
  const [filtroFechaHasta, setFiltroFechaHasta] = useState(() => rangoDosMesesEnCurso(fechaJornadaNegocioIso()).hasta);
  /** Locales elegidos (códigos de Ágora). Vacío = todos los permitidos. */
  const [filtroLocales, setFiltroLocales] = useState<string[]>([]);
  /** Solo hay "un local" cuando hay exactamente uno elegido (habilita el filtro de TPV). */
  const filtroLocal = filtroLocales.length === 1 ? filtroLocales[0] : '';
  const [filtroTpvIds, setFiltroTpvIds] = useState<Set<string>>(() => new Set());
  const [filtroDiasSemana, setFiltroDiasSemana] = useState<Set<number>>(() => new Set());
  const [currentPage, setCurrentPage] = useState(1);
  const [columnWidths, setColumnWidths] = useState<Record<string, number>>({
    __sel: 40,
    Local: Math.round(DEFAULT_COL_WIDTH * 1.2),
    PosName: Math.round(DEFAULT_COL_WIDTH * 1.44),
    DiaSemana: 48,
  });
  const [soloConFacturacion, setSoloConFacturacion] = useState(true);
  const [selectedRowKey, setSelectedRowKey] = useState<string | null>(null);
  /** Selección múltiple (mismas claves que `stableRowId`). */
  const [selectedRowIds, setSelectedRowIds] = useState<string[]>([]);
  const [shiftSaving, setShiftSaving] = useState(false);
  const [showFormModal, setShowFormModal] = useState(false);
  const [editingItem, setEditingItem] = useState<CloseOut | null>(null);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  /** Registros pendientes de borrar (uno o varios). */
  const [deletingItems, setDeletingItems] = useState<CloseOut[]>([]);
  const [saving, setSaving] = useState(false);
  const [formBusinessDay, setFormBusinessDay] = useState('');
  const [formLocal, setFormLocal] = useState('');
  const [formPosId, setFormPosId] = useState('');
  const [formPosName, setFormPosName] = useState('');
  const [formNumber, setFormNumber] = useState('1');
  const [formPayments, setFormPayments] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [showDownloadMenu, setShowDownloadMenu] = useState(false);

  const lastRowTapRef = useRef<{ rowKey: string; time: number } | null>(null);
  const DOUBLE_TAP_MS = 350;

  const formPaymentMethods = useMemo(() => {
    const known = [...KNOWN_PAYMENT_ORDER];
    const fromForm = Object.keys(formPayments).filter((k) => !known.includes(k)).sort();
    return [...known, ...fromForm];
  }, [formPayments]);

  const formTotalGross = useMemo(() => {
    return formPaymentMethods.reduce((sum, method) => {
      const v = formPayments[method];
      const n = v ? parseFloat(String(v).replace(',', '.')) : 0;
      return sum + (Number.isNaN(n) ? 0 : n);
    }, 0);
  }, [formPayments, formPaymentMethods]);

  /** Mensaje si el rango Desde/Hasta no se puede pedir (vacío, mal formado, invertido o de más de un año). */
  const rangoError = useMemo(
    () => validarRangoCierres(filtroFechaDesde, filtroFechaHasta),
    [filtroFechaDesde, filtroFechaHasta],
  );
  /**
   * Petición del listado: cambia solo con Desde, Hasta o al pasar de "un local" a
   * "varios/ninguno" (o a otro local). Entre selecciones de varios locales no se repite.
   */
  const urlListado = useMemo(
    () => urlCierres(filtroFechaDesde, filtroFechaHasta, filtroLocales),
    [filtroFechaDesde, filtroFechaHasta, filtroLocales],
  );
  /** Solo cuenta la última petición: una respuesta antigua no pisa a una más reciente. */
  const cargaIdRef = useRef(0);
  const cargandoRef = useRef(false);
  const [primeraCargaHecha, setPrimeraCargaHecha] = useState(false);

  const refetchCloseouts = useCallback((silent = false) => {
    if (!urlListado) {
      cargaIdRef.current += 1;
      cargandoRef.current = false;
      setLoading(false);
      return;
    }
    const id = ++cargaIdRef.current;
    if (!silent) {
      cargandoRef.current = true;
      setLoading(true);
      setError(null);
    }
    apiFetch(urlListado)
      .then((res) => safeJson<{ closeouts?: CloseOut[]; error?: string }>(res))
      .then((data) => {
        if (id !== cargaIdRef.current) return;
        if (data.error) {
          if (!silent) setError(data.error);
          if (!silent) setCloseouts([]);
        } else {
          setCloseouts(Array.isArray(data.closeouts) ? data.closeouts : []);
          setPrimeraCargaHecha(true);
        }
      })
      .catch((e) => {
        if (id !== cargaIdRef.current) return;
        if (!silent) setError(e.message || 'Error de conexión');
        if (!silent) setCloseouts([]);
      })
      .finally(() => {
        if (id !== cargaIdRef.current) return;
        cargandoRef.current = false;
        setLoading(false);
      });
  }, [urlListado]);

  /** Cierres de un día y local, para comprobar el destino antes de mover o cambiar una fecha. */
  const cargarCierresDelDia = useCallback(async (businessDay: string, workplaceId: string): Promise<CloseOut[]> => {
    const res = await apiFetch(urlCierresDelDia(businessDay, workplaceId));
    const data = await safeJson<{ closeouts?: CloseOut[]; error?: string }>(res);
    if (!res.ok || data.error) throw new Error(data.error || `Error ${res.status}`);
    return Array.isArray(data.closeouts) ? data.closeouts : [];
  }, []);

  const localesPermitidos = useMemo(
    () =>
      locales
        .map((l) => ({
          code: String(l.agoraCode ?? l.AgoraCode ?? '').trim(),
          nombre: String(l.nombre ?? l.Nombre ?? '').trim(),
        }))
        .filter((l) => l.code && localPermitido(l.nombre)),
    [locales, localPermitido],
  );

  /** Usuarios con alcance global: sin `workplaces` el backend sincroniza todos los locales. */
  const accesoTodosLocales = user?.Rol === 'Administrador' || !user?.Locales || user.Locales.length === 0;

  const closeoutsPermitidos = useMemo(() => {
    if (accesoTodosLocales) return closeouts;
    const codes = new Set(localesPermitidos.map((l) => l.code));
    return closeouts.filter((i) => codes.has(String(i.PK ?? i.pk ?? '').trim()));
  }, [closeouts, localesPermitidos, accesoTodosLocales]);

  const syncRangoFechas = useCallback(async (desde: string, hasta: string) => {
    const workplaces = localesPermitidos.map((l) => l.code);
    if (!accesoTodosLocales && workplaces.length === 0) {
      await confirmar(
        'No se puede sincronizar',
        'No tienes ningún local con código de Ágora asignado. Revisa tus locales o vuelve a intentarlo cuando terminen de cargar.',
        { soloAceptar: true },
      );
      return;
    }
    setSyncing(true);
    setSyncProgress(0);
    setSyncElapsedSeconds(0);
    setSyncEstimatedRemainingSeconds(null);
    syncStartTimeRef.current = Date.now();

    const days: string[] = [];
    let d = new Date(desde + 'T12:00:00');
    const end = new Date(hasta + 'T12:00:00');
    while (d <= end) {
      days.push(d.toISOString().slice(0, 10));
      d.setDate(d.getDate() + 1);
    }
    const totalDays = days.length;
    setSyncTotalDays(totalDays);
    setSyncCurrentDay(0);

    syncElapsedIntervalRef.current = setInterval(() => {
      setSyncElapsedSeconds((prev) => prev + 1);
    }, 1000);

    const fallidos: string[] = [];
    const sinRespuesta: string[] = [];
    for (let i = 0; i < days.length; i++) {
      const day = days[i];
      try {
        const res = await apiFetch('/api/agora/closeouts/sync', {
          method: 'POST',
          body: JSON.stringify(accesoTodosLocales ? { businessDay: day } : { businessDay: day, workplaces }),
          timeoutMs: 180_000,
        });
        const data = await safeJson<{ ok?: boolean; error?: string }>(res);
        if (!res.ok || data.error) throw new Error(data.error || `Error ${res.status}`);
      } catch (e) {
        if (e instanceof Error && e.name === 'AbortError') {
          sinRespuesta.push(formatBusinessDayLabel(day));
        } else {
          fallidos.push(`${formatBusinessDayLabel(day)}: ${e instanceof Error ? e.message : 'Error al sincronizar'}`);
        }
      }
      const completed = i + 1;
      setSyncCurrentDay(completed);
      setSyncProgress(Math.round((completed / totalDays) * 100));
      if (completed > 0 && completed < totalDays) {
        const elapsed = (Date.now() - (syncStartTimeRef.current ?? Date.now())) / 1000;
        const avgPerDay = elapsed / completed;
        const remaining = Math.ceil(avgPerDay * (totalDays - completed));
        setSyncEstimatedRemainingSeconds(remaining);
      }
    }

    if (syncElapsedIntervalRef.current) {
      clearInterval(syncElapsedIntervalRef.current);
      syncElapsedIntervalRef.current = null;
    }
    setSyncing(false);
    setSyncProgress(100);
    setSyncEstimatedRemainingSeconds(0);
    refetchCloseouts(true);
    if (fallidos.length > 0) {
      await confirmar(
        'Sincronización incompleta',
        `No se pudieron sincronizar ${fallidos.length} de ${totalDays} día(s):\n${fallidos.join('\n')}`,
        { soloAceptar: true },
      );
    }
    if (sinRespuesta.length > 0) {
      await confirmar(
        'Sincronización en curso',
        `Ágora está tardando en responder para: ${sinRespuesta.join(', ')}.\nLa sincronización continúa en el servidor. Refresca la tabla en unos minutos para ver los cierres actualizados.`,
        { soloAceptar: true },
      );
    }
  }, [refetchCloseouts, localesPermitidos, accesoTodosLocales, confirmar]);

  useEffect(() => {
    return () => {
      if (syncElapsedIntervalRef.current) {
        clearInterval(syncElapsedIntervalRef.current);
        syncElapsedIntervalRef.current = null;
      }
    };
  }, []);

  useEffect(() => { refetchCloseouts(); }, [refetchCloseouts]);

  /** Al cambiar lo que se pide, las filas marcadas pueden dejar de existir en pantalla. */
  useEffect(() => {
    setSelectedRowIds([]);
    setSelectedRowKey(null);
  }, [urlListado]);

  useEffect(() => {
    const id = setInterval(() => {
      if (cargandoRef.current) return;
      if ((globalThis as { document?: { hidden?: boolean } }).document?.hidden) return;
      refetchCloseouts(true);
    }, REFETCH_INTERVAL_MS);
    return () => clearInterval(id);
  }, [refetchCloseouts]);

  useEffect(() => {
    apiFetch('/api/locales')
      .then((res) => safeJson<{ locales?: LocalItem[] }>(res))
      .then((data) => setLocales(data.locales || []))
      .catch(() => setLocales([]));
  }, []);

  useEffect(() => {
    apiFetch('/api/agora/formas-pago')
      .then((res) => safeJson<{ formas?: FormaPago[] }>(res))
      .then((data) => setFormasPago(Array.isArray(data.formas) ? data.formas : []))
      .catch(() => setFormasPago([]));
  }, []);

  useEffect(() => {
    apiFetch('/api/agora/sale-centers')
      .then((res) => safeJson<{ saleCenters?: { Id?: number; Nombre?: string; Local?: string; Activo?: boolean }[] }>(res))
      .then((data) => setSaleCenters(data.saleCenters || []))
      .catch(() => setSaleCenters([]));
  }, []);

  const DEBOUNCE_MS = 250;
  useEffect(() => {
    const t = setTimeout(() => setFiltroBusqueda(filtroBusquedaInput), DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [filtroBusquedaInput]);

  const agoraCodeToNombre = useMemo(() => {
    const map: Record<string, string> = {};
    for (const loc of locales) {
      const code = String(loc.agoraCode ?? loc.AgoraCode ?? '').trim();
      const nombre = String(loc.nombre ?? loc.Nombre ?? '').trim();
      if (code) map[code] = nombre || '—';
    }
    return map;
  }, [locales]);

  const posIdToNombre = useMemo(() => {
    const map: Record<string, string> = {};
    for (const sc of saleCenters) {
      if (sc.Id != null) map[String(sc.Id)] = String(sc.Nombre ?? '').trim() || '—';
    }
    return map;
  }, [saleCenters]);

  const saleCentersPorLocal = useMemo(() => {
    if (!formLocal.trim()) return saleCenters.filter((sc) => sc.Activo !== false);
    const localName = String(agoraCodeToNombre[formLocal.trim()] ?? '').trim();
    return saleCenters.filter((sc) => {
      if (sc.Activo === false) return false;
      const scLocal = String(sc.Local ?? '').trim();
      return scLocal === localName;
    });
  }, [saleCenters, formLocal, agoraCodeToNombre]);

  const saleCentersPorFiltroLocal = useMemo(() => {
    if (!filtroLocal.trim()) return [];
    const localName = String(agoraCodeToNombre[filtroLocal.trim()] ?? '').trim();
    return saleCenters.filter((sc) => {
      if (sc.Activo === false) return false;
      return String(sc.Local ?? '').trim() === localName;
    });
  }, [saleCenters, filtroLocal, agoraCodeToNombre]);

  useEffect(() => {
    setFiltroTpvIds(new Set());
  }, [filtroLocal]);

  useEffect(() => {
    setCurrentPage(1);
  }, [filtroLocales, filtroTpvIds, filtroDiasSemana, filtroFechaDesde, filtroFechaHasta, filtroBusqueda, soloConFacturacion]);

  const toggleFiltroTpv = useCallback((tpvId: string) => {
    setFiltroTpvIds((prev) => {
      const next = new Set(prev);
      if (next.has(tpvId)) next.delete(tpvId);
      else next.add(tpvId);
      return next;
    });
  }, []);

  const toggleFiltroDiaSemana = useCallback((diaId: number) => {
    setFiltroDiasSemana((prev) => {
      const next = new Set(prev);
      if (next.has(diaId)) next.delete(diaId);
      else next.add(diaId);
      return next;
    });
  }, []);

  /** Vuelve a los valores por defecto: los dos meses en curso y todos los locales. */
  const limpiarFiltrosPanel = useCallback(() => {
    const porDefecto = rangoDosMesesEnCurso(fechaJornadaNegocioIso());
    setFiltroFechaDesde(porDefecto.desde);
    setFiltroFechaHasta(porDefecto.hasta);
    setFiltroLocales([]);
    setFiltroTpvIds(new Set());
    setFiltroDiasSemana(new Set());
  }, []);

  useEffect(() => {
    if (formLocal && formPosId && !saleCentersPorLocal.some((sc) => String(sc.Id) === formPosId)) {
      setFormPosId('');
      setFormPosName('');
    }
  }, [formLocal, saleCentersPorLocal, formPosId]);

  /** Orden por grupo (canónico o nombre) según el maestro Igp_FormasPago. */
  const ordenFormasPago = useMemo(() => {
    const map: Record<string, number> = {};
    for (const f of formasPago) {
      if (f.activo === false) continue;
      const grupo = (f.canonico && String(f.canonico).trim()) || String(f.nombre ?? '').trim();
      if (!grupo) continue;
      const o = Number(f.orden ?? 99);
      if (map[grupo] == null || o < map[grupo]) map[grupo] = o;
    }
    return map;
  }, [formasPago]);

  const paymentCols = useMemo(
    () => getUniquePaymentMethods(closeoutsPermitidos, ordenFormasPago),
    [closeoutsPermitidos, ordenFormasPago],
  );
  const columnas = useMemo(() => {
    const base = ['__sel', 'BusinessDay', 'DiaSemana', 'Local', 'PosName', 'InvoicePayments'];
    const dates = ['OpenDate', 'CloseDate', 'updatedAt'];
    const rest = ['GrossAmount', 'NetAmount', 'VatAmount', 'SurchargeAmount', 'PK', 'SK', 'Number', 'WorkplaceId', 'PosId', 'Documents', 'TicketPayments', 'DeliveryNotePayments', 'SalesOrderPayments', 'createdAt', 'source'];
    return [...base, ...paymentCols, ...dates, ...rest];
  }, [paymentCols]);

  const closeoutsFiltrados = useMemo(() => {
    let list = closeoutsPermitidos;
    if (filtroLocales.length > 0) {
      const codigos = new Set(filtroLocales);
      list = list.filter((i) => codigos.has(String(i.PK ?? i.pk ?? '').trim()));
    }
    if (filtroLocal && filtroTpvIds.size > 0) {
      list = list.filter((i) => filtroTpvIds.has(String(i.PosId ?? i.posId ?? '')));
    }
    if (filtroDiasSemana.size > 0) {
      list = list.filter((i) => {
        const dia = getDiaSemanaId(getBusinessDay(i));
        return dia !== null && filtroDiasSemana.has(dia);
      });
    }
    const desde = filtroFechaDesde.trim();
    const hasta = filtroFechaHasta.trim();
    if (desde && /^\d{4}-\d{2}-\d{2}$/.test(desde)) {
      list = list.filter((i) => {
        const bd = getBusinessDay(i);
        return bd >= desde;
      });
    }
    if (hasta && /^\d{4}-\d{2}-\d{2}$/.test(hasta)) {
      list = list.filter((i) => {
        const bd = getBusinessDay(i);
        return bd <= hasta;
      });
    }
    const q = filtroBusqueda.trim().toLowerCase();
    if (q) {
      list = list.filter((item) => {
        const pk = String(item.PK ?? item.pk ?? '').trim();
        const bd = getBusinessDay(item);
        const pos = item.PosName ?? item.posName ?? item.PosId ?? item.posId ?? '';
        const num = item.Number ?? item.number ?? '';
        const gross = getAmounts(item)?.GrossAmount ?? getAmounts(item)?.grossAmount ?? '';
        const local = agoraCodeToNombre[pk] ?? '';
        const searchStr = `${pk} ${bd} ${pos} ${num} ${gross} ${local}`.toLowerCase();
        return searchStr.includes(q);
      });
    }
    if (soloConFacturacion) {
      list = list.filter((item) => getInvoicePaymentsTotal(item) > 0);
    }
    list = [...list].sort((a, b) => {
      const bdA = getBusinessDay(a);
      const bdB = getBusinessDay(b);
      const cmpBd = bdB.localeCompare(bdA);
      if (cmpBd !== 0) return cmpBd;
      const localA = agoraCodeToNombre[String(a.PK ?? a.pk ?? '')] ?? String(a.PK ?? a.pk ?? '');
      const localB = agoraCodeToNombre[String(b.PK ?? b.pk ?? '')] ?? String(b.PK ?? b.pk ?? '');
      return localA.localeCompare(localB);
    });
    return list;
  }, [closeoutsPermitidos, filtroBusqueda, filtroLocales, filtroLocal, filtroTpvIds, filtroDiasSemana, filtroFechaDesde, filtroFechaHasta, soloConFacturacion, agoraCodeToNombre]);

  const { paginatedList, totalPages, totalCount, effectivePage } = useMemo(() => {
    const total = closeoutsFiltrados.length;
    const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    const page = Math.max(1, Math.min(currentPage, pages));
    const start = (page - 1) * PAGE_SIZE;
    const paginatedList = closeoutsFiltrados.slice(start, start + PAGE_SIZE);
    return { paginatedList, totalPages: pages, totalCount: total, effectivePage: page };
  }, [closeoutsFiltrados, currentPage]);

  const selectedItem = useMemo(() => {
    if (!selectedRowKey) return null;
    return closeoutsFiltrados.find((item) => stableRowId(item) === selectedRowKey) ?? null;
  }, [selectedRowKey, closeoutsFiltrados]);

  const canDeleteSelection = selectedRowIds.length > 0 || !!selectedItem;

  const openAddModal = useCallback(() => {
    setFormBusinessDay(fechaJornadaNegocioIso());
    setFormLocal('');
    setFormPosId('');
    setFormPosName('');
    setFormNumber('1');
    const init: Record<string, string> = {};
    for (const m of KNOWN_PAYMENT_ORDER) init[m] = '';
    setFormPayments(init);
    setFormError(null);
    setEditingItem(null);
    setShowFormModal(true);
  }, []);

  const openEditModalForItem = useCallback((item: CloseOut) => {
    const bd = getBusinessDay(item);
    setFormBusinessDay(bd && /^\d{4}-\d{2}-\d{2}$/.test(bd) ? bd : '');
    setFormLocal(String(item.PK ?? item.pk ?? ''));
    setFormPosId(String(item.PosId ?? item.posId ?? ''));
    setFormPosName(String(item.PosName ?? item.posName ?? ''));
    setFormNumber(String(item.Number ?? item.number ?? '1'));
    const arr = item.InvoicePayments ?? item.invoicePayments;
    const payments: Record<string, string> = {};
    for (const m of KNOWN_PAYMENT_ORDER) payments[m] = '';
    if (Array.isArray(arr)) {
      for (const p of arr) {
        const name = normalizePaymentName(String(p?.MethodName ?? (p as { methodName?: string }).methodName ?? '').trim() || 'Sin nombre');
        const amt = Number(p?.Amount ?? (p as { amount?: number }).amount ?? 0) || 0;
        if (name && name !== 'Sin nombre') {
          const prev = parseFloat(payments[name] || '0') || 0;
          payments[name] = String(prev + amt);
        }
      }
    }
    setFormPayments(payments);
    setFormError(null);
    setEditingItem(item);
    setShowFormModal(true);
  }, []);

  const openEditModal = useCallback(() => {
    if (selectedItem) openEditModalForItem(selectedItem);
  }, [selectedItem, openEditModalForItem]);

  const handleRowPress = useCallback((rowKey: string, item: CloseOut) => {
    const now = Date.now();
    const last = lastRowTapRef.current;
    if (puedeEditar && last?.rowKey === rowKey && now - last.time < DOUBLE_TAP_MS) {
      lastRowTapRef.current = null;
      setSelectedRowKey(rowKey);
      openEditModalForItem(item);
      return;
    }
    lastRowTapRef.current = { rowKey, time: now };
    setSelectedRowKey((prev) => (prev === rowKey ? null : rowKey));
  }, [openEditModalForItem, puedeEditar]);

  const toggleRowSelected = useCallback((rowId: string) => {
    setSelectedRowIds((prev) => (prev.includes(rowId) ? prev.filter((id) => id !== rowId) : [...prev, rowId]));
  }, []);

  const toggleSelectAllOnPage = useCallback(() => {
    setSelectedRowIds((prev) => {
      const ids = paginatedList.map((item) => stableRowId(item));
      if (ids.length === 0) return prev;
      const allOn = ids.every((id) => prev.includes(id));
      if (allOn) return prev.filter((id) => !ids.includes(id));
      const set = new Set(prev);
      for (const id of ids) set.add(id);
      return Array.from(set);
    });
  }, [paginatedList]);

  const handleBulkShiftDayBack = useCallback(async () => {
    const items = selectedRowIds.map((id) => findCloseoutByRowId(id, closeoutsPermitidos)).filter(Boolean) as CloseOut[];
    if (items.length === 0) {
      await confirmar('Selección', 'Marca al menos un cierre con la casilla de la izquierda.', { soloAceptar: true });
      return;
    }
    setShiftSaving(true);
    try {
      // El día de destino puede estar fuera del rango cargado: se pide al servidor.
      const destinos = new Map<string, { pk: string; dia: string }>();
      for (const item of items) {
        const dia = subtractOneDayISO(getBusinessDay(item));
        const pk = String(item.PK ?? item.pk ?? '').trim();
        if (dia && pk) destinos.set(`${pk}|${dia}`, { pk, dia });
      }
      let enDestino: CloseOut[] = [];
      try {
        const listas = await Promise.all([...destinos.values()].map((d) => cargarCierresDelDia(d.dia, d.pk)));
        enDestino = listas.flat();
      } catch (e) {
        console.error('[cierres-teoricos] comprobación del día de destino', e);
        await confirmar(
          'No se puede retroceder la fecha',
          'No se pudo comprobar si el día de destino está libre. Inténtalo de nuevo.',
          { soloAceptar: true },
        );
        return;
      }
      const err = checkShiftDayCollisions(items, enDestino);
      if (err) {
        await confirmar('No se puede retroceder la fecha', err, { soloAceptar: true });
        return;
      }
      // Del día más antiguo al más reciente, para no pisar a otro cierre marcado.
      for (const item of ordenarParaRetroceder(items)) {
        const newBd = subtractOneDayISO(getBusinessDay(item));
        if (!newBd) throw new Error('Fecha inválida');
        const body = buildPutBodyFromItem(item, newBd, agoraCodeToNombre);
        const res = await apiFetch('/api/agora/closeouts', {
          method: 'PUT',
          body: JSON.stringify(body),
        });
        const data = await safeJson<{ ok?: boolean; error?: string }>(res);
        if (data.error) throw new Error(data.error);
      }
      setSelectedRowIds([]);
      setSelectedRowKey(null);
      refetchCloseouts(true);
    } catch (e) {
      await confirmar('Error', e instanceof Error ? e.message : 'No se pudo actualizar', { soloAceptar: true });
    } finally {
      setShiftSaving(false);
    }
  }, [selectedRowIds, closeoutsPermitidos, agoraCodeToNombre, refetchCloseouts, cargarCierresDelDia, confirmar]);

  const openDeleteModal = useCallback(async () => {
    if (selectedRowIds.length > 0) {
      const items = selectedRowIds.map((id) => findCloseoutByRowId(id, closeoutsPermitidos)).filter(Boolean) as CloseOut[];
      if (items.length === 0) {
        await confirmar('Selección', 'No se encontraron los registros marcados. Actualiza la lista e inténtalo de nuevo.', { soloAceptar: true });
        return;
      }
      setDeletingItems(items);
      setFormError(null);
      setShowDeleteModal(true);
      return;
    }
    if (selectedItem) {
      setDeletingItems([selectedItem]);
      setFormError(null);
      setShowDeleteModal(true);
    }
  }, [selectedRowIds, closeoutsPermitidos, selectedItem, confirmar]);

  const handleSaveForm = useCallback(async () => {
    const bd = formBusinessDay.trim();
    const pk = formLocal.trim();
    if (!bd || !/^\d{4}-\d{2}-\d{2}$/.test(bd) || !pk) {
      setFormError('Indica una fecha válida (dd/mm/aaaa) y local');
      return;
    }
    const invoicePayments = formPaymentMethods
      .map((method) => {
        const v = formPayments[method];
        const n = v ? parseFloat(String(v).replace(',', '.')) : 0;
        return { MethodName: method, Amount: Number.isNaN(n) ? 0 : n };
      })
      .filter((p) => p.Amount > 0);
    const grossNum = invoicePayments.reduce((s, p) => s + p.Amount, 0);
    setSaving(true);
    setFormError(null);
    try {
      if (editingItem) {
        const editPk = String(editingItem.PK ?? editingItem.pk ?? '').trim();
        // Si cambia la clave (fecha, TPV o número), el servidor mueve el cierre y pisaría al que
        // ya esté en el destino, que puede estar fuera del rango cargado: se comprueba antes.
        const nuevoSk = buildSkForCloseout(bd, { PosId: formPosId.trim() || null, Number: formNumber.trim() || '1' });
        if (nuevoSk !== String(editingItem.SK ?? editingItem.sk ?? '').trim()) {
          let enDestino: CloseOut[];
          try {
            enDestino = await cargarCierresDelDia(bd, editPk);
          } catch (e) {
            console.error('[cierres-teoricos] comprobación del día de destino', e);
            setFormError('No se pudo comprobar si el día de destino está libre. Inténtalo de nuevo.');
            return;
          }
          const choque = checkEditCollision(editingItem, editPk, nuevoSk, enDestino);
          if (choque) {
            setFormError(choque);
            return;
          }
        }
        const res = await apiFetch('/api/agora/closeouts', {
          method: 'PUT',
          body: JSON.stringify({
            PK: editPk,
            SK: editingItem.SK ?? editingItem.sk,
            BusinessDay: bd,
            WorkplaceName: agoraCodeToNombre[editPk] ?? editPk,
            PosId: formPosId.trim() || null,
            PosName: formPosName.trim() || null,
            Number: formNumber.trim() || '1',
            InvoicePayments: invoicePayments,
            Amounts: { GrossAmount: grossNum, NetAmount: null, VatAmount: null, SurchargeAmount: null },
          }),
        });
        const data = await safeJson<{ ok?: boolean; error?: string }>(res);
        if (data.error) throw new Error(data.error);
      } else {
        const res = await apiFetch('/api/agora/closeouts', {
          method: 'POST',
          body: JSON.stringify({
            PK: pk,
            BusinessDay: bd,
            PosId: formPosId.trim() || null,
            PosName: formPosName.trim() || null,
            Number: formNumber.trim() || '1',
            WorkplaceName: agoraCodeToNombre[pk] ?? pk,
            InvoicePayments: invoicePayments,
            GrossAmount: grossNum,
          }),
        });
        const data = await safeJson<{ ok?: boolean; error?: string }>(res);
        if (data.error) throw new Error(data.error);
      }
      setShowFormModal(false);
      refetchCloseouts(true);
    } catch (e) {
      setFormError(e instanceof Error ? e.message : 'Error al guardar');
    } finally {
      setSaving(false);
    }
  }, [formBusinessDay, formLocal, formPosId, formPosName, formNumber, formPayments, formPaymentMethods, editingItem, agoraCodeToNombre, refetchCloseouts, cargarCierresDelDia]);

  const handleDelete = useCallback(async () => {
    if (deletingItems.length === 0) return;
    const toRemove = new Set(deletingItems.map((it) => stableRowId(it)));
    setSaving(true);
    setFormError(null);
    try {
      for (const item of deletingItems) {
        const pk = String(item.PK ?? item.pk ?? '').trim();
        const sk = String(item.SK ?? item.sk ?? '').trim();
        const res = await apiFetch(`/api/agora/closeouts?PK=${encodeURIComponent(pk)}&SK=${encodeURIComponent(sk)}`, { method: 'DELETE' });
        const data = await safeJson<{ ok?: boolean; error?: string }>(res);
        if (data.error) throw new Error(data.error);
      }
      setShowDeleteModal(false);
      setDeletingItems([]);
      setSelectedRowKey(null);
      setSelectedRowIds((prev) => prev.filter((id) => !toRemove.has(id)));
      refetchCloseouts(true);
    } catch (e) {
      setFormError(e instanceof Error ? e.message : 'Error al eliminar');
    } finally {
      setSaving(false);
    }
  }, [deletingItems, refetchCloseouts]);

  const totalFacturado = useMemo(() => {
    return closeoutsFiltrados.reduce((sum, item) => {
      const arr = item.InvoicePayments ?? item.invoicePayments;
      if (!Array.isArray(arr)) return sum;
      const rowTotal = arr.reduce((s, p) => s + (Number(p?.Amount ?? (p as { amount?: number }).amount ?? 0) || 0), 0);
      return sum + rowTotal;
    }, 0);
  }, [closeoutsFiltrados]);

  useEffect(() => {
    if (currentPage > totalPages && totalPages > 0) setCurrentPage(1);
  }, [currentPage, totalPages]);

  const getValorCelda = useCallback((item: CloseOut, col: string): string => {
    if (col === '__sel') return '';
    if (col === 'DiaSemana') {
      return getDiaSemana3(getBusinessDay(item));
    }
    if (col === 'Local') {
      const pk = String(item.PK ?? item.pk ?? '').trim();
      return agoraCodeToNombre[pk] ?? '—';
    }
    if (paymentCols.includes(col)) {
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
      const nombreFromMap = posId != null ? posIdToNombre[String(posId)] : undefined;
      return (posName ?? nombreFromMap ?? posId ?? '—').toString();
    }
    const v = item[col as keyof CloseOut] ?? (item as Record<string, unknown>)[col.charAt(0).toLowerCase() + col.slice(1)];
    if (v == null || v === '') return '—';
    if (typeof v === 'object') return JSON.stringify(v).slice(0, 50) + (JSON.stringify(v).length > 50 ? '…' : '');
    return String(v);
  }, [agoraCodeToNombre, posIdToNombre, paymentCols]);

  const getHeaderLabel = (col: string): string => {
    const labels: Record<string, string> = {
      __sel: '',
      PK: 'WorkplaceId', Local: 'Local', SK: 'SK', BusinessDay: 'Business Day', DiaSemana: 'Día', Number: 'Nº',
      WorkplaceId: 'Workplace', PosId: 'TPV Id', PosName: 'TPV',
      OpenDate: 'Apertura', CloseDate: 'Cierre',
      GrossAmount: 'Bruto', NetAmount: 'Neto', VatAmount: 'IVA', SurchargeAmount: 'Recargo',
      Documents: 'Docs', InvoicePayments: 'Total facturado', TicketPayments: 'Tickets', DeliveryNotePayments: 'Albaranes', SalesOrderPayments: 'Pedidos',
      createdAt: 'Creado', updatedAt: 'Actualizado', source: 'Origen',
    };
    return labels[col] ?? col;
  };

  const isMonedaCol = (col: string) =>
    ['GrossAmount', 'NetAmount', 'VatAmount', 'SurchargeAmount'].includes(col) || paymentCols.includes(col) ||
    ['InvoicePayments', 'TicketPayments', 'DeliveryNotePayments', 'SalesOrderPayments'].includes(col);

  const exportColumnas = useMemo(() => {
    return ['BusinessDay', 'DiaSemana', 'Local', 'PosName', 'InvoicePayments', ...paymentCols];
  }, [paymentCols]);

  const buildExportRows = useCallback(() => {
    return closeoutsFiltrados.map((item) => {
      const row: Record<string, string> = {};
      for (const col of exportColumnas) {
        row[getHeaderLabel(col)] = getValorCelda(item, col);
      }
      return row;
    });
  }, [closeoutsFiltrados, exportColumnas, getValorCelda]);

  const handleExportExcel = useCallback(() => {
    setShowDownloadMenu(false);
    const rows = buildExportRows();
    const ws = XLSX.utils.json_to_sheet(rows);

    const MONEY_W = 16;
    const colWidthMap: Record<string, number> = {
      BusinessDay: 12, DiaSemana: 5, Local: 18, PosName: 12,
      InvoicePayments: MONEY_W,
    };
    // Las columnas de método de pago (dinámicas) usan ancho de moneda.
    ws['!cols'] = exportColumnas.map((col) => ({
      wch: colWidthMap[col] ?? (paymentCols.includes(col) ? MONEY_W : 14),
    }));

    const boldCols = new Set([2, 4]);
    const headerBold = { font: { bold: true, color: { rgb: 'FFFFFF' } }, fill: { fgColor: { rgb: '0EA5E9' } } };
    const boldStyle = { font: { bold: true } };
    const range = XLSX.utils.decode_range(ws['!ref'] ?? 'A1');

    for (let c = range.s.c; c <= range.e.c; c++) {
      const headerAddr = XLSX.utils.encode_cell({ r: 0, c });
      if (ws[headerAddr]) ws[headerAddr].s = headerBold;
    }

    for (let r = range.s.r + 1; r <= range.e.r; r++) {
      for (const ci of boldCols) {
        const addr = XLSX.utils.encode_cell({ r, c: ci });
        if (ws[addr]) ws[addr].s = boldStyle;
      }
    }

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Cierres Teóricos');
    XLSX.writeFile(wb, `cierres_teoricos_${new Date().toISOString().slice(0, 10)}.xlsx`);
  }, [buildExportRows, exportColumnas, paymentCols]);

  const handleExportPDF = useCallback(async () => {
    setShowDownloadMenu(false);
    if (Platform.OS !== 'web') return;

    const g = globalThis as Record<string, unknown>;
    const loadScript = (src: string, check: () => boolean): Promise<void> =>
      new Promise((resolve, reject) => {
        if (check()) { resolve(); return; }
        const s = document.createElement('script');
        s.src = src;
        s.onload = () => resolve();
        s.onerror = () => reject(new Error(`No se pudo cargar ${src}`));
        document.head.appendChild(s);
      });

    try {
      await loadScript(
        'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',
        () => !!(g.jspdf),
      );
      await loadScript(
        'https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.4/jspdf.plugin.autotable.min.js',
        () => !!(g.jspdf_autotable),
      );
    } catch {
      alert('No se pudo cargar la librería de PDF. Comprueba tu conexión a internet.');
      return;
    }

    const jspdfNs = g.jspdf as Record<string, unknown>;
    const jsPDF = jspdfNs.jsPDF as new (opts: Record<string, string>) => Record<string, unknown>;
    const autoTableMod = g.jspdf_autotable as Record<string, unknown> | undefined;
    const autoTableFn = (autoTableMod?.default ?? autoTableMod) as
      ((doc: unknown, opts: Record<string, unknown>) => void) | undefined;

    const headers = exportColumnas.map(getHeaderLabel);
    const body = closeoutsFiltrados.map((item) =>
      exportColumnas.map((col) => getValorCelda(item, col)),
    );

    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    (doc.setFontSize as (n: number) => void)(14);
    (doc.text as (t: string, x: number, y: number) => void)('Cierres de ventas teóricas', 14, 15);
    (doc.setFontSize as (n: number) => void)(8);
    (doc.text as (t: string, x: number, y: number) => void)(
      `Generado: ${new Date().toLocaleString('es-ES')}  |  Registros: ${closeoutsFiltrados.length}  |  Total facturado: ${formatMoneda(totalFacturado)}`,
      14, 21,
    );

    const localIdx = exportColumnas.indexOf('Local');
    const totalIdx = exportColumnas.indexOf('InvoicePayments');
    const moneyW = 22;
    const columnStyles: Record<number, Record<string, unknown>> = {};
    exportColumnas.forEach((col, i) => {
      if (col === 'BusinessDay') columnStyles[i] = { cellWidth: 20 };
      else if (col === 'DiaSemana') columnStyles[i] = { cellWidth: 10 };
      else if (col === 'Local') columnStyles[i] = { cellWidth: 30, fontStyle: 'bold' };
      else if (col === 'PosName') columnStyles[i] = { cellWidth: 32 };
      else if (col === 'InvoicePayments') columnStyles[i] = { cellWidth: moneyW, fontStyle: 'bold' };
      else columnStyles[i] = { cellWidth: moneyW };
    });

    const tableOpts = {
      startY: 25,
      head: [headers],
      body,
      theme: 'grid',
      styles: { fontSize: 6, cellPadding: 1.5 },
      headStyles: { fillColor: [14, 165, 233], fontSize: 6, fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      margin: { left: 8, right: 8 },
      columnStyles,
    };

    if (typeof autoTableFn === 'function') {
      autoTableFn(doc, tableOpts);
    } else if (typeof doc.autoTable === 'function') {
      (doc.autoTable as (o: Record<string, unknown>) => void)(tableOpts);
    }

    (doc.save as (f: string) => void)(`cierres_teoricos_${new Date().toISOString().slice(0, 10)}.pdf`);
  }, [closeoutsFiltrados, exportColumnas, getValorCelda, totalFacturado]);

  const getColWidth = useCallback((col: string) => Math.min(MAX_COL_WIDTH, Math.max(MIN_COL_WIDTH, columnWidths[col] ?? DEFAULT_COL_WIDTH)), [columnWidths]);

  const resizeRef = useRef<{ col: string; startW: number; startX: number } | null>(null);
  const columnWidthsRef = useRef(columnWidths);
  columnWidthsRef.current = columnWidths;

  const startResize = useCallback((col: string, clientX: number) => {
    resizeRef.current = { col, startW: columnWidthsRef.current[col] ?? DEFAULT_COL_WIDTH, startX: clientX };
  }, []);

  const onResizeMove = useCallback((clientX: number) => {
    const r = resizeRef.current;
    if (!r) return;
    const dx = clientX - r.startX;
    const newW = Math.min(MAX_COL_WIDTH, Math.max(MIN_COL_WIDTH, r.startW + dx));
    setColumnWidths((prev) => ({ ...prev, [r.col]: newW }));
    r.startW = newW;
    r.startX = clientX;
  }, []);

  const stopResize = useCallback(() => { resizeRef.current = null; }, []);

  const handleWebResizeStart = useCallback((col: string) => (e: { nativeEvent: { clientX: number } }) => {
    startResize(col, e.nativeEvent.clientX);
    const onMove = (ev: MouseEvent) => onResizeMove(ev.clientX);
    const onUp = () => { stopResize(); (globalThis as typeof window).removeEventListener('mousemove', onMove); (globalThis as typeof window).removeEventListener('mouseup', onUp); };
    (globalThis as typeof window).addEventListener('mousemove', onMove);
    (globalThis as typeof window).addEventListener('mouseup', onUp);
  }, [startResize, onResizeMove, stopResize]);

  const resizeHandlers = useMemo(() => {
    const map: Record<string, ReturnType<typeof PanResponder.create>> = {};
    for (const col of columnas) {
      map[col] = PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (_, g) => {
          startResize(col, g.moveX);
        },
        onPanResponderMove: (_, g) => {
          onResizeMove(g.moveX);
        },
        onPanResponderRelease: stopResize,
      });
    }
    return map;
  }, [columnas, startResize, onResizeMove, stopResize]);

  // Pantalla completa solo en la primera carga; al cambiar fechas o locales, el resto de la pantalla sigue usable.
  if (loading && !primeraCargaHecha) {
    return (
      <View style={styles.container}>
        <View style={styles.headerRow}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
            <MaterialIcons name="arrow-back" size={22} color={colors.textPrimary} />
          </TouchableOpacity>
          <Text style={styles.title}>Cierres de ventas teóricas</Text>
        </View>
        <View style={styles.loadingWrap}>
        <ActivityIndicator size="large" color={colors.accent} />
          <Text style={styles.loadingText}>Cargando cierres…</Text>
        </View>
      </View>
    );
  }

  if (error && !primeraCargaHecha) {
    return (
      <View style={styles.container}>
        <View style={styles.headerRow}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
            <MaterialIcons name="arrow-back" size={22} color={colors.textPrimary} />
          </TouchableOpacity>
          <Text style={styles.title}>Cierres de ventas teóricas</Text>
        </View>
        <View style={styles.errorWrap}>
        <Text style={styles.errorText}>{error}</Text>
        <TouchableOpacity style={styles.retryBtn} onPress={() => refetchCloseouts()}>
          <MaterialIcons name="refresh" size={20} color={colors.accent} />
          <Text style={styles.retryBtnText}>Reintentar</Text>
        </TouchableOpacity>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <MaterialIcons name="arrow-back" size={22} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.title}>Cierres de ventas teóricas</Text>
      </View>

      {syncing ? (
        <View style={styles.syncBanner}>
          <ActivityIndicator size="small" color={statusColors.info.text} />
          <View style={styles.syncBannerTextWrap}>
            <Text style={styles.syncBannerTitle}>Sincronizando con Ágora…</Text>
            <View style={styles.syncProgressBarBg}>
              <View style={[styles.syncProgressBarFill, { width: `${syncProgress}%` }]} />
            </View>
            <Text style={styles.syncBannerSub}>
              {syncCurrentDay} / {syncTotalDays} días ({syncProgress}%)
              {syncEstimatedRemainingSeconds != null && syncEstimatedRemainingSeconds > 0
                ? ` · ~${formatSyncSeconds(syncEstimatedRemainingSeconds)} restantes`
                : ` · ${formatSyncSeconds(syncElapsedSeconds)} transcurridos`}
            </Text>
          </View>
        </View>
      ) : null}

      <View style={styles.toolbarRow}>
        <View style={styles.searchWrap}>
          <MaterialIcons name="search" size={18} color={colors.textMuted} style={styles.searchIcon} />
          <TextInput
            style={styles.searchInput}
            value={filtroBusquedaInput}
            onChangeText={setFiltroBusquedaInput}
            placeholder="Buscar por local, TPV, fecha…"
            placeholderTextColor={colors.textMuted}
          />
        </View>
        {puedeSincronizar ? (
          <TouchableOpacity
            style={[styles.toolbarBtn, syncing && styles.toolbarBtnDisabled]}
            onPress={() => setShowSyncModal(true)}
            disabled={syncing}
          >
            <MaterialIcons name="sync" size={16} color={colors.accent} />
            <Text style={styles.toolbarBtnText}>Sincronizar</Text>
          </TouchableOpacity>
        ) : null}
        <TouchableOpacity
          style={[styles.toolbarBtn, showFilterPanel && styles.toolbarBtnActive]}
          onPress={() => setShowFilterPanel((v) => !v)}
        >
          <MaterialIcons name="filter-list" size={16} color={showFilterPanel ? colors.surface : colors.textMuted} />
          <Text style={[styles.toolbarBtnText, showFilterPanel && styles.toolbarBtnTextActive]}>Filtro</Text>
        </TouchableOpacity>
        <View style={styles.downloadWrap}>
          <TouchableOpacity
            style={styles.toolbarBtn}
            onPress={() => setShowDownloadMenu((v) => !v)}
            disabled={closeoutsFiltrados.length === 0}
          >
            <MaterialIcons name="download" size={16} color={closeoutsFiltrados.length === 0 ? colors.textMuted : colors.accent} />
            <Text style={[styles.toolbarBtnText, closeoutsFiltrados.length === 0 && styles.toolbarBtnTextDisabled]}>Descargar</Text>
          </TouchableOpacity>
          {showDownloadMenu && (
            <>
              <Pressable style={styles.downloadOverlay} onPress={() => setShowDownloadMenu(false)} />
              <View style={styles.downloadMenu}>
                <TouchableOpacity style={styles.downloadMenuItem} onPress={handleExportExcel}>
                  <MaterialIcons name="table-chart" size={16} color={colors.success} />
                  <Text style={styles.downloadMenuText}>Excel (.xlsx)</Text>
                </TouchableOpacity>
                <View style={styles.downloadMenuDivider} />
                <TouchableOpacity style={styles.downloadMenuItem} onPress={handleExportPDF}>
                  <MaterialIcons name="picture-as-pdf" size={16} color={colors.danger} />
                  <Text style={styles.downloadMenuText}>PDF</Text>
        </TouchableOpacity>
      </View>
            </>
          )}
          </View>
        {puedeCrear ? (
          <TouchableOpacity style={styles.toolbarBtnAdd} onPress={openAddModal}>
            <MaterialIcons name="add" size={16} color={colors.surface} />
            <Text style={styles.toolbarBtnAddText}>Añadir</Text>
          </TouchableOpacity>
        ) : null}
        {puedeEditar ? (
          <TouchableOpacity
            style={[styles.toolbarBtn, !selectedItem && styles.toolbarBtnDisabled]}
            onPress={openEditModal}
            disabled={!selectedItem}
          >
            <MaterialIcons name="edit" size={16} color={selectedItem ? colors.accent : colors.textMuted} />
            <Text style={[styles.toolbarBtnText, !selectedItem && styles.toolbarBtnTextDisabled]}>Editar</Text>
          </TouchableOpacity>
        ) : null}
        {puedeBorrar ? (
          <TouchableOpacity
            style={[styles.toolbarBtn, !canDeleteSelection && styles.toolbarBtnDisabled]}
            onPress={openDeleteModal}
            disabled={!canDeleteSelection}
          >
            <MaterialIcons name="delete" size={16} color={canDeleteSelection ? colors.danger : colors.textMuted} />
            <Text style={[styles.toolbarBtnText, !canDeleteSelection && styles.toolbarBtnTextDisabled]}>Borrar</Text>
          </TouchableOpacity>
        ) : null}
        {puedeEditar ? (
          <TouchableOpacity
            style={[styles.toolbarBtn, (selectedRowIds.length === 0 || shiftSaving) && styles.toolbarBtnDisabled]}
            onPress={handleBulkShiftDayBack}
            disabled={selectedRowIds.length === 0 || shiftSaving}
          >
            {shiftSaving ? (
              <ActivityIndicator size="small" color={colors.accent} />
            ) : (
              <MaterialIcons name="today" size={16} color={selectedRowIds.length > 0 ? colors.accent : colors.textMuted} />
            )}
            <Text style={[styles.toolbarBtnText, (selectedRowIds.length === 0 || shiftSaving) && styles.toolbarBtnTextDisabled]}>
              −1 día
            </Text>
          </TouchableOpacity>
        ) : null}
      </View>

      <View style={styles.totalFacturadoBox}>
        <Text style={styles.totalFacturadoLabel}>Total facturado</Text>
        <Text style={styles.totalFacturadoValue}>{formatMoneda(totalFacturado)}</Text>
      </View>

      <View style={styles.soloFacturacionBox}>
        <View style={styles.soloFacturacionSwitchWrap}>
          <Switch
            value={soloConFacturacion}
            onValueChange={setSoloConFacturacion}
            trackColor={{ false: colors.border, true: '#86efac' }}
            thumbColor={soloConFacturacion ? colors.success : colors.textMuted}
          />
                </View>
        <Text style={styles.soloFacturacionLabel}>Mostrar solo registros con facturación</Text>
            </View>

      {showFilterPanel && (
        <View style={styles.filterPanel}>
          <View style={styles.filterRow}>
            <View style={styles.filterField}>
              <Text style={styles.filterLabel}>Desde</Text>
              <InputFecha
                valueIso={filtroFechaDesde}
                onChangeIso={setFiltroFechaDesde}
                placeholder="dd/mm/aaaa"
                style={styles.filterInput}
              />
                </View>
            <View style={styles.filterField}>
              <Text style={styles.filterLabel}>Hasta</Text>
              <InputFecha
                valueIso={filtroFechaHasta}
                onChangeIso={setFiltroFechaHasta}
                placeholder="dd/mm/aaaa"
                style={styles.filterInput}
              />
              </View>
            <TouchableOpacity style={styles.filterClearBtn} onPress={limpiarFiltrosPanel}>
              <MaterialIcons name="clear" size={14} color={colors.textMuted} />
              <Text style={styles.filterClearText}>Limpiar</Text>
            </TouchableOpacity>
                    </View>
          <View style={styles.filterRowLocal}>
            <Text style={styles.filterLabel}>Local</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterLocalesWrap} contentContainerStyle={styles.filterLocalesContent}>
          <TouchableOpacity
                style={[styles.filterChip, filtroLocales.length === 0 && styles.filterChipActive]}
                onPress={() => setFiltroLocales([])}
          >
                <Text style={[styles.filterChipText, filtroLocales.length === 0 && styles.filterChipTextActive]}>Todos</Text>
          </TouchableOpacity>
              {localesPermitidos.map((loc) => {
                const code = loc.code;
                const nombre = loc.nombre || code || '—';
                const sel = code !== '' && filtroLocales.includes(code);
                return (
          <TouchableOpacity
                    key={code || nombre}
                    style={[styles.filterChip, sel && styles.filterChipActive]}
                    onPress={() =>
                      setFiltroLocales((prev) => (prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]))
                    }
                  >
                    <Text style={[styles.filterChipText, sel && styles.filterChipTextActive]} numberOfLines={1}>
                      {nombre}
                    </Text>
          </TouchableOpacity>
                );
              })}
            </ScrollView>
        </View>
          {filtroLocal ? (
            <View style={styles.filterRowLocal}>
              <Text style={styles.filterLabel}>TPV</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterLocalesWrap} contentContainerStyle={styles.filterLocalesContent}>
                <TouchableOpacity
                  style={[styles.filterChip, filtroTpvIds.size === 0 && styles.filterChipActive]}
                  onPress={() => setFiltroTpvIds(new Set())}
                >
                  <Text style={[styles.filterChipText, filtroTpvIds.size === 0 && styles.filterChipTextActive]}>Todos</Text>
                </TouchableOpacity>
                {saleCentersPorFiltroLocal.map((sc) => {
                  const id = String(sc.Id ?? '').trim();
                  if (!id) return null;
                  const nombre = String(sc.Nombre ?? '').trim() || posIdToNombre[id] || `TPV ${id}`;
                  const sel = filtroTpvIds.has(id);
                  return (
                    <TouchableOpacity
                      key={id}
                      style={[styles.filterChip, sel && styles.filterChipActive]}
                      onPress={() => toggleFiltroTpv(id)}
                    >
                      <Text style={[styles.filterChipText, sel && styles.filterChipTextActive]} numberOfLines={1}>
                        {nombre}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            </View>
          ) : null}
          <View style={styles.filterRowLocal}>
            <Text style={styles.filterLabel}>Día de la semana</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterLocalesWrap} contentContainerStyle={styles.filterLocalesContent}>
              <TouchableOpacity
                style={[styles.filterChip, filtroDiasSemana.size === 0 && styles.filterChipActive]}
                onPress={() => setFiltroDiasSemana(new Set())}
              >
                <Text style={[styles.filterChipText, filtroDiasSemana.size === 0 && styles.filterChipTextActive]}>Todos</Text>
              </TouchableOpacity>
              {DIAS_FILTRO.map((dia) => {
                const sel = filtroDiasSemana.has(dia.id);
                return (
                  <TouchableOpacity
                    key={dia.id}
                    style={[styles.filterChip, sel && styles.filterChipActive]}
                    onPress={() => toggleFiltroDiaSemana(dia.id)}
                  >
                    <Text style={[styles.filterChipText, sel && styles.filterChipTextActive]}>{dia.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        </View>
      )}

      <Modal visible={showSyncModal} transparent animationType="fade">
        <Pressable style={styles.modalOverlay} onPress={() => setShowSyncModal(false)}>
          <Pressable style={styles.modalContent} onPress={(e) => e.stopPropagation()}>
            <Text style={styles.modalTitle}>Sincronizar cierres</Text>
            <Text style={styles.modalSubtitle}>Actualiza los datos desde Ágora entre las fechas seleccionadas</Text>
            <Text style={styles.filterLabel}>Fecha desde</Text>
            <InputFecha
              valueIso={syncFechaDesde}
              onChangeIso={setSyncFechaDesde}
              placeholder="dd/mm/aaaa"
              style={styles.filterInput}
              editable={!syncing}
            />
            <Text style={styles.filterLabel}>Fecha hasta</Text>
            <InputFecha
              valueIso={syncFechaHasta}
              onChangeIso={setSyncFechaHasta}
              placeholder="dd/mm/aaaa"
              style={styles.filterInput}
              editable={!syncing}
            />
            <Text style={styles.modalHint}>
              Puedes cerrar este cuadro: la sincronización continúa en segundo plano y verás el progreso arriba.
            </Text>
            <View style={styles.modalActions}>
              <TouchableOpacity style={[styles.modalBtn, styles.modalBtnCancel]} onPress={() => setShowSyncModal(false)}>
                <Text style={styles.modalBtnCancelText}>Cerrar</Text>
              </TouchableOpacity>
                <TouchableOpacity
                style={[styles.modalBtn, styles.modalBtnPrimary, syncing && styles.toolbarBtnDisabled]}
                  onPress={() => {
                  const desde = syncFechaDesde.trim();
                  const hasta = syncFechaHasta.trim();
                  if (
                    desde &&
                    hasta &&
                    /^\d{4}-\d{2}-\d{2}$/.test(desde) &&
                    /^\d{4}-\d{2}-\d{2}$/.test(hasta) &&
                    desde <= hasta
                  ) {
                    setShowSyncModal(false);
                    syncRangoFechas(desde, hasta);
                  }
                }}
                disabled={syncing}
              >
                {syncing ? (
                  <ActivityIndicator size="small" color={colors.surface} />
                ) : (
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <MaterialIcons name="sync" size={18} color={colors.surface} />
                    <Text style={[styles.modalBtnPrimaryText, { marginLeft: 6 }]}>Sincronizar</Text>
                  </View>
                )}
                </TouchableOpacity>
              </View>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal visible={showFormModal} transparent animationType="fade">
        <Pressable style={styles.modalOverlay} onPress={() => !saving && setShowFormModal(false)}>
          <Pressable style={styles.modalContent} onPress={(e) => e.stopPropagation()}>
            <ScrollView style={styles.formModalScroll} showsVerticalScrollIndicator>
            <Text style={styles.modalTitle}>{editingItem ? 'Editar cierre' : 'Añadir cierre'}</Text>
            {formError ? <Text style={styles.formError}>{formError}</Text> : null}
            <Text style={styles.filterLabel}>Fecha negocio</Text>
            <InputFecha
              valueIso={formBusinessDay}
              onChangeIso={setFormBusinessDay}
              placeholder="dd/mm/aaaa"
              style={styles.filterInput}
              editable={!saving}
            />
            <Text style={styles.filterLabel}>Local</Text>
            <SelectorDesplegable
              style={styles.formSelectWrap}
              icono="store"
              iconoLista="store"
              tituloLista="Selecciona un local"
              placeholder="Selecciona un local"
              disabled={!!editingItem}
              buscador
              buscadorPlaceholder="Buscar local…"
              valorId={formLocal}
              opciones={localesPermitidos.map((loc) => ({
                id: loc.code,
                titulo: loc.nombre || loc.code || '—',
                icono: 'store' as const,
              }))}
              onSeleccionar={(code) => setFormLocal(code)}
            />
            <Text style={styles.filterLabel}>TPV</Text>
            <SelectorDesplegable
              style={styles.formSelectWrap}
              icono="point-of-sale"
              iconoLista="point-of-sale"
              tituloLista="Selecciona un TPV"
              placeholder={
                !formLocal
                  ? 'Selecciona un local primero'
                  : saleCentersPorLocal.length === 0
                    ? 'No hay TPVs activos para este local'
                    : 'Selecciona un TPV'
              }
              disabled={!!editingItem || !formLocal}
              vacioTexto="No hay TPVs activos para este local."
              valorId={formPosId}
              opciones={[
                { id: '', titulo: 'Ninguno' },
                ...saleCentersPorLocal.map((sc) => {
                  const id = sc.Id != null ? String(sc.Id) : '';
                  const nombre = String(sc.Nombre ?? '').trim() || id || '—';
                  return { id, titulo: `${nombre} (${id})`, icono: 'point-of-sale' as const };
                }),
              ]}
              onSeleccionar={(id) => {
                if (!id) { setFormPosId(''); setFormPosName(''); return; }
                const sc = saleCentersPorLocal.find((s) => String(s.Id) === id);
                setFormPosId(id);
                setFormPosName(String(sc?.Nombre ?? '').trim() || id);
              }}
            />
            <Text style={styles.filterLabel}>Número</Text>
            <TextInput style={styles.filterInput} value={formNumber} onChangeText={setFormNumber} placeholder="1" placeholderTextColor={colors.textMuted} editable={!saving && !editingItem} />
            <Text style={styles.filterLabel}>Formas de pago (€)</Text>
            {formPaymentMethods.map((method) => (
              <View key={method} style={styles.formPaymentRow}>
                <Text style={styles.formPaymentLabel}>{method}</Text>
                    <TextInput
                  style={styles.formPaymentInput}
                  value={formPayments[method] ?? ''}
                  onChangeText={(t) => setFormPayments((p) => ({ ...p, [method]: t }))}
                  placeholder="0"
                      placeholderTextColor={colors.textMuted}
                  keyboardType="decimal-pad"
                  editable={!saving}
                    />
                  </View>
            ))}
            <View style={styles.formTotalRow}>
              <Text style={styles.formTotalLabel}>Total facturado</Text>
              <Text style={styles.formTotalValue}>{formatMoneda(formTotalGross)}</Text>
                </View>
            </ScrollView>
            <View style={styles.modalActions}>
              <TouchableOpacity style={[styles.modalBtn, styles.modalBtnCancel]} onPress={() => !saving && setShowFormModal(false)} disabled={saving}>
                <Text style={styles.modalBtnCancelText}>Cancelar</Text>
                </TouchableOpacity>
              <TouchableOpacity style={[styles.modalBtn, styles.modalBtnPrimary, saving && styles.toolbarBtnDisabled]} onPress={handleSaveForm} disabled={saving}>
                {saving ? <ActivityIndicator size="small" color={colors.surface} /> : <Text style={styles.modalBtnPrimaryText}>Guardar</Text>}
                    </TouchableOpacity>
                  </View>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal visible={showDeleteModal} transparent animationType="fade">
        <Pressable style={styles.modalOverlay} onPress={() => !saving && (setShowDeleteModal(false), setDeletingItems([]))}>
          <Pressable style={styles.modalContent} onPress={(e) => e.stopPropagation()}>
            <Text style={styles.modalTitle}>
              {deletingItems.length > 1 ? 'Eliminar cierres' : 'Eliminar cierre'}
            </Text>
            <Text style={styles.modalSubtitle}>
              {deletingItems.length === 0
                ? ''
                : deletingItems.length === 1
                  ? `¿Eliminar el registro de ${agoraCodeToNombre[String(deletingItems[0].PK ?? deletingItems[0].pk ?? '')] ?? deletingItems[0].PK} del ${formatBusinessDayLabel(getBusinessDay(deletingItems[0]))}?`
                  : `¿Eliminar ${deletingItems.length} registros seleccionados? Esta acción no se puede deshacer.`}
            </Text>
            {formError ? <Text style={styles.formError}>{formError}</Text> : null}
            <View style={styles.modalActions}>
              <TouchableOpacity style={[styles.modalBtn, styles.modalBtnCancel]} onPress={() => !saving && (setShowDeleteModal(false), setDeletingItems([]))} disabled={saving}>
                <Text style={styles.modalBtnCancelText}>Cancelar</Text>
                </TouchableOpacity>
              <TouchableOpacity style={[styles.modalBtn, styles.modalBtnDanger, saving && styles.toolbarBtnDisabled]} onPress={handleDelete} disabled={saving}>
                {saving ? <ActivityIndicator size="small" color={colors.surface} /> : <Text style={styles.modalBtnPrimaryText}>Eliminar</Text>}
                </TouchableOpacity>
                </View>
          </Pressable>
        </Pressable>
      </Modal>

      {rangoError ? <Text style={styles.avisoRango}>{rangoError}</Text> : null}
      {error ? (
        <View style={styles.avisoError}>
          <Text style={[styles.errorText, styles.avisoErrorTexto]}>{error}</Text>
          <TouchableOpacity style={styles.retryBtn} onPress={() => refetchCloseouts()}>
            <MaterialIcons name="refresh" size={20} color={colors.accent} />
            <Text style={styles.retryBtnText}>Reintentar</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      <View style={styles.infoRow}>
        {loading ? (
          <View style={styles.cargandoRango}>
            <ActivityIndicator size="small" color={colors.accent} />
            <Text style={styles.infoLine}>Cargando cierres…</Text>
          </View>
        ) : (
          <Text style={styles.infoLine}>
            {totalCount === 0
              ? 'No hay cierres en el rango elegido. Se sincronizan automáticamente cada 2 min desde Ágora.'
              : `${totalCount} cierre${totalCount !== 1 ? 's' : ''} (ordenado por Business Day, más reciente primero; luego por local). Casillas: selección múltiple.${puedeEditar ? ' Doble clic en una fila para editar.' : ''}`}
          </Text>
        )}
        {totalCount > PAGE_SIZE && (
          <View style={styles.pagination}>
                <TouchableOpacity
              style={[styles.pageBtn, effectivePage <= 1 && styles.pageBtnDisabled]}
              onPress={() => setCurrentPage((p) => Math.max(1, p - 1))}
              disabled={effectivePage <= 1}
            >
              <MaterialIcons name="chevron-left" size={20} color={effectivePage <= 1 ? colors.textMuted : colors.textPrimary} />
              <Text style={[styles.pageBtnText, effectivePage <= 1 && styles.pageBtnTextDisabled]}>Anterior</Text>
                </TouchableOpacity>
            <Text style={styles.pageInfo}>
              Página {effectivePage} de {totalPages}
            </Text>
                <TouchableOpacity
              style={[styles.pageBtn, effectivePage >= totalPages && styles.pageBtnDisabled]}
              onPress={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              disabled={effectivePage >= totalPages}
            >
              <Text style={[styles.pageBtnText, effectivePage >= totalPages && styles.pageBtnTextDisabled]}>Siguiente</Text>
              <MaterialIcons name="chevron-right" size={20} color={effectivePage >= totalPages ? colors.textMuted : colors.textPrimary} />
                </TouchableOpacity>
              </View>
        )}
            </View>

      <ScrollView horizontal style={styles.tableScroll} showsHorizontalScrollIndicator>
        <View style={styles.tableWrapper}>
          <View style={styles.headerRowTable}>
            {columnas.map((col) => (
              <View key={col} style={[styles.cellHeader, isMonedaCol(col) && styles.cellRight, { width: getColWidth(col) }]}>
                {col === '__sel' ? (
                  <TouchableOpacity
                    onPress={toggleSelectAllOnPage}
                    style={styles.headerCheckboxWrap}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    accessibilityLabel="Seleccionar todos en esta página"
                  >
                    <MaterialIcons
                      name={
                        paginatedList.length > 0 && paginatedList.every((it) => selectedRowIds.includes(stableRowId(it)))
                          ? 'check-box'
                          : 'check-box-outline-blank'
                      }
                      size={18}
                      color={colors.textMuted}
                    />
                </TouchableOpacity>
                ) : (
                  <Text style={styles.cellHeaderText} numberOfLines={1}>
                    {getHeaderLabel(col)}
                  </Text>
                )}
                <View
                  style={[styles.resizeHandle, Platform.OS === 'web' && (styles.resizeHandleWeb as object)]}
                  {...(Platform.OS === 'web' ? { onMouseDown: handleWebResizeStart(col) } : (resizeHandlers[col]?.panHandlers || {}))}
                >
                  <View style={styles.resizeLine} />
              </View>
                </View>
                ))}
              </View>
          <ScrollView style={styles.tableInner} showsVerticalScrollIndicator>
            <View style={styles.table}>
              {paginatedList.length === 0 ? (
                <View style={styles.emptyRow}>
                  <Text style={styles.emptyText}>
                    {closeoutsPermitidos.length === 0 ? 'No hay cierres en el rango elegido' : 'Ningún resultado con el filtro'}
                  </Text>
                </View>
              ) : (
                paginatedList.map((item, idx) => {
                  const rowKey = stableRowId(item);
                  const isSelected = selectedRowKey === rowKey;
                  return (
                    <Pressable
                      key={`${rowKey}-${idx}`}
                      style={[styles.dataRow, isSelected && styles.dataRowSelected]}
                      onPress={() => handleRowPress(rowKey, item)}
                    >
                      {columnas.map((col) => {
                        if (col === '__sel') {
                          const rid = stableRowId(item);
                          const checked = selectedRowIds.includes(rid);
                  return (
                    <TouchableOpacity
                              key={col}
                              style={[styles.cell, styles.selCell, { width: getColWidth(col) }]}
                              onPress={(e) => {
                                if (Platform.OS === 'web') (e as { stopPropagation?: () => void }).stopPropagation?.();
                                toggleRowSelected(rid);
                              }}
                              hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                              accessibilityLabel={checked ? 'Desmarcar fila' : 'Marcar fila'}
                            >
                              <MaterialIcons
                                name={checked ? 'check-box' : 'check-box-outline-blank'}
                                size={18}
                                color={checked ? colors.accent : colors.textMuted}
                              />
                    </TouchableOpacity>
                  );
                        }
                        const valor = getValorCelda(item, col);
                        return (
                          <CellWithTooltip
                            key={col}
                            fullText={String(valor ?? '')}
                            cellStyle={[isMonedaCol(col) && styles.cellRight, { width: getColWidth(col) }]}
                            textStyle={[styles.cellText, col === 'InvoicePayments' && styles.cellBold]}
                          />
                        );
                      })}
                    </Pressable>
                  );
                })
              )}
              </View>
          </ScrollView>
            </View>
      </ScrollView>
      {ConfirmarView}
    </View>
  );
}

/** Entre radius.sm (6) y radius.md (10). */
const RADIO_MEDIO = 8;

const styles = StyleSheet.create({
  container: { flex: 1, padding: 10, backgroundColor: colors.surface },
  headerRow: { flexDirection: 'row', alignItems: 'center', marginBottom: SPACING.md, gap: SPACING.sm },
  backBtn: { padding: SPACING.xs },
  title: { fontSize: 17, fontFamily: fontFamily.semibold, fontWeight: typography.boton.fontWeight, color: colors.textStrong, letterSpacing: -0.3 },
  toolbarRow: { flexDirection: 'row', alignItems: 'center', marginBottom: SPACING.sm, gap: SPACING.sm, position: 'relative', zIndex: 100 },
  searchWrap: { flex: 1, flexDirection: 'row', alignItems: 'center', backgroundColor: colors.bg, borderRadius: RADIO_MEDIO, paddingHorizontal: 10 },
  searchIcon: { marginRight: 6 },
  searchInput: { flex: 1, paddingVertical: SPACING.sm, fontFamily: fontFamily.regular, fontSize: fontSizes[13], color: colors.textPrimary },
  toolbarBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6, paddingHorizontal: 10, backgroundColor: colors.bg, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border },
  toolbarBtnDisabled: { opacity: 0.6 },
  toolbarBtnActive: { backgroundColor: colors.accent, borderColor: colors.accent },
  toolbarBtnText: { fontSize: typography.etiqueta.fontSize, color: colors.textMuted, fontFamily: fontFamily.medium, fontWeight: typography.nav.fontWeight },
  toolbarBtnTextActive: { color: colors.surface },
  toolbarBtnTextDisabled: { color: colors.textMuted },
  downloadWrap: { position: 'relative', zIndex: 50 },
  downloadOverlay: { position: 'fixed' as 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 49 },
  downloadMenu: {
    position: 'absolute',
    top: '100%',
    left: 0,
    marginTop: SPACING.xs,
    backgroundColor: colors.surface,
    borderRadius: RADIO_MEDIO,
    borderWidth: 1,
    borderColor: colors.border,
    minWidth: 150,
    zIndex: 100,
    ...(Platform.OS === 'web' && { boxShadow: '0 4px 12px rgba(0,0,0,0.12)' } as object),
  },
  downloadMenuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingVertical: 10,
    paddingHorizontal: SPACING.md,
  },
  downloadMenuText: { fontSize: fontSizes[12], color: colors.textPrimary, fontFamily: fontFamily.medium, fontWeight: typography.nav.fontWeight },
  downloadMenuDivider: { height: 1, backgroundColor: colors.navActive },
  toolbarBtnAdd: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6, paddingHorizontal: 10, backgroundColor: colors.success, borderRadius: radius.sm },
  toolbarBtnAddText: { fontSize: typography.etiqueta.fontSize, color: colors.surface, fontFamily: fontFamily.semibold, fontWeight: typography.boton.fontWeight },
  formError: { fontFamily: fontFamily.regular, fontSize: fontSizes[12], color: colors.danger, marginBottom: SPACING.sm },
  formLocalesWrap: { maxHeight: 36, marginBottom: SPACING.sm },
  formLocalesContent: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  formSelectWrap: { marginBottom: SPACING.sm },
  formPaymentRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 6 },
  formPaymentLabel: { fontFamily: fontFamily.regular, fontSize: fontSizes[12], color: colors.textPrimary, minWidth: 140 },
  formPaymentInput: { flex: 1, backgroundColor: colors.surface, borderRadius: radius.sm, paddingVertical: SPACING.xs, paddingHorizontal: SPACING.sm, fontFamily: fontFamily.regular, fontSize: fontSizes[12], color: colors.textPrimary, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  formTotalRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: SPACING.sm, paddingTop: SPACING.sm, borderTopWidth: 1, borderTopColor: colors.border },
  formTotalLabel: { fontSize: fontSizes[13], fontFamily: fontFamily.semibold, fontWeight: typography.boton.fontWeight, color: colors.textPrimary },
  formTotalValue: { fontVariant: ['tabular-nums'], fontSize: fontSizes[14], fontFamily: fontFamily.bold, fontWeight: typography.titulo.fontWeight, color: '#047857' },
  formModalScroll: { maxHeight: 360 },
  modalBtnDanger: { backgroundColor: colors.danger },
  totalFacturadoBox: { backgroundColor: '#d1fae5', borderRadius: radius.lg, paddingVertical: SPACING.md, paddingHorizontal: SPACING.lg, marginBottom: SPACING.sm, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  soloFacturacionBox: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, paddingVertical: SPACING.xs, paddingHorizontal: 0, marginBottom: 10 },
  soloFacturacionLabel: { fontSize: typography.etiqueta.fontSize, color: colors.textMuted, fontFamily: fontFamily.regular, fontWeight: typography.cuerpo.fontWeight },
  soloFacturacionSwitchWrap: { transform: [{ scale: 0.65 }] },
  totalFacturadoLabel: { fontSize: fontSizes[14], fontFamily: fontFamily.semibold, fontWeight: typography.boton.fontWeight, color: '#065f46' },
  totalFacturadoValue: { fontVariant: ['tabular-nums'], fontSize: fontSizes[16], fontFamily: fontFamily.bold, fontWeight: typography.titulo.fontWeight, color: '#047857' },
  filterPanel: {
    backgroundColor: '#fafbfc',
    borderRadius: radius.sm,
    paddingVertical: SPACING.sm,
    paddingHorizontal: 10,
    marginBottom: SPACING.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    ...(Platform.OS === 'web' && { boxShadow: '0 1px 2px rgba(0,0,0,0.04)' } as object),
  },
  filterRow: { flexDirection: 'row', alignItems: 'flex-end', flexWrap: 'wrap', gap: 10 },
  filterRowLocal: { marginTop: 10, width: '100%' },
  filterField: { minWidth: 135, flex: 0 },
  filterFieldLocal: { flex: 1, minWidth: 120 },
  filterLabel: { fontSize: fontSizes.badge, fontFamily: fontFamily.semibold, fontWeight: typography.boton.fontWeight, color: colors.textMuted, marginBottom: 2, textTransform: 'uppercase', letterSpacing: 0.3 },
  filterInput: { backgroundColor: colors.surface, borderRadius: radius.sm, paddingVertical: 2, paddingHorizontal: 6, fontFamily: fontFamily.regular, fontSize: fontSizes.badge, color: colors.textPrimary, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, minHeight: 24 },
  filterLocalesWrap: { maxHeight: 26 },
  filterLocalesContent: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  filterChip: { paddingVertical: 2, paddingHorizontal: 6, backgroundColor: colors.navActive, borderRadius: radius.sm, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  filterChipActive: { backgroundColor: colors.accent, borderColor: colors.accent },
  filterChipText: { fontSize: fontSizes.badge, color: colors.textMuted, fontFamily: fontFamily.medium, fontWeight: typography.nav.fontWeight },
  filterChipTextActive: { color: colors.surface },
  filterClearBtn: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs, paddingVertical: 5, paddingHorizontal: SPACING.sm, marginLeft: SPACING.xs },
  filterClearText: { fontSize: typography.etiqueta.fontSize, color: colors.textMuted, fontFamily: fontFamily.medium, fontWeight: typography.nav.fontWeight },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', alignItems: 'center', padding: 20 },
  modalContent: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: 20, width: '100%', maxWidth: 360 },
  modalTitle: { fontSize: 17, fontFamily: fontFamily.semibold, fontWeight: typography.boton.fontWeight, color: colors.textPrimary, marginBottom: SPACING.xs },
  modalSubtitle: { fontFamily: fontFamily.regular, fontSize: fontSizes[12], color: colors.textMuted, marginBottom: SPACING.lg },
  modalHint: { fontFamily: fontFamily.regular, fontSize: typography.etiqueta.fontSize, color: colors.textMuted, marginBottom: SPACING.md, lineHeight: 16 },
  syncBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingHorizontal: SPACING.md,
    paddingVertical: 10,
    backgroundColor: colors.accentMuted,
    borderBottomWidth: 1,
    borderBottomColor: '#bae6fd',
  },
  syncBannerTextWrap: { flex: 1, minWidth: 0 },
  syncBannerTitle: { fontSize: fontSizes[13], fontFamily: fontFamily.bold, fontWeight: typography.titulo.fontWeight, color: statusColors.info.text, marginBottom: 6 },
  syncBannerSub: { fontFamily: fontFamily.regular, fontSize: typography.etiqueta.fontSize, color: '#0c4a6e', marginTop: SPACING.xs },
  syncProgressWrap: { marginTop: 16, marginBottom: SPACING.xs },
  syncProgressBarBg: { height: 8, backgroundColor: colors.border, borderRadius: radius.sm, overflow: 'hidden' },
  syncProgressBarFill: { height: '100%', backgroundColor: colors.accent, borderRadius: radius.sm },
  syncProgressInfo: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 6, flexWrap: 'wrap', gap: SPACING.xs },
  syncProgressText: { fontSize: typography.etiqueta.fontSize, color: colors.textMuted, fontFamily: fontFamily.medium, fontWeight: typography.nav.fontWeight },
  syncProgressTimer: { fontSize: typography.etiqueta.fontSize, color: colors.accent, fontFamily: fontFamily.semibold, fontWeight: typography.boton.fontWeight },
  modalActions: { flexDirection: 'row', gap: SPACING.md, marginTop: 16, justifyContent: 'flex-end' },
  modalBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 10, paddingHorizontal: SPACING.lg, borderRadius: RADIO_MEDIO },
  modalBtnCancel: { backgroundColor: colors.navActive },
  modalBtnCancelText: { fontSize: fontSizes[13], color: colors.textMuted, fontFamily: fontFamily.medium, fontWeight: typography.nav.fontWeight },
  modalBtnPrimary: { backgroundColor: colors.accent },
  modalBtnPrimaryText: { fontSize: fontSizes[13], color: colors.surface, fontFamily: fontFamily.semibold, fontWeight: typography.boton.fontWeight, marginLeft: 6 },
  infoRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: SPACING.sm, flexWrap: 'wrap', gap: SPACING.sm },
  infoLine: { fontFamily: fontFamily.regular, fontSize: typography.etiqueta.fontSize, color: colors.textMuted, flex: 1 },
  cargandoRango: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, flex: 1 },
  avisoRango: { fontFamily: fontFamily.regular, fontSize: fontSizes[13], color: colors.danger, marginBottom: SPACING.sm },
  avisoError: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: SPACING.sm, marginBottom: SPACING.sm },
  avisoErrorTexto: { textAlign: 'left' },
  pagination: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md },
  pageBtn: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6, paddingHorizontal: 10, backgroundColor: colors.bg, borderRadius: RADIO_MEDIO },
  pageBtnDisabled: { opacity: 0.5 },
  pageBtnText: { fontSize: fontSizes[12], color: colors.textPrimary, fontFamily: fontFamily.medium, fontWeight: typography.nav.fontWeight },
  pageBtnTextDisabled: { color: colors.textMuted },
  pageInfo: { fontSize: fontSizes[12], color: colors.textMuted, fontFamily: fontFamily.medium, fontWeight: typography.nav.fontWeight },
  tableScroll: { flex: 1, backgroundColor: colors.surface },
  tableWrapper: { flex: 1, flexDirection: 'column' },
  tableInner: { flex: 1, backgroundColor: colors.surface },
  table: { paddingBottom: 24, backgroundColor: colors.surface },
  headerRowTable: { flexDirection: 'row', backgroundColor: colors.bg, borderBottomWidth: 1, borderColor: colors.border },
  dataRow: { flexDirection: 'row', borderBottomWidth: 1, borderColor: colors.navActive },
  dataRowSelected: { backgroundColor: '#dbeafe' },
  cellHeader: { paddingHorizontal: 6, paddingVertical: 6, paddingRight: 18, justifyContent: 'center', position: 'relative' },
  cell: { paddingHorizontal: 6, paddingVertical: 5, justifyContent: 'center', position: 'relative' },
  selCell: { alignItems: 'center', justifyContent: 'center' },
  headerCheckboxWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', minWidth: 24 },
  cellTooltip: {
    position: 'absolute',
    left: 0,
    bottom: '100%',
    marginBottom: 2,
    backgroundColor: '#fef9c3', 
    paddingHorizontal: 6,
    paddingVertical: SPACING.xs,
    borderRadius: radius.sm,
    maxWidth: 280,
    zIndex: 1000,
    opacity: 1,
    ...(Platform.OS === 'web' && { boxShadow: '0 1px 3px rgba(0,0,0,0.08)' } as object),
  },
  cellTooltipText: { fontFamily: fontFamily.regular, fontSize: fontSizes.badge, color: '#713f12', lineHeight: 14 },
  cellRight: { alignItems: 'flex-end' },
  cellHeaderText: { fontSize: fontSizes.badge, fontFamily: fontFamily.semibold, fontWeight: typography.boton.fontWeight, color: colors.textPrimary, letterSpacing: 0.2 },
  cellText: { fontFamily: fontFamily.regular, fontSize: fontSizes.badge, color: colors.textPrimary, letterSpacing: 0.1 },
  cellBold: { fontFamily: fontFamily.bold, fontWeight: typography.titulo.fontWeight },
  resizeHandle: { position: 'absolute', right: 0, top: 0, bottom: 0, width: 16, justifyContent: 'center', alignItems: 'flex-end' },
  resizeHandleWeb: { cursor: 'col-resize' } as Record<string, unknown>,
  resizeLine: { width: StyleSheet.hairlineWidth, height: '70%', backgroundColor: colors.navActive, borderRadius: 0 },
  emptyRow: { padding: 24, alignItems: 'center' },
  emptyText: { fontFamily: fontFamily.regular, fontSize: fontSizes[12], color: colors.textMuted, fontStyle: 'italic' },
  loadingWrap: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: SPACING.md },
  loadingText: { fontFamily: fontFamily.regular, fontSize: fontSizes[13], color: colors.textMuted },
  errorWrap: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: SPACING.md },
  errorText: { fontFamily: fontFamily.regular, fontSize: fontSizes[13], color: colors.danger, textAlign: 'center' },
  retryBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, padding: 10 },
  retryBtnText: { fontSize: fontSizes[13], color: colors.accent, fontFamily: fontFamily.medium, fontWeight: typography.nav.fontWeight },
});
