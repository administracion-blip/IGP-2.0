import { StyleSheet, Text, View } from 'react-native';
import { useBreakpoint } from '../../../hooks/useBreakpoint';
import { colors, fontSizes, SPACING } from '../../../constants/theme';
import { Tarjeta } from '../../ui/Tarjeta';
import {
  enteroEs,
  fechaHoraEs,
  importeEnteroEs,
  importeEs,
  type ResumenDiaSemana,
} from './modelo';

type Props = {
  totalFacturado: number;
  registros: number;
  /** `updatedAt` más reciente de lo cargado (ISO), o null. */
  ultimaActualizacionIso: string | null;
  /** Rango pedido, ya en formato español (p. ej. «01/10/2026 – 31/12/2026»). */
  rangoTexto: string;
  /** Media por día de la semana de lo filtrado; null si no hay cierres. */
  porDiaSemana: ResumenDiaSemana | null;
};

const ALTO_MAX_BARRAS = 44;
const ALTO_MIN_BARRA = 4;

/** Mini gráfica de siete barras (lunes a domingo), solo la forma. Decorativa. */
function MiniBarrasSemana({ resumen }: { resumen: ResumenDiaSemana }) {
  const maximo = resumen.mejor.media as number;
  return (
    <View
      style={styles.barras}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {resumen.dias.map((d) => {
        const media = d.media;
        const alto = media === null || maximo <= 0
          ? ALTO_MIN_BARRA
          : Math.max(ALTO_MIN_BARRA, Math.round((Math.max(media, 0) / maximo) * ALTO_MAX_BARRAS));
        const sobreMedia = media !== null && media > resumen.mediaSemanal;
        return (
          <View
            key={d.id}
            style={[styles.barra, { height: alto }, sobreMedia ? styles.barraAlta : styles.barraBaja]}
          />
        );
      })}
    </View>
  );
}

/** Tarjetas: lo facturado, cuántos cierres se ven, cuándo se actualizó el dato más reciente y la media por día de la semana. */
export function ResumenCierres({ totalFacturado, registros, ultimaActualizacionIso, rangoTexto, porDiaSemana }: Props) {
  const { isPhone } = useBreakpoint();
  const mejor = porDiaSemana ? `Mejor: ${porDiaSemana.mejor.label} ${importeEnteroEs(porDiaSemana.mejor.media as number)}` : null;
  const peor = porDiaSemana ? `Peor: ${porDiaSemana.peor.label} ${importeEnteroEs(porDiaSemana.peor.media as number)}` : null;

  return (
    <View style={styles.fila}>
      <Tarjeta elevada style={[styles.tarjeta, isPhone && styles.tarjetaMovilAncha]}>
        <Text style={styles.etiqueta}>Total facturado</Text>
        <Text style={[styles.valor, isPhone && styles.valorMovil]} accessibilityLabel={`Total facturado ${importeEs(totalFacturado)}`}>
          {importeEs(totalFacturado)}
        </Text>
        <Text style={styles.nota}>Suma de los cierres que se ven con los filtros</Text>
      </Tarjeta>

      <Tarjeta elevada style={[styles.tarjeta, isPhone && styles.tarjetaMovil]}>
        <Text style={styles.etiqueta}>Registros</Text>
        <Text style={[styles.valor, isPhone && styles.valorMovil]}>{enteroEs(registros)}</Text>
        <Text style={styles.nota}>Del {rangoTexto}</Text>
      </Tarjeta>

      <Tarjeta elevada style={[styles.tarjeta, isPhone && styles.tarjetaMovil]}>
        <Text style={styles.etiqueta}>Última actualización</Text>
        <Text style={[styles.valor, isPhone && styles.valorMovil]}>{ultimaActualizacionIso ? fechaHoraEs(ultimaActualizacionIso) : '—'}</Text>
        <Text style={styles.nota}>Dato más reciente cargado desde Ágora</Text>
      </Tarjeta>

      <Tarjeta elevada style={[styles.tarjeta, styles.tarjetaSemana, isPhone && styles.tarjetaMovilAncha]}>
        <Text style={styles.etiqueta}>Por día de la semana</Text>
        {porDiaSemana ? (
          <>
            <Text style={styles.valorSemana}>{mejor}</Text>
            <Text style={styles.nota}>{peor}</Text>
            <MiniBarrasSemana resumen={porDiaSemana} />
          </>
        ) : (
          <Text style={styles.valor}>—</Text>
        )}
      </Tarjeta>
    </View>
  );
}

const styles = StyleSheet.create({
  fila: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.md },
  tarjeta: { flexGrow: 1, flexBasis: 220, minWidth: 200, gap: SPACING.xs },
  // Móvil: Total y Por día de la semana a todo el ancho; Registros y Última, de dos en dos.
  tarjetaMovil: { flexBasis: 140, minWidth: 140 },
  tarjetaMovilAncha: { flexBasis: '100%', minWidth: 0 },
  // Más ancha: deja sitio a las barras de fondo sin pisar el texto.
  tarjetaSemana: { flexBasis: 260, minWidth: 240, position: 'relative', overflow: 'hidden' },
  etiqueta: { fontSize: fontSizes[13], fontWeight: '600', color: colors.textSecondary },
  valor: { fontSize: fontSizes[24], fontWeight: '700', color: colors.textStrong, fontVariant: ['tabular-nums'] },
  valorMovil: { fontSize: fontSizes[18] },
  valorSemana: { fontSize: fontSizes[16], fontWeight: '700', color: colors.textStrong, fontVariant: ['tabular-nums'] },
  nota: { fontSize: fontSizes[13], color: colors.textSecondary, fontVariant: ['tabular-nums'] },
  barras: {
    position: 'absolute',
    right: SPACING.lg,
    bottom: SPACING.md,
    height: ALTO_MAX_BARRAS,
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 3,
  },
  barra: { width: 8, borderRadius: 2 },
  barraAlta: { backgroundColor: colors.accent },
  barraBaja: { backgroundColor: colors.accentMuted },
});
