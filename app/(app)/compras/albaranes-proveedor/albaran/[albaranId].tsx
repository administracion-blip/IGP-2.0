import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { useAuth } from '../../../../contexts/AuthContext';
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
import { colors, fontFamily, fontSizes, radius, statusColors, typography } from '../../../../constants/theme';
import { MIN_TOUCH, SPACING } from '../../../../constants/layout';
import {
  ESTADOS_PROVEEDOR,
  ESTADOS_VINCULO,
  ErrorApiAlbaranes,
  albaranEnCurso,
  cargarAlbaran,
  guardarVinculo,
  mismoPedido,
  recalcularVinculo,
  rutaAlbaran,
  rutaLote,
  textoClavePedido,
  textoPedido,
  textosAvisos,
  type AlbaranResumen,
  type Candidato,
  type CuerpoVinculo,
  type LineaLeida,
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

function formatNumero(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(Number(n))) return '—';
  return Number(n).toLocaleString('es-ES', { maximumFractionDigits: 3 });
}

export default function AlbaranProveedorScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ albaranId: string }>();
  const albaranId = String(params.albaranId ?? '');
  const { hasPermiso } = useAuth();
  const puedeVer = hasPermiso('albaranes.ver');
  const puedeSubir = hasPermiso('albaranes.subir');
  const { isPhone, isDesktop, shouldStackPanels } = useBreakpoint();
  const { confirmar, ConfirmarView } = useConfirmar();

  const [datos, setDatos] = useState<RespuestaAlbaran | null>(null);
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

  const aplicar = useCallback((r: RespuestaAlbaran) => {
    setDatos(r);
    cargadoEnRef.current = Date.now();
  }, []);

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
        const r = await cargarAlbaran(albaranId);
        if (seq === seqRef.current) aplicar(r);
        return r;
      } catch (e) {
        if (!silencioso && seq === seqRef.current) setError(errorMessage(e, 'No se pudo cargar el albarán'));
        return null;
      } finally {
        enVueloRef.current -= 1;
        if (!silencioso && seq === seqRef.current) setCargando(false);
      }
    },
    [albaranId, aplicar],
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
      aplicar(r);
      setMensaje(aviso ? { tipo: 'aviso', texto: aviso } : { tipo: 'ok', texto: textoOk });
      return null;
    } catch (e) {
      const texto = errorMessage(e, 'No se pudo guardar el pedido del albarán');
      if (e instanceof ErrorApiAlbaranes && e.status === 409) await cargar(true);
      setMensaje({ tipo: 'error', texto });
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
        titulo="Líneas"
        ayuda={
          al.lineasPrecargadas
            ? `Las marcadas «Del pedido» se han cargado desde ${textoClavePedido(al.lineasPrecargadas)}.`
            : al.iaUsada
              ? 'Leídas con IA a partir de las imágenes.'
              : 'Sin lectura con IA: las líneas se cargan desde el pedido al vincularlo.'
        }
      >
        <LineasAlbaran lineas={datos.lineas} />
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
            style={[styles.columnaDatos, isDesktop ? styles.columnaDatosFija : styles.flex1]}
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

/** Solo lectura: el checkpoint E hará estas líneas editables. */
function LineasAlbaran({ lineas }: { lineas: LineaLeida[] }) {
  if (lineas.length === 0) return <Text style={styles.vacioText}>Sin líneas.</Text>;
  return (
    <View style={styles.lineas}>
      <View style={styles.lineaCab}>
        <Text style={[styles.lineaTh, styles.colDesc]}>Descripción</Text>
        <Text style={[styles.lineaTh, styles.colNum]}>Cant.</Text>
        <Text style={[styles.lineaTh, styles.colNum]}>Precio</Text>
        <Text style={[styles.lineaTh, styles.colNum]}>Importe</Text>
      </View>
      {lineas.map((l) => {
        const cantidad = l.precargada ? l.cantidad : l.cantidadLeida;
        const precio = l.precargada ? l.precio : l.precioLeido;
        const importe = l.precargada ? l.cantidad * l.precio : l.importeLeido;
        const descripcion = l.descripcionLeida || l.productName || '—';
        const sub = [l.productName && l.productName !== descripcion ? l.productName : null, l.purchaseUnitName]
          .filter(Boolean)
          .join(' · ');
        return (
          <View key={l.indice} style={[styles.linea, l.precargada && styles.lineaPrecargada]}>
            <View style={styles.colDesc}>
              <View style={styles.lineaDescFila}>
                {l.precargada ? (
                  <View style={styles.chipPedido}>
                    <Text style={styles.chipPedidoText}>Del pedido</Text>
                  </View>
                ) : null}
                <Text style={[styles.lineaTd, styles.flexShrink]} numberOfLines={2}>
                  {descripcion}
                </Text>
              </View>
              {sub ? <Text style={styles.lineaSub}>{sub}</Text> : null}
            </View>
            <Text style={[styles.lineaTd, styles.colNum]}>{formatNumero(cantidad)}</Text>
            <Text style={[styles.lineaTd, styles.colNum]}>{formatMoneda(precio)}</Text>
            <Text style={[styles.lineaTd, styles.colNum]}>{formatMoneda(importe)}</Text>
          </View>
        );
      })}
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
  columnaDatosFija: { width: 540, flexGrow: 0, flexShrink: 0 },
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
  lineas: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, overflow: 'hidden' },
  lineaCab: { flexDirection: 'row', backgroundColor: colors.bg, paddingVertical: 6, paddingHorizontal: SPACING.sm },
  linea: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
    paddingHorizontal: SPACING.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  lineaPrecargada: { backgroundColor: colors.accentMuted },
  lineaDescFila: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  lineaTh: { fontSize: fontSizes[12], color: colors.textMuted },
  lineaTd: { fontSize: fontSizes[12], color: colors.textPrimary },
  lineaSub: { fontSize: fontSizes[12], color: colors.textMuted },
  colDesc: { flex: 1, paddingRight: SPACING.xs },
  colNum: { width: 70, textAlign: 'right', fontVariant: ['tabular-nums'] },
  chipPedido: { paddingHorizontal: 6, paddingVertical: 1, borderRadius: radius.sm, backgroundColor: statusColors.info.bg },
  chipPedidoText: { fontSize: fontSizes[12], fontFamily: fontFamily.semibold, color: statusColors.info.text },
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
