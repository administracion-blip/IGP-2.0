import { useState } from 'react';
import { View, Text, TextInput, Pressable, ScrollView, StyleSheet } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import {
  colors,
  fontFamily,
  fontSizes,
  inputCursorProps,
  MIN_TOUCH,
  radius,
  SPACING,
} from '../../../constants/theme';
import { styles, tactil } from './facturaDetalleStyles';

type ItemEmpresa = { id_empresa: string; nombre: string; cif: string };

type Props<T extends ItemEmpresa> = {
  titulo: string;
  pista?: string;
  placeholder: string;
  /** Hay una empresa elegida: se muestra su tarjeta compacta con «Cambiar». */
  seleccionado: boolean;
  nombre: string;
  /** Líneas de detalle de la empresa elegida (CIF y dirección, email, IBAN…). */
  detalle: string[];
  busqueda: string;
  onBusqueda: (texto: string) => void;
  abierto: boolean;
  onAbrir: () => void;
  onCerrar: () => void;
  resultados: T[];
  onSeleccionar: (e: T) => void;
  editable: boolean;
  /** Táctil (tablet/móvil): filas y campo de 44 px, texto de 16 px. */
  tactilActivo: boolean;
  /** Los desplegables de las dos partes se apilan: el de arriba lleva el zIndex mayor. */
  zIndex: number;
  /** Ancho de la parte: se reparte a partes iguales en dos columnas. */
  style?: object;
};

/**
 * Empresa elegida como tarjeta compacta (nombre + detalle) con «Cambiar»; sin elegir, un buscador
 * por nombre o CIF con lista desplegable. Al cambiar, los datos actuales se mantienen hasta que
 * se elige otra empresa (o se cancela).
 */
export function FacturaDetalleSelectorEmpresa<T extends ItemEmpresa>({
  titulo,
  pista,
  placeholder,
  seleccionado,
  nombre,
  detalle,
  busqueda,
  onBusqueda,
  abierto,
  onAbrir,
  onCerrar,
  resultados,
  onSeleccionar,
  editable,
  tactilActivo,
  zIndex,
  style,
}: Props<T>) {
  const [cambiando, setCambiando] = useState(false);
  const mostrarBuscador = editable && (!seleccionado || cambiando);

  const cancelar = () => {
    setCambiando(false);
    onBusqueda('');
    onCerrar();
  };

  const elegir = (e: T) => {
    onSeleccionar(e);
    setCambiando(false);
  };

  return (
    <View style={[styles.section, style, { zIndex, overflow: 'visible' } as object]}>
      <Text style={styles.sectionTitle}>{titulo}</Text>
      {pista ? <Text style={styles.sectionHint}>{pista}</Text> : null}

      {seleccionado ? (
        <View style={local.tarjeta}>
          <View style={local.tarjetaTextos}>
            <Text style={local.nombre} numberOfLines={2}>{nombre}</Text>
            {detalle.map((linea) => (
              <Text key={linea} style={local.detalle} numberOfLines={2}>{linea}</Text>
            ))}
          </View>
          {editable && !cambiando ? (
            <Pressable
              onPress={() => setCambiando(true)}
              accessibilityRole="button"
              accessibilityLabel={`Cambiar ${titulo.replace(/\s*\*$/, '').toLowerCase()}`}
              hitSlop={6}
              style={({ pressed }) => [
                local.cambiar,
                tactilActivo && { minHeight: MIN_TOUCH },
                pressed && { backgroundColor: colors.accentMuted },
              ]}
            >
              <MaterialIcons name="swap-horiz" size={18} color={colors.accentPressed} />
              <Text style={local.cambiarTexto}>Cambiar</Text>
            </Pressable>
          ) : null}
        </View>
      ) : !editable ? (
        <Text style={styles.readOnlyInline}>Sin seleccionar</Text>
      ) : null}

      {mostrarBuscador ? (
        <View style={[styles.empresaSelector, seleccionado && { marginTop: SPACING.sm }]}>
          <TextInput
            style={[styles.input, tactilActivo && tactil.input]}
            placeholder={placeholder}
            placeholderTextColor={colors.textMuted}
            accessibilityLabel={placeholder}
            value={busqueda}
            onChangeText={(t) => {
              onBusqueda(t);
              onAbrir();
            }}
            onFocus={onAbrir}
            autoFocus={cambiando}
            {...inputCursorProps}
          />
          {abierto && resultados.length > 0 ? (
            <View style={styles.dropdown}>
              <ScrollView style={styles.dropdownScroll} nestedScrollEnabled keyboardShouldPersistTaps="handled">
                {resultados.slice(0, 20).map((e) => (
                  <Pressable
                    key={e.id_empresa}
                    onPress={() => elegir(e)}
                    accessibilityRole="button"
                    accessibilityLabel={`${e.nombre}, CIF ${e.cif}`}
                    style={({ pressed }) => [
                      styles.dropdownItem,
                      tactilActivo && { minHeight: MIN_TOUCH },
                      pressed && { backgroundColor: colors.accentMuted },
                    ]}
                  >
                    <Text style={[styles.dropdownName, { flex: 1 }]} numberOfLines={2}>{e.nombre}</Text>
                    <Text style={styles.dropdownCif}>{e.cif}</Text>
                  </Pressable>
                ))}
              </ScrollView>
            </View>
          ) : null}
          {abierto && busqueda.trim() && resultados.length === 0 ? (
            <Text style={styles.emptyText}>Sin resultados</Text>
          ) : null}
        </View>
      ) : null}
      {mostrarBuscador && cambiando ? (
        <Pressable
          onPress={cancelar}
          accessibilityRole="button"
          accessibilityLabel="Cancelar el cambio"
          style={[local.cancelar, tactilActivo && { minHeight: MIN_TOUCH }]}
        >
          <Text style={local.cambiarTexto}>Cancelar</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const local = StyleSheet.create({
  tarjeta: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING.sm,
    padding: SPACING.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bg,
  },
  tarjetaTextos: { flex: 1, minWidth: 0, gap: 2 },
  nombre: {
    fontFamily: fontFamily.semibold,
    fontSize: fontSizes[14],
    fontWeight: '600',
    color: colors.textStrong,
  },
  detalle: { fontSize: fontSizes[12], color: colors.textSecondary },
  cambiar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xs,
    borderRadius: radius.sm,
  },
  cambiarTexto: { fontSize: fontSizes[14], fontWeight: '600', color: colors.accentPressed },
  cancelar: {
    alignSelf: 'flex-start',
    justifyContent: 'center',
    paddingHorizontal: SPACING.sm,
    marginTop: SPACING.xs,
  },
});
