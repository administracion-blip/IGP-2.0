import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { MOTIVOS_DESCARTE, type MotivoDescarte } from '../../lib/albaranesProveedor';
import { colors, fontFamily, fontSizes, radius } from '../../constants/theme';
import { MIN_TOUCH } from '../../constants/layout';

type Props = {
  visible: boolean;
  titulo: string;
  detalle?: string;
  ocupado?: boolean;
  onCerrar: () => void;
  onConfirmar: (motivo: MotivoDescarte, comentario: string) => void;
};

/** Motivo compartido para descartar uno, una selección o un lote. No borra el PDF. */
export function DescartarAlbaranModal({ visible, titulo, detalle, ocupado = false, onCerrar, onConfirmar }: Props) {
  const [motivo, setMotivo] = useState<MotivoDescarte>('escaneo_erroneo');
  const [comentario, setComentario] = useState('');

  useEffect(() => {
    if (!visible) return;
    setMotivo('escaneo_erroneo');
    setComentario('');
  }, [visible]);

  const faltaComentario = motivo === 'otro' && !comentario.trim();

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCerrar}>
      <Pressable style={styles.overlay} onPress={ocupado ? undefined : onCerrar}>
        <Pressable style={styles.box} onPress={(e) => e.stopPropagation()}>
          <Text style={styles.titulo}>{titulo}</Text>
          <Text style={styles.detalle}>
            {detalle ?? 'Se quita de la bandeja y deja de contar como duplicado. El archivo no se borra y se puede recuperar.'}
          </Text>
          {MOTIVOS_DESCARTE.map((m) => {
            const activo = motivo === m.id;
            return (
              <TouchableOpacity
                key={m.id}
                style={styles.opcion}
                onPress={() => setMotivo(m.id)}
                disabled={ocupado}
                accessibilityRole="radio"
                accessibilityState={{ selected: activo }}
              >
                <View style={[styles.radio, activo && styles.radioActivo]} />
                <Text style={styles.opcionTexto}>{m.etiqueta}</Text>
              </TouchableOpacity>
            );
          })}
          {motivo === 'otro' ? (
            <TextInput
              style={styles.comentario}
              value={comentario}
              onChangeText={setComentario}
              placeholder="Por qué se descarta"
              placeholderTextColor={colors.textMuted}
              editable={!ocupado}
              maxLength={500}
              multiline
            />
          ) : null}
          <View style={styles.acciones}>
            <TouchableOpacity style={styles.btnCancelar} onPress={onCerrar} disabled={ocupado}>
              <Text style={styles.btnCancelarTexto}>Cancelar</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.btnDescartar, (ocupado || faltaComentario) && styles.btnOff]}
              disabled={ocupado || faltaComentario}
              onPress={() => onConfirmar(motivo, comentario.trim())}
            >
              {ocupado ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.btnDescartarTexto}>Descartar</Text>}
            </TouchableOpacity>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  box: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: 20,
    width: '100%',
    maxWidth: 440,
  },
  titulo: {
    fontFamily: fontFamily.bold,
    fontSize: fontSizes[18],
    color: colors.textPrimary,
    marginBottom: 6,
  },
  detalle: {
    fontFamily: fontFamily.regular,
    fontSize: fontSizes[14],
    color: colors.textSecondary,
    lineHeight: 20,
    marginBottom: 12,
  },
  opcion: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: MIN_TOUCH,
  },
  radio: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    borderColor: colors.textMuted,
  },
  radioActivo: {
    borderColor: colors.accent,
    backgroundColor: colors.accent,
  },
  opcionTexto: {
    fontFamily: fontFamily.medium,
    fontSize: fontSizes[14],
    color: colors.textPrimary,
  },
  comentario: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    minHeight: 72,
    padding: 10,
    marginTop: 4,
    fontFamily: fontFamily.regular,
    fontSize: fontSizes[14],
    color: colors.textPrimary,
    textAlignVertical: 'top',
  },
  acciones: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
    marginTop: 16,
  },
  btnCancelar: {
    minHeight: MIN_TOUCH,
    paddingHorizontal: 14,
    justifyContent: 'center',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  btnCancelarTexto: {
    fontFamily: fontFamily.semibold,
    fontSize: fontSizes[14],
    color: colors.textSecondary,
  },
  btnDescartar: {
    minHeight: MIN_TOUCH,
    paddingHorizontal: 16,
    justifyContent: 'center',
    borderRadius: radius.md,
    backgroundColor: colors.danger,
  },
  btnDescartarTexto: {
    fontFamily: fontFamily.semibold,
    fontSize: fontSizes[14],
    color: '#fff',
  },
  btnOff: { opacity: 0.45 },
});
