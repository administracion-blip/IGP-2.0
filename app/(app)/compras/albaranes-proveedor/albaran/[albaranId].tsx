import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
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
import { AyudaDesplegable } from '../../../../components/ui/AyudaDesplegable';
import { EstadoAlbaranBadge } from '../../../../components/albaranes/EstadoAlbaranBadge';
import { SelectorProveedorAlbaran } from '../../../../components/albaranes/SelectorProveedorAlbaran';
import { VisorPaginasAlbaran } from '../../../../components/albaranes/VisorPaginasAlbaran';
import { ComprobacionAlbaran } from '../../../../components/albaranes/ComprobacionAlbaran';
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
import { DescartarAlbaranModal } from '../../../../components/albaranes/DescartarAlbaranModal';
import { CambiarAlmacenModal } from '../../../../components/albaranes/CambiarAlmacenModal';
import { IncidenciasAlbaran } from '../../../../components/albaranes/IncidenciasAlbaran';
import { colors, fontFamily, fontSizes, radius, statusColors, typography } from '../../../../constants/theme';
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
  confirmarAlbaran,
  descartarAlbaran,
  etiquetaMotivoDescarte,
  liberarEnvioAlbaran,
  recuperarAlbaran,
  sePuedeDescartar,
  cambiarAlmacenAlbaran,
  comprobarCambioAlmacen,
  listarAlmacenesAlbaranes,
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
  textoAgora,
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
  const { isPhone, isDesktop, isTablet, isLandscape, shouldStackPanels } = useBreakpoint();
  const tresPartes = !shouldStackPanels && (isDesktop || (isTablet && isLandscape));
  const { confirmar, ConfirmarView } = useConfirmar();
  const { productos, loading: cargandoCatalogo, lastFetch, recargar: recargarProductos } = useProductosCache();

  const [datos, setDatos] = useState<RespuestaAlbaran | null>(null);
  const [borrador, setBorrador] = useState<BorradorRevision | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [avisoGuardado, setAvisoGuardado] = useState<{ tipo: 'ok' | 'error' | 'guardando'; texto: string } | null>(null);
  const [ocupadoInc, setOcupadoInc] = useState(false);
  const [confirmando, setConfirmando] = useState(false);
  const [liberando, setLiberando] = useState(false);
  const [equivalenciaClave, setEquivalenciaClave] = useState<string | null>(null);
  const [recordadas, setRecordadas] = useState<Set<string>>(new Set());
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [mensaje, setMensaje] = useState<Mensaje | null>(null);
  const [ocupado, setOcupado] = useState<AccionVinculo | null>(null);
  const [buscarAbierto, setBuscarAbierto] = useState(false);
  const [visorAbierto, setVisorAbierto] = useState(true);
  const [descarteAbierto, setDescarteAbierto] = useState(false);
  const [descartando, setDescartando] = useState(false);
  const [cambioAbierto, setCambioAbierto] = useState(false);
  const [moviendo, setMoviendo] = useState(false);
  const [nombresAlmacen, setNombresAlmacen] = useState<Record<string, string>>({});

  const seqRef = useRef(0);
  const enVueloRef = useRef(0);
  /** Momento de la última carga: las URL firmadas caducan a los 15 min. */
  const cargadoEnRef = useRef(0);
  /** URL que ya han fallado y provocado una recarga (una sola vez por URL). */
  const urlsFallidasRef = useRef<Set<string>>(new Set());
  const sucioRef = useRef(false);
  const borradorRef = useRef<BorradorRevision | null>(null);
  const datosRef = useRef<RespuestaAlbaran | null>(null);
  const guardandoRef = useRef(false);
  const pendienteGuardadoRef = useRef(false);
  const guardadoEnCursoRef = useRef<Promise<void> | null>(null);
  /** Un fallo reintenta el guardado en bucle: confirmar deja de esperar al primero. */
  const guardadoFallidoRef = useRef(false);
  /** Evita abrir a la vez confirmar y cancelar envío: comparten el mismo diálogo. */
  const accionAgoraRef = useRef(false);
  const versionRef = useRef<string | null>(null);
  const catalogoPedidoRef = useRef(false);

  const marcarSucio = useCallback((valor: boolean) => {
    sucioRef.current = valor;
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
      datosRef.current = r;
      cargadoEnRef.current = Date.now();
      versionRef.current = version;
      if (!conservar) {
        const b = borradorDesde(r);
        borradorRef.current = b;
        setBorrador(b);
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

  const elegirCandidato = async (c: Candidato): Promise<boolean> => {
    if (!(await pedirConfirmacion(c))) return false;
    const ref = textoPedido(c.serie, c.numero);
    const fallo = await vincular(claveAccionPedido(c.serie, c.numero), { modo: 'pedido', serie: c.serie, numero: c.numero }, `Pedido ${ref} vinculado.`);
    return !fallo;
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
    const prev = borradorRef.current;
    const next = prev ? fn(prev) : prev;
    borradorRef.current = next;
    setBorrador(next);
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
    const ok = await confirmar('Quitar línea', 'Se quita esta línea del albarán.', {
      confirmarLabel: 'Quitar',
      variant: 'danger',
    });
    if (!ok) return;
    tocarBorrador((b) => ({ ...b, lineas: b.lineas.filter((l) => l.clave !== clave) }));
    void guardarAuto();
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

  const guardarAuto = async (): Promise<boolean> => {
    if (guardandoRef.current) {
      pendienteGuardadoRef.current = true;
      let visto: Promise<void> | null = null;
      while (guardandoRef.current || pendienteGuardadoRef.current) {
        const curso = guardadoEnCursoRef.current;
        if (!curso || curso === visto) break;
        visto = curso;
        await curso;
      }
      return !guardadoFallidoRef.current;
    }
    const b = borradorRef.current;
    const d = datosRef.current;
    if (!b || !d || !puedeSubir || !ESTADOS_REVISION.includes(d.albaran.estado)) return false;
    const preparado = prepararRevision(b, d.pedidoVinculado, d.faltas);
    if (!preparado.ok) {
      setAvisoGuardado({ tipo: 'error', texto: preparado.error });
      return false;
    }
    guardandoRef.current = true;
    guardadoFallidoRef.current = false;
    let terminar = () => {};
    guardadoEnCursoRef.current = new Promise<void>((resolve) => {
      terminar = resolve;
    });
    setGuardando(true);
    marcarSucio(false);
    setAvisoGuardado({ tipo: 'guardando', texto: 'Guardando…' });
    let validacion = false;
    try {
      const r = await guardarRevision(d.albaran.albaranId, {
        version: d.albaran.actualizadoEn,
        fechaAlbaran: preparado.fechaAlbaran,
        numeroProveedor: preparado.numeroProveedor,
        lineas: preparado.lineas,
        faltas: preparado.faltas,
      });
      const mas = sucioRef.current;
      integrar(r, mas ? 'conservar' : 'sustituir');
      if (!mas) setAvisoGuardado({ tipo: 'ok', texto: 'Guardado' });
      return true;
    } catch (e) {
      guardadoFallidoRef.current = true;
      marcarSucio(true);
      validacion = e instanceof ErrorApiAlbaranes && e.status === 400;
      const texto = errorMessage(e, 'No se pudo guardar');
      setAvisoGuardado({ tipo: 'error', texto });
      if (e instanceof ErrorApiAlbaranes && e.status === 409) await recargarTrasConflicto(texto, d.albaran.actualizadoEn);
      return false;
    } finally {
      guardandoRef.current = false;
      setGuardando(false);
      terminar();
      // Un 400 es la línea, no un corte: reintentarlo deja el mismo rechazo en bucle.
      if (!validacion && (pendienteGuardadoRef.current || sucioRef.current)) {
        pendienteGuardadoRef.current = false;
        void guardarAuto();
      } else if (validacion) {
        pendienteGuardadoRef.current = false;
      }
    }
  };

  const recordarLinea = async (clave: string) => {
    const linea = borradorRef.current?.lineas.find((l) => l.clave === clave);
    const descripcion = linea?.descripcionLeida?.trim();
    if (!linea || !descripcion || !linea.productId || !linea.purchaseUnitId) return;
    setEquivalenciaClave(clave);
    try {
      await guardarEquivalencia(albaranId, {
        descripcion,
        codigo: linea.codigoProveedor?.trim() || undefined,
        productId: linea.productId,
        purchaseUnitId: linea.purchaseUnitId,
      });
      setRecordadas((prev) => new Set(prev).add(clave));
    } catch (e) {
      setAvisoGuardado({ tipo: 'error', texto: errorMessage(e, 'No se pudo recordar la equivalencia') });
    } finally {
      setEquivalenciaClave(null);
    }
  };

  const aceptarLinea = async (clave: string, recordar: boolean, opts?: { desdeIcono?: boolean }) => {
    const linea = borradorRef.current?.lineas.find((l) => l.clave === clave);
    if (!linea) return;
    const antes = { revisada: linea.revisada, decisionFalta: linea.decisionFalta };
    const patch: Partial<BorradorLinea> = { revisada: true };
    // El icono deja pendiente una cantidad corta solo si nadie ha elegido todavía.
    if (opts?.desdeIcono && linea.diferencia === 'cantidad' && linea.decisionFalta == null) {
      patch.decisionFalta = 'pendiente';
    }
    cambiarLinea(clave, patch);
    const ok = await guardarAuto();
    if (!ok) {
      cambiarLinea(clave, antes);
      return;
    }
    if (recordar) await recordarLinea(clave);
  };

  const quitarAceptacion = async (clave: string) => {
    const linea = borradorRef.current?.lineas.find((l) => l.clave === clave);
    if (!linea) return;
    const antes = linea.revisada;
    cambiarLinea(clave, { revisada: false });
    const ok = await guardarAuto();
    if (!ok) cambiarLinea(clave, { revisada: antes });
  };

  const aceptarCuadran = async (lineas: { clave: string; recordar: boolean }[]) => {
    const set = new Set(lineas.map((l) => l.clave));
    const antes = new Map(
      (borradorRef.current?.lineas ?? []).filter((l) => set.has(l.clave)).map((l) => [l.clave, l.revisada] as const),
    );
    tocarBorrador((b) => ({
      ...b,
      lineas: b.lineas.map((l) => (set.has(l.clave) ? { ...l, revisada: true } : l)),
    }));
    const ok = await guardarAuto();
    if (!ok) {
      tocarBorrador((b) => ({
        ...b,
        lineas: b.lineas.map((l) => (antes.has(l.clave) ? { ...l, revisada: antes.get(l.clave) === true } : l)),
      }));
      return;
    }
    for (const linea of lineas) {
      if (linea.recordar) await recordarLinea(linea.clave);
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

  // ── Confirmación en Ágora ──

  /** Espera el guardado en curso y, si queda algo sin guardar, lo lanza. `false` si no quedó limpio. */
  const asegurarCambiosGuardados = async (): Promise<boolean> => {
    guardadoFallidoRef.current = false;
    const esperarGuardado = async () => {
      while (guardandoRef.current && guardadoEnCursoRef.current && !guardadoFallidoRef.current) {
        await guardadoEnCursoRef.current;
      }
    };
    await esperarGuardado();
    if (sucioRef.current && !guardadoFallidoRef.current) {
      await guardarAuto();
      await esperarGuardado();
    }
    return !(guardadoFallidoRef.current || sucioRef.current || guardandoRef.current);
  };

  const confirmarEnAgora = async () => {
    const d = datosRef.current;
    if (!d || !puedeConfirmar || confirmando || liberando || accionAgoraRef.current) return;
    const reintento = d.confirmable.reintento;
    if (!d.confirmable.ok && !reintento) return;
    accionAgoraRef.current = true;
    try {
      const ok = reintento
        ? await confirmar(
            'Comprobar envío',
            'Ágora no respondió al último envío. IGP comprobará si lo recibió y, si no, lo enviará de nuevo con el mismo número.',
            { confirmarLabel: 'Comprobar envío' },
          )
        : await confirmar(
            'Confirmar en Ágora',
            'Se creará el albarán de entrada en Ágora y se sumará al stock del almacén. Si está enlazado al pedido, Ágora lo marcará como servido. No se puede deshacer desde IGP.',
            { confirmarLabel: 'Confirmar' },
          );
      if (!ok) return;

      setConfirmando(true);
      setMensaje(null);
      if (!(await asegurarCambiosGuardados())) {
        setMensaje({ tipo: 'error', texto: 'No se han podido guardar los cambios. Revísalos antes de confirmar.' });
        return;
      }
      const actual = datosRef.current;
      if (!actual) return;
      if (!actual.confirmable.ok && !actual.confirmable.reintento) {
        setMensaje({ tipo: 'error', texto: actual.confirmable.motivo ?? 'El albarán ya no se puede confirmar.' });
        return;
      }
      const anunciarCreado = (r: RespuestaAlbaran) => {
        seqRef.current += 1;
        integrar(r, 'sustituir');
        const ref = textoAgora(r.albaran);
        setMensaje({ tipo: 'ok', texto: ref ? `Creado en Ágora como ${ref}` : 'Creado en Ágora.' });
      };
      const anunciarFallo = async (e: unknown) => {
        const texto = errorMessage(e, 'No se pudo confirmar el albarán en Ágora');
        await cargar(true);
        const motivo = datosRef.current?.albaran.motivoError;
        if (motivo !== texto) setMensaje({ tipo: 'error', texto });
      };
      try {
        const r = await confirmarAlbaran(actual.albaran.albaranId, actual.albaran.actualizadoEn);
        anunciarCreado(r);
      } catch (e) {
        if (e instanceof ErrorApiAlbaranes && e.code === 'pedido_borrador') {
          const fresco = await cargar(true);
          const actual2 = fresco ?? datosRef.current;
          if (!actual2) return;
          const cuadran = e.cuadran === true;
          const diferencias = e.diferencias.filter(Boolean);
          const textoPedido = cuadran
            ? 'El pedido está en borrador en Ágora. Se confirmará tal como está, sin cambiar sus cantidades, y al crear el albarán quedará servido.'
            : `El pedido está en borrador y estas líneas no coinciden:\n\n${diferencias.join('\n')}\n\nSe confirmará el pedido tal como está en Ágora, sin cambiar sus cantidades.`;
          const okPedido = await confirmar(
            'Pedido en borrador',
            textoPedido,
            cuadran
              ? { confirmarLabel: 'Aceptar' }
              : { confirmarLabel: 'Confirmar', exigirMarca: 'Confirmar igualmente' },
          );
          if (!okPedido) return;
          try {
            const r2 = await confirmarAlbaran(actual2.albaran.albaranId, actual2.albaran.actualizadoEn, {
              confirmarPedidoBorrador: true,
              aceptarDiferencias: !cuadran,
            });
            anunciarCreado(r2);
          } catch (e2) {
            await anunciarFallo(e2);
          }
          return;
        }
        await anunciarFallo(e);
      }
    } finally {
      accionAgoraRef.current = false;
      setConfirmando(false);
    }
  };

  useEffect(() => {
    if (!puedeVer) return undefined;
    let vivo = true;
    listarAlmacenesAlbaranes()
      .then((lista) => {
        if (!vivo) return;
        const mapa: Record<string, string> = {};
        for (const a of lista) mapa[a.warehouseId] = a.nombre;
        setNombresAlmacen(mapa);
      })
      .catch(() => {});
    return () => {
      vivo = false;
    };
  }, [puedeVer]);

  const nombreAlmacen = (id: string) => nombresAlmacen[id] || id;

  const pedirCambioAlmacen = async (destino: { warehouseId: string; nombre: string }) => {
    const actual = datosRef.current;
    if (!actual || moviendo) return;
    setCambioAbierto(false);
    const ref = actual.albaran.numeroProveedor?.trim() || 'sin número';
    let extra = '';
    try {
      const plan = await comprobarCambioAlmacen([actual.albaran.albaranId], destino.warehouseId);
      if (plan.soltaran.length) extra = ' Se quitará el pedido vinculado porque es de otro almacén.';
    } catch (e) {
      setMensaje({ tipo: 'error', texto: errorMessage(e, 'No se puede cambiar el almacén') });
      return;
    }
    const ok = await confirmar(
      'Cambiar almacén',
      `Mover el albarán ${ref} de ${nombreAlmacen(actual.albaran.warehouseId)} a ${destino.nombre}.${extra}`,
      { confirmarLabel: 'Mover' },
    );
    if (!ok) return;
    setMoviendo(true);
    try {
      const r = await cambiarAlmacenAlbaran(actual.albaran.albaranId, destino.warehouseId);
      integrar(r, 'sustituir');
      setMensaje({ tipo: 'ok', texto: `Movido a ${destino.nombre}.` });
    } catch (e) {
      setMensaje({ tipo: 'error', texto: errorMessage(e, 'No se pudo cambiar el almacén') });
    } finally {
      setMoviendo(false);
    }
  };

  const aplicarDescarte = async (motivo: Parameters<typeof descartarAlbaran>[1], comentario: string) => {
    const actual = datosRef.current;
    if (!actual || descartando) return;
    setDescartando(true);
    setMensaje(null);
    try {
      const r = await descartarAlbaran(actual.albaran.albaranId, motivo, comentario);
      seqRef.current += 1;
      integrar(r, 'sustituir');
      setDescarteAbierto(false);
      setMensaje({ tipo: 'ok', texto: 'Albarán descartado. El archivo se conserva y se puede recuperar.' });
    } catch (e) {
      setMensaje({ tipo: 'error', texto: errorMessage(e, 'No se pudo descartar el albarán') });
    } finally {
      setDescartando(false);
    }
  };

  const recuperar = async () => {
    const actual = datosRef.current;
    if (!actual || actual.albaran.estado !== 'descartado' || descartando) return;
    const ok = await confirmar(
      'Recuperar albarán',
      'Vuelve al estado en el que estaba antes de descartarlo.',
      { confirmarLabel: 'Recuperar' },
    );
    if (!ok) return;
    setDescartando(true);
    setMensaje(null);
    try {
      const r = await recuperarAlbaran(actual.albaran.albaranId);
      seqRef.current += 1;
      integrar(r, 'sustituir');
      setMensaje({
        tipo: r.aviso ? 'aviso' : 'ok',
        texto: r.aviso ?? 'Albarán recuperado.',
      });
    } catch (e) {
      setMensaje({ tipo: 'error', texto: errorMessage(e, 'No se pudo recuperar el albarán') });
    } finally {
      setDescartando(false);
    }
  };

  const cancelarEnvio = async () => {
    const d = datosRef.current;
    if (!d || !puedeConfirmar || d.albaran.estado !== 'enviando') return;
    if (confirmando || liberando || guardando || accionAgoraRef.current) return;
    accionAgoraRef.current = true;
    try {
      const ok = await confirmar(
        'Cancelar envío',
        'IGP mirará si Ágora creó el albarán. Si lo creó, quedará como enviado. Si no, vuelve a revisión y el número usado no se reutiliza. El stock que Ágora haya movido no se deshace desde aquí.',
        { variant: 'danger', confirmarLabel: 'Cancelar envío' },
      );
      if (!ok) return;

      setLiberando(true);
      setMensaje(null);
      if (!(await asegurarCambiosGuardados())) {
        setMensaje({ tipo: 'error', texto: 'No se han podido guardar los cambios. Revísalos antes de cancelar el envío.' });
        return;
      }
      const actual = datosRef.current;
      if (!actual || actual.albaran.estado !== 'enviando') {
        setMensaje({ tipo: 'error', texto: 'El albarán ya no está en envío.' });
        return;
      }
      try {
        const r = await liberarEnvioAlbaran(actual.albaran.albaranId, actual.albaran.actualizadoEn);
        seqRef.current += 1;
        integrar(r, 'sustituir');
        if (r.albaran.estado === 'creado_en_agora') {
          const ref = textoAgora(r.albaran);
          setMensaje({ tipo: 'ok', texto: `Ágora ya lo tenía: queda como ${ref ?? 'enviado'}` });
        } else if (r.albaran.estado === 'listo_confirmar') {
          setMensaje({ tipo: 'ok', texto: 'Envío cancelado. Al confirmar se usará otro número.' });
        } else {
          setMensaje({ tipo: 'ok', texto: 'Envío actualizado.' });
        }
      } catch (e) {
        const texto = errorMessage(e, 'No se pudo cancelar el envío');
        await cargar(true);
        setMensaje({ tipo: 'error', texto });
      }
    } finally {
      accionAgoraRef.current = false;
      setLiberando(false);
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
          {puedeSubir && sePuedeDescartar(al.estado) ? (
            <TouchableOpacity
              style={[styles.btnSecundario, isPhone && styles.btnTactil]}
              onPress={() => setCambioAbierto(true)}
              disabled={moviendo || descartando}
              accessibilityLabel="Cambiar almacén"
            >
              <MaterialIcons name="warehouse" size={16} color={colors.accent} />
              {isPhone ? null : <Text style={styles.btnSecundarioText}>Cambiar almacén</Text>}
            </TouchableOpacity>
          ) : null}
          {puedeSubir && sePuedeDescartar(al.estado) ? (
            <TouchableOpacity
              style={[styles.btnSecundario, isPhone && styles.btnTactil]}
              onPress={() => setDescarteAbierto(true)}
              disabled={descartando}
              accessibilityLabel="Descartar albarán"
            >
              <MaterialIcons name="delete-outline" size={16} color={colors.danger} />
              {isPhone ? null : <Text style={[styles.btnSecundarioText, { color: colors.danger }]}>Descartar</Text>}
            </TouchableOpacity>
          ) : null}
          {puedeSubir && al.estado === 'descartado' ? (
            <TouchableOpacity
              style={[styles.btnSecundario, isPhone && styles.btnTactil]}
              onPress={() => void recuperar()}
              disabled={descartando}
              accessibilityLabel="Recuperar albarán"
            >
              {descartando ? (
                <ActivityIndicator size="small" color={colors.accent} />
              ) : (
                <MaterialIcons name="restore" size={16} color={colors.accent} />
              )}
              {isPhone ? null : <Text style={styles.btnSecundarioText}>Recuperar</Text>}
            </TouchableOpacity>
          ) : null}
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
  const bloqueadoAgora = confirmando || liberando;
  const puedeVincular = puedeSubir && estadoVinculable && !bloqueadoAgora;
  const puedeProveedor = puedeSubir && ESTADOS_PROVEEDOR.includes(al.estado) && !bloqueadoAgora;
  const puedeEditar = puedeSubir && ESTADOS_REVISION.includes(al.estado) && !bloqueadoAgora;
  const enAgora = al.estado === 'creado_en_agora' ? textoAgora(al) : null;
  const reintentoAgora = datos.confirmable.reintento;
  const confirmarHabilitado =
    (datos.confirmable.ok || reintentoAgora) && !guardando && !bloqueadoAgora && ocupado == null && !ocupadoInc;
  const puedeCancelarEnvio = puedeConfirmar && al.estado === 'enviando';
  const cancelarHabilitado = puedeCancelarEnvio && reintentoAgora && !guardando && !bloqueadoAgora;
  const motivoNoConfirmable =
    datos.confirmable.ok || reintentoAgora
      ? null
      : datos.confirmable.motivo ?? (al.duplicado ? textoDuplicado(al.duplicado) : null);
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

      {al.estado === 'descartado' && al.descarte ? (
        <View style={styles.barraAviso}>
          <MaterialIcons name="delete-outline" size={16} color={statusColors.warning.text} />
          <Text style={styles.avisoText}>
            Descartado: {etiquetaMotivoDescarte(al.descarte.motivo)}
            {al.descarte.comentario ? `. ${al.descarte.comentario}` : ''}
          </Text>
        </View>
      ) : null}

      {al.cambiosAlmacen?.length ? (
        <View style={styles.historial}>
          {al.cambiosAlmacen.map((c) => (
            <Text key={`${c.fecha}-${c.hacia}`} style={styles.historialTexto}>
              {`Movido de ${nombreAlmacen(c.desde)} a ${nombreAlmacen(c.hacia)} · ${formatCreadoEn(c.fecha)}${c.usuario ? ` · ${c.usuario}` : ''}`}
            </Text>
          ))}
        </View>
      ) : null}

      {al.motivoError && al.motivoError !== mensaje?.texto ? (
        <View style={styles.barraError}>
          <MaterialIcons name="error-outline" size={16} color={colors.danger} />
          <Text style={styles.errorText}>{al.motivoError}</Text>
        </View>
      ) : null}

      <ComprobacionAlbaran
        albaran={al}
        comprobacion={al.comprobacion}
        numero={borrador?.numeroProveedor}
        fechaAlbaran={borrador?.fechaAlbaran}
        editable={puedeEditar && !guardando}
        onNumero={(numeroProveedor) => tocarBorrador((b) => ({ ...b, numeroProveedor }))}
        onFecha={(fechaAlbaran) => tocarBorrador((b) => ({ ...b, fechaAlbaran }))}
        onTerminarCampo={() => void guardarAuto()}
        onAbrirDuplicado={(id) => router.push(rutaAlbaran(id) as never)}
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
          onElegir={elegirCandidato}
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
          <LineasRevision
            lineas={lineasVista}
            pedidoLineas={datos.pedidoVinculado?.lineas ?? []}
            faltas={faltasVista}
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
            onDecision={(clave, decision) => {
              decisionLinea(clave, decision);
              void guardarAuto();
            }}
            onDecisionFalta={(indice, decision) => {
              decisionFalta(indice, decision);
              void guardarAuto();
            }}
            onAceptar={(clave, recordar) => void aceptarLinea(clave, recordar)}
            onAceptarIcono={(clave, recordar) => void aceptarLinea(clave, recordar, { desdeIcono: true })}
            onQuitarAceptacion={(clave) => void quitarAceptacion(clave)}
            onAceptarCuadran={(claves) => void aceptarCuadran(claves)}
            onTerminarCampo={() => void guardarAuto()}
            totalesLeidos={al.totalesLeidos}
          />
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
              <Text style={styles.seccionTitulo}>Ver escaneado</Text>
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
            style={[styles.columnaDatos, tresPartes ? styles.columnaDatosTres : isDesktop ? styles.columnaDatosAncha : styles.flex1]}
            contentContainerStyle={styles.columnaDatosContent}
          >
            {bloques}
          </ScrollView>
        </View>
      )}

      <View style={styles.pie}>
        <Text style={styles.pieText}>Líneas {formatMoneda(sumaLineas(lineasVista))}</Text>
        <Text style={styles.pieText}>Pedido {formatMoneda(datos.pedidoVinculado?.importe)}</Text>
        <Text style={styles.pieText}>Impreso {formatMoneda(al.totalesLeidos?.total ?? al.totalesLeidos?.base)}</Text>
        {avisoGuardado ? (
          <Text style={[styles.pieText, avisoGuardado.tipo === 'error' && styles.errorText]}>{avisoGuardado.texto}</Text>
        ) : null}
        <View style={styles.flex1} />
        {al.estado === 'creado_en_agora' ? (
          <View style={styles.enAgora}>
            <MaterialIcons name="check-circle" size={16} color={colors.success} />
            <Text style={styles.enAgoraText}>
              En Ágora: {enAgora ?? '—'}
              {al.confirmadoEn ? ` · ${formatCreadoEn(al.confirmadoEn)}` : ''}
            </Text>
          </View>
        ) : puedeConfirmar ? (
          <View style={styles.pieAcciones}>
            {puedeCancelarEnvio ? (
              <TouchableOpacity
                disabled={!cancelarHabilitado}
                accessibilityState={{ disabled: !cancelarHabilitado, busy: liberando }}
                accessibilityRole="button"
                accessibilityLabel="Cancelar envío"
                onPress={() => void cancelarEnvio()}
                style={[styles.btnCancelarEnvio, !cancelarHabilitado && !liberando && styles.btnOff]}
              >
                {liberando ? (
                  <ActivityIndicator size="small" color={colors.danger} />
                ) : (
                  <MaterialIcons name="undo" size={16} color={cancelarHabilitado ? colors.danger : colors.textMuted} />
                )}
                <Text style={[styles.btnCancelarEnvioText, !cancelarHabilitado && !liberando && styles.btnCancelarEnvioTextOff]}>
                  Cancelar envío
                </Text>
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity
              disabled={!confirmarHabilitado}
              accessibilityState={{ disabled: !confirmarHabilitado, busy: confirmando }}
              accessibilityRole="button"
              onPress={() => void confirmarEnAgora()}
              style={[styles.btnConfirmar, (confirmarHabilitado || confirmando) && styles.btnConfirmarActivo]}
            >
              <View style={styles.btnConfirmarFila}>
                {confirmando ? <ActivityIndicator size="small" color={colors.surface} /> : null}
                <Text style={[styles.btnConfirmarTitulo, (confirmarHabilitado || confirmando) && styles.btnConfirmarTituloActivo]}>
                  {reintentoAgora ? 'Comprobar envío' : 'Confirmar'}
                </Text>
              </View>
              {motivoNoConfirmable ? <Text style={styles.btnConfirmarTexto}>{motivoNoConfirmable}</Text> : null}
            </TouchableOpacity>
          </View>
        ) : null}
      </View>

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
      <DescartarAlbaranModal
        visible={descarteAbierto}
        titulo="Descartar albarán"
        ocupado={descartando}
        onCerrar={() => {
          if (!descartando) setDescarteAbierto(false);
        }}
        onConfirmar={(motivo, comentario) => void aplicarDescarte(motivo, comentario)}
      />
      <CambiarAlmacenModal
        visible={cambioAbierto}
        excluirId={al?.warehouseId ?? null}
        onCerrar={() => {
          if (!moviendo) setCambioAbierto(false);
        }}
        onElegir={(destino) => void pedirCambioAlmacen(destino)}
      />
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
  historial: { gap: 2 },
  historialTexto: { fontSize: fontSizes[12], fontFamily: fontFamily.regular, color: colors.textSecondary },
  headerDerecha: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  scrollApilado: { padding: SPACING.lg, paddingBottom: SPACING.xl, gap: SPACING.md },
  cuerpoFila: { flex: 1, minHeight: 0, flexDirection: 'row' },
  columnaVisor: { flex: 1, minWidth: 0, padding: SPACING.lg },
  columnaDatos: { borderLeftWidth: 1, borderLeftColor: colors.border, backgroundColor: colors.bg },
  columnaDatosAncha: { flexGrow: 1.15, flexShrink: 1, flexBasis: 560, minWidth: 420, maxWidth: 820 },
  columnaDatosTres: { flex: 2, minWidth: 0 },
  columnaDatosContent: { padding: SPACING.lg, paddingBottom: SPACING.xl },
  pie: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.surface,
  },
  pieText: { fontSize: fontSizes[13], color: colors.textPrimary, fontFamily: fontFamily.medium },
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
  pieAcciones: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: SPACING.sm,
  },
  btnCancelarEnvio: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: MIN_TOUCH,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.danger,
    backgroundColor: colors.surface,
  },
  btnCancelarEnvioText: { fontFamily: fontFamily.semibold, fontSize: fontSizes[13], color: colors.danger },
  btnCancelarEnvioTextOff: { color: colors.textMuted },
  btnConfirmar: {
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: colors.bg,
    gap: 2,
    opacity: 0.85,
    minHeight: MIN_TOUCH,
    justifyContent: 'center',
    maxWidth: 420,
  },
  btnConfirmarActivo: { backgroundColor: colors.accent, borderColor: colors.accent, opacity: 1 },
  btnConfirmarFila: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  btnConfirmarTitulo: { fontFamily: fontFamily.semibold, fontSize: fontSizes[13], color: colors.textMuted },
  btnConfirmarTituloActivo: { color: colors.surface, fontSize: fontSizes[14] },
  btnConfirmarTexto: { fontFamily: fontFamily.regular, fontSize: fontSizes[12], color: colors.textSecondary },
  enAgora: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: MIN_TOUCH },
  enAgoraText: { fontFamily: fontFamily.semibold, fontSize: fontSizes[13], color: colors.success },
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
