import { useState } from 'react';
import { Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import type { EstadoCierresTeoricos } from '../../../hooks/useCierresTeoricos';
import {
  colors,
  fontFamily,
  fontSizes,
  inputCursorProps,
  inputCursorStyle,
  radius,
  MIN_TOUCH,
  SPACING,
} from '../../../constants/theme';
import { InputFecha } from '../../InputFecha';
import { SelectorDesplegable } from '../../SelectorDesplegable';
import { Boton } from '../../ui/Boton';
import { VentanaCierres } from './VentanaCierres';
import { formatBusinessDayLabel, formatMoneda, getBusinessDay, fechaIsoValida } from './modelo';

// ─── Sincronizar ───

type PropsSync = Pick<
  EstadoCierresTeoricos,
  | 'showSyncModal'
  | 'setShowSyncModal'
  | 'syncFechaDesde'
  | 'setSyncFechaDesde'
  | 'syncFechaHasta'
  | 'setSyncFechaHasta'
  | 'syncing'
  | 'syncRangoFechas'
>;

/** Ventana de Sincronizar: elige el rango; el avance se ve en el aviso de arriba. */
export function ModalSincronizarCierres(p: PropsSync) {
  const [aviso, setAviso] = useState<string | null>(null);

  const lanzar = () => {
    const desde = p.syncFechaDesde.trim();
    const hasta = p.syncFechaHasta.trim();
    if (!fechaIsoValida(desde) || !fechaIsoValida(hasta)) {
      setAviso('Indica las dos fechas.');
      return;
    }
    if (desde > hasta) {
      setAviso('«Desde» no puede ser posterior a «Hasta».');
      return;
    }
    setAviso(null);
    p.setShowSyncModal(false);
    void p.syncRangoFechas(desde, hasta);
  };

  return (
    <VentanaCierres
      visible={p.showSyncModal}
      onCerrar={() => { setAviso(null); p.setShowSyncModal(false); }}
      titulo="Sincronizar cierres"
      subtitulo="Actualiza los datos desde Ágora entre las fechas seleccionadas."
      pie={
        <>
          <Boton titulo="Cerrar" variante="secundario" onPress={() => { setAviso(null); p.setShowSyncModal(false); }} />
          <Boton
            titulo="Sincronizar"
            onPress={lanzar}
            disabled={p.syncing}
            cargando={p.syncing}
            icono={<MaterialIcons name="sync" size={18} color={colors.surface} />}
          />
        </>
      }
    >
      <Text style={styles.etiqueta}>Fecha desde</Text>
      <InputFecha valueIso={p.syncFechaDesde} onChangeIso={p.setSyncFechaDesde} placeholder="dd/mm/aaaa" style={styles.fecha} editable={!p.syncing} />
      <Text style={styles.etiqueta}>Fecha hasta</Text>
      <InputFecha valueIso={p.syncFechaHasta} onChangeIso={p.setSyncFechaHasta} placeholder="dd/mm/aaaa" style={styles.fecha} editable={!p.syncing} />
      {aviso ? <Text style={styles.error} accessibilityRole="alert">{aviso}</Text> : null}
      <Text style={styles.ayuda}>
        Puedes cerrar este cuadro: la sincronización continúa en segundo plano y verás el progreso arriba.
      </Text>
    </VentanaCierres>
  );
}

// ─── Añadir / Editar ───

type PropsForm = Pick<
  EstadoCierresTeoricos,
  | 'showFormModal'
  | 'setShowFormModal'
  | 'editingItem'
  | 'formError'
  | 'saving'
  | 'formBusinessDay'
  | 'setFormBusinessDay'
  | 'formLocal'
  | 'setFormLocal'
  | 'formPosId'
  | 'setFormPosId'
  | 'setFormPosName'
  | 'formNumber'
  | 'setFormNumber'
  | 'formPayments'
  | 'setFormPayments'
  | 'formPaymentMethods'
  | 'formTotalGross'
  | 'saleCentersPorLocal'
  | 'localesPermitidos'
  | 'handleSaveForm'
>;

/** Ventana de Añadir o Editar un cierre. */
export function ModalFormCierre(p: PropsForm) {
  const cerrar = () => { if (!p.saving) p.setShowFormModal(false); };
  const editando = !!p.editingItem;

  return (
    <VentanaCierres
      visible={p.showFormModal}
      onCerrar={cerrar}
      titulo={editando ? 'Editar cierre' : 'Añadir cierre'}
      pie={
        <>
          <Boton titulo="Cancelar" variante="secundario" onPress={cerrar} disabled={p.saving} />
          <Boton titulo="Guardar" onPress={p.handleSaveForm} disabled={p.saving} cargando={p.saving} />
        </>
      }
    >
      <ScrollView style={styles.scrollForm} contentContainerStyle={styles.cuerpoForm} showsVerticalScrollIndicator>
        {p.formError ? <Text style={styles.error} accessibilityRole="alert">{p.formError}</Text> : null}

        <Text style={styles.etiqueta}>Fecha negocio</Text>
        <InputFecha valueIso={p.formBusinessDay} onChangeIso={p.setFormBusinessDay} placeholder="dd/mm/aaaa" style={styles.fecha} editable={!p.saving} />

        <Text style={styles.etiqueta}>Local</Text>
        <SelectorDesplegable
          icono="store"
          iconoLista="store"
          tituloLista="Selecciona un local"
          placeholder="Selecciona un local"
          disabled={editando}
          buscador
          buscadorPlaceholder="Buscar local…"
          valorId={p.formLocal}
          opciones={p.localesPermitidos.map((loc) => ({
            id: loc.code,
            titulo: loc.nombre || loc.code || '—',
            icono: 'store' as const,
          }))}
          onSeleccionar={(code) => p.setFormLocal(code)}
        />

        <Text style={styles.etiqueta}>TPV</Text>
        <SelectorDesplegable
          icono="point-of-sale"
          iconoLista="point-of-sale"
          tituloLista="Selecciona un TPV"
          placeholder={
            !p.formLocal
              ? 'Selecciona un local primero'
              : p.saleCentersPorLocal.length === 0
                ? 'No hay TPVs activos para este local'
                : 'Selecciona un TPV'
          }
          disabled={editando || !p.formLocal}
          vacioTexto="No hay TPVs activos para este local."
          valorId={p.formPosId}
          opciones={[
            { id: '', titulo: 'Ninguno' },
            ...p.saleCentersPorLocal.map((sc) => {
              const id = sc.Id != null ? String(sc.Id) : '';
              const nombre = String(sc.Nombre ?? '').trim() || id || '—';
              return { id, titulo: `${nombre} (${id})`, icono: 'point-of-sale' as const };
            }),
          ]}
          onSeleccionar={(id) => {
            if (!id) { p.setFormPosId(''); p.setFormPosName(''); return; }
            const sc = p.saleCentersPorLocal.find((s) => String(s.Id) === id);
            p.setFormPosId(id);
            p.setFormPosName(String(sc?.Nombre ?? '').trim() || id);
          }}
        />

        <Text style={styles.etiqueta}>Número</Text>
        <TextInput
          style={[styles.input, Platform.OS === 'web' ? (inputCursorStyle as object) : null]}
          value={p.formNumber}
          onChangeText={p.setFormNumber}
          placeholder="1"
          placeholderTextColor={colors.textMuted}
          editable={!p.saving && !editando}
          accessibilityLabel="Número de cierre"
          {...inputCursorProps}
        />

        <Text style={styles.etiqueta}>Formas de pago (€)</Text>
        {p.formPaymentMethods.map((metodo) => (
          <View key={metodo} style={styles.filaPago}>
            <Text style={styles.nombrePago}>{metodo}</Text>
            <TextInput
              style={[styles.input, styles.inputPago, Platform.OS === 'web' ? (inputCursorStyle as object) : null]}
              value={p.formPayments[metodo] ?? ''}
              onChangeText={(t) => p.setFormPayments((prev) => ({ ...prev, [metodo]: t }))}
              placeholder="0"
              placeholderTextColor={colors.textMuted}
              keyboardType="decimal-pad"
              editable={!p.saving}
              accessibilityLabel={`Importe de ${metodo}`}
              {...inputCursorProps}
            />
          </View>
        ))}
        <View style={styles.filaTotal}>
          <Text style={styles.etiquetaTotal}>Total facturado</Text>
          <Text style={styles.valorTotal}>{formatMoneda(p.formTotalGross)}</Text>
        </View>
      </ScrollView>
    </VentanaCierres>
  );
}

// ─── Borrar ───

type PropsBorrar = Pick<
  EstadoCierresTeoricos,
  | 'showDeleteModal'
  | 'setShowDeleteModal'
  | 'deletingItems'
  | 'setDeletingItems'
  | 'agoraCodeToNombre'
  | 'formError'
  | 'saving'
  | 'handleDelete'
>;

/** Ventana de confirmación de borrado (uno o varios cierres). */
export function ModalBorrarCierre(p: PropsBorrar) {
  const cerrar = () => {
    if (p.saving) return;
    p.setShowDeleteModal(false);
    p.setDeletingItems([]);
  };
  const [uno] = p.deletingItems;
  const pregunta = p.deletingItems.length === 0
    ? ''
    : p.deletingItems.length === 1
      ? `¿Eliminar el registro de ${p.agoraCodeToNombre[String(uno.PK ?? uno.pk ?? '')] ?? uno.PK} del ${formatBusinessDayLabel(getBusinessDay(uno))}?`
      : `¿Eliminar ${p.deletingItems.length} registros seleccionados? Esta acción no se puede deshacer.`;

  return (
    <VentanaCierres
      visible={p.showDeleteModal}
      onCerrar={cerrar}
      titulo={p.deletingItems.length > 1 ? 'Eliminar cierres' : 'Eliminar cierre'}
      subtitulo={pregunta}
      pie={
        <>
          <Boton titulo="Cancelar" variante="secundario" onPress={cerrar} disabled={p.saving} />
          <Boton titulo="Eliminar" variante="peligro" onPress={p.handleDelete} disabled={p.saving} cargando={p.saving} />
        </>
      }
    >
      {p.formError ? <Text style={styles.error} accessibilityRole="alert">{p.formError}</Text> : null}
    </VentanaCierres>
  );
}

const styles = StyleSheet.create({
  etiqueta: { fontSize: fontSizes[13], fontWeight: '600', color: colors.textSecondary },
  // 16 px: por debajo, Safari en iPhone amplía la página al enfocar el campo.
  fecha: { fontSize: fontSizes[16], minHeight: MIN_TOUCH, paddingHorizontal: SPACING.sm },
  input: {
    minHeight: MIN_TOUCH,
    paddingHorizontal: SPACING.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    color: colors.textStrong,
    fontFamily: fontFamily.regular,
    fontSize: fontSizes[16],
  },
  ayuda: { fontSize: fontSizes[13], color: colors.textSecondary },
  error: { fontSize: fontSizes[13], color: colors.danger },
  scrollForm: { maxHeight: 460 },
  cuerpoForm: { gap: SPACING.sm, paddingBottom: SPACING.xs },
  filaPago: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md },
  nombrePago: { flex: 1, fontSize: fontSizes[14], color: colors.textPrimary },
  inputPago: { width: 120, textAlign: 'right', fontVariant: ['tabular-nums'] },
  filaTotal: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: SPACING.xs,
    paddingTop: SPACING.sm,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  etiquetaTotal: { fontSize: fontSizes[14], fontWeight: '600', color: colors.textStrong },
  valorTotal: { fontSize: fontSizes[16], fontWeight: '700', color: colors.textStrong, fontVariant: ['tabular-nums'] },
});
