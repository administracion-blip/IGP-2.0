import { View, Text, TouchableOpacity } from 'react-native';
import { useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { styles } from './estilos';

export function CabeceraExcepciones() {
  const router = useRouter();
  return (
    <View style={styles.headerRow}>
      <TouchableOpacity style={styles.backBtn} onPress={() => router.replace('/cajas')}>
        <MaterialIcons name="arrow-back" size={22} color="#334155" />
      </TouchableOpacity>
      <Text style={styles.title}>Control de Excepciones</Text>
      <Text style={styles.subtitle}>· Invitaciones, descuentos y anulaciones</Text>
    </View>
  );
}
