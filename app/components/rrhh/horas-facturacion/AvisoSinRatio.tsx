import { View, Text, TouchableOpacity } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { styles } from './estilos';

type Props = {
  onIrALocales: () => void;
};

/** Aviso amarillo: hay locales sin «Ratio personal (%)». */
export function AvisoSinRatio({ onIrALocales }: Props) {
  return (
    <View style={styles.avisoRatio}>
      <MaterialIcons name="info-outline" size={16} color="#b45309" />
      <Text style={styles.avisoRatioText}>
        Hay locales sin “Ratio personal (%)” configurado; no se calculan sus horas. Defínelo en el módulo de Locales.
      </Text>
      <TouchableOpacity style={styles.avisoRatioBtn} onPress={onIrALocales} activeOpacity={0.7}>
        <MaterialIcons name="open-in-new" size={14} color="#0ea5e9" />
        <Text style={styles.avisoRatioBtnText}>Ir a Locales</Text>
      </TouchableOpacity>
    </View>
  );
}
