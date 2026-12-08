import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { colors, fontFamily, fontSizes, radius, SPACING, statusColors } from '../../constants/theme';
import { MIN_TOUCH } from '../../constants/layout';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { errorMessage } from '../../utils/api';
import { formatFecha } from '../../utils/formatFecha';
import { formatMoneda } from '../../utils/formatMoneda';
import {
  etiquetaOrigenPedido,
  etiquetaStatusPedido,
  leerPedidoCopia,
  textoPedido,
  type LineaAlbaranCruce,
  type MarcaCruce,
  type VistaPedidoCopia,
} from '../../lib/albaranesProveedor';

type Entrada = { serie: string; numero: number };

type Props = {
  albaranId: string;
  entradas: Entrada[];
  indice: number;
  onIndice: (indice: number) => void;
  onCerrar: () => void;
  esActual: boolean;
  puedeElegir: boolean;
  motivoNoElegir: string | null;
  eligiendo: boolean;
  onElegir: () => Promise<boolean>;
};

const IS_WEB = Platform.OS === 'web';

function formatCantidad(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(Number(n))) return '—';
  return Number(n).toLocaleString('es-ES', { maximumFractionDigits: 3 });
}

function fondoMarca(marca: MarcaCruce | null) {
  if (marca === 'ambos') return statusColors.success.bg;
  if (marca === 'uno') return statusColors.warning.bg;
  return 'transparent';
}

export function BotonVerPedido({
  serie,
  numero,
  onPress,
  onRef,
}: {
  serie: string;
  numero: number;
  onPress: () => void;
  onRef?: (nodo: { focus?: () => void } | null) => void;
}) {
  const { isPhone } = useBreakpoint();
  return (
    <TouchableOpacity
      ref={(n) => onRef?.(n as { focus?: () => void } | null)}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Ver pedido ${textoPedido(serie, numero)}`}
      style={[styles.ojo, isPhone && styles.tactil]}
    >
      <MaterialIcons name="visibility" size={20} color={colors.accent} />
    </TouchableOpacity>
  );
}

export function VistaPedidoModal({
  albaranId,
  entradas,
  indice,
  onIndice,
  onCerrar,
  esActual,
  puedeElegir,
  motivoNoElegir,
  eligiendo,
  onElegir,
}: Props) {
  const { isPhone, shouldStackPanels } = useBreakpoint();
  const actual = entradas[indice];
  const serie = actual?.serie ?? '';
  const numero = actual?.numero ?? 0;
  const [datos, setDatos] = useState<VistaPedidoCopia | { encontrado: false } | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const cajaRef = useRef<View>(null);
  const cerrarRef = useRef(onCerrar);
  const pausaTeclado = useRef(false);
  cerrarRef.current = onCerrar;

  useEffect(() => {
    if (!serie) return undefined;
    let vivo = true;
    setCargando(true);
    setError(null);
    setDatos(null);
    leerPedidoCopia(albaranId, serie, numero)
      .then((r) => {
        if (vivo) setDatos(r);
      })
      .catch((e) => {
        if (vivo) setError(errorMessage(e, 'No se pudo leer el pedido'));
      })
      .finally(() => {
        if (vivo) setCargando(false);
      });
    return () => {
      vivo = false;
    };
  }, [albaranId, serie, numero]);

  useEffect(() => {
    if (!IS_WEB) return undefined;
    const root = cajaRef.current as unknown as HTMLElement | null;
    if (!root?.querySelectorAll) return undefined;
    const focables = () => [...root.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')]
      .filter((el) => !el.hasAttribute('disabled') && el.tabIndex !== -1);
    const primero = focables()[0];
    (primero || root).focus?.();
    const onKey = (e: KeyboardEvent) => {
      if (pausaTeclado.current) return;
      if (!root.contains(document.activeElement) && document.activeElement !== root) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        cerrarRef.current();
        return;
      }
      if (e.key !== 'Tab') return;
      const items = focables();
      if (!items.length) return;
      const i = items.indexOf(document.activeElement as HTMLElement);
      const siguiente = e.shiftKey
        ? (i <= 0 ? items.length - 1 : i - 1)
        : (i < 0 || i === items.length - 1 ? 0 : i + 1);
      e.preventDefault();
      items[siguiente]?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [serie, numero, cargando, datos]);

  const elegir = async () => {
    pausaTeclado.current = true;
    try {
      const ok = await onElegir();
      if (ok) onCerrar();
    } finally {
      pausaTeclado.current = false;
    }
  };

  const pedido = datos && datos.encontrado ? datos.pedido : null;
  const marcas = new Map((datos && datos.encontrado ? datos.cruce.pedido : []).map((m) => [m.lineIndex, m.marca]));
  const lineasAlbaran: LineaAlbaranCruce[] = datos && datos.encontrado ? datos.cruce.albaran : [];
  const ref = textoPedido(serie, numero);
  const apilar = isPhone || shouldStackPanels;
  const pantalla = isPhone;

  const cuerpo = () => {
    if (cargando) {
      return (
        <View style={styles.vacio}>
          <ActivityIndicator size="large" color={colors.accent} />
          <Text style={styles.muted}>Leyendo la copia del pedido…</Text>
        </View>
      );
    }
    if (error) {
      return (
        <View style={styles.vacio}>
          <MaterialIcons name="error-outline" size={28} color={colors.danger} />
          <Text style={styles.errorText}>{error}</Text>
        </View>
      );
    }
    if (!pedido) {
      return (
        <View style={styles.vacio}>
          <MaterialIcons name="inventory-2" size={28} color={colors.textMuted} />
          <Text style={styles.vacioText}>Este pedido no está en la copia de IGP.</Text>
        </View>
      );
    }
    return (
      <View style={[styles.columnas, apilar && styles.columnasApiladas]}>
        <View style={styles.columna}>
          <Text style={styles.subtitulo}>Pedido</Text>
          {pedido.lineas.length === 0 ? <Text style={styles.muted}>El pedido no tiene líneas en la copia.</Text> : null}
          {pedido.lineas.map((l) => {
            const marca = marcas.get(l.lineIndex) ?? null;
            const importe = l.price == null ? null : l.orderedQuantity * l.price;
            return (
              <View key={l.lineIndex} style={[styles.linea, { backgroundColor: fondoMarca(marca) }]}>
                <Text style={styles.lineaTitulo}>{l.productName || 'Sin producto'}</Text>
                <Text style={styles.lineaDetalle}>
                  {[
                    l.purchaseUnitName,
                    `pedida ${formatCantidad(l.orderedQuantity)}`,
                    `pend. ${formatCantidad(l.pendienteQuantity)}`,
                  ].filter(Boolean).join(' · ')}
                </Text>
                <Text style={styles.lineaDetalle}>
                  {`${formatMoneda(l.price)} · ${formatMoneda(importe)}`}
                </Text>
              </View>
            );
          })}
        </View>
        <View style={styles.columna}>
          <Text style={styles.subtitulo}>Albarán leído</Text>
          {lineasAlbaran.length === 0 ? <Text style={styles.muted}>El albarán no tiene líneas leídas.</Text> : null}
          {lineasAlbaran.map((l) => (
            <View key={l.indice} style={[styles.linea, { backgroundColor: fondoMarca(l.marca) }]}>
              <Text style={styles.lineaTitulo}>{l.descripcion}</Text>
              <Text style={styles.lineaDetalle}>
                {[
                  [formatCantidad(l.cantidad), l.unidad].filter(Boolean).join(' '),
                  formatMoneda(l.precio),
                  formatMoneda(l.importe),
                ].filter((p) => p && p !== '—').join(' · ')}
              </Text>
              {l.marca ? null : <Text style={styles.noEsta}>No está en este pedido</Text>}
            </View>
          ))}
        </View>
      </View>
    );
  };

  return (
    <Modal
      visible
      transparent={!pantalla}
      animationType={pantalla ? 'slide' : 'fade'}
      onRequestClose={() => {
        if (!pausaTeclado.current) onCerrar();
      }}
    >
      <View style={pantalla ? styles.pantalla : styles.overlay}>
        {pantalla ? null : (
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={onCerrar}
            accessibilityRole="button"
            accessibilityLabel="Cerrar"
          />
        )}
        <View
          ref={cajaRef}
          style={pantalla ? styles.pantalla : styles.caja}
          accessibilityViewIsModal
          accessibilityLabel={`Pedido ${ref}`}
          // @ts-expect-error tabIndex solo existe en web y atrapa el foco al entrar
          tabIndex={-1}
        >
          <View style={styles.cab}>
            <TouchableOpacity
              onPress={() => onIndice(indice - 1)}
              disabled={indice <= 0}
              accessibilityRole="button"
              accessibilityLabel="Pedido anterior"
              style={[styles.flecha, isPhone && styles.tactil, indice <= 0 && styles.off]}
            >
              <MaterialIcons name="chevron-left" size={26} color={colors.textPrimary} />
            </TouchableOpacity>
            <Text style={styles.titulo} numberOfLines={1}>{ref}</Text>
            {pedido?.status ? (
              <View style={[styles.chip, pedido.status === 'Draft' && { backgroundColor: statusColors.warning.bg }]}>
                <Text style={[styles.chipText, pedido.status === 'Draft' && { color: statusColors.warning.text }]}>
                  {etiquetaStatusPedido(pedido.status)}
                </Text>
              </View>
            ) : null}
            <View style={styles.flex1} />
            <TouchableOpacity
              onPress={() => onIndice(indice + 1)}
              disabled={indice >= entradas.length - 1}
              accessibilityRole="button"
              accessibilityLabel="Pedido siguiente"
              style={[styles.flecha, isPhone && styles.tactil, indice >= entradas.length - 1 && styles.off]}
            >
              <MaterialIcons name="chevron-right" size={26} color={colors.textPrimary} />
            </TouchableOpacity>
            <TouchableOpacity
              onPress={onCerrar}
              accessibilityRole="button"
              accessibilityLabel="Cerrar"
              style={[styles.flecha, isPhone && styles.tactil]}
            >
              <MaterialIcons name="close" size={22} color={colors.textPrimary} />
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent}>
            {pedido ? (
              <Text style={styles.meta}>
                {[
                  pedido.warehouseName || 'Sin almacén',
                  pedido.fecha ? formatFecha(pedido.fecha) : 'Sin fecha',
                  etiquetaOrigenPedido(pedido.origen) || 'Sin origen',
                  formatMoneda(pedido.importe),
                  pedido.notas || 'Sin notas',
                ].join(' · ')}
              </Text>
            ) : null}
            {cuerpo()}
            {pedido ? (
              <View style={styles.leyenda}>
                <View style={[styles.muestra, { backgroundColor: statusColors.success.bg }]} />
                <Text style={styles.leyendaText}>Producto y precio</Text>
                <View style={[styles.muestra, { backgroundColor: statusColors.warning.bg }]} />
                <Text style={styles.leyendaText}>Solo producto o solo precio</Text>
              </View>
            ) : null}
          </ScrollView>

          <View style={[styles.pie, isPhone && styles.pieApilado]}>
            {motivoNoElegir && !esActual ? <Text style={styles.motivo}>{motivoNoElegir}</Text> : null}
            <View style={styles.pieBotones}>
              <TouchableOpacity
                onPress={onCerrar}
                accessibilityRole="button"
                style={[styles.btnSecundario, isPhone && styles.tactil]}
              >
                <Text style={styles.btnSecundarioText}>Cerrar</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => void elegir()}
                disabled={!puedeElegir || eligiendo}
                accessibilityRole="button"
                accessibilityState={{ disabled: !puedeElegir || eligiendo }}
                style={[styles.btnPrimario, isPhone && styles.tactil, (!puedeElegir || eligiendo) && styles.off]}
              >
                {eligiendo ? <ActivityIndicator size="small" color={colors.surface} /> : null}
                <Text style={styles.btnPrimarioText}>{esActual ? 'Ya vinculado' : 'Elegir este pedido'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: colors.overlay,
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING.lg,
  },
  caja: {
    width: '100%',
    maxWidth: 960,
    maxHeight: '85%',
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    overflow: 'hidden',
    zIndex: 1,
    ...(Platform.OS === 'web' ? ({ boxShadow: '0 16px 40px rgba(15,23,42,0.18)' } as object) : { elevation: 16 }),
  },
  pantalla: { flex: 1, backgroundColor: colors.surface },
  cab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  titulo: { flexShrink: 1, fontSize: fontSizes[16], fontFamily: fontFamily.semibold, color: colors.textStrong },
  flex1: { flex: 1 },
  flecha: { alignItems: 'center', justifyContent: 'center', minWidth: 36, minHeight: 36 },
  chip: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.sm, backgroundColor: statusColors.neutral.bg },
  chipText: { fontSize: fontSizes[12], fontFamily: fontFamily.semibold, color: statusColors.neutral.text },
  scroll: { flexGrow: 0, flexShrink: 1 },
  scrollContent: { padding: SPACING.lg, gap: SPACING.md },
  meta: { fontSize: fontSizes[13], fontFamily: fontFamily.regular, color: colors.textPrimary, lineHeight: 20 },
  columnas: { flexDirection: 'row', alignItems: 'flex-start', gap: SPACING.md },
  columnasApiladas: { flexDirection: 'column' },
  columna: { flex: 1, minWidth: 0, gap: SPACING.xs, alignSelf: 'stretch' },
  subtitulo: {
    fontFamily: fontFamily.semibold,
    fontSize: 11,
    color: colors.textSecondary,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  linea: { borderRadius: radius.sm, paddingVertical: 8, paddingHorizontal: 10, gap: 2 },
  lineaTitulo: { fontSize: fontSizes[14], fontFamily: fontFamily.semibold, color: colors.textStrong },
  lineaDetalle: { fontSize: fontSizes[12], fontFamily: fontFamily.regular, color: colors.textPrimary },
  noEsta: { fontSize: fontSizes[12], fontFamily: fontFamily.semibold, color: colors.textMuted },
  leyenda: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: SPACING.xs },
  muestra: { width: 14, height: 14, borderRadius: 3 },
  leyendaText: { fontSize: fontSizes[12], color: colors.textMuted, marginRight: SPACING.sm },
  vacio: { alignItems: 'center', justifyContent: 'center', paddingVertical: 36, gap: SPACING.sm },
  vacioText: { fontSize: fontSizes[14], color: colors.textPrimary, textAlign: 'center' },
  muted: { fontSize: fontSizes[13], color: colors.textMuted, textAlign: 'center' },
  errorText: { fontSize: fontSizes[13], color: colors.danger, textAlign: 'center' },
  pie: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
    gap: SPACING.sm,
  },
  pieApilado: { paddingBottom: SPACING.lg },
  pieBotones: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: SPACING.sm },
  motivo: { fontSize: fontSizes[12], color: statusColors.warning.text },
  btnPrimario: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.accent,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
  },
  btnPrimarioText: { color: colors.surface, fontFamily: fontFamily.semibold, fontSize: fontSizes[13] },
  btnSecundario: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
  },
  btnSecundarioText: { color: colors.textPrimary, fontFamily: fontFamily.semibold, fontSize: fontSizes[13] },
  tactil: { minHeight: MIN_TOUCH, minWidth: MIN_TOUCH },
  off: { opacity: 0.45 },
  ojo: {
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 36,
    minHeight: 36,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
});
