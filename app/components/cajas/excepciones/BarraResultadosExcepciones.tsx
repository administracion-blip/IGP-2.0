import { View, Text, StyleSheet } from 'react-native';
import { useBreakpoint } from '../../../hooks/useBreakpoint';
import type { ControlExcepcionesModel } from '../../../hooks/useControlExcepciones';
import { colors, fontSizes, SPACING } from '../../../constants/theme';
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
    appliedLocales, cachedAt, fromCache,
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
            { id: 'detalle', titulo: isPhone ? 'Tickets' : 'Detalle de tickets' },
          ]}
          tono="neutro"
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
          isPhone ? (
            <Text style={styles.cache}>{fromCache ? 'Caché' : 'Actualizado'}</Text>
          ) : (
            <Etiqueta texto={fromCache ? 'Caché' : 'Actualizado'} tono={fromCache ? 'warning' : 'info'} />
          )
        ) : null}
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
  cache: { fontSize: fontSizes[12], fontWeight: '600', color: colors.textSecondary },
});
