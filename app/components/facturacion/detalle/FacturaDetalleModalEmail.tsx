import { View, Text, TextInput } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { colors, fontSizes } from '../../../constants/theme';
import { Boton } from '../../ui/Boton';
import { useFacturaDetalleModel } from './FacturaDetalleContext';
import { FacturaDetalleModal } from './FacturaDetalleModal';
import { styles, tactil } from './facturaDetalleStyles';

export function FacturaDetalleModalEmail() {
  const {
    layout,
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

  const etiqueta = [styles.label, layout.compacto && tactil.label];
  const entrada = [styles.input, layout.compacto && tactil.input];

  return (
    <FacturaDetalleModal
      visible={showEmailModal}
      titulo="Enviar factura por email"
      onCerrar={() => setShowEmailModal(false)}
      pie={(
        <Boton
          titulo="Enviar"
          onPress={() => void enviarEmail()}
          cargando={sendingEmail}
          icono={<MaterialIcons name="send" size={18} color={colors.surface} />}
          anchoCompleto={layout.apilado}
        />
      )}
    >
      <View style={styles.field}>
        <Text style={etiqueta}>Destinatario *</Text>
        <TextInput
          style={entrada}
          value={emailDestinatario}
          onChangeText={setEmailDestinatario}
          placeholder="email@empresa.com"
          placeholderTextColor={colors.textMuted}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
        />
      </View>

      <View style={styles.field}>
        <Text style={etiqueta}>Asunto</Text>
        <TextInput
          style={entrada}
          value={emailAsunto}
          onChangeText={setEmailAsunto}
          placeholder="Asunto del email"
          placeholderTextColor={colors.textMuted}
        />
      </View>

      <View style={styles.field}>
        <Text style={etiqueta}>Mensaje (opcional)</Text>
        <TextInput
          style={[entrada, styles.inputMultiline, layout.compacto && tactil.inputMultiline]}
          value={emailCuerpo}
          onChangeText={setEmailCuerpo}
          placeholder="Mensaje personalizado…"
          placeholderTextColor={colors.textMuted}
          multiline
          numberOfLines={4}
        />
        <Text style={{ fontSize: fontSizes[12], color: colors.textMuted, marginTop: 2 }}>
          Si lo dejas vacío se usará un mensaje predeterminado. El PDF se adjuntará automáticamente.
        </Text>
      </View>
    </FacturaDetalleModal>
  );
}
