/**
 * Cajas — Cierres teóricos (ventas por local y TPV según Ágora).
 *
 * La pantalla solo compone bloques:
 *  - estado, filtros y acciones: `useCierresTeoricos`;
 *  - descargas Excel/PDF: `useCierresTeoricosExportes`;
 *  - bloques visuales: `app/components/cajas/cierres-teoricos/`.
 *
 * Escritorio y tablet: panel de filtros y tabla. Móvil: fila resumen que abre la hoja de
 * filtros, tarjetas por cierre, barra inferior con las filas marcadas y botón «+».
 *
 * La carga pide al servidor solo el rango Desde/Hasta (por defecto, los dos meses en curso).
 */
import { useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useCierresTeoricos } from '../../hooks/useCierresTeoricos';
import { useCierresTeoricosExportes } from '../../hooks/useCierresTeoricosExportes';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { colors, fontSizes, SPACING } from '../../constants/theme';
import { Boton } from '../../components/ui/Boton';
import { EstadoVacio } from '../../components/ui/EstadoVacio';
import { MensajeHoras } from '../../components/rrhh/horas-facturacion/MensajeHoras';
import { AvisoSincronizacion } from '../../components/cajas/cierres-teoricos/AvisoSincronizacion';
import { CabeceraCierres } from '../../components/cajas/cierres-teoricos/CabeceraCierres';
import {
  BarraSeleccionMovil,
  BotonAnadirMovil,
  FiltrosCierresMovil,
} from '../../components/cajas/cierres-teoricos/ControlesMovilCierres';
import { FiltrosCierres } from '../../components/cajas/cierres-teoricos/FiltrosCierres';
import { ListaCierresMovil } from '../../components/cajas/cierres-teoricos/ListaCierresMovil';
import { ModalBorrarCierre, ModalFormCierre, ModalSincronizarCierres } from '../../components/cajas/cierres-teoricos/ModalesCierres';
import { ResumenCierres } from '../../components/cajas/cierres-teoricos/ResumenCierres';
import { TablaCierres } from '../../components/cajas/cierres-teoricos/TablaCierres';
import {
  formatBusinessDayLabel,
  resumenFiltrosCierres,
  resumenLocalesCierres,
} from '../../components/cajas/cierres-teoricos/modelo';

export default function CierresTeoricosScreen() {
  const router = useRouter();
  const { isPhone } = useBreakpoint();
  const c = useCierresTeoricos();
  const ex = useCierresTeoricosExportes({
    closeoutsFiltrados: c.closeoutsFiltrados,
    paymentCols: c.paymentCols,
    getValorCelda: c.getValorCelda,
    totalFacturado: c.totalFacturado,
  });
  /** Alto de la barra inferior de móvil: el botón «+» se coloca justo encima. */
  const [alturaBarra, setAlturaBarra] = useState(0);

  // Pantalla completa solo en la primera carga; al cambiar fechas o locales, el resto sigue usable.
  if (c.loading && !c.primeraCargaHecha) {
    return (
      <View style={styles.centrada}>
        <ActivityIndicator size="large" color={colors.accent} />
        <Text style={styles.textoCarga}>Cargando cierres…</Text>
      </View>
    );
  }

  if (c.error && !c.primeraCargaHecha) {
    return (
      <View style={styles.centrada}>
        <EstadoVacio
          icon="error-outline"
          mensaje={c.error}
          accion={<Boton titulo="Reintentar" onPress={c.reintentar} />}
        />
      </View>
    );
  }

  const rangoTexto = `${formatBusinessDayLabel(c.filtroFechaDesde)} al ${formatBusinessDayLabel(c.filtroFechaHasta)}`;
  const nMarcados = c.selectedRowIds.length > 0 ? c.selectedRowIds.length : c.hayFilasMarcadas ? 1 : 0;
  const filtrosExtra =
    (c.filtroBusquedaInput.trim() ? 1 : 0) + (c.filtroTpvIds.size > 0 ? 1 : 0) + (c.filtroDiasSemana.size > 0 ? 1 : 0);
  const resumenFiltros = resumenFiltrosCierres(
    c.filtroFechaDesde,
    c.filtroFechaHasta,
    resumenLocalesCierres(c.filtroLocales, c.localesPermitidos.length, c.agoraCodeToNombre),
    filtrosExtra,
  );

  const propsFiltros = {
    localesPermitidos: c.localesPermitidos,
    agoraCodeToNombre: c.agoraCodeToNombre,
    filtroLocales: c.filtroLocales,
    setFiltroLocales: c.setFiltroLocales,
    filtroLocal: c.filtroLocal,
    filtroFechaDesde: c.filtroFechaDesde,
    setFiltroFechaDesde: c.setFiltroFechaDesde,
    filtroFechaHasta: c.filtroFechaHasta,
    setFiltroFechaHasta: c.setFiltroFechaHasta,
    rangoError: c.rangoError,
    filtroTpvIds: c.filtroTpvIds,
    toggleFiltroTpv: c.toggleFiltroTpv,
    saleCentersPorFiltroLocal: c.saleCentersPorFiltroLocal,
    filtroDiasSemana: c.filtroDiasSemana,
    toggleFiltroDiaSemana: c.toggleFiltroDiaSemana,
    filtroBusquedaInput: c.filtroBusquedaInput,
    setFiltroBusquedaInput: c.setFiltroBusquedaInput,
    soloConFacturacion: c.soloConFacturacion,
    setSoloConFacturacion: c.setSoloConFacturacion,
    limpiarFiltrosPanel: c.limpiarFiltrosPanel,
  };

  const cabecera = (
    <CabeceraCierres
      onVolver={() => router.back()}
      filtroAbierto={c.showFilterPanel}
      onAlternarFiltro={() => c.setShowFilterPanel(!c.showFilterPanel)}
      resumenFiltros={resumenFiltros}
      puedeSincronizar={c.puedeSincronizar}
      sincronizando={c.syncing}
      onSincronizar={() => c.setShowSyncModal(true)}
      menuAbierto={ex.menuAbierto}
      onAlternarMenu={() => ex.setMenuAbierto((o) => !o)}
      onExcel={ex.exportarExcel}
      onPdf={ex.exportarPdf}
      sinDatos={c.closeoutsFiltrados.length === 0}
    />
  );

  const avisos = (
    <>
      {c.syncing ? (
        <AvisoSincronizacion
          progreso={c.syncProgress}
          diaActual={c.syncCurrentDay}
          diasTotales={c.syncTotalDays}
          segundosTranscurridos={c.syncElapsedSeconds}
          segundosRestantes={c.syncEstimatedRemainingSeconds}
        />
      ) : null}
      {!c.showFilterPanel && c.rangoError ? <MensajeHoras tono="warning">{c.rangoError}</MensajeHoras> : null}
      {c.error ? (
        <MensajeHoras tono="danger" accion={{ titulo: 'Reintentar', onPress: c.reintentar }}>
          {c.error}
        </MensajeHoras>
      ) : null}
    </>
  );

  const resumen = (
    <ResumenCierres
      totalFacturado={c.totalFacturado}
      registros={c.totalCount}
      ultimaActualizacionIso={c.ultimaActualizacionIso}
      rangoTexto={rangoTexto}
      porDiaSemana={c.resumenDiaSemana}
    />
  );

  const modales = (
    <>
      <ModalSincronizarCierres
        showSyncModal={c.showSyncModal}
        setShowSyncModal={c.setShowSyncModal}
        syncFechaDesde={c.syncFechaDesde}
        setSyncFechaDesde={c.setSyncFechaDesde}
        syncFechaHasta={c.syncFechaHasta}
        setSyncFechaHasta={c.setSyncFechaHasta}
        syncing={c.syncing}
        syncRangoFechas={c.syncRangoFechas}
      />
      <ModalFormCierre
        showFormModal={c.showFormModal}
        setShowFormModal={c.setShowFormModal}
        editingItem={c.editingItem}
        formError={c.formError}
        saving={c.saving}
        formBusinessDay={c.formBusinessDay}
        setFormBusinessDay={c.setFormBusinessDay}
        formLocal={c.formLocal}
        setFormLocal={c.setFormLocal}
        formPosId={c.formPosId}
        setFormPosId={c.setFormPosId}
        setFormPosName={c.setFormPosName}
        formNumber={c.formNumber}
        setFormNumber={c.setFormNumber}
        formPayments={c.formPayments}
        setFormPayments={c.setFormPayments}
        formPaymentMethods={c.formPaymentMethods}
        formTotalGross={c.formTotalGross}
        saleCentersPorLocal={c.saleCentersPorLocal}
        localesPermitidos={c.localesPermitidos}
        handleSaveForm={c.handleSaveForm}
      />
      <ModalBorrarCierre
        showDeleteModal={c.showDeleteModal}
        setShowDeleteModal={c.setShowDeleteModal}
        deletingItems={c.deletingItems}
        setDeletingItems={c.setDeletingItems}
        agoraCodeToNombre={c.agoraCodeToNombre}
        formError={c.formError}
        saving={c.saving}
        handleDelete={c.handleDelete}
      />
      {c.confirmarVista}
    </>
  );

  if (isPhone) {
    return (
      <View style={styles.pantalla}>
        <ScrollView
          style={styles.pantalla}
          contentContainerStyle={[styles.paginaMovil, styles.pieMovil]}
          keyboardShouldPersistTaps="handled"
        >
          {/* Por encima del resto: el menú «Descargar» se abre sobre las tarjetas. */}
          <View style={styles.cabecera}>{cabecera}</View>
          {avisos}
          {resumen}
          <ListaCierresMovil
            columnas={c.columnas}
            paginatedList={c.paginatedList}
            getValorCelda={c.getValorCelda}
            selectedRowIds={c.selectedRowIds}
            toggleRowSelected={c.toggleRowSelected}
            toggleSelectAllOnPage={c.toggleSelectAllOnPage}
            totalCount={c.totalCount}
            totalPages={c.totalPages}
            effectivePage={c.effectivePage}
            setCurrentPage={c.setCurrentPage}
            loading={c.loading}
            hayCargados={c.closeoutsPermitidos.length > 0}
          />
        </ScrollView>

        {nMarcados > 0 ? (
          <BarraSeleccionMovil
            seleccionados={nMarcados}
            puedeEditar={c.puedeEditar}
            puedeBorrar={c.puedeBorrar}
            puedeAbrirEdicion={!!c.itemAEditar}
            ocupado={c.shiftSaving}
            onEditar={c.openEditModal}
            onRetroceder={c.handleBulkShiftDayBack}
            onBorrar={c.openDeleteModal}
            onAltura={setAlturaBarra}
          />
        ) : null}
        {c.puedeCrear ? (
          <BotonAnadirMovil onPress={c.openAddModal} alturaBarra={nMarcados > 0 ? alturaBarra : 0} />
        ) : null}

        <FiltrosCierresMovil
          {...propsFiltros}
          visible={c.showFilterPanel}
          onCerrar={() => c.setShowFilterPanel(false)}
          totalCount={c.totalCount}
        />
        {modales}
      </View>
    );
  }

  return (
    <ScrollView style={styles.pantalla} contentContainerStyle={styles.pagina} keyboardShouldPersistTaps="handled">
      {/* Por encima de los filtros: el menú «Descargar» se abre sobre ellos. */}
      <View style={styles.cabecera}>{cabecera}</View>
      {avisos}
      {c.showFilterPanel ? <FiltrosCierres {...propsFiltros} /> : null}
      {resumen}

      <TablaCierres
        columnas={c.columnas}
        paymentCols={c.paymentCols}
        paginatedList={c.paginatedList}
        getValorCelda={c.getValorCelda}
        selectedRowKey={c.selectedRowKey}
        selectedRowIds={c.selectedRowIds}
        hayFilasMarcadas={c.hayFilasMarcadas}
        itemAEditar={c.itemAEditar}
        handleRowPress={c.handleRowPress}
        toggleRowSelected={c.toggleRowSelected}
        toggleSelectAllOnPage={c.toggleSelectAllOnPage}
        openAddModal={c.openAddModal}
        openEditModal={c.openEditModal}
        openDeleteModal={c.openDeleteModal}
        handleBulkShiftDayBack={c.handleBulkShiftDayBack}
        shiftSaving={c.shiftSaving}
        puedeCrear={c.puedeCrear}
        puedeEditar={c.puedeEditar}
        puedeBorrar={c.puedeBorrar}
        totalCount={c.totalCount}
        totalPages={c.totalPages}
        effectivePage={c.effectivePage}
        setCurrentPage={c.setCurrentPage}
        loading={c.loading}
        hayCargados={c.closeoutsPermitidos.length > 0}
      />

      {modales}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  // Fondo propio: sin él se ve el gris por defecto de React Navigation, no `colors.bg`.
  pantalla: { flex: 1, backgroundColor: colors.bg },
  pagina: { padding: SPACING.lg, gap: SPACING.lg, paddingBottom: SPACING.xl * 2 },
  paginaMovil: { padding: SPACING.md, gap: SPACING.md },
  // Deja sitio al botón «+» y a la barra de filas marcadas, que flotan sobre el final de la lista.
  pieMovil: { paddingBottom: SPACING.xl * 3 },
  centrada: { flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center', gap: SPACING.md, padding: SPACING.lg },
  textoCarga: { fontSize: fontSizes[14], color: colors.textSecondary },
  cabecera: { position: 'relative', zIndex: 300 },
});
