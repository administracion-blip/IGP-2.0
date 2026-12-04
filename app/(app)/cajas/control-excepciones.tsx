/**
 * Control de Excepciones (Cajas)
 * Revisa invitaciones, descuentos manuales y anulaciones registrados en Ágora
 * para un rango de fechas y locales seleccionados.
 *
 * Fuente: GET /api/agora/invoices/exceptions (cacheado 2 min en backend).
 * La pantalla solo compone los bloques. El estado vive en useControlExcepciones.
 */

import { useRef, useState } from 'react';
import { View, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useControlExcepciones } from '../../hooks/useControlExcepciones';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { colors, radius, SPACING, MIN_TOUCH } from '../../constants/theme';
import { styles } from '../../components/cajas/excepciones/estilos';
import { CabeceraExcepciones } from '../../components/cajas/excepciones/CabeceraExcepciones';
import { FiltrosExcepciones } from '../../components/cajas/excepciones/FiltrosExcepciones';
import { KpisExcepciones } from '../../components/cajas/excepciones/KpisExcepciones';
import { BarraResultadosExcepciones } from '../../components/cajas/excepciones/BarraResultadosExcepciones';
import { ResultadosExcepciones } from '../../components/cajas/excepciones/ResultadosExcepciones';
import { MenuDescargaExcepciones } from '../../components/cajas/excepciones/MenuDescargaExcepciones';
import { DescargaMasivaExcepciones } from '../../components/cajas/excepciones/DescargaMasivaExcepciones';
import { Boton } from '../../components/ui/Boton';
import { EstadoVacio } from '../../components/ui/EstadoVacio';
import { Skeleton } from '../../components/ui/Skeleton';

export default function ControlExcepcionesScreen() {
  const model = useControlExcepciones();
  const { isPhone } = useBreakpoint();
  const insets = useSafeAreaInsets();
  const [hojaFiltros, setHojaFiltros] = useState(false);
  const refDesde = useRef<View>(null);
  const cambiarFiltros = () => {
    if (isPhone) {
      setHojaFiltros(true);
      return;
    }
    const nodo = refDesde.current as unknown as { querySelector?: (sel: string) => { focus?: () => void } | null } | null;
    nodo?.querySelector?.('input')?.focus?.();
  };

  if (model.permisoPendiente) {
    return (
      <View style={styles.container} accessibilityLabel="Cargando excepciones">
        <Skeleton ancho="40%" alto={28} />
        <Skeleton alto={MIN_TOUCH} />
        <Skeleton alto={120} radio={radius.lg} />
      </View>
    );
  }

  if (!model.puedeVer) {
    return (
      <View style={styles.container}>
        <EstadoVacio icon="lock-outline" mensaje="No tienes permiso para ver esta pantalla." />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <CabeceraExcepciones model={model} />
      <FiltrosExcepciones
        model={model}
        hojaAbierta={hojaFiltros}
        onHoja={setHojaFiltros}
        refDesde={refDesde}
      />
      {isPhone ? <KpisExcepciones model={model} /> : null}
      <View style={styles.contentBelow}>
        <BarraResultadosExcepciones model={model} />
        <ResultadosExcepciones model={model} onCambiarFiltros={cambiarFiltros} />
      </View>
      {isPhone ? (
        <View style={[stylesMovil.consultar, { paddingBottom: Math.max(insets.bottom, SPACING.sm) }]}>
          <Boton
            titulo="Consultar"
            onPress={model.onConsultar}
            disabled={model.loading}
            cargando={model.loading}
            anchoCompleto
          />
        </View>
      ) : null}
      <MenuDescargaExcepciones model={model} />
      <DescargaMasivaExcepciones model={model} />
    </View>
  );
}

const stylesMovil = StyleSheet.create({
  consultar: {
    paddingHorizontal: SPACING.md,
    paddingTop: SPACING.sm,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    minHeight: MIN_TOUCH,
  },
});
