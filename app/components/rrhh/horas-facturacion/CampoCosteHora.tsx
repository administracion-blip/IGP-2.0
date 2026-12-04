import { useEffect, useState } from 'react';
import { Platform, StyleSheet, TextInput } from 'react-native';
import { colors, fontSizes, radius, MIN_TOUCH, SPACING } from '../../../constants/theme';

type Props = {
  nombre: string;
  /** € por hora propio del local (0 = sin valor propio). */
  valor: number;
  /** Importe por defecto: se muestra como marcador cuando el local no tiene valor propio. */
  defecto: number;
  onConfirmar: (n: number) => void;
  /** Campo de tamaño táctil (móvil): 44 px de alto y texto de 16 px. */
  tactil?: boolean;
};

/**
 * «€ / hora» de un local. Confirma al salir del campo. Sin valor propio muestra el importe por
 * defecto como marcador (borde discontinuo) para dejar claro que se usa ese sin fijarlo.
 */
export function CampoCosteHora({ nombre, valor, defecto, onConfirmar, tactil }: Props) {
  const [texto, setTexto] = useState(valor > 0 ? String(valor) : '');
  const [enfocado, setEnfocado] = useState(false);

  useEffect(() => {
    if (!enfocado) setTexto(valor > 0 ? String(valor) : '');
  }, [valor, enfocado]);

  return (
    <TextInput
      style={[
        styles.campo,
        tactil && styles.campoTactil,
        valor <= 0 && defecto > 0 && styles.campoHeredado,
        enfocado && styles.campoEnfocado,
      ]}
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
  // 16 px: por debajo, Safari en iPhone amplía la página al enfocar el campo.
  campoTactil: { width: 120, minHeight: MIN_TOUCH, fontSize: fontSizes[16] },
  campoHeredado: { borderStyle: 'dashed', backgroundColor: colors.bg },
  campoEnfocado: { borderColor: colors.accent, borderWidth: 2 },
});
