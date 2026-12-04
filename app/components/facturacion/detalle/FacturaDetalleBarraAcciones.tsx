import { View, Text, TouchableOpacity, ActivityIndicator } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { colors } from '../../../constants/theme';
import { useFacturaDetalleModel } from './FacturaDetalleContext';
import { styles } from './facturaDetalleStyles';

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
  } = useFacturaDetalleModel();

  return (
    <View style={styles.actionsRow}>
      {esEditable && (
        <TouchableOpacity style={styles.btnPrimary} onPress={guardarBorrador} disabled={saving}>
          {saving ? <ActivityIndicator size="small" color={colors.surface} /> : (
            <>
              <MaterialIcons name="save" size={16} color={colors.surface} />
              <Text style={styles.btnPrimaryText}>
                {tipo === 'IN' && estado !== 'borrador' ? 'Guardar' : 'Guardar borrador'}
              </Text>
            </>
          )}
        </TouchableOpacity>
      )}
      {puedeEmitir && hasPermiso('facturacion.emitir') && (
        <TouchableOpacity style={styles.btnSuccess} onPress={emitirFactura} disabled={saving}>
          <MaterialIcons name={esValidacionRevisionIn ? 'task-alt' : 'send'} size={16} color={colors.success} />
          <Text style={styles.btnSuccessText}>
            {esValidacionRevisionIn ? 'Validar revisión' : 'Emitir'}
          </Text>
        </TouchableOpacity>
      )}
      {puedeDuplicar && (
        <TouchableOpacity style={styles.btnOutline} onPress={duplicarFactura} disabled={saving}>
          <MaterialIcons name="content-copy" size={16} color={colors.textPrimary} />
          <Text style={styles.btnOutlineText}>Duplicar</Text>
        </TouchableOpacity>
      )}
      {puedeRectificar && (
        <TouchableOpacity style={styles.btnOutlineWarn} onPress={rectificarFactura} disabled={saving}>
          <MaterialIcons name="replay" size={16} color={colors.warning} />
          <Text style={styles.btnOutlineWarnText}>Rectificativa</Text>
        </TouchableOpacity>
      )}
      <TouchableOpacity style={styles.btnOutline} onPress={previsualizarPDF}>
        <MaterialIcons name="visibility" size={16} color={colors.textPrimary} />
        <Text style={styles.btnOutlineText}>Previsualizar PDF</Text>
      </TouchableOpacity>
      {modo === 'editar' && (
        <TouchableOpacity style={styles.btnOutline} onPress={descargarPDF}>
          <MaterialIcons name="picture-as-pdf" size={16} color={colors.textPrimary} />
          <Text style={styles.btnOutlineText}>Descargar PDF</Text>
        </TouchableOpacity>
      )}
      {modo === 'editar' && estado !== 'borrador' && (
        <TouchableOpacity style={styles.btnOutline} onPress={abrirModalEmail}>
          <MaterialIcons name="email" size={16} color={colors.textPrimary} />
          <Text style={styles.btnOutlineText}>Enviar email</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}
