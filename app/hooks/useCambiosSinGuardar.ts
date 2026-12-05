import { useEffect, useRef, useState } from 'react';
import { BackHandler, Platform } from 'react-native';
import { registrarGuardiaSalida } from '../lib/guardiaSalida';

/** Tiempo que la huella del formulario debe quedarse quieta para tomarla como punto de partida. */
const MS_ESTABILIZACION = 700;

type Opciones = {
  /** Huella (texto) de lo que se guardaría ahora mismo. */
  huella: string;
  /**
   * Todo lo que alimenta el formulario ya ha llegado (ficha cargada, catálogos…). Mientras sea
   * `false` no hay punto de partida y no se avisa de nada; al volver a `true` (p. ej. tras guardar
   * y recargar) se vuelve a tomar.
   */
  listo: boolean;
  /** Solo se avisa si el formulario se puede editar. */
  activo: boolean;
};

/**
 * Detecta si el usuario ha cambiado algo desde que se cargó o guardó el formulario.
 *
 * Los formularios se rellenan en varios pasos asíncronos (la ficha, los catálogos, el plazo del
 * proveedor…). Comparar contra la primera foto daría falsos avisos, así que el punto de partida es
 * la primera huella que se mantiene estable `MS_ESTABILIZACION` ms con `listo` activo. Si algo
 * falla y nunca llega a estabilizarse, no se avisa (mejor sin aviso que un aviso falso).
 */
export function useCambiosSinGuardar({ huella, listo, activo }: Opciones): boolean {
  const [base, setBase] = useState<string | null>(null);

  useEffect(() => {
    if (!listo) {
      setBase(null);
      return;
    }
    if (base !== null) return;
    const t = setTimeout(() => setBase(huella), MS_ESTABILIZACION);
    return () => clearTimeout(t);
  }, [huella, listo, base]);

  return activo && listo && base !== null && huella !== base;
}

/**
 * Avisa al salir con cambios sin guardar fuera de los botones de la propia ficha:
 * cerrar o recargar la pestaña (web) y el botón atrás del sistema (Android).
 * `pedirSalida` es el diálogo de confirmación; debe devolver `true` si se puede salir.
 */
export function useAvisoSalida(hayCambios: boolean, pedirSalida: () => Promise<boolean>, salir: () => void) {
  const pedirRef = useRef(pedirSalida);
  const salirRef = useRef(salir);
  pedirRef.current = pedirSalida;
  salirRef.current = salir;

  // Navegación del layout global (menú lateral, Informes IA, Ajustes, cerrar sesión).
  useEffect(() => {
    if (!hayCambios) return;
    return registrarGuardiaSalida(() => pedirRef.current());
  }, [hayCambios]);

  useEffect(() => {
    if (!hayCambios) return;
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const alCerrar = (e: BeforeUnloadEvent) => {
        e.preventDefault();
        e.returnValue = '';
      };
      window.addEventListener('beforeunload', alCerrar);
      return () => window.removeEventListener('beforeunload', alCerrar);
    }
    if (Platform.OS === 'android') {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        void pedirRef.current().then((ok) => {
          if (ok) salirRef.current();
        });
        return true;
      });
      return () => sub.remove();
    }
    return undefined;
  }, [hayCambios]);
}
