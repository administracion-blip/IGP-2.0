import { View, Text, ScrollView, TouchableOpacity, Pressable, Modal } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { colors, statusColors } from '../../../constants/theme';
import { styles } from './estilos';
import type { ControlExcepcionesModel } from '../../../hooks/useControlExcepciones';
export function MenuDescargaExcepciones({ model }: { model: ControlExcepcionesModel }) {
  const {
    downloadMenuOpen, setDownloadMenuOpen, exportarExcel, exportarPdfResumen, exportarPdfConsolidado, handleOpenMassDownload
  } = model;
  return (
      <Modal visible={downloadMenuOpen} transparent animationType="fade" onRequestClose={() => setDownloadMenuOpen(false)}>
        <Pressable style={styles.shareOverlay} onPress={() => setDownloadMenuOpen(false)}>
          <Pressable onPress={() => { /* swallow */ }} style={styles.shareMenuOuter}>
            <View style={styles.shareMenu}>
              <Text style={styles.shareMenuTitle}>Formato de descarga</Text>
              <ScrollView style={styles.shareMenuScroll} bounces={false} keyboardShouldPersistTaps="handled">
                <TouchableOpacity style={styles.shareMenuItem} onPress={exportarExcel} accessibilityRole="button" accessibilityLabel="Descargar Excel">
                  <MaterialIcons name="table-chart" size={18} color={colors.success} />
                  <Text style={styles.shareMenuText}>Excel (.xlsx)</Text>
                </TouchableOpacity>
                <View style={styles.shareMenuDivider} />
                <TouchableOpacity style={styles.shareMenuItem} onPress={exportarPdfResumen} accessibilityRole="button" accessibilityLabel="Descargar PDF resumen por local">
                  <MaterialIcons name="assessment" size={18} color={statusColors.info.text} />
                  <Text style={styles.shareMenuText}>PDF resumen por local + Top 10</Text>
                </TouchableOpacity>
                <View style={styles.shareMenuDivider} />
                <TouchableOpacity style={styles.shareMenuItem} onPress={exportarPdfConsolidado} accessibilityRole="button" accessibilityLabel="Descargar PDF consolidado">
                  <MaterialIcons name="picture-as-pdf" size={18} color={colors.danger} />
                  <Text style={styles.shareMenuText}>PDF (consolidado)</Text>
                </TouchableOpacity>
                <View style={styles.shareMenuDivider} />
                <TouchableOpacity style={styles.shareMenuItem} onPress={handleOpenMassDownload} accessibilityRole="button" accessibilityLabel="Descarga masiva de PDF por local">
                  <MaterialIcons name="download-for-offline" size={18} color={colors.inputCursor} />
                  <Text style={styles.shareMenuText}>Descarga masiva (PDF por local)</Text>
                </TouchableOpacity>
              </ScrollView>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
  );
}
