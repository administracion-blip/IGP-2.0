import { View, Text, TextInput, TouchableOpacity, ActivityIndicator, Modal, Pressable } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { colors, fontSizes, SPACING } from '../../../constants/theme';
import { useFacturaDetalleModel } from './FacturaDetalleContext';
import { styles } from './facturaDetalleStyles';

export function FacturaDetalleModalEmail() {
  const {
    showEmailModal,
    setShowEmailModal,
    emailDestinatario,
    setEmailDestinatario,
    emailAsunto,
    setEmailAsunto,
    emailCuerpo,
    setEmailCuerpo,
    enviarEmail,
    sendingEmail,
  } = useFacturaDetalleModel();

  return (
    <Modal visible={showEmailModal} transparent animationType="fade">
      <Pressable style={styles.modalOverlay} onPress={() => setShowEmailModal(false)}>
        <Pressable style={styles.modalContent} onPress={(e) => e.stopPropagation()}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>Enviar factura por email</Text>
            <TouchableOpacity onPress={() => setShowEmailModal(false)}>
              <MaterialIcons name="close" size={22} color={colors.textPrimary} />
            </TouchableOpacity>
          </View>

          <View style={styles.field}>
            <Text style={styles.label}>Destinatario *</Text>
            <TextInput
              style={styles.input}
              value={emailDestinatario}
              onChangeText={setEmailDestinatario}
              placeholder="email@empresa.com"
              placeholderTextColor={colors.textMuted}
              keyboardType="email-address"
              autoCapitalize="none"
            />
          </View>

          <View style={styles.field}>
            <Text style={styles.label}>Asunto</Text>
            <TextInput
              style={styles.input}
              value={emailAsunto}
              onChangeText={setEmailAsunto}
              placeholder="Asunto del email"
              placeholderTextColor={colors.textMuted}
            />
          </View>

          <View style={styles.field}>
            <Text style={styles.label}>Mensaje (opcional)</Text>
            <TextInput
              style={[styles.input, styles.inputMultiline]}
              value={emailCuerpo}
              onChangeText={setEmailCuerpo}
              placeholder="Mensaje personalizado…"
              placeholderTextColor={colors.textMuted}
              multiline
              numberOfLines={4}
            />
            <Text style={{ fontSize: fontSizes.badge, color: colors.textMuted, marginTop: 2 }}>
              Si dejas vacío se usará un mensaje predeterminado. El PDF se adjuntará automáticamente.
            </Text>
          </View>

          <TouchableOpacity style={[styles.btnPrimary, { marginTop: SPACING.sm }]} onPress={enviarEmail} disabled={sendingEmail}>
            {sendingEmail ? <ActivityIndicator size="small" color={colors.surface} /> : (
              <>
                <MaterialIcons name="send" size={14} color={colors.surface} />
                <Text style={styles.btnPrimaryText}>Enviar</Text>
              </>
            )}
          </TouchableOpacity>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
