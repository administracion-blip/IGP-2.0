import { View, Text, TextInput, TouchableOpacity } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { styles } from './estilos';
import { COL_LABELS, PAGE_SIZE, PAGE_SIZE_GRUPOS, formatBusinessDayLabel } from './modelo';
import type { ControlExcepcionesModel } from '../../../hooks/useControlExcepciones';
export function BarraResultadosExcepciones({ model }: { model: ControlExcepcionesModel }) {
  const {
    filtroBusquedaInput, setFiltroBusquedaInput, appliedLocales, agoraCodeToNombre, cachedAt, fromCache,
    consultedFrom, consultedTo, agrupar, grupos, sortedRows, rowsVisibles, rows, incluirConsumo, sortBy,
    effectivePageGrupos, setCurrentPageGrupos, totalPagesGrupos, effectivePage, setCurrentPage, totalPages
  } = model;
  return (
    <>
      <View style={styles.toolbarRow}>
        <View style={styles.searchWrap}>
          <MaterialIcons name="search" size={16} color="#94a3b8" style={styles.searchIcon} />
          <TextInput
            style={styles.searchInput}
            placeholder="Buscar usuario, producto, ticket…"
            value={filtroBusquedaInput}
            onChangeText={setFiltroBusquedaInput}
            placeholderTextColor="#94a3b8"
          />
        </View>
        {appliedLocales.length > 0 && (
          <View style={styles.cacheBadge}>
            <MaterialIcons name="place" size={12} color="#0369a1" />
            <Text style={styles.cacheBadgeText}>
              {appliedLocales.length === 1
                ? (agoraCodeToNombre[appliedLocales[0]] ?? appliedLocales[0])
                : `${appliedLocales.length} locales`}
            </Text>
          </View>
        )}
        {cachedAt && (
          <View style={styles.cacheBadge}>
            <MaterialIcons name={fromCache ? 'cached' : 'cloud-done'} size={12} color={fromCache ? '#92400e' : '#0369a1'} />
            <Text style={[styles.cacheBadgeText, fromCache && styles.cacheBadgeTextCached]}>
              {fromCache ? 'Caché' : 'Actualizado'}
            </Text>
          </View>
        )}
      </View>
      <View style={styles.infoRow}>
        <Text style={styles.infoLine}>
          {consultedFrom && consultedTo
            ? `${formatBusinessDayLabel(consultedFrom)}${consultedFrom !== consultedTo ? ` → ${formatBusinessDayLabel(consultedTo)}` : ''} · `
            : ''}
          {agrupar
            ? `${grupos.length} ${grupos.length === 1 ? 'usuario' : 'usuarios'} · ${sortedRows.length} ${sortedRows.length === 1 ? 'excepción' : 'excepciones'}`
            : `${sortedRows.length} ${sortedRows.length === 1 ? 'excepción' : 'excepciones'}`
          }
          {rowsVisibles.length !== sortedRows.length ? ` (de ${rowsVisibles.length})` : ''}
          {!incluirConsumo && rows.length !== rowsVisibles.length
            ? ` · consumo excluido (${rows.length - rowsVisibles.length})`
            : ''}
          {sortBy && ` · orden: ${COL_LABELS[sortBy.col] ?? sortBy.col} ${sortBy.dir === 'asc' ? '↑' : '↓'}`}
        </Text>
        {agrupar
          ? (grupos.length > PAGE_SIZE_GRUPOS && (
            <View style={styles.pagination}>
              <TouchableOpacity
                style={[styles.pageBtn, effectivePageGrupos <= 1 && styles.pageBtnDisabled]}
                onPress={() => setCurrentPageGrupos((p) => Math.max(1, p - 1))}
                disabled={effectivePageGrupos <= 1}
              >
                <MaterialIcons name="chevron-left" size={20} color={effectivePageGrupos <= 1 ? '#94a3b8' : '#334155'} />
                <Text style={[styles.pageBtnText, effectivePageGrupos <= 1 && styles.pageBtnTextDisabled]}>Anterior</Text>
              </TouchableOpacity>
              <Text style={styles.pageInfo}>Página {effectivePageGrupos} de {totalPagesGrupos}</Text>
              <TouchableOpacity
                style={[styles.pageBtn, effectivePageGrupos >= totalPagesGrupos && styles.pageBtnDisabled]}
                onPress={() => setCurrentPageGrupos((p) => Math.min(totalPagesGrupos, p + 1))}
                disabled={effectivePageGrupos >= totalPagesGrupos}
              >
                <Text style={[styles.pageBtnText, effectivePageGrupos >= totalPagesGrupos && styles.pageBtnTextDisabled]}>Siguiente</Text>
                <MaterialIcons name="chevron-right" size={20} color={effectivePageGrupos >= totalPagesGrupos ? '#94a3b8' : '#334155'} />
              </TouchableOpacity>
            </View>
          ))
          : (sortedRows.length > PAGE_SIZE && (
            <View style={styles.pagination}>
              <TouchableOpacity
                style={[styles.pageBtn, effectivePage <= 1 && styles.pageBtnDisabled]}
                onPress={() => setCurrentPage((p) => Math.max(1, p - 1))}
                disabled={effectivePage <= 1}
              >
                <MaterialIcons name="chevron-left" size={20} color={effectivePage <= 1 ? '#94a3b8' : '#334155'} />
                <Text style={[styles.pageBtnText, effectivePage <= 1 && styles.pageBtnTextDisabled]}>Anterior</Text>
              </TouchableOpacity>
              <Text style={styles.pageInfo}>Página {effectivePage} de {totalPages}</Text>
              <TouchableOpacity
                style={[styles.pageBtn, effectivePage >= totalPages && styles.pageBtnDisabled]}
                onPress={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                disabled={effectivePage >= totalPages}
              >
                <Text style={[styles.pageBtnText, effectivePage >= totalPages && styles.pageBtnTextDisabled]}>Siguiente</Text>
                <MaterialIcons name="chevron-right" size={20} color={effectivePage >= totalPages ? '#94a3b8' : '#334155'} />
              </TouchableOpacity>
            </View>
          ))
        }
      </View>
    </>
  );
}
