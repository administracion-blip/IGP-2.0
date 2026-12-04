import { View, Text, TouchableOpacity } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { styles } from './estilos';
import { TYPE_COLOR, TYPE_LABEL, formatMoneda, type ExceptionType } from './modelo';
import type { ControlExcepcionesModel } from '../../../hooks/useControlExcepciones';
export function KpisExcepciones({ model }: { model: ControlExcepcionesModel }) {
  const {
    kpis, filtroTipo, toggleTipo, setFiltroTipo, setCurrentPage
  } = model;
  return (
      <View style={styles.kpisRow}>
        {(['invitacion', 'promocion', 'descuento', 'anulacion', 'consumo'] as ExceptionType[]).map((t) => {
          const k = kpis[t];
          const color = TYPE_COLOR[t];
          const active = filtroTipo.has(t);
          return (
            <TouchableOpacity
              key={t}
              onPress={() => toggleTipo(t)}
              activeOpacity={0.85}
              style={[
                styles.kpiCard,
                { backgroundColor: color.bg, borderColor: color.border },
                active && styles.kpiCardActive,
              ]}
            >
              <Text style={[styles.kpiLabel, { color: color.text }]}>{TYPE_LABEL[t]}</Text>
              <Text style={[styles.kpiValue, { color: color.text }]}>{formatMoneda(k.total)}</Text>
              <Text style={[styles.kpiCount, { color: color.text }]}>{k.count} {k.count === 1 ? 'registro' : 'registros'}</Text>
            </TouchableOpacity>
          );
        })}
        {filtroTipo.size > 0 && (
          <TouchableOpacity style={styles.kpiClearBtn} onPress={() => { setFiltroTipo(new Set()); setCurrentPage(1); }}>
            <MaterialIcons name="filter-alt-off" size={14} color="#64748b" />
            <Text style={styles.kpiClearText}>Quitar filtro</Text>
          </TouchableOpacity>
        )}
      </View>
  );
}
