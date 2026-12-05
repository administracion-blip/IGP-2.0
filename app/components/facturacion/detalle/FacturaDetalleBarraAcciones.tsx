import { useState, type ComponentProps } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, fontSizes, MIN_TOUCH, radius, SPACING } from '../../../constants/theme';
import { ANCHO_FORMULARIO_FACTURA } from '../../../constants/layout';
import { Boton } from '../../ui/Boton';
import { BarraFijaInferior } from '../../ui/BarraFijaInferior';
import { useFacturaDetalleModel } from './FacturaDetalleContext';

type AccionSecundaria = {
  clave: string;
  titulo: string;
  icono: ComponentProps<typeof MaterialIcons>['name'];
  onPress: () => void;
  deshabilitada?: boolean;
  /** Color del icono/texto cuando no es el normal (p. ej. aviso en Rectificativa). */
  color?: string;
};

/**
 * Barra de acciones fija al pie (fuera del scroll). Un único botón principal según el estado;
 * el resto, en el menú «Más» o visibles en la propia barra si hay ancho. Las condiciones de
 * cada acción y los permisos son los de siempre.
 */
export function FacturaDetalleBarraAcciones() {
  const {
    esEditable,
    guardarBorrador,
    saving,
    tipo,
    estado,
    puedeEmitir,
    hasPermiso,
    emitirFactura,
    esValidacionRevisionIn,
    puedeDuplicar,
    duplicarFactura,
    puedeRectificar,
    rectificarFactura,
    previsualizarPDF,
    modo,
    descargarPDF,
    abrirModalEmail,
    layout,
    tecladoAbierto,
  } = useFacturaDetalleModel();
  const [menuAbierto, setMenuAbierto] = useState(false);
  const insets = useSafeAreaInsets();

  // Con el teclado abierto en móvil/tablet la barra se aparta: no tapa el campo ni queda bajo el teclado.
  if (tecladoAbierto) return null;

  const puedeEmitirAqui = puedeEmitir && hasPermiso('facturacion.emitir');
  const principal: 'emitir' | 'guardar' | null = puedeEmitirAqui ? 'emitir' : esEditable ? 'guardar' : null;

  const iconoPrincipal = (nombre: 'save' | 'send' | 'task-alt') => (
    <MaterialIcons name={nombre} size={18} color={colors.surface} />
  );

  const botonGuardar = esEditable ? (
    <Boton
      titulo={tipo === 'IN' && estado !== 'borrador' ? 'Guardar' : 'Guardar borrador'}
      variante={principal === 'guardar' ? 'primario' : 'secundario'}
      onPress={guardarBorrador}
      cargando={saving}
      icono={
        principal === 'guardar'
          ? iconoPrincipal('save')
          : <MaterialIcons name="save" size={18} color={colors.textStrong} />
      }
    />
  ) : null;

  const botonEmitir = puedeEmitirAqui ? (
    <Boton
      titulo={esValidacionRevisionIn ? 'Validar revisión' : 'Emitir'}
      onPress={emitirFactura}
      disabled={saving}
      icono={iconoPrincipal(esValidacionRevisionIn ? 'task-alt' : 'send')}
    />
  ) : null;

  const secundarias: AccionSecundaria[] = [];
  if (puedeDuplicar) {
    secundarias.push({ clave: 'duplicar', titulo: 'Duplicar', icono: 'content-copy', onPress: duplicarFactura, deshabilitada: saving });
  }
  if (puedeRectificar) {
    secundarias.push({
      clave: 'rectificar',
      titulo: 'Rectificativa',
      icono: 'replay',
      onPress: rectificarFactura,
      deshabilitada: saving,
      color: colors.warning,
    });
  }
  secundarias.push({ clave: 'previsualizar', titulo: 'Previsualizar PDF', icono: 'visibility', onPress: previsualizarPDF });
  if (modo === 'editar') {
    secundarias.push({ clave: 'descargar', titulo: 'Descargar PDF', icono: 'picture-as-pdf', onPress: descargarPDF });
  }
  if (modo === 'editar' && estado !== 'borrador') {
    secundarias.push({ clave: 'email', titulo: 'Enviar email', icono: 'email', onPress: abrirModalEmail });
  }

  const ancho = layout.visorEnColumna ? undefined : ANCHO_FORMULARIO_FACTURA;

  if (layout.accionesEnLinea) {
    return (
      <BarraFijaInferior>
        <View style={[styles.fila, ancho ? { maxWidth: ancho } : null]}>
          <View style={styles.grupoSecundarias}>
            {secundarias.map((a) => (
              <Boton
                key={a.clave}
                titulo={a.titulo}
                variante="secundario"
                onPress={a.onPress}
                disabled={a.deshabilitada}
                icono={<MaterialIcons name={a.icono} size={18} color={a.color ?? colors.textStrong} />}
              />
            ))}
          </View>
          <View style={styles.grupoPrincipales}>
            {principal === 'emitir' ? botonGuardar : null}
            {principal === 'emitir' ? botonEmitir : botonGuardar}
          </View>
        </View>
      </BarraFijaInferior>
    );
  }

  return (
    <BarraFijaInferior>
      <View style={[styles.fila, ancho ? { maxWidth: ancho } : null]}>
        <Pressable
          onPress={() => setMenuAbierto(true)}
          accessibilityRole="button"
          accessibilityLabel="Más acciones"
          accessibilityState={{ expanded: menuAbierto }}
          style={({ pressed }) => [styles.btnMas, pressed && styles.btnMasPulsado]}
        >
          <MaterialIcons name="more-horiz" size={24} color={colors.textStrong} />
        </Pressable>
        <View style={styles.grupoMovil}>
          {principal === 'emitir' ? <View style={styles.huecoSecundario}>{botonGuardar}</View> : null}
          <View style={styles.huecoPrincipal}>
            {principal === 'emitir' ? botonEmitir : principal === 'guardar' ? botonGuardar : null}
            {principal === null ? (
              <Boton
                titulo="Previsualizar PDF"
                variante="secundario"
                onPress={previsualizarPDF}
                icono={<MaterialIcons name="visibility" size={18} color={colors.textStrong} />}
              />
            ) : null}
          </View>
        </View>
      </View>

      <Modal visible={menuAbierto} transparent animationType="fade" onRequestClose={() => setMenuAbierto(false)}>
        <Pressable style={styles.velo} onPress={() => setMenuAbierto(false)} accessibilityLabel="Cerrar el menú">
          <Pressable
            onPress={() => {}}
            style={[styles.hoja, { paddingBottom: Math.max(insets.bottom, SPACING.md) }]}
            accessibilityViewIsModal
          >
            <Text style={styles.hojaTitulo} accessibilityRole="header">Más acciones</Text>
            {secundarias.map((a) => (
              <Pressable
                key={a.clave}
                disabled={a.deshabilitada}
                onPress={() => {
                  setMenuAbierto(false);
                  a.onPress();
                }}
                accessibilityRole="button"
                accessibilityLabel={a.titulo}
                accessibilityState={{ disabled: !!a.deshabilitada }}
                style={({ pressed }) => [
                  styles.opcion,
                  pressed && styles.opcionPulsada,
                  a.deshabilitada && styles.opcionOff,
                ]}
              >
                <MaterialIcons name={a.icono} size={22} color={a.color ?? colors.textStrong} />
                <Text style={styles.opcionTexto}>{a.titulo}</Text>
              </Pressable>
            ))}
          </Pressable>
        </Pressable>
      </Modal>
    </BarraFijaInferior>
  );
}

const styles = StyleSheet.create({
  fila: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    width: '100%',
    alignSelf: 'center',
  },
  grupoSecundarias: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
  grupoPrincipales: { flexDirection: 'row', gap: SPACING.sm, alignItems: 'center' },
  grupoMovil: { flex: 1, flexDirection: 'row', gap: SPACING.sm, alignItems: 'center', minWidth: 0 },
  huecoSecundario: { flexShrink: 1 },
  huecoPrincipal: { flex: 1, minWidth: 0 },
  btnMas: {
    width: MIN_TOUCH,
    height: MIN_TOUCH,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnMasPulsado: { backgroundColor: colors.navPressed },
  velo: { flex: 1, justifyContent: 'flex-end', backgroundColor: colors.overlay },
  hoja: {
    alignSelf: 'center',
    width: '100%',
    maxWidth: 480,
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    paddingTop: SPACING.md,
    paddingHorizontal: SPACING.sm,
  },
  hojaTitulo: {
    fontSize: fontSizes[14],
    fontWeight: '600',
    color: colors.textSecondary,
    paddingHorizontal: SPACING.md,
    paddingBottom: SPACING.sm,
  },
  opcion: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    minHeight: MIN_TOUCH + 4,
    paddingHorizontal: SPACING.md,
    borderRadius: radius.md,
  },
  opcionPulsada: { backgroundColor: colors.accentMuted },
  opcionOff: { opacity: 0.5 },
  opcionTexto: { fontSize: fontSizes[16], color: colors.textStrong },
});
