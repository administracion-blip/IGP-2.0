/**
 * Cierres teóricos (Cajas): lógica pura, sin React ni red.
 *
 * Aquí viven el rango de fechas que se pide al servidor y las comprobaciones
 * que evitan pisar un cierre al mover o cambiar su fecha. Se prueba desde
 * `api/tests/cierresTeoricosModelo.test.mjs`.
 */

export type CloseOut = Record<string, unknown>;

/** Mismo tope que el servidor (`MAX_DIAS_RANGO_CIERRES`). */
export const MAX_DIAS_RANGO = 366;

const RE_FECHA = /^\d{4}-\d{2}-\d{2}$/;
const MS_DIA = 24 * 60 * 60 * 1000;

export const MENSAJE_COLISION_DESTINO =
  'Ya existe otro cierre en la fecha destino para ese local y TPV. Libera o mueve ese registro antes de continuar.';

// ─── Claves de un cierre ───

export function getBusinessDay(item: CloseOut): string {
  const v = item.BusinessDay ?? item.businessDay;
  if (v != null && String(v).trim()) return String(v).trim();
  const sk = item.SK ?? item.sk;
  if (typeof sk === 'string' && sk.includes('#')) return sk.split('#')[0];
  return '';
}

/** Clave estable PK+SK para selección (JSON evita ambigüedad con separadores en SK). */
export function stableRowId(item: CloseOut): string {
  const pk = String(item.PK ?? item.pk ?? '').trim();
  const sk = String(item.SK ?? item.sk ?? '').trim();
  return JSON.stringify([pk, sk]);
}

export function subtractOneDayISO(iso: string): string | null {
  if (!iso || !RE_FECHA.test(iso.trim())) return null;
  const [y, m, d] = iso.trim().split('-').map(Number);
  const date = new Date(y, m - 1, d);
  date.setDate(date.getDate() - 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

/** Misma regla que el API (agora closeouts PUT). */
export function buildSkForCloseout(businessDay: string, item: CloseOut): string {
  const posId = item.PosId ?? item.posId;
  const number = String(item.Number ?? item.number ?? '1').trim() || '1';
  if (posId != null && posId !== '' && String(posId) !== '0') {
    return `${businessDay}#${posId}#${number}`;
  }
  return `${businessDay}#${number}`;
}

// ─── Colisiones al mover o cambiar la fecha ───

/**
 * Devuelve mensaje de error si hay colisión, o null si está bien.
 * `allCloseouts` debe contener los cierres de los días de destino: se piden al
 * servidor, porque el rango cargado en pantalla puede no incluirlos.
 */
export function checkShiftDayCollisions(selectedItems: CloseOut[], allCloseouts: CloseOut[]): string | null {
  if (selectedItems.length === 0) return 'No hay registros seleccionados.';
  const selectedSet = new Set(selectedItems.map(stableRowId));
  const targets = new Map<string, CloseOut[]>();
  for (const item of selectedItems) {
    const newBd = subtractOneDayISO(getBusinessDay(item));
    if (!newBd) return 'Algún registro no tiene fecha de negocio válida.';
    const newSk = buildSkForCloseout(newBd, item);
    const pk = String(item.PK ?? item.pk ?? '').trim();
    const key = `${pk}|${newSk}`;
    if (!targets.has(key)) targets.set(key, []);
    targets.get(key)!.push(item);
  }
  for (const [, arr] of targets) {
    if (arr.length > 1) {
      return 'Varios registros seleccionados coincidirían en el mismo local, día y TPV al retroceder un día.';
    }
  }
  for (const item of selectedItems) {
    const newBd = subtractOneDayISO(getBusinessDay(item))!;
    const newSk = buildSkForCloseout(newBd, item);
    const pk = String(item.PK ?? item.pk ?? '').trim();
    const occupant = allCloseouts.find(
      (c) => String(c.PK ?? c.pk ?? '').trim() === pk && String(c.SK ?? c.sk ?? '').trim() === newSk,
    );
    if (!occupant) continue;
    if (stableRowId(occupant) === stableRowId(item)) continue;
    if (!selectedSet.has(stableRowId(occupant))) {
      return MENSAJE_COLISION_DESTINO;
    }
  }
  return null;
}

/**
 * Colisión al guardar una edición que cambia la clave (fecha, TPV o número).
 * `existentes` son los cierres del día de destino en ese local.
 */
export function checkEditCollision(
  editing: CloseOut,
  pk: string,
  nuevoSk: string,
  existentes: CloseOut[],
): string | null {
  const ocupante = existentes.find(
    (c) => String(c.PK ?? c.pk ?? '').trim() === pk && String(c.SK ?? c.sk ?? '').trim() === nuevoSk,
  );
  if (!ocupante) return null;
  return stableRowId(ocupante) === stableRowId(editing) ? null : MENSAJE_COLISION_DESTINO;
}

/**
 * Orden seguro para mover varios cierres un día atrás: del día más antiguo al más
 * reciente. Así el hueco de destino ya está libre cuando le toca al siguiente
 * (si se mueve antes el del día 2 al día 1, pisaría al que sigue en el día 1).
 */
export function ordenarParaRetroceder(items: CloseOut[]): CloseOut[] {
  return [...items].sort((a, b) => getBusinessDay(a).localeCompare(getBusinessDay(b)));
}

// ─── Rango de fechas pedido al servidor ───

export function fechaIsoValida(valor: string): boolean {
  if (!RE_FECHA.test(valor)) return false;
  const [y, m, d] = valor.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function aIso(y: number, m: number, d: number): string {
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** Por defecto: del día 1 del mes anterior al último día del mes de `hoyIso` (jornada de negocio). */
export function rangoDosMesesEnCurso(hoyIso: string): { desde: string; hasta: string } {
  const [y, m] = hoyIso.split('-').map(Number);
  const anterior = new Date(Date.UTC(y, m - 2, 1));
  const ultimoDia = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return {
    desde: aIso(anterior.getUTCFullYear(), anterior.getUTCMonth() + 1, 1),
    hasta: aIso(y, m, ultimoDia),
  };
}

/** Mensaje en español si el rango no se puede pedir; null si es válido. */
export function validarRangoCierres(desde: string, hasta: string): string | null {
  const d = desde.trim();
  const h = hasta.trim();
  if (!d || !h) return 'Indica las fechas Desde y Hasta.';
  if (!fechaIsoValida(d) || !fechaIsoValida(h)) return 'Revisa las fechas: deben ser válidas (dd/mm/aaaa).';
  if (d > h) return 'La fecha Desde debe ser anterior o igual a Hasta.';
  const dias = (Date.parse(`${h}T00:00:00Z`) - Date.parse(`${d}T00:00:00Z`)) / MS_DIA;
  if (dias > MAX_DIAS_RANGO) return 'El rango no puede superar un año.';
  return null;
}

/**
 * Petición del listado. Con exactamente un local se pide solo ese (`workplaceId`);
 * con varios o ninguno se piden todos los permitidos y se recorta en el navegador.
 * Devuelve null si el rango no es válido.
 */
export function urlCierres(desde: string, hasta: string, localesSeleccionados: string[]): string | null {
  if (validarRangoCierres(desde, hasta)) return null;
  const params = [`desde=${encodeURIComponent(desde.trim())}`, `hasta=${encodeURIComponent(hasta.trim())}`];
  if (localesSeleccionados.length === 1) {
    params.push(`workplaceId=${encodeURIComponent(localesSeleccionados[0])}`);
  }
  return `/api/agora/closeouts?${params.join('&')}`;
}

/** Petición de los cierres de un día y local (comprobación de destino). */
export function urlCierresDelDia(businessDay: string, workplaceId: string): string {
  return `/api/agora/closeouts?businessDay=${encodeURIComponent(businessDay)}&workplaceId=${encodeURIComponent(workplaceId)}`;
}
