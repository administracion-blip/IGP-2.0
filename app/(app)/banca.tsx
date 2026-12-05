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
 * Escritorio y tablet: filtros y tabla (con el detalle de la carga a un lado). Móvil:
 * filtros apilados, tarjetas en lugar de tabla (el detalle de una carga se abre dentro
 * de su tarjeta) y «Importar extracto» fijo al pie.
 *
 * La conciliación con facturas no entra aquí: esta pantalla solo importa y
 * consulta.
 *
 * El estado y las peticiones viven en `useBanca`; los bloques visuales, en
 * `components/banca/`. La pantalla solo los ensambla.
 */

import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { useLocalToast } from '../components/Toast';
import { useAuth } from '../contexts/AuthContext';
import { useConfirmar } from '../hooks/useConfirmar';
import { useBanca } from '../hooks/useBanca';
import { BarraFiltrosBanca } from '../components/banca/BarraFiltrosBanca';
import { CabeceraBanca } from '../components/banca/CabeceraBanca';
import { CargaExtractoDetalle } from '../components/banca/CargaExtractoDetalle';
import { FiltrosCargas } from '../components/banca/FiltrosCargas';
import { FiltrosMovimientos } from '../components/banca/FiltrosMovimientos';
import { ImportarExtractoModal } from '../components/banca/ImportarExtractoModal';
import { ListaCargasMovil } from '../components/banca/ListaCargasMovil';
import { ListaMovimientosMovil } from '../components/banca/ListaMovimientosMovil';
import { PieMovimientos } from '../components/banca/PieMovimientos';
import { TablaCargas } from '../components/banca/TablaCargas';
import { TablaMovimientos } from '../components/banca/TablaMovimientos';
import { BarraFijaInferior } from '../components/ui/BarraFijaInferior';
import { Boton } from '../components/ui/Boton';
import { EstadoVacio } from '../components/ui/EstadoVacio';
import { Skeleton } from '../components/ui/Skeleton';
import { Tarjeta } from '../components/ui/Tarjeta';
import { useBreakpoint } from '../hooks/useBreakpoint';
import { colors, MIN_TOUCH, SPACING } from '../constants/theme';

export default function BancaScreen() {
  const router = useRouter();
  const { isPhone, shouldStackPanels } = useBreakpoint();
  const { user, permisosStatus } = useAuth();
  const { show: mostrarToast, ToastView } = useLocalToast();
  const { confirmar, ConfirmarView } = useConfirmar();
  const [modalVisible, setModalVisible] = useState(false);

  const b = useBanca({ mostrarToast, confirmar });

  const volver = () => router.push('/');

  // --------------------------------------------------------------------- gates

  // Mientras los permisos no han cargado (y no es administrador) no se decide nada:
  // evita mostrar «sin permiso» un instante a quien sí lo tiene.
  const permisoPendiente = !!user && user.Rol !== 'Administrador' && permisosStatus !== 'loaded';
  if (permisoPendiente) {
    return (
      <View style={[styles.pagina, isPhone && styles.paginaMovil]}>
        <Skeleton ancho="40%" alto={28} />
        <Skeleton alto={MIN_TOUCH} />
        <Skeleton alto={MIN_TOUCH} />
        <Skeleton alto={MIN_TOUCH * 4} />
      </View>
    );
  }

  if (!b.puedeVer) {
    return (
      <View style={[styles.pagina, isPhone && styles.paginaMovil]}>
        <Tarjeta>
          <EstadoVacio
            icon="lock-outline"
            mensaje="No tienes permiso para acceder a Banca."
            accion={<Boton titulo="Volver al inicio" variante="texto" onPress={volver} />}
          />
        </Tarjeta>
      </View>
    );
  }

  const enMovimientos = b.vista === 'movimientos';
  // Sin filtro no hay petición: en lugar de una tabla vacía se invita a elegir uno.
  const invitarAFiltrar = enMovimientos && !b.hayFiltro && !b.movimientosCargando && !b.movimientosError;

  // ------------------------------------------------------- piezas compartidas

  const cabecera = (
    <CabeceraBanca
      vista={b.vista}
      onCambiarVista={b.setVista}
      // En móvil «Importar extracto» va fijo al pie, no en la cabecera.
      puedeImportar={b.puedeImportar && !isPhone}
      onImportar={() => setModalVisible(true)}
      onVolver={volver}
    />
  );

  const filtros = (
    <BarraFiltrosBanca
      cargando={enMovimientos ? b.movimientosCargando : b.cargasCargando}
      onRefrescar={() => (enMovimientos ? void b.cargarMovimientos() : void b.cargarCargas())}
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
  );

  const detalle = (sinScroll: boolean) => (
    <CargaExtractoDetalle
      carga={b.detalle}
      formatos={b.formatos}
      urlOriginal={b.detalleUrl}
      cargando={b.detalleCargando}
      error={b.detalleError}
      onReintentar={b.hashSeleccionado ? () => void b.cargarDetalle(b.hashSeleccionado) : undefined}
      onCargaActualizada={b.trasAsignarCuenta}
      vacioTexto="Selecciona una carga para ver sus cuentas, descuadres e incidencias."
      sinScroll={sinScroll}
    />
  );

  const modales = (
    <>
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
    </>
  );

  // --------------------------------------------------------------------- móvil

  if (isPhone) {
    const mostrarPie = enMovimientos && b.hayFiltro && !b.movimientosCargando && !b.movimientosError;
    return (
      <View style={styles.pantalla}>
        <ScrollView
          style={styles.pantalla}
          contentContainerStyle={[styles.paginaMovil, styles.paginaMovilScroll]}
          keyboardShouldPersistTaps="handled"
        >
          {cabecera}
          {filtros}
          {enMovimientos ? (
            <>
              <ListaMovimientosMovil
                movimientos={b.movimientosFiltrados}
                loading={b.movimientosCargando}
                error={b.movimientosError}
                onRetry={() => void b.cargarMovimientos()}
                busqueda={b.busquedaMovimientos}
                onBusquedaChange={b.setBusquedaMovimientos}
                hayFiltro={b.hayFiltro}
              />
              {mostrarPie ? (
                <Tarjeta elevada>
                  <PieMovimientos
                    sinBorde
                    cantidad={b.movimientosFiltrados.length}
                    totales={b.totales}
                    cursor={b.cursor}
                    masCargando={b.masCargando}
                    hayFiltro={b.hayFiltro}
                    onCargarMas={() => void b.cargarMovimientos(b.cursor)}
                  />
                </Tarjeta>
              ) : null}
            </>
          ) : (
            <ListaCargasMovil
              cargas={b.cargasFiltradas}
              formatos={b.formatos}
              loading={b.cargasCargando}
              error={b.cargasError}
              onRetry={() => void b.cargarCargas()}
              busqueda={b.busquedaCargas}
              onBusquedaChange={b.setBusquedaCargas}
              hayFiltros={Boolean(b.filtrosCargas.estado || b.filtrosCargas.desde || b.filtrosCargas.hasta)}
              filaSeleccionada={b.filaCarga}
              onSeleccionarFila={b.setFilaCarga}
              puedeImportar={b.puedeImportar}
              borrandoCarga={b.borrandoCarga}
              onBorrarCarga={() => void b.borrarCargaSeleccionada()}
              detalle={detalle(true)}
            />
          )}
        </ScrollView>

        {b.puedeImportar ? (
          <BarraFijaInferior>
            <Boton
              titulo="Importar extracto"
              anchoCompleto
              onPress={() => setModalVisible(true)}
              icono={<MaterialIcons name="cloud-upload" size={18} color={colors.surface} />}
            />
          </BarraFijaInferior>
        ) : null}
        {modales}
      </View>
    );
  }

  // ------------------------------------------------------- escritorio y tablet

  return (
    <View style={styles.pagina}>
      {cabecera}
      {filtros}

      <Tarjeta style={styles.tarjetaTabla}>
        {enMovimientos ? (
          <>
            {invitarAFiltrar ? (
              <EstadoVacio
                icon="account-balance"
                mensaje="Elige una empresa, una cuenta o marca «Sin conciliar» para consultar movimientos."
              />
            ) : null}
            {/* La tabla sigue montada aunque no se vea, para conservar sus anchos y su búsqueda. */}
            <View style={invitarAFiltrar ? styles.oculto : styles.tablaYPie}>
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
            </View>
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
              // Apilado (tablet vertical) el detalle empuja la tabla hacia arriba:
              // ahí solo se muestra cuando hay una carga elegida.
              !shouldStackPanels || b.filaCarga != null ? detalle(false) : undefined
            }
          />
        )}
      </Tarjeta>

      {modales}
    </View>
  );
}

const styles = StyleSheet.create({
  // Fondo propio: sin él se ve el gris por defecto de React Navigation, no `colors.bg`.
  pantalla: { flex: 1, backgroundColor: colors.bg },
  pagina: { flex: 1, backgroundColor: colors.bg, padding: SPACING.lg, gap: SPACING.lg },
  paginaMovil: { padding: SPACING.md, gap: SPACING.md },
  // La barra «Importar extracto» va fuera del scroll: aquí solo se deja aire al final de la lista.
  paginaMovilScroll: { paddingBottom: SPACING.xl },
  tarjetaTabla: { flex: 1, minHeight: 320, zIndex: 1 },
  tablaYPie: { flex: 1, minHeight: 0, gap: SPACING.md },
  oculto: { display: 'none' },
});
