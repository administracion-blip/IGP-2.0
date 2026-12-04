/**
 * Control de Excepciones (Cajas)
 * Revisa invitaciones, descuentos manuales y anulaciones registrados en Ágora
 * para un rango de fechas y locales seleccionados.
 *
 * Fuente: GET /api/agora/invoices/exceptions (cacheado 2 min en backend).
 * La pantalla solo compone los bloques. El estado vive en useControlExcepciones.
 */

import { View, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useControlExcepciones } from '../../hooks/useControlExcepciones';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { colors, SPACING, MIN_TOUCH } from '../../constants/theme';
import { styles } from '../../components/cajas/excepciones/estilos';
import { CabeceraExcepciones } from '../../components/cajas/excepciones/CabeceraExcepciones';
import { FiltrosExcepciones } from '../../components/cajas/excepciones/FiltrosExcepciones';
import { KpisExcepciones } from '../../components/cajas/excepciones/KpisExcepciones';
import { BarraResultadosExcepciones } from '../../components/cajas/excepciones/BarraResultadosExcepciones';
import { ResultadosExcepciones } from '../../components/cajas/excepciones/ResultadosExcepciones';
import { MenuDescargaExcepciones } from '../../components/cajas/excepciones/MenuDescargaExcepciones';
import { DescargaMasivaExcepciones } from '../../components/cajas/excepciones/DescargaMasivaExcepciones';
import { Boton } from '../../components/ui/Boton';

export default function ControlExcepcionesScreen() {
  const model = useControlExcepciones();
  const { isPhone } = useBreakpoint();
  const insets = useSafeAreaInsets();
  return (
    <View style={styles.container}>
      <CabeceraExcepciones model={model} />
      <FiltrosExcepciones model={model} />
      {isPhone ? <KpisExcepciones model={model} /> : null}
      <View style={styles.contentBelow}>
        <BarraResultadosExcepciones model={model} />
        <ResultadosExcepciones model={model} />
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
