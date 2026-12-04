import { View, Text, TouchableOpacity } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { styles } from './estilos';

type Props = {
  abierto: boolean;
  onAlternar: () => void;
  onExcel: () => void;
  onPdf: () => void;
};

/** Botón «Descargas» con su menú desplegable (Excel / PDF). */
export function MenuDescargaHoras({ abierto, onAlternar, onExcel, onPdf }: Props) {
  return (
    <View style={styles.exportAnchor}>
      <TouchableOpacity style={styles.exportMainBtn} onPress={onAlternar} activeOpacity={0.7}>
        <MaterialIcons name="download" size={16} color="#0ea5e9" />
        <Text style={styles.exportMainBtnText}>Descargas</Text>
        <MaterialIcons name={abierto ? 'expand-less' : 'expand-more'} size={16} color="#0ea5e9" />
      </TouchableOpacity>
      {abierto && (
        <View style={styles.exportMenu}>
          <TouchableOpacity style={styles.exportMenuItem} onPress={onExcel} activeOpacity={0.7}>
            <MaterialIcons name="grid-on" size={16} color="#16a34a" />
            <Text style={styles.exportMenuItemText}>Excel (.xlsx)</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[styles.exportMenuItem, styles.exportMenuItemLast]} onPress={onPdf} activeOpacity={0.7}>
            <MaterialIcons name="picture-as-pdf" size={16} color="#dc2626" />
            <Text style={styles.exportMenuItemText}>PDF (.pdf)</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}
