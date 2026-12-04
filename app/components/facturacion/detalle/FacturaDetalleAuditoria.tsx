import { View, Text } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { formatCreadoEn } from '../../../utils/formatFecha';
import { colors } from '../../../constants/theme';
import { useFacturaDetalleModel } from './FacturaDetalleContext';
import { styles } from './facturaDetalleStyles';

export function FacturaDetalleAuditoria() {
  const {
    modo,
    auditLog,
  } = useFacturaDetalleModel();

  return (
    modo === 'editar' && auditLog.length > 0 && (
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Auditoría</Text>
        {auditLog.map((entry, idx) => (
          <View key={idx} style={styles.auditRow}>
            <MaterialIcons name="history" size={14} color={colors.textMuted} />
            <View style={{ flex: 1, marginLeft: 6 }}>
              <Text style={styles.auditAction}>{entry.accion}</Text>
              <Text style={styles.auditMeta}>{entry.usuario_nombre} · {formatCreadoEn(entry.timestamp_accion)}</Text>
              {entry.detalle ? <Text style={styles.auditDetail}>{entry.detalle}</Text> : null}
            </View>
          </View>
        ))}
      </View>
    )
  );
}
