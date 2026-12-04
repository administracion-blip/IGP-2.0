import { View, Text } from 'react-native';
import { formatFecha } from './modelo';
import { MenuDescargaHoras } from './MenuDescargaHoras';
import { styles } from './estilos';

type Props = {
  from: string;
  to: string;
  nLocales: number;
  menuAbierto: boolean;
  onAlternarMenu: () => void;
  onExcel: () => void;
  onPdf: () => void;
};

/** Rango y nº de locales del cálculo, con el menú de descargas. */
export function BarraResultadosHoras({ from, to, nLocales, menuAbierto, onAlternarMenu, onExcel, onPdf }: Props) {
  return (
    <View style={styles.resultadosHeader}>
      <Text style={styles.rangoText}>
        {formatFecha(from)} → {formatFecha(to)} · {nLocales} local{nLocales !== 1 ? 'es' : ''}
      </Text>
      <MenuDescargaHoras abierto={menuAbierto} onAlternar={onAlternarMenu} onExcel={onExcel} onPdf={onPdf} />
    </View>
  );
}
