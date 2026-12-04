import { View, Text, TextInput, StyleSheet, Platform } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useBreakpoint } from '../../../hooks/useBreakpoint';
import type { ControlExcepcionesModel } from '../../../hooks/useControlExcepciones';
import { colors, fontSizes, radius, SPACING, MIN_TOUCH } from '../../../constants/theme';
import { SelectorSegmentado } from '../../ui/SelectorSegmentado';
import { Etiqueta } from '../../ui/Etiqueta';
import { COL_LABELS } from './modelo';

function diasEntre(desde: string, hasta: string): number {
  if (!desde || !hasta) return 0;
  const ms = 24 * 60 * 60 * 1000;
  return Math.round(
    (new Date(`${hasta}T12:00:00`).getTime() - new Date(`${desde}T12:00:00`).getTime()) / ms,
  ) + 1;
}

export function BarraResultadosExcepciones({ model }: { model: ControlExcepcionesModel }) {
  const { isPhone, shouldStackToolbar } = useBreakpoint();
  const {
    filtroBusquedaInput, setFiltroBusquedaInput, appliedLocales, cachedAt, fromCache,
    consultedFrom, consultedTo, agrupar, setAgrupar, sortedRows, rowsVisibles, rows,
    incluirConsumo, sortBy, setCurrentPage, setCurrentPageGrupos, loading,
  } = model;

  const dias = diasEntre(consultedFrom, consultedTo);
  const locales = appliedLocales.length;
  const resumen = consultedFrom
    ? `${sortedRows.length} ${sortedRows.length === 1 ? 'registro' : 'registros'} · ${dias} ${dias === 1 ? 'día' : 'días'} · ${locales === 0 ? 'todos los locales' : `${locales} ${locales === 1 ? 'local' : 'locales'}`}`
    : '';
  const extra = [
    rowsVisibles.length !== sortedRows.length ? `(de ${rowsVisibles.length})` : '',
    !incluirConsumo && rows.length !== rowsVisibles.length
      ? `consumo excluido (${rows.length - rowsVisibles.length})`
      : '',
    sortBy ? `orden: ${COL_LABELS[sortBy.col] ?? sortBy.col} ${sortBy.dir === 'asc' ? '↑' : '↓'}` : '',
  ].filter(Boolean).join(' · ');

  return (
    <View style={[styles.fila, shouldStackToolbar && styles.filaApilada]}>
      <View style={[styles.selector, shouldStackToolbar && styles.selectorAncho]}>
        <SelectorSegmentado
          opciones={[
            { id: 'usuario', titulo: 'Por usuario' },
            { id: 'detalle', titulo: 'Detalle de tickets' },
          ]}
          valorId={agrupar ? 'usuario' : 'detalle'}
          accessibilityLabel="Modo de la tabla"
          onCambiar={(id) => {
            const siguiente = id === 'usuario';
            if (loading || siguiente === agrupar) return;
            setAgrupar(siguiente);
            setCurrentPage(1);
            setCurrentPageGrupos(1);
          }}
        />
      </View>
      <View style={[styles.resto, shouldStackToolbar && styles.restoApilado]}>
        <Text style={styles.resumen}>
          {resumen}{extra ? ` · ${extra}` : ''}
        </Text>
        {cachedAt ? (
          <Etiqueta texto={fromCache ? 'Caché' : 'Actualizado'} tono={fromCache ? 'warning' : 'info'} />
        ) : null}
        <View style={styles.busqueda}>
          <MaterialIcons name="search" size={18} color={colors.textMuted} />
          <TextInput
            style={[styles.input, isPhone && styles.inputMovil]}
            placeholder="Buscar usuario, producto, ticket…"
            value={filtroBusquedaInput}
            onChangeText={setFiltroBusquedaInput}
            placeholderTextColor={colors.textMuted}
            accessibilityLabel="Buscar usuario, producto o ticket"
          />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fila: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md },
  filaApilada: { flexDirection: 'column', alignItems: 'stretch' },
  selector: { width: 360, maxWidth: '100%' },
  selectorAncho: { width: '100%' },
  resto: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, minWidth: 0 },
  restoApilado: { flexWrap: 'wrap' },
  resumen: { flex: 1, fontSize: fontSizes[13], color: colors.textSecondary, minWidth: 160 },
  busqueda: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: SPACING.sm,
    minHeight: MIN_TOUCH,
    minWidth: 220,
    flexGrow: 1,
    flexShrink: 1,
  },
  input: {
    flex: 1,
    fontSize: fontSizes[14],
    color: colors.textPrimary,
    minHeight: MIN_TOUCH,
    ...(Platform.OS === 'web' ? { outlineStyle: 'none' as unknown as 'solid' } : {}),
  },
  inputMovil: { fontSize: fontSizes[16] },
});
