import { Pressable, StyleSheet, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useBreakpoint } from '../../../hooks/useBreakpoint';
import { colors, radius, statusColors, MIN_TOUCH, SPACING } from '../../../constants/theme';
import { Boton } from '../../ui/Boton';
import { CabeceraPagina } from '../../ui/CabeceraPagina';
import { MenuDescarga } from '../../ui/MenuDescarga';
import { ResumenFiltrosMovil } from '../../ui/ResumenFiltrosMovil';

type Props = {
  onVolver: () => void;
  filtroAbierto: boolean;
  /** Escritorio y tablet: muestra u oculta el panel. Móvil: abre la hoja de filtros. */
  onAlternarFiltro: () => void;
  /** Móvil: texto de la fila que resume los filtros activos. */
  resumenFiltros: string;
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
 * abierto), Sincronizar y Descargar. En teléfono, Descargar queda como icono y debajo van la
 * fila resumen de filtros (abre la hoja) y Sincronizar como icono.
 */
export function CabeceraCierres(p: Props) {
  const { isPhone } = useBreakpoint();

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

  if (isPhone) {
    return (
      <View style={styles.bloque}>
        <CabeceraPagina
          miga="Cajas"
          volverLabel="Volver a Cajas"
          onVolver={p.onVolver}
          titulo="Cierres teóricos"
          accion={descargar}
        />
        <View style={styles.accionesMovil}>
          <View style={styles.resumen}>
            <ResumenFiltrosMovil texto={p.resumenFiltros} onPress={p.onAlternarFiltro} accessibilityLabel="Abrir filtros" />
          </View>
          {p.puedeSincronizar ? (
            <Pressable
              onPress={p.onSincronizar}
              disabled={p.sincronizando}
              accessibilityRole="button"
              accessibilityLabel="Sincronizar cierres con Ágora"
              accessibilityState={{ disabled: p.sincronizando, busy: p.sincronizando }}
              style={({ pressed }) => [styles.iconoSync, pressed && styles.iconoSyncPulsado, p.sincronizando && styles.off]}
            >
              <MaterialIcons name="sync" size={22} color={colors.textStrong} />
            </Pressable>
          ) : null}
        </View>
      </View>
    );
  }

  return (
    <CabeceraPagina
      miga="Cajas"
      volverLabel="Volver a Cajas"
      onVolver={p.onVolver}
      titulo="Cierres teóricos"
      descripcion="Lo facturado según Ágora, local por local y TPV por TPV."
      accion={(
        <View style={styles.acciones}>
          <Boton
            titulo="Filtro"
            variante={p.filtroAbierto ? 'primario' : 'secundario'}
            onPress={p.onAlternarFiltro}
            accessibilityLabel={p.filtroAbierto ? 'Ocultar filtros' : 'Mostrar filtros'}
            icono={<MaterialIcons name="filter-list" size={18} color={p.filtroAbierto ? colors.surface : colors.textStrong} />}
          />
          {p.puedeSincronizar ? (
            <Boton
              titulo="Sincronizar"
              variante="secundario"
              onPress={p.onSincronizar}
              disabled={p.sincronizando}
              accessibilityLabel="Sincronizar cierres con Ágora"
              icono={<MaterialIcons name="sync" size={18} color={colors.textStrong} />}
            />
          ) : null}
          {descargar}
        </View>
      )}
    />
  );
}

const styles = StyleSheet.create({
  bloque: { gap: SPACING.md },
  acciones: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  accionesMovil: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  resumen: { flex: 1, minWidth: 0 },
  iconoSync: {
    width: MIN_TOUCH,
    height: MIN_TOUCH,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  iconoSyncPulsado: { backgroundColor: colors.navPressed },
  /** Un solo uso: el botón desactivado se atenúa sin un token de opacidad. */
  off: { opacity: 0.5 },
});
