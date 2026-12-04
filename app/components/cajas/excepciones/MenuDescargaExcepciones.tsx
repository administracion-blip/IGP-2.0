import { View, Text, ScrollView, TouchableOpacity, Pressable, Modal } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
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
                <TouchableOpacity style={styles.shareMenuItem} onPress={exportarExcel}>
                  <MaterialIcons name="table-chart" size={18} color="#16a34a" />
                  <Text style={styles.shareMenuText}>Excel (.xlsx)</Text>
                </TouchableOpacity>
                <View style={styles.shareMenuDivider} />
                <TouchableOpacity style={styles.shareMenuItem} onPress={exportarPdfResumen}>
                  <MaterialIcons name="assessment" size={18} color="#0369a1" />
                  <Text style={styles.shareMenuText}>PDF resumen por local + Top 10</Text>
                </TouchableOpacity>
                <View style={styles.shareMenuDivider} />
                <TouchableOpacity style={styles.shareMenuItem} onPress={exportarPdfConsolidado}>
                  <MaterialIcons name="picture-as-pdf" size={18} color="#dc2626" />
                  <Text style={styles.shareMenuText}>PDF (consolidado)</Text>
                </TouchableOpacity>
                <View style={styles.shareMenuDivider} />
                <TouchableOpacity style={styles.shareMenuItem} onPress={handleOpenMassDownload}>
                  <MaterialIcons name="download-for-offline" size={18} color="#7c3aed" />
                  <Text style={styles.shareMenuText}>Descarga masiva (PDF por local)</Text>
                </TouchableOpacity>
              </ScrollView>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
  );
}
