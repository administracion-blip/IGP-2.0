import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { InputFecha } from '../InputFecha';
import { estiloCampoFechaCompacto } from '../RangoFechas';
import { AyudaDesplegable } from '../ui/AyudaDesplegable';
import { useConfirmar } from '../../hooks/useConfirmar';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { colors, fontFamily, fontSizes, radius, SPACING, statusColors } from '../../constants/theme';
import { MIN_TOUCH } from '../../constants/layout';
import { errorMessage } from '../../utils/api';
import { formatFecha } from '../../utils/formatFecha';
import { formatMoneda } from '../../utils/formatMoneda';
import {
  buscarPedidosAgora,
  etiquetaStatusPedido,
  mismoPedido,
  textoPedido,
  type PedidoBusqueda,
  type PedidoRef,
  type RespuestaBusquedaAgora,
} from '../../lib/albaranesProveedor';
import { BotonVerPedido, VistaPedidoModal } from './VistaPedidoModal';

export type ConfirmacionVinculo = { titulo: string; mensaje: string; confirmarLabel: string };

type Props = {
  albaranId: string;
  supplierId: string | null;
  proveedorNombre: string | null;
  diaInicial: string;
  pedidoActual: PedidoRef | null;
  /** Confirmación previa a vincular, o `null` si no hace falta. */
  confirmacion: (p: PedidoBusqueda) => ConfirmacionVinculo | null;
  /** Vincula el pedido; devuelve el mensaje de error o `null` si ha ido bien. */
  onVincular: (p: PedidoBusqueda, dia: string) => Promise<string | null>;
  onCerrar: () => void;
};

const ISO_DIA = /^\d{4}-\d{2}-\d{2}$/;

export function BuscarPedidoAgoraModal({
  albaranId,
  supplierId,
  proveedorNombre,
  diaInicial,
  pedidoActual,
  confirmacion,
  onVincular,
  onCerrar,
}: Props) {
  const { isPhone, shouldStackPanels } = useBreakpoint();
  const { confirmar, ConfirmarView } = useConfirmar();
  const [dia, setDia] = useState(diaInicial);
  const [todos, setTodos] = useState(!supplierId);
  const [resultado, setResultado] = useState<RespuestaBusquedaAgora | null>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [vinculando, setVinculando] = useState<string | null>(null);
  const [vista, setVista] = useState<number | null>(null);
  const ojos = useRef(new Map<string, { focus?: () => void } | null>());
  /** Filtros de la última consulta mostrada. */
  const [consultado, setConsultado] = useState<{ dia: string; todos: boolean } | null>(null);
  const seqRef = useRef(0);

  const buscar = useCallback(async () => {
    if (!ISO_DIA.test(dia)) {
      setError('Indica una fecha válida (dd/mm/aaaa)');
      return;
    }
    const seq = ++seqRef.current;
    const consulta = { dia, todos: todos || !supplierId };
    setCargando(true);
    setError(null);
    setResultado(null);
    setVista(null);
    try {
      const r = await buscarPedidosAgora(albaranId, consulta.dia, consulta.todos);
      if (seq === seqRef.current) {
        setResultado(r);
        setConsultado(consulta);
      }
    } catch (e) {
      // 429 y 502 traen un mensaje del backend pensado para el usuario.
      if (seq === seqRef.current) setError(errorMessage(e, 'No se pudo consultar Ágora'));
    } finally {
      if (seq === seqRef.current) setCargando(false);
    }
  }, [albaranId, dia, todos, supplierId]);

  // Cada consulta no cacheada gasta del límite de búsquedas en Ágora: solo al
  // abrir y con «Buscar», no al cambiar la fecha o el interruptor.
  const buscarRef = useRef(buscar);
  buscarRef.current = buscar;
  useEffect(() => {
    void buscarRef.current();
  }, []);

  const filtrosCambiados =
    consultado != null && (consultado.dia !== dia || consultado.todos !== (todos || !supplierId));

  useEffect(
    () => () => {
      seqRef.current += 1;
    },
    [],
  );

  const vincular = async (p: PedidoBusqueda): Promise<boolean> => {
    const c = confirmacion(p);
    if (c) {
      const ok = await confirmar(c.titulo, c.mensaje, { confirmarLabel: c.confirmarLabel });
      if (!ok) return false;
    }
    const clave = `${p.serie}#${p.numero}`;
    setVinculando(clave);
    setError(null);
    try {
      const fallo = await onVincular(p, resultado?.dia ?? dia);
      if (fallo) {
        setError(fallo);
        return false;
      }
      return true;
    } finally {
      setVinculando(null);
    }
  };

  const motivoNoVinculable = (p: PedidoBusqueda): string | null => {
    if (!supplierId) return 'Elige antes el proveedor del albarán.';
    if (p.supplierId !== supplierId) return 'De otro proveedor: cambia antes el proveedor del albarán.';
    return null;
  };

  const renderPedido = (p: PedidoBusqueda, i: number) => {
    const clave = `${p.serie}#${p.numero}`;
    const esActual = mismoPedido(p, pedidoActual);
    const motivo = motivoNoVinculable(p);
    const ocupado = vinculando != null;
    return (
      <View key={clave} style={[styles.fila, esActual && styles.filaActual]}>
        <View style={styles.filaCuerpo}>
          <View style={styles.filaCab}>
            <Text style={styles.ref}>{textoPedido(p.serie, p.numero)}</Text>
            {p.fecha ? <Text style={styles.muted}>{formatFecha(p.fecha)}</Text> : null}
            {p.status ? (
              <View style={[styles.chip, p.status === 'Draft' && { backgroundColor: statusColors.warning.bg }]}>
                <Text style={[styles.chipText, p.status === 'Draft' && { color: statusColors.warning.text }]}>
                  {etiquetaStatusPedido(p.status)}
                </Text>
              </View>
            ) : null}
            {p.enCopia ? (
              <View style={styles.chip}>
                <Text style={styles.chipText}>En IGP</Text>
              </View>
            ) : null}
          </View>
          <Text style={styles.muted} numberOfLines={2}>
            {[
              p.supplierName || 'Proveedor sin nombre',
              `${p.numLineas} ${p.numLineas === 1 ? 'línea' : 'líneas'}`,
              formatMoneda(p.importe),
              p.pendiente ? 'Pendiente de servir' : 'Servido',
            ].join(' · ')}
          </Text>
          {motivo && !esActual ? <Text style={styles.motivo}>{motivo}</Text> : null}
        </View>
        <BotonVerPedido
          serie={p.serie}
          numero={p.numero}
          onPress={() => setVista(i)}
          onRef={(nodo) => ojos.current.set(clave, nodo)}
        />
        {esActual ? (
          <View style={[styles.chip, { backgroundColor: statusColors.info.bg }]}>
            <Text style={[styles.chipText, { color: statusColors.info.text }]}>Vinculado</Text>
          </View>
        ) : (
          <TouchableOpacity
            style={[styles.btnPrimario, isPhone && styles.btnTactil, (motivo != null || ocupado) && styles.deshabilitado]}
            disabled={motivo != null || ocupado}
            onPress={() => void vincular(p)}
          >
            {vinculando === clave ? <ActivityIndicator size="small" color={colors.surface} /> : null}
            <Text style={styles.btnPrimarioText}>Vincular</Text>
          </TouchableOpacity>
        )}
      </View>
    );
  };

  const cuerpo = () => {
    if (cargando) {
      return (
        <View style={styles.vacio}>
          <ActivityIndicator size="large" color={colors.accent} />
          <Text style={styles.vacioText}>Consultando Ágora… puede tardar un par de minutos.</Text>
        </View>
      );
    }
    if (!resultado) return null;
    if (resultado.pedidos.length === 0) {
      return (
        <View style={styles.vacio}>
          <MaterialIcons name="inbox" size={32} color={colors.borderStrong} />
          <Text style={styles.vacioText}>
            {resultado.filtradoPorProveedor
              ? 'Ágora no tiene pedidos de este proveedor ese día. Prueba con otra fecha o con todos los proveedores.'
              : 'Ágora no tiene pedidos ese día para este almacén.'}
          </Text>
        </View>
      );
    }
    return <View style={styles.lista}>{resultado.pedidos.map(renderPedido)}</View>;
  };

  return (
    <>
    <Modal
      visible
      transparent={!shouldStackPanels}
      animationType={shouldStackPanels ? 'slide' : 'fade'}
      onRequestClose={() => {
        if (vista == null) onCerrar();
      }}
    >
      <View style={shouldStackPanels ? styles.pantalla : styles.overlay}>
        <View style={shouldStackPanels ? styles.pantalla : styles.caja}>
          <View style={styles.cab}>
            <Text style={styles.titulo} numberOfLines={1}>
              Buscar pedido en Ágora
            </Text>
            <AyudaDesplegable
              tipo="info"
              textos={[
                'Consulta en directo los pedidos de Ágora del día elegido, siempre en el almacén del albarán.',
                'Cambia el día o el interruptor y pulsa «Buscar»: hay un límite de consultas cada pocos minutos.',
                'El pedido que vincules se guarda en la copia de pedidos de IGP.',
              ]}
            />
            <View style={styles.flex1} />
            <TouchableOpacity onPress={onCerrar} style={[styles.btnCerrar, isPhone && styles.btnTactil]} accessibilityLabel="Cerrar">
              <MaterialIcons name="close" size={22} color={colors.textPrimary} />
            </TouchableOpacity>
          </View>

          <View style={[styles.toolbar, shouldStackPanels && styles.toolbarApilada]}>
            <View style={styles.campoFecha}>
              <Text style={styles.label}>Día del pedido</Text>
              <InputFecha compact valueIso={dia} onChangeIso={setDia} style={estiloCampoFechaCompacto} />
            </View>
            <View style={styles.interruptor}>
              <Switch
                value={todos || !supplierId}
                onValueChange={setTodos}
                disabled={!supplierId || cargando}
                trackColor={{ false: colors.border, true: colors.accent }}
                thumbColor={colors.surface}
              />
              <View style={styles.flexShrink}>
                <Text style={styles.interruptorText}>Todos los proveedores</Text>
                <Text style={styles.muted} numberOfLines={1}>
                  {supplierId ? `Si no, solo ${proveedorNombre || 'el proveedor del albarán'}` : 'El albarán no tiene proveedor'}
                </Text>
              </View>
            </View>
            <TouchableOpacity
              style={[styles.btnSecundario, isPhone && styles.btnTactil, cargando && styles.deshabilitado]}
              onPress={() => void buscar()}
              disabled={cargando}
            >
              <MaterialIcons name="refresh" size={16} color={colors.accent} />
              <Text style={styles.btnSecundarioText}>Buscar</Text>
            </TouchableOpacity>
          </View>

          {filtrosCambiados && !cargando ? (
            <View style={styles.barraAviso}>
              <MaterialIcons name="info-outline" size={16} color={statusColors.info.text} />
              <Text style={styles.avisoText}>
                La lista es del {formatFecha(resultado?.dia ?? consultado?.dia)}
                {consultado?.todos ? ' (todos los proveedores)' : ''}. Pulsa «Buscar» para aplicar los cambios.
              </Text>
            </View>
          ) : null}

          {error ? (
            <View style={styles.barraError}>
              <MaterialIcons name="error-outline" size={16} color={colors.danger} />
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}

          <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent}>
            {cuerpo()}
          </ScrollView>
        </View>
      </View>
    </Modal>
    {vista != null && resultado?.pedidos[vista] ? (
      <VistaPedidoModal
        albaranId={albaranId}
        entradas={resultado.pedidos}
        indice={vista}
        onIndice={setVista}
        onCerrar={() => {
          const p = resultado.pedidos[vista];
          setVista(null);
          const nodo = p ? ojos.current.get(`${p.serie}#${p.numero}`) : null;
          requestAnimationFrame(() => nodo?.focus?.());
        }}
        esActual={mismoPedido(resultado.pedidos[vista], pedidoActual)}
        puedeElegir={motivoNoVinculable(resultado.pedidos[vista]) == null && !mismoPedido(resultado.pedidos[vista], pedidoActual) && vinculando == null}
        motivoNoElegir={motivoNoVinculable(resultado.pedidos[vista])}
        eligiendo={vinculando === `${resultado.pedidos[vista].serie}#${resultado.pedidos[vista].numero}`}
        onElegir={() => vincular(resultado.pedidos[vista])}
      />
    ) : null}
    {ConfirmarView}
    </>
  );
}

const styles = StyleSheet.create({
  flex1: { flex: 1 },
  flexShrink: { flexShrink: 1 },
  overlay: {
    flex: 1,
    backgroundColor: colors.overlay,
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING.lg,
  },
  caja: {
    width: '100%',
    maxWidth: 720,
    maxHeight: '88%',
    flexShrink: 1,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    overflow: 'hidden',
    ...(Platform.OS === 'web' ? ({ boxShadow: '0 16px 40px rgba(15,23,42,0.18)' } as object) : { elevation: 16 }),
  },
  pantalla: { flex: 1, backgroundColor: colors.surface },
  cab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  titulo: { flexShrink: 1, fontSize: fontSizes[16], fontFamily: fontFamily.semibold, color: colors.textStrong },
  btnCerrar: { alignItems: 'center', justifyContent: 'center', minWidth: 36, minHeight: 36 },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    flexWrap: 'wrap',
    gap: SPACING.md,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
  },
  toolbarApilada: { flexDirection: 'column', alignItems: 'stretch' },
  campoFecha: { width: 160, gap: 4 },
  label: {
    fontFamily: fontFamily.semibold,
    fontSize: 11,
    color: colors.textSecondary,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  interruptor: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, flexShrink: 1 },
  interruptorText: { fontSize: fontSizes[13], fontFamily: fontFamily.semibold, color: colors.textStrong },
  scroll: { flexGrow: 0, flexShrink: 1 },
  scrollContent: { paddingHorizontal: SPACING.lg, paddingBottom: SPACING.lg },
  lista: { gap: SPACING.xs },
  fila: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    padding: SPACING.sm,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  filaActual: { borderColor: colors.accent, backgroundColor: colors.accentMuted },
  filaCuerpo: { flex: 1, minWidth: 0, gap: 2 },
  filaCab: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: SPACING.xs },
  ref: { fontSize: fontSizes[14], fontFamily: fontFamily.semibold, color: colors.textStrong },
  muted: { fontSize: fontSizes[12], fontFamily: fontFamily.regular, color: colors.textMuted },
  motivo: { fontSize: fontSizes[12], fontFamily: fontFamily.regular, color: statusColors.warning.text },
  chip: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.sm, backgroundColor: statusColors.neutral.bg },
  chipText: { fontSize: fontSizes[12], fontFamily: fontFamily.semibold, color: statusColors.neutral.text },
  vacio: { alignItems: 'center', justifyContent: 'center', paddingVertical: 40, gap: SPACING.sm },
  vacioText: { fontSize: fontSizes[13], color: colors.textMuted, textAlign: 'center', maxWidth: 420 },
  barraError: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginHorizontal: SPACING.lg,
    marginBottom: SPACING.sm,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: radius.sm,
    backgroundColor: statusColors.danger.bg,
  },
  errorText: { flex: 1, fontSize: fontSizes[13], color: colors.danger },
  barraAviso: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginHorizontal: SPACING.lg,
    marginBottom: SPACING.sm,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: radius.sm,
    backgroundColor: statusColors.info.bg,
  },
  avisoText: { flex: 1, fontSize: fontSizes[13], color: statusColors.info.text },
  btnPrimario: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.accent,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  btnPrimarioText: { color: colors.surface, fontFamily: fontFamily.semibold, fontSize: fontSizes[13] },
  btnSecundario: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.accent,
    backgroundColor: colors.surface,
  },
  btnSecundarioText: { color: colors.accent, fontFamily: fontFamily.semibold, fontSize: fontSizes[13] },
  btnTactil: { minHeight: MIN_TOUCH, minWidth: MIN_TOUCH },
  deshabilitado: { opacity: 0.5 },
});
