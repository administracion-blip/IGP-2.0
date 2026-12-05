/**
 * Banca — importación de extractos bancarios y consulta de movimientos.
 *
 * Dos vistas sobre la misma pantalla:
 * - «Movimientos»: consulta filtrada por empresa/cuenta, rango de fechas y
 *   estado de conciliación. La API exige al menos uno de esos tres filtros, así
 *   que sin filtro no se lanza la petición: se invita a elegir uno.
 * - «Cargas»: histórico de ficheros importados y, al seleccionar uno, su detalle
 *   con incidencias, descuadres y el enlace al fichero original del banco.
 *
 * La conciliación con facturas no entra aquí: esta pantalla solo importa y
 * consulta.
 *
 * El estado y las peticiones viven en `useBanca`; los bloques visuales, en
 * `components/banca/`. La pantalla solo los ensambla.
 */

import { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { useLocalToast } from '../components/Toast';
import { useConfirmar } from '../hooks/useConfirmar';
import { useBanca } from '../hooks/useBanca';
import { BarraFiltrosBanca } from '../components/banca/BarraFiltrosBanca';
import { CabeceraBanca } from '../components/banca/CabeceraBanca';
import { CargaExtractoDetalle } from '../components/banca/CargaExtractoDetalle';
import { FiltrosCargas } from '../components/banca/FiltrosCargas';
import { FiltrosMovimientos } from '../components/banca/FiltrosMovimientos';
import { ImportarExtractoModal } from '../components/banca/ImportarExtractoModal';
import { PieMovimientos } from '../components/banca/PieMovimientos';
import { TablaCargas } from '../components/banca/TablaCargas';
import { TablaMovimientos } from '../components/banca/TablaMovimientos';
import { useBreakpoint } from '../hooks/useBreakpoint';

export default function BancaScreen() {
  const router = useRouter();
  const { shouldStackPanels } = useBreakpoint();
  const { show: mostrarToast, ToastView } = useLocalToast();
  const { confirmar, ConfirmarView } = useConfirmar();
  const [modalVisible, setModalVisible] = useState(false);

  const b = useBanca({ mostrarToast, confirmar });

  const volver = () => router.push('/');

  // --------------------------------------------------------------------- gates

  if (!b.puedeVer) {
    return (
      <View style={styles.center}>
        <MaterialIcons name="lock" size={48} color="#94a3b8" />
        <Text style={styles.sinPermisoTexto}>No tienes permiso para acceder a Banca</Text>
        <TouchableOpacity style={styles.volverLink} onPress={volver}>
          <MaterialIcons name="arrow-back" size={18} color="#0ea5e9" />
          <Text style={styles.volverLinkTexto}>Volver al inicio</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const enMovimientos = b.vista === 'movimientos';

  return (
    <View style={styles.container}>
      <CabeceraBanca
        vista={b.vista}
        onCambiarVista={b.setVista}
        puedeImportar={b.puedeImportar}
        onImportar={() => setModalVisible(true)}
        onVolver={volver}
      />

      <BarraFiltrosBanca
        vista={b.vista}
        cargando={enMovimientos ? b.movimientosCargando : b.cargasCargando}
        onRefrescar={() => (enMovimientos ? void b.cargarMovimientos() : void b.cargarCargas())}
        puedeImportar={b.puedeImportar}
        hayCargaSeleccionada={Boolean(b.cargaSeleccionada)}
        borrandoCarga={b.borrandoCarga}
        onBorrarCarga={() => void b.borrarCargaSeleccionada()}
      >
        {enMovimientos ? (
          <FiltrosMovimientos
            filtros={b.filtros}
            empresasOpciones={b.empresasOpciones}
            empresasCargando={b.empresasCargando}
            cuentasOpciones={b.cuentasOpciones}
            cuentasCargando={b.cargasCargando && b.cuentasOpciones.length <= 1}
            ibanManual={b.ibanManual}
            onIbanManualChange={b.setIbanManual}
            onAplicarIbanManual={b.aplicarIbanManual}
            hayFiltro={b.hayFiltro}
            onElegirEmpresa={b.elegirEmpresa}
            onElegirCuenta={b.elegirCuenta}
            onCambiarFiltros={b.cambiarFiltros}
            onAlternarPendientes={b.alternarPendientes}
            onLimpiar={b.limpiarFiltros}
          />
        ) : (
          <FiltrosCargas
            filtros={b.filtrosCargas}
            onCambiarFiltros={b.cambiarFiltrosCargas}
            onLimpiar={b.limpiarFiltrosCargas}
          />
        )}
      </BarraFiltrosBanca>

      {enMovimientos ? (
        <>
          <TablaMovimientos
            movimientos={b.movimientosFiltrados}
            loading={b.movimientosCargando}
            error={b.movimientosError}
            onRetry={() => void b.cargarMovimientos()}
            busqueda={b.busquedaMovimientos}
            onBusquedaChange={b.setBusquedaMovimientos}
            filaSeleccionada={b.filaMovimiento}
            onSeleccionarFila={b.setFilaMovimiento}
            hayFiltro={b.hayFiltro}
            onVolver={volver}
          />
          <PieMovimientos
            cantidad={b.movimientosFiltrados.length}
            totales={b.totales}
            cursor={b.cursor}
            masCargando={b.masCargando}
            hayFiltro={b.hayFiltro}
            onCargarMas={() => void b.cargarMovimientos(b.cursor)}
          />
        </>
      ) : (
        <TablaCargas
          cargas={b.cargasFiltradas}
          formatos={b.formatos}
          loading={b.cargasCargando}
          error={b.cargasError}
          onRetry={() => void b.cargarCargas()}
          busqueda={b.busquedaCargas}
          onBusquedaChange={b.setBusquedaCargas}
          filaSeleccionada={b.filaCarga}
          onSeleccionarFila={b.setFilaCarga}
          puedeImportar={b.puedeImportar}
          hayCargaSeleccionada={Boolean(b.cargaSeleccionada)}
          borrandoCarga={b.borrandoCarga}
          onBorrarCarga={() => void b.borrarCargaSeleccionada()}
          onVolver={volver}
          panelDetalle={
            // Apilado (móvil/tablet vertical) el detalle empuja la tabla hacia
            // arriba: ahí solo se muestra cuando hay una carga elegida.
            !shouldStackPanels || b.filaCarga != null ? (
              <CargaExtractoDetalle
                carga={b.detalle}
                formatos={b.formatos}
                urlOriginal={b.detalleUrl}
                cargando={b.detalleCargando}
                error={b.detalleError}
                onReintentar={
                  b.hashSeleccionado ? () => void b.cargarDetalle(b.hashSeleccionado) : undefined
                }
                onCargaActualizada={b.trasAsignarCuenta}
                vacioTexto="Selecciona una carga para ver sus cuentas, descuadres e incidencias."
              />
            ) : undefined
          }
        />
      )}

      {b.puedeImportar ? (
        <ImportarExtractoModal
          visible={modalVisible}
          formatos={b.formatos}
          formatosCargando={b.formatosCargando}
          onClose={() => setModalVisible(false)}
          onImportado={b.trasImportar}
        />
      ) : null}

      {ToastView}
      {ConfirmarView}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#e2e8f0' },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    padding: 24,
    backgroundColor: '#e2e8f0',
  },
  sinPermisoTexto: { fontSize: 13, color: '#64748b', textAlign: 'center' },
  volverLink: { flexDirection: 'row', alignItems: 'center', gap: 6, padding: 8 },
  volverLinkTexto: { fontSize: 12, color: '#0ea5e9', fontWeight: '600' },
});
