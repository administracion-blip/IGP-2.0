import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect, useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { useAuth } from '../../../../contexts/AuthContext';
import { useBreakpoint } from '../../../../hooks/useBreakpoint';
import { useConfirmar } from '../../../../hooks/useConfirmar';
import { apiFetch, errorMessage } from '../../../../utils/api';
import { formatCreadoEn, formatFecha } from '../../../../utils/formatFecha';
import { formatMoneda } from '../../../../utils/formatMoneda';
import { abrirEnlaceExterno } from '../../../../utils/enlaceExterno';
import { AyudaDesplegable } from '../../../../components/ui/AyudaDesplegable';
import { PostitTooltip } from '../../../../components/PostitTooltip';
import { EstadoAlbaranBadge } from '../../../../components/albaranes/EstadoAlbaranBadge';
import { DescartarAlbaranModal } from '../../../../components/albaranes/DescartarAlbaranModal';
import { SelectorProveedorAlbaran } from '../../../../components/albaranes/SelectorProveedorAlbaran';
import { colors, fontFamily, fontSizes, radius, statusColors, typography } from '../../../../constants/theme';
import { MIN_TOUCH, SPACING } from '../../../../constants/layout';
import {
  API_ALBARANES,
  ETIQUETA_ESTADO_LOTE,
  albaranEnCurso,
  clavePagina,
  clonarGrupos,
  descartarLote,
  leerJson,
  sePuedeDescartar,
  mismaSeparacion,
  normalizarAlbaran,
  quitarPagina,
  rutaAlbaran,
  separarDesde,
  textoProgreso,
  textosAvisos,
  totalPaginas,
  unirConAnterior,
  type AlbaranResumen,
  type EstadoAlbaran,
  type GrupoSeparacion,
  type PaginaRef,
  type PaginaVista,
  type RespuestaAlbaran,
  type RespuestaLote,
} from '../../../../lib/albaranesProveedor';

const REFRESCO_MS = 4000;
const MINUTOS_ATASCADO = 10;
/** Las URL firmadas valen 15 min; a partir de 10 se piden de nuevo antes de usarlas. */
const URL_CADUCA_MS = 10 * 60 * 1000;
const ESTADOS_EDITABLES: EstadoAlbaran[] = ['para_revisar', 'con_diferencias', 'sin_pedido', 'error_lectura'];
const RUTA_BANDEJA = '/compras/albaranes-proveedor';

type Mensaje = { tipo: 'ok' | 'error'; texto: string };
type PosicionPagina = { gi: number; pi: number };

function normalizarLote(data: Partial<RespuestaLote>): RespuestaLote | null {
  if (!data.lote) return null;
  const lote = data.lote;
  return {
    lote: {
      ...lote,
      archivos: Array.isArray(lote.archivos) ? lote.archivos : [],
      separacion: Array.isArray(lote.separacion) ? lote.separacion : [],
      paginasQuitadas: Array.isArray(lote.paginasQuitadas) ? lote.paginasQuitadas : [],
      editable: lote.editable === true,
    },
    albaranes: Array.isArray(data.albaranes) ? data.albaranes : [],
    paginas: Array.isArray(data.paginas) ? data.paginas : [],
  };
}

function formatNumero(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(Number(n))) return '—';
  return Number(n).toLocaleString('es-ES', { maximumFractionDigits: 3 });
}

function leyendoAtascado(a: AlbaranResumen): boolean {
  if (a.estado !== 'leyendo') return false;
  const t = Date.parse(a.actualizadoEn);
  return Number.isFinite(t) && Date.now() - t >= MINUTOS_ATASCADO * 60 * 1000;
}

export default function LoteAlbaranesScreen() {
  const router = useRouter();
  const navigation = useNavigation();
  const params = useLocalSearchParams<{ loteId: string; albaranId?: string }>();
  const loteId = String(params.loteId ?? '');
  const { hasPermiso } = useAuth();
  const puedeVer = hasPermiso('albaranes.ver');
  const puedeSubir = hasPermiso('albaranes.subir');
  const { isPhone, shouldStackPanels } = useBreakpoint();
  const { confirmar, ConfirmarView } = useConfirmar();

  const [datos, setDatos] = useState<RespuestaLote | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [borrador, setBorrador] = useState<GrupoSeparacion[] | null>(null);
  const [cambiosRemotos, setCambiosRemotos] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [mensaje, setMensaje] = useState<Mensaje | null>(null);
  const [seleccion, setSeleccion] = useState<string | null>(params.albaranId ? String(params.albaranId) : null);
  const [panelAbierto, setPanelAbierto] = useState(false);
  const [paginaGrande, setPaginaGrande] = useState<string | null>(null);
  const [detalle, setDetalle] = useState<RespuestaAlbaran | null>(null);
  const [cargandoDetalle, setCargandoDetalle] = useState(false);
  const [errorDetalle, setErrorDetalle] = useState<string | null>(null);
  const [reintentando, setReintentando] = useState(false);
  const [descarteAbierto, setDescarteAbierto] = useState(false);
  const [descartando, setDescartando] = useState(false);

  const servidor = useMemo(() => datos?.lote.separacion ?? [], [datos]);
  const grupos = borrador ?? servidor;
  const sucio = borrador != null && !mismaSeparacion(borrador, servidor);
  const sucioRef = useRef(false);
  sucioRef.current = sucio;
  /** Versión del lote sobre la que se empezó el borrador. */
  const versionBaseRef = useRef<string | null>(null);
  const seqRef = useRef(0);
  const enVueloRef = useRef(0);
  /** Momento de la última carga del lote: las URL firmadas caducan a los 15 min. */
  const cargadoEnRef = useRef(0);
  /** URL que ya han fallado y provocado una recarga (una sola vez por URL). */
  const urlsFallidasRef = useRef<Set<string>>(new Set());

  const editable = !!datos?.lote.editable;
  const puedeEditar = puedeSubir && editable && !guardando;

  const aplicarDatos = useCallback((nuevo: RespuestaLote) => {
    setDatos(nuevo);
    cargadoEnRef.current = Date.now();
    if (sucioRef.current) {
      if (nuevo.lote.version !== versionBaseRef.current) setCambiosRemotos(true);
      return;
    }
    setBorrador(null);
    setCambiosRemotos(false);
    versionBaseRef.current = nuevo.lote.version;
  }, []);

  const cargar = useCallback(
    async (silencioso = false): Promise<RespuestaLote | null> => {
      if (!loteId) return null;
      const seq = ++seqRef.current;
      enVueloRef.current += 1;
      if (!silencioso) {
        setCargando(true);
        setError(null);
      }
      try {
        const res = await apiFetch(`${API_ALBARANES}/lotes/${encodeURIComponent(loteId)}`);
        const data = await leerJson<RespuestaLote>(res);
        const nuevo = res.ok ? normalizarLote(data) : null;
        if (!nuevo) throw new Error(data.error || 'No se pudo cargar el lote');
        if (seq === seqRef.current) aplicarDatos(nuevo);
        return nuevo;
      } catch (e) {
        if (!silencioso && seq === seqRef.current) setError(errorMessage(e, 'No se pudo cargar el lote'));
        return null;
      } finally {
        enVueloRef.current -= 1;
        if (!silencioso && seq === seqRef.current) setCargando(false);
      }
    },
    [loteId, aplicarDatos],
  );

  useEffect(() => {
    if (puedeVer) void cargar();
  }, [puedeVer, cargar]);

  const aplicarDescarteLote = async (motivo: Parameters<typeof descartarLote>[1], comentario: string) => {
    if (!loteId || descartando) return;
    setDescartando(true);
    setMensaje(null);
    try {
      const ids = await descartarLote(loteId, motivo, comentario);
      setDescarteAbierto(false);
      setMensaje({
        tipo: 'ok',
        texto: ids.length === 1 ? '1 albarán descartado.' : `${ids.length} albaranes descartados.`,
      });
      await cargar(true);
    } catch (e) {
      setMensaje({ tipo: 'error', texto: errorMessage(e, 'No se pudo descartar el lote') });
    } finally {
      setDescartando(false);
    }
  };

  const enCurso =
    !!datos &&
    (datos.lote.estado === 'subido' || datos.lote.estado === 'separando' || datos.albaranes.some(albaranEnCurso));

  useFocusEffect(
    useCallback(() => {
      if (!enCurso) return undefined;
      const t = setInterval(() => {
        if (enVueloRef.current === 0) void cargar(true);
      }, REFRESCO_MS);
      return () => clearInterval(t);
    }, [enCurso, cargar]),
  );

  const datosCaducados = useCallback(() => Date.now() - cargadoEnRef.current >= URL_CADUCA_MS, []);

  const primerFocoRef = useRef(true);
  useFocusEffect(
    useCallback(() => {
      if (primerFocoRef.current) {
        primerFocoRef.current = false;
        return;
      }
      void cargar(true);
    }, [cargar]),
  );

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return undefined;
    const alVolver = () => {
      if (document.visibilityState === 'visible' && datosCaducados()) {
        void cargar(true);
      }
    };
    document.addEventListener('visibilitychange', alVolver);
    return () => document.removeEventListener('visibilitychange', alVolver);
  }, [cargar, datosCaducados]);

  const imagenFallida = (url: string | null | undefined) => {
    if (!url || urlsFallidasRef.current.has(url)) return;
    urlsFallidasRef.current.add(url);
    void cargar(true);
  };

  useEffect(() => {
    const quitar = navigation.addListener('beforeRemove', (e) => {
      if (!sucioRef.current) return;
      e.preventDefault();
      void confirmar('Descartar cambios', 'La separación tiene cambios sin guardar. ¿Salir sin guardarlos?', {
        confirmarLabel: 'Descartar',
        variant: 'danger',
      }).then((ok) => {
        if (!ok) return;
        sucioRef.current = false;
        navigation.dispatch(e.data.action);
      });
    });
    return quitar;
  }, [navigation, confirmar]);

  const albaranesPorId = useMemo(
    () => new Map((datos?.albaranes ?? []).map((a) => [a.albaranId, a])),
    [datos],
  );
  const paginasPorClave = useMemo(
    () => new Map((datos?.paginas ?? []).map((p) => [clavePagina(p), p])),
    [datos],
  );
  const variosArchivos = (datos?.lote.archivos.length ?? 0) > 1;

  useEffect(() => {
    if (!datos) return;
    setSeleccion((prev) => {
      if (prev && albaranesPorId.has(prev)) return prev;
      return datos.lote.separacion.find((g) => g.albaranId)?.albaranId ?? datos.albaranes[0]?.albaranId ?? null;
    });
  }, [datos, albaranesPorId]);

  const resumenSel = seleccion ? albaranesPorId.get(seleccion) : undefined;
  const marcaSel = resumenSel ? `${resumenSel.albaranId}|${resumenSel.estado}|${resumenSel.actualizadoEn}` : '';

  useEffect(() => {
    if (!marcaSel || !seleccion) {
      setDetalle(null);
      return undefined;
    }
    let vivo = true;
    setCargandoDetalle(true);
    setErrorDetalle(null);
    apiFetch(`${API_ALBARANES}/albaranes/${encodeURIComponent(seleccion)}`)
      .then(async (res) => {
        const data = await leerJson<RespuestaAlbaran>(res);
        if (!vivo) return;
        if (!res.ok || !data.albaran) throw new Error(data.error || 'No se pudo cargar el albarán');
        setDetalle({
          albaran: normalizarAlbaran(data.albaran),
          lineas: Array.isArray(data.lineas) ? data.lineas : [],
          paginas: Array.isArray(data.paginas) ? data.paginas : [],
          lote: data.lote ?? { loteId, estado: null },
          pedidoVinculado: data.pedidoVinculado ?? null,
          incidencias: Array.isArray(data.incidencias) ? data.incidencias : [],
          faltas: Array.isArray(data.faltas) ? data.faltas : [],
          comparacion: data.comparacion ?? {
            avisosPrecio: [],
            avisoTotal: null,
            avisoFecha: null,
            puedeListo: false,
            motivosNoListo: [],
          },
          confirmable: data.confirmable ?? { ok: false, motivo: null, reintento: false },
        });
      })
      .catch((e) => {
        if (vivo) setErrorDetalle(errorMessage(e, 'No se pudo cargar el albarán'));
      })
      .finally(() => {
        if (vivo) setCargandoDetalle(false);
      });
    return () => {
      vivo = false;
    };
  }, [marcaSel, seleccion, loteId]);

  // ── Edición del borrador ──

  const editar = (fn: (g: GrupoSeparacion[]) => GrupoSeparacion[]) => {
    if (!datos || !puedeEditar) return;
    if (!borrador) versionBaseRef.current = datos.lote.version;
    setBorrador(fn(borrador ?? clonarGrupos(datos.lote.separacion)));
  };

  const descartarBorrador = (version?: string) => {
    sucioRef.current = false;
    setBorrador(null);
    setCambiosRemotos(false);
    versionBaseRef.current = version ?? datos?.lote.version ?? null;
  };

  const pedirDescartar = async () => {
    const ok = await confirmar('Descartar cambios', 'Se perderán los cambios de la separación.', {
      confirmarLabel: 'Descartar',
      variant: 'danger',
    });
    if (ok) descartarBorrador();
  };

  const pedirQuitar = async ({ gi, pi }: PosicionPagina) => {
    const g = grupos[gi];
    if (!g) return;
    if (totalPaginas(grupos) <= 1) {
      setMensaje({ tipo: 'error', texto: 'El lote necesita al menos una página.' });
      return;
    }
    setPaginaGrande(null);
    const ok = await confirmar(
      'Quitar página',
      g.paginas.length === 1
        ? 'Es la única página de este albarán: el albarán desaparecerá al guardar.'
        : 'La página no formará parte de ningún albarán.',
      { confirmarLabel: 'Quitar', variant: 'danger' },
    );
    if (ok) editar((gs) => quitarPagina(gs, gi, pi));
  };

  const guardar = async () => {
    if (!borrador || !datos || !sucio) return;
    setGuardando(true);
    setMensaje(null);
    try {
      const res = await apiFetch(`${API_ALBARANES}/lotes/${encodeURIComponent(loteId)}/separacion`, {
        method: 'PUT',
        body: JSON.stringify({ version: versionBaseRef.current ?? datos.lote.version, grupos: borrador }),
      });
      const data = await leerJson<RespuestaLote>(res);
      if (res.status === 409) {
        const motivo = data.error || 'El lote ha cambiado, recarga.';
        // El 409 no distingue la causa: con la misma versión, el borrador solo
        // sigue valiendo si el bloqueo es temporal (algo en curso).
        const recargado = await cargar(true);
        const mismaVersion = recargado?.lote.version === versionBaseRef.current;
        const algoEnCurso =
          !!recargado &&
          (recargado.lote.estado === 'subido' ||
            recargado.lote.estado === 'separando' ||
            recargado.albaranes.some(albaranEnCurso));
        if (!recargado) {
          setMensaje({ tipo: 'error', texto: motivo });
        } else if (mismaVersion && recargado.lote.editable) {
          setMensaje({ tipo: 'error', texto: `${motivo} Vuelve a guardar.` });
        } else if (mismaVersion && algoEnCurso) {
          setMensaje({ tipo: 'error', texto: `${motivo} Tus cambios se mantienen: guarda cuando termine la lectura.` });
        } else if (mismaVersion) {
          descartarBorrador(recargado.lote.version);
          setMensaje({ tipo: 'error', texto: data.error || 'Esta separación ya no se puede editar.' });
        } else {
          descartarBorrador(recargado.lote.version);
          setMensaje({ tipo: 'error', texto: `${motivo} Se han descartado tus cambios.` });
        }
        return;
      }
      const nuevo = res.ok ? normalizarLote(data) : null;
      if (!nuevo) throw new Error(data.error || 'No se pudo guardar la separación');
      descartarBorrador(nuevo.lote.version);
      aplicarDatos(nuevo);
      setMensaje({ tipo: 'ok', texto: 'Separación guardada. Leyendo albaranes…' });
    } catch (e) {
      setMensaje({ tipo: 'error', texto: errorMessage(e, 'No se pudo guardar la separación') });
    } finally {
      setGuardando(false);
    }
  };

  const reintentar = async (albaranId: string) => {
    setReintentando(true);
    setMensaje(null);
    try {
      const res = await apiFetch(`${API_ALBARANES}/albaranes/${encodeURIComponent(albaranId)}/reintentar`, {
        method: 'POST',
      });
      const data = await leerJson<{ ok: boolean; estado: EstadoAlbaran }>(res);
      if (!res.ok) throw new Error(data.error || 'No se pudo reintentar');
      const estado = data.estado;
      if (estado) {
        setDatos((prev) =>
          prev
            ? {
                ...prev,
                albaranes: prev.albaranes.map((a) =>
                  a.albaranId === albaranId ? { ...a, estado, motivoError: null, faseError: null } : a,
                ),
              }
            : prev,
        );
      }
    } catch (e) {
      setMensaje({ tipo: 'error', texto: errorMessage(e, 'No se pudo reintentar') });
    } finally {
      setReintentando(false);
      await cargar(true);
    }
  };

  const abrirPaginaGrande = (clave: string) => {
    setPaginaGrande(clave);
    if (datosCaducados()) void cargar(true);
  };

  const abrirOriginal = async (indice: number) => {
    let url = datos?.lote.archivos.find((f) => f.indice === indice)?.url ?? null;
    if (datosCaducados()) {
      const recargado = await cargar(true);
      url = recargado?.lote.archivos.find((f) => f.indice === indice)?.url ?? url;
    }
    if (!url) {
      setMensaje({ tipo: 'error', texto: 'El original no está disponible.' });
      return;
    }
    const r = await abrirEnlaceExterno(url);
    if (!r.ok) setMensaje({ tipo: 'error', texto: r.error });
  };

  const proveedorCambiado = (albaran: AlbaranResumen) => {
    setDatos((prev) =>
      prev
        ? { ...prev, albaranes: prev.albaranes.map((a) => (a.albaranId === albaran.albaranId ? { ...a, ...albaran } : a)) }
        : prev,
    );
  };

  const volver = () => {
    if (router.canGoBack()) router.back();
    else router.replace(RUTA_BANDEJA as never);
  };

  const seleccionar = (albaranId: string | null) => {
    if (!albaranId) return;
    setSeleccion(albaranId);
    if (shouldStackPanels) setPanelAbierto(true);
  };

  // ── Página grande ──

  const posicionDe = (clave: string | null): PosicionPagina | null => {
    if (!clave) return null;
    for (let gi = 0; gi < grupos.length; gi += 1) {
      const pi = grupos[gi].paginas.findIndex((p) => clavePagina(p) === clave);
      if (pi >= 0) return { gi, pi };
    }
    return null;
  };
  const ordenPaginas = grupos.flatMap((g) => g.paginas.map(clavePagina));
  const posGrande = posicionDe(paginaGrande);

  const etiquetaPagina = (p: PaginaRef) =>
    variosArchivos ? `Arch. ${p.archivo + 1} · pág. ${p.pagina}` : `Pág. ${p.pagina}`;

  if (!puedeVer) {
    return (
      <View style={styles.centro}>
        <MaterialIcons name="lock-outline" size={32} color={colors.textMuted} />
        <Text style={styles.sinPermisoText}>No tienes permiso para ver los albaranes de proveedor.</Text>
        <TouchableOpacity onPress={volver} style={styles.btnPrimario}>
          <Text style={styles.btnPrimarioText}>Volver</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const cabecera = (
    <View style={styles.header}>
      <TouchableOpacity onPress={volver} style={[styles.backBtn, isPhone && styles.btnTactil]} accessibilityLabel="Volver">
        <MaterialIcons name="arrow-back" size={22} color={colors.textPrimary} />
      </TouchableOpacity>
      <View style={styles.headerTitleWrap}>
        <Text style={styles.headerTitle} numberOfLines={1}>
          Lote de albaranes
        </Text>
        <Text style={styles.headerSubtitle} numberOfLines={2}>
          {datos
            ? [
                formatCreadoEn(datos.lote.creadoEn),
                datos.lote.creadoPorNombre,
                `${datos.lote.numPaginas} págs.`,
                textoProgreso(datos.lote.progreso),
              ]
                .filter(Boolean)
                .join(' · ')
            : 'Cargando…'}
        </Text>
      </View>
      {datos ? (
        <View style={[styles.estadoLote, datos.lote.estado === 'error' && styles.estadoLoteError]}>
          {datos.lote.estado === 'separando' || datos.lote.estado === 'subido' ? (
            <ActivityIndicator size="small" color={colors.textMuted} />
          ) : null}
          <Text style={[styles.estadoLoteText, datos.lote.estado === 'error' && { color: statusColors.danger.text }]}>
            {ETIQUETA_ESTADO_LOTE[datos.lote.estado] ?? datos.lote.estado}
          </Text>
        </View>
      ) : null}
    </View>
  );

  if (cargando && !datos) {
    return (
      <View style={styles.container}>
        {cabecera}
        <View style={styles.centro}>
          <ActivityIndicator size="large" color={colors.accent} />
        </View>
      </View>
    );
  }

  if (!datos) {
    return (
      <View style={styles.container}>
        {cabecera}
        <View style={styles.centro}>
          <MaterialIcons name="error-outline" size={32} color={colors.danger} />
          <Text style={styles.errorText}>{error ?? 'No se pudo cargar el lote'}</Text>
          <TouchableOpacity onPress={() => void cargar()} style={styles.btnSecundario}>
            <MaterialIcons name="refresh" size={16} color={colors.accent} />
            <Text style={styles.btnSecundarioText}>Reintentar</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  const { lote } = datos;

  const motivoBloqueo = !puedeSubir
    ? null
    : enCurso
      ? 'Se podrá editar cuando termine la lectura.'
      : !editable
        ? 'Este lote ya no admite cambios en la separación.'
        : null;

  const botonIcono = (opts: {
    icono: 'content-cut' | 'delete-outline' | 'call-merge';
    etiqueta: string;
    onPress: () => void;
    peligro?: boolean;
  }) => (
    <PostitTooltip text={opts.etiqueta}>
      <TouchableOpacity
        onPress={opts.onPress}
        style={[styles.btnIcono, isPhone && styles.btnTactil]}
        accessibilityLabel={opts.etiqueta}
      >
        <MaterialIcons name={opts.icono} size={16} color={opts.peligro ? colors.danger : colors.textPrimary} />
      </TouchableOpacity>
    </PostitTooltip>
  );

  const renderMiniatura = (p: PaginaRef, gi: number, pi: number) => {
    const vista: PaginaVista | undefined = paginasPorClave.get(clavePagina(p));
    return (
      <View key={clavePagina(p)} style={styles.miniWrap}>
        <TouchableOpacity
          onPress={() => abrirPaginaGrande(clavePagina(p))}
          style={styles.mini}
          accessibilityLabel={`Ver ${etiquetaPagina(p)}`}
        >
          {vista?.miniaturaUrl ? (
            <Image
              source={{ uri: vista.miniaturaUrl }}
              style={styles.miniImg}
              resizeMode="cover"
              onError={() => imagenFallida(vista.miniaturaUrl)}
            />
          ) : (
            <View style={styles.miniVacia}>
              {enCurso ? (
                <ActivityIndicator size="small" color={colors.textMuted} />
              ) : (
                <MaterialIcons name="description" size={28} color={colors.borderStrong} />
              )}
            </View>
          )}
        </TouchableOpacity>
        <Text style={styles.miniLabel} numberOfLines={1}>
          {etiquetaPagina(p)}
        </Text>
        {vista?.numero ? (
          <Text style={styles.miniDato} numberOfLines={1}>
            Nº {vista.numero}
          </Text>
        ) : null}
        {puedeEditar ? (
          <View style={styles.miniAcciones}>
            {pi > 0
              ? botonIcono({
                  icono: 'content-cut',
                  etiqueta: 'Separar desde aquí',
                  onPress: () => editar((gs) => separarDesde(gs, gi, pi)),
                })
              : null}
            {botonIcono({
              icono: 'delete-outline',
              etiqueta: 'Quitar página',
              peligro: true,
              onPress: () => void pedirQuitar({ gi, pi }),
            })}
          </View>
        ) : null}
      </View>
    );
  };

  const renderGrupo = (g: GrupoSeparacion, gi: number) => {
    const a = g.albaranId ? albaranesPorId.get(g.albaranId) : undefined;
    const seleccionado = !!g.albaranId && g.albaranId === seleccion;
    const miniaturas = g.paginas.map((p, pi) => renderMiniatura(p, gi, pi));
    return (
      <View key={`${g.albaranId ?? 'nuevo'}-${gi}`} style={[styles.grupo, seleccionado && styles.grupoSel]}>
        <TouchableOpacity
          style={styles.grupoCab}
          onPress={() => seleccionar(g.albaranId)}
          disabled={!g.albaranId}
          activeOpacity={0.7}
        >
          <Text style={styles.grupoTitulo}>Albarán {gi + 1}</Text>
          {a ? <EstadoAlbaranBadge estado={a.estado} /> : null}
          <Text style={styles.grupoInfo} numberOfLines={1}>
            {a
              ? [a.proveedorNombre || a.proveedorNombreLeido || 'Sin proveedor', a.numeroProveedor]
                  .filter(Boolean)
                  .join(' · ')
              : 'Nuevo · se leerá al guardar'}
          </Text>
          {a ? <AyudaDesplegable tipo="aviso" titulo="Avisos" textos={textosAvisos(a.avisos)} /> : null}
          <View style={styles.flex1} />
          {puedeEditar && gi > 0
            ? botonIcono({
                icono: 'call-merge',
                etiqueta: 'Unir con el anterior',
                onPress: () => editar((gs) => unirConAnterior(gs, gi)),
              })
            : null}
          {g.albaranId && shouldStackPanels ? (
            <MaterialIcons name="chevron-right" size={20} color={colors.textMuted} />
          ) : null}
        </TouchableOpacity>
        {shouldStackPanels ? (
          <ScrollView horizontal contentContainerStyle={styles.miniFila}>
            {miniaturas}
          </ScrollView>
        ) : (
          <View style={[styles.miniFila, styles.miniFilaWrap]}>{miniaturas}</View>
        )}
      </View>
    );
  };

  const panelAlbaran = () => {
    if (!resumenSel) {
      return <Text style={styles.vacioText}>Elige un albarán para ver lo leído.</Text>;
    }
    const det = detalle && detalle.albaran.albaranId === resumenSel.albaranId ? detalle : null;
    if (!det) {
      return cargandoDetalle ? (
        <ActivityIndicator size="small" color={colors.accent} style={styles.spinnerPanel} />
      ) : (
        <Text style={styles.errorText}>{errorDetalle ?? 'No se pudo cargar el albarán'}</Text>
      );
    }
    const al = { ...det.albaran, ...resumenSel };
    const t = al.totalesLeidos;
    const campos: [string, string][] = [
      ['Proveedor leído', al.proveedorNombreLeido || '—'],
      ['CIF leído', al.cifLeido || '—'],
      ['Nº albarán', al.numeroProveedor || '—'],
      ['Fecha proveedor', formatFecha(al.fechaProveedor)],
      ['Base', formatMoneda(t?.base)],
      ['IVA', formatMoneda(t?.iva)],
      ['Total', formatMoneda(t?.total)],
    ];
    const puedeProveedor = puedeSubir && ESTADOS_EDITABLES.includes(al.estado);
    const puedeReintentar = puedeSubir && (al.estado === 'error_lectura' || leyendoAtascado(al));
    return (
      <View style={styles.panelContenido}>
        <View style={styles.panelCab}>
          <EstadoAlbaranBadge estado={al.estado} />
          <AyudaDesplegable tipo="aviso" titulo="Avisos" textos={textosAvisos(al.avisos)} size={18} />
          {cargandoDetalle ? <ActivityIndicator size="small" color={colors.textMuted} /> : null}
          <View style={styles.flex1} />
          {!albaranEnCurso(al) ? (
            <TouchableOpacity
              style={[styles.btnSecundario, isPhone && styles.btnTactil]}
              onPress={() => {
                setPanelAbierto(false);
                router.push(rutaAlbaran(al.albaranId) as never);
              }}
            >
              <MaterialIcons name="open-in-new" size={16} color={colors.accent} />
              <Text style={styles.btnSecundarioText}>Abrir albarán</Text>
            </TouchableOpacity>
          ) : null}
          {puedeReintentar ? (
            <TouchableOpacity
              style={[styles.btnSecundario, isPhone && styles.btnTactil]}
              onPress={() => void reintentar(al.albaranId)}
              disabled={reintentando}
            >
              {reintentando ? (
                <ActivityIndicator size="small" color={colors.accent} />
              ) : (
                <MaterialIcons name="refresh" size={16} color={colors.accent} />
              )}
              <Text style={styles.btnSecundarioText}>Reintentar</Text>
            </TouchableOpacity>
          ) : null}
        </View>
        {al.motivoError ? <Text style={styles.motivoError}>{al.motivoError}</Text> : null}

        {puedeProveedor ? (
          <SelectorProveedorAlbaran
            key={al.albaranId}
            albaranId={al.albaranId}
            supplierId={al.supplierId}
            proveedorNombre={al.proveedorNombre}
            onCambiado={proveedorCambiado}
          />
        ) : (
          <View style={styles.campo}>
            <Text style={styles.campoLabel}>Proveedor</Text>
            <Text style={styles.campoValor}>{al.proveedorNombre || 'Sin proveedor'}</Text>
          </View>
        )}

        <View style={styles.campos}>
          {campos.map(([label, valor]) => (
            <View key={label} style={styles.campo}>
              <Text style={styles.campoLabel}>{label}</Text>
              <Text style={styles.campoValor} numberOfLines={2}>
                {valor}
              </Text>
            </View>
          ))}
        </View>

        <View style={styles.seccionCab}>
          <Text style={styles.seccionTitulo}>Líneas leídas</Text>
          <AyudaDesplegable
            tipo="info"
            textos={
              al.iaUsada
                ? 'Leídas con IA a partir de las imágenes. Se revisan y corrigen más adelante.'
                : 'Sin lectura con IA: las líneas se cargarán desde el pedido al vincularlo.'
            }
          />
        </View>
        {det.lineas.length === 0 ? (
          <Text style={styles.vacioText}>Sin líneas leídas.</Text>
        ) : (
          <View style={styles.lineas}>
            <View style={styles.lineaCab}>
              <Text style={[styles.lineaTh, styles.colDesc]}>Descripción</Text>
              <Text style={[styles.lineaTh, styles.colNum]}>Cant.</Text>
              <Text style={[styles.lineaTh, styles.colNum]}>Precio</Text>
              <Text style={[styles.lineaTh, styles.colNum]}>Importe</Text>
            </View>
            {det.lineas.map((l) => (
              <View key={l.indice} style={styles.linea}>
                <Text style={[styles.lineaTd, styles.colDesc]} numberOfLines={2}>
                  {l.descripcionLeida || '—'}
                </Text>
                <Text style={[styles.lineaTd, styles.colNum]}>{formatNumero(l.cantidadLeida)}</Text>
                <Text style={[styles.lineaTd, styles.colNum]}>{formatMoneda(l.precioLeido)}</Text>
                <Text style={[styles.lineaTd, styles.colNum]}>{formatMoneda(l.importeLeido)}</Text>
              </View>
            ))}
          </View>
        )}
      </View>
    );
  };

  const vistaGrande = posGrande ? paginasPorClave.get(paginaGrande ?? '') : undefined;
  const indiceGrande = paginaGrande ? ordenPaginas.indexOf(paginaGrande) : -1;

  return (
    <View style={styles.container}>
      {cabecera}

      <View style={styles.barraLote}>
        {lote.archivos.map((f) => (
          <TouchableOpacity
            key={f.indice}
            style={[styles.archivo, isPhone && styles.btnTactil]}
            disabled={!f.url}
            onPress={() => void abrirOriginal(f.indice)}
          >
            <MaterialIcons
              name={f.tipo === 'application/pdf' ? 'picture-as-pdf' : 'image'}
              size={14}
              color={f.url ? colors.accent : colors.textMuted}
            />
            <Text style={styles.archivoText} numberOfLines={1}>
              {f.nombre || `Archivo ${f.indice + 1}`}
            </Text>
          </TouchableOpacity>
        ))}
        {puedeSubir && datos.albaranes.some((a) => sePuedeDescartar(a.estado)) ? (
          datos.albaranes.some((a) => a.estado === 'enviando' || a.estado === 'creado_en_agora') ? (
            <Text style={styles.quitadas}>No se puede descartar el lote: hay albaranes en envío o ya en Ágora.</Text>
          ) : (
            <TouchableOpacity
              style={[styles.btnSecundario, isPhone && styles.btnTactil]}
              onPress={() => setDescarteAbierto(true)}
              disabled={descartando}
              accessibilityLabel="Descartar lote"
            >
              <MaterialIcons name="delete-outline" size={16} color={colors.danger} />
              <Text style={[styles.btnSecundarioText, { color: colors.danger }]}>Descartar lote</Text>
            </TouchableOpacity>
          )
        ) : null}
        {lote.paginasQuitadas.length ? (
          <Text style={styles.quitadas}>
            {lote.paginasQuitadas.length === 1 ? '1 página quitada' : `${lote.paginasQuitadas.length} páginas quitadas`}
          </Text>
        ) : null}
      </View>

      {lote.motivoError ? (
        <View style={styles.barraError}>
          <MaterialIcons name="error-outline" size={16} color={colors.danger} />
          <Text style={styles.errorText}>{lote.motivoError}</Text>
        </View>
      ) : null}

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

      {sucio && cambiosRemotos ? (
        <View style={styles.barraAviso}>
          <MaterialIcons name="warning-amber" size={16} color={statusColors.warning.text} />
          <Text style={styles.avisoText}>El lote ha cambiado mientras editabas.</Text>
          <TouchableOpacity onPress={() => descartarBorrador()} style={[styles.btnSecundario, isPhone && styles.btnTactil]}>
            <Text style={styles.btnSecundarioText}>Ver lo nuevo</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      <View style={[styles.barraSeparacion, shouldStackPanels && styles.barraSeparacionApilada]}>
        <View style={styles.seccionCab}>
          <Text style={styles.seccionTitulo}>Separación</Text>
          <Text style={styles.seccionSub}>
            {grupos.length === 1 ? '1 albarán' : `${grupos.length} albaranes`}
          </Text>
          <AyudaDesplegable
            tipo="info"
            textos={[
              'Pulsa una miniatura para verla en grande.',
              'Tijeras: el albarán empieza en esa página. Unir: lo junta con el anterior.',
              'Los cambios no se aplican hasta «Guardar separación».',
            ]}
          />
          {motivoBloqueo ? (
            <View style={styles.bloqueo}>
              <MaterialIcons name="lock-outline" size={14} color={colors.textMuted} />
              <Text style={styles.bloqueoText}>Edición bloqueada</Text>
              <AyudaDesplegable tipo="info" textos={motivoBloqueo} />
            </View>
          ) : null}
        </View>
        {sucio ? (
          <View style={styles.accionesBorrador}>
            <TouchableOpacity
              style={[styles.btnSecundario, isPhone && styles.btnTactil]}
              onPress={() => void pedirDescartar()}
              disabled={guardando}
            >
              <Text style={styles.btnSecundarioText}>Descartar</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.btnPrimario, isPhone && styles.btnTactil, (!editable || guardando) && styles.btnDeshabilitado]}
              onPress={() => void guardar()}
              disabled={!editable || guardando}
            >
              {guardando ? (
                <ActivityIndicator size="small" color={colors.surface} />
              ) : (
                <MaterialIcons name="save" size={16} color={colors.surface} />
              )}
              <Text style={styles.btnPrimarioText}>Guardar separación</Text>
            </TouchableOpacity>
          </View>
        ) : null}
      </View>

      <View style={[styles.cuerpo, !shouldStackPanels && styles.cuerpoFila]}>
        <ScrollView style={styles.listaGrupos} contentContainerStyle={styles.listaGruposContent}>
          {grupos.length === 0 ? (
            <View style={styles.vacio}>
              {enCurso ? <ActivityIndicator size="small" color={colors.accent} /> : null}
              <Text style={styles.vacioText}>{enCurso ? 'Separando páginas…' : 'El lote no tiene páginas.'}</Text>
            </View>
          ) : (
            grupos.map(renderGrupo)
          )}
        </ScrollView>
        {!shouldStackPanels ? (
          <View style={styles.panel}>
            <ScrollView contentContainerStyle={styles.panelScroll}>{panelAlbaran()}</ScrollView>
          </View>
        ) : null}
      </View>

      {shouldStackPanels && panelAbierto ? (
        <Modal visible animationType="slide" onRequestClose={() => setPanelAbierto(false)}>
          <View style={styles.container}>
            <View style={styles.header}>
              <TouchableOpacity
                onPress={() => setPanelAbierto(false)}
                style={[styles.backBtn, styles.btnTactil]}
                accessibilityLabel="Cerrar"
              >
                <MaterialIcons name="arrow-back" size={22} color={colors.textPrimary} />
              </TouchableOpacity>
              <Text style={styles.headerTitle} numberOfLines={1}>
                {resumenSel?.proveedorNombre || resumenSel?.proveedorNombreLeido || 'Albarán'}
              </Text>
            </View>
            <ScrollView contentContainerStyle={styles.panelScroll}>{panelAlbaran()}</ScrollView>
          </View>
        </Modal>
      ) : null}

      {paginaGrande && posGrande ? (
        <Modal visible transparent animationType="fade" onRequestClose={() => setPaginaGrande(null)}>
          <View style={styles.visorOverlay}>
            <View style={styles.visorCab}>
              <Text style={styles.visorTitulo}>
                Albarán {posGrande.gi + 1} · {etiquetaPagina(grupos[posGrande.gi].paginas[posGrande.pi])}
              </Text>
              <TouchableOpacity
                onPress={() => setPaginaGrande(null)}
                style={[styles.visorBtn, styles.btnTactil]}
                accessibilityLabel="Cerrar"
              >
                <MaterialIcons name="close" size={24} color={colors.surface} />
              </TouchableOpacity>
            </View>
            <View style={styles.visorCuerpo}>
              <TouchableOpacity
                style={[styles.visorBtn, styles.btnTactil, indiceGrande <= 0 && styles.btnDeshabilitado]}
                disabled={indiceGrande <= 0}
                onPress={() => abrirPaginaGrande(ordenPaginas[indiceGrande - 1])}
                accessibilityLabel="Página anterior"
              >
                <MaterialIcons name="chevron-left" size={32} color={colors.surface} />
              </TouchableOpacity>
              {vistaGrande?.imagenUrl ? (
                <Image
                  source={{ uri: vistaGrande.imagenUrl }}
                  style={styles.visorImg}
                  resizeMode="contain"
                  onError={() => imagenFallida(vistaGrande.imagenUrl)}
                />
              ) : (
                <View style={styles.visorImgVacia}>
                  <Text style={styles.visorTexto}>La imagen todavía no está lista.</Text>
                </View>
              )}
              <TouchableOpacity
                style={[styles.visorBtn, styles.btnTactil, indiceGrande >= ordenPaginas.length - 1 && styles.btnDeshabilitado]}
                disabled={indiceGrande >= ordenPaginas.length - 1}
                onPress={() => abrirPaginaGrande(ordenPaginas[indiceGrande + 1])}
                accessibilityLabel="Página siguiente"
              >
                <MaterialIcons name="chevron-right" size={32} color={colors.surface} />
              </TouchableOpacity>
            </View>
            {puedeEditar ? (
              <View style={styles.visorPie}>
                {posGrande.pi > 0 ? (
                  <TouchableOpacity
                    style={[styles.btnSecundario, styles.btnTactil]}
                    onPress={() => editar((gs) => separarDesde(gs, posGrande.gi, posGrande.pi))}
                  >
                    <MaterialIcons name="content-cut" size={16} color={colors.accent} />
                    <Text style={styles.btnSecundarioText}>Separar desde aquí</Text>
                  </TouchableOpacity>
                ) : null}
                <TouchableOpacity
                  style={[styles.btnSecundario, styles.btnPeligro, styles.btnTactil]}
                  onPress={() => void pedirQuitar(posGrande)}
                >
                  <MaterialIcons name="delete-outline" size={16} color={colors.danger} />
                  <Text style={[styles.btnSecundarioText, { color: colors.danger }]}>Quitar página</Text>
                </TouchableOpacity>
              </View>
            ) : null}
          </View>
        </Modal>
      ) : null}

      {ConfirmarView}
      <DescartarAlbaranModal
        visible={descarteAbierto}
        titulo="Descartar lote"
        detalle="Se descartan todos los albaranes de este lote que aún no se han enviado. El archivo no se borra."
        ocupado={descartando}
        onCerrar={() => {
          if (!descartando) setDescarteAbierto(false);
        }}
        onConfirmar={(motivo, comentario) => void aplicarDescarteLote(motivo, comentario)}
      />
    </View>
  );
}

const ANCHO_MINI = 96;

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  flex1: { flex: 1 },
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
    backgroundColor: colors.bg,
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
  headerTitle: {
    flexShrink: 1,
    fontSize: fontSizes[20],
    fontFamily: fontFamily.semibold,
    fontWeight: typography.boton.fontWeight,
    color: colors.textStrong,
  },
  headerSubtitle: { fontSize: fontSizes[12], fontFamily: fontFamily.regular, color: colors.textMuted, marginTop: 2 },
  estadoLote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.pill,
    backgroundColor: statusColors.neutral.bg,
  },
  estadoLoteError: { backgroundColor: statusColors.danger.bg },
  estadoLoteText: { fontSize: fontSizes[12], fontFamily: fontFamily.semibold, color: statusColors.neutral.text },
  barraLote: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.sm,
  },
  archivo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    maxWidth: 260,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  archivoText: { flexShrink: 1, fontSize: fontSizes[12], color: colors.textPrimary },
  quitadas: { fontSize: fontSizes[12], color: colors.textMuted },
  barraSeparacion: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
  },
  barraSeparacionApilada: { flexDirection: 'column', alignItems: 'stretch' },
  seccionCab: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs, flexWrap: 'wrap' },
  seccionTitulo: { fontSize: fontSizes[14], fontFamily: fontFamily.semibold, color: colors.textStrong },
  seccionSub: { fontSize: fontSizes[12], color: colors.textMuted },
  bloqueo: { flexDirection: 'row', alignItems: 'center', gap: 4, marginLeft: SPACING.sm },
  bloqueoText: { fontSize: fontSizes[12], color: colors.textMuted },
  accionesBorrador: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, marginLeft: 'auto' },
  cuerpo: { flex: 1, minHeight: 0 },
  cuerpoFila: { flexDirection: 'row' },
  listaGrupos: { flex: 1 },
  listaGruposContent: { paddingHorizontal: SPACING.lg, paddingBottom: SPACING.xl, gap: SPACING.sm },
  grupo: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: SPACING.sm,
    gap: SPACING.sm,
  },
  grupoSel: { borderColor: colors.accent, borderWidth: 2 },
  grupoCab: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, minHeight: 32 },
  grupoTitulo: { fontSize: fontSizes[13], fontFamily: fontFamily.semibold, color: colors.textStrong },
  grupoInfo: { flexShrink: 1, fontSize: fontSizes[12], color: colors.textMuted },
  miniFila: { flexDirection: 'row', gap: SPACING.sm },
  miniFilaWrap: { flexWrap: 'wrap' },
  miniWrap: { width: ANCHO_MINI, gap: 2 },
  mini: {
    width: ANCHO_MINI,
    height: Math.round(ANCHO_MINI * 1.38),
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
    backgroundColor: colors.navActive,
  },
  miniImg: { width: '100%', height: '100%' },
  miniVacia: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  miniLabel: { fontSize: fontSizes[12], color: colors.textPrimary },
  miniDato: { fontSize: fontSizes.badge, color: colors.textMuted },
  miniAcciones: { flexDirection: 'row', gap: 4 },
  btnIcono: {
    width: 30,
    height: 30,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  panel: {
    width: 400,
    borderLeftWidth: 1,
    borderLeftColor: colors.border,
    backgroundColor: colors.surface,
  },
  panelScroll: { padding: SPACING.lg, paddingBottom: SPACING.xl },
  panelContenido: { gap: SPACING.md },
  panelCab: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  spinnerPanel: { marginTop: SPACING.xl },
  campos: { flexDirection: 'row', flexWrap: 'wrap', rowGap: SPACING.sm },
  campo: { width: '50%', paddingRight: SPACING.sm, gap: 2 },
  campoLabel: {
    fontFamily: fontFamily.semibold,
    fontSize: 11,
    color: colors.textSecondary,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  campoValor: { fontSize: fontSizes[13], fontFamily: fontFamily.regular, color: colors.textStrong },
  lineas: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, overflow: 'hidden' },
  lineaCab: { flexDirection: 'row', backgroundColor: colors.bg, paddingVertical: 6, paddingHorizontal: SPACING.sm },
  linea: {
    flexDirection: 'row',
    paddingVertical: 6,
    paddingHorizontal: SPACING.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  lineaTh: { fontSize: fontSizes[12], color: colors.textMuted },
  lineaTd: { fontSize: fontSizes[12], color: colors.textPrimary },
  colDesc: { flex: 1, paddingRight: SPACING.xs },
  colNum: { width: 70, textAlign: 'right', fontVariant: ['tabular-nums'] },
  motivoError: { fontSize: fontSizes[12], color: statusColors.danger.text },
  vacio: { alignItems: 'center', paddingVertical: 48, gap: SPACING.sm },
  vacioText: { fontSize: fontSizes[13], color: colors.textMuted },
  errorText: { flexShrink: 1, fontSize: fontSizes[13], color: colors.danger },
  barraError: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginHorizontal: SPACING.lg,
    marginTop: SPACING.xs,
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
    marginTop: SPACING.xs,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: radius.sm,
    backgroundColor: statusColors.success.bg,
  },
  barraAviso: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginHorizontal: SPACING.lg,
    marginTop: SPACING.xs,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: radius.sm,
    backgroundColor: statusColors.warning.bg,
  },
  avisoText: { flex: 1, fontSize: fontSizes[13], color: statusColors.warning.text },
  mensajeText: { flex: 1, fontSize: fontSizes[13], color: colors.textPrimary },
  btnPrimario: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.accent,
    paddingHorizontal: 14,
    paddingVertical: 8,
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
  btnPeligro: { borderColor: colors.danger },
  btnSecundarioText: { color: colors.accent, fontFamily: fontFamily.semibold, fontSize: fontSizes[13] },
  btnTactil: { minHeight: MIN_TOUCH, minWidth: MIN_TOUCH },
  btnDeshabilitado: { opacity: 0.4 },
  visorOverlay: { flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.92)' },
  visorCab: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
  },
  visorTitulo: { color: colors.surface, fontFamily: fontFamily.semibold, fontSize: fontSizes[14] },
  visorBtn: { alignItems: 'center', justifyContent: 'center' },
  visorCuerpo: { flex: 1, flexDirection: 'row', alignItems: 'center', minHeight: 0 },
  visorImg: { flex: 1, height: '100%' },
  visorImgVacia: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  visorTexto: { color: colors.surface, fontSize: fontSizes[14] },
  visorPie: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: SPACING.sm,
    padding: SPACING.md,
    ...(Platform.OS === 'web' ? {} : { paddingBottom: SPACING.xl }),
  },
});
