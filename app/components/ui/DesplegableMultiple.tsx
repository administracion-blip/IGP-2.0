import { useMemo, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { colors, fontSizes, radius, shadow, MIN_TOUCH, SPACING } from '../../constants/theme';

export type OpcionMultiple = { id: string; titulo: string };

type Props = {
  /** Texto del campo, también su etiqueta accesible. */
  etiqueta: string;
  /** Lo que se ve con el desplegable cerrado («Todos los locales (5)», «Bar Sol»…). */
  resumen: string;
  /** Pinta el resumen como marcador de posición (nada elegido). */
  sinSeleccion?: boolean;
  opciones: OpcionMultiple[];
  seleccionados: ReadonlySet<string>;
  onAlternar: (id: string) => void;
  /** Marca todas las opciones que se ven ahora (respeta la búsqueda). */
  onSeleccionarTodos: (ids: string[]) => void;
  /** Desmarca todas las opciones que se ven ahora (respeta la búsqueda). */
  onLimpiarTodos: (ids: string[]) => void;
  abierto: boolean;
  onAbiertoChange: (abierto: boolean) => void;
  buscadorPlaceholder?: string;
  textoVacio?: string;
  disabled?: boolean;
  /**
   * La lista se despliega dentro del flujo (empuja el contenido) en vez de flotar.
   * Para hojas con scroll en móvil, donde un panel flotante quedaría recortado.
   */
  enLinea?: boolean;
};

/**
 * Desplegable de selección múltiple anclado al campo: buscador, casillas,
 * «Seleccionar todos» y «Limpiar todos» sobre la lista filtrada. Se cierra al pulsar fuera
 * o con Escape. El contenedor padre debe subir de capa mientras está abierto
 * (ver `.cursor/rules/desplegables-zindex.mdc`).
 */
export function DesplegableMultiple({
  etiqueta,
  resumen,
  sinSeleccion,
  opciones,
  seleccionados,
  onAlternar,
  onSeleccionarTodos,
  onLimpiarTodos,
  abierto,
  onAbiertoChange,
  buscadorPlaceholder = 'Buscar…',
  textoVacio = 'Sin resultados',
  disabled,
  enLinea,
}: Props) {
  const [busqueda, setBusqueda] = useState('');
  const [busquedaEnfocada, setBusquedaEnfocada] = useState(false);
  const campoRef = useRef<View>(null);

  const visibles = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return q ? opciones.filter((o) => o.titulo.toLowerCase().includes(q)) : opciones;
  }, [opciones, busqueda]);

  const cerrar = (devolverFoco = false) => {
    onAbiertoChange(false);
    setBusqueda('');
    // Con teclado, al cerrar el foco vuelve al campo (si no, se pierde en la página).
    if (devolverFoco && Platform.OS === 'web') setTimeout(() => (campoRef.current as unknown as { focus?: () => void } | null)?.focus?.(), 0);
  };

  return (
    <View style={[styles.ancla, abierto && styles.anclaAbierta]}>
      <Pressable
        ref={campoRef}
        onPress={() => (abierto ? cerrar() : onAbiertoChange(true))}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={`${etiqueta}: ${resumen}`}
        accessibilityState={{ expanded: abierto, disabled: !!disabled }}
        style={[styles.campo, abierto && styles.campoAbierto, disabled && styles.off]}
      >
        <Text style={[styles.resumen, sinSeleccion && styles.resumenVacio]} numberOfLines={1}>
          {resumen}
        </Text>
        <MaterialIcons name={abierto ? 'expand-less' : 'expand-more'} size={20} color={colors.textSecondary} />
      </Pressable>

      {abierto ? (
        <>
          {enLinea ? null : <Pressable style={styles.overlay} onPress={() => cerrar()} focusable={false} accessibilityLabel="Cerrar lista" />}
          <View
            style={[styles.panel, enLinea ? styles.panelEnLinea : styles.panelFlotante]}
            // Escape cierra desde cualquier elemento del panel (buscador, botones y casillas).
            {...(Platform.OS === 'web'
              ? ({ onKeyDown: (e: { key: string }) => { if (e.key === 'Escape') cerrar(true); } } as object)
              : {})}
          >
            <View style={[styles.busqueda, busquedaEnfocada && styles.busquedaEnfocada]}>
              <MaterialIcons name="search" size={18} color={colors.textMuted} />
              <TextInput
                style={styles.busquedaInput}
                value={busqueda}
                onChangeText={setBusqueda}
                placeholder={buscadorPlaceholder}
                placeholderTextColor={colors.textMuted}
                accessibilityLabel={buscadorPlaceholder}
                autoFocus={Platform.OS === 'web' && !enLinea}
                onFocus={() => setBusquedaEnfocada(true)}
                onBlur={() => setBusquedaEnfocada(false)}
              />
              {busqueda.length > 0 ? (
                <Pressable onPress={() => setBusqueda('')} accessibilityLabel="Borrar búsqueda" hitSlop={8}>
                  <MaterialIcons name="close" size={18} color={colors.textMuted} />
                </Pressable>
              ) : null}
            </View>

            <View style={styles.masivas}>
              <Pressable
                onPress={() => onSeleccionarTodos(visibles.map((o) => o.id))}
                accessibilityRole="button"
                accessibilityLabel="Seleccionar todos"
                style={styles.masiva}
              >
                <MaterialIcons name="done-all" size={16} color={colors.accentPressed} />
                <Text style={styles.masivaTexto}>Seleccionar todos</Text>
              </Pressable>
              <Pressable
                onPress={() => onLimpiarTodos(visibles.map((o) => o.id))}
                accessibilityRole="button"
                accessibilityLabel="Limpiar todos"
                style={styles.masiva}
              >
                <MaterialIcons name="remove-done" size={16} color={colors.textSecondary} />
                <Text style={[styles.masivaTexto, styles.masivaTextoSec]}>Limpiar todos</Text>
              </Pressable>
            </View>

            <ScrollView style={styles.lista} nestedScrollEnabled keyboardShouldPersistTaps="handled">
              {visibles.length === 0 ? (
                <Text style={styles.vacio}>{textoVacio}</Text>
              ) : (
                visibles.map((o) => {
                  const on = seleccionados.has(o.id);
                  return (
                    <Pressable
                      key={o.id}
                      onPress={() => onAlternar(o.id)}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: on }}
                      accessibilityLabel={o.titulo}
                      style={({ pressed }) => [styles.opcion, on && styles.opcionActiva, pressed && styles.opcionPulsada]}
                    >
                      <MaterialIcons
                        name={on ? 'check-box' : 'check-box-outline-blank'}
                        size={20}
                        color={on ? colors.accent : colors.borderStrong}
                      />
                      <Text style={[styles.opcionTexto, on && styles.opcionTextoActiva]} numberOfLines={1}>
                        {o.titulo}
                      </Text>
                    </Pressable>
                  );
                })
              )}
            </ScrollView>
          </View>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  ancla: { position: 'relative', zIndex: 210 },
  anclaAbierta: { zIndex: 1010 },
  campo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    minHeight: MIN_TOUCH,
    paddingHorizontal: SPACING.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
  },
  campoAbierto: { borderColor: colors.accent },
  resumen: { flex: 1, fontSize: fontSizes[14], color: colors.textPrimary },
  resumenVacio: { color: colors.textMuted },
  off: { opacity: 0.5 },
  overlay: { position: 'fixed' as 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 1005 },
  panel: {
    marginTop: SPACING.xs,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  panelFlotante: {
    position: 'absolute',
    top: '100%',
    left: 0,
    right: 0,
    minWidth: 260,
    zIndex: 1010,
    ...shadow.card,
  },
  panelEnLinea: { alignSelf: 'stretch' },
  busqueda: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.md,
    minHeight: MIN_TOUCH,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  // El campo no dibuja anillo de foco (outline none): el foco se ve en la barra.
  busquedaEnfocada: { borderBottomColor: colors.accent, borderBottomWidth: 2, backgroundColor: colors.accentMuted },
  busquedaInput: {
    flex: 1,
    // 16 px: por debajo, Safari en iPhone amplía la página al enfocar.
    fontSize: fontSizes[16],
    color: colors.textPrimary,
    minHeight: 32,
    ...(Platform.OS === 'web' ? { outlineStyle: 'none' as unknown as 'solid' } : {}),
  },
  masivas: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.lg,
    paddingHorizontal: SPACING.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  masiva: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs, minHeight: MIN_TOUCH },
  masivaTexto: { fontSize: fontSizes[13], fontWeight: '600', color: colors.accentPressed },
  masivaTextoSec: { color: colors.textSecondary },
  lista: { maxHeight: 264 },
  opcion: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    minHeight: MIN_TOUCH,
    paddingHorizontal: SPACING.md,
  },
  opcionActiva: { backgroundColor: colors.accentMuted },
  opcionPulsada: { backgroundColor: colors.navActive },
  opcionTexto: { flex: 1, fontSize: fontSizes[14], color: colors.textPrimary },
  opcionTextoActiva: { color: colors.accentPressed, fontWeight: '600' },
  vacio: { fontSize: fontSizes[13], color: colors.textMuted, padding: SPACING.md },
});
