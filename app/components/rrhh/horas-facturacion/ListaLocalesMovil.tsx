import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { colors, fontSizes, statusColors, MIN_TOUCH, SPACING } from '../../../constants/theme';
import { Tarjeta } from '../../ui/Tarjeta';
import { CampoCosteHora } from './CampoCosteHora';
import { EtiquetaMargen } from './EtiquetaMargen';
import { MensajeHoras } from './MensajeHoras';
import { fmtEur, fmtHoras, numeroEs, textoMargen, type AcumuladoHoras, type FilaLocalHoras, type ResumenMargen } from './modelo';

type Props = {
  filas: FilaLocalHoras[];
  /** Sumas de dinero de todos los locales. */
  totales: AcumuladoHoras | null;
  /** Horas del total: solo cuentan los locales que entran en el margen. */
  resumen: ResumenMargen | null;
  ratios: Record<string, number>;
  importeDefecto: number;
  onGuardarRatio: (localId: string, n: number) => void;
  avisoGuardado: 'ok' | 'error' | null;
};

/** Móvil: una tarjeta por local, que se abre para ver todas sus cifras y editar el € / hora. */
export function ListaLocalesMovil({ filas, totales, resumen, ratios, importeDefecto, onGuardarRatio, avisoGuardado }: Props) {
  const [abiertos, setAbiertos] = useState<Set<string>>(() => new Set());
  const alternar = (id: string) =>
    setAbiertos((prev) => {
      const sig = new Set(prev);
      if (sig.has(id)) sig.delete(id);
      else sig.add(id);
      return sig;
    });

  return (
    <View style={styles.lista}>
      {avisoGuardado === 'ok' ? <MensajeHoras tono="success">Guardado</MensajeHoras> : null}
      {avisoGuardado === 'error' ? <MensajeHoras tono="danger">No se ha podido guardar</MensajeHoras> : null}

      {filas.map((f) => {
        const abierto = abiertos.has(f.localId);
        const avisos = [
          !f.tieneAgora ? 'Sin Ágora' : null,
          !f.tieneFactorial ? 'Sin Factorial' : null,
          f.cuadranteSinDato ? 'Sin datos del cuadrante' : null,
          f.ratioPersonal == null ? 'Sin «Ratio personal (%)»' : null,
        ].filter((a): a is string => a != null);
        return (
          <Tarjeta elevada key={f.localId} style={styles.tarjeta}>
            <Pressable
              onPress={() => alternar(f.localId)}
              accessibilityRole="button"
              accessibilityState={{ expanded: abierto }}
              accessibilityLabel={`${f.nombre}: ${textoMargen(f.delta)}`}
              style={styles.cabecera}
            >
              <View style={styles.cabeceraTexto}>
                <Text style={styles.nombre} numberOfLines={2}>{f.nombre}</Text>
                <Text style={styles.cifras}>
                  {fmtHoras(f.horasPosibles)} posibles · {f.cuadranteSinDato ? 'Sin dato' : fmtHoras(f.horasCuadradas)} en cuadrante
                </Text>
                {avisos.map((a) => <Text key={a} style={styles.aviso}>{a}</Text>)}
              </View>
              <View style={styles.cabeceraDerecha}>
                <EtiquetaMargen margen={f.delta} sinDato={f.cuadranteSinDato ? 'Sin dato' : '—'} />
                <MaterialIcons name={abierto ? 'expand-less' : 'expand-more'} size={24} color={colors.textSecondary} />
              </View>
            </Pressable>

            {abierto ? (
              <View style={styles.detalle}>
                <Linea etiqueta="Facturado año pasado" valor={fmtEur(f.comparativa)} />
                <Linea etiqueta="Facturado este año" valor={fmtEur(f.real)} />
                <Linea
                  etiqueta="% personal"
                  valor={f.ratioPersonal == null ? 'Sin configurar' : `${numeroEs(f.ratioPersonal, 0, 2)} %`}
                  aviso={f.ratioPersonal == null}
                />
                <Linea etiqueta="€ para personal" valor={f.importePersonal != null ? fmtEur(f.importePersonal) : '—'} />
                <View style={styles.linea}>
                  <Text style={styles.lineaEtiqueta}>€ / hora</Text>
                  <CampoCosteHora
                    tactil
                    nombre={f.nombre}
                    valor={ratios[f.localId] || 0}
                    defecto={importeDefecto}
                    onConfirmar={(n) => onGuardarRatio(f.localId, n)}
                  />
                </View>
                <Linea etiqueta="Horas posibles" valor={fmtHoras(f.horasPosibles)} fuerte />
                <Linea etiqueta="En cuadrante" valor={f.cuadranteSinDato ? 'Sin dato' : fmtHoras(f.horasCuadradas)} />
              </View>
            ) : null}
          </Tarjeta>
        );
      })}

      {totales && resumen && filas.length > 1 ? (
        <Tarjeta elevada style={styles.tarjetaTotal}>
          <Text style={styles.nombre}>Total</Text>
          <Linea etiqueta="Facturado año pasado" valor={fmtEur(totales.comparativa)} />
          <Linea etiqueta="Facturado este año" valor={fmtEur(totales.real)} />
          <Linea etiqueta="€ para personal" valor={totales.importePersonal != null ? fmtEur(totales.importePersonal) : '—'} />
          <Linea etiqueta="Horas posibles" valor={fmtHoras(resumen.horasPosibles)} fuerte />
          <Linea etiqueta="En cuadrante" valor={fmtHoras(resumen.horasCuadrante)} />
          <View style={styles.linea}>
            <Text style={styles.lineaEtiqueta}>Margen</Text>
            <EtiquetaMargen margen={resumen.margen} />
          </View>
          {resumen.excluidos.length > 0 ? (
            <Text style={styles.ayuda}>Las horas del total solo suman los locales que entran en el margen.</Text>
          ) : null}
        </Tarjeta>
      ) : null}

      <Text style={styles.ayuda}>
        Horas posibles = facturado del año pasado × % personal ÷ € por hora. Margen = horas posibles − horas en el cuadrante. El € / hora se guarda por local, para todos los usuarios.
      </Text>
    </View>
  );
}

function Linea({ etiqueta, valor, fuerte, aviso }: { etiqueta: string; valor: string; fuerte?: boolean; aviso?: boolean }) {
  return (
    <View style={styles.linea}>
      <Text style={styles.lineaEtiqueta}>{etiqueta}</Text>
      <Text style={[styles.lineaValor, fuerte && styles.fuerte, aviso && styles.lineaAviso]}>{valor}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  lista: { gap: SPACING.md },
  tarjeta: { padding: 0, overflow: 'hidden' },
  tarjetaTotal: { gap: SPACING.xs },
  cabecera: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    minHeight: MIN_TOUCH,
    paddingVertical: SPACING.md,
    paddingHorizontal: SPACING.lg,
  },
  cabeceraTexto: { flex: 1, minWidth: 0, gap: 2 },
  cabeceraDerecha: { alignItems: 'flex-end', gap: SPACING.xs },
  nombre: { fontSize: fontSizes[16], fontWeight: '700', color: colors.textStrong },
  cifras: { fontSize: fontSizes[13], color: colors.textSecondary, fontVariant: ['tabular-nums'] },
  aviso: { fontSize: fontSizes[12], color: statusColors.warning.text },
  detalle: {
    gap: SPACING.xs,
    paddingHorizontal: SPACING.lg,
    paddingBottom: SPACING.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: SPACING.sm,
  },
  linea: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: SPACING.md, minHeight: 32 },
  lineaEtiqueta: { flex: 1, fontSize: fontSizes[14], color: colors.textSecondary },
  lineaValor: { fontSize: fontSizes[14], color: colors.textPrimary, fontVariant: ['tabular-nums'], textAlign: 'right' },
  lineaAviso: { color: statusColors.warning.text, fontWeight: '600' },
  fuerte: { fontWeight: '700', color: colors.textStrong },
  ayuda: { fontSize: fontSizes[12], color: colors.textSecondary, lineHeight: 17 },
});
