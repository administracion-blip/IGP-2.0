import { View, Text, TouchableOpacity } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { styles } from './estilos';

type Props = {
  onVolver: () => void;
};

export function CabeceraHoras({ onVolver }: Props) {
  return (
    <View style={styles.headerRow}>
      <TouchableOpacity onPress={onVolver} style={styles.backBtn}>
        <MaterialIcons name="arrow-back" size={22} color="#334155" />
      </TouchableOpacity>
      <View>
        <Text style={styles.title}>Horas por facturación</Text>
        <Text style={styles.subtitle}>Horas posibles por periodo y desglose por franjas de un día</Text>
      </View>
    </View>
  );
}
