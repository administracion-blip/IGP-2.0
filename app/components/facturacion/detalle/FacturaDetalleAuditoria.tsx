import { useState } from 'react';
import { View, Text, Pressable } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { formatCreadoEn } from '../../../utils/formatFecha';
import { colors, MIN_TOUCH } from '../../../constants/theme';
import { useFacturaDetalleModel } from './FacturaDetalleContext';
import { styles } from './facturaDetalleStyles';

export function FacturaDetalleAuditoria() {
  const {
    modo,
    auditLog,
  } = useFacturaDetalleModel();
  // El historial es consulta: empieza plegado para que no alargue la ficha.
  const [abierta, setAbierta] = useState(false);

  return (
    modo === 'editar' && auditLog.length > 0 && (
      <View style={styles.section}>
        <Pressable
          onPress={() => setAbierta((v) => !v)}
          accessibilityRole="button"
          accessibilityState={{ expanded: abierta }}
          accessibilityLabel={`Auditoría, ${auditLog.length} ${auditLog.length === 1 ? 'registro' : 'registros'}`}
          style={[styles.sectionHeaderRow, { minHeight: MIN_TOUCH, marginBottom: abierta ? 10 : 0 }]}
        >
          <Text style={[styles.sectionTitle, { marginBottom: 0 }]}>Auditoría ({auditLog.length})</Text>
          <MaterialIcons name={abierta ? 'expand-less' : 'expand-more'} size={24} color={colors.textSecondary} />
        </Pressable>
        {abierta ? auditLog.map((entry, idx) => (
          <View key={idx} style={styles.auditRow}>
            <MaterialIcons name="history" size={14} color={colors.textMuted} />
            <View style={{ flex: 1, marginLeft: 6 }}>
              <Text style={styles.auditAction}>{entry.accion}</Text>
              <Text style={styles.auditMeta}>{entry.usuario_nombre} · {formatCreadoEn(entry.timestamp_accion)}</Text>
              {entry.detalle ? <Text style={styles.auditDetail}>{entry.detalle}</Text> : null}
            </View>
          </View>
        )) : null}
      </View>
    )
  );
}
