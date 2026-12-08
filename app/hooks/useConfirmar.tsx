import { useCallback, useRef, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  Modal,
  Pressable,
  StyleSheet,
} from 'react-native';

export type ConfirmarOpciones = {
  confirmarLabel?: string;
  cancelarLabel?: string;
  variant?: 'default' | 'danger';
  /** Aviso informativo: solo muestra el botón de confirmar (por defecto «Aceptar»). */
  soloAceptar?: boolean;
  /** El botón de confirmar queda desactivado hasta marcar esta casilla. */
  exigirMarca?: string;
};

type ConfirmarState = {
  titulo: string;
  mensaje: string;
  confirmarLabel: string;
  cancelarLabel: string;
  variant: 'default' | 'danger';
  soloAceptar: boolean;
  exigirMarca: string | null;
};

/**
 * Modal de confirmación in-app (web/tablet/móvil).
 * Sustituye window.confirm / Alert.alert para feedback coherente con IGP.
 */
export function useConfirmar() {
  const [state, setState] = useState<ConfirmarState | null>(null);
  const [marcada, setMarcada] = useState(false);
  const resolverRef = useRef<((ok: boolean) => void) | null>(null);

  const confirmar = useCallback(
    (titulo: string, mensaje: string, opciones?: ConfirmarOpciones): Promise<boolean> =>
      new Promise((resolve) => {
        resolverRef.current = resolve;
        setMarcada(false);
        setState({
          titulo,
          mensaje,
          confirmarLabel: opciones?.confirmarLabel ?? (opciones?.soloAceptar ? 'Aceptar' : 'Confirmar'),
          cancelarLabel: opciones?.cancelarLabel ?? 'Cancelar',
          variant: opciones?.variant ?? 'default',
          soloAceptar: !!opciones?.soloAceptar,
          exigirMarca: opciones?.exigirMarca?.trim() ? opciones.exigirMarca.trim() : null,
        });
      }),
    [],
  );

  const cerrar = useCallback((ok: boolean) => {
    resolverRef.current?.(ok);
    resolverRef.current = null;
    setState(null);
  }, []);

  const ConfirmarView = state ? (
    <Modal
      visible
      transparent
      animationType="fade"
      onRequestClose={() => cerrar(false)}
    >
      <Pressable style={styles.overlay} onPress={() => cerrar(false)}>
        <Pressable style={styles.box} onPress={(e) => e.stopPropagation()}>
          <Text style={styles.titulo}>{state.titulo}</Text>
          <Text style={styles.mensaje}>{state.mensaje}</Text>
          {state.exigirMarca ? (
            <TouchableOpacity
              style={styles.marca}
              onPress={() => setMarcada((v) => !v)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: marcada }}
              accessibilityLabel={state.exigirMarca}
            >
              <View style={[styles.casilla, marcada && styles.casillaMarcada]}>
                {marcada ? <Text style={styles.casillaMarca}>✓</Text> : null}
              </View>
              <Text style={styles.marcaTexto}>{state.exigirMarca}</Text>
            </TouchableOpacity>
          ) : null}
          <View style={styles.actions}>
            {state.soloAceptar ? null : (
              <TouchableOpacity style={styles.btnCancel} onPress={() => cerrar(false)}>
                <Text style={styles.btnCancelText}>{state.cancelarLabel}</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              disabled={!!state.exigirMarca && !marcada}
              accessibilityState={{ disabled: !!state.exigirMarca && !marcada }}
              style={[
                state.variant === 'danger' ? styles.btnDanger : styles.btnConfirm,
                !!state.exigirMarca && !marcada && styles.btnOff,
              ]}
              onPress={() => {
                if (state.exigirMarca && !marcada) return;
                cerrar(true);
              }}
            >
              <Text style={styles.btnConfirmText}>{state.confirmarLabel}</Text>
            </TouchableOpacity>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  ) : null;

  return { confirmar, ConfirmarView };
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  box: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 20,
    maxWidth: 420,
    width: '100%',
  },
  titulo: {
    fontSize: 18,
    fontWeight: '700',
    color: '#0f172a',
    marginBottom: 8,
  },
  mensaje: {
    fontSize: 14,
    color: '#475569',
    lineHeight: 20,
    marginBottom: 16,
  },
  marca: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 16,
    minHeight: 44,
  },
  casilla: {
    width: 22,
    height: 22,
    borderRadius: 4,
    borderWidth: 2,
    borderColor: '#64748b',
    alignItems: 'center',
    justifyContent: 'center',
  },
  casillaMarcada: {
    backgroundColor: '#0ea5e9',
    borderColor: '#0ea5e9',
  },
  casillaMarca: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '700',
  },
  marcaTexto: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
    color: '#0f172a',
  },
  btnOff: {
    opacity: 0.45,
  },
  actions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
  },
  btnCancel: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    backgroundColor: '#fff',
  },
  btnCancelText: {
    color: '#475569',
    fontWeight: '600',
    fontSize: 14,
  },
  btnConfirm: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 8,
    backgroundColor: '#0ea5e9',
  },
  btnDanger: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 8,
    backgroundColor: '#dc2626',
  },
  btnConfirmText: {
    color: '#fff',
    fontWeight: '600',
    fontSize: 14,
  },
});
