/**
 * Estado y lógica de la pantalla Banca: catálogos, filtros, movimientos, cargas,
 * detalle de una carga y borrado.
 *
 * Es el mismo código que vivía en `app/(app)/banca.tsx`, movido sin cambiar su
 * comportamiento (mismas peticiones, mismas guardas contra respuestas obsoletas,
 * misma paginación por cursor y mismos mensajes). La pantalla solo pinta.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { apiFetch } from '../utils/api';
import { esEmpresaSedeGrupoParipe } from '../utils/facturacion';
import { limpiarIban, validarIban } from '../lib/iban';
import type { OpcionDesplegable } from '../components/SelectorDesplegable';
import type { ToastType } from '../components/Toast';
import type { ConfirmarOpciones } from './useConfirmar';
import {
  ESTADO_CONCILIACION_PENDIENTE,
  hayFiltroMovimientos,
  ibanLegible,
  mensajeError,
  queryCargas,
  queryMovimientos,
  textoBusquedaMovimiento,
  totalesMovimientos,
} from '../lib/banca';
import type {
  CargaExtracto,
  FiltrosCargas,
  FiltrosMovimientos,
  FormatoExtracto,
  MovimientoBanca,
} from '../types/banca';

export type VistaBanca = 'movimientos' | 'cargas';

type EmpresaOpcion = { id: string; nombre: string };

type CuentaOpcion = { iban: string; empresaId: string; empresaNombre: string; titular: string };

export const FILTROS_MOVIMIENTOS_VACIOS: FiltrosMovimientos = {
  iban: '',
  empresaId: '',
  estado: '',
  desde: '',
  hasta: '',
};

export const FILTROS_CARGAS_VACIOS: FiltrosCargas = { estado: '', iban: '', desde: '', hasta: '' };

/** Nombre visible de una empresa venga como venga del maestro. */
function nombreEmpresa(item: Record<string, unknown>): string {
  const candidatos = [item.Nombre, item.nombre, item.Alias, item.alias];
  for (const c of candidatos) {
    const texto = String(c ?? '').trim();
    if (texto) return texto;
  }
  return '';
}

type Dependencias = {
  mostrarToast: (titulo: string, mensaje: string, tipo?: ToastType) => void;
  confirmar: (titulo: string, mensaje: string, opciones?: ConfirmarOpciones) => Promise<boolean>;
};

export function useBanca({ mostrarToast, confirmar }: Dependencias) {
  const { hasPermiso } = useAuth();

  const puedeVer = hasPermiso('banca.ver');
  const puedeImportar = hasPermiso('banca.importar');
  const puedeVerEmpresas = hasPermiso('empresas.ver');

  const [vista, setVista] = useState<VistaBanca>('movimientos');
  const [formatos, setFormatos] = useState<FormatoExtracto[]>([]);
  const [formatosCargando, setFormatosCargando] = useState(false);

  const [filtros, setFiltros] = useState<FiltrosMovimientos>(FILTROS_MOVIMIENTOS_VACIOS);
  const [movimientos, setMovimientos] = useState<MovimientoBanca[]>([]);
  const [cursor, setCursor] = useState('');
  const [movimientosCargando, setMovimientosCargando] = useState(false);
  const [masCargando, setMasCargando] = useState(false);
  const [movimientosError, setMovimientosError] = useState<string | null>(null);
  const [filaMovimiento, setFilaMovimiento] = useState<number | null>(null);
  const [busquedaMovimientos, setBusquedaMovimientos] = useState('');
  const [ibanManual, setIbanManual] = useState('');

  const [filtrosCargas, setFiltrosCargas] = useState<FiltrosCargas>(FILTROS_CARGAS_VACIOS);
  const [cargas, setCargas] = useState<CargaExtracto[]>([]);
  const [cargasCargando, setCargasCargando] = useState(false);
  const [cargasError, setCargasError] = useState<string | null>(null);
  const [filaCarga, setFilaCarga] = useState<number | null>(null);
  const [busquedaCargas, setBusquedaCargas] = useState('');
  const [detalle, setDetalle] = useState<CargaExtracto | null>(null);
  const [detalleUrl, setDetalleUrl] = useState('');
  const [detalleCargando, setDetalleCargando] = useState(false);
  const [detalleError, setDetalleError] = useState<string | null>(null);
  const [borrandoCarga, setBorrandoCarga] = useState(false);

  const [empresas, setEmpresas] = useState<EmpresaOpcion[]>([]);
  const [empresasCargando, setEmpresasCargando] = useState(false);
  const [cuentasEmpresa, setCuentasEmpresa] = useState<string[]>([]);

  /** Descarta respuestas de peticiones que ya no corresponden al filtro actual. */
  const peticionMovimientos = useRef(0);
  const peticionCargas = useRef(0);
  const peticionDetalle = useRef(0);

  // ---------------------------------------------------------------- catálogos

  useEffect(() => {
    if (!puedeVer) return;
    let vivo = true;
    setFormatosCargando(true);
    apiFetch('/api/banca/formatos')
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data?.error || 'No se han podido cargar los formatos');
        return Array.isArray(data.formatos) ? (data.formatos as FormatoExtracto[]) : [];
      })
      .then((lista) => {
        if (vivo) setFormatos(lista);
      })
      .catch(() => {
        // Sin catálogo se sigue pudiendo importar: `lib/banca` trae extensiones
        // de reserva y el backend detecta el formato por la extensión.
        if (vivo) setFormatos([]);
      })
      .finally(() => {
        if (vivo) setFormatosCargando(false);
      });
    return () => {
      vivo = false;
    };
  }, [puedeVer]);

  useEffect(() => {
    if (!puedeVer || !puedeVerEmpresas) return;
    let vivo = true;
    setEmpresasCargando(true);
    apiFetch('/api/empresas')
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data?.error || 'No se han podido cargar las empresas');
        const lista = Array.isArray(data.empresas) ? (data.empresas as Record<string, unknown>[]) : [];
        return lista
          .filter((item) => esEmpresaSedeGrupoParipe(item as { Sede?: string; sede?: string }))
          .map((item) => ({ id: String(item.id_empresa ?? '').trim(), nombre: nombreEmpresa(item) }))
          .filter((e) => e.id && e.nombre)
          .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
      })
      .then((lista) => {
        if (!vivo) return;
        setEmpresas(lista);
        // Si había una empresa ajena al grupo seleccionada (p. ej. de una
        // sesión anterior), la quitamos para no consultar fuera del universo.
        setFiltros((prev) => {
          const id = prev.empresaId.trim();
          if (!id || lista.some((e) => e.id === id)) return prev;
          return { ...prev, empresaId: '', iban: '' };
        });
      })
      .catch(() => {
        // El maestro de empresas es un lujo aquí: si falla, las empresas y las
        // cuentas se derivan del histórico de cargas (solo pide `banca.ver`).
        if (vivo) setEmpresas([]);
      })
      .finally(() => {
        if (vivo) setEmpresasCargando(false);
      });
    return () => {
      vivo = false;
    };
  }, [puedeVer, puedeVerEmpresas]);

  // Cuentas de alta de la empresa elegida: añade las que aún no tienen ningún
  // movimiento importado. Si no hay permiso o falla, no se rompe nada.
  useEffect(() => {
    const empresaId = filtros.empresaId.trim();
    if (!puedeVer || !puedeVerEmpresas || !empresaId) {
      setCuentasEmpresa([]);
      return;
    }
    let vivo = true;
    apiFetch(`/api/empresas/${encodeURIComponent(empresaId)}/cuentas`)
      .then(async (res) => {
        if (!res.ok) throw new Error('sin cuentas');
        const data = await res.json().catch(() => ({}));
        const lista = Array.isArray(data.cuentas) ? (data.cuentas as Record<string, unknown>[]) : [];
        return lista
          .filter((c) => c.activa !== false)
          .map((c) => limpiarIban(c.iban))
          .filter(Boolean);
      })
      .then((lista) => {
        if (vivo) setCuentasEmpresa(lista);
      })
      .catch(() => {
        if (vivo) setCuentasEmpresa([]);
      });
    return () => {
      vivo = false;
    };
  }, [filtros.empresaId, puedeVer, puedeVerEmpresas]);

  // ------------------------------------------------------------------ cargas

  const cargarCargas = useCallback(async () => {
    if (!puedeVer) return;
    const marca = ++peticionCargas.current;
    setCargasCargando(true);
    setCargasError(null);
    try {
      const res = await apiFetch(queryCargas(filtrosCargas));
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'No se ha podido cargar el historial de importaciones');
      if (marca !== peticionCargas.current) return;
      setCargas(Array.isArray(data.ficheros) ? (data.ficheros as CargaExtracto[]) : []);
    } catch (e) {
      if (marca !== peticionCargas.current) return;
      setCargas([]);
      setCargasError(mensajeError(e, 'No se ha podido cargar el historial de importaciones'));
    } finally {
      if (marca === peticionCargas.current) setCargasCargando(false);
    }
  }, [filtrosCargas, puedeVer]);

  useEffect(() => {
    void cargarCargas();
  }, [cargarCargas]);

  const cargasFiltradas = useMemo(() => {
    const q = busquedaCargas.trim().toLowerCase();
    if (!q) return cargas;
    return cargas.filter((c) => {
      const texto = [
        c.nombreFichero,
        c.formato,
        c.importadoPor,
        ...(c.cuentas || []).flatMap((cu) => [cu.iban, cu.titular, cu.empresaNombre]),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return texto.includes(q);
    });
  }, [busquedaCargas, cargas]);

  const cargaSeleccionada = filaCarga != null ? cargasFiltradas[filaCarga] ?? null : null;
  const hashSeleccionado = cargaSeleccionada?.hashFichero ?? '';

  const cargarDetalle = useCallback(async (hash: string) => {
    const marca = ++peticionDetalle.current;
    setDetalleCargando(true);
    setDetalleError(null);
    try {
      const res = await apiFetch(`/api/banca/ficheros/${encodeURIComponent(hash)}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'No se ha podido cargar el detalle de la importación');
      if (marca !== peticionDetalle.current) return;
      setDetalle((data.fichero ?? null) as CargaExtracto | null);
      setDetalleUrl(String(data.urlOriginal || ''));
    } catch (e) {
      if (marca !== peticionDetalle.current) return;
      setDetalle(null);
      setDetalleUrl('');
      setDetalleError(mensajeError(e, 'No se ha podido cargar el detalle de la importación'));
    } finally {
      if (marca === peticionDetalle.current) setDetalleCargando(false);
    }
  }, []);

  useEffect(() => {
    if (!hashSeleccionado) {
      peticionDetalle.current += 1;
      setDetalle(null);
      setDetalleUrl('');
      setDetalleError(null);
      setDetalleCargando(false);
      return;
    }
    void cargarDetalle(hashSeleccionado);
  }, [cargarDetalle, hashSeleccionado]);

  // ------------------------------------------------------------- movimientos

  const hayFiltro = hayFiltroMovimientos(filtros);

  const cargarMovimientos = useCallback(
    async (cursorPagina = '') => {
      if (!puedeVer) return;
      const marca = ++peticionMovimientos.current;
      if (!hayFiltroMovimientos(filtros)) {
        setMovimientos([]);
        setCursor('');
        setMovimientosError(null);
        setMovimientosCargando(false);
        return;
      }
      const esMas = Boolean(cursorPagina);
      if (esMas) setMasCargando(true);
      else setMovimientosCargando(true);
      setMovimientosError(null);
      try {
        const res = await apiFetch(queryMovimientos(filtros, cursorPagina));
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data?.error || 'No se han podido cargar los movimientos');
        if (marca !== peticionMovimientos.current) return;
        const lista = Array.isArray(data.movimientos) ? (data.movimientos as MovimientoBanca[]) : [];
        setMovimientos((prev) => (esMas ? [...prev, ...lista] : lista));
        setCursor(String(data.cursor || ''));
      } catch (e) {
        if (marca !== peticionMovimientos.current) return;
        if (!esMas) {
          setMovimientos([]);
          setCursor('');
        }
        setMovimientosError(mensajeError(e, 'No se han podido cargar los movimientos'));
      } finally {
        if (marca !== peticionMovimientos.current) return;
        setMasCargando(false);
        setMovimientosCargando(false);
      }
    },
    [filtros, puedeVer],
  );

  useEffect(() => {
    setFilaMovimiento(null);
    void cargarMovimientos();
  }, [cargarMovimientos]);

  const movimientosFiltrados = useMemo(() => {
    const q = busquedaMovimientos.trim().toLowerCase();
    if (!q) return movimientos;
    return movimientos.filter((m) => textoBusquedaMovimiento(m).includes(q));
  }, [busquedaMovimientos, movimientos]);

  const totales = useMemo(() => totalesMovimientos(movimientosFiltrados), [movimientosFiltrados]);

  // ------------------------------------------------------------------ filtros

  /** Cuentas conocidas: las que ya han aparecido en alguna carga importada. */
  const cuentasConocidas = useMemo(() => {
    const mapa = new Map<string, CuentaOpcion>();
    for (const carga of cargas) {
      for (const cuenta of carga.cuentas || []) {
        const iban = limpiarIban(cuenta.iban || cuenta.cuentaRef);
        if (!iban || mapa.has(iban)) continue;
        mapa.set(iban, {
          iban,
          empresaId: String(cuenta.empresaId || '').trim(),
          empresaNombre: String(cuenta.empresaNombre || '').trim(),
          titular: String(cuenta.titular || '').trim(),
        });
      }
    }
    for (const iban of cuentasEmpresa) {
      if (mapa.has(iban)) continue;
      const empresa = empresas.find((e) => e.id === filtros.empresaId.trim());
      mapa.set(iban, {
        iban,
        empresaId: filtros.empresaId.trim(),
        empresaNombre: empresa?.nombre ?? '',
        titular: '',
      });
    }
    return [...mapa.values()].sort((a, b) => a.iban.localeCompare(b.iban));
  }, [cargas, cuentasEmpresa, empresas, filtros.empresaId]);

  /** Empresas del selector: solo sede Grupo Paripe (maestro). Sin permiso, las del histórico. */
  const empresasOpciones = useMemo<OpcionDesplegable[]>(() => {
    const base = empresas.length > 0
      ? empresas
      : [
          ...new Map(
            cuentasConocidas
              .filter((c) => c.empresaId && c.empresaNombre)
              .map((c) => [c.empresaId, { id: c.empresaId, nombre: c.empresaNombre }]),
          ).values(),
        ].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
    return [
      { id: '', titulo: 'Todas las empresas del grupo', icono: 'business' },
      ...base.map((e) => ({ id: e.id, titulo: e.nombre, icono: 'business' as const })),
    ];
  }, [cuentasConocidas, empresas]);

  const cuentasOpciones = useMemo<OpcionDesplegable[]>(() => {
    const empresaId = filtros.empresaId.trim();
    const visibles = empresaId
      ? cuentasConocidas.filter((c) => !c.empresaId || c.empresaId === empresaId)
      : cuentasConocidas;
    return [
      { id: '', titulo: 'Todas las cuentas', icono: 'account-balance' },
      ...visibles.map((c) => ({
        id: c.iban,
        titulo: ibanLegible(c.iban),
        subtitulo: c.empresaNombre || c.titular || 'Cuenta sin empresa asignada',
        icono: 'account-balance' as const,
      })),
    ];
  }, [cuentasConocidas, filtros.empresaId]);

  const elegirEmpresa = useCallback((id: string) => {
    // Con una cuenta elegida el backend ignora `empresaId`: al cambiar de
    // empresa se suelta la cuenta para que el filtro no engañe.
    setFiltros((prev) => ({ ...prev, empresaId: id, iban: '' }));
    setIbanManual('');
  }, []);

  const elegirCuenta = useCallback((iban: string) => {
    setFiltros((prev) => ({ ...prev, iban }));
    setIbanManual('');
  }, []);

  const aplicarIbanManual = useCallback(() => {
    const iban = limpiarIban(ibanManual);
    if (!iban) {
      setFiltros((prev) => ({ ...prev, iban: '' }));
      return;
    }
    const validacion = validarIban(iban);
    if (!validacion.valido) {
      mostrarToast('IBAN inválido', validacion.motivo ?? 'Revisa el IBAN escrito.', 'error');
      return;
    }
    setFiltros((prev) => ({ ...prev, iban }));
  }, [ibanManual, mostrarToast]);

  const alternarPendientes = useCallback(() => {
    setFiltros((prev) => ({
      ...prev,
      estado: prev.estado ? '' : ESTADO_CONCILIACION_PENDIENTE,
    }));
  }, []);

  /** Cambia solo las claves indicadas (rango de fechas), igual que antes en línea. */
  const cambiarFiltros = useCallback((parcial: Partial<FiltrosMovimientos>) => {
    setFiltros((prev) => ({ ...prev, ...parcial }));
  }, []);

  const cambiarFiltrosCargas = useCallback((parcial: Partial<FiltrosCargas>) => {
    setFiltrosCargas((prev) => ({ ...prev, ...parcial }));
  }, []);

  const limpiarFiltros = useCallback(() => {
    setFiltros(FILTROS_MOVIMIENTOS_VACIOS);
    setIbanManual('');
    setBusquedaMovimientos('');
  }, []);

  const limpiarFiltrosCargas = useCallback(() => {
    setFiltrosCargas(FILTROS_CARGAS_VACIOS);
  }, []);

  // ----------------------------------------------------------- tras acciones

  const trasImportar = useCallback(
    (carga: CargaExtracto | null, yaCargado: boolean) => {
      void cargarCargas();
      void cargarMovimientos();
      if (yaCargado) return;
      const nuevos = Number(carga?.movimientosNuevos) || 0;
      mostrarToast(
        'Extracto importado',
        nuevos > 0
          ? `Se han guardado ${nuevos} movimiento(s) nuevo(s).`
          : 'El extracto no traía movimientos nuevos.',
        'success',
      );
    },
    [cargarCargas, cargarMovimientos, mostrarToast],
  );

  const trasAsignarCuenta = useCallback(
    (carga: CargaExtracto, resumen: { movimientosAsignados: number; empresaNombre: string }) => {
      setDetalle(carga);
      void cargarCargas();
      void cargarMovimientos();
      const n = Number(resumen.movimientosAsignados) || 0;
      mostrarToast(
        'Cuenta asignada',
        n > 0
          ? `${n} movimiento${n === 1 ? '' : 's'} vinculado${n === 1 ? '' : 's'}`
          : `Vinculada a ${resumen.empresaNombre || 'la empresa'}`,
        'success',
      );
    },
    [cargarCargas, cargarMovimientos, mostrarToast],
  );

  const borrarCargaSeleccionada = useCallback(async () => {
    if (!puedeImportar || borrandoCarga) return;
    const carga = filaCarga != null ? cargasFiltradas[filaCarga] : null;
    const hash = String(carga?.hashFichero || '').trim();
    if (!carga || !hash) {
      mostrarToast('Selecciona una carga', 'Elige una fila del historial para borrarla.', 'error');
      return;
    }
    const leidos = Number(carga.movimientosLeidos) || 0;
    const nombre = String(carga.nombreFichero || hash).trim();
    const ok = await confirmar(
      'Borrar carga',
      `Se eliminará «${nombre}», sus ${leidos} movimiento(s) importados y el fichero original. Podrás volver a importarlo después.`,
      { variant: 'danger', confirmarLabel: 'Borrar' },
    );
    if (!ok) return;

    setBorrandoCarga(true);
    try {
      const res = await apiFetch(`/api/banca/ficheros/${encodeURIComponent(hash)}`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'No se ha podido borrar la carga');
      const movs = Number(data.movimientosBorrados) || 0;
      setFilaCarga(null);
      setDetalle(null);
      setDetalleUrl('');
      void cargarCargas();
      void cargarMovimientos();
      mostrarToast(
        'Carga borrada',
        movs > 0
          ? `Se han eliminado ${movs} movimiento(s) y el registro de la carga.`
          : 'Se ha eliminado el registro de la carga.',
        'success',
      );
    } catch (e) {
      mostrarToast('No se ha podido borrar', mensajeError(e, 'Error al borrar la carga'), 'error');
    } finally {
      setBorrandoCarga(false);
    }
  }, [
    borrandoCarga,
    cargasFiltradas,
    cargarCargas,
    cargarMovimientos,
    confirmar,
    filaCarga,
    mostrarToast,
    puedeImportar,
  ]);

  return {
    puedeVer,
    puedeImportar,
    vista,
    setVista,
    formatos,
    formatosCargando,

    filtros,
    cambiarFiltros,
    ibanManual,
    setIbanManual,
    hayFiltro,
    empresasOpciones,
    empresasCargando,
    cuentasOpciones,
    elegirEmpresa,
    elegirCuenta,
    aplicarIbanManual,
    alternarPendientes,
    limpiarFiltros,

    movimientosFiltrados,
    movimientosCargando,
    movimientosError,
    cursor,
    masCargando,
    totales,
    filaMovimiento,
    setFilaMovimiento,
    busquedaMovimientos,
    setBusquedaMovimientos,
    cargarMovimientos,

    filtrosCargas,
    cambiarFiltrosCargas,
    limpiarFiltrosCargas,
    cargasFiltradas,
    cargasCargando,
    cargasError,
    filaCarga,
    setFilaCarga,
    busquedaCargas,
    setBusquedaCargas,
    cargaSeleccionada,
    hashSeleccionado,
    cargarCargas,
    borrandoCarga,
    borrarCargaSeleccionada,

    detalle,
    detalleUrl,
    detalleCargando,
    detalleError,
    cargarDetalle,

    trasImportar,
    trasAsignarCuenta,
  };
}

export type EstadoBanca = ReturnType<typeof useBanca>;
