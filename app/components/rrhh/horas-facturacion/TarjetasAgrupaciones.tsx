import { StyleSheet, Text, View } from 'react-native';
import { useBreakpoint } from '../../../hooks/useBreakpoint';
import { colors, fontSizes, SPACING } from '../../../constants/theme';
import { BarraProgreso } from '../../ui/BarraProgreso';
import { Tarjeta } from '../../ui/Tarjeta';
import { coloresMargen } from './EtiquetaMargen';
import { fmtHoras, proporcionBarra, textoMargen, tonoMargen, type ResumenMargen } from './modelo';

export type GrupoHoras = {
  id: string;
  nombre: string;
  /** Color de la agrupación (dato del usuario): solo se usa como punto junto al nombre. */
  color: string;
  nLocales: number;
  margen: ResumenMargen;
};

type Props = {
  grupos: GrupoHoras[];
  /** Sin el título «Agrupaciones» (móvil: ya lo da la pestaña). */
  sinTitulo?: boolean;
};

/** Una tarjeta por agrupación, en dos columnas: margen, barra de ocupación y cifras. */
export function TarjetasAgrupaciones({ grupos, sinTitulo }: Props) {
  const { isPhone } = useBreakpoint();
  if (grupos.length === 0) return null;
  return (
    <View style={styles.bloque}>
      {sinTitulo ? null : <Text style={styles.titulo} accessibilityRole="header">Agrupaciones</Text>}
      <View style={styles.rejilla}>
        {grupos.map((g) => {
          const m = g.margen;
          const tono = tonoMargen(m.margen);
          const barra = proporcionBarra(m.horasCuadrante, m.horasPosibles);
          return (
            <Tarjeta elevada key={g.id} style={[styles.tarjeta, isPhone ? styles.tarjetaUna : styles.tarjetaDos]}>
              <View style={styles.cabecera}>
                <View style={[styles.punto, { backgroundColor: g.color }]} />
                <Text style={styles.nombre} numberOfLines={1}>{g.nombre}</Text>
                <Text style={styles.nLocales}>{g.nLocales} {g.nLocales === 1 ? 'local' : 'locales'}</Text>
              </View>
              <Text style={[styles.margen, { color: coloresMargen(tono).text }]}>{textoMargen(m.margen)}</Text>
              <BarraProgreso
                valor={barra.relleno}
                excedido={barra.excedido}
                accessibilityLabel={`${g.nombre}: ocupación del cuadrante`}
              />
              <Text style={styles.cifras}>
                {fmtHoras(m.horasCuadrante)} en cuadrante · {fmtHoras(m.horasPosibles)} posibles
              </Text>
            </Tarjeta>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bloque: { gap: SPACING.sm },
  titulo: { fontSize: fontSizes[16], fontWeight: '700', color: colors.textStrong },
  rejilla: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.md },
  tarjeta: { gap: SPACING.sm, flexGrow: 1 },
  tarjetaDos: { flexBasis: '48%', minWidth: 260 },
  tarjetaUna: { flexBasis: '100%' },
  cabecera: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  punto: { width: 10, height: 10, borderRadius: 5 },
  nombre: { flex: 1, fontSize: fontSizes[16], fontWeight: '700', color: colors.textStrong },
  nLocales: { fontSize: fontSizes[12], color: colors.textSecondary },
  margen: { fontSize: fontSizes[14], fontWeight: '600' },
  cifras: { fontSize: fontSizes[13], color: colors.textSecondary, fontVariant: ['tabular-nums'] },
});
