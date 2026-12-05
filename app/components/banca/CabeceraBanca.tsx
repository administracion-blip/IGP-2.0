/**
 * Cabecera de Banca: volver, título, pestañas Movimientos/Cargas y botón de importar.
 * Mismo aspecto y comportamiento que tenía en la pantalla (checkpoint B: solo trocear).
 */

import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { MIN_TOUCH } from '../../constants/layout';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import type { VistaBanca } from '../../hooks/useBanca';

type Props = {
  vista: VistaBanca;
  onCambiarVista: (vista: VistaBanca) => void;
  puedeImportar: boolean;
  onImportar: () => void;
  onVolver: () => void;
};

const PESTANAS: { id: VistaBanca; label: string; icono: 'swap-vert' | 'history' }[] = [
  { id: 'movimientos', label: 'Movimientos', icono: 'swap-vert' },
  { id: 'cargas', label: 'Cargas', icono: 'history' },
];

export function CabeceraBanca({ vista, onCambiarVista, puedeImportar, onImportar, onVolver }: Props) {
  const { isCompact, shouldStackToolbar } = useBreakpoint();
  return (
    <View style={[styles.cabecera, shouldStackToolbar && styles.cabeceraApilada]}>
      <View style={styles.cabeceraTitulo}>
        <TouchableOpacity style={styles.btnAtras} onPress={onVolver} accessibilityLabel="Volver">
          <MaterialIcons name="arrow-back" size={22} color="#334155" />
        </TouchableOpacity>
        <View style={styles.cabeceraTextos}>
          <Text style={styles.titulo}>Banca</Text>
          <Text style={styles.subtitulo}>
            Extractos bancarios importados y movimientos de las cuentas del grupo
          </Text>
        </View>
      </View>

      <View style={styles.cabeceraAcciones}>
        <View style={styles.pestanas}>
          {PESTANAS.map((op) => {
            const activa = vista === op.id;
            return (
              <TouchableOpacity
                key={op.id}
                style={[styles.pestana, activa && styles.pestanaActiva, isCompact && styles.pestanaComoda]}
                onPress={() => onCambiarVista(op.id)}
                accessibilityRole="tab"
                accessibilityState={{ selected: activa }}
              >
                <MaterialIcons name={op.icono} size={16} color={activa ? '#0369a1' : '#64748b'} />
                <Text style={[styles.pestanaTexto, activa && styles.pestanaTextoActivo]}>
                  {op.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
        {puedeImportar ? (
          <TouchableOpacity
            style={[styles.btnImportar, isCompact && styles.btnImportarComodo]}
            onPress={onImportar}
          >
            <MaterialIcons name="cloud-upload" size={16} color="#ffffff" />
            <Text style={styles.btnImportarTexto}>Importar extracto</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  cabecera: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 12,
    paddingTop: 12,
    paddingBottom: 4,
  },
  cabeceraApilada: { flexDirection: 'column', alignItems: 'stretch' },
  cabeceraTitulo: { flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1, minWidth: 0 },
  cabeceraTextos: { flex: 1, minWidth: 0 },
  btnAtras: { padding: 4 },
  titulo: { fontSize: 18, fontWeight: '700', color: '#334155' },
  subtitulo: { fontSize: 12, color: '#64748b' },
  cabeceraAcciones: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },

  pestanas: {
    flexDirection: 'row',
    gap: 4,
    padding: 3,
    borderRadius: 10,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  pestana: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 8,
  },
  pestanaComoda: { minHeight: MIN_TOUCH, paddingHorizontal: 14 },
  pestanaActiva: { backgroundColor: '#e0f2fe' },
  pestanaTexto: { fontSize: 12, fontWeight: '600', color: '#64748b' },
  pestanaTextoActivo: { color: '#0369a1' },
  btnImportar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: 8,
    backgroundColor: '#0ea5e9',
  },
  btnImportarComodo: { minHeight: MIN_TOUCH },
  btnImportarTexto: { fontSize: 12, fontWeight: '700', color: '#ffffff' },
});
