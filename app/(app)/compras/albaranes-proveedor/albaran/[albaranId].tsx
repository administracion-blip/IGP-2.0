import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View, type TextStyle } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { useAuth } from '../../../../contexts/AuthContext';
import { useProductosCache } from '../../../../contexts/ProductosCache';
import { useBreakpoint } from '../../../../hooks/useBreakpoint';
import { useConfirmar } from '../../../../hooks/useConfirmar';
import { errorMessage } from '../../../../utils/api';
import { formatCreadoEn, formatFecha } from '../../../../utils/formatFecha';
import { formatMoneda } from '../../../../utils/formatMoneda';
import { fechaJornadaNegocioIso } from '../../../../lib/jornadaNegocio';
import { InputFecha } from '../../../../components/InputFecha';
import { estiloCampoFechaCompacto } from '../../../../components/RangoFechas';
import { AyudaDesplegable } from '../../../../components/ui/AyudaDesplegable';
import { EstadoAlbaranBadge } from '../../../../components/albaranes/EstadoAlbaranBadge';
import { SelectorProveedorAlbaran } from '../../../../components/albaranes/SelectorProveedorAlbaran';
import { VisorPaginasAlbaran } from '../../../../components/albaranes/VisorPaginasAlbaran';
import { BannerDuplicado, ComprobacionAlbaran } from '../../../../components/albaranes/ComprobacionAlbaran';
import {
  VinculoPedido,
  claveAccionPedido,
  type AccionVinculo,
} from '../../../../components/albaranes/VinculoPedido';
import {
  BuscarPedidoAgoraModal,
  type ConfirmacionVinculo,
} from '../../../../components/albaranes/BuscarPedidoAgoraModal';
import { catalogoProductos, type SeleccionProducto } from '../../../../components/albaranes/SelectorProductoFormato';
import { LineasRevision } from '../../../../components/albaranes/LineasRevision';
import { FaltasPedido } from '../../../../components/albaranes/FaltasPedido';
import { IncidenciasAlbaran } from '../../../../components/albaranes/IncidenciasAlbaran';
import { colors, fontFamily, fontSizes, inputCursorProps, inputCursorStyle, radius, statusColors, typography } from '../../../../constants/theme';
import { MIN_TOUCH, SPACING } from '../../../../constants/layout';
import {
  ESTADOS_PROVEEDOR,
  ESTADOS_REVISION,
  ESTADOS_VINCULO,
  MAX_LINEAS_ALBARAN,
  ErrorApiAlbaranes,
  albaranEnCurso,
  actualizarIncidencia,
  borradorDesde,
  borrarIncidencia,
  cargarAlbaran,
  crearIncidencia,
  enlazarPedido,
  faltasVisibles,
  guardarEquivalencia,
  guardarRevision,
  volverALeerAlbaran,
  guardarVinculo,
  lineaNueva,
  mismoPedido,
  parseImporte,
  prepararRevision,
  recalcularVinculo,
  rutaAlbaran,
  rutaLote,
  textoClavePedido,
  textoDuplicado,
  textoPedido,
  textosAvisos,
  type AlbaranResumen,
  type BorradorLinea,
  type BorradorRevision,
  type Candidato,
  type CuerpoVinculo,
  type DecisionFalta,
  type PedidoBusqueda,
  type RespuestaAlbaran,
  type RespuestaVinculo,
} from '../../../../lib/albaranesProveedor';

const REFRESCO_MS = 4000;
/** Las URL firmadas valen 15 min; a partir de 10 se piden de nuevo antes de usarlas. */
const URL_CADUCA_MS = 10 * 60 * 1000;
const RUTA_BANDEJA = '/compras/albaranes-proveedor';

type Mensaje = { tipo: 'ok' | 'aviso' | 'error'; texto: string };
type DestinoVinculo = { serie: string; numero: number | string } | 'sin_pedido' | 'auto';
type ModoIntegrar = 'sustituir' | 'respetar' | 'conservar';

function sumaLineas(lineas: BorradorLinea[]): number | null {
  let suma = 0;
  for (const l of lineas) {
    const cantidad = parseImporte(l.cantidad);
    const precio = parseImporte(l.precio);
    const dto = l.descuentoPct.trim() === '' ? 0 : parseImporte(l.descuentoPct);
    if (cantidad == null || precio == null || dto == null) return null;
    suma += cantidad * precio * (1 - dto / 100);
  }
  return suma;
}

export default function AlbaranProveedorScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ albaranId: string }>();
  const albaranId = String(params.albaranId ?? '');
  const { hasPermiso } = useAuth();
  const puedeVer = hasPermiso('albaranes.ver');
  const puedeSubir = hasPermiso('albaranes.subir');
  const puedeConfirmar = hasPermiso('albaranes.confirmar');
  const { isPhone, isDesktop, shouldStackPanels } = useBreakpoint();
  const { confirmar, ConfirmarView } = useConfirmar();
  const { productos, loading: cargandoCatalogo, lastFetch, recargar: recargarProductos } = useProductosCache();

  const [datos, setDatos] = useState<RespuestaAlbaran | null>(null);
  const [borrador, setBorrador] = useState<BorradorRevision | null>(null);
  const [sucio, setSucio] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [ocupadoInc, setOcupadoInc] = useState(false);
  const [equivalenciaClave, setEquivalenciaClave] = useState<string | null>(null);
  const [recordadas, setRecordadas] = useState<Set<string>>(new Set());
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [mensaje, setMensaje] = useState<Mensaje | null>(null);
  const [ocupado, setOcupado] = useState<AccionVinculo | null>(null);
  const [buscarAbierto, setBuscarAbierto] = useState(false);
  const [visorAbierto, setVisorAbierto] = useState(true);

  const seqRef = useRef(0);
  const enVueloRef = useRef(0);
  /** Momento de la última carga: las URL firmadas caducan a los 15 min. */
  const cargadoEnRef = useRef(0);
  /** URL que ya han fallado y provocado una recarga (una sola vez por URL). */
  const urlsFallidasRef = useRef<Set<string>>(new Set());
  const sucioRef = useRef(false);
  const versionRef = useRef<string | null>(null);
  const catalogoPedidoRef = useRef(false);

  const marcarSucio = useCallback((valor: boolean) => {
    sucioRef.current = valor;
    setSucio(valor);
  }, []);

  /**
   * `respetar`: conserva el borrador si sigue sucio y la versión no cambió.
   * `conservar`: lo conserva aunque la versión haya cambiado (incidencia).
   * `sustituir`: el servidor manda (guardado o cambio de pedido).
   */
  const integrar = useCallback(
    (r: RespuestaAlbaran, modo: ModoIntegrar) => {
      const version = r.albaran.actualizadoEn;
      const versionCambio = versionRef.current != null && versionRef.current !== version;
      const conservar = modo === 'conservar' || (modo === 'respetar' && sucioRef.current && !versionCambio);
      setDatos(r);
      cargadoEnRef.current = Date.now();
      versionRef.current = version;
      if (!conservar) {
        setBorrador(borradorDesde(r));
        setRecordadas(new Set());
        marcarSucio(false);
      }
      return { versionCambio, conservado: conservar };
    },
    [marcarSucio],
  );

  const cargar = useCallback(
    async (silencioso = false): Promise<RespuestaAlbaran | null> => {
      if (!albaranId) return null;
      const seq = ++seqRef.current;
      enVueloRef.current += 1;
      if (!silencioso) {
        setCargando(true);
        setError(null);
      }
      try {
        const estabaSucio = sucioRef.current;
        const r = await cargarAlbaran(albaranId);
        if (seq === seqRef.current) {
          const { versionCambio, conservado } = integrar(r, 'respetar');
          if (silencioso && estabaSucio && versionCambio && !conservado) {
            setMensaje({
              tipo: 'aviso',
              texto: 'El albarán ha cambiado mientras lo editabas. Se ha recargado.',
            });
          }
        }
        return r;
      } catch (e) {
        if (!silencioso && seq === seqRef.current) setError(errorMessage(e, 'No se pudo cargar el albarán'));
        return null;
      } finally {
        enVueloRef.current -= 1;
        if (!silencioso && seq === seqRef.current) setCargando(false);
      }
    },
    [albaranId, integrar],
  );

  const recargarTrasConflicto = useCallback(
    async (texto: string, versionEnviada: string) => {
      const seq = ++seqRef.current;
      try {
        const r = await cargarAlbaran(albaranId);
        if (seq !== seqRef.current) {
          setMensaje({ tipo: 'error', texto });
          return;
        }
        const cambio = versionEnviada !== '' && r.albaran.actualizadoEn !== versionEnviada;
        integrar(r, cambio || !sucioRef.current ? 'sustituir' : 'conservar');
        setMensaje({
          tipo: 'error',
          texto: cambio ? `${texto} El albarán ha cambiado: se ha recargado.` : texto,
        });
      } catch {
        setMensaje({ tipo: 'error', texto });
      }
    },
    [albaranId, integrar],
  );

  useEffect(() => {
    if (catalogoPedidoRef.current || lastFetch != null) return;
    catalogoPedidoRef.current = true;
    void recargarProductos();
  }, [lastFetch, recargarProductos]);

  const catalogo = useMemo(() => catalogoProductos(productos), [productos]);
  const lineasVista = useMemo(
    () => (borrador ? enlazarPedido(borrador.lineas, datos?.pedidoVinculado ?? null) : []),
    [borrador, datos?.pedidoVinculado],
  );
  const faltasVista = useMemo(
    () =>
      borrador
        ? faltasVisibles(lineasVista, datos?.pedidoVinculado ?? null, datos?.faltas ?? [], borrador.decisionesFalta)
        : [],
    [borrador, lineasVista, datos?.pedidoVinculado, datos?.faltas],
  );

  useEffect(() => {
    if (puedeVer) void cargar();
  }, [puedeVer, cargar]);

  const enCurso = !!datos && albaranEnCurso(datos.albaran);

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
      if (document.visibilityState === 'visible' && datosCaducados()) void cargar(true);
    };
    document.addEventListener('visibilitychange', alVolver);
    return () => document.removeEventListener('visibilitychange', alVolver);
  }, [cargar, datosCaducados]);

  const imagenFallida = (url: string) => {
    if (urlsFallidasRef.current.has(url)) return;
    urlsFallidasRef.current.add(url);
    void cargar(true);
  };

  const antesDeAmpliar = () => {
    if (datosCaducados()) void cargar(true);
  };

  const volver = () => {
    if (router.canGoBack()) router.back();
    else router.replace(RUTA_BANDEJA as never);
  };

  const releer = async () => {
    const actual = datos?.albaran;
    if (!actual || !puedeSubir || !ESTADOS_REVISION.includes(actual.estado)) return;
    const ok = await confirmar(
      'Volver a leer',
      'Se descartan las líneas leídas y se vuelve a leer el albarán. Se conservan las equivalencias y el pedido elegido a mano.',
      { confirmarLabel: 'Volver a leer', variant: 'danger' },
    );
    if (!ok) return;
    try {
      await volverALeerAlbaran(actual.albaranId, actual.actualizadoEn);
      sucioRef.current = false;
      await cargar(true);
    } catch (e) {
      setMensaje({ tipo: 'error', texto: errorMessage(e, 'No se pudo volver a leer') });
    }
  };

  // ── Vínculo ──

  const confirmacionCambio = (destino: DestinoVinculo): ConfirmacionVinculo | null => {
    if (!datos) return null;
    const al = datos.albaran;
    const hayPrecargadas = datos.lineas.some((l) => l.precargada);
    const refPrecarga = textoClavePedido(al.lineasPrecargadas) ?? (al.pedido ? textoPedido(al.pedido.serie, al.pedido.numero) : null);
    const extra: string[] = [];
    if (hayPrecargadas && (typeof destino === 'string' || !mismoPedido(destino, al.pedido))) {
      extra.push(
        destino === 'auto'
          ? 'Las líneas precargadas pueden cambiar.'
          : `Se quitarán las líneas precargadas${refPrecarga ? ` de ${refPrecarga}` : ''}.`,
      );
    }
    if (al.estado === 'listo_confirmar') extra.push('El albarán dejará de estar «Listo para confirmar» y habrá que revisarlo de nuevo.');

    if (destino === 'sin_pedido') {
      return {
        titulo: 'Sin pedido',
        mensaje: ['El albarán quedará sin pedido vinculado y IGP no propondrá ninguno.', ...extra].join(' '),
        confirmarLabel: 'Sin pedido',
      };
    }
    if (destino === 'auto') {
      return {
        titulo: 'Propuesta automática',
        mensaje: ['Se olvidará la elección hecha a mano e IGP volverá a proponer el pedido.', ...extra].join(' '),
        confirmarLabel: 'Volver a proponer',
      };
    }
    if (extra.length === 0) return null;
    return {
      titulo: al.pedido ? 'Cambiar de pedido' : 'Vincular pedido',
      mensaje: [`Se vinculará el pedido ${textoPedido(destino.serie, destino.numero)}.`, ...extra].join(' '),
      confirmarLabel: 'Vincular',
    };
  };

  const pedirConfirmacion = async (destino: DestinoVinculo): Promise<boolean> => {
    if (sucioRef.current) {
      const seguir = await confirmar(
        'Revisión sin guardar',
        'Si cambias el pedido se perderá lo que no hayas guardado.',
        { confirmarLabel: 'Continuar', variant: 'danger' },
      );
      if (!seguir) return false;
    }
    const c = confirmacionCambio(destino);
    if (!c) return true;
    return confirmar(c.titulo, c.mensaje, { confirmarLabel: c.confirmarLabel, variant: destino === 'sin_pedido' ? 'danger' : 'default' });
  };

  /** Ejecuta la acción; devuelve el mensaje de error o `null`. Con 409 recarga el albarán. */
  const ejecutar = async (accion: AccionVinculo, fn: () => Promise<RespuestaVinculo>, textoOk: string): Promise<string | null> => {
    setOcupado(accion);
    setMensaje(null);
    try {
      const { aviso, ...r } = await fn();
      seqRef.current += 1;
      integrar(r, 'sustituir');
      setMensaje(aviso ? { tipo: 'aviso', texto: aviso } : { tipo: 'ok', texto: textoOk });
      return null;
    } catch (e) {
      const texto = errorMessage(e, 'No se pudo guardar el pedido del albarán');
      if (e instanceof ErrorApiAlbaranes && e.status === 409) await recargarTrasConflicto(texto, versionRef.current ?? '');
      else setMensaje({ tipo: 'error', texto });
      return texto;
    } finally {
      setOcupado(null);
    }
  };

  const vincular = (accion: AccionVinculo, cuerpo: CuerpoVinculo, textoOk: string) => {
    if (!datos) return Promise.resolve('El albarán no está cargado');
    const version = datos.albaran.actualizadoEn;
    return ejecutar(accion, () => guardarVinculo(albaranId, version, cuerpo), textoOk);
  };

  const elegirCandidato = async (c: Candidato) => {
    if (!(await pedirConfirmacion(c))) return;
    const ref = textoPedido(c.serie, c.numero);
    await vincular(claveAccionPedido(c.serie, c.numero), { modo: 'pedido', serie: c.serie, numero: c.numero }, `Pedido ${ref} vinculado.`);
  };

  const marcarSinPedido = async () => {
    if (!(await pedirConfirmacion('sin_pedido'))) return;
    await vincular('sin_pedido', { modo: 'sin_pedido' }, 'Albarán marcado sin pedido.');
  };

  const volverAuto = async () => {
    if (!(await pedirConfirmacion('auto'))) return;
    await vincular('auto', { modo: 'auto' }, 'Pedido propuesto de nuevo.');
  };

  const recalcular = async () => {
    if (sucioRef.current) {
      const seguir = await confirmar(
        'Revisión sin guardar',
        'Si recalculas el pedido se perderá lo que no hayas guardado.',
        { confirmarLabel: 'Continuar', variant: 'danger' },
      );
      if (!seguir) return;
    }
    await ejecutar('recalcular', () => recalcularVinculo(albaranId), 'Candidatos y duplicados calculados de nuevo.');
  };

  const vincularDesdeBusqueda = async (p: PedidoBusqueda, dia: string): Promise<string | null> => {
    const ref = textoPedido(p.serie, p.numero);
    const fallo = await vincular(
      claveAccionPedido(p.serie, p.numero),
      { modo: 'pedido', serie: p.serie, numero: p.numero, dia },
      `Pedido ${ref} vinculado.`,
    );
    if (!fallo) setBuscarAbierto(false);
    return fallo;
  };

  const proveedorCambiado = (albaran: AlbaranResumen) => {
    setDatos((prev) => (prev ? { ...prev, albaran: { ...prev.albaran, ...albaran } } : prev));
    setMensaje({ tipo: 'ok', texto: 'Proveedor guardado. Se recalcula el pedido…' });
    void cargar(true);
  };

  // ── Revisión ──

  const tocarBorrador = (fn: (b: BorradorRevision) => BorradorRevision) => {
    marcarSucio(true);
    setBorrador((prev) => (prev ? fn(prev) : prev));
  };

  const cambiarLinea = (clave: string, patch: Partial<BorradorLinea>) => {
    tocarBorrador((b) => ({
      ...b,
      lineas: b.lineas.map((l) => (l.clave === clave ? { ...l, ...patch } : l)),
    }));
  };

  const cambiarProducto = (clave: string, sel: SeleccionProducto) => {
    cambiarLinea(clave, { ...sel, motivoPropuesta: null });
  };

  const quitarLinea = async (clave: string) => {
    const ok = await confirmar('Quitar línea', 'Esta línea desaparecerá al guardar.', {
      confirmarLabel: 'Quitar',
      variant: 'danger',
    });
    if (!ok) return;
    tocarBorrador((b) => ({ ...b, lineas: b.lineas.filter((l) => l.clave !== clave) }));
  };

  const anadirLinea = () => {
    tocarBorrador((b) =>
      b.lineas.length >= MAX_LINEAS_ALBARAN ? b : { ...b, lineas: [...b.lineas, lineaNueva()] },
    );
  };

  const decisionLinea = (clave: string, decisionFalta: DecisionFalta) => {
    cambiarLinea(clave, { decisionFalta });
  };

  const decisionFalta = (pedidoLineIndex: number, decision: DecisionFalta) => {
    tocarBorrador((b) => ({
      ...b,
      decisionesFalta: {
        ...b.decisionesFalta,
        [pedidoLineIndex]: { decisionFalta: decision, sustituye: b.decisionesFalta[pedidoLineIndex]?.sustituye ?? false },
      },
    }));
  };

  const sustituyeFalta = (pedidoLineIndex: number, sustituye: boolean) => {
    tocarBorrador((b) => ({
      ...b,
      decisionesFalta: {
        ...b.decisionesFalta,
        [pedidoLineIndex]: {
          decisionFalta: b.decisionesFalta[pedidoLineIndex]?.decisionFalta ?? 'pendiente',
          sustituye,
        },
      },
    }));
  };

  const guardar = async () => {
    if (!borrador || !datos || guardando) return;
    const preparado = prepararRevision(borrador, datos.pedidoVinculado, datos.faltas);
    if (!preparado.ok) {
      setMensaje({ tipo: 'error', texto: preparado.error });
      return;
    }
    const version = datos.albaran.actualizadoEn;
    setGuardando(true);
    setMensaje(null);
    try {
      const r = await guardarRevision(albaranId, {
        version,
        fechaAlbaran: preparado.fechaAlbaran,
        numeroProveedor: preparado.numeroProveedor,
        lineas: preparado.lineas,
        faltas: preparado.faltas,
      });
      seqRef.current += 1;
      integrar(r, 'sustituir');
      setMensaje({ tipo: 'ok', texto: 'Revisión guardada.' });
    } catch (e) {
      const texto = errorMessage(e, 'No se pudo guardar la revisión');
      if (e instanceof ErrorApiAlbaranes && e.status === 409) await recargarTrasConflicto(texto, version);
      else setMensaje({ tipo: 'error', texto });
    } finally {
      setGuardando(false);
    }
  };

  const recordarEquivalencia = async (clave: string) => {
    const linea = lineasVista.find((l) => l.clave === clave);
    const descripcion = linea?.descripcionLeida?.trim();
    if (!linea || !descripcion || !linea.productId || !linea.purchaseUnitId) return;
    const nombre = linea.productName || 'este producto';
    const formato = linea.purchaseUnitName ? ` (${linea.purchaseUnitName})` : '';
    const codigo = linea.codigoProveedor?.trim();
    const ok = await confirmar(
      'Recordar equivalencia',
      codigo
        ? `La próxima vez, el código ${codigo} y «${descripcion}» se asociarán a ${nombre}${formato}.`
        : `La próxima vez, «${descripcion}» se asociará a ${nombre}${formato}.`,
      { confirmarLabel: 'Recordar' },
    );
    if (!ok) return;
    setEquivalenciaClave(clave);
    setMensaje(null);
    try {
      await guardarEquivalencia(albaranId, {
        descripcion,
        codigo,
        productId: linea.productId,
        purchaseUnitId: linea.purchaseUnitId,
      });
      setRecordadas((prev) => new Set(prev).add(clave));
      setMensaje({ tipo: 'ok', texto: 'Equivalencia recordada.' });
    } catch (e) {
      setMensaje({ tipo: 'error', texto: errorMessage(e, 'No se pudo recordar la equivalencia') });
    } finally {
      setEquivalenciaClave(null);
    }
  };

  const actuarIncidencia = async (fn: (version: string) => Promise<RespuestaAlbaran>): Promise<boolean> => {
    if (!datos || ocupadoInc) return false;
    const version = datos.albaran.actualizadoEn;
    setOcupadoInc(true);
    setMensaje(null);
    try {
      const r = await fn(version);
      seqRef.current += 1;
      integrar(r, sucioRef.current ? 'conservar' : 'sustituir');
      return true;
    } catch (e) {
      const texto = errorMessage(e, 'No se pudo guardar la incidencia');
      if (e instanceof ErrorApiAlbaranes && e.status === 409) await recargarTrasConflicto(texto, version);
      else setMensaje({ tipo: 'error', texto });
      return false;
    } finally {
      setOcupadoInc(false);
    }
  };

  // ── Render ──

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

  const al = datos?.albaran ?? null;

  const cabecera = (
    <View style={styles.header}>
      <TouchableOpacity onPress={volver} style={[styles.backBtn, isPhone && styles.btnTactil]} accessibilityLabel="Volver">
        <MaterialIcons name="arrow-back" size={22} color={colors.textPrimary} />
      </TouchableOpacity>
      <View style={styles.headerTitleWrap}>
        <Text style={styles.headerTitle} numberOfLines={1}>
          {al ? (al.numeroProveedor ? `Albarán ${al.numeroProveedor}` : 'Albarán sin número') : 'Albarán de proveedor'}
        </Text>
        <Text style={styles.headerSubtitle} numberOfLines={2}>
          {al
            ? [
                al.proveedorNombre || al.proveedorNombreLeido || 'Sin proveedor',
                al.fechaProveedor ? formatFecha(al.fechaProveedor) : null,
                al.revisadoPor ? `Revisado por ${al.revisadoPor}` : null,
                `Subido ${formatCreadoEn(al.creadoEn)}`,
              ]
                .filter(Boolean)
                .join(' · ')
            : 'Cargando…'}
        </Text>
      </View>
      {al ? (
        <View style={styles.headerDerecha}>
          <EstadoAlbaranBadge estado={al.estado} />
          {puedeSubir && ESTADOS_REVISION.includes(al.estado) ? (
            <TouchableOpacity
              style={[styles.btnSecundario, isPhone && styles.btnTactil]}
              onPress={() => void releer()}
              accessibilityLabel="Volver a leer"
            >
              <MaterialIcons name="document-scanner" size={16} color={colors.accent} />
              {isPhone ? null : <Text style={styles.btnSecundarioText}>Volver a leer</Text>}
            </TouchableOpacity>
          ) : null}
          <AyudaDesplegable tipo="aviso" titulo="Avisos" textos={textosAvisos(al.avisos)} size={18} />
          <TouchableOpacity
            style={[styles.btnSecundario, isPhone && styles.btnTactil]}
            onPress={() => router.push(rutaLote(al.loteId, al.albaranId) as never)}
            accessibilityLabel="Ver lote"
          >
            <MaterialIcons name="layers" size={16} color={colors.accent} />
            {isPhone ? null : <Text style={styles.btnSecundarioText}>Ver lote</Text>}
          </TouchableOpacity>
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

  if (!datos || !al) {
    return (
      <View style={styles.container}>
        {cabecera}
        <View style={styles.centro}>
          <MaterialIcons name="error-outline" size={32} color={colors.danger} />
          <Text style={styles.errorText}>{error ?? 'No se pudo cargar el albarán'}</Text>
          <TouchableOpacity onPress={() => void cargar()} style={styles.btnSecundario}>
            <MaterialIcons name="refresh" size={16} color={colors.accent} />
            <Text style={styles.btnSecundarioText}>Reintentar</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  const estadoVinculable = ESTADOS_VINCULO.includes(al.estado);
  const puedeVincular = puedeSubir && estadoVinculable;
  const puedeProveedor = puedeSubir && ESTADOS_PROVEEDOR.includes(al.estado);
  const puedeEditar = puedeSubir && ESTADOS_REVISION.includes(al.estado);
  const motivoBloqueo = !puedeSubir
    ? null
    : enCurso
      ? 'Se podrá elegir el pedido cuando termine la lectura.'
      : estadoVinculable
        ? null
        : 'El pedido ya no se puede cambiar en este estado.';

  const visor = (llenar: boolean) => (
    <VisorPaginasAlbaran
      paginas={datos.paginas}
      llenar={llenar}
      cargando={cargando}
      onImagenFallida={imagenFallida}
      onAbrirGrande={antesDeAmpliar}
    />
  );

  const bloques = (
    <View style={styles.bloques}>
      {mensaje ? (
        <View
          style={[
            styles.barraMensaje,
            mensaje.tipo === 'error' && styles.barraError,
            mensaje.tipo === 'aviso' && styles.barraAviso,
          ]}
        >
          <MaterialIcons
            name={mensaje.tipo === 'error' ? 'error-outline' : mensaje.tipo === 'aviso' ? 'warning-amber' : 'check-circle'}
            size={16}
            color={
              mensaje.tipo === 'error' ? colors.danger : mensaje.tipo === 'aviso' ? statusColors.warning.text : colors.success
            }
          />
          <Text
            style={[
              styles.mensajeText,
              mensaje.tipo === 'error' && styles.errorText,
              mensaje.tipo === 'aviso' && styles.avisoText,
            ]}
          >
            {mensaje.texto}
          </Text>
          <TouchableOpacity onPress={() => setMensaje(null)} hitSlop={8} accessibilityLabel="Cerrar mensaje">
            <MaterialIcons name="close" size={14} color={colors.textMuted} />
          </TouchableOpacity>
        </View>
      ) : null}

      {al.motivoError ? (
        <View style={styles.barraError}>
          <MaterialIcons name="error-outline" size={16} color={colors.danger} />
          <Text style={styles.errorText}>{al.motivoError}</Text>
        </View>
      ) : null}

      {al.duplicado ? (
        <BannerDuplicado duplicado={al.duplicado} onAbrir={(id) => router.push(rutaAlbaran(id) as never)} />
      ) : null}

      <Seccion titulo="Datos leídos">
        <ComprobacionAlbaran
          albaran={al}
          comprobacion={al.comprobacion}
          editorProveedor={
            puedeProveedor ? (
              <SelectorProveedorAlbaran
                key={al.albaranId}
                albaranId={al.albaranId}
                supplierId={al.supplierId}
                proveedorNombre={al.proveedorNombre}
                disabled={ocupado != null}
                onCambiado={proveedorCambiado}
              />
            ) : undefined
          }
        />
      </Seccion>

      <Seccion
        titulo="Pedido"
        ayuda={[
          'IGP propone el pedido de Ágora del mismo proveedor y almacén que mejor encaja por fecha, productos e importe.',
          'Al vincular un pedido, si el albarán no se leyó con IA, sus líneas se cargan desde el pedido.',
        ]}
      >
        <VinculoPedido
          albaran={al}
          pedidoVinculado={datos.pedidoVinculado}
          puedeVincular={puedeVincular}
          motivoBloqueo={motivoBloqueo}
          ocupado={ocupado}
          onElegir={(c) => void elegirCandidato(c)}
          onSinPedido={() => void marcarSinPedido()}
          onRecalcular={() => void recalcular()}
          onAuto={() => void volverAuto()}
          onBuscar={() => setBuscarAbierto(true)}
        />
      </Seccion>

      <Seccion
        titulo="Revisión"
        ayuda={
          al.lineasPrecargadas
            ? [
                `Las marcadas «Del pedido» salen de ${textoClavePedido(al.lineasPrecargadas)}.`,
                'Al guardar, el servidor recalcula unidades y diferencias.',
              ]
            : 'Al guardar, el servidor recalcula unidades y diferencias.'
        }
      >
        {borrador ? (
          <RevisionAlbaran
            borrador={borrador}
            fechaProveedor={al.fechaProveedor}
            avisoFecha={
              datos.comparacion.avisoFecha?.texto ??
              (datos.comparacion.avisoFecha?.dias != null ? `Separadas ${datos.comparacion.avisoFecha.dias} días` : null)
            }
            avisoTotal={datos.comparacion.avisoTotal?.texto ?? (datos.comparacion.avisoTotal ? 'Posible lectura errónea' : null)}
            suma={sumaLineas(lineasVista)}
            impreso={al.totalesLeidos?.base ?? al.totalesLeidos?.total ?? null}
            motivos={!sucio ? datos.comparacion.motivosNoListo : []}
            editable={puedeEditar}
            guardando={guardando}
            bloqueado={ocupado != null}
            apilar={shouldStackPanels}
            onFecha={(fechaAlbaran) => tocarBorrador((b) => ({ ...b, fechaAlbaran }))}
            onNumero={(numeroProveedor) => tocarBorrador((b) => ({ ...b, numeroProveedor }))}
            onGuardar={() => void guardar()}
          >
            <LineasRevision
              lineas={lineasVista}
              avisosPrecio={datos.comparacion.avisosPrecio}
              catalogo={catalogo}
              productosPedido={datos.pedidoVinculado?.lineas.map((pl) => pl.productId).filter((id): id is string => Boolean(id)) ?? []}
              cargandoCatalogo={cargandoCatalogo}
              editable={puedeEditar && !guardando}
              recordadas={recordadas}
              guardandoEquivalencia={equivalenciaClave}
              onCambio={cambiarLinea}
              onProducto={cambiarProducto}
              onQuitar={(clave) => void quitarLinea(clave)}
              onAnadir={anadirLinea}
              onDecision={decisionLinea}
              onRecordar={(clave) => void recordarEquivalencia(clave)}
            />
            <FaltasPedido
              faltas={faltasVista}
              editable={puedeEditar && !guardando}
              onDecision={decisionFalta}
              onSustituye={sustituyeFalta}
            />
          </RevisionAlbaran>
        ) : null}
        {!puedeEditar ? (
          <Text style={styles.vacioText}>{puedeSubir ? 'En este estado no se puede editar.' : 'Solo lectura.'}</Text>
        ) : null}
        {puedeConfirmar ? (
          <TouchableOpacity disabled accessibilityState={{ disabled: true }} accessibilityRole="button" style={styles.btnConfirmar}>
            <Text style={styles.btnConfirmarTitulo}>Confirmar</Text>
            <Text style={styles.btnConfirmarTexto}>
              {al.duplicado ? `${textoDuplicado(al.duplicado)}. ` : ''}
              La confirmación en Ágora llega en el siguiente paso
            </Text>
          </TouchableOpacity>
        ) : null}
      </Seccion>

      <Seccion titulo="Incidencias" ayuda="El comentario es obligatorio. Hace falta un proveedor.">
        <IncidenciasAlbaran
          incidencias={datos.incidencias}
          lineas={lineasVista}
          hayProveedor={!!al.supplierId}
          editable={puedeEditar && !guardando}
          ocupado={ocupadoInc}
          onCrear={(alta) =>
            actuarIncidencia((version) =>
              crearIncidencia(albaranId, {
                version,
                tipoIncidencia: alta.tipoIncidencia,
                comentario: alta.comentario,
                lineaIndice: alta.lineaIndice,
                productId: alta.productId,
              }),
            )
          }
          onCerrar={(n) => {
            void (async () => {
              const ok = await confirmar('Cerrar incidencia', 'La incidencia quedará cerrada.', { confirmarLabel: 'Cerrar' });
              if (!ok) return;
              const hecha = await actuarIncidencia((version) => actualizarIncidencia(albaranId, n, { version, estado: 'cerrada' }));
              if (hecha) setMensaje({ tipo: 'ok', texto: 'Incidencia cerrada.' });
            })();
          }}
          onBorrar={(n) => {
            void (async () => {
              const ok = await confirmar('Borrar incidencia', 'Se eliminará esta incidencia.', {
                confirmarLabel: 'Borrar',
                variant: 'danger',
              });
              if (!ok) return;
              const hecha = await actuarIncidencia((version) => borrarIncidencia(albaranId, n, version));
              if (hecha) setMensaje({ tipo: 'ok', texto: 'Incidencia borrada.' });
            })();
          }}
        />
      </Seccion>
    </View>
  );

  return (
    <View style={styles.container}>
      {cabecera}

      {shouldStackPanels ? (
        <ScrollView contentContainerStyle={styles.scrollApilado}>
          <View style={styles.tarjeta}>
            <TouchableOpacity
              style={[styles.visorCab, styles.btnTactil]}
              onPress={() => setVisorAbierto((v) => !v)}
              accessibilityLabel={visorAbierto ? 'Ocultar páginas' : 'Ver páginas'}
            >
              <MaterialIcons name="description" size={18} color={colors.textMuted} />
              <Text style={styles.seccionTitulo}>
                Páginas ({datos.paginas.length || al.numPaginas})
              </Text>
              <View style={styles.flex1} />
              <MaterialIcons name={visorAbierto ? 'expand-less' : 'expand-more'} size={22} color={colors.textMuted} />
            </TouchableOpacity>
            {visorAbierto ? visor(false) : null}
          </View>
          {bloques}
        </ScrollView>
      ) : (
        <View style={styles.cuerpoFila}>
          <View style={styles.columnaVisor}>{visor(true)}</View>
          <ScrollView
            style={[styles.columnaDatos, isDesktop ? styles.columnaDatosAncha : styles.flex1]}
            contentContainerStyle={styles.columnaDatosContent}
          >
            {bloques}
          </ScrollView>
        </View>
      )}

      {buscarAbierto ? (
        <BuscarPedidoAgoraModal
          albaranId={al.albaranId}
          supplierId={al.supplierId}
          proveedorNombre={al.proveedorNombre}
          diaInicial={al.fechaProveedor || al.fechaAlbaran || fechaJornadaNegocioIso()}
          pedidoActual={al.pedido}
          confirmacion={(p) => confirmacionCambio(p)}
          onVincular={vincularDesdeBusqueda}
          onCerrar={() => setBuscarAbierto(false)}
        />
      ) : null}

      {ConfirmarView}
    </View>
  );
}

function Seccion({ titulo, ayuda, children }: { titulo: string; ayuda?: string | string[]; children: ReactNode }) {
  return (
    <View style={styles.tarjeta}>
      <View style={styles.seccionCab}>
        <Text style={styles.seccionTitulo}>{titulo}</Text>
        {ayuda ? <AyudaDesplegable tipo="info" textos={ayuda} /> : null}
      </View>
      {children}
    </View>
  );
}

function RevisionAlbaran({
  borrador,
  fechaProveedor,
  avisoFecha,
  avisoTotal,
  suma,
  impreso,
  motivos,
  editable,
  guardando,
  bloqueado,
  apilar,
  onFecha,
  onNumero,
  onGuardar,
  children,
}: {
  borrador: BorradorRevision;
  fechaProveedor: string | null;
  avisoFecha: string | null;
  avisoTotal: string | null;
  suma: number | null;
  impreso: number | null;
  motivos: string[];
  editable: boolean;
  guardando: boolean;
  bloqueado: boolean;
  apilar: boolean;
  onFecha: (iso: string) => void;
  onNumero: (valor: string) => void;
  onGuardar: () => void;
  children: ReactNode;
}) {
  const { isPhone } = useBreakpoint();
  return (
    <View style={styles.revision}>
      <View style={[styles.fechas, apilar && styles.fechasCol]}>
        <View style={styles.fechaCampo}>
          <Text style={styles.miniLabel}>Fecha del albarán</Text>
          <InputFecha
            compact
            editable={editable && !guardando && !bloqueado}
            valueIso={borrador.fechaAlbaran}
            onChangeIso={onFecha}
            style={estiloCampoFechaCompacto}
          />
        </View>
        <View style={styles.fechaImpresa}>
          <Text style={styles.miniLabel}>Impresa</Text>
          <View style={styles.fechaImpresaFila}>
            <Text style={styles.fechaValor}>{formatFecha(fechaProveedor)}</Text>
            {avisoFecha ? <AyudaDesplegable tipo="aviso" titulo="Fecha" textos={avisoFecha} /> : null}
          </View>
        </View>
      </View>

      <View style={styles.campoNumero}>
        <Text style={styles.miniLabel}>Nº proveedor</Text>
        <TextInput
          style={[
            styles.inputNumero,
            Platform.OS === 'web' ? (inputCursorStyle as TextStyle) : null,
            (!editable || guardando || bloqueado) && styles.inputOff,
          ]}
          value={borrador.numeroProveedor}
          onChangeText={onNumero}
          editable={editable && !guardando && !bloqueado}
          placeholder="Sin número"
          placeholderTextColor={colors.textMuted}
          autoCorrect={false}
          {...inputCursorProps}
        />
      </View>

      {children}

      <View style={styles.totalFila}>
        <Text style={styles.totalText}>Suma {formatMoneda(suma)}</Text>
        <Text style={styles.totalText}>Impreso {formatMoneda(impreso)}</Text>
        {avisoTotal ? <AyudaDesplegable tipo="aviso" titulo="Total" textos={avisoTotal} /> : null}
      </View>
      {motivos.length > 0 ? <Text style={styles.motivos}>{motivos.join(' · ')}</Text> : null}

      {editable ? (
        <TouchableOpacity
          style={[styles.btnPrimario, (guardando || bloqueado) && styles.btnOff, isPhone && styles.btnTactil]}
          disabled={guardando || bloqueado}
          onPress={onGuardar}
        >
          {guardando ? <ActivityIndicator size="small" color={colors.surface} /> : <MaterialIcons name="save" size={16} color={colors.surface} />}
          <Text style={styles.btnPrimarioText}>{guardando ? 'Guardando…' : 'Guardar'}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  flex1: { flex: 1 },
  flexShrink: { flexShrink: 1 },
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
  headerDerecha: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  scrollApilado: { padding: SPACING.lg, paddingBottom: SPACING.xl, gap: SPACING.md },
  cuerpoFila: { flex: 1, minHeight: 0, flexDirection: 'row' },
  columnaVisor: { flex: 1, minWidth: 0, padding: SPACING.lg },
  columnaDatos: { borderLeftWidth: 1, borderLeftColor: colors.border, backgroundColor: colors.bg },
  columnaDatosAncha: { flexGrow: 1.15, flexShrink: 1, flexBasis: 560, minWidth: 420, maxWidth: 820 },
  columnaDatosContent: { padding: SPACING.lg, paddingBottom: SPACING.xl },
  bloques: { gap: SPACING.md },
  tarjeta: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: SPACING.md,
    gap: SPACING.sm,
  },
  visorCab: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs },
  seccionCab: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs },
  seccionTitulo: { fontSize: fontSizes[14], fontFamily: fontFamily.semibold, color: colors.textStrong },
  revision: { gap: SPACING.sm, position: 'relative', zIndex: 1 },
  fechas: { flexDirection: 'row', gap: SPACING.md, alignItems: 'flex-end' },
  fechasCol: { flexDirection: 'column', alignItems: 'stretch' },
  fechaCampo: { flex: 1, minWidth: 150, position: 'relative', zIndex: 2 },
  fechaImpresa: { flex: 1, minWidth: 120, gap: 4, paddingBottom: 4 },
  fechaImpresaFila: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 32 },
  fechaValor: { fontFamily: fontFamily.semibold, fontSize: fontSizes[14], color: colors.textStrong },
  miniLabel: {
    fontFamily: fontFamily.semibold,
    fontSize: 11,
    color: colors.textSecondary,
    letterSpacing: 0.3,
    marginBottom: 4,
  },
  campoNumero: { gap: 0, position: 'relative', zIndex: 0 },
  inputNumero: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    backgroundColor: colors.bg,
    paddingHorizontal: 10,
    minHeight: 32,
    fontFamily: fontFamily.regular,
    fontSize: fontSizes[13],
    color: colors.textPrimary,
  },
  inputOff: { color: colors.textMuted },
  totalFila: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: SPACING.sm },
  totalText: { fontFamily: fontFamily.semibold, fontSize: fontSizes[13], color: colors.textStrong },
  motivos: { fontSize: fontSizes[12], color: colors.textMuted },
  btnOff: { opacity: 0.55 },
  btnConfirmar: {
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: colors.bg,
    gap: 2,
    opacity: 0.85,
  },
  btnConfirmarTitulo: { fontFamily: fontFamily.semibold, fontSize: fontSizes[13], color: colors.textMuted },
  btnConfirmarTexto: { fontFamily: fontFamily.regular, fontSize: fontSizes[12], color: colors.textSecondary },
  vacioText: { fontSize: fontSizes[13], color: colors.textMuted },
  errorText: { flexShrink: 1, fontSize: fontSizes[13], color: colors.danger },
  barraError: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: radius.sm,
    backgroundColor: statusColors.danger.bg,
  },
  barraMensaje: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: radius.sm,
    backgroundColor: statusColors.success.bg,
  },
  mensajeText: { flex: 1, fontSize: fontSizes[13], color: colors.textPrimary },
  barraAviso: { backgroundColor: statusColors.warning.bg },
  avisoText: { color: statusColors.warning.text },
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
  btnSecundarioText: { color: colors.accent, fontFamily: fontFamily.semibold, fontSize: fontSizes[13] },
  btnTactil: { minHeight: MIN_TOUCH, minWidth: MIN_TOUCH },
});
