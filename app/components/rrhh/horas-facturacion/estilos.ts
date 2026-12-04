/**
 * Horas por facturación — estilos compartidos por los bloques de la pantalla.
 * Movidos tal cual desde la pantalla (checkpoint B): el rediseño los sustituye por tokens.
 */
import { Platform, StyleSheet } from 'react-native';

export const DROPDOWN_Z = 10050;

export const styles = StyleSheet.create({
  container: { flex: 1, padding: 10 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 10 },
  loadingText: { fontSize: 12, color: '#64748b' },
  errorText: { fontSize: 12, color: '#f87171', textAlign: 'center' },

  headerRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 12, gap: 10 },
  backBtn: { width: 36, height: 36, borderRadius: 8, backgroundColor: '#f1f5f9', alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 18, fontWeight: '700', color: '#334155' },
  subtitle: { fontSize: 12, color: '#94a3b8', marginTop: 2 },

  dropdownBackdrop: {
    ...Platform.select({
      web: { position: 'fixed' as 'absolute', left: 0, right: 0, top: 0, bottom: 0, zIndex: DROPDOWN_Z - 1 },
      default: {},
    }),
  },

  filtersBlock: { marginBottom: 8, position: 'relative' as const, zIndex: 1, overflow: 'visible' as const },
  filtersBlockOnTop: { zIndex: DROPDOWN_Z, ...(Platform.OS !== 'web' ? { elevation: 24 } : {}) },
  filtersRow: { flexDirection: 'row', alignItems: 'flex-end', flexWrap: 'wrap', gap: 12, overflow: 'visible' as const },
  filtersRowOnTop: { position: 'relative' as const, zIndex: DROPDOWN_Z + 2 },
  filterField: { flexShrink: 0 },
  filterFieldLocals: { minWidth: 260, flexGrow: 0, ...(Platform.OS === 'web' ? { maxWidth: 380 } : {}) },
  localPickerAnchor: { position: 'relative' as const },
  filterLabel: { fontSize: 10, fontWeight: '500', color: '#475569', marginBottom: 4 },

  formInput: {
    backgroundColor: '#f8fafc', borderWidth: 1, borderColor: '#e2e8f0',
    borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6, fontSize: 13, color: '#334155', minHeight: 32,
  },
  formInputRow: { flexDirection: 'row', alignItems: 'center' },
  formInputText: { fontSize: 13, color: '#334155', flex: 1 },
  formInputPlaceholder: { color: '#94a3b8' },

  inputDmy: {
    backgroundColor: '#f8fafc', borderWidth: 1, borderColor: '#e2e8f0',
    borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6, fontSize: 13, color: '#334155', minHeight: 32,
  },

  dropdownWrap: {
    marginTop: 4, backgroundColor: '#fff', borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 8, overflow: 'hidden', maxHeight: 300,
    position: 'absolute' as const, top: '100%', left: 0, right: 0, zIndex: DROPDOWN_Z + 1,
    ...(Platform.OS === 'web'
      ? { boxShadow: '0 8px 24px rgba(0,0,0,0.12)' }
      : { elevation: 24, shadowColor: '#000', shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.18, shadowRadius: 16 }),
  },
  dropdownSearch: {
    paddingVertical: 6, paddingHorizontal: 8, fontSize: 11, color: '#334155',
    backgroundColor: '#f8fafc', borderBottomWidth: 1, borderBottomColor: '#e2e8f0',
  },
  dropdownBulkRow: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    paddingVertical: 6, paddingHorizontal: 8,
    borderBottomWidth: 1, borderBottomColor: '#f1f5f9', backgroundColor: '#fff',
  },
  dropdownBulkBtn: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  dropdownBulkText: { fontSize: 11, color: '#0ea5e9', fontWeight: '600' },
  dropdownScroll: { maxHeight: 240 },
  dropdownOption: { paddingVertical: 8, paddingHorizontal: 10 },
  dropdownOptionRow: {
    flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8, paddingHorizontal: 10,
    borderBottomWidth: 1, borderBottomColor: '#f1f5f9',
  },
  dropdownOptionText: { fontSize: 12, color: '#334155', flex: 1 },

  consultarBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 8, paddingHorizontal: 14,
    borderRadius: 8, backgroundColor: '#0ea5e9', minHeight: 32,
  },
  consultarBtnDisabled: { opacity: 0.5 },
  consultarBtnText: { color: '#fff', fontSize: 13, fontWeight: '600' },

  presetRow: { marginTop: 10, position: 'relative' as const, zIndex: 1 },
  agrupChipsRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginTop: 10, position: 'relative' as const, zIndex: 1 },
  agrupChipsRowBehind: { zIndex: 0 },
  agrupChipsLabel: { fontSize: 11, color: '#64748b', fontWeight: '600', marginRight: 2 },
  agrupChip: {
    flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: 4, paddingHorizontal: 10,
    borderRadius: 14, borderWidth: 1, borderColor: '#e2e8f0', backgroundColor: '#fff',
  },
  agrupChipDot: { width: 8, height: 8, borderRadius: 4 },
  agrupChipText: { fontSize: 11, color: '#334155', fontWeight: '600' },

  errorBar: {
    flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#fee2e2', borderWidth: 1, borderColor: '#fecaca',
    paddingVertical: 6, paddingHorizontal: 10, borderRadius: 8, marginBottom: 8,
  },
  errorBarText: { fontSize: 12, color: '#dc2626', flex: 1 },

  scroll: { flex: 1, position: 'relative' as const, zIndex: 0 },
  resultadosHeader: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    flexWrap: 'wrap', gap: 8, marginBottom: 8,
    position: 'relative' as const, zIndex: 30,
  },
  rangoText: { fontSize: 12, color: '#64748b' },
  exportAnchor: { position: 'relative' as const, zIndex: 20 },
  exportMainBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    paddingVertical: 6, paddingHorizontal: 12, borderRadius: 8,
    borderWidth: 1, borderColor: '#bae6fd', backgroundColor: '#e0f2fe',
  },
  exportMainBtnText: { fontSize: 12, fontWeight: '700', color: '#0ea5e9' },
  exportMenu: {
    position: 'absolute' as const, top: '100%', right: 0, marginTop: 4,
    backgroundColor: '#fff', borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 8,
    minWidth: 150, overflow: 'hidden', zIndex: 21,
    ...(Platform.OS === 'web'
      ? { boxShadow: '0 8px 24px rgba(0,0,0,0.12)' }
      : { elevation: 12, shadowColor: '#000', shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.16, shadowRadius: 12 }),
  },
  exportMenuItem: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    paddingVertical: 9, paddingHorizontal: 12,
    borderBottomWidth: 1, borderBottomColor: '#f1f5f9',
  },
  exportMenuItemLast: { borderBottomWidth: 0 },
  exportMenuItemText: { fontSize: 12, color: '#334155', fontWeight: '600' },

  seccion: { marginBottom: 16 },
  seccionTitulo: { fontSize: 13, fontWeight: '700', color: '#334155', marginBottom: 8 },
  seccionSubtitulo: { fontSize: 12, color: '#64748b', marginBottom: 10, marginTop: -4 },
  seccionFranjas: {
    marginTop: 8,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
  },
  franjasTituloRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, zIndex: 20 },
  franjasToolbar: { flexDirection: 'row', alignItems: 'flex-end', flexWrap: 'wrap', gap: 12, marginBottom: 12 },
  franjasLocalCard: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 10,
    padding: 12,
    marginBottom: 10,
  },
  franjasLocalHeader: { marginBottom: 8 },
  franjasLocalNombre: { fontSize: 14, fontWeight: '700', color: '#0f172a' },
  franjasLocalMeta: { fontSize: 11, color: '#64748b', marginTop: 2 },
  franjasLocalAviso: { fontSize: 11, color: '#b45309', marginTop: 4 },
  franjasHint: { fontSize: 12, color: '#94a3b8', fontStyle: 'italic', marginVertical: 8 },
  franjasCeldaLeyenda: { fontSize: 10, color: '#94a3b8', fontStyle: 'italic', marginTop: 6 },
  cellSubComp: { fontSize: 9, color: '#94a3b8', marginTop: 1 },

  grupoCard: {
    backgroundColor: '#fff', borderWidth: 1, borderColor: '#e2e8f0', borderLeftWidth: 4,
    borderRadius: 10, padding: 12, marginBottom: 8,
  },
  grupoHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  grupoNombre: { fontSize: 15, fontWeight: '700', color: '#0f172a' },
  grupoMeta: { fontSize: 11, color: '#94a3b8' },
  grupoMetricsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 16 },

  metric: { minWidth: 110 },
  metricLabel: { fontSize: 10, color: '#94a3b8', marginBottom: 2 },
  metricValue: { fontSize: 14, color: '#334155', fontWeight: '600' },
  metricValueStrong: { fontSize: 16, fontWeight: '700', color: '#0ea5e9' },

  tableHeader: { flexDirection: 'row', backgroundColor: '#e2e8f0', borderBottomWidth: 1, borderBottomColor: '#cbd5e1' },
  cellHeader: { paddingVertical: 4, paddingHorizontal: 6, borderRightWidth: 1, borderRightColor: '#cbd5e1', justifyContent: 'center' },
  cellHeaderText: { fontSize: 10, fontWeight: '600', color: '#334155' },

  row: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: '#e2e8f0' },
  rowTotal: { backgroundColor: '#e0f2fe', borderTopWidth: 2, borderTopColor: '#bae6fd' },
  cellTotalText: { fontSize: 11, fontWeight: '700', color: '#0c4a6e' },
  cell: { paddingVertical: 4, paddingHorizontal: 6, borderRightWidth: 1, borderRightColor: '#e2e8f0', justifyContent: 'center', alignItems: 'flex-start' },
  cellText: { fontSize: 11, color: '#475569' },
  cellStrong: { fontWeight: '700', color: '#0c4a6e' },
  cellTextNombre: { fontSize: 11, fontWeight: '600', color: '#334155' },
  cellSubtext: { fontSize: 8, color: '#f59e0b', marginTop: 2 },
  cellSubtextWarn: { fontSize: 8, color: '#dc2626', marginTop: 2, fontWeight: '600' },
  cellDelta: { width: 90, alignItems: 'center' },
  deltaBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    alignSelf: 'center',
  },
  deltaBadgeText: { fontSize: 10, fontWeight: '600' },

  avisoRatio: {
    flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap',
    backgroundColor: '#fef3c7', borderWidth: 1, borderColor: '#fde68a',
    borderRadius: 8, paddingVertical: 8, paddingHorizontal: 10, marginBottom: 10,
  },
  avisoRatioText: { fontSize: 12, color: '#92400e', flex: 1, minWidth: 180 },
  avisoRatioBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    paddingVertical: 5, paddingHorizontal: 10, borderRadius: 8,
    backgroundColor: '#fff', borderWidth: 1, borderColor: '#0ea5e9',
  },
  avisoRatioBtnText: { fontSize: 12, color: '#0ea5e9', fontWeight: '600' },

  ratioInput: {
    backgroundColor: '#fff', borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 6,
    paddingHorizontal: 6, paddingVertical: 3, fontSize: 11, color: '#334155', minWidth: 70,
  },
  ratioInputHeredado: { borderStyle: 'dashed' as const, backgroundColor: '#f8fafc' },

  ayudaText: { fontSize: 10, color: '#94a3b8', marginTop: 8, fontStyle: 'italic' },
});
