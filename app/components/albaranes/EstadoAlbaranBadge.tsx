import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { fontFamily, fontSizes, radius } from '../../constants/theme';
import { colorEstado, etiquetaEstado, ESTADOS_EN_CURSO, type EstadoAlbaran } from '../../lib/albaranesProveedor';

export function EstadoAlbaranBadge({ estado }: { estado: string }) {
  const { bg, text } = colorEstado(estado);
  const enCurso = ESTADOS_EN_CURSO.includes(estado as EstadoAlbaran);
  return (
    <View style={[styles.badge, { backgroundColor: bg }]}>
      {enCurso ? <ActivityIndicator size="small" color={text} style={styles.spinner} /> : null}
      <Text style={[styles.text, { color: text }]} numberOfLines={1}>
        {etiquetaEstado(estado)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.sm,
    alignSelf: 'flex-start',
  },
  spinner: { transform: [{ scale: 0.6 }], width: 12, height: 12 },
  text: { fontFamily: fontFamily.semibold, fontSize: fontSizes[12], fontWeight: '600' },
});
