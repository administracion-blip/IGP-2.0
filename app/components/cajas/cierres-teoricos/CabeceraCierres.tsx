import { StyleSheet, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useBreakpoint } from '../../../hooks/useBreakpoint';
import { colors, statusColors, SPACING } from '../../../constants/theme';
import { Boton } from '../../ui/Boton';
import { CabeceraPagina } from '../../ui/CabeceraPagina';
import { MenuDescarga } from '../../ui/MenuDescarga';

type Props = {
  onVolver: () => void;
  filtroAbierto: boolean;
  onAlternarFiltro: () => void;
  puedeSincronizar: boolean;
  sincronizando: boolean;
  onSincronizar: () => void;
  menuAbierto: boolean;
  onAlternarMenu: () => void;
  onExcel: () => void;
  onPdf: () => void;
  /** Sin cierres a la vista no hay nada que descargar. */
  sinDatos: boolean;
};

/**
 * Cabecera: volver, «Cajas», título y descripción; a la derecha Filtro (resaltado si está
 * abierto), Sincronizar y Descargar. En teléfono, Descargar queda como icono y Filtro y
 * Sincronizar pasan a una fila debajo.
 */
export function CabeceraCierres(p: Props) {
  const { isPhone } = useBreakpoint();

  const botonFiltro = (
    <Boton
      titulo="Filtro"
      variante={p.filtroAbierto ? 'primario' : 'secundario'}
      onPress={p.onAlternarFiltro}
      anchoCompleto={isPhone}
      accessibilityLabel={p.filtroAbierto ? 'Ocultar filtros' : 'Mostrar filtros'}
      icono={<MaterialIcons name="filter-list" size={18} color={p.filtroAbierto ? colors.surface : colors.textStrong} />}
    />
  );
  const botonSincronizar = p.puedeSincronizar ? (
    <Boton
      titulo="Sincronizar"
      variante="secundario"
      onPress={p.onSincronizar}
      anchoCompleto={isPhone}
      disabled={p.sincronizando}
      accessibilityLabel="Sincronizar cierres con Ágora"
      icono={<MaterialIcons name="sync" size={18} color={colors.textStrong} />}
    />
  ) : null;
  const descargar = (
    <MenuDescarga
      abierto={p.menuAbierto}
      onAlternar={p.onAlternarMenu}
      disabled={p.sinDatos}
      soloIcono={isPhone}
      items={[
        { id: 'excel', titulo: 'Excel (.xlsx)', icono: 'grid-on', colorIcono: statusColors.success.text, onPress: p.onExcel },
        { id: 'pdf', titulo: 'PDF (.pdf)', icono: 'picture-as-pdf', colorIcono: colors.danger, onPress: p.onPdf },
      ]}
    />
  );

  return (
    <View style={styles.bloque}>
      <CabeceraPagina
        miga="Cajas"
        volverLabel="Volver a Cajas"
        onVolver={p.onVolver}
        titulo="Cierres teóricos"
        descripcion="Lo facturado según Ágora, local por local y TPV por TPV."
        accion={isPhone ? descargar : (
          <View style={styles.acciones}>
            {botonFiltro}
            {botonSincronizar}
            {descargar}
          </View>
        )}
      />
      {isPhone ? (
        <View style={styles.accionesMovil}>
          <View style={styles.mitad}>{botonFiltro}</View>
          {botonSincronizar ? <View style={styles.mitad}>{botonSincronizar}</View> : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  bloque: { gap: SPACING.md },
  acciones: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  accionesMovil: { flexDirection: 'row', gap: SPACING.sm },
  mitad: { flex: 1 },
});
