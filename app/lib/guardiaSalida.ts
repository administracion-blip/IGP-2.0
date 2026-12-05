/**
 * Guardia de salida: permite que una pantalla con cambios sin guardar pregunte antes de que el
 * layout global (menú lateral, cabecera, cerrar sesión) navegue a otra ruta.
 *
 * Solo hay una pantalla activa a la vez, así que basta una guardia registrada. La pantalla la
 * registra mientras haya cambios y la libera al desmontarse o al quedarse sin cambios.
 */
type Guardia = () => Promise<boolean>;

let guardiaActual: Guardia | null = null;

/** Registra la guardia; devuelve la función que la quita (solo si sigue siendo la misma). */
export function registrarGuardiaSalida(guardia: Guardia): () => void {
  guardiaActual = guardia;
  return () => {
    if (guardiaActual === guardia) guardiaActual = null;
  };
}

/** Ejecuta la navegación solo si se puede salir de la pantalla actual (sin guardia, siempre). */
export async function navegarSiPermitido(navegar: () => void): Promise<void> {
  if (await confirmarSalidaPantalla()) navegar();
}

/** `true` si se puede salir: no hay guardia o el usuario ha confirmado que descarta los cambios. */
export async function confirmarSalidaPantalla(): Promise<boolean> {
  if (!guardiaActual) return true;
  return guardiaActual();
}
