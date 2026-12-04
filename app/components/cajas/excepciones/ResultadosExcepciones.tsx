import { View, Text, ScrollView, TouchableOpacity, ActivityIndicator } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import type { ControlExcepcionesModel } from '../../../hooks/useControlExcepciones';
import { styles } from './estilos';
import { CabeceraTablaUsuarios, FilasTablaUsuarios } from './TablaUsuariosExcepciones';
import { CabeceraTablaDetalle, FilasTablaDetalle } from './TablaDetalleExcepciones';

export function ResultadosExcepciones({ model }: { model: ControlExcepcionesModel }) {
  const { error, loading, rows, onConsultar, agrupar } = model;
  return (
    <>
      {error ? (
        <View style={styles.errorWrap}>
          <Text style={styles.errorText}>{error}</Text>
          <TouchableOpacity style={styles.retryBtn} onPress={onConsultar}>
            <MaterialIcons name="refresh" size={20} color="#0ea5e9" />
            <Text style={styles.retryBtnText}>Reintentar</Text>
          </TouchableOpacity>
        </View>
      ) : loading && rows.length === 0 ? (
        <View style={styles.loadingWrap}>
          <ActivityIndicator size="large" color="#0ea5e9" />
          <Text style={styles.loadingText}>Consultando Ágora…</Text>
        </View>
      ) : (
        <ScrollView horizontal style={styles.tableScroll} showsHorizontalScrollIndicator>
          <View style={styles.tableWrapper}>
            {agrupar ? <CabeceraTablaUsuarios /> : <CabeceraTablaDetalle model={model} />}
            <ScrollView style={styles.tableInner} showsVerticalScrollIndicator>
              <View style={styles.table}>
                {agrupar ? <FilasTablaUsuarios model={model} /> : <FilasTablaDetalle model={model} />}
              </View>
            </ScrollView>
          </View>
        </ScrollView>
      )}
    </>
  );
}
