import { StyleSheet } from 'react-native';
import { FONT, MIN_TOUCH } from '../../../constants/layout';
import {
  colors,
  fontFamily,
  fontSizes,
  radius,
  statusColors,
  typography,
  SPACING,
} from '../../../constants/theme';

/** Radio 8: entre `radius.sm` (6) y `radius.md` (10). No hay token. */
export const RADIO_MEDIO = 8;

export const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  contentContainer: {
    padding: SPACING.lg,
  },
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.bg,
  },
  loadingText: {
    marginTop: SPACING.sm,
    fontSize: fontSizes[12],
    fontFamily: fontFamily.regular, fontWeight: typography.cuerpo.fontWeight,
    color: colors.textPrimary,
  },

  // Header
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    marginBottom: SPACING.sm,
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: RADIO_MEDIO,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
    flexWrap: 'wrap',
  },
  title: {
    fontSize: fontSizes[20],
    fontFamily: fontFamily.semibold, fontWeight: typography.boton.fontWeight,
    color: colors.textStrong,
  },
  remesaActivaBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flexWrap: 'wrap',
    backgroundColor: colors.accentMuted,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: RADIO_MEDIO,
    paddingHorizontal: SPACING.md,
    paddingVertical: 10,
    marginBottom: 10,
  },
  remesaActivaBannerBody: {
    flex: 1,
    minWidth: 180,
    gap: 2,
  },
  remesaActivaBannerLine: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
  },
  remesaActivaBannerText: {
    fontSize: fontSizes[12],
    fontFamily: fontFamily.regular, fontWeight: typography.cuerpo.fontWeight,
    color: statusColors.info.text,
  },
  remesaActivaNombre: {
    fontSize: fontSizes[12],
    fontFamily: fontFamily.medium, fontWeight: typography.nav.fontWeight,
    color: statusColors.info.text,
  },
  remesaActivaLink: {
    fontSize: fontSizes[12],
    fontFamily: fontFamily.medium, fontWeight: typography.nav.fontWeight,
    color: statusColors.info.text,
    textDecorationLine: 'underline',
  },
  remesaActivaBannerHint: {
    fontSize: fontSizes[12],
    fontFamily: fontFamily.regular, fontWeight: typography.cuerpo.fontWeight,
    color: colors.textPrimary,
  },
  btnQuitarRemesa: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderRadius: radius.sm,
    minHeight: MIN_TOUCH,
  },
  btnQuitarRemesaText: {
    color: statusColors.info.text,
    fontSize: fontSizes[12],
    fontFamily: fontFamily.regular, fontWeight: typography.cuerpo.fontWeight,
  },

  // Actions
  actionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
    marginBottom: SPACING.lg,
  },
  btnPrimary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.accent,
    paddingHorizontal: 14,
    paddingVertical: SPACING.sm,
    borderRadius: radius.sm,
  },
  btnPrimaryText: {
    color: colors.surface,
    fontSize: fontSizes[12],
    fontFamily: fontFamily.medium, fontWeight: typography.nav.fontWeight,
  },
  btnSuccess: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: statusColors.success.bg,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 14,
    paddingVertical: SPACING.sm,
    borderRadius: radius.sm,
  },
  btnSuccessText: {
    color: colors.success,
    fontSize: fontSizes[12],
    fontFamily: fontFamily.medium, fontWeight: typography.nav.fontWeight,
  },
  btnOutline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 14,
    paddingVertical: SPACING.sm,
    borderRadius: radius.sm,
    backgroundColor: colors.surface,
  },
  btnOutlineText: {
    color: colors.textPrimary,
    fontSize: fontSizes[12],
    fontFamily: fontFamily.regular, fontWeight: typography.cuerpo.fontWeight,
  },
  btnOutlineWarn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 14,
    paddingVertical: SPACING.sm,
    borderRadius: radius.sm,
    backgroundColor: colors.surface,
  },
  btnOutlineWarnText: {
    color: colors.warning,
    fontSize: fontSizes[12],
    fontFamily: fontFamily.regular, fontWeight: typography.cuerpo.fontWeight,
  },
  btnSmall: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  btnSmallText: {
    fontSize: fontSizes[12],
    fontFamily: fontFamily.regular, fontWeight: typography.cuerpo.fontWeight,
    color: colors.textPrimary,
  },

  errorText: {
    color: colors.danger,
    fontSize: fontSizes[12],
    fontFamily: fontFamily.regular, fontWeight: typography.cuerpo.fontWeight,
    marginBottom: SPACING.sm,
  },

  // Sections
  section: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: RADIO_MEDIO,
    padding: 12,
    marginBottom: 12,
  },
  sectionTitle: {
    fontSize: fontSizes[12],
    fontFamily: fontFamily.medium, fontWeight: typography.nav.fontWeight,
    color: colors.textStrong,
    marginBottom: 10,
  },
  sectionHint: {
    fontSize: typography.etiqueta.fontSize,
    fontFamily: fontFamily.regular, fontWeight: typography.cuerpo.fontWeight,
    color: colors.textMuted,
    marginTop: -6,
    marginBottom: SPACING.sm,
    lineHeight: 15,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },

  // Empresa selector
  empresaRow: {
    flexDirection: 'row' as const,
    gap: 10,
    zIndex: 100,
    overflow: 'visible' as const,
  },
  /** Cada una de las dos partes (sociedad / contraparte) reparte el ancho a partes iguales. */
  parte: {
    flex: 1,
  },
  empresaSelector: {
    position: 'relative' as const,
    zIndex: 100,
    overflow: 'visible' as const,
  },
  dropdown: {
    position: 'absolute' as const,
    top: '100%',
    left: 0,
    right: 0,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    maxHeight: 220,
    zIndex: 9999,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 10,
  },
  dropdownScroll: {
    maxHeight: 200,
  },
  dropdownItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: SPACING.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  dropdownName: {
    fontSize: fontSizes[12],
    fontFamily: fontFamily.regular, fontWeight: typography.cuerpo.fontWeight,
    color: colors.textStrong,
  },
  dropdownCif: {
    fontSize: typography.etiqueta.fontSize,
    fontFamily: fontFamily.regular, fontWeight: typography.cuerpo.fontWeight,
    color: colors.textMuted,
  },
  empresaInfo: {
    marginTop: SPACING.sm,
    backgroundColor: colors.bg,
    borderRadius: radius.sm,
    padding: 8,
    gap: 2,
  },
  empresaInfoText: {
    fontSize: typography.etiqueta.fontSize,
    fontFamily: fontFamily.regular, fontWeight: typography.cuerpo.fontWeight,
    color: colors.textMuted,
  },

  // Form
  formGrid: {
    gap: 10,
  },
  formGridWide: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  field: {
    minWidth: 200,
    flexGrow: 1,
    flexBasis: '45%',
    marginBottom: 4,
  },
  fieldFull: {
    flexBasis: '100%',
  },
  /** Condiciones + forma de pago en una fila */
  fieldCondFormaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    flexBasis: '100%',
    minWidth: 280,
  },
  condFormaCol: {
    flex: 1,
    minWidth: 160,
  },
  readOnlyInline: {
    fontSize: fontSizes[12],
    fontFamily: fontFamily.regular, fontWeight: typography.cuerpo.fontWeight,
    color: colors.textStrong,
    paddingVertical: SPACING.sm,
  },
  checkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    minHeight: MIN_TOUCH,
    alignSelf: 'flex-start',
    paddingRight: 8,
  },
  checkLabel: {
    fontSize: fontSizes[12],
    fontFamily: fontFamily.regular, fontWeight: typography.cuerpo.fontWeight,
    color: colors.textStrong,
  },
  checkHint: {
    fontSize: typography.etiqueta.fontSize,
    fontFamily: fontFamily.regular, fontWeight: typography.cuerpo.fontWeight,
    color: colors.textMuted,
    lineHeight: 15,
  },
  avisoAbonoBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    backgroundColor: statusColors.warning.bg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingHorizontal: 10,
    paddingVertical: SPACING.sm,
  },
  avisoAbonoText: {
    flex: 1,
    fontSize: fontSizes[12],
    fontFamily: fontFamily.regular, fontWeight: typography.cuerpo.fontWeight,
    color: colors.warning,
    lineHeight: 16,
  },
  label: {
    fontSize: typography.etiqueta.fontSize,
    fontFamily: fontFamily.regular, fontWeight: typography.cuerpo.fontWeight,
    color: colors.textMuted,
    marginBottom: 4,
  },
  inputReadOnly: {
    backgroundColor: colors.bg,
    color: colors.textStrong,
    minHeight: 36,
  },
  numeroFacturaText: {
    fontSize: fontSizes[20],
    fontFamily: fontFamily.semibold, fontWeight: typography.boton.fontWeight,
    color: colors.textStrong,
    paddingVertical: 4,
  },
  numeroFacturaAuto: {
    fontSize: typography.etiqueta.fontSize,
    fontFamily: fontFamily.regular, fontWeight: typography.cuerpo.fontWeight,
    fontStyle: 'italic',
    color: colors.textMuted,
    paddingVertical: 4,
  },
  numeroFacturaPreview: {
    fontSize: fontSizes[12],
    fontFamily: fontFamily.regular, fontWeight: typography.cuerpo.fontWeight,
    color: colors.textPrimary,
    paddingVertical: 4,
    fontStyle: 'italic',
  },
  numeroFacturaProvisional: {
    fontSize: fontSizes[12],
    fontFamily: fontFamily.regular, fontWeight: typography.cuerpo.fontWeight,
    color: colors.warning,
    paddingVertical: 4,
    fontStyle: 'italic',
  },
  numeroFacturaHint: {
    fontSize: typography.etiqueta.fontSize,
    fontFamily: fontFamily.regular, fontWeight: typography.cuerpo.fontWeight,
    color: colors.textMuted,
    lineHeight: 14,
  },
  vencHint: {
    fontSize: typography.etiqueta.fontSize,
    fontFamily: fontFamily.regular, fontWeight: typography.cuerpo.fontWeight,
    color: colors.textMuted,
    marginTop: 4,
  },
  vencLink: {
    fontSize: typography.etiqueta.fontSize,
    fontFamily: fontFamily.medium, fontWeight: typography.nav.fontWeight,
    color: colors.accent,
    marginTop: 4,
    textDecorationLine: 'underline',
  },
  vencLinkTouch: {
    minHeight: MIN_TOUCH,
    justifyContent: 'center',
  },
  vencEstado: {
    fontSize: typography.etiqueta.fontSize,
    fontFamily: fontFamily.semibold, fontWeight: typography.boton.fontWeight,
    marginTop: 2,
  },
  labelSmall: {
    fontSize: typography.etiqueta.fontSize,
    fontFamily: fontFamily.regular, fontWeight: typography.cuerpo.fontWeight,
    color: colors.textMuted,
    marginBottom: 2,
  },
  input: {
    fontSize: fontSizes[12],
    fontFamily: fontFamily.regular, fontWeight: typography.cuerpo.fontWeight,
    padding: 8,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    backgroundColor: colors.surface,
    color: colors.textStrong,
  },
  inputSmall: {
    fontSize: fontSizes[12],
    fontFamily: fontFamily.regular, fontWeight: typography.cuerpo.fontWeight,
    padding: 6,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    backgroundColor: colors.surface,
    color: colors.textStrong,
  },
  inputMultiline: {
    minHeight: 60,
    textAlignVertical: 'top',
  },
  pickerWrap: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  pickerPlaceholder: {
    fontSize: fontSizes[12],
    fontFamily: fontFamily.regular, fontWeight: typography.cuerpo.fontWeight,
    color: colors.textMuted,
    fontStyle: 'italic',
  },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    marginRight: 6,
  },
  chipActive: {
    backgroundColor: colors.accentMuted,
    borderColor: colors.accent,
  },
  chipText: {
    fontSize: typography.etiqueta.fontSize,
    color: colors.textPrimary,
    fontFamily: fontFamily.regular, fontWeight: typography.cuerpo.fontWeight,
  },
  chipTextActive: {
    color: statusColors.info.text,
  },

  // Líneas
  lineasActions: {
    flexDirection: 'row',
    gap: SPACING.sm,
    marginBottom: 10,
  },
  lineaHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    marginBottom: 4,
  },
  lineaHeaderCell: {
    fontSize: typography.etiqueta.fontSize,
    fontFamily: fontFamily.regular, fontWeight: typography.cuerpo.fontWeight,
    color: colors.textMuted,
    textTransform: 'uppercase',
    textAlign: 'center',
  },
  lineaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 3,
    gap: SPACING.xs,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  lineaInput: {
    fontSize: fontSizes[12],
    fontFamily: fontFamily.regular, fontWeight: typography.cuerpo.fontWeight,
    padding: 6,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    backgroundColor: colors.surface,
    color: colors.textStrong,
    textAlign: 'center',
  },
  lineaCalc: {
    fontSize: fontSizes[12],
    fontFamily: fontFamily.regular, fontWeight: typography.cuerpo.fontWeight,
    color: colors.textStrong,
    textAlign: 'center',
  },
  lineaDeleteBtn: {
    width: 32,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 4,
  },

  // Líneas mobile
  lineaCard: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    padding: 10,
    marginBottom: SPACING.sm,
    backgroundColor: colors.bg,
    gap: 6,
  },
  lineaCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  lineaCardNum: {
    fontSize: typography.etiqueta.fontSize,
    fontFamily: fontFamily.regular, fontWeight: typography.cuerpo.fontWeight,
    color: colors.textMuted,
  },
  lineaCardRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  lineaCardField: {
    flex: 1,
  },
  lineaCalcSmall: {
    fontSize: fontSizes[12],
    fontFamily: fontFamily.regular, fontWeight: typography.cuerpo.fontWeight,
    color: colors.textStrong,
    paddingVertical: 6,
  },
  lineaCardTotal: {
    fontSize: fontSizes[12],
    fontFamily: fontFamily.medium, fontWeight: typography.nav.fontWeight,
    color: colors.textStrong,
    textAlign: 'right',
    paddingTop: 4,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },

  totalesWrap: {
    marginTop: 12,
    alignItems: 'flex-end',
  },

  // Pagos
  pagoRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: SPACING.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    gap: SPACING.sm,
  },
  pagoFecha: {
    fontSize: fontSizes[12],
    fontFamily: fontFamily.regular, fontWeight: typography.cuerpo.fontWeight,
    color: colors.textStrong,
  },
  pagoMeta: {
    fontSize: typography.etiqueta.fontSize,
    fontFamily: fontFamily.regular, fontWeight: typography.cuerpo.fontWeight,
    color: colors.textMuted,
  },
  pagoObs: {
    fontSize: typography.etiqueta.fontSize,
    fontFamily: fontFamily.regular, fontWeight: typography.cuerpo.fontWeight,
    color: colors.textMuted,
    fontStyle: 'italic',
  },
  pagoAutor: {
    fontSize: typography.etiqueta.fontSize,
    fontFamily: fontFamily.regular, fontWeight: typography.cuerpo.fontWeight,
    color: colors.textMuted,
    marginTop: 2,
  },
  pagoImporte: {
    fontSize: fontSizes[12],
    fontFamily: fontFamily.medium, fontWeight: typography.nav.fontWeight,
    color: colors.textStrong,
  },
  emptyText: {
    fontSize: fontSizes[12],
    fontFamily: fontFamily.regular, fontWeight: typography.cuerpo.fontWeight,
    color: colors.textMuted,
    textAlign: 'center',
    paddingVertical: 12,
  },

  // Audit
  adjuntoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    gap: SPACING.xs,
  },
  sustituirBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingVertical: 4,
    paddingHorizontal: 6,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.accent,
  },
  sustituirBtnText: { fontSize: typography.etiqueta.fontSize, fontFamily: fontFamily.regular, fontWeight: '600', color: colors.accent },
  adjuntoNombre: { fontSize: fontSizes[12], fontFamily: fontFamily.regular, fontWeight: typography.cuerpo.fontWeight, color: colors.textStrong },
  adjuntoMeta: { fontSize: typography.etiqueta.fontSize, fontFamily: fontFamily.regular, fontWeight: typography.cuerpo.fontWeight, color: colors.textMuted },

  auditRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  auditAction: {
    fontSize: fontSizes[12],
    fontFamily: fontFamily.regular, fontWeight: typography.cuerpo.fontWeight,
    color: colors.textStrong,
  },
  auditMeta: {
    fontSize: typography.etiqueta.fontSize,
    fontFamily: fontFamily.regular, fontWeight: typography.cuerpo.fontWeight,
    color: colors.textMuted,
  },
  auditDetail: {
    fontSize: typography.etiqueta.fontSize,
    fontFamily: fontFamily.regular, fontWeight: typography.cuerpo.fontWeight,
    color: colors.textPrimary,
    marginTop: 2,
  },

  // Modal
  modalOverlay: {
    flex: 1,
    backgroundColor: colors.overlay,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalContent: {
    backgroundColor: colors.surface,
    borderRadius: RADIO_MEDIO,
    padding: SPACING.lg,
    width: '100%',
    maxWidth: 520,
    maxHeight: '85%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  modalTitle: {
    fontSize: fontSizes[12],
    fontFamily: fontFamily.medium, fontWeight: typography.nav.fontWeight,
    color: colors.textStrong,
  },
  modalScroll: {
    maxHeight: 320,
    marginTop: 10,
  },
  productoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: SPACING.sm,
    paddingHorizontal: 4,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  productoNombre: {
    fontSize: fontSizes[12],
    fontFamily: fontFamily.regular, fontWeight: typography.cuerpo.fontWeight,
    color: colors.textStrong,
  },
  productoRef: {
    fontSize: typography.etiqueta.fontSize,
    fontFamily: fontFamily.regular, fontWeight: typography.cuerpo.fontWeight,
    color: colors.textMuted,
  },
  productoPrecio: {
    fontSize: fontSizes[12],
    fontFamily: fontFamily.regular, fontWeight: typography.cuerpo.fontWeight,
    color: colors.textStrong,
  },
});

/**
 * Ajustes para tablet y móvil (`layout.compacto`): zonas táctiles de 44 px, texto «cómodo»
 * y campos de 16 px (por debajo, Safari iOS hace zoom al enfocar). Se aplican encima de `styles`.
 */
export const tactil = StyleSheet.create({
  label: { fontSize: FONT.comodo.label },
  input: {
    minHeight: MIN_TOUCH,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    fontSize: fontSizes[16],
  },
  inputMultiline: { minHeight: MIN_TOUCH * 2 },
  /** Celdas de la tabla de líneas y campos pequeños de las tarjetas de línea. */
  inputLinea: {
    minHeight: MIN_TOUCH,
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.sm,
    fontSize: fontSizes[16],
  },
  boton: {
    minHeight: MIN_TOUCH,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
  },
  botonTexto: { fontSize: FONT.comodo.body },
  /** Botón de solo icono (borrar línea, acciones de adjunto). */
  iconoBoton: {
    width: MIN_TOUCH,
    height: MIN_TOUCH,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fila: { minHeight: MIN_TOUCH },
});
