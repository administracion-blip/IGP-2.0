import { View, Text, ScrollView, TouchableOpacity, Pressable, Modal, ActivityIndicator } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { colors } from '../../../constants/theme';
import { styles } from './estilos';
import { formatBusinessDayLabel } from './modelo';
import type { ControlExcepcionesModel } from '../../../hooks/useControlExcepciones';
export function DescargaMasivaExcepciones({ model }: { model: ControlExcepcionesModel }) {
  const {
    showMassDownload, massDownloading, setShowMassDownload, consultedFrom, consultedTo, toggleMassAll,
    massSelectedLocals, locales, localesOrdenados, localesConDatos, toggleMassLocal, massProgress, handleMassDownload
  } = model;
  return (
      <Modal visible={showMassDownload} transparent animationType="fade" onRequestClose={() => !massDownloading && setShowMassDownload(false)}>
        <Pressable style={styles.shareOverlay} onPress={() => !massDownloading && setShowMassDownload(false)}>
          <Pressable onPress={() => { /* swallow */ }} style={styles.massModal}>
            <Text style={styles.massTitle}>Descarga masiva de PDF</Text>
            <Text style={styles.massSubtitle}>
              Periodo: {formatBusinessDayLabel(consultedFrom)} → {formatBusinessDayLabel(consultedTo)}
            </Text>
            <View style={styles.massSelectAllRow}>
              <TouchableOpacity
                style={styles.massCheckRow}
                onPress={toggleMassAll}
                disabled={massDownloading}
                accessibilityRole="checkbox"
                accessibilityLabel="Seleccionar todos"
              >
                <MaterialIcons
                  name={massSelectedLocals.size === locales.filter((l) => String(l.agoraCode ?? l.AgoraCode ?? '').trim()).length ? 'check-box' : 'check-box-outline-blank'}
                  size={20}
                  color={massSelectedLocals.size > 0 ? colors.accent : colors.textMuted}
                />
                <Text style={styles.massSelectAllText}>Seleccionar todos</Text>
              </TouchableOpacity>
              <Text style={styles.massCountText}>
                {massSelectedLocals.size} de {locales.filter((l) => String(l.agoraCode ?? l.AgoraCode ?? '').trim()).length}
              </Text>
            </View>
            <ScrollView style={styles.massListScroll} nestedScrollEnabled>
              {localesOrdenados.map((loc) => {
                const code = String(loc.agoraCode ?? loc.AgoraCode ?? '').trim();
                if (!code) return null;
                const nombre = String(loc.nombre ?? loc.Nombre ?? code);
                const checked = massSelectedLocals.has(code);
                const tieneDatos = localesConDatos.has(code);
                return (
                  <TouchableOpacity
                    key={code}
                    style={styles.massCheckRow}
                    onPress={() => toggleMassLocal(code)}
                    disabled={massDownloading}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked, disabled: massDownloading }}
                    accessibilityLabel={nombre}
                  >
                    <MaterialIcons
                      name={checked ? 'check-box' : 'check-box-outline-blank'}
                      size={20}
                      color={checked ? colors.accent : colors.borderStrong}
                    />
                    <Text style={[styles.massLocalName, checked && styles.massLocalNameSelected]}>
                      {nombre}
                      {!tieneDatos && <Text style={styles.massLocalHint}>  (consultará Ágora)</Text>}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
            {massDownloading && (
              <View style={styles.massProgressWrap}>
                <View style={styles.massProgressBarBg}>
                  <View style={[styles.massProgressBarFill, { width: `${massProgress.total > 0 ? Math.round((massProgress.current / massProgress.total) * 100) : 0}%` }]} />
                </View>
                <Text style={styles.massProgressText}>
                  {massProgress.current} / {massProgress.total}{massProgress.localName ? ` — ${massProgress.localName}` : ''}
                </Text>
              </View>
            )}
            <View style={styles.massActions}>
              <TouchableOpacity
                style={styles.massCancelBtn}
                onPress={() => !massDownloading && setShowMassDownload(false)}
                disabled={massDownloading}
                accessibilityRole="button"
                accessibilityLabel="Cancelar"
              >
                <Text style={styles.massCancelText}>Cancelar</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.massDownloadBtn, (massSelectedLocals.size === 0 || massDownloading) && styles.massDownloadBtnDisabled]}
                onPress={handleMassDownload}
                disabled={massSelectedLocals.size === 0 || massDownloading}
                accessibilityRole="button"
                accessibilityLabel="Descargar PDF de los locales seleccionados"
              >
                {massDownloading ? (
                  <ActivityIndicator size="small" color={colors.surface} />
                ) : (
                  <>
                    <MaterialIcons name="download" size={16} color={colors.surface} />
                    <Text style={styles.massDownloadText}>
                      Descargar {massSelectedLocals.size > 0 ? `(${massSelectedLocals.size})` : ''}
                    </Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
  );
}
