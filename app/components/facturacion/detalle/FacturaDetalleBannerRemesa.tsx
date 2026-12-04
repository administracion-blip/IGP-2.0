import { View, Text, TouchableOpacity, ActivityIndicator } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { avisoPagosFacturaEnRemesa } from '../../../lib/remesas';
import { statusColors } from '../../../constants/theme';
import { useFacturaDetalleModel } from './FacturaDetalleContext';
import { styles } from './facturaDetalleStyles';

export function FacturaDetalleBannerRemesa() {
  const {
    tipo,
    modo,
    remesaActiva,
    hasPermiso,
    router,
    quitarDeRemesa,
    quitandoRemesa,
  } = useFacturaDetalleModel();

  return (
    tipo === 'IN' && modo === 'editar' && remesaActiva ? (
      <View style={styles.remesaActivaBanner}>
        <MaterialIcons name="account-balance" size={18} color={statusColors.info.text} />
        <View style={styles.remesaActivaBannerBody}>
          <View style={styles.remesaActivaBannerLine}>
            <Text style={styles.remesaActivaBannerText}>Incluida en remesa </Text>
            {hasPermiso('remesas.ver') ? (
              <TouchableOpacity
                onPress={() => router.push(`/facturacion/remesas/${remesaActiva.remesaId}` as never)}
                hitSlop={6}
              >
                <Text style={styles.remesaActivaLink}>
                  {remesaActiva.nombre || remesaActiva.remesaId}
                </Text>
              </TouchableOpacity>
            ) : (
              <Text style={styles.remesaActivaNombre}>
                {remesaActiva.nombre || remesaActiva.remesaId}
              </Text>
            )}
            <Text style={styles.remesaActivaBannerText}> ({remesaActiva.estado})</Text>
          </View>
          <Text style={styles.remesaActivaBannerHint}>
            {avisoPagosFacturaEnRemesa(remesaActiva)}
          </Text>
        </View>
        {hasPermiso('remesas.gestionar')
          && (remesaActiva.estado !== 'Ejecutada' || hasPermiso('facturacion.cobrar_pagar')) ? (
          <TouchableOpacity
            style={styles.btnQuitarRemesa}
            onPress={quitarDeRemesa}
            disabled={quitandoRemesa}
          >
            {quitandoRemesa ? (
              <ActivityIndicator size="small" color={statusColors.info.text} />
            ) : (
              <>
                <MaterialIcons name="remove-circle-outline" size={16} color={statusColors.info.text} />
                <Text style={styles.btnQuitarRemesaText}>
                  {remesaActiva.estado === 'Ejecutada' ? 'Descartar pendiente en la remesa' : 'Quitar de la remesa'}
                </Text>
              </>
            )}
          </TouchableOpacity>
        ) : null}
      </View>
    ) : null
  );
}
