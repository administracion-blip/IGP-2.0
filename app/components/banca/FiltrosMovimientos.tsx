/**
 * Filtros de la vista «Movimientos»: empresa, cuenta (o IBAN escrito a mano), rango
 * de fechas, «Sin conciliar» y «Quitar filtros». Viven fuera de `TablaBasica` porque
 * sus estados de carga y de error sustituyen la tabla entera.
 * Mismo aspecto y comportamiento que tenían en la pantalla (checkpoint B: solo trocear).
 */

import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { MIN_TOUCH } from '../../constants/layout';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { RangoFechas } from '../RangoFechas';
import { SelectorDesplegable, type OpcionDesplegable } from '../SelectorDesplegable';
import type { FiltrosMovimientos as FiltrosMovimientosValor } from '../../types/banca';

type Props = {
  filtros: FiltrosMovimientosValor;
  empresasOpciones: OpcionDesplegable[];
  empresasCargando: boolean;
  cuentasOpciones: OpcionDesplegable[];
  /** El selector de cuentas muestra «cargando» mientras no hay cuentas conocidas. */
  cuentasCargando: boolean;
  ibanManual: string;
  onIbanManualChange: (texto: string) => void;
  onAplicarIbanManual: () => void;
  hayFiltro: boolean;
  onElegirEmpresa: (id: string) => void;
  onElegirCuenta: (iban: string) => void;
  onCambiarFiltros: (parcial: Partial<FiltrosMovimientosValor>) => void;
  onAlternarPendientes: () => void;
  onLimpiar: () => void;
};

export function FiltrosMovimientos({
  filtros,
  empresasOpciones,
  empresasCargando,
  cuentasOpciones,
  cuentasCargando,
  ibanManual,
  onIbanManualChange,
  onAplicarIbanManual,
  hayFiltro,
  onElegirEmpresa,
  onElegirCuenta,
  onCambiarFiltros,
  onAlternarPendientes,
  onLimpiar,
}: Props) {
  const { isCompact, shouldStackToolbar } = useBreakpoint();
  return (
    <View style={[styles.filtros, shouldStackToolbar && styles.filtrosApilados]}>
      <SelectorDesplegable
        icono="business"
        tituloLista="Empresa"
        iconoLista="business"
        placeholder="Todas las empresas"
        opciones={empresasOpciones}
        valorId={filtros.empresaId}
        onSeleccionar={onElegirEmpresa}
        loading={empresasCargando}
        buscador={empresasOpciones.length > 12}
        buscadorPlaceholder="Buscar empresa…"
        compact
        style={styles.filtroSelector}
      />
      <SelectorDesplegable
        icono="account-balance"
        tituloLista="Cuenta bancaria"
        iconoLista="account-balance"
        placeholder="Todas las cuentas"
        opciones={cuentasOpciones}
        valorId={filtros.iban}
        onSeleccionar={onElegirCuenta}
        loading={cuentasCargando}
        buscador={cuentasOpciones.length > 12}
        buscadorPlaceholder="Buscar IBAN…"
        vacioTexto="Todavía no hay cuentas con movimientos importados."
        compact
        style={styles.filtroSelectorAncho}
      />
      {cuentasOpciones.length <= 1 ? (
        <View style={styles.ibanManual}>
          <TextInput
            style={[styles.ibanInput, isCompact && styles.ibanInputComodo]}
            value={ibanManual}
            onChangeText={onIbanManualChange}
            onSubmitEditing={onAplicarIbanManual}
            placeholder="IBAN de la cuenta"
            placeholderTextColor="#94a3b8"
            autoCapitalize="characters"
            autoCorrect={false}
            returnKeyType="search"
          />
          <TouchableOpacity
            style={styles.ibanBtn}
            onPress={onAplicarIbanManual}
            accessibilityLabel="Buscar por IBAN"
          >
            <MaterialIcons name="search" size={16} color="#0ea5e9" />
          </TouchableOpacity>
        </View>
      ) : null}
      <RangoFechas
        desdeIso={filtros.desde}
        hastaIso={filtros.hasta}
        onChangeDesde={(iso) => onCambiarFiltros({ desde: iso })}
        onChangeHasta={(iso) => onCambiarFiltros({ hasta: iso })}
        placeholderDesde="Desde"
        placeholderHasta="Hasta"
        cellWidth={124}
        modoToolbar
      />
      <TouchableOpacity
        style={[styles.chip, filtros.estado ? styles.chipActivo : null, isCompact && styles.chipComodo]}
        onPress={onAlternarPendientes}
        accessibilityRole="button"
        accessibilityState={{ selected: Boolean(filtros.estado) }}
      >
        <MaterialIcons
          name={filtros.estado ? 'check-box' : 'check-box-outline-blank'}
          size={15}
          color={filtros.estado ? '#0369a1' : '#94a3b8'}
        />
        <Text style={[styles.chipTexto, filtros.estado ? styles.chipTextoActivo : null]}>
          Sin conciliar
        </Text>
      </TouchableOpacity>
      {hayFiltro ? (
        <TouchableOpacity
          style={[styles.chip, isCompact && styles.chipComodo]}
          onPress={onLimpiar}
          accessibilityLabel="Quitar filtros"
        >
          <MaterialIcons name="filter-alt-off" size={15} color="#94a3b8" />
          <Text style={styles.chipTexto}>Quitar filtros</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  filtros: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap', flex: 1, minWidth: 0 },
  filtrosApilados: { flexDirection: 'column', alignItems: 'stretch' },
  filtroSelector: { minWidth: 170, maxWidth: 240 },
  filtroSelectorAncho: { minWidth: 200, maxWidth: 300 },
  ibanManual: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  ibanInput: {
    minWidth: 190,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    fontSize: 12,
    color: '#334155',
  },
  ibanInputComodo: { minHeight: MIN_TOUCH, fontSize: 14 },
  ibanBtn: {
    padding: 7,
    borderRadius: 8,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 7,
    paddingHorizontal: 10,
    borderRadius: 8,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  chipComodo: { minHeight: MIN_TOUCH },
  chipActivo: { backgroundColor: '#e0f2fe', borderColor: '#bae6fd' },
  chipTexto: { fontSize: 11, fontWeight: '600', color: '#64748b' },
  chipTextoActivo: { color: '#0369a1' },
});
