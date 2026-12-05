/**
 * Filtros de la vista «Movimientos»: empresa, cuenta (o IBAN escrito a mano), rango
 * de fechas, «Sin conciliar» y «Quitar filtros». Viven fuera de `TablaBasica` porque
 * sus estados de carga y de error sustituyen la tabla entera.
 */

import { StyleSheet, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { colors, SPACING } from '../../constants/theme';
import { RangoFechas } from '../RangoFechas';
import { RangoFechasTactil } from './RangoFechasTactil';
import { SelectorDesplegable, type OpcionDesplegable } from '../SelectorDesplegable';
import { ChipFiltro } from '../cajas/cierres-teoricos/ChipFiltro';
import { Boton } from '../ui/Boton';
import { Campo } from '../ui/Campo';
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
  const { isDesktop, isCompact, shouldStackToolbar } = useBreakpoint();
  const tactil = !isDesktop;
  const apilado = shouldStackToolbar;
  return (
    <View style={[styles.filtros, apilado && styles.filtrosApilados]}>
      <SelectorDesplegable
        icono="business"
        tituloLista="Empresa"
        accessibilityLabel="Empresa"
        iconoLista="business"
        placeholder="Todas las empresas"
        opciones={empresasOpciones}
        valorId={filtros.empresaId}
        onSeleccionar={onElegirEmpresa}
        loading={empresasCargando}
        buscador={empresasOpciones.length > 12}
        buscadorPlaceholder="Buscar empresa…"
        compact={isDesktop}
        style={apilado ? styles.selectorApilado : styles.selector}
      />
      <SelectorDesplegable
        icono="account-balance"
        tituloLista="Cuenta bancaria"
        accessibilityLabel="Cuenta bancaria"
        iconoLista="account-balance"
        placeholder="Todas las cuentas"
        opciones={cuentasOpciones}
        valorId={filtros.iban}
        onSeleccionar={onElegirCuenta}
        loading={cuentasCargando}
        buscador={cuentasOpciones.length > 12}
        buscadorPlaceholder="Buscar IBAN…"
        vacioTexto="Todavía no hay cuentas con movimientos importados."
        compact={isDesktop}
        style={apilado ? styles.selectorApilado : styles.selectorAncho}
      />
      {cuentasOpciones.length <= 1 ? (
        <View style={[styles.ibanManual, apilado && styles.ibanManualApilado]}>
          <View style={styles.ibanCampo}>
            <Campo
              value={ibanManual}
              onChangeText={onIbanManualChange}
              onSubmitEditing={onAplicarIbanManual}
              placeholder="IBAN de la cuenta"
              accessibilityLabel="IBAN de la cuenta"
              autoCapitalize="characters"
              autoCorrect={false}
              returnKeyType="search"
            />
          </View>
          <Boton
            titulo="Buscar"
            variante="secundario"
            onPress={onAplicarIbanManual}
            accessibilityLabel="Buscar por IBAN"
            icono={<MaterialIcons name="search" size={18} color={colors.textStrong} />}
          />
        </View>
      ) : null}
      {isCompact ? (
        <RangoFechasTactil
          desdeIso={filtros.desde}
          hastaIso={filtros.hasta}
          onChangeDesde={(iso) => onCambiarFiltros({ desde: iso })}
          onChangeHasta={(iso) => onCambiarFiltros({ hasta: iso })}
        />
      ) : (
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
      )}
      <ChipFiltro
        titulo="Sin conciliar"
        activo={Boolean(filtros.estado)}
        onPress={onAlternarPendientes}
        tactil={tactil}
      />
      {hayFiltro ? (
        <Boton
          titulo="Quitar filtros"
          variante="texto"
          onPress={onLimpiar}
          icono={<MaterialIcons name="filter-alt-off" size={18} color={colors.accentPressed} />}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  filtros: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, flexWrap: 'wrap', minWidth: 0 },
  filtrosApilados: { flexDirection: 'column', alignItems: 'stretch' },
  selector: { minWidth: 200, maxWidth: 260 },
  selectorAncho: { minWidth: 220, maxWidth: 320 },
  selectorApilado: { minWidth: 0, maxWidth: '100%', width: '100%' },
  ibanManual: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  ibanManualApilado: { width: '100%' },
  ibanCampo: { minWidth: 200, flexGrow: 1, flexShrink: 1 },
});
