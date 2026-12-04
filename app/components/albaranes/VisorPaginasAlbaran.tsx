import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Image, Modal, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { colors, fontFamily, fontSizes, radius, SPACING } from '../../constants/theme';
import { MIN_TOUCH } from '../../constants/layout';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { clavePagina, type PaginaVista } from '../../lib/albaranesProveedor';

type Props = {
  paginas: PaginaVista[];
  /** Ocupa el alto del contenedor (columna lateral) en lugar de un alto fijo. */
  llenar?: boolean;
  cargando?: boolean;
  /** Se llama al fallar una URL firmada, para recargar los datos. */
  onImagenFallida: (url: string) => void;
  /** Se llama antes de abrir la pantalla completa (p. ej. para renovar URL caducadas). */
  onAbrirGrande?: () => void;
};

const ANCHO_MINI = 64;
const ALTO_VISOR = 420;

/** Páginas de un albarán: imagen grande con flechas y tira de miniaturas. */
export function VisorPaginasAlbaran({ paginas, llenar, cargando, onImagenFallida, onAbrirGrande }: Props) {
  const { isPhone } = useBreakpoint();
  const [actual, setActual] = useState(0);
  const [grande, setGrande] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const arrastre = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);

  useEffect(() => {
    setActual((i) => (i < paginas.length ? i : 0));
  }, [paginas.length]);

  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, [actual]);

  useEffect(() => {
    if (zoom <= 1) setPan({ x: 0, y: 0 });
  }, [zoom]);

  const variosArchivos = useMemo(() => new Set(paginas.map((p) => p.archivo)).size > 1, [paginas]);
  const etiqueta = (p: PaginaVista) => (variosArchivos ? `Arch. ${p.archivo + 1} · pág. ${p.pagina}` : `Pág. ${p.pagina}`);

  const pagina = paginas[actual];

  if (paginas.length === 0) {
    return (
      <View style={[styles.vacio, !llenar && { height: ALTO_VISOR }]}>
        {cargando ? (
          <ActivityIndicator size="small" color={colors.accent} />
        ) : (
          <Text style={styles.vacioText}>Sin páginas.</Text>
        )}
      </View>
    );
  }

  const fallo = (url: string | null) => {
    if (url) onImagenFallida(url);
  };

  const flechas = (oscuro: boolean, i: number, set: (n: number) => void) => {
    const color = oscuro ? colors.surface : colors.textPrimary;
    return {
      prev: (
        <TouchableOpacity
          style={[styles.flecha, isPhone && styles.btnTactil, i <= 0 && styles.deshabilitado]}
          disabled={i <= 0}
          onPress={() => set(i - 1)}
          accessibilityLabel="Página anterior"
        >
          <MaterialIcons name="chevron-left" size={28} color={color} />
        </TouchableOpacity>
      ),
      next: (
        <TouchableOpacity
          style={[styles.flecha, isPhone && styles.btnTactil, i >= paginas.length - 1 && styles.deshabilitado]}
          disabled={i >= paginas.length - 1}
          onPress={() => set(i + 1)}
          accessibilityLabel="Página siguiente"
        >
          <MaterialIcons name="chevron-right" size={28} color={color} />
        </TouchableOpacity>
      ),
    };
  };

  const nav = flechas(false, actual, setActual);
  const navGrande = flechas(true, actual, setActual);

  return (
    <View style={[styles.wrap, llenar && styles.llenar]}>
      <View style={[styles.marco, llenar ? styles.llenar : { height: ALTO_VISOR }]}>
        {nav.prev}
        <View
          style={[styles.imagenWrap, zoom > 1 && styles.imagenArrastre]}
          accessibilityLabel="Mover la página"
          onStartShouldSetResponder={() => zoom > 1}
          onMoveShouldSetResponder={() => zoom > 1}
          onResponderGrant={(e) => {
            arrastre.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY, ox: pan.x, oy: pan.y };
          }}
          onResponderMove={(e) => {
            const a = arrastre.current;
            if (!a) return;
            setPan({ x: a.ox + e.nativeEvent.pageX - a.x, y: a.oy + e.nativeEvent.pageY - a.y });
          }}
          onResponderRelease={() => {
            arrastre.current = null;
          }}
          {...(Platform.OS === 'web'
            ? {
                onWheel: (e: { preventDefault?: () => void; deltaY?: number }) => {
                  e.preventDefault?.();
                  const delta = Number(e.deltaY) || 0;
                  setZoom((z) => Math.min(3, Math.max(1, Math.round((z + (delta < 0 ? 0.25 : -0.25)) * 4) / 4)));
                },
              }
            : null)}
        >
          {pagina?.imagenUrl ? (
            <Image
              source={{ uri: pagina.imagenUrl }}
              style={[
                styles.imagen,
                {
                  transform: [
                    { translateX: zoom > 1 ? pan.x / zoom : 0 },
                    { translateY: zoom > 1 ? pan.y / zoom : 0 },
                    { scale: zoom },
                  ],
                },
              ]}
              resizeMode="contain"
              onError={() => fallo(pagina.imagenUrl)}
            />
          ) : (
            <View style={styles.vacio}>
              <MaterialIcons name="description" size={40} color={colors.borderStrong} />
              <Text style={styles.vacioText}>La imagen todavía no está lista.</Text>
            </View>
          )}
        </View>
        {nav.next}
      </View>
      <View style={styles.pie}>
        <Text style={styles.etiqueta}>
          {pagina ? etiqueta(pagina) : ''} · {actual + 1} de {paginas.length}
        </Text>
        <View style={styles.zoom}>
          <TouchableOpacity
            onPress={() => setZoom((z) => Math.max(1, Math.round((z - 0.25) * 4) / 4))}
            style={[styles.btnZoom, isPhone && styles.btnTactil]}
            accessibilityLabel="Alejar"
          >
            <MaterialIcons name="remove" size={18} color={colors.accent} />
          </TouchableOpacity>
          <Text style={styles.etiqueta}>{Math.round(zoom * 100)} %</Text>
          <TouchableOpacity
            onPress={() => setZoom((z) => Math.min(3, Math.round((z + 0.25) * 4) / 4))}
            style={[styles.btnZoom, isPhone && styles.btnTactil]}
            accessibilityLabel="Acercar"
          >
            <MaterialIcons name="add" size={18} color={colors.accent} />
          </TouchableOpacity>
        </View>
        <TouchableOpacity
          onPress={() => {
            onAbrirGrande?.();
            setGrande(true);
          }}
          style={[styles.btnZoom, isPhone && styles.btnTactil]}
          accessibilityLabel="Pantalla completa"
        >
          <MaterialIcons name="fullscreen" size={20} color={colors.accent} />
        </TouchableOpacity>
      </View>
      {paginas.length > 1 ? (
        <ScrollView horizontal contentContainerStyle={styles.minis}>
          {paginas.map((p, i) => (
            <TouchableOpacity
              key={clavePagina(p)}
              onPress={() => setActual(i)}
              style={[styles.mini, i === actual && styles.miniSel]}
              accessibilityLabel={`Ver ${etiqueta(p)}`}
            >
              {p.miniaturaUrl ? (
                <Image
                  source={{ uri: p.miniaturaUrl }}
                  style={styles.miniImg}
                  resizeMode="cover"
                  onError={() => fallo(p.miniaturaUrl)}
                />
              ) : (
                <View style={styles.vacio}>
                  <MaterialIcons name="description" size={20} color={colors.borderStrong} />
                </View>
              )}
            </TouchableOpacity>
          ))}
        </ScrollView>
      ) : null}

      {grande ? (
        <Modal visible transparent animationType="fade" onRequestClose={() => setGrande(false)}>
          <View style={styles.overlay}>
            <View style={styles.overlayCab}>
              <Text style={styles.overlayTitulo}>{pagina ? etiqueta(pagina) : ''}</Text>
              <TouchableOpacity
                onPress={() => setGrande(false)}
                style={[styles.flecha, styles.btnTactil]}
                accessibilityLabel="Cerrar"
              >
                <MaterialIcons name="close" size={24} color={colors.surface} />
              </TouchableOpacity>
            </View>
            <View style={styles.overlayCuerpo}>
              {navGrande.prev}
              {pagina?.imagenUrl ? (
                <Image
                  source={{ uri: pagina.imagenUrl }}
                  style={styles.imagen}
                  resizeMode="contain"
                  onError={() => fallo(pagina.imagenUrl)}
                />
              ) : (
                <View style={styles.vacio}>
                  <Text style={styles.overlayTexto}>La imagen todavía no está lista.</Text>
                </View>
              )}
              {navGrande.next}
            </View>
          </View>
        </Modal>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: SPACING.xs },
  llenar: { flex: 1, minHeight: 0 },
  marco: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.navActive,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  imagenWrap: { flex: 1, height: '100%', overflow: 'hidden' },
  imagenArrastre: Platform.OS === 'web' ? { cursor: 'grab' as 'auto' } : {},
  imagen: { flex: 1, width: '100%', height: '100%' },
  flecha: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 2 },
  deshabilitado: { opacity: 0.3 },
  btnTactil: { minHeight: MIN_TOUCH, minWidth: MIN_TOUCH },
  pie: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: SPACING.xs },
  zoom: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  etiqueta: { fontSize: fontSizes[12], fontFamily: fontFamily.regular, color: colors.textMuted },
  btnZoom: { alignItems: 'center', justifyContent: 'center', minWidth: 32, minHeight: 32 },
  minis: { flexDirection: 'row', gap: SPACING.xs, paddingVertical: 2 },
  mini: {
    width: ANCHO_MINI,
    height: Math.round(ANCHO_MINI * 1.38),
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
    backgroundColor: colors.navActive,
  },
  miniSel: { borderColor: colors.accent, borderWidth: 2 },
  miniImg: { width: '100%', height: '100%' },
  vacio: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: SPACING.xs },
  vacioText: { fontSize: fontSizes[13], color: colors.textMuted },
  overlay: { flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.92)' },
  overlayCab: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
  },
  overlayTitulo: { color: colors.surface, fontFamily: fontFamily.semibold, fontSize: fontSizes[14] },
  overlayCuerpo: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 0,
    ...(Platform.OS === 'web' ? {} : { paddingBottom: SPACING.xl }),
  },
  overlayTexto: { color: colors.surface, fontSize: fontSizes[14] },
});
