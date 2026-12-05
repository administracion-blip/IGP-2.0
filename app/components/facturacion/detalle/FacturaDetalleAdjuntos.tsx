import { View, Text, TouchableOpacity, Pressable, ActivityIndicator, StyleSheet } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { colors, fontSizes, MIN_TOUCH, SPACING, typography } from '../../../constants/theme';
import { useFacturaDetalleModel } from './FacturaDetalleContext';
import { styles, tactil } from './facturaDetalleStyles';

export function FacturaDetalleAdjuntos() {
  const {
    layout,
    visor,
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

  const t = layout.compacto;
  const iconoBoton = t ? tactil.iconoBoton : local.iconoEscritorio;

  return (
    modo === 'editar' && (
      <View style={styles.section}>
        <View style={styles.sectionHeaderRow}>
          <Text style={[styles.sectionTitle, { marginBottom: 0 }]}>Adjuntos</Text>
          <TouchableOpacity
            style={[styles.btnOutline, t && tactil.boton]}
            onPress={subirAdjunto}
            disabled={subiendoAdjunto}
            accessibilityRole="button"
            accessibilityLabel="Subir archivo"
          >
            {subiendoAdjunto ? <ActivityIndicator size="small" color={colors.accent} /> : (
              <>
                <MaterialIcons name="attach-file" size={t ? 18 : 14} color={colors.accent} />
                <Text style={[styles.btnOutlineText, { fontSize: t ? fontSizes[14] : typography.etiqueta.fontSize }]}>Subir archivo</Text>
              </>
            )}
          </TouchableOpacity>
        </View>
        {adjuntos.length === 0 ? (
          <Text style={{ fontSize: fontSizes[12], color: colors.textMuted, fontStyle: 'italic' }}>Sin adjuntos</Text>
        ) : (
          adjuntos.map((adj) => {
            const esPdf = !!adj.tipo?.includes('pdf');
            const esImagen = !!adj.tipo?.startsWith('image');
            // En recibidas, pulsar un PDF o imagen lo muestra en el visor; el resto se descarga.
            const enVisor = visor.documento != null && (esPdf || esImagen);
            const puedeAbrir = enVisor || !!adj.url;
            const abrir = () => {
              if (enVisor) visor.abrirAdjunto(adj.id);
              else void descargarAdjunto(adj.id);
            };
            return (
              <View key={adj.id} style={[styles.adjuntoRow, t && tactil.fila]}>
                <Pressable
                  onPress={abrir}
                  disabled={!puedeAbrir}
                  accessibilityRole="button"
                  accessibilityLabel={enVisor ? `Ver ${adj.nombre} en el visor` : `Abrir ${adj.nombre}`}
                  style={[local.info, t && tactil.fila]}
                >
                  <MaterialIcons
                    name={esPdf ? 'picture-as-pdf' : esImagen ? 'image' : 'insert-drive-file'}
                    size={t ? 22 : 18}
                    color={esPdf ? colors.danger : colors.accent}
                  />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.adjuntoNombre} numberOfLines={1}>{adj.nombre}</Text>
                    <Text style={styles.adjuntoMeta} numberOfLines={1}>
                      {adj.subido_por} · {adj.subido_en ? new Date(adj.subido_en).toLocaleDateString('es-ES') : ''} · {((adj.size || 0) / 1024).toFixed(0)} KB
                    </Text>
                  </View>
                </Pressable>
                <Pressable
                  onPress={() => sustituirAdjunto(adj.id, adj.nombre)}
                  disabled={subiendoAdjunto}
                  style={t ? tactil.iconoBoton : styles.sustituirBtn}
                  accessibilityRole="button"
                  accessibilityLabel={`Sustituir ${adj.nombre}`}
                >
                  <MaterialIcons name="swap-horiz" size={t ? 22 : 16} color={colors.accent} />
                  {t ? null : <Text style={styles.sustituirBtnText}>Sustituir</Text>}
                </Pressable>
                {adj.url ? (
                  <Pressable
                    onPress={() => descargarAdjunto(adj.id)}
                    style={iconoBoton}
                    disabled={descargandoAdjId === adj.id}
                    accessibilityRole="button"
                    accessibilityLabel={tipo === 'IN' ? `Descargar ${adj.nombre}` : `Abrir ${adj.nombre}`}
                  >
                    {descargandoAdjId === adj.id ? (
                      <ActivityIndicator size="small" color={colors.accent} />
                    ) : (
                      <MaterialIcons
                        name={tipo === 'IN' ? 'download' : 'open-in-new'}
                        size={t ? 22 : 16}
                        color={colors.accent}
                      />
                    )}
                  </Pressable>
                ) : null}
                <Pressable
                  onPress={() => eliminarAdjunto(adj.id)}
                  style={iconoBoton}
                  accessibilityRole="button"
                  accessibilityLabel={`Eliminar ${adj.nombre}`}
                >
                  <MaterialIcons name="delete-outline" size={t ? 22 : 16} color={colors.danger} />
                </Pressable>
              </View>
            );
          })
        )}
      </View>
    )
  );
}

const local = StyleSheet.create({
  info: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  iconoEscritorio: { padding: SPACING.xs, minWidth: 28, minHeight: MIN_TOUCH / 2, alignItems: 'center', justifyContent: 'center' },
});
