import { View, Text, TouchableOpacity, TextInput, ScrollView } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import type { LocalItem } from './modelo';
import { styles } from './estilos';

type Props = {
  etiqueta: string;
  sinSeleccion: boolean;
  abierto: boolean;
  onAlternar: () => void;
  busqueda: string;
  onBusqueda: (t: string) => void;
  localesFiltrados: LocalItem[];
  seleccionados: Set<string>;
  onToggleLocal: (id: string) => void;
  onSeleccionarTodos: () => void;
  onQuitarTodos: () => void;
};

/** Desplegable de locales con búsqueda y selección múltiple. */
export function DesplegableLocales({
  etiqueta,
  sinSeleccion,
  abierto,
  onAlternar,
  busqueda,
  onBusqueda,
  localesFiltrados,
  seleccionados,
  onToggleLocal,
  onSeleccionarTodos,
  onQuitarTodos,
}: Props) {
  return (
    <View style={styles.localPickerAnchor}>
      <TouchableOpacity
        style={[styles.formInput, styles.formInputRow]}
        onPress={onAlternar}
        activeOpacity={0.7}
      >
        <Text
          style={[styles.formInputText, sinSeleccion && styles.formInputPlaceholder]}
          numberOfLines={1}
        >
          {etiqueta}
        </Text>
        <MaterialIcons name={abierto ? 'expand-less' : 'expand-more'} size={18} color="#64748b" />
      </TouchableOpacity>
      {abierto && (
        <View style={styles.dropdownWrap}>
          <TextInput
            style={styles.dropdownSearch}
            value={busqueda}
            onChangeText={onBusqueda}
            placeholder="Buscar local…"
            placeholderTextColor="#94a3b8"
          />
          <View style={styles.dropdownBulkRow}>
            <TouchableOpacity onPress={onSeleccionarTodos} style={styles.dropdownBulkBtn}>
              <MaterialIcons name="done-all" size={14} color="#0ea5e9" />
              <Text style={styles.dropdownBulkText}>Todos (lista)</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={onQuitarTodos} style={styles.dropdownBulkBtn}>
              <MaterialIcons name="remove-done" size={14} color="#64748b" />
              <Text style={[styles.dropdownBulkText, { color: '#64748b' }]}>Quitar lista</Text>
            </TouchableOpacity>
          </View>
          <ScrollView style={styles.dropdownScroll} keyboardShouldPersistTaps="handled">
            {localesFiltrados.length === 0 ? (
              <View style={styles.dropdownOption}>
                <Text style={styles.dropdownOptionText}>Sin resultados</Text>
              </View>
            ) : (
              localesFiltrados.map((l, idx) => {
                const id = l.id_Locales || '';
                const on = id && seleccionados.has(id);
                return (
                  <TouchableOpacity
                    key={id || `loc-${idx}`}
                    style={styles.dropdownOptionRow}
                    onPress={() => id && onToggleLocal(id)}
                    activeOpacity={0.7}
                  >
                    <MaterialIcons
                      name={on ? 'check-box' : 'check-box-outline-blank'}
                      size={20}
                      color={on ? '#0ea5e9' : '#94a3b8'}
                    />
                    <Text style={styles.dropdownOptionText} numberOfLines={1}>{l.nombre || '—'}</Text>
                  </TouchableOpacity>
                );
              })
            )}
          </ScrollView>
        </View>
      )}
    </View>
  );
}
