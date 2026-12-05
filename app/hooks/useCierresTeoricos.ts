/**
 * Cierres teóricos (Cajas): datos, filtros, selección, altas/ediciones/borrados y sincronización.
 *
 * Solo estado y lógica: lo visual vive en `app/components/cajas/cierres-teoricos/`.
 * La carga pide al servidor únicamente el rango Desde/Hasta (y el local si hay uno solo);
 * TPV, día de la semana, búsqueda y «solo con facturación» filtran sobre lo descargado.
 */
import { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { fechaJornadaNegocioIso } from '../lib/jornadaNegocio';
import { apiFetch } from '../utils/api';
import { useAuth } from '../contexts/AuthContext';
import { useConfirmar } from './useConfirmar';
import {
  KNOWN_PAYMENT_ORDER,
  buildPutBodyFromItem,
  buildSkForCloseout,
  checkCreateCollision,
  checkEditCollision,
  checkShiftDayCollisions,
  columnasCierres,
  findCloseoutByRowId,
  formatBusinessDayLabel,
  getAmounts,
  getBusinessDay,
  getDiaSemanaId,
  getInvoicePaymentsTotal,
  getUniquePaymentMethods,
  mediaPorDiaSemana,
  normalizePaymentName,
  ordenarParaRetroceder,
  rangoDosMesesEnCurso,
  stableRowId,
  subtractOneDayISO,
  totalFacturadoItem,
  ultimaActualizacion,
  urlCierres,
  urlCierresDelDia,
  validarRangoCierres,
  valorCelda,
  type CloseOut,
  type FormaPago,
  type LocalItem,
} from '../components/cajas/cierres-teoricos/modelo';

/** Refresco silencioso del rango cargado: el servidor solo trae datos nuevos de Ágora cada ~2 min. */
export const REFETCH_INTERVAL_MS = 60_000;
export const PAGE_SIZE = 100;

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

export function useCierresTeoricos() {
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

  /** Vuelve a los valores por defecto: dos meses en curso, todos los locales, sin búsqueda y solo con facturación. */
  const limpiarFiltrosPanel = useCallback(() => {
    const porDefecto = rangoDosMesesEnCurso(fechaJornadaNegocioIso());
    setFiltroFechaDesde(porDefecto.desde);
    setFiltroFechaHasta(porDefecto.hasta);
    setFiltroLocales([]);
    setFiltroTpvIds(new Set());
    setFiltroDiasSemana(new Set());
    setFiltroBusquedaInput('');
    setSoloConFacturacion(true);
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
  const columnas = useMemo(() => columnasCierres(paymentCols), [paymentCols]);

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

  /** Fila sobre la que actúa «Editar»: la única marcada con casilla o, si no, la pulsada. */
  const itemAEditar = useMemo(() => {
    if (selectedRowIds.length === 1) return findCloseoutByRowId(selectedRowIds[0], closeoutsPermitidos);
    if (selectedRowIds.length > 1) return null;
    return selectedItem;
  }, [selectedRowIds, closeoutsPermitidos, selectedItem]);

  const openEditModal = useCallback(() => {
    if (itemAEditar) openEditModalForItem(itemAEditar);
  }, [itemAEditar, openEditModalForItem]);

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
        // El servidor escribe sin comprobar si ya existe un cierre con esa clave: se mira antes.
        const nuevoSk = buildSkForCloseout(bd, { PosId: formPosId.trim() || null, Number: formNumber.trim() || '1' });
        let enDestino: CloseOut[];
        try {
          enDestino = await cargarCierresDelDia(bd, pk);
        } catch (e) {
          console.error('[cierres-teoricos] comprobación del día del alta', e);
          setFormError('No se pudo comprobar si ya existe un cierre en esa fecha. Inténtalo de nuevo.');
          return;
        }
        const choqueAlta = checkCreateCollision(pk, nuevoSk, enDestino);
        if (choqueAlta) {
          setFormError(choqueAlta);
          return;
        }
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

  const totalFacturado = useMemo(
    () => closeoutsFiltrados.reduce((sum, item) => sum + totalFacturadoItem(item), 0),
    [closeoutsFiltrados],
  );

  /** Media facturada por día de la semana (lunes a domingo) de lo que se ve con los filtros. */
  const resumenDiaSemana = useMemo(() => mediaPorDiaSemana(closeoutsFiltrados), [closeoutsFiltrados]);

  useEffect(() => {
    if (currentPage > totalPages && totalPages > 0) setCurrentPage(1);
  }, [currentPage, totalPages]);

  const getValorCelda = useCallback(
    (item: CloseOut, col: string) => valorCelda(item, col, { agoraCodeToNombre, posIdToNombre, paymentCols }),
    [agoraCodeToNombre, posIdToNombre, paymentCols],
  );

  /** `updatedAt` más reciente de lo cargado en el rango (ISO), para la tarjeta «Última actualización». */
  const ultimaActualizacionIso = useMemo(() => ultimaActualizacion(closeoutsPermitidos), [closeoutsPermitidos]);

  const hayFilasMarcadas = selectedRowIds.length > 0 || !!selectedItem;

  return {
    // permisos
    puedeCrear, puedeEditar, puedeBorrar, puedeSincronizar,
    confirmarVista: ConfirmarView,
    // carga
    loading, error, primeraCargaHecha, rangoError, reintentar: () => refetchCloseouts(),
    // datos
    closeoutsPermitidos, closeoutsFiltrados, paginatedList, totalPages, totalCount, effectivePage, setCurrentPage,
    totalFacturado, ultimaActualizacionIso, resumenDiaSemana,
    columnas, paymentCols, getValorCelda,
    agoraCodeToNombre, posIdToNombre, localesPermitidos,
    // filtros
    showFilterPanel, setShowFilterPanel,
    filtroFechaDesde, setFiltroFechaDesde, filtroFechaHasta, setFiltroFechaHasta,
    filtroLocales, setFiltroLocales, filtroLocal,
    filtroTpvIds, setFiltroTpvIds, toggleFiltroTpv, saleCentersPorFiltroLocal,
    filtroDiasSemana, setFiltroDiasSemana, toggleFiltroDiaSemana,
    filtroBusquedaInput, setFiltroBusquedaInput,
    soloConFacturacion, setSoloConFacturacion,
    limpiarFiltrosPanel,
    // selección y acciones
    selectedRowKey, selectedRowIds, hayFilasMarcadas, itemAEditar,
    handleRowPress, toggleRowSelected, toggleSelectAllOnPage,
    openAddModal, openEditModal, openDeleteModal, handleBulkShiftDayBack, shiftSaving,
    // sincronización
    showSyncModal, setShowSyncModal, syncing, syncProgress, syncTotalDays, syncCurrentDay,
    syncElapsedSeconds, syncEstimatedRemainingSeconds,
    syncFechaDesde, setSyncFechaDesde, syncFechaHasta, setSyncFechaHasta, syncRangoFechas,
    // alta, edición y borrado
    showFormModal, setShowFormModal, editingItem, formError, saving,
    formBusinessDay, setFormBusinessDay, formLocal, setFormLocal, formPosId, setFormPosId,
    formPosName, setFormPosName, formNumber, setFormNumber, formPayments, setFormPayments,
    formPaymentMethods, formTotalGross, saleCentersPorLocal, handleSaveForm,
    showDeleteModal, setShowDeleteModal, deletingItems, setDeletingItems, handleDelete,
  };
}

export type EstadoCierresTeoricos = ReturnType<typeof useCierresTeoricos>;
