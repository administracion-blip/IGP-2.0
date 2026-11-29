import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useAuth } from '../../../contexts/AuthContext';
import { useBreakpoint } from '../../../hooks/useBreakpoint';
import { apiFetch, errorMessage } from '../../../utils/api';
import { formatCreadoEn, formatFecha } from '../../../utils/formatFecha';
import { formatMoneda } from '../../../utils/formatMoneda';
import { SelectorDesplegable } from '../../../components/SelectorDesplegable';
import { AyudaDesplegable } from '../../../components/ui/AyudaDesplegable';
import { PostitTooltip } from '../../../components/PostitTooltip';
import { EstadoAlbaranBadge } from '../../../components/albaranes/EstadoAlbaranBadge';
import { colors, fontFamily, fontSizes, radius, statusColors, typography } from '../../../constants/theme';
import { MIN_TOUCH, SPACING } from '../../../constants/layout';
import {
  API_ALBARANES,
  ESTADOS_ALBARAN,
  ETIQUETA_ESTADO,
  MAX_ARCHIVOS_LOTE,
  albaranEnCurso,
  colorEstado,
  ESTADOS_PROVEEDOR,
  elegirArchivosAlbaran,
  fusionarPrimeraPagina,
  leerJson,
  rutaAlbaran,
  rutaLote,
  subirLoteAlbaranes,
  textoDuplicado,
  textoPedidoBandeja,
  textoProgreso,
  textosAvisos,
  type AlbaranResumen,
  type AlmacenAlbaranes,
  type EstadoAlbaran,
  type LoteResumen,
  type RespuestaBandeja,
} from '../../../lib/albaranesProveedor';

const CLAVE_ALMACEN = 'albaranesProveedor.warehouseId';
const LIMITE = 50;
const REFRESCO_MS = 10000;

const COLUMNAS = [
  { key: 'estado', label: 'Creado · estado', width: 200 },
  { key: 'proveedor', label: 'Proveedor', width: 230 },
  { key: 'documento', label: 'Nº · fecha proveedor', width: 170 },
  { key: 'pedido', label: 'Pedido', width: 140 },
  { key: 'total', label: 'Total leído', width: 110, align: 'right' as const },
  { key: 'paginas', label: 'Págs.', width: 60, align: 'center' as const },
  { key: 'lote', label: 'Lote', width: 150 },
  { key: 'acciones', label: '', width: 130 },
];
const ANCHO_TABLA = COLUMNAS.reduce((s, c) => s + c.width, 0);

type Mensaje = { tipo: 'ok' | 'error'; texto: string };

/** Los albaranes ya leídos abren su pantalla; los que están en curso, el lote. */
function rutaFila(a: AlbaranResumen) {
  return albaranEnCurso(a) ? rutaLote(a.loteId, a.albaranId) : rutaAlbaran(a.albaranId);
}

export default function AlbaranesProveedorBandeja() {
  const router = useRouter();
  const { hasPermiso } = useAuth();
  const puedeVer = hasPermiso('albaranes.ver');
  const puedeSubir = hasPermiso('albaranes.subir');
  const { isPhone, shouldStackPanels, shouldStackToolbar } = useBreakpoint();
  const modoTarjetas = shouldStackPanels;

  const [almacenes, setAlmacenes] = useState<AlmacenAlbaranes[]>([]);
  const [cargandoAlmacenes, setCargandoAlmacenes] = useState(true);
  const [errorAlmacenes, setErrorAlmacenes] = useState<string | null>(null);
  const [warehouseId, setWarehouseId] = useState<string | null>(null);
  const preferidoRef = useRef<string | null>(null);
  const [preferenciaLeida, setPreferenciaLeida] = useState(false);

  const [estados, setEstados] = useState<EstadoAlbaran[]>([]);
  const [filas, setFilas] = useState<AlbaranResumen[]>([]);
  const [lotes, setLotes] = useState<Record<string, LoteResumen>>({});
  const [cursor, setCursor] = useState<string | null>(null);
  const [cargando, setCargando] = useState(false);
  const [cargandoMas, setCargandoMas] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [subiendo, setSubiendo] = useState(false);
  const [reintentando, setReintentando] = useState<string | null>(null);
  const [mensaje, setMensaje] = useState<Mensaje | null>(null);
  const [recarga, setRecarga] = useState(0);

  const peticionRef = useRef(0);
  const refrescandoRef = useRef(false);
  /** Ids de la última primera página pedida y si ya se cargaron páginas posteriores. */
  const idsPrimeraRef = useRef<Set<string>>(new Set());
  const masCargadoRef = useRef(false);

  useEffect(() => {
    let vivo = true;
    AsyncStorage.getItem(CLAVE_ALMACEN)
      .then((v) => {
        if (vivo) preferidoRef.current = v && v.trim() ? v.trim() : null;
      })
      .catch(() => {
        /* solo es una preferencia */
      })
      .finally(() => {
        if (vivo) setPreferenciaLeida(true);
      });
    return () => {
      vivo = false;
    };
  }, []);

  useEffect(() => {
    if (!puedeVer) return;
    let vivo = true;
    setCargandoAlmacenes(true);
    apiFetch(`${API_ALBARANES}/almacenes`)
      .then(async (res) => {
        const data = await leerJson<{ almacenes: AlmacenAlbaranes[] }>(res);
        if (!vivo) return;
        if (!res.ok) throw new Error(data.error || 'No se pudieron cargar los almacenes');
        const lista = (Array.isArray(data.almacenes) ? data.almacenes : [])
          .map((a) => ({ warehouseId: String(a.warehouseId), nombre: String(a.nombre || a.warehouseId) }))
          .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
        setAlmacenes(lista);
        setErrorAlmacenes(null);
      })
      .catch((e) => {
        if (vivo) setErrorAlmacenes(errorMessage(e, 'No se pudieron cargar los almacenes'));
      })
      .finally(() => {
        if (vivo) setCargandoAlmacenes(false);
      });
    return () => {
      vivo = false;
    };
  }, [puedeVer]);

  useEffect(() => {
    if (!preferenciaLeida || almacenes.length === 0) return;
    setWarehouseId((prev) => {
      if (prev && almacenes.some((a) => a.warehouseId === prev)) return prev;
      const guardado = preferidoRef.current;
      if (guardado && almacenes.some((a) => a.warehouseId === guardado)) return guardado;
      return almacenes[0].warehouseId;
    });
  }, [preferenciaLeida, almacenes]);

  useEffect(() => {
    if (!warehouseId) return;
    preferidoRef.current = warehouseId;
    AsyncStorage.setItem(CLAVE_ALMACEN, warehouseId).catch(() => {
      /* solo es una preferencia */
    });
  }, [warehouseId]);

  const consultar = useCallback(
    async (opts: { cursor?: string | null; limite?: number }) => {
      if (!warehouseId) return { albaranes: [], cursor: null, lotes: {} } as RespuestaBandeja;
      let qs = `warehouseId=${encodeURIComponent(warehouseId)}&limite=${opts.limite ?? LIMITE}`;
      if (estados.length) qs += `&estado=${encodeURIComponent(estados.join(','))}`;
      if (opts.cursor) qs += `&cursor=${encodeURIComponent(opts.cursor)}`;
      const res = await apiFetch(`${API_ALBARANES}/albaranes?${qs}`);
      const data = await leerJson<RespuestaBandeja>(res);
      if (!res.ok) throw new Error(data.error || 'No se pudieron cargar los albaranes');
      return {
        albaranes: Array.isArray(data.albaranes) ? data.albaranes : [],
        cursor: data.cursor ?? null,
        lotes: data.lotes ?? {},
      } as RespuestaBandeja;
    },
    [warehouseId, estados],
  );

  useEffect(() => {
    if (!puedeVer || !warehouseId) return;
    const id = ++peticionRef.current;
    setCargando(true);
    setError(null);
    setFilas([]);
    setCursor(null);
    idsPrimeraRef.current = new Set();
    masCargadoRef.current = false;
    consultar({})
      .then((r) => {
        if (id !== peticionRef.current) return;
        idsPrimeraRef.current = new Set(r.albaranes.map((f) => f.albaranId));
        setFilas(r.albaranes);
        setCursor(r.cursor);
        setLotes(r.lotes);
      })
      .catch((e) => {
        if (id === peticionRef.current) setError(errorMessage(e, 'No se pudieron cargar los albaranes'));
      })
      .finally(() => {
        if (id === peticionRef.current) setCargando(false);
      });
  }, [puedeVer, warehouseId, consultar, recarga]);

  const cargarMas = useCallback(async () => {
    if (!cursor || cargandoMas) return;
    const id = peticionRef.current;
    setCargandoMas(true);
    try {
      const r = await consultar({ cursor });
      if (id !== peticionRef.current) return;
      masCargadoRef.current = true;
      setFilas((prev) => {
        const vistos = new Set(prev.map((f) => f.albaranId));
        return [...prev, ...r.albaranes.filter((f) => !vistos.has(f.albaranId))];
      });
      setCursor(r.cursor);
      setLotes((prev) => ({ ...prev, ...r.lotes }));
    } catch (e) {
      if (id === peticionRef.current) setError(errorMessage(e, 'No se pudieron cargar más albaranes'));
    } finally {
      setCargandoMas(false);
    }
  }, [cursor, cargandoMas, consultar]);

  /** Vuelve a pedir solo la primera página y la fusiona con lo ya cargado. */
  const refrescar = useCallback(async () => {
    if (refrescandoRef.current || !warehouseId) return;
    refrescandoRef.current = true;
    const id = peticionRef.current;
    try {
      const r = await consultar({});
      if (id !== peticionRef.current) return;
      const anterior = idsPrimeraRef.current;
      idsPrimeraRef.current = new Set(r.albaranes.map((f) => f.albaranId));
      setFilas((prev) => fusionarPrimeraPagina(prev, anterior, r.albaranes, r.cursor != null));
      if (!masCargadoRef.current) setCursor(r.cursor);
      setLotes((prev) => ({ ...prev, ...r.lotes }));
    } catch {
      /* el refresco es silencioso; el error se ve al recargar a mano */
    } finally {
      refrescandoRef.current = false;
    }
  }, [warehouseId, consultar]);

  const hayEnCurso = useMemo(() => filas.some(albaranEnCurso), [filas]);

  useFocusEffect(
    useCallback(() => {
      if (!hayEnCurso) return undefined;
      const t = setInterval(() => void refrescar(), REFRESCO_MS);
      return () => clearInterval(t);
    }, [hayEnCurso, refrescar]),
  );

  const primerFocoRef = useRef(true);
  useFocusEffect(
    useCallback(() => {
      if (primerFocoRef.current) {
        primerFocoRef.current = false;
        return;
      }
      void refrescar();
    }, [refrescar]),
  );

  const alternarEstado = (e: EstadoAlbaran) => {
    setEstados((prev) => (prev.includes(e) ? prev.filter((x) => x !== e) : [...prev, e]));
  };

  const subir = async () => {
    if (!warehouseId || subiendo) return;
    setMensaje(null);
    let archivos;
    try {
      archivos = await elegirArchivosAlbaran();
    } catch (e) {
      setMensaje({ tipo: 'error', texto: errorMessage(e, 'No se pudo abrir el selector de archivos') });
      return;
    }
    if (!archivos?.length) return;
    if (archivos.length > MAX_ARCHIVOS_LOTE) {
      setMensaje({ tipo: 'error', texto: `Máximo ${MAX_ARCHIVOS_LOTE} archivos por subida.` });
      return;
    }
    setSubiendo(true);
    try {
      const { loteId } = await subirLoteAlbaranes(warehouseId, archivos);
      router.push(rutaLote(loteId) as never);
    } catch (e) {
      setMensaje({ tipo: 'error', texto: errorMessage(e, 'No se pudieron subir los albaranes') });
    } finally {
      setSubiendo(false);
    }
  };

  const reintentar = async (a: AlbaranResumen) => {
    setReintentando(a.albaranId);
    setMensaje(null);
    try {
      const res = await apiFetch(`${API_ALBARANES}/albaranes/${encodeURIComponent(a.albaranId)}/reintentar`, {
        method: 'POST',
      });
      const data = await leerJson<{ ok: boolean; estado: EstadoAlbaran }>(res);
      if (!res.ok) throw new Error(data.error || 'No se pudo reintentar');
      const estado = data.estado;
      if (estado) {
        setFilas((prev) =>
          prev.map((f) => (f.albaranId === a.albaranId ? { ...f, estado, motivoError: null, faseError: null } : f)),
        );
      }
    } catch (e) {
      setMensaje({ tipo: 'error', texto: errorMessage(e, 'No se pudo reintentar') });
    } finally {
      setReintentando(null);
      await refrescar();
    }
  };

  if (!puedeVer) {
    return (
      <View style={styles.centro}>
        <MaterialIcons name="lock-outline" size={32} color={colors.textMuted} />
        <Text style={styles.sinPermisoText}>No tienes permiso para ver los albaranes de proveedor.</Text>
        <TouchableOpacity onPress={() => router.back()} style={styles.btnPrimario}>
          <Text style={styles.btnPrimarioText}>Volver</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const almacenNombre = almacenes.find((a) => a.warehouseId === warehouseId)?.nombre;

  const celdaProveedor = (a: AlbaranResumen) => {
    if (a.proveedorNombre) {
      return (
        <Text style={[styles.cellText, styles.cellBold]} numberOfLines={1}>
          {a.proveedorNombre}
        </Text>
      );
    }
    return (
      <View>
        {puedeSubir && !albaranEnCurso(a) ? (
          <TouchableOpacity
            onPress={() =>
              router.push(
                (ESTADOS_PROVEEDOR.includes(a.estado) ? rutaAlbaran(a.albaranId) : rutaLote(a.loteId, a.albaranId)) as never,
              )
            }
            hitSlop={6}
          >
            <Text style={styles.link}>Elegir proveedor</Text>
          </TouchableOpacity>
        ) : (
          <Text style={styles.cellMuted}>Sin proveedor</Text>
        )}
        {a.proveedorNombreLeido ? (
          <Text style={styles.cellMuted} numberOfLines={1}>
            Leído: {a.proveedorNombreLeido}
          </Text>
        ) : null}
      </View>
    );
  };

  const acciones = (a: AlbaranResumen) => (
    <View style={styles.acciones}>
      <AyudaDesplegable tipo="aviso" titulo="Avisos" textos={textosAvisos(a.avisos)} />
      {a.estado === 'error_lectura' && puedeSubir ? (
        <TouchableOpacity
          style={[styles.btnSecundario, isPhone && styles.btnTactil]}
          onPress={() => void reintentar(a)}
          disabled={reintentando === a.albaranId}
        >
          {reintentando === a.albaranId ? (
            <ActivityIndicator size="small" color={colors.accent} />
          ) : (
            <MaterialIcons name="refresh" size={16} color={colors.accent} />
          )}
          <Text style={styles.btnSecundarioText}>Reintentar</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );

  const documento = (a: AlbaranResumen) =>
    [a.numeroProveedor || '—', a.fechaProveedor ? formatFecha(a.fechaProveedor) : null].filter(Boolean).join(' · ');

  const iconoDuplicado = (a: AlbaranResumen) =>
    a.duplicado ? (
      <PostitTooltip text={textoDuplicado(a.duplicado)}>
        <MaterialIcons name="content-copy" size={16} color={colors.danger} />
      </PostitTooltip>
    ) : null;

  const textoPedidoFila = (a: AlbaranResumen) =>
    textoPedidoBandeja({
      pedido: a.pedido ?? null,
      sinPedido: a.sinPedido === true,
      numCandidatos: a.numCandidatos ?? 0,
      estado: a.estado,
    });

  const renderTarjeta = (a: AlbaranResumen) => (
    <TouchableOpacity
      key={a.albaranId}
      style={styles.tarjeta}
      activeOpacity={0.8}
      onPress={() => router.push(rutaFila(a) as never)}
    >
      <View style={styles.tarjetaFila}>
        <EstadoAlbaranBadge estado={a.estado} />
        <Text style={styles.cellMuted}>{formatCreadoEn(a.creadoEn)}</Text>
      </View>
      {a.motivoError ? <Text style={styles.motivoError}>{a.motivoError}</Text> : null}
      {a.duplicado ? <Text style={styles.motivoError}>{textoDuplicado(a.duplicado)}</Text> : null}
      {celdaProveedor(a)}
      <Text style={styles.cellText}>{documento(a)}</Text>
      <Text style={styles.cellMuted}>Pedido: {textoPedidoFila(a)}</Text>
      <View style={styles.tarjetaFila}>
        <Text style={[styles.cellText, styles.cellBold]}>{formatMoneda(a.totalesLeidos?.total)}</Text>
        <Text style={styles.cellMuted}>
          {a.numPaginas} {a.numPaginas === 1 ? 'pág.' : 'págs.'} · {textoProgreso(lotes[a.loteId]?.progreso)}
        </Text>
      </View>
      {acciones(a)}
    </TouchableOpacity>
  );

  const renderFila = (a: AlbaranResumen, i: number) => (
    <TouchableOpacity
      key={a.albaranId}
      style={[styles.row, i % 2 === 1 && styles.rowAlt]}
      activeOpacity={0.7}
      onPress={() => router.push(rutaFila(a) as never)}
    >
      <View style={[styles.cell, { width: COLUMNAS[0].width }]}>
        <Text style={styles.cellMuted}>{formatCreadoEn(a.creadoEn)}</Text>
        <EstadoAlbaranBadge estado={a.estado} />
        {a.motivoError ? (
          <Text style={styles.motivoError} numberOfLines={2}>
            {a.motivoError}
          </Text>
        ) : null}
      </View>
      <View style={[styles.cell, { width: COLUMNAS[1].width }]}>{celdaProveedor(a)}</View>
      <View style={[styles.cell, { width: COLUMNAS[2].width }]}>
        <View style={styles.celdaFila}>
          {iconoDuplicado(a)}
          <Text style={[styles.cellText, styles.flexShrink]} numberOfLines={1}>
            {documento(a)}
          </Text>
        </View>
      </View>
      <View style={[styles.cell, { width: COLUMNAS[3].width }]}>
        <Text style={styles.cellText} numberOfLines={1}>
          {textoPedidoFila(a)}
        </Text>
      </View>
      <View style={[styles.cell, { width: COLUMNAS[4].width }]}>
        <Text style={[styles.cellText, styles.textRight]}>{formatMoneda(a.totalesLeidos?.total)}</Text>
      </View>
      <View style={[styles.cell, { width: COLUMNAS[5].width }]}>
        <Text style={[styles.cellText, styles.textCenter]}>{a.numPaginas}</Text>
      </View>
      <View style={[styles.cell, { width: COLUMNAS[6].width }]}>
        <Text style={styles.cellText} numberOfLines={2}>
          {textoProgreso(lotes[a.loteId]?.progreso)}
        </Text>
      </View>
      <View style={[styles.cell, { width: COLUMNAS[7].width }]}>{acciones(a)}</View>
    </TouchableOpacity>
  );

  const cuerpoLista = () => {
    if (cargando && filas.length === 0) {
      return (
        <View style={styles.vacio}>
          <ActivityIndicator size="large" color={colors.accent} />
          <Text style={styles.vacioText}>Cargando albaranes…</Text>
        </View>
      );
    }
    if (error && filas.length === 0) {
      return (
        <View style={styles.vacio}>
          <MaterialIcons name="error-outline" size={32} color={colors.danger} />
          <Text style={styles.errorText}>{error}</Text>
        </View>
      );
    }
    if (filas.length === 0) {
      return (
        <View style={styles.vacio}>
          <MaterialIcons name="inbox" size={40} color={colors.borderStrong} />
          <Text style={styles.vacioText}>
            {cursor
              ? 'Nada en este tramo. Pulsa «Cargar más» para seguir buscando.'
              : estados.length
                ? 'No hay albaranes con esos estados.'
                : 'Todavía no hay albaranes en este almacén.'}
          </Text>
        </View>
      );
    }
    return modoTarjetas ? (
      <View style={styles.tarjetas}>{filas.map(renderTarjeta)}</View>
    ) : (
      <ScrollView horizontal contentContainerStyle={styles.tablaScroll}>
        <View style={{ width: ANCHO_TABLA }}>
          <View style={styles.tableHeader}>
            {COLUMNAS.map((c) => (
              <View key={c.key} style={[styles.thCell, { width: c.width }]}>
                <Text
                  style={[styles.thText, c.align === 'right' && styles.textRight, c.align === 'center' && styles.textCenter]}
                  numberOfLines={1}
                >
                  {c.label}
                </Text>
              </View>
            ))}
          </View>
          {filas.map(renderFila)}
        </View>
      </ScrollView>
    );
  };

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={[styles.backBtn, isPhone && styles.btnTactil]}>
          <MaterialIcons name="arrow-back" size={22} color={colors.textPrimary} />
        </TouchableOpacity>
        <View style={styles.headerTitleWrap}>
          <View style={styles.tituloFila}>
            <Text style={styles.headerTitle}>Albaranes de proveedor</Text>
            <AyudaDesplegable
              tipo="info"
              textos={[
                `Sube los albaranes escaneados: PDF o fotos, hasta ${MAX_ARCHIVOS_LOTE} a la vez.`,
                'IGP separa las páginas por albarán y lee proveedor, número, fecha y totales.',
                'Pulsa una fila para abrir el albarán; los que aún se están leyendo abren su lote.',
              ]}
            />
          </View>
          <Text style={styles.headerSubtitle}>
            {almacenNombre ?? 'Elige almacén'}
            {filas.length ? ` · ${filas.length} albaranes` : ''}
          </Text>
        </View>
      </View>

      <View style={[styles.toolbar, shouldStackToolbar && styles.toolbarApilada]}>
        <SelectorDesplegable
          style={shouldStackToolbar ? undefined : styles.selectorAlmacen}
          placeholder={errorAlmacenes ? 'Sin almacenes' : 'Elige almacén…'}
          icono="warehouse"
          opciones={almacenes.map((a) => ({ id: a.warehouseId, titulo: a.nombre }))}
          valorId={warehouseId}
          onSeleccionar={setWarehouseId}
          tituloLista="Almacén"
          iconoLista="warehouse"
          loading={cargandoAlmacenes}
          buscador={almacenes.length > 8}
          buscadorPlaceholder="Buscar almacén…"
          vacioTexto="No tienes almacenes con acceso."
        />
        <View style={styles.toolbarDerecha}>
          <TouchableOpacity
            style={[styles.btnSecundario, isPhone && styles.btnTactil]}
            onPress={() => setRecarga((n) => n + 1)}
            disabled={!warehouseId || cargando}
            accessibilityLabel="Recargar"
          >
            <MaterialIcons name="refresh" size={18} color={colors.accent} />
            {isPhone ? null : <Text style={styles.btnSecundarioText}>Recargar</Text>}
          </TouchableOpacity>
          {puedeSubir ? (
            <TouchableOpacity
              style={[styles.btnPrimario, isPhone && styles.btnTactil, (!warehouseId || subiendo) && styles.btnDeshabilitado]}
              onPress={() => void subir()}
              disabled={!warehouseId || subiendo}
            >
              {subiendo ? (
                <ActivityIndicator size="small" color={colors.surface} />
              ) : (
                <MaterialIcons name="upload-file" size={18} color={colors.surface} />
              )}
              <Text style={styles.btnPrimarioText}>{subiendo ? 'Subiendo…' : 'Subir albaranes'}</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      </View>

      {errorAlmacenes ? (
        <View style={styles.barraError}>
          <MaterialIcons name="error-outline" size={16} color={colors.danger} />
          <Text style={styles.errorText}>{errorAlmacenes}</Text>
        </View>
      ) : null}

      <View style={styles.chips}>
        <View style={styles.chipsFila}>
          {ESTADOS_ALBARAN.map((e) => {
            const activo = estados.includes(e);
            const c = colorEstado(e);
            return (
              <TouchableOpacity
                key={e}
                onPress={() => alternarEstado(e)}
                style={[
                  styles.chip,
                  isPhone && styles.chipTactil,
                  activo && { backgroundColor: c.bg, borderColor: c.text },
                ]}
              >
                <Text style={[styles.chipText, activo && { color: c.text, fontFamily: fontFamily.semibold }]}>
                  {ETIQUETA_ESTADO[e]}
                </Text>
              </TouchableOpacity>
            );
          })}
          {estados.length ? (
            <TouchableOpacity onPress={() => setEstados([])} style={[styles.chipLimpiar, isPhone && styles.chipTactil]}>
              <MaterialIcons name="close" size={14} color={colors.textMuted} />
              <Text style={styles.chipText}>Todos</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      </View>

      {mensaje ? (
        <View style={[styles.barraMensaje, mensaje.tipo === 'error' && styles.barraError]}>
          <MaterialIcons
            name={mensaje.tipo === 'error' ? 'error-outline' : 'check-circle'}
            size={16}
            color={mensaje.tipo === 'error' ? colors.danger : colors.success}
          />
          <Text style={[styles.mensajeText, mensaje.tipo === 'error' && styles.errorText]}>{mensaje.texto}</Text>
          <TouchableOpacity onPress={() => setMensaje(null)} hitSlop={8}>
            <MaterialIcons name="close" size={14} color={colors.textMuted} />
          </TouchableOpacity>
        </View>
      ) : null}

      {error && filas.length > 0 ? (
        <View style={styles.barraError}>
          <MaterialIcons name="error-outline" size={16} color={colors.danger} />
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : null}

      <ScrollView style={styles.lista} contentContainerStyle={styles.listaContent}>
        {cuerpoLista()}
        {cursor && !cargando ? (
          <TouchableOpacity
            style={[styles.btnCargarMas, isPhone && styles.btnTactil]}
            onPress={() => void cargarMas()}
            disabled={cargandoMas}
          >
            {cargandoMas ? <ActivityIndicator size="small" color={colors.accent} /> : null}
            <Text style={styles.btnSecundarioText}>Cargar más</Text>
          </TouchableOpacity>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  centro: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: SPACING.md, padding: SPACING.xl },
  sinPermisoText: { fontSize: 15, color: colors.textMuted, textAlign: 'center' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SPACING.lg,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    gap: 10,
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 8,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
  },
  headerTitleWrap: { flex: 1, minWidth: 0 },
  tituloFila: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs },
  headerTitle: {
    fontSize: fontSizes[20],
    fontFamily: fontFamily.semibold,
    fontWeight: typography.boton.fontWeight,
    color: colors.textStrong,
  },
  headerSubtitle: { fontSize: fontSizes[12], fontFamily: fontFamily.regular, color: colors.textMuted, marginTop: 2 },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.md,
  },
  toolbarApilada: { flexDirection: 'column', alignItems: 'stretch' },
  selectorAlmacen: { width: 320 },
  toolbarDerecha: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, marginLeft: 'auto' },
  chips: { paddingHorizontal: SPACING.lg, paddingVertical: SPACING.sm },
  chipsFila: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    justifyContent: 'center',
  },
  chipTactil: { minHeight: MIN_TOUCH, paddingHorizontal: 14 },
  chipLimpiar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
  },
  chipText: { fontSize: fontSizes[12], fontFamily: fontFamily.regular, color: colors.textPrimary },
  lista: { flex: 1 },
  listaContent: { paddingHorizontal: SPACING.lg, paddingBottom: SPACING.xl },
  tablaScroll: { flexGrow: 1 },
  tableHeader: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingVertical: SPACING.sm,
  },
  thCell: { paddingHorizontal: 6 },
  thText: { fontSize: typography.etiqueta.fontSize, fontFamily: fontFamily.regular, color: colors.textMuted },
  row: {
    flexDirection: 'row',
    minHeight: 48,
    paddingVertical: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    backgroundColor: colors.surface,
  },
  rowAlt: { backgroundColor: colors.bg },
  cell: { paddingHorizontal: 6, justifyContent: 'center', gap: 3 },
  celdaFila: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  flexShrink: { flexShrink: 1 },
  cellText: { fontSize: fontSizes[13], fontFamily: fontFamily.regular, color: colors.textPrimary },
  cellBold: { fontFamily: fontFamily.semibold, color: colors.textStrong },
  cellMuted: { fontSize: fontSizes[12], fontFamily: fontFamily.regular, color: colors.textMuted },
  textRight: { textAlign: 'right', fontVariant: ['tabular-nums'] },
  textCenter: { textAlign: 'center' },
  motivoError: { fontSize: fontSizes[12], fontFamily: fontFamily.regular, color: statusColors.danger.text },
  link: { fontSize: fontSizes[13], fontFamily: fontFamily.semibold, color: colors.accent },
  acciones: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs, flexWrap: 'wrap' },
  tarjetas: { gap: SPACING.sm, paddingTop: SPACING.sm },
  tarjeta: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: SPACING.md,
    gap: 6,
  },
  tarjetaFila: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: SPACING.sm },
  vacio: { alignItems: 'center', justifyContent: 'center', paddingVertical: 48, gap: SPACING.md },
  vacioText: { fontSize: fontSizes[14], color: colors.textMuted, textAlign: 'center', maxWidth: 380 },
  errorText: { flexShrink: 1, fontSize: fontSizes[13], color: colors.danger },
  barraError: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginHorizontal: SPACING.lg,
    marginBottom: SPACING.xs,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: radius.sm,
    backgroundColor: statusColors.danger.bg,
  },
  barraMensaje: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginHorizontal: SPACING.lg,
    marginBottom: SPACING.xs,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: radius.sm,
    backgroundColor: statusColors.success.bg,
  },
  mensajeText: { flex: 1, fontSize: fontSizes[13], color: colors.textPrimary },
  btnPrimario: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.accent,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 8,
    justifyContent: 'center',
  },
  btnPrimarioText: { color: colors.surface, fontFamily: fontFamily.semibold, fontSize: fontSizes[14] },
  btnSecundario: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.accent,
    backgroundColor: colors.surface,
    justifyContent: 'center',
  },
  btnSecundarioText: { color: colors.accent, fontFamily: fontFamily.semibold, fontSize: fontSizes[13] },
  btnTactil: { minHeight: MIN_TOUCH, minWidth: MIN_TOUCH },
  btnDeshabilitado: { opacity: 0.5 },
  btnCargarMas: {
    flexDirection: 'row',
    alignSelf: 'center',
    alignItems: 'center',
    gap: 6,
    marginTop: SPACING.md,
    paddingHorizontal: 18,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.accent,
    backgroundColor: colors.surface,
  },
});
