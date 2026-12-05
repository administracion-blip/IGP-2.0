/**
 * Cabecera de Banca: volver, título con descripción, «Importar extracto» (solo con
 * permiso) y el selector Movimientos / Cargas.
 */

import { StyleSheet, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import type { VistaBanca } from '../../hooks/useBanca';
import { colors, SPACING } from '../../constants/theme';
import { Boton } from '../ui/Boton';
import { CabeceraPagina } from '../ui/CabeceraPagina';
import { SelectorSegmentado } from '../ui/SelectorSegmentado';

type Props = {
  vista: VistaBanca;
  onCambiarVista: (vista: VistaBanca) => void;
  puedeImportar: boolean;
  onImportar: () => void;
  onVolver: () => void;
};

const SEGMENTOS = [
  { id: 'movimientos', titulo: 'Movimientos', icono: 'swap-vert' as const },
  { id: 'cargas', titulo: 'Cargas', icono: 'history' as const },
];

export function CabeceraBanca({ vista, onCambiarVista, puedeImportar, onImportar, onVolver }: Props) {
  const { isPhone } = useBreakpoint();
  return (
    <View style={styles.bloque}>
      <CabeceraPagina
        miga="Inicio"
        volverLabel="Volver al inicio"
        onVolver={onVolver}
        titulo="Banca"
        descripcion="Extractos bancarios importados y movimientos de las cuentas del grupo."
        accion={
          puedeImportar ? (
            <Boton
              titulo="Importar extracto"
              onPress={onImportar}
              icono={<MaterialIcons name="cloud-upload" size={18} color={colors.surface} />}
            />
          ) : undefined
        }
      />
      <View style={isPhone ? styles.segmentoCompleto : styles.segmento}>
        <SelectorSegmentado
          tono="neutro"
          accessibilityLabel="Vista de Banca"
          opciones={SEGMENTOS}
          valorId={vista}
          onCambiar={(id) => onCambiarVista(id as VistaBanca)}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bloque: { gap: SPACING.md },
  segmento: { width: 360, maxWidth: '100%' },
  segmentoCompleto: { width: '100%' },
});
