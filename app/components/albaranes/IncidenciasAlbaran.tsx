import { useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View, Platform, type TextStyle } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { SelectorDesplegable } from '../SelectorDesplegable';
import { colors, fontFamily, fontSizes, inputCursorProps, inputCursorStyle, radius, statusColors } from '../../constants/theme';
import { MIN_TOUCH, SPACING } from '../../constants/layout';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { formatCreadoEn } from '../../utils/formatFecha';
import {
  TIPOS_INCIDENCIA,
  etiquetaTipoIncidencia,
  type BorradorLinea,
  type IncidenciaAlbaran,
  type TipoIncidencia,
} from '../../lib/albaranesProveedor';

const MAX_COMENTARIO = 500;

/**
 * El `indice` guardado es el de la última carga. Tras quitar o reordenar líneas,
 * esa posición ya no es la del borrador: se manda solo si no se ha movido, o la
 * posición actual si el producto es único. Si no, la incidencia queda del albarán.
 */
function indiceEnBorrador(lineas: BorradorLinea[], clave: string | null): number | null {
  if (!clave) return null;
  const pos = lineas.findIndex((l) => l.clave === clave);
  if (pos < 0) return null;
  const linea = lineas[pos];
  if (linea.indice != null && linea.indice === pos) return pos;
  if (linea.productId && lineas.filter((l) => l.productId === linea.productId).length === 1) return pos;
  return null;
}

type Alta = {
  tipoIncidencia: TipoIncidencia;
  comentario: string;
  lineaIndice: number | null;
  productId: string | null;
};

type Props = {
  incidencias: IncidenciaAlbaran[];
  lineas: BorradorLinea[];
  hayProveedor: boolean;
  editable: boolean;
  ocupado: boolean;
  onCrear: (alta: Alta) => Promise<boolean> | boolean;
  onCerrar: (n: number) => void;
  onBorrar: (n: number) => void;
};

export function IncidenciasAlbaran({
  incidencias,
  lineas,
  hayProveedor,
  editable,
  ocupado,
  onCrear,
  onCerrar,
  onBorrar,
}: Props) {
  const { isPhone, shouldStackPanels } = useBreakpoint();
  const [tipo, setTipo] = useState<TipoIncidencia>('otro');
  const [comentario, setComentario] = useState('');
  const [lineaClave, setLineaClave] = useState<string | null>(null);

  const opcionesTipo = TIPOS_INCIDENCIA.map((id) => ({ id, titulo: etiquetaTipoIncidencia(id) }));
  const opcionesLinea = [
    { id: '', titulo: 'Sin línea' },
    ...lineas.map((l, i) => ({
      id: l.clave,
      titulo: l.descripcionLeida || l.productName || `Línea ${i + 1}`,
    })),
  ];

  const comentarioOk = comentario.trim().length > 0 && comentario.trim().length <= MAX_COMENTARIO;

  const crear = async () => {
    if (!comentarioOk || !editable || ocupado) return;
    const linea = lineas.find((l) => l.clave === lineaClave);
    const ok = await onCrear({
      tipoIncidencia: tipo,
      comentario: comentario.trim(),
      lineaIndice: indiceEnBorrador(lineas, lineaClave),
      productId: linea?.productId ?? null,
    });
    if (ok) {
      setComentario('');
      setLineaClave(null);
    }
  };

  return (
    <View style={styles.wrap}>
      {incidencias.length === 0 ? <Text style={styles.vacio}>Sin incidencias.</Text> : null}
      {incidencias.map((inc) => (
        <View key={inc.n} style={[styles.tarjeta, inc.estado === 'cerrada' && styles.cerrada]}>
          <View style={styles.cab}>
            <Text style={styles.tipo}>{etiquetaTipoIncidencia(inc.tipoIncidencia)}</Text>
            <Text style={[styles.estado, inc.estado === 'cerrada' ? styles.estadoCerrada : styles.estadoAbierta]}>
              {inc.estado === 'cerrada' ? 'Cerrada' : 'Abierta'}
            </Text>
          </View>
          <Text style={styles.comentario}>{inc.comentario}</Text>
          <Text style={styles.meta}>
            {[
              inc.lineaIndice != null ? `Línea ${inc.lineaIndice}` : null,
              inc.creadoPor,
              inc.creadoEn ? formatCreadoEn(inc.creadoEn) : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </Text>
          {editable ? (
            <View style={styles.acciones}>
              {inc.estado !== 'cerrada' ? (
                <TouchableOpacity
                  style={[styles.btn, isPhone && styles.tactil]}
                  disabled={ocupado}
                  onPress={() => onCerrar(inc.n)}
                >
                  <MaterialIcons name="check" size={16} color={colors.success} />
                  <Text style={styles.btnText}>Cerrar</Text>
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity
                style={[styles.btn, isPhone && styles.tactil]}
                disabled={ocupado}
                onPress={() => onBorrar(inc.n)}
              >
                <MaterialIcons name="delete-outline" size={16} color={colors.danger} />
                <Text style={[styles.btnText, styles.btnPeligro]}>Borrar</Text>
              </TouchableOpacity>
            </View>
          ) : null}
        </View>
      ))}

      {editable && !hayProveedor ? (
        <Text style={styles.aviso}>Asigna un proveedor para anotar incidencias.</Text>
      ) : null}

      {editable && hayProveedor ? (
        <View style={styles.alta}>
          <Text style={styles.altaTitulo}>Nueva incidencia</Text>
          <View style={[styles.altaFila, shouldStackPanels && styles.altaCol]}>
            <View style={styles.selector}>
              <SelectorDesplegable
                label="Tipo"
                compact
                sinIconoTrigger
                opciones={opcionesTipo}
                valorId={tipo}
                onSeleccionar={(id) => setTipo(id as TipoIncidencia)}
                disabled={ocupado}
              />
            </View>
            {lineas.length > 0 ? (
              <View style={styles.selector}>
                <SelectorDesplegable
                  label="Línea"
                  compact
                  sinIconoTrigger
                  opciones={opcionesLinea}
                  valorId={lineaClave ?? ''}
                  onSeleccionar={(id) => setLineaClave(id || null)}
                  disabled={ocupado}
                />
              </View>
            ) : null}
          </View>
          <TextInput
            style={[styles.input, Platform.OS === 'web' ? (inputCursorStyle as TextStyle) : null]}
            value={comentario}
            onChangeText={(t) => setComentario(t.slice(0, MAX_COMENTARIO))}
            placeholder="Comentario (obligatorio)"
            placeholderTextColor={colors.textMuted}
            multiline
            editable={!ocupado}
            maxLength={MAX_COMENTARIO}
            {...inputCursorProps}
          />
          <View style={styles.altaPie}>
            <Text style={styles.contador}>
              {comentario.trim().length}/{MAX_COMENTARIO}
            </Text>
            <TouchableOpacity
              style={[styles.btnAlta, (!comentarioOk || ocupado) && styles.btnOff, isPhone && styles.tactil]}
              disabled={!comentarioOk || ocupado}
              onPress={crear}
            >
              <MaterialIcons name="add" size={16} color={colors.surface} />
              <Text style={styles.btnAltaText}>Añadir</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: SPACING.sm },
  vacio: { fontSize: fontSizes[13], color: colors.textMuted },
  tarjeta: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    padding: SPACING.sm,
    gap: 4,
    backgroundColor: colors.surface,
  },
  cerrada: { opacity: 0.75 },
  cab: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: SPACING.sm },
  tipo: { flex: 1, fontFamily: fontFamily.semibold, fontSize: fontSizes[13], color: colors.textStrong },
  estado: { fontFamily: fontFamily.semibold, fontSize: fontSizes[12], paddingHorizontal: 6, paddingVertical: 2, borderRadius: radius.sm },
  estadoAbierta: { backgroundColor: statusColors.warning.bg, color: statusColors.warning.text },
  estadoCerrada: { backgroundColor: statusColors.neutral.bg, color: statusColors.neutral.text },
  comentario: { fontFamily: fontFamily.regular, fontSize: fontSizes[13], color: colors.textPrimary },
  meta: { fontFamily: fontFamily.regular, fontSize: fontSizes[12], color: colors.textMuted },
  acciones: { flexDirection: 'row', gap: SPACING.sm, marginTop: 2 },
  btn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 4, paddingHorizontal: 6 },
  tactil: { minHeight: MIN_TOUCH },
  btnText: { fontFamily: fontFamily.semibold, fontSize: fontSizes[12], color: colors.textPrimary },
  btnPeligro: { color: colors.danger },
  aviso: { fontSize: fontSizes[13], color: statusColors.warning.text },
  alta: {
    gap: SPACING.sm,
    padding: SPACING.sm,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bg,
    position: 'relative',
    zIndex: 2,
  },
  altaTitulo: { fontFamily: fontFamily.semibold, fontSize: fontSizes[13], color: colors.textStrong },
  altaFila: { flexDirection: 'row', gap: SPACING.sm },
  altaCol: { flexDirection: 'column' },
  selector: { flex: 1, minWidth: 140, position: 'relative', zIndex: 2 },
  input: {
    minHeight: 64,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    backgroundColor: colors.surface,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontFamily: fontFamily.regular,
    fontSize: fontSizes[13],
    color: colors.textPrimary,
    textAlignVertical: 'top',
  },
  altaPie: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  contador: { fontSize: fontSizes[12], color: colors.textMuted },
  btnAlta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.accent,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
  },
  btnOff: { opacity: 0.45 },
  btnAltaText: { color: colors.surface, fontFamily: fontFamily.semibold, fontSize: fontSizes[13] },
});
