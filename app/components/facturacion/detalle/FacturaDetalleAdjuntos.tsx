import { View, Text, TouchableOpacity, ActivityIndicator } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { colors, fontSizes, typography } from '../../../constants/theme';
import { useFacturaDetalleModel } from './FacturaDetalleContext';
import { styles } from './facturaDetalleStyles';

export function FacturaDetalleAdjuntos() {
  const {
    modo,
    subirAdjunto,
    subiendoAdjunto,
    adjuntos,
    sustituirAdjunto,
    descargarAdjunto,
    tipo,
    descargandoAdjId,
    eliminarAdjunto,
  } = useFacturaDetalleModel();

  return (
    modo === 'editar' && (
      <View style={styles.section}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
          <Text style={styles.sectionTitle}>Adjuntos</Text>
          <TouchableOpacity
            style={[styles.btnOutline, { paddingVertical: 4, paddingHorizontal: 8 }]}
            onPress={subirAdjunto}
            disabled={subiendoAdjunto}
          >
            {subiendoAdjunto ? <ActivityIndicator size="small" color={colors.accent} /> : (
              <>
                <MaterialIcons name="attach-file" size={14} color={colors.accent} />
                <Text style={[styles.btnOutlineText, { fontSize: typography.etiqueta.fontSize }]}>Subir archivo</Text>
              </>
            )}
          </TouchableOpacity>
        </View>
        {adjuntos.length === 0 ? (
          <Text style={{ fontSize: fontSizes[12], color: colors.textMuted, fontStyle: 'italic' }}>Sin adjuntos</Text>
        ) : (
          adjuntos.map((adj) => (
            <View key={adj.id} style={styles.adjuntoRow}>
              <MaterialIcons
                name={adj.tipo?.includes('pdf') ? 'picture-as-pdf' : adj.tipo?.startsWith('image') ? 'image' : 'insert-drive-file'}
                size={18}
                color={adj.tipo?.includes('pdf') ? colors.danger : colors.accent}
              />
              <View style={{ flex: 1, marginLeft: 6 }}>
                <Text style={styles.adjuntoNombre} numberOfLines={1}>{adj.nombre}</Text>
                <Text style={styles.adjuntoMeta}>
                  {adj.subido_por} · {adj.subido_en ? new Date(adj.subido_en).toLocaleDateString('es-ES') : ''} · {((adj.size || 0) / 1024).toFixed(0)} KB
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => sustituirAdjunto(adj.id, adj.nombre)}
                disabled={subiendoAdjunto}
                style={styles.sustituirBtn}
                accessibilityLabel="Sustituir documento"
              >
                <MaterialIcons name="swap-horiz" size={16} color={colors.accent} />
                <Text style={styles.sustituirBtnText}>Sustituir</Text>
              </TouchableOpacity>
              {adj.url && (
                <TouchableOpacity
                  onPress={() => descargarAdjunto(adj.id)}
                  style={{ padding: 4 }}
                  disabled={descargandoAdjId === adj.id}
                  accessibilityLabel={tipo === 'IN' ? 'Descargar documento' : 'Abrir documento'}
                >
                  {descargandoAdjId === adj.id ? (
                    <ActivityIndicator size="small" color={colors.accent} />
                  ) : (
                    <MaterialIcons
                      name={tipo === 'IN' ? 'download' : 'open-in-new'}
                      size={16}
                      color={colors.accent}
                    />
                  )}
                </TouchableOpacity>
              )}
              <TouchableOpacity onPress={() => eliminarAdjunto(adj.id)} style={{ padding: 4 }}>
                <MaterialIcons name="delete-outline" size={16} color={colors.danger} />
              </TouchableOpacity>
            </View>
          ))
        )}
      </View>
    )
  );
}
