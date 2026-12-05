import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as XLSX from 'xlsx-js-style';
import * as FileSystemLegacy from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { fechaJornadaNegocioIso } from '../lib/jornadaNegocio';
import { useAuth } from '../contexts/AuthContext';
import { apiFetch } from '../utils/api';
import { generarPdfExcepciones, generarPdfExcepcionesAgrupado, generarPdfResumenLocales, pdfExcepcionesFileSlug } from '../(app)/cajas/pdfControlExcepciones';
import { formatMotivoLabel } from '../(app)/cajas/motivoBadges';
import { filterExcepcionesConsumo, isConsumoCustomer } from '../(app)/cajas/excepcionesConsumo';
import {
  PAGE_SIZE,
  PAGE_SIZE_GRUPOS,
  STORAGE_KEY_AGRUPAR,
  STORAGE_KEY_EXPANDIDOS,
  TYPE_LABEL,
  COLUMNAS,
  formatMoneda,
  formatBusinessDayLabel,
  formatHora,
  safeJson,
  type ExceptionRow,
  type ExceptionType,
  type LocalItem,
} from '../components/cajas/excepciones/modelo';

export function useControlExcepciones() {
  const { hasPermiso, user, permisosStatus } = useAuth();
  const puedeVer = hasPermiso('excepciones.ver');
  const puedeExportar = hasPermiso('excepciones.exportar');
  const permisoPendiente = !!user
    && user.Rol !== 'Administrador'
    && permisosStatus !== 'loaded'
    && permisosStatus !== 'error';

  const [rows, setRows] = useState<ExceptionRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fechaDesdeInput, setFechaDesdeInput] = useState<string>(() => fechaJornadaNegocioIso());
  const [fechaHastaInput, setFechaHastaInput] = useState<string>(() => fechaJornadaNegocioIso());
  const [consultedFrom, setConsultedFrom] = useState<string>('');
  const [consultedTo, setConsultedTo] = useState<string>('');
  const [filtroBusquedaInput, setFiltroBusquedaInput] = useState('');
  const [filtroBusqueda, setFiltroBusqueda] = useState('');
  const [filtroTipo, setFiltroTipo] = useState<Set<ExceptionType>>(new Set());
  const [filtroLocales, setFiltroLocales] = useState<string[]>([]);
  const [localesOpen, setLocalesOpen] = useState(false);
  const [appliedLocales, setAppliedLocales] = useState<string[]>([]);
  const [cachedAt, setCachedAt] = useState<string | null>(null);
  const [fromCache, setFromCache] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [locales, setLocales] = useState<LocalItem[]>([]);

  // --- Filtro por usuario (multi-select con buscador) ---
  const [filtroUsuarios, setFiltroUsuarios] = useState<Set<string>>(new Set());
  const [usuariosOpen, setUsuariosOpen] = useState(false);
  const [usuariosSearch, setUsuariosSearch] = useState('');

  // --- Ordenación de tabla por cabecera ---
  type SortDir = 'asc' | 'desc';
  const [sortBy, setSortBy] = useState<{ col: (typeof COLUMNAS)[number]; dir: SortDir } | null>(null);

  // --- Menú Descarga + descarga masiva por local ---
  const [downloadMenuOpen, setDownloadMenuOpen] = useState(false);
  const [showMassDownload, setShowMassDownload] = useState(false);
  const [massSelectedLocals, setMassSelectedLocals] = useState<Set<string>>(new Set());
  const [massDownloading, setMassDownloading] = useState(false);
  const [massProgress, setMassProgress] = useState({ current: 0, total: 0, localName: '' });

  // --- Filtro cliente CONSUMO (Id 1) — excluido por defecto ---
  const [incluirConsumo, setIncluirConsumo] = useState(true);

  // --- Agrupación por usuario (toggle + expand/collapse + persistencia) ---
  const [agrupar, setAgrupar] = useState(true);
  const [expandidos, setExpandidos] = useState<Set<string>>(new Set());
  const [currentPageGrupos, setCurrentPageGrupos] = useState(1);
  const prefsHydrated = useRef(false);

  // Hidratar preferencias desde AsyncStorage al montar
  useEffect(() => {
    (async () => {
      try {
        const [ag, exp] = await Promise.all([
          AsyncStorage.getItem(STORAGE_KEY_AGRUPAR),
          AsyncStorage.getItem(STORAGE_KEY_EXPANDIDOS),
        ]);
        if (ag === '0') setAgrupar(false);
        if (exp) {
          try {
            const arr = JSON.parse(exp);
            if (Array.isArray(arr)) setExpandidos(new Set(arr.map(String)));
          } catch { /* ignore */ }
        }
      } catch { /* ignore */ }
      prefsHydrated.current = true;
    })();
  }, []);

  // Guardar preferencias
  useEffect(() => {
    if (!prefsHydrated.current) return;
    AsyncStorage.setItem(STORAGE_KEY_AGRUPAR, agrupar ? '1' : '0').catch(() => { /* ignore */ });
  }, [agrupar]);
  useEffect(() => {
    if (!prefsHydrated.current) return;
    AsyncStorage.setItem(STORAGE_KEY_EXPANDIDOS, JSON.stringify(Array.from(expandidos))).catch(() => { /* ignore */ });
  }, [expandidos]);

  useEffect(() => {
    apiFetch('/api/locales')
      .then((res) => safeJson<{ locales?: LocalItem[] }>(res))
      .then((data) => setLocales(data.locales || []))
      .catch(() => setLocales([]));
  }, []);

  const agoraCodeToNombre = useMemo(() => {
    const map: Record<string, string> = {};
    for (const loc of locales) {
      const code = String(loc.agoraCode ?? loc.AgoraCode ?? '').trim();
      const nombre = String(loc.nombre ?? loc.Nombre ?? '').trim();
      if (code) map[code] = nombre || '—';
    }
    return map;
  }, [locales]);

  const localesOrdenados = useMemo(() => {
    return [...locales].sort((a, b) => {
      const na = String(a.nombre ?? a.Nombre ?? a.agoraCode ?? a.AgoraCode ?? '').trim();
      const nb = String(b.nombre ?? b.Nombre ?? b.agoraCode ?? b.AgoraCode ?? '').trim();
      return na.localeCompare(nb, 'es', { sensitivity: 'base' });
    });
  }, [locales]);

  useEffect(() => {
    const t = setTimeout(() => setFiltroBusqueda(filtroBusquedaInput), 250);
    return () => clearTimeout(t);
  }, [filtroBusquedaInput]);

  const consultar = useCallback(async (opts: {
    desde: string;
    hasta: string;
    locales: string[];
    refresh?: boolean;
  }) => {
    const isoFrom = opts.desde.trim();
    const isoTo = opts.hasta.trim();
    if (!isoFrom || !isoTo || !/^\d{4}-\d{2}-\d{2}$/.test(isoFrom) || !/^\d{4}-\d{2}-\d{2}$/.test(isoTo)) {
      setError('Indica una fecha válida (dd/mm/aaaa)');
      return;
    }
    if (isoFrom > isoTo) {
      setError('La fecha "Desde" debe ser anterior o igual a "Hasta"');
      return;
    }
    const MAX_DAYS = opts.locales.length === 1 ? 365 : 31;
    const msDay = 24 * 60 * 60 * 1000;
    const diffDays = Math.round(
      (new Date(isoTo + 'T12:00:00').getTime() - new Date(isoFrom + 'T12:00:00').getTime()) / msDay,
    ) + 1;
    if (diffDays > MAX_DAYS) {
      const msg = opts.locales.length === 1
        ? `Rango máximo permitido: ${MAX_DAYS} días`
        : `Rango máximo permitido: ${MAX_DAYS} días con ${opts.locales.length === 0 ? 'todos los locales' : `${opts.locales.length} locales`}. Selecciona 1 solo local para ampliar hasta 365 días.`;
      setError(msg);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      params.set('dateFrom', isoFrom);
      params.set('dateTo', isoTo);
      for (const wp of opts.locales) {
        if (wp) params.append('workplaceIds', wp);
      }
      if (opts.refresh) params.set('refresh', '1');

      const res = await apiFetch(
        `/api/agora/invoices/exceptions?${params.toString()}`,
        { timeoutMs: 120_000 },
      );
      const data = await safeJson<{
        rows?: ExceptionRow[];
        error?: string;
        cachedAt?: string;
        fromCache?: boolean;
      }>(res);
      if (data.error) throw new Error(data.error);
      setRows(Array.isArray(data.rows) ? data.rows : []);
      setConsultedFrom(isoFrom);
      setConsultedTo(isoTo);
      setAppliedLocales([...opts.locales]);
      setCachedAt(data.cachedAt ?? null);
      setFromCache(Boolean(data.fromCache));
      setCurrentPage(1);
    } catch (e) {
      const tecnico = e instanceof Error ? e.message : 'Error de conexión';
      console.error('[control-excepciones]', tecnico);
      const msg = /abort/i.test(tecnico)
        ? 'La consulta tardó demasiado. Reduce el rango de fechas o el número de locales.'
        : tecnico === 'No tienes acceso a este local' || tecnico.startsWith('Rango máximo permitido')
          ? tecnico
          : 'No se han podido cargar las excepciones. Inténtalo de nuevo.';
      setError(msg);
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, []);

  const didAutoConsult = useRef(false);
  useEffect(() => {
    if (!puedeVer || didAutoConsult.current) return;
    didAutoConsult.current = true;
    consultar({ desde: fechaDesdeInput, hasta: fechaHastaInput, locales: [] });
  }, [puedeVer, consultar, fechaDesdeInput, fechaHastaInput]);

  const getValorCelda = useCallback((r: ExceptionRow, col: string): string => {
    switch (col) {
      case 'Type': return TYPE_LABEL[r.Type] ?? r.Type;
      case 'BusinessDay': return formatBusinessDayLabel(r.BusinessDay);
      case 'Hora': return formatHora(r.DateTime);
      case 'Local': {
        const cod = String(r.WorkplaceId ?? '').trim();
        return agoraCodeToNombre[cod] ?? r.WorkplaceName ?? cod ?? '—';
      }
      case 'PosName': return r.PosName ?? (r.PosId != null ? String(r.PosId) : '—');
      case 'DocumentType': return r.DocumentType ?? '—';
      case 'TicketNumber': return r.TicketNumber || r.InvoiceNumber || '—';
      case 'UserName': return r.UserName ?? (r.UserId != null ? `#${r.UserId}` : '—');
      case 'ProductName': return r.ProductName ?? '—';
      case 'Quantity': return r.Quantity != null ? String(r.Quantity) : '—';
      case 'Amount': {
        const n = Number(r.Amount) || 0;
        if (n === 0 && r.Type === 'invitacion') return '0,00 €';
        return formatMoneda(n);
      }
      case 'Customer': {
        if (isConsumoCustomer(r.CustomerId, r.CustomerName)) return 'CONSUMO';
        return r.CustomerName ?? (r.CustomerId != null ? `#${r.CustomerId}` : '—');
      }
      case 'Reason': {
        const base = formatMotivoLabel(r.Reason, r.DiscountRate);
        return isConsumoCustomer(r.CustomerId, r.CustomerName) ? `${base} · CONSUMO` : base;
      }
      default: return '';
    }
  }, [agoraCodeToNombre]);

  const rowsVisibles = useMemo(
    () => filterExcepcionesConsumo(rows, incluirConsumo),
    [rows, incluirConsumo],
  );

  // --- Usuarios únicos (a partir de los datos cargados) ---
  const usuariosUnicos = useMemo(() => {
    const map = new Map<string, string>(); // key = id o nombre, value = nombre visible
    for (const r of rowsVisibles) {
      const id = r.UserId != null ? String(r.UserId) : (r.UserName ?? '').trim();
      if (!id) continue;
      const nombre = r.UserName ?? (r.UserId != null ? `#${r.UserId}` : id);
      if (!map.has(id)) map.set(id, nombre);
    }
    return Array.from(map.entries())
      .sort(([, a], [, b]) => a.localeCompare(b, 'es'));
  }, [rowsVisibles]);

  const usuariosUnicosFiltrados = useMemo(() => {
    const q = usuariosSearch.trim().toLowerCase();
    if (!q) return usuariosUnicos;
    return usuariosUnicos.filter(([, nombre]) => nombre.toLowerCase().includes(q));
  }, [usuariosUnicos, usuariosSearch]);

  // --- Filtrado cliente ---
  const filteredRows = useMemo(() => {
    let list = rowsVisibles;
    if (filtroTipo.size > 0) {
      list = list.filter((r) => filtroTipo.has(r.Type));
    }
    if (filtroUsuarios.size > 0) {
      list = list.filter((r) => {
        const id = r.UserId != null ? String(r.UserId) : (r.UserName ?? '').trim();
        return filtroUsuarios.has(id);
      });
    }
    const q = filtroBusqueda.trim().toLowerCase();
    if (q) {
      list = list.filter((r) =>
        [r.UserName, r.ProductName, r.TicketNumber, r.InvoiceNumber, r.Reason, r.WorkplaceName, r.PosName]
          .map((v) => String(v ?? '').toLowerCase())
          .some((v) => v.includes(q)),
      );
    }
    return list;
  }, [rowsVisibles, filtroTipo, filtroUsuarios, filtroBusqueda]);

  // --- Ordenación ---
  const sortedRows = useMemo(() => {
    if (!sortBy) return filteredRows;
    const { col, dir } = sortBy;
    const factor = dir === 'asc' ? 1 : -1;
    const numericCols = new Set(['Amount', 'Quantity']);
    const arr = [...filteredRows];
    arr.sort((a, b) => {
      if (numericCols.has(col)) {
        const va = Number((a as Record<string, unknown>)[col]) || 0;
        const vb = Number((b as Record<string, unknown>)[col]) || 0;
        return (va - vb) * factor;
      }
      if (col === 'BusinessDay') {
        return String(a.BusinessDay ?? '').localeCompare(String(b.BusinessDay ?? '')) * factor;
      }
      if (col === 'Hora') {
        return String(a.DateTime ?? '').localeCompare(String(b.DateTime ?? '')) * factor;
      }
      const sa = getValorCelda(a, col);
      const sb = getValorCelda(b, col);
      return String(sa).localeCompare(String(sb), 'es', { numeric: true }) * factor;
    });
    return arr;
  }, [filteredRows, sortBy, getValorCelda]);

  // --- Agrupación por usuario ---
  type GrupoUsuario = {
    userKey: string;
    userName: string;
    invitacion: { count: number; quantity: number; amount: number };
    promocion: { count: number; quantity: number; amount: number };
    descuento: { count: number; quantity: number; amount: number };
    anulacion: { count: number; quantity: number; amount: number };
    consumo: { count: number; quantity: number; amount: number };
    totalCount: number;
    totalAmount: number;
    rows: ExceptionRow[];
  };

  const grupos = useMemo<GrupoUsuario[]>(() => {
    const map = new Map<string, GrupoUsuario>();
    for (const r of sortedRows) {
      const id = r.UserId != null ? String(r.UserId) : (r.UserName ?? '').trim();
      const key = id || '__sin_usuario__';
      let g = map.get(key);
      if (!g) {
        g = {
          userKey: key,
          userName: r.UserName ?? (r.UserId != null ? `#${r.UserId}` : 'Sin usuario'),
          invitacion: { count: 0, quantity: 0, amount: 0 },
          promocion: { count: 0, quantity: 0, amount: 0 },
          descuento: { count: 0, quantity: 0, amount: 0 },
          anulacion: { count: 0, quantity: 0, amount: 0 },
          consumo: { count: 0, quantity: 0, amount: 0 },
          totalCount: 0,
          totalAmount: 0,
          rows: [],
        };
        map.set(key, g);
      }
      const bucket = g[r.Type];
      if (bucket) {
        bucket.count += 1;
        bucket.quantity += Number(r.Quantity) || 0;
        bucket.amount += Number(r.Amount) || 0;
      }
      g.totalCount += 1;
      g.totalAmount += Number(r.Amount) || 0;
      g.rows.push(r);
    }
    return Array.from(map.values()).sort((a, b) => a.userName.localeCompare(b.userName, 'es'));
  }, [sortedRows]);

  // Paginación por grupos (modo agrupado)
  const totalPagesGrupos = Math.max(1, Math.ceil(grupos.length / PAGE_SIZE_GRUPOS));
  const effectivePageGrupos = Math.min(Math.max(1, currentPageGrupos), totalPagesGrupos);
  const paginatedGrupos = useMemo(() => {
    const start = (effectivePageGrupos - 1) * PAGE_SIZE_GRUPOS;
    return grupos.slice(start, start + PAGE_SIZE_GRUPOS);
  }, [grupos, effectivePageGrupos]);

  // --- KPIs ---
  const kpis = useMemo(() => {
    const out = {
      invitacion: { count: 0, total: 0 },
      promocion: { count: 0, total: 0 },
      descuento: { count: 0, total: 0 },
      anulacion: { count: 0, total: 0 },
      consumo: { count: 0, total: 0 },
    };
    for (const r of filteredRows) {
      const t = r.Type;
      if (!out[t]) continue;
      out[t].count += 1;
      out[t].total += Number(r.Amount) || 0;
    }
    return out;
  }, [filteredRows]);

  const totalesTabla = useMemo(() => {
    let quantity = 0;
    let amount = 0;
    for (const r of sortedRows) {
      quantity += Number(r.Quantity) || 0;
      amount += Number(r.Amount) || 0;
    }
    return { quantity, amount };
  }, [sortedRows]);

  const totalPages = Math.max(1, Math.ceil(sortedRows.length / PAGE_SIZE));
  const effectivePage = Math.min(Math.max(1, currentPage), totalPages);
  const paginatedList = useMemo(() => {
    const start = (effectivePage - 1) * PAGE_SIZE;
    return sortedRows.slice(start, start + PAGE_SIZE);
  }, [sortedRows, effectivePage]);

  const toggleTipo = (t: ExceptionType) => {
    setFiltroTipo((prev) => {
      const next = new Set(prev);
      if (next.has(t)) next.delete(t);
      else next.add(t);
      return next;
    });
    setCurrentPage(1);
  };

  const toggleLocal = (code: string) => {
    setFiltroLocales((prev) => (prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]));
  };

  const onConsultar = () => consultar({
    desde: fechaDesdeInput,
    hasta: fechaHastaInput,
    locales: filtroLocales,
  });
  const onRecargar = () => consultar({
    desde: fechaDesdeInput,
    hasta: fechaHastaInput,
    locales: filtroLocales,
    refresh: true,
  });

  const toggleUsuario = (id: string) => {
    setFiltroUsuarios((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
    setCurrentPage(1);
  };

  const seleccionarTodosUsuarios = () => {
    setFiltroUsuarios(new Set());
    setCurrentPage(1);
  };

  const onSort = (col: (typeof COLUMNAS)[number]) => {
    setSortBy((prev) => {
      if (!prev || prev.col !== col) return { col, dir: 'asc' };
      if (prev.dir === 'asc') return { col, dir: 'desc' };
      return null; // tercer click: quita ordenación
    });
    setCurrentPage(1);
  };

  const toggleGrupo = (userKey: string) => {
    setExpandidos((prev) => {
      const next = new Set(prev);
      if (next.has(userKey)) next.delete(userKey); else next.add(userKey);
      return next;
    });
  };

  // --- Descarga masiva por local ---
  const handleOpenMassDownload = () => {
    setDownloadMenuOpen(false);
    setMassSelectedLocals(new Set());
    setMassProgress({ current: 0, total: 0, localName: '' });
    setShowMassDownload(true);
  };

  const toggleMassLocal = (code: string) => {
    setMassSelectedLocals((prev) => {
      const next = new Set(prev);
      if (next.has(code)) next.delete(code); else next.add(code);
      return next;
    });
  };

  const toggleMassAll = () => {
    setMassSelectedLocals((prev) => {
      const allCodes = locales
        .map((l) => String(l.agoraCode ?? l.AgoraCode ?? '').trim())
        .filter(Boolean);
      return prev.size === allCodes.length ? new Set() : new Set(allCodes);
    });
  };

  const localesConDatos = useMemo(() => {
    // Locales con al menos 1 fila en sortedRows (después de filtros aplicados)
    const set = new Set<string>();
    for (const r of sortedRows) {
      const code = String(r.WorkplaceId ?? '').trim();
      if (code) set.add(code);
    }
    return set;
  }, [sortedRows]);

  async function descargarPdf(filas: typeof sortedRows, titulo: string, slug: string) {
    if (filas.length === 0) return;
    const doc = agrupar
      ? await generarPdfExcepcionesAgrupado(filas, titulo, consultedFrom, consultedTo, { incluirConsumo })
      : await generarPdfExcepciones(filas, titulo, consultedFrom, consultedTo, { incluirConsumo });
    const fname = `excepciones${agrupar ? '_agrupado' : ''}_${slug}_${new Date().toISOString().slice(0, 10)}.pdf`;
    if (Platform.OS === 'web') {
      doc.save(fname);
    } else {
      const dataUri = doc.output('datauristring');
      const base64 = dataUri.split(',')[1] || '';
      const cacheDir = FileSystemLegacy.cacheDirectory ?? '';
      const fileUri = `${cacheDir}${fname}`;
      await FileSystemLegacy.writeAsStringAsync(fileUri, base64, { encoding: FileSystemLegacy.EncodingType.Base64 });
      await Sharing.shareAsync(fileUri, { mimeType: 'application/pdf', dialogTitle: fname });
    }
  }

  const exportarPdfConsolidado = async () => {
    setDownloadMenuOpen(false);
    if (!puedeExportar || sortedRows.length === 0) return;
    const titulo = appliedLocales.length === 0
      ? 'Todos los locales'
      : appliedLocales.length === 1
        ? (agoraCodeToNombre[appliedLocales[0]] ?? appliedLocales[0])
        : `${appliedLocales.length} locales`;
    await descargarPdf(sortedRows, titulo, pdfExcepcionesFileSlug(titulo));
  };

  const exportarPdfResumen = async () => {
    setDownloadMenuOpen(false);
    if (!puedeExportar || rowsVisibles.length === 0) return;
    const titulo = appliedLocales.length === 0
      ? 'Todos los locales'
      : appliedLocales.length === 1
        ? (agoraCodeToNombre[appliedLocales[0]] ?? appliedLocales[0])
        : `${appliedLocales.length} locales`;
    const slug = pdfExcepcionesFileSlug(titulo);
    const doc = await generarPdfResumenLocales(
      rowsVisibles,
      titulo,
      consultedFrom,
      consultedTo,
      { incluirConsumo, nombrePorLocal: agoraCodeToNombre },
    );
    const fname = `excepciones_resumen_${slug}_${new Date().toISOString().slice(0, 10)}.pdf`;
    if (Platform.OS === 'web') {
      doc.save(fname);
    } else {
      const dataUri = doc.output('datauristring');
      const base64 = dataUri.split(',')[1] || '';
      const cacheDir = FileSystemLegacy.cacheDirectory ?? '';
      const fileUri = `${cacheDir}${fname}`;
      await FileSystemLegacy.writeAsStringAsync(fileUri, base64, { encoding: FileSystemLegacy.EncodingType.Base64 });
      await Sharing.shareAsync(fileUri, { mimeType: 'application/pdf', dialogTitle: fname });
    }
  };

  const handleMassDownload = async () => {
    if (massSelectedLocals.size === 0) return;
    setMassDownloading(true);
    const seleccion = locales.filter((l) => {
      const code = String(l.agoraCode ?? l.AgoraCode ?? '').trim();
      return massSelectedLocals.has(code);
    });
    setMassProgress({ current: 0, total: seleccion.length, localName: '' });

    for (let i = 0; i < seleccion.length; i++) {
      const loc = seleccion[i];
      const code = String(loc.agoraCode ?? loc.AgoraCode ?? '').trim();
      const nombre = String(loc.nombre ?? loc.Nombre ?? code);
      setMassProgress({ current: i, total: seleccion.length, localName: nombre });
      try {
        // Si el rango/locales aplicado ya incluye este local, filtramos desde memoria.
        // Si no, consultamos al backend con el rango actual.
        let filas = sortedRows.filter((r) => String(r.WorkplaceId ?? '').trim() === code);
        if (filas.length === 0 && (appliedLocales.length === 0 || !appliedLocales.includes(code))) {
          const params = new URLSearchParams();
          params.set('dateFrom', consultedFrom);
          params.set('dateTo', consultedTo);
          params.append('workplaceIds', code);
          const res = await apiFetch(
            `/api/agora/invoices/exceptions?${params.toString()}`,
            { timeoutMs: 120_000 },
          );
          const data = await safeJson<{ rows?: ExceptionRow[] }>(res);
          filas = filterExcepcionesConsumo(
            Array.isArray(data.rows) ? data.rows : [],
            incluirConsumo,
          );
        }
        if (filas.length === 0) continue;
        await descargarPdf(filas, nombre, pdfExcepcionesFileSlug(nombre));
        if (Platform.OS === 'web') {
          await new Promise((r) => setTimeout(r, 350));
        }
      } catch { /* continuar con el siguiente local */ }
    }
    setMassProgress((p) => ({ ...p, current: seleccion.length, localName: '' }));
    setMassDownloading(false);
    setShowMassDownload(false);
  };

  const exportarExcel = () => {
    setDownloadMenuOpen(false);
    if (!puedeExportar || sortedRows.length === 0) return;

    const HEADERS = [
      'Tipo', 'Fecha', 'Hora', 'Local', 'POS', 'Documento', 'Nº',
      'Usuario', 'Producto', 'Cantidad', 'Importe (€)', 'Cliente', 'Motivo', '% Descuento',
    ];

    const filaParaR = (r: typeof sortedRows[number]) => {
      const esConsumo = isConsumoCustomer(r.CustomerId, r.CustomerName);
      const cliente = esConsumo
        ? 'CONSUMO'
        : (r.CustomerName ?? (r.CustomerId != null ? `#${r.CustomerId}` : ''));
      const motivoBase = r.Reason ?? '';
      const motivo = esConsumo && motivoBase ? `${motivoBase} · CONSUMO` : motivoBase;
      return {
        Tipo: TYPE_LABEL[r.Type] ?? r.Type,
        Fecha: formatBusinessDayLabel(r.BusinessDay),
        Hora: formatHora(r.DateTime),
        Local: (() => {
          const cod = String(r.WorkplaceId ?? '').trim();
          return agoraCodeToNombre[cod] ?? r.WorkplaceName ?? cod ?? '';
        })(),
        POS: r.PosName ?? (r.PosId != null ? String(r.PosId) : ''),
        Documento: r.DocumentType ?? '',
        'Nº': r.TicketNumber || r.InvoiceNumber || '',
        Usuario: r.UserName ?? (r.UserId != null ? `#${r.UserId}` : ''),
        Producto: r.ProductName ?? '',
        Cantidad: r.Quantity ?? '',
        'Importe (€)': Number(r.Amount) || 0,
        Cliente: cliente,
        Motivo: motivo,
        '% Descuento': r.DiscountRate ?? '',
      };
    };

    type Fila = ReturnType<typeof filaParaR>;
    const headerStyle = {
      font: { bold: true, color: { rgb: 'FFFFFF' } },
      fill: { fgColor: { rgb: '0EA5E9' } },
      alignment: { horizontal: 'center' as const, vertical: 'center' as const },
    };
    const subtotalStyle = {
      font: { bold: true, color: { rgb: '0F172A' } },
      fill: { fgColor: { rgb: 'E0F2FE' } },
      alignment: { horizontal: 'left' as const },
    };
    const totalStyle = {
      font: { bold: true, color: { rgb: 'FFFFFF' } },
      fill: { fgColor: { rgb: '0369A1' } },
      alignment: { horizontal: 'left' as const },
    };

    const empty: Fila = {
      Tipo: '', Fecha: '', Hora: '', Local: '', POS: '', Documento: '', 'Nº': '',
      Usuario: '', Producto: '', Cantidad: '', 'Importe (€)': 0, Cliente: '', Motivo: '', '% Descuento': '',
    } as Fila;

    let dataRows: Fila[];
    let styledRows: number[] = []; // 0-based filas (sin contar la cabecera) que llevan estilo subtotal
    let totalRowIdx: number | null = null;

    if (agrupar) {
      dataRows = [];
      for (const g of grupos) {
        // Fila resumen
        const resumen: Fila = {
          ...empty,
          Tipo: `USUARIO: ${g.userName}`,
          Fecha: `${g.totalCount} reg`,
          Local: `Inv: ${g.invitacion.count} (${g.invitacion.quantity} ud · ${formatMoneda(g.invitacion.amount)})`,
          POS: `Promo: ${g.promocion.count} · ${formatMoneda(g.promocion.amount)}`,
          Documento: `Desc: ${g.descuento.count} · ${formatMoneda(g.descuento.amount)}`,
          'Nº': `Anul: ${g.anulacion.count} · ${formatMoneda(g.anulacion.amount)}`,
          Usuario: g.userName,
          Producto: `Cons: ${g.consumo.count} · ${formatMoneda(g.consumo.amount)}`,
          'Importe (€)': g.totalAmount,
          Motivo: `Total: ${formatMoneda(g.totalAmount)}`,
        };
        styledRows.push(dataRows.length); // 0-based body
        dataRows.push(resumen);
        for (const r of g.rows) dataRows.push(filaParaR(r));
      }
      // Total global
      const totalGlobal = sortedRows.reduce((acc, r) => acc + (Number(r.Amount) || 0), 0);
      totalRowIdx = dataRows.length;
      dataRows.push({
        ...empty,
        Tipo: 'TOTAL',
        Fecha: `${grupos.length} usuarios · ${sortedRows.length} reg`,
        'Importe (€)': totalGlobal,
      });
    } else {
      dataRows = sortedRows.map(filaParaR);
    }

    const ws = XLSX.utils.json_to_sheet(dataRows, { header: HEADERS });
    const range = XLSX.utils.decode_range(ws['!ref'] as string);

    for (let c = range.s.c; c <= range.e.c; c++) {
      const addr = XLSX.utils.encode_cell({ r: 0, c });
      if (ws[addr]) (ws[addr] as { s?: unknown }).s = headerStyle;
    }
    if (agrupar) {
      for (const i of styledRows) {
        for (let c = range.s.c; c <= range.e.c; c++) {
          const addr = XLSX.utils.encode_cell({ r: i + 1, c });
          if (ws[addr]) (ws[addr] as { s?: unknown }).s = subtotalStyle;
        }
      }
      if (totalRowIdx != null) {
        for (let c = range.s.c; c <= range.e.c; c++) {
          const addr = XLSX.utils.encode_cell({ r: totalRowIdx + 1, c });
          if (ws[addr]) (ws[addr] as { s?: unknown }).s = totalStyle;
        }
      }
    }

    ws['!cols'] = [
      { wch: 14 }, { wch: 12 }, { wch: 8 }, { wch: 22 }, { wch: 14 },
      { wch: 10 }, { wch: 12 }, { wch: 22 }, { wch: 28 }, { wch: 10 },
      { wch: 14 }, { wch: 18 }, { wch: 28 }, { wch: 10 },
    ];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, agrupar ? 'Excepciones (agrupado)' : 'Excepciones');
    const fn = `control-excepciones${agrupar ? '-agrupado' : ''}-${consultedFrom || 'sin-fecha'}-${consultedTo || ''}.xlsx`;
    XLSX.writeFile(wb, fn);
  };

  return {
    puedeVer,
    permisoPendiente,
    puedeExportar,
    rows,
    loading,
    error,
    fechaDesdeInput,
    setFechaDesdeInput,
    fechaHastaInput,
    setFechaHastaInput,
    consultedFrom,
    consultedTo,
    filtroBusquedaInput,
    setFiltroBusquedaInput,
    filtroTipo,
    setFiltroTipo,
    filtroLocales,
    setFiltroLocales,
    localesOpen,
    setLocalesOpen,
    appliedLocales,
    cachedAt,
    fromCache,
    currentPage,
    setCurrentPage,
    locales,
    filtroUsuarios,
    setFiltroUsuarios,
    usuariosOpen,
    setUsuariosOpen,
    usuariosSearch,
    setUsuariosSearch,
    sortBy,
    downloadMenuOpen,
    setDownloadMenuOpen,
    showMassDownload,
    setShowMassDownload,
    massSelectedLocals,
    massDownloading,
    massProgress,
    incluirConsumo,
    setIncluirConsumo,
    agrupar,
    setAgrupar,
    expandidos,
    currentPageGrupos,
    setCurrentPageGrupos,
    agoraCodeToNombre,
    localesOrdenados,
    usuariosUnicos,
    usuariosUnicosFiltrados,
    rowsVisibles,
    sortedRows,
    grupos,
    totalPagesGrupos,
    effectivePageGrupos,
    paginatedGrupos,
    kpis,
    totalesTabla,
    totalPages,
    effectivePage,
    paginatedList,
    localesConDatos,
    getValorCelda,
    toggleTipo,
    toggleLocal,
    onConsultar,
    onRecargar,
    toggleUsuario,
    seleccionarTodosUsuarios,
    onSort,
    toggleGrupo,
    handleOpenMassDownload,
    toggleMassLocal,
    toggleMassAll,
    exportarPdfConsolidado,
    exportarPdfResumen,
    handleMassDownload,
    exportarExcel,
  };
}

export type ControlExcepcionesModel = ReturnType<typeof useControlExcepciones>;
