import { useEffect, useState, type ReactNode } from 'react';
import { Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { colors, fontSizes, radius, statusColors, SPACING } from '../../../constants/theme';
import { Tarjeta } from '../../ui/Tarjeta';
import { EtiquetaMargen } from './EtiquetaMargen';
import { MensajeHoras } from './MensajeHoras';
import { fmtEur, fmtHoras, numeroEs, type AcumuladoHoras, type FilaLocalHoras, type ResumenMargen } from './modelo';

type Columna = { id: string; titulo: string; min: number; flex: number; numerica: boolean };

const COLUMNAS: Columna[] = [
  { id: 'local', titulo: 'Local', min: 190, flex: 1.6, numerica: false },
  { id: 'pasado', titulo: 'Facturado año pasado', min: 124, flex: 1, numerica: true },
  { id: 'este', titulo: 'Facturado este año', min: 124, flex: 1, numerica: true },
  { id: 'pct', titulo: '% personal', min: 112, flex: 0.8, numerica: true },
  { id: 'imp', titulo: '€ para personal', min: 124, flex: 1, numerica: true },
  { id: 'eurh', titulo: '€ / hora', min: 104, flex: 0.8, numerica: true },
  { id: 'hp', titulo: 'Horas posibles', min: 112, flex: 0.9, numerica: true },
  { id: 'hc', titulo: 'En cuadrante', min: 112, flex: 0.9, numerica: true },
  { id: 'margen', titulo: 'Margen', min: 112, flex: 0.9, numerica: true },
];

const ANCHO_MINIMO = COLUMNAS.reduce((s, c) => s + c.min, 0);

type Props = {
  filas: FilaLocalHoras[];
  /** Sumas de dinero de todos los locales (pie de tabla). */
  totales: AcumuladoHoras | null;
  /** Horas del pie: solo cuentan los locales que entran en el margen. */
  resumen: ResumenMargen | null;
  /** € por hora propio de cada local (0 = hereda el importe por defecto). */
  ratios: Record<string, number>;
  importeDefecto: number;
  onGuardarRatio: (localId: string, n: number) => void;
  avisoGuardado: 'ok' | 'error' | null;
};

/** Tabla «Por local» con el € / hora editable y la fila de total. */
export function TablaLocales({ filas, totales, resumen, ratios, importeDefecto, onGuardarRatio, avisoGuardado }: Props) {
  const hayExcluidos = (resumen?.excluidos.length ?? 0) > 0;
  return (
    <Tarjeta style={styles.tarjeta}>
      <Text style={styles.titulo} accessibilityRole="header">Por local</Text>

      <ScrollView horizontal showsHorizontalScrollIndicator contentContainerStyle={styles.scrollContenido}>
        <View style={styles.tabla}>
          <View style={styles.filaCabecera}>
            {COLUMNAS.map((c) => (
              <Celda key={c.id} col={c} cabecera>
                <Text style={[styles.cabeceraTexto, c.numerica && styles.derecha]}>{c.titulo}</Text>
              </Celda>
            ))}
          </View>

          {filas.map((f) => (
            <FilaLocal
              key={f.localId}
              f={f}
              ratio={ratios[f.localId] || 0}
              importeDefecto={importeDefecto}
              onGuardarRatio={onGuardarRatio}
            />
          ))}

          {totales && resumen && filas.length > 1 ? <FilaTotal totales={totales} resumen={resumen} /> : null}
        </View>
      </ScrollView>

      {avisoGuardado === 'ok' ? <MensajeHoras tono="success">Guardado</MensajeHoras> : null}
      {avisoGuardado === 'error' ? <MensajeHoras tono="danger">No se ha podido guardar</MensajeHoras> : null}

      {hayExcluidos && filas.length > 1 ? (
        <Text style={styles.ayuda}>Las horas del total solo suman los locales que entran en el margen.</Text>
      ) : null}
      <Text style={styles.ayuda}>
        € para personal = facturado del año pasado × % personal del local. Horas posibles = € para personal ÷ € por hora (se guarda por local, para todos los usuarios). Margen = horas posibles − horas en el cuadrante.
      </Text>
    </Tarjeta>
  );
}

function Celda({ col, cabecera, children }: { col: Columna; cabecera?: boolean; children: ReactNode }) {
  return (
    <View
      style={[
        styles.celda,
        { flexGrow: col.flex, flexBasis: col.min, minWidth: col.min },
        col.numerica && styles.celdaNumerica,
        cabecera && styles.celdaCabecera,
      ]}
    >
      {children}
    </View>
  );
}

function col(id: string): Columna {
  return COLUMNAS.find((c) => c.id === id) as Columna;
}

function FilaLocal({
  f,
  ratio,
  importeDefecto,
  onGuardarRatio,
}: {
  f: FilaLocalHoras;
  ratio: number;
  importeDefecto: number;
  onGuardarRatio: (localId: string, n: number) => void;
}) {
  const sinRatio = f.ratioPersonal == null;
  return (
    <View style={styles.fila}>
      <Celda col={col('local')}>
        <Text style={styles.nombre} numberOfLines={2}>{f.nombre}</Text>
        {!f.tieneAgora ? <Text style={styles.aviso}>Sin Ágora</Text> : null}
        {!f.tieneFactorial ? <Text style={styles.aviso}>Sin Factorial</Text> : null}
        {f.cuadranteSinDato ? <Text style={styles.aviso}>Sin datos del cuadrante</Text> : null}
      </Celda>
      <Celda col={col('pasado')}><Text style={styles.numero}>{fmtEur(f.comparativa)}</Text></Celda>
      <Celda col={col('este')}><Text style={styles.numero}>{fmtEur(f.real)}</Text></Celda>
      <Celda col={col('pct')}>
        {sinRatio
          ? <Text style={styles.sinConfigurar}>Sin configurar</Text>
          : <Text style={styles.numero}>{`${numeroEs(f.ratioPersonal as number, 0, 2)} %`}</Text>}
      </Celda>
      <Celda col={col('imp')}>
        <Text style={styles.numero}>{f.importePersonal != null ? fmtEur(f.importePersonal) : '—'}</Text>
      </Celda>
      <Celda col={col('eurh')}>
        <CampoCosteHora
          nombre={f.nombre}
          valor={ratio}
          defecto={importeDefecto}
          onConfirmar={(n) => onGuardarRatio(f.localId, n)}
        />
      </Celda>
      <Celda col={col('hp')}><Text style={[styles.numero, styles.fuerte]}>{fmtHoras(f.horasPosibles)}</Text></Celda>
      <Celda col={col('hc')}>
        <Text style={f.cuadranteSinDato ? styles.sinDato : styles.numero}>
          {f.cuadranteSinDato ? 'Sin dato' : fmtHoras(f.horasCuadradas)}
        </Text>
      </Celda>
      <Celda col={col('margen')}>
        <EtiquetaMargen margen={f.delta} sinDato={f.cuadranteSinDato ? 'Sin dato' : '—'} />
      </Celda>
    </View>
  );
}

function FilaTotal({ totales, resumen }: { totales: AcumuladoHoras; resumen: ResumenMargen }) {
  return (
    <View style={[styles.fila, styles.filaTotal]}>
      <Celda col={col('local')}><Text style={styles.totalTexto}>Total</Text></Celda>
      <Celda col={col('pasado')}><Text style={styles.totalNumero}>{fmtEur(totales.comparativa)}</Text></Celda>
      <Celda col={col('este')}><Text style={styles.totalNumero}>{fmtEur(totales.real)}</Text></Celda>
      <Celda col={col('pct')}><Text style={styles.totalNumero}>—</Text></Celda>
      <Celda col={col('imp')}>
        <Text style={styles.totalNumero}>{totales.importePersonal != null ? fmtEur(totales.importePersonal) : '—'}</Text>
      </Celda>
      <Celda col={col('eurh')}><Text style={styles.totalNumero}>—</Text></Celda>
      <Celda col={col('hp')}><Text style={styles.totalNumero}>{fmtHoras(resumen.horasPosibles)}</Text></Celda>
      <Celda col={col('hc')}><Text style={styles.totalNumero}>{fmtHoras(resumen.horasCuadrante)}</Text></Celda>
      <Celda col={col('margen')}><EtiquetaMargen margen={resumen.margen} /></Celda>
    </View>
  );
}

/**
 * «€ / hora» de un local. Confirma al salir del campo. Sin valor propio muestra el importe por
 * defecto como marcador (borde discontinuo) para dejar claro que se usa ese sin fijarlo.
 */
function CampoCosteHora({
  nombre,
  valor,
  defecto,
  onConfirmar,
}: {
  nombre: string;
  valor: number;
  defecto: number;
  onConfirmar: (n: number) => void;
}) {
  const [texto, setTexto] = useState(valor > 0 ? String(valor) : '');
  const [enfocado, setEnfocado] = useState(false);

  useEffect(() => {
    if (!enfocado) setTexto(valor > 0 ? String(valor) : '');
  }, [valor, enfocado]);

  return (
    <TextInput
      style={[styles.campo, valor <= 0 && defecto > 0 && styles.campoHeredado, enfocado && styles.campoEnfocado]}
      value={texto}
      onChangeText={(t) => setTexto(t.replace(',', '.').replace(/[^0-9.]/g, ''))}
      onFocus={() => setEnfocado(true)}
      onBlur={() => {
        setEnfocado(false);
        const n = parseFloat(texto);
        onConfirmar(Number.isFinite(n) && n > 0 ? n : 0);
      }}
      keyboardType="numeric"
      placeholder={defecto > 0 ? String(defecto) : '€/h'}
      placeholderTextColor={colors.textMuted}
      accessibilityLabel={`Euros por hora de ${nombre}`}
    />
  );
}

const styles = StyleSheet.create({
  tarjeta: { gap: SPACING.md },
  titulo: { fontSize: fontSizes[16], fontWeight: '700', color: colors.textStrong },
  scrollContenido: { flexGrow: 1, minWidth: ANCHO_MINIMO },
  tabla: { flexGrow: 1, minWidth: ANCHO_MINIMO },
  filaCabecera: {
    flexDirection: 'row',
    backgroundColor: colors.bg,
    borderTopLeftRadius: radius.md,
    borderTopRightRadius: radius.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  fila: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: colors.border, minHeight: 52 },
  filaTotal: { backgroundColor: colors.navActive, borderBottomWidth: 0, borderTopWidth: 2, borderTopColor: colors.borderStrong },
  celda: { paddingHorizontal: SPACING.sm, paddingVertical: SPACING.sm, justifyContent: 'center', gap: 2 },
  celdaNumerica: { alignItems: 'flex-end' },
  celdaCabecera: { paddingVertical: SPACING.sm },
  cabeceraTexto: { fontSize: fontSizes[12], fontWeight: '700', color: colors.textSecondary },
  derecha: { textAlign: 'right' },
  nombre: { fontSize: fontSizes[14], fontWeight: '600', color: colors.textStrong },
  aviso: { fontSize: fontSizes[12], color: statusColors.warning.text },
  numero: { fontSize: fontSizes[14], color: colors.textPrimary, fontVariant: ['tabular-nums'], textAlign: 'right' },
  fuerte: { fontWeight: '700', color: colors.textStrong },
  sinConfigurar: { fontSize: fontSizes[13], fontWeight: '600', color: statusColors.warning.text, textAlign: 'right' },
  sinDato: { fontSize: fontSizes[13], color: colors.textMuted, textAlign: 'right' },
  totalTexto: { fontSize: fontSizes[14], fontWeight: '700', color: colors.textStrong },
  totalNumero: { fontSize: fontSizes[14], fontWeight: '700', color: colors.textStrong, fontVariant: ['tabular-nums'], textAlign: 'right' },
  campo: {
    width: 84,
    minHeight: 36,
    paddingHorizontal: SPACING.sm,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.sm,
    backgroundColor: colors.surface,
    fontSize: fontSizes[14],
    color: colors.textPrimary,
    textAlign: 'right',
    fontVariant: ['tabular-nums'],
    ...(Platform.OS === 'web' ? { outlineStyle: 'none' as unknown as 'solid' } : {}),
  },
  campoHeredado: { borderStyle: 'dashed', backgroundColor: colors.bg },
  campoEnfocado: { borderColor: colors.accent, borderWidth: 2 },
  ayuda: { fontSize: fontSizes[12], color: colors.textSecondary, lineHeight: 17 },
});
