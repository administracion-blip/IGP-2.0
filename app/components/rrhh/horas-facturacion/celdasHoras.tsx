import { useEffect, useState } from 'react';
import { View, Text, TextInput } from 'react-native';
import { formatHoras } from './modelo';
import { styles } from './estilos';

type DeltaBadgeCfg = { bg: string; fg: string };

function deltaBadgeConfig(delta: number): DeltaBadgeCfg {
  if (delta > 0) return { bg: '#dcfce7', fg: '#16a34a' };
  if (delta < 0) return { bg: '#fee2e2', fg: '#dc2626' };
  return { bg: '#f1f5f9', fg: '#64748b' };
}

export function DeltaBadge({ delta }: { delta: number | null }) {
  if (delta == null) return <Text style={styles.cellText}>—</Text>;
  const cfg = deltaBadgeConfig(delta);
  return (
    <View style={[styles.deltaBadge, { backgroundColor: cfg.bg }]}>
      <Text style={[styles.deltaBadgeText, { color: cfg.fg }]}>{formatHoras(delta)}</Text>
    </View>
  );
}

export function Metric({ label, value, strong, color }: { label: string; value: string; strong?: boolean; color?: string }) {
  return (
    <View style={styles.metric}>
      <Text style={styles.metricLabel}>{label}</Text>
      <Text style={[styles.metricValue, strong && styles.metricValueStrong, color ? { color } : null]}>{value}</Text>
    </View>
  );
}

/**
 * Input numérico para el ratio €/hora de un local. Confirma en onBlur.
 * Si el local no tiene ratio propio, muestra el importe global por defecto como
 * placeholder (heredado) para dejar claro que se usa ese valor sin fijarlo.
 */
export function RatioInput({ valor, defecto, onCommit }: { valor: number; defecto: number; onCommit: (n: number) => void }) {
  const [text, setText] = useState(valor > 0 ? String(valor) : '');
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) setText(valor > 0 ? String(valor) : '');
  }, [valor, focused]);

  return (
    <TextInput
      style={[styles.ratioInput, valor <= 0 && defecto > 0 && styles.ratioInputHeredado]}
      value={text}
      onChangeText={(t) => setText(t.replace(',', '.').replace(/[^0-9.]/g, ''))}
      onFocus={() => setFocused(true)}
      onBlur={() => {
        setFocused(false);
        const n = parseFloat(text);
        onCommit(Number.isFinite(n) && n > 0 ? n : 0);
      }}
      keyboardType="numeric"
      placeholder={defecto > 0 ? String(defecto) : '€/h'}
      placeholderTextColor="#94a3b8"
    />
  );
}
