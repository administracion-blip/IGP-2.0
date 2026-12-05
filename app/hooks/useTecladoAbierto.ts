/**
 * Indica si el teclado en pantalla está abierto y cuánto ocupa.
 *
 * - App nativa: eventos de `Keyboard` (en iOS, «will» para reaccionar a la vez que el teclado).
 * - Web: no hay evento de teclado; en táctil se deduce de que un campo de texto tenga el foco
 *   (el navegador móvil abre el teclado al enfocarlo). Con `activo = false` no escucha nada
 *   (escritorio, donde el teclado es físico).
 */

import { useEffect, useState } from 'react';
import { Keyboard, Platform } from 'react-native';

export function useTecladoAbierto(activo = true): { abierto: boolean; alto: number } {
  const [estado, setEstado] = useState({ abierto: false, alto: 0 });

  useEffect(() => {
    if (!activo) {
      setEstado({ abierto: false, alto: 0 });
      return undefined;
    }

    if (Platform.OS === 'web') {
      if (typeof document === 'undefined') return undefined;
      let temporizador: ReturnType<typeof setTimeout> | null = null;
      const esCampoDeTexto = (el: EventTarget | null) => {
        const nodo = el as HTMLElement | null;
        if (!nodo || !nodo.tagName) return false;
        if (nodo.tagName === 'TEXTAREA') return true;
        if (nodo.tagName !== 'INPUT') return false;
        const tipo = (nodo as HTMLInputElement).type;
        return !['checkbox', 'radio', 'button', 'submit', 'file', 'range', 'color'].includes(tipo);
      };
      const alEnfocar = (e: FocusEvent) => {
        if (temporizador) clearTimeout(temporizador);
        if (esCampoDeTexto(e.target)) setEstado({ abierto: true, alto: 0 });
      };
      const alDesenfocar = () => {
        // Al pasar de un campo a otro, focusout y focusin llegan seguidos: se espera un instante.
        if (temporizador) clearTimeout(temporizador);
        temporizador = setTimeout(() => {
          if (!esCampoDeTexto(document.activeElement)) setEstado({ abierto: false, alto: 0 });
        }, 120);
      };
      document.addEventListener('focusin', alEnfocar);
      document.addEventListener('focusout', alDesenfocar);
      return () => {
        if (temporizador) clearTimeout(temporizador);
        document.removeEventListener('focusin', alEnfocar);
        document.removeEventListener('focusout', alDesenfocar);
      };
    }

    const evMostrar = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const evOcultar = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const suscripciones = [
      Keyboard.addListener(evMostrar, (e) => setEstado({ abierto: true, alto: e.endCoordinates?.height ?? 0 })),
      Keyboard.addListener(evOcultar, () => setEstado({ abierto: false, alto: 0 })),
    ];
    return () => suscripciones.forEach((s) => s.remove());
  }, [activo]);

  return estado;
}
