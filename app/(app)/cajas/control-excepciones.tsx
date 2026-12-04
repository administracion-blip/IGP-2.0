/**
 * Control de Excepciones (Cajas)
 * Revisa invitaciones, descuentos manuales y anulaciones registrados en Ágora
 * para un rango de fechas y locales seleccionados.
 *
 * Fuente: GET /api/agora/invoices/exceptions (cacheado 2 min en backend).
 * La pantalla solo compone los bloques. El estado vive en useControlExcepciones.
 */

import { View } from 'react-native';
import { useControlExcepciones } from '../../hooks/useControlExcepciones';
import { styles } from '../../components/cajas/excepciones/estilos';
import { CabeceraExcepciones } from '../../components/cajas/excepciones/CabeceraExcepciones';
import { FiltrosExcepciones } from '../../components/cajas/excepciones/FiltrosExcepciones';
import { KpisExcepciones } from '../../components/cajas/excepciones/KpisExcepciones';
import { BarraResultadosExcepciones } from '../../components/cajas/excepciones/BarraResultadosExcepciones';
import { ResultadosExcepciones } from '../../components/cajas/excepciones/ResultadosExcepciones';
import { MenuDescargaExcepciones } from '../../components/cajas/excepciones/MenuDescargaExcepciones';
import { DescargaMasivaExcepciones } from '../../components/cajas/excepciones/DescargaMasivaExcepciones';

export default function ControlExcepcionesScreen() {
  const model = useControlExcepciones();
  return (
    <View style={styles.container}>
      <CabeceraExcepciones model={model} />
      <FiltrosExcepciones model={model} />
      <View style={styles.contentBelow}>
        <KpisExcepciones model={model} />
        <BarraResultadosExcepciones model={model} />
        <ResultadosExcepciones model={model} />
      </View>
      <MenuDescargaExcepciones model={model} />
      <DescargaMasivaExcepciones model={model} />
    </View>
  );
}
