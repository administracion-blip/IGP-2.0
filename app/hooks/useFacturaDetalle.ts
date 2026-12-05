import { useEffect, useState, useCallback, useMemo } from 'react';
import { Platform } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useAuth } from '../contexts/AuthContext';
import type { RegistrarPagoInitial, RegistrarPagoPayloadFactura } from '../components/RegistrarPagoModal';
import { registrarPagoFacturaApi } from '../lib/pagosFacturaDetalle';
import { descargarAdjuntoFacturaRecibida } from '../lib/descargarAdjuntoFactura';
import {
  avisoSignoAbono,
  importeExcesoPendiente,
  mapTipoReciboToFormaPago,
  saldoParaPago,
  type LineaFactura,
  type Factura,
  type EmpresaFactura,
  type SerieFactura,
  type LocalFactura,
  type ProductoFactura,
  type PagoFactura,
  type AuditoriaFactura,
} from '../utils/facturacion';
import {
  hoyISO,
  hydrateLineasDesdeFactura,
  lineasPayloadForApi,
} from '../utils/facturaFormLogic';
import { useFacturaFormLogic } from './useFacturaFormLogic';
import { fechaEmisionFacturaAIso } from '../utils/formatFecha';
import {
  calcularFechaVencimiento,
  condicionesDesdeDias,
  estadoRelativoVencimiento,
  parseDiasPlazo,
} from '../utils/plazoVencimiento';
import { errorFechaEmisionDemasiadoFutura } from '../lib/fechaEmisionLimite';
import { useLocalToast, detectToastType } from '../components/Toast';
import { useConfirmar } from './useConfirmar';
import { useAvisoSalida, useCambiosSinGuardar } from './useCambiosSinGuardar';
import { apiFetch, errorMessage } from '../utils/api';
import { mismoId6 } from '../utils/idFormat';
import { resolverIbanBeneficiarioFactura } from '../lib/resolverIbanFactura';
import { buildConceptoRemesaFacturaRecibida } from '../lib/conceptoRemesa';
import { mensajeErrorAccionRemesa } from '../lib/remesas';
import type { EmpresaConTipoRecibo } from '../utils/empresaTipoRecibo';
import type { RemesaActivaFactura } from '../types/remesas';

/**
 * Crear/duplicar/rectificar responden `{ ok, factura, ... }` con el id en
 * `factura.id_entrada`; el fallback cubre respuestas antiguas con el id en la raíz.
 */
type RespuestaConFactura = {
  factura?: { id_entrada?: string; id_factura?: string };
  id_factura?: string;
};

function idFacturaDeRespuesta(data: RespuestaConFactura): string {
  return String(data.factura?.id_entrada || data.factura?.id_factura || data.id_factura || '');
}

const DATOS_EMISOR = {
  nombre: 'IPG Hostelería S.L.',
  cif: 'B12345678',
  direccion: 'Calle Ejemplo 1',
  cp: '18001',
  municipio: 'Granada',
  provincia: 'Granada',
  email: 'admin@ipg.es',
  telefono: '958 000 000',
};

export type Adjunto = { id: string; fileKey: string; nombre: string; tipo: string; size: number; url?: string; subido_en: string; subido_por: string };

export function useFacturaDetalle() {
  const params = useLocalSearchParams<{ tipo: string; modo: string; id: string }>();
  const tipo = (params.tipo ?? 'OUT') as 'OUT' | 'IN';
  const modo = (params.modo ?? 'crear') as 'crear' | 'editar';
  const facturaId = params.id ?? '';
  const router = useRouter();
  const { user, hasPermiso } = useAuth();

  const esVenta = tipo === 'OUT';
  const backPath = esVenta ? '/facturacion/facturas-venta' : '/facturacion/facturas-gasto';

  // ── State ──
  const [loading, setLoading] = useState(modo === 'editar');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  /**
   * Solo IN: el vencimiento se fijó a mano (o el guardado no cuadra con emisión + plazo)
   * y no se recalcula al cambiar emisión/condiciones.
   */
  const [vencimientoManual, setVencimientoManual] = useState(false);
  /** Vencimiento guardado con condiciones vacías: se decide si es manual cuando llega el plazo del proveedor. */
  const [vencPendienteProveedor, setVencPendienteProveedor] = useState<{ venc: string; emision: string } | null>(null);

  // Receptor (contraparte) y maestro de empresas: el plazo del proveedor alimenta el recálculo del vencimiento.
  const [empresaId, setEmpresaId] = useState('');
  const [empresas, setEmpresas] = useState<EmpresaFactura[]>([]);
  const plazoProveedorDias = useMemo(
    () => (tipo === 'IN' ? empresas.find((x) => mismoId6(x.id_empresa, empresaId))?.vencimientoDias ?? null : null),
    [tipo, empresas, empresaId],
  );

  const facturaForm = useFacturaFormLogic({
    modo,
    loading,
    initialFechaEmision: modo === 'crear' ? undefined : hoyISO(),
    vencimientoManual: tipo === 'IN' && vencimientoManual,
    diasPlazoDefecto: plazoProveedorDias,
  });
  const {
    fechaEmision,
    setFechaEmision,
    fechaVencimiento,
    setFechaVencimiento,
    condicionesPago,
    setCondicionesPago,
    formaPago,
    setFormaPago,
    lineas,
    setLineas,
    totales,
    updateLinea,
    addLinea,
    removeLinea,
    markHydrationFromApi,
  } = facturaForm;

  const [estado, setEstado] = useState('borrador');
  const [saldoPendiente, setSaldoPendiente] = useState(0);
  const [totalCobrado, setTotalCobrado] = useState(0);
  const [excesoPendiente, setExcesoPendiente] = useState(0);
  const [numeroFactura, setNumeroFactura] = useState('');
  const [serie, setSerie] = useState('');
  const [fechaOperacion, setFechaOperacion] = useState('');
  const [observaciones, setObservaciones] = useState('');
  const [localId, setLocalId] = useState('');
  /** Solo ventas: documento que devuelve importe, con totales en negativo */
  const [esAbono, setEsAbono] = useState(false);
  /** Solo lectura: una rectificativa en negativo ya es un abono y no necesita la marca */
  const [esRectificativa, setEsRectificativa] = useState(false);
  const [numFacturaProveedor, setNumFacturaProveedor] = useState('');
  /** ISO con hora; en facturas IN lo asigna el servidor al crear */
  const [fechaContabilizacionIso, setFechaContabilizacionIso] = useState('');
  const [contabilizadoPor, setContabilizadoPor] = useState('');
  const [creadoEn, setCreadoEn] = useState('');

  // Emisor
  const [emisorId, setEmisorId] = useState('');
  const [emisorNombre, setEmisorNombre] = useState('');
  const [emisorCif, setEmisorCif] = useState('');
  const [emisorDireccion, setEmisorDireccion] = useState('');
  const [emisorCp, setEmisorCp] = useState('');
  const [emisorMunicipio, setEmisorMunicipio] = useState('');
  const [emisorProvincia, setEmisorProvincia] = useState('');
  const [emisorEmail, setEmisorEmail] = useState('');
  const [emisorIban, setEmisorIban] = useState('');
  const [emisorIbanAlt, setEmisorIbanAlt] = useState('');

  // Receptor (contraparte)
  const [empresaNombre, setEmpresaNombre] = useState('');
  const [empresaCif, setEmpresaCif] = useState('');
  const [empresaDireccion, setEmpresaDireccion] = useState('');
  const [empresaCp, setEmpresaCp] = useState('');
  const [empresaMunicipio, setEmpresaMunicipio] = useState('');
  const [empresaProvincia, setEmpresaProvincia] = useState('');
  const [empresaEmail, setEmpresaEmail] = useState('');
  const [empresaIban, setEmpresaIban] = useState('');
  const [empresaIbanAlt, setEmpresaIbanAlt] = useState('');

  const [pagos, setPagos] = useState<PagoFactura[]>([]);
  const [auditLog, setAuditLog] = useState<AuditoriaFactura[]>([]);
  const [version, setVersion] = useState(1);

  // ── Catalogs ──
  const [series, setSeries] = useState<SerieFactura[]>([]);
  const [locales, setLocales] = useState<LocalFactura[]>([]);
  const [emisorSearch, setEmisorSearch] = useState('');
  const [showEmisorDropdown, setShowEmisorDropdown] = useState(false);
  const [empresaSearch, setEmpresaSearch] = useState('');
  const [showEmpresaDropdown, setShowEmpresaDropdown] = useState(false);

  // ── Product modal ──
  const [showProductModal, setShowProductModal] = useState(false);
  const [productos, setProductos] = useState<ProductoFactura[]>([]);
  const [productoSearch, setProductoSearch] = useState('');
  const [loadingProductos, setLoadingProductos] = useState(false);

  // ── Pago modal ──
  const [showPagoModal, setShowPagoModal] = useState(false);
  const [pagoInitial, setPagoInitial] = useState<RegistrarPagoInitial>({});
  const [fechaReferenciaTarjetaPago, setFechaReferenciaTarjetaPago] = useState<string | undefined>();
  const [savingPago, setSavingPago] = useState(false);
  /** El panel de movimientos tiene una conciliación en vuelo: no se puede pagar a mano ni cerrar. */
  const [conciliandoEnPanel, setConciliandoEnPanel] = useState(false);

  /** Remesa Borrador/Generada que incluye esta factura IN (campo hermano del GET detalle) */
  const [remesaActiva, setRemesaActiva] = useState<RemesaActivaFactura | null>(null);
  const [quitandoRemesa, setQuitandoRemesa] = useState(false);

  // ── Email modal ──
  const [showEmailModal, setShowEmailModal] = useState(false);
  const [emailDestinatario, setEmailDestinatario] = useState('');
  const [emailAsunto, setEmailAsunto] = useState('');
  const [emailCuerpo, setEmailCuerpo] = useState('');
  const [sendingEmail, setSendingEmail] = useState(false);
  // ── Adjuntos ──
  const [adjuntos, setAdjuntos] = useState<Adjunto[]>([]);
  const [subiendoAdjunto, setSubiendoAdjunto] = useState(false);
  const [descargandoAdjId, setDescargandoAdjId] = useState<string | null>(null);

  // ── Toast nativo ──
  const { show: showToast, ToastView } = useLocalToast();
  const { confirmar, ConfirmarView } = useConfirmar();
  const alertMsg = useCallback((titulo: string, msg: string) => {
    showToast(titulo, msg, detectToastType(titulo, msg));
  }, [showToast]);

  // ── Computed ──
  const seriesFiltradas = useMemo(() => series.filter((s) => s.tipo === tipo && s.activa !== false), [series, tipo]);

  const [previewNumFactura, setPreviewNumFactura] = useState('');
  useEffect(() => {
    // En ventas el número se reserva al emitir y el campo muestra «Provisional»:
    // no hay preview que mostrar, así que se evita la consulta.
    if (esVenta || !serie || !emisorId || modo === 'editar') { setPreviewNumFactura(''); return; }
    const s = series.find((x) => x.serie === serie);
    if (!s) { setPreviewNumFactura(''); return; }
    const iso = /^\d{4}-\d{2}-\d{2}$/.test(fechaEmision) ? fechaEmision : '';
    const year = iso ? iso.substring(0, 4) : String(new Date().getFullYear());
    // La reserva real usa el año de fecha_emision: sin este parámetro el preview mentiría.
    const qs = new URLSearchParams({ serie, emisor_id: emisorId });
    if (iso) qs.set('fecha_emision', iso);
    apiFetch(`/api/facturacion/series/next-number?${qs.toString()}`)
      .then((r) => r.json())
      .then((d) => {
        const digits = d.num_digitos || s.num_digitos || 6;
        const num = d.next_numero || 1;
        setPreviewNumFactura(`${s.serie}-${year}-${String(num).padStart(digits, '0')}`);
      })
      .catch(() => {
        const digits = s.num_digitos || 6;
        setPreviewNumFactura(`${s.serie}-${year}-${String(1).padStart(digits, '0')}`);
      });
  }, [serie, emisorId, fechaEmision, series, modo, esVenta]);

  const esEditable =
    estado !== 'anulada' && (estado === 'borrador' || tipo === 'IN');
  const esValidacionRevisionIn = tipo === 'IN' && estado === 'pendiente_revision';
  const puedeEmitir = estado === 'borrador' || esValidacionRevisionIn;
  /** El correlativo de venta se reserva al emitir: en borrador no hay número que mostrar. */
  const numeroProvisionalVenta = esVenta && estado === 'borrador' && !numeroFactura;
  /** Facturas de venta ya emitidas: mostrar el identificador interno en la ficha. */
  const mostrarIdFactura = esVenta && modo === 'editar' && !!facturaId && estado !== 'borrador';
  const puedeRegistrarPago =
    modo === 'editar' &&
    hasPermiso('facturacion.cobrar_pagar') &&
    (
      ['emitida', 'parcialmente_cobrada', 'pendiente_pago', 'parcialmente_pagada', 'pendiente_revision'].includes(estado)
      || (tipo === 'IN' && estado === 'pagada')
    ) &&
    !(tipo === 'IN' && !!remesaActiva);
  /** El listado de movimientos del panel de conciliación es del módulo Banca. */
  const puedeVerConciliacion = hasPermiso('banca.ver');
  const puedeDuplicar = modo === 'editar';
  const puedeRectificar =
    modo === 'editar' &&
    ['emitida', 'parcialmente_cobrada', 'cobrada', 'pendiente_pago', 'parcialmente_pagada', 'pagada'].includes(estado);
  /** El signo de los totales debe cuadrar con la marca de abono o la emisión falla. */
  const avisoAbono = esVenta
    ? avisoSignoAbono({ esAbono, totalFactura: totales.total_factura, esRectificativa })
    : null;

  /** Sociedad GRUPO PARIPE: emisor en ventas y en facturas recibidas (sociedad que recibe el gasto). */
  const emisorFiltradas = useMemo(() => {
    let base = empresas.filter((e) => (e.sede || '').toUpperCase().includes('GRUPO PARIPE'));
    if (!emisorSearch.trim()) return base;
    const q = emisorSearch.toLowerCase();
    return base.filter(
      (e) => (e.nombre || '').toLowerCase().includes(q) || (e.cif || '').toLowerCase().includes(q),
    );
  }, [empresas, emisorSearch]);

  const empresasFiltradas = useMemo(() => {
    if (!empresaSearch.trim()) return empresas;
    const q = empresaSearch.toLowerCase();
    return empresas.filter(
      (e) => (e.nombre || '').toLowerCase().includes(q) || (e.cif || '').toLowerCase().includes(q),
    );
  }, [empresas, empresaSearch]);

  const empresasCatalogoPago = useMemo(
    (): EmpresaConTipoRecibo[] =>
      empresas.map((e) => ({
        id_empresa: e.id_empresa,
        Cif: e.cif,
        IbanPredeterminado: e.ibanPredeterminado,
        Iban: e.iban,
        IbanAlternativo: e.ibanAlternativo,
        tipoRecibo: e.tipoRecibo,
      })),
    [empresas],
  );

  const datosPagoModal = useMemo(() => {
    const refIban = esVenta
      ? {
          empresa_iban: emisorIban,
          empresa_iban_alternativo: emisorIbanAlt,
          empresa_id: emisorId,
          empresa_cif: emisorCif,
        }
      : {
          empresa_iban: empresaIban,
          empresa_iban_alternativo: empresaIbanAlt,
          empresa_id: empresaId,
          empresa_cif: empresaCif,
        };
    return {
      beneficiario: esVenta ? emisorNombre : empresaNombre,
      iban: resolverIbanBeneficiarioFactura(refIban, empresasCatalogoPago),
      concepto: buildConceptoRemesaFacturaRecibida({
        numeroFacturaProveedor: numFacturaProveedor,
        numeroFactura,
        proveedorNombre: empresaNombre,
        observaciones,
      }),
    };
  }, [
    esVenta,
    emisorIban,
    emisorIbanAlt,
    emisorId,
    emisorCif,
    emisorNombre,
    empresaIban,
    empresaIbanAlt,
    empresaId,
    empresaCif,
    empresaNombre,
    numFacturaProveedor,
    numeroFactura,
    observaciones,
    empresasCatalogoPago,
  ]);

  const productosFiltrados = useMemo(() => {
    if (!productoSearch.trim()) return productos;
    const q = productoSearch.toLowerCase();
    return productos.filter(
      (p) =>
        (p.nombre || '').toLowerCase().includes(q) ||
        (p.referencia || '').toLowerCase().includes(q),
    );
  }, [productos, productoSearch]);

  // ── Fetch catalogs ──
  useEffect(() => {
    apiFetch('/api/empresas').then((r) => r.json()).then((d) => {
      const raw: unknown[] = d.empresas ?? d ?? [];
      setEmpresas(raw.map((item): EmpresaFactura => {
        const e = (item ?? {}) as Record<string, unknown>;
        const str = (v: unknown) => (v == null ? '' : String(v));
        return {
          id_empresa: str(e.id_empresa),
          nombre: str(e.Nombre ?? e.nombre),
          cif: str(e.Cif ?? e.cif),
          direccion: str(e.Direccion ?? e.direccion),
          cp: str(e.Cp ?? e.cp),
          municipio: str(e.Municipio ?? e.municipio),
          provincia: str(e.Provincia ?? e.provincia),
          email: str(e.Email ?? e.email),
          ibanPredeterminado: str(e.IbanPredeterminado),
          iban: str(e.Iban ?? e.iban),
          ibanAlternativo: str(e.IbanAlternativo ?? e.ibanAlternativo),
          sede: str(e.Sede ?? e.sede),
          tipoRecibo: e['Tipo de recibo'] != null ? String(e['Tipo de recibo']).trim() : undefined,
          vencimientoDias: parseDiasPlazo(e.Vencimiento),
        };
      }));
    }).catch(() => {});
    apiFetch('/api/facturacion/series').then((r) => r.json()).then((d) => setSeries(d.series ?? d ?? [])).catch(() => {});
    apiFetch('/api/locales').then((r) => r.json()).then((d) => setLocales(d.locales ?? d ?? [])).catch(() => {});
  }, []);

  // ── Fetch factura when editing ──
  const fetchFactura = useCallback(async () => {
    if (modo !== 'editar' || !facturaId) return;
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch(`/api/facturacion/facturas/${facturaId}`);
      if (!res.ok) throw new Error('No se pudo cargar la factura');
      const data = await res.json();
      const f: Factura = data.factura ?? data;
      markHydrationFromApi();
      const remesaRaw = data.remesaActiva ?? null;
      setRemesaActiva(
        remesaRaw && remesaRaw.remesaId
          ? {
              remesaId: String(remesaRaw.remesaId),
              nombre: String(remesaRaw.nombre ?? ''),
              estado: remesaRaw.estado === 'Generada' ? 'Generada' : 'Borrador',
            }
          : null,
      );
      setEstado(f.estado);
      setSaldoPendiente(Number(f.saldo_pendiente ?? f.total_factura ?? 0));
      setTotalCobrado(Number(f.total_cobrado ?? 0));
      setExcesoPendiente(importeExcesoPendiente(f));
      setNumeroFactura(f.numero_factura ?? '');
      setSerie(f.serie);
      const emisionGuardada = fechaEmisionFacturaAIso(f.fecha_emision ?? '') ?? '';
      setFechaEmision(emisionGuardada);
      setFechaOperacion(fechaEmisionFacturaAIso(f.fecha_operacion ?? '') ?? '');
      const vencGuardado = fechaEmisionFacturaAIso(f.fecha_vencimiento ?? '') ?? '';
      const condicionesGuardadas = f.condiciones_pago ?? 'contado';
      setFechaVencimiento(vencGuardado);
      // Manual solo si el guardado no cuadra con emisión + plazo (o el plazo no se conoce). Con
      // condiciones vacías el plazo es el del proveedor, que puede no haber cargado aún: se queda
      // manual hasta comprobarlo.
      setVencPendienteProveedor(null);
      const diasCondiciones = parseDiasPlazo(condicionesGuardadas);
      if (!vencGuardado) {
        setVencimientoManual(false);
      } else if (diasCondiciones != null) {
        setVencimientoManual(vencGuardado !== calcularFechaVencimiento(emisionGuardada, diasCondiciones));
      } else if (condicionesGuardadas.trim()) {
        setVencimientoManual(true);
      } else {
        setVencimientoManual(true);
        setVencPendienteProveedor({ venc: vencGuardado, emision: emisionGuardada });
      }
      setCondicionesPago(condicionesGuardadas);
      setFormaPago(f.forma_pago ?? 'transferencia');
      setObservaciones(f.observaciones ?? '');
      setLocalId(f.local_id ?? '');
      setEsAbono(!!f.es_abono);
      setEsRectificativa(!!f.es_rectificativa);
      setNumFacturaProveedor(f.numero_factura_proveedor ?? '');
      setFechaContabilizacionIso(String(f.fecha_contabilizacion ?? '').trim());
      setContabilizadoPor(String(f.contabilizado_por ?? '').trim());
      setCreadoEn(String(f.creado_en ?? '').trim());
      setEmisorId(f.emisor_id ?? '');
      setEmisorNombre(f.emisor_nombre ?? '');
      setEmisorCif(f.emisor_cif ?? '');
      setEmisorDireccion(f.emisor_direccion ?? '');
      setEmisorCp(f.emisor_cp ?? '');
      setEmisorMunicipio(f.emisor_municipio ?? '');
      setEmisorProvincia(f.emisor_provincia ?? '');
      setEmisorEmail(f.emisor_email ?? '');
      setEmisorIban(f.emisor_iban ?? '');
      setEmisorIbanAlt(f.emisor_iban_alternativo ?? '');
      setEmpresaId(f.empresa_id ?? '');
      setEmpresaNombre(f.empresa_nombre ?? '');
      setEmpresaCif(f.empresa_cif ?? '');
      setEmpresaDireccion(f.empresa_direccion ?? '');
      setEmpresaCp(f.empresa_cp ?? '');
      setEmpresaMunicipio(f.empresa_municipio ?? '');
      setEmpresaProvincia(f.empresa_provincia ?? '');
      setEmpresaEmail(f.empresa_email ?? '');
      setEmpresaIban(f.empresa_iban ?? '');
      setEmpresaIbanAlt(f.empresa_iban_alternativo ?? '');
      setVersion(f.version ?? 1);

      setLineas(hydrateLineasDesdeFactura(f, data.lineas));
      setPagos(data.pagos ?? []);
      setAuditLog(data.auditoria ?? []);

      apiFetch(`/api/facturacion/facturas/${facturaId}/adjuntos`)
        .then((r) => r.json())
        .then((d) => setAdjuntos(d.adjuntos ?? []))
        .catch(() => {});
    } catch (e: unknown) {
      setError(errorMessage(e, 'Error al cargar'));
    } finally {
      setLoading(false);
    }
  }, [modo, facturaId, markHydrationFromApi]);

  useEffect(() => { fetchFactura(); }, [fetchFactura]);

  // ── Emisor select ──
  const selectEmisor = (e: EmpresaFactura) => {
    setEmisorId(e.id_empresa);
    setEmisorNombre(e.nombre);
    setEmisorCif(e.cif);
    setEmisorDireccion(e.direccion);
    setEmisorCp(e.cp);
    setEmisorMunicipio(e.municipio);
    setEmisorProvincia(e.provincia);
    setEmisorEmail(e.email);
    // Solo la cuenta predeterminada: el alternativo ya no se congela en la factura.
    setEmisorIban(e.ibanPredeterminado || e.iban);
    setEmisorIbanAlt('');
    setEmisorSearch('');
    setShowEmisorDropdown(false);
  };

  // ── Receptor select ──
  const selectEmpresa = (e: EmpresaFactura) => {
    setEmpresaId(e.id_empresa);
    setEmpresaNombre(e.nombre);
    setEmpresaCif(e.cif);
    setEmpresaDireccion(e.direccion);
    setEmpresaCp(e.cp);
    setEmpresaMunicipio(e.municipio);
    setEmpresaProvincia(e.provincia);
    setEmpresaEmail(e.email);
    // Solo la cuenta predeterminada: el alternativo ya no se congela en la factura.
    setEmpresaIban(e.ibanPredeterminado || e.iban);
    setEmpresaIbanAlt('');
    setEmpresaSearch('');
    setShowEmpresaDropdown(false);
    setVencPendienteProveedor(null);
    if (tipo === 'IN' && e.vencimientoDias != null && (modo === 'crear' || !vencimientoManual)) {
      aplicarPlazoProveedor(e.vencimientoDias);
    }
  };

  // ── Vencimiento (solo IN) ──
  const vencimientoSegunProveedor =
    plazoProveedorDias != null ? calcularFechaVencimiento(fechaEmision, plazoProveedorDias) : '';

  useEffect(() => {
    if (!vencPendienteProveedor || plazoProveedorDias == null) return;
    setVencPendienteProveedor(null);
    if (vencPendienteProveedor.venc === calcularFechaVencimiento(vencPendienteProveedor.emision, plazoProveedorDias)) {
      setVencimientoManual(false);
    }
  }, [vencPendienteProveedor, plazoProveedorDias]);

  function aplicarPlazoProveedor(dias: number) {
    setCondicionesPago(condicionesDesdeDias(dias));
    const venc = calcularFechaVencimiento(fechaEmision, dias);
    if (venc) setFechaVencimiento(venc);
    setVencimientoManual(false);
    setVencPendienteProveedor(null);
  }

  const onChangeFechaVencimiento = (iso: string) => {
    if (iso === fechaVencimiento) return;
    setFechaVencimiento(iso);
    setVencPendienteProveedor(null);
    if (tipo === 'IN') setVencimientoManual(true);
  };

  const onSeleccionarCondicionesPago = (id: string) => {
    setCondicionesPago(id);
    setVencimientoManual(false);
    setVencPendienteProveedor(null);
  };

  const estadoVencimientoIn = useMemo(() => {
    if (tipo !== 'IN' || !fechaVencimiento) return null;
    if (estado === 'pagada' || estado === 'anulada') return null;
    const est = estadoRelativoVencimiento(fechaVencimiento);
    if (!est) return null;
    const saldo = modo === 'crear' ? totales.total_factura : saldoPendiente;
    if (est.tipo === 'vencida' && !(saldo > 0.001)) return null;
    return est;
  }, [tipo, fechaVencimiento, estado, modo, totales.total_factura, saldoPendiente]);

  // ── Products modal ──
  const openProductModal = async () => {
    setShowProductModal(true);
    setProductoSearch('');
    if (productos.length === 0) {
      setLoadingProductos(true);
      try {
        const res = await apiFetch('/api/productos');
        const data = await res.json();
        setProductos(data.productos ?? data ?? []);
      } catch { /* ignore */ }
      setLoadingProductos(false);
    }
  };

  const selectProducto = (p: ProductoFactura) => {
    const newLinea: LineaFactura = {
      producto_id: p.id_producto,
      producto_ref: p.referencia,
      descripcion: p.nombre,
      cantidad: 1,
      precio_unitario: p.precio_venta ?? 0,
      descuento_pct: 0,
      tipo_iva: p.tipo_iva ?? 21,
      retencion_pct: 0,
    };
    setLineas((prev) => {
      if (prev.length === 1 && !prev[0].descripcion && prev[0].precio_unitario === 0) {
        return [newLinea];
      }
      return [...prev, newLinea];
    });
    setShowProductModal(false);
  };

  // ── Build payload ──
  /**
   * Los `*_iban_alternativo` no viajan a propósito: ya no se emiten, pero las
   * facturas antiguas los llevan congelados y son el último recurso de la
   * cascada de pago. Si se enviaran, editar una factura ya emitida los borraría.
   */
  const buildPayload = () => ({
    tipo,
    serie,
    estado,
    emisor_id: emisorId || null,
    emisor_nombre: emisorNombre,
    emisor_cif: emisorCif,
    emisor_direccion: emisorDireccion,
    emisor_cp: emisorCp,
    emisor_municipio: emisorMunicipio,
    emisor_provincia: emisorProvincia,
    emisor_email: emisorEmail,
    emisor_iban: emisorIban,
    empresa_id: empresaId,
    empresa_nombre: empresaNombre,
    empresa_cif: empresaCif,
    empresa_direccion: empresaDireccion,
    empresa_cp: empresaCp,
    empresa_municipio: empresaMunicipio,
    empresa_provincia: empresaProvincia,
    empresa_email: empresaEmail,
    empresa_iban: empresaIban,
    fecha_emision: fechaEmision,
    fecha_operacion: fechaOperacion || null,
    fecha_vencimiento: fechaVencimiento,
    condiciones_pago: condicionesPago,
    forma_pago: formaPago,
    observaciones,
    local_id: localId || null,
    /** En gastos el signo lo pone el proveedor, así que la marca no se toca. */
    ...(esVenta ? { es_abono: esAbono } : {}),
    numero_factura_proveedor: tipo === 'IN' ? numFacturaProveedor : null,
    /** Al crear IN el servidor fija fecha/hora/usuario; al editar se reenvía el ISO para no perder la hora */
    ...(tipo === 'IN' && modo === 'editar' ? { fecha_contabilizacion: fechaContabilizacionIso || null } : {}),
    lineas: lineasPayloadForApi(lineas),
    ...totales,
    usuario_id: user?.id_usuario,
    usuario_nombre: user?.Nombre,
    version,
  });

  // ── Save (borrador) ──
  const guardarBorrador = async () => {
    if (!emisorNombre) {
      alertMsg('Error', esVenta ? 'Selecciona un emisor' : 'Selecciona la empresa del grupo (GRUPO PARIPE)');
      return;
    }
    if (!empresaId) {
      alertMsg('Error', esVenta ? 'Selecciona un receptor' : 'Selecciona el proveedor');
      return;
    }
    // Texto escrito en un buscador sin elegir opción: el payload usaría los
    // datos anteriores aunque el input muestre lo tecleado. Avisar antes.
    if (emisorSearch.trim() && emisorSearch.trim() !== emisorNombre) {
      alertMsg('Atención', `Has escrito "${emisorSearch.trim()}" en ${esVenta ? 'Emisor' : 'Empresa'} pero no lo has seleccionado de la lista. Selecciónalo o borra el texto.`);
      return;
    }
    if (empresaSearch.trim() && empresaSearch.trim() !== empresaNombre) {
      alertMsg('Atención', `Has escrito "${empresaSearch.trim()}" en ${esVenta ? 'Receptor' : 'Proveedor'} pero no lo has seleccionado de la lista. Selecciónalo o borra el texto.`);
      return;
    }
    // La serie solo es imprescindible al CREAR (genera el número). Al editar,
    // el backend no la modifica y las facturas de gasto creadas por OCR llegan
    // sin serie: exigirla aquí bloqueaba guardar cualquier cambio en ellas.
    if (!serie && modo === 'crear') {
      if (seriesFiltradas.length === 0) alertMsg('Sin series', 'No hay series configuradas para este tipo de factura. Ve a Facturación > Series para crearlas.');
      else alertMsg('Error', 'Selecciona una serie');
      return;
    }
    if (!fechaEmision) { alertMsg('Error', 'Indica la fecha de emisión'); return; }
    if (modo === 'crear') {
      const errFecha = errorFechaEmisionDemasiadoFutura(fechaEmision);
      if (errFecha) { alertMsg('Fecha inválida', errFecha); return; }
    }
    setSaving(true);
    setError('');
    try {
      const url = modo === 'crear'
        ? `/api/facturacion/facturas`
        : `/api/facturacion/facturas/${facturaId}`;
      const method = modo === 'crear' ? 'POST' : 'PUT';
      const res = await apiFetch(url, {
        method,
        body: JSON.stringify(buildPayload()),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Error al guardar');
      const newId = idFacturaDeRespuesta(data);
      if (modo === 'crear' && newId) {
        alertMsg('Guardado', 'Factura guardada correctamente');
        router.replace({
          pathname: '/facturacion/factura-detalle',
          params: { tipo, modo: 'editar', id: newId },
        } as any);
      } else {
        // await: si no, la recarga termina después de reactivar el formulario
        // y pisa lo que el usuario esté editando con los datos anteriores.
        await fetchFactura();
        alertMsg('Guardado', 'Factura guardada correctamente');
      }
    } catch (e: unknown) {
      setError(errorMessage(e));
      alertMsg('Error', errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  // ── Emitir ──
  const emitirFactura = async () => {
    const tituloAccion = esValidacionRevisionIn ? 'Validar revisión' : 'Emitir factura';
    const textoAccion = esValidacionRevisionIn
      ? '¿Confirmas que los datos OCR son correctos? La factura pasará a pendiente de pago.'
      : tipo === 'IN'
        ? '¿Seguro que deseas emitir esta factura? Pasará a pendiente de pago.'
        : '¿Seguro que deseas emitir esta factura? No podrá editarse después.';
    const ok = await confirmar(tituloAccion, textoAccion, {
      confirmarLabel: esValidacionRevisionIn ? 'Validar revisión' : 'Emitir',
    });
    if (!ok) return;
    setSaving(true);
    setError('');
    try {
      if (modo === 'crear') {
        if (!emisorNombre || !empresaId || !serie || !fechaEmision) { alertMsg('Error', 'Completa los campos obligatorios (emisor, receptor, serie, fecha)'); setSaving(false); return; }
        const errFecha = errorFechaEmisionDemasiadoFutura(fechaEmision);
        if (errFecha) { alertMsg('Fecha inválida', errFecha); setSaving(false); return; }
        const createRes = await apiFetch('/api/facturacion/facturas', {
          method: 'POST',
          body: JSON.stringify(buildPayload()),
        });
        const createData = await createRes.json();
        if (!createRes.ok) throw new Error(createData.error ?? 'Error al crear');
        const newId = idFacturaDeRespuesta(createData);
        // Sin id no se puede emitir: cortar aquí evita reintentos que dupliquen el borrador.
        if (!newId) {
          throw new Error('La factura se ha creado pero no se ha recibido su identificador. Búscala en el listado y emítela desde ahí para no duplicarla.');
        }
        const emitRes = await apiFetch(`/api/facturacion/facturas/${newId}/emitir`, {
          method: 'POST',
          body: JSON.stringify({ usuario_id: user?.id_usuario, usuario_nombre: user?.Nombre }),
        });
        if (!emitRes.ok) {
          const d = await emitRes.json();
          const msg = d.errores ? `Validación:\n• ${d.errores.join('\n• ')}` : (d.error ?? 'Error al emitir');
          // El borrador ya está creado: pasar a edición evita que cada reintento lo duplique.
          router.replace({
            pathname: '/facturacion/factura-detalle',
            params: { tipo, modo: 'editar', id: newId },
          } as any);
          throw new Error(`${msg}\n\nLa factura ha quedado guardada como borrador: corrige los datos y vuelve a emitir.`);
        }
        alertMsg('Emitida', 'Factura emitida correctamente');
        router.replace({
          pathname: '/facturacion/factura-detalle',
          params: { tipo, modo: 'editar', id: newId },
        } as any);
      } else {
        // Persistir los cambios del formulario ANTES de emitir; si el PUT falla
        // hay que abortar, o se emitiría la versión antigua de la factura.
        const putRes = await apiFetch(`/api/facturacion/facturas/${facturaId}`, {
          method: 'PUT',
          body: JSON.stringify(buildPayload()),
        });
        if (!putRes.ok) {
          const d = await putRes.json().catch(() => ({} as { error?: string }));
          throw new Error(d.error ?? 'No se pudieron guardar los cambios antes de emitir');
        }
        const res = await apiFetch(`/api/facturacion/facturas/${facturaId}/emitir`, {
          method: 'POST',
          body: JSON.stringify({ usuario_id: user?.id_usuario, usuario_nombre: user?.Nombre }),
        });
        if (!res.ok) {
          const d = await res.json();
          const msg = d.errores ? `Validación:\n• ${d.errores.join('\n• ')}` : (d.error ?? 'Error al emitir');
          throw new Error(msg);
        }
        alertMsg(
          esValidacionRevisionIn ? 'Validada' : 'Emitida',
          esValidacionRevisionIn
            ? 'Factura validada. Ya está pendiente de pago.'
            : 'Factura emitida correctamente',
        );
        await fetchFactura();
      }
    } catch (e: unknown) {
      setError(errorMessage(e));
      alertMsg('Error', errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  // ── Duplicar ──
  const duplicarFactura = async () => {
    const ok = await confirmar('Duplicar', '¿Crear una copia borrador de esta factura?', {
      confirmarLabel: 'Duplicar',
    });
    if (!ok) return;
    setSaving(true);
    try {
      const res = await apiFetch(`/api/facturacion/facturas/${facturaId}/duplicar`, {
        method: 'POST',
        body: JSON.stringify({ usuario_id: user?.id_usuario, usuario_nombre: user?.Nombre }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Error al duplicar');
      const newId = idFacturaDeRespuesta(data);
      if (!newId) throw new Error('Se ha creado la copia pero no se ha recibido su identificador. Búscala en el listado.');
      alertMsg('Duplicada', 'Se ha creado la copia');
      router.replace({
        pathname: '/facturacion/factura-detalle',
        params: { tipo, modo: 'editar', id: newId },
      } as any);
    } catch (e: unknown) {
      alertMsg('Error', errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  // ── Rectificar ──
  const rectificarFactura = async () => {
    const ok = await confirmar('Rectificativa', '¿Generar una factura rectificativa?', {
      confirmarLabel: 'Generar',
    });
    if (!ok) return;
    setSaving(true);
    try {
      const res = await apiFetch(`/api/facturacion/facturas/${facturaId}/rectificar`, {
        method: 'POST',
        body: JSON.stringify({ usuario_id: user?.id_usuario, usuario_nombre: user?.Nombre }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Error al rectificar');
      const newId = idFacturaDeRespuesta(data);
      if (!newId) throw new Error('Se ha creado la rectificativa pero no se ha recibido su identificador. Búscala en el listado.');
      alertMsg('Rectificativa creada', 'Se ha generado la factura rectificativa');
      router.replace({
        pathname: '/facturacion/factura-detalle',
        params: { tipo, modo: 'editar', id: newId },
      } as any);
    } catch (e: unknown) {
      alertMsg('Error', errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const abrirModalPago = () => {
    const emp = empresas.find((e) => mismoId6(e.id_empresa, empresaId));
    const { clave, otroTexto } = mapTipoReciboToFormaPago(emp?.tipoRecibo ?? '');

    const hoy = hoyISO();
    const fechaFactura = /^\d{4}-\d{2}-\d{2}$/.test(fechaEmision)
      ? fechaEmision
      : (fechaEmisionFacturaAIso(fechaEmision) ?? hoy);

    setFechaReferenciaTarjetaPago(fechaFactura);
    const saldo = saldoParaPago({
      total_factura: totales.total_factura,
      total_cobrado: totalCobrado,
      saldo_pendiente: saldoPendiente,
    });
    setPagoInitial({
      fecha: clave === 'tarjeta' ? fechaFactura : hoy,
      metodo: clave,
      metodoOtro: clave === 'otro' ? otroTexto : '',
      referencia: '',
      observaciones: '',
      importe: saldo < -0.001 ? String(Math.abs(saldo)) : '',
    });
    setConciliandoEnPanel(false);
    setShowPagoModal(true);
  };

  // ── Registrar pago ──
  const registrarPago = async (payload: RegistrarPagoPayloadFactura) => {
    setSavingPago(true);
    try {
      await registrarPagoFacturaApi(facturaId!, payload, {
        id: user?.id_usuario,
        nombre: user?.Nombre,
      });
      alertMsg(
        'Registrado',
        payload.metodo_pago === 'compensacion'
          ? 'Compensación registrada correctamente'
          : 'Pago registrado correctamente',
      );
      setShowPagoModal(false);
      fetchFactura();
    } catch (e: unknown) {
      alertMsg('Error', errorMessage(e));
    } finally {
      setSavingPago(false);
    }
  };

  /** Conciliar desde el panel ya registra el pago: se cierra el modal y se recarga la ficha. */
  const onPagoConciliadoDesdePanel = useCallback(
    (resumen: { importe: number; mensaje: string; requiereRevision?: boolean }) => {
      setConciliandoEnPanel(false);
      setShowPagoModal(false);
      const base = esVenta ? 'Cobro registrado' : 'Pago registrado';
      showToast(
        resumen.requiereRevision ? `${base} · revisa el movimiento` : base,
        resumen.mensaje,
        resumen.requiereRevision ? 'warning' : 'success',
      );
      fetchFactura();
    },
    [esVenta, showToast, fetchFactura],
  );

  const quitarDeRemesa = async () => {
    if (!remesaActiva || !facturaId || tipo !== 'IN') return;
    if (remesaActiva.estado === 'Ejecutada') {
      const okDescartar = await confirmar(
        'Descartar pendiente en la remesa',
        `Esta factura dejará de estar pendiente en «${remesaActiva.nombre}». No se registra ningún pago: `
          + 'después podrás pagarla por otra vía.',
        { confirmarLabel: 'Descartar', variant: 'danger' },
      );
      if (!okDescartar) return;
      setQuitandoRemesa(true);
      try {
        const res = await apiFetch(`/api/remesas/${remesaActiva.remesaId}/descartar-pendientes`, {
          method: 'POST',
          body: JSON.stringify({ facturaIds: [facturaId] }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(mensajeErrorAccionRemesa(data, 'No se pudo descartar el pendiente'));
        showToast('Hecho', 'La factura ya no está pendiente en la remesa', 'success');
        await fetchFactura();
      } catch (e: unknown) {
        alertMsg('Error', errorMessage(e, 'No se pudo descartar el pendiente'));
      } finally {
        setQuitandoRemesa(false);
      }
      return;
    }
    const esGenerada = remesaActiva.estado === 'Generada';
    const ok = await confirmar(
      'Quitar de la remesa',
      esGenerada
        ? `¿Sacar esta factura de «${remesaActiva.nombre}»? La remesa pasará a Borrador.`
        : `¿Sacar esta factura de «${remesaActiva.nombre}»?`,
      { confirmarLabel: 'Quitar' },
    );
    if (!ok) return;
    setQuitandoRemesa(true);
    try {
      const res = await apiFetch(`/api/remesas/${remesaActiva.remesaId}`, {
        method: 'PATCH',
        body: JSON.stringify({ quitarFacturaIds: [facturaId] }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo quitar de la remesa');
      showToast('Hecho', 'Factura quitada de la remesa', 'success');
      await fetchFactura();
    } catch (e: unknown) {
      alertMsg('Error', errorMessage(e, 'No se pudo quitar de la remesa'));
    } finally {
      setQuitandoRemesa(false);
    }
  };

  // ── PDF helpers ──
  const buildPdfParams = () => {
    const emisorData = {
      nombre: emisorNombre, cif: emisorCif, direccion: emisorDireccion,
      cp: emisorCp, municipio: emisorMunicipio, provincia: emisorProvincia,
      email: emisorEmail, telefono: DATOS_EMISOR.telefono,
      iban: emisorIban,
    };
    const clienteData = {
      nombre: empresaNombre, cif: empresaCif, direccion: empresaDireccion,
      cp: empresaCp, municipio: empresaMunicipio, provincia: empresaProvincia,
      email: empresaEmail,
    };
    const numFactura = modo === 'editar' && numeroFactura ? numeroFactura : previewNumFactura || '';
    const facturaData = {
      // El borrador de venta aún no tiene correlativo; este valor sale en la cabecera del
      // PDF (ya con marca de agua BORRADOR), en el concepto de pago y en el nombre del fichero.
      id_factura: numeroProvisionalVenta ? 'Provisional' : numFactura || facturaId,
      tipo, serie, numero: 0, estado,
      fecha_emision: fechaEmision,
      fecha_operacion: fechaOperacion || undefined,
      fecha_vencimiento: fechaVencimiento || undefined,
      condiciones_pago: condicionesPago,
      forma_pago: formaPago,
      observaciones: observaciones || undefined,
      numero_factura_proveedor: numFacturaProveedor || undefined,
      base_imponible: totales.base_imponible,
      total_iva: totales.total_iva,
      total_retencion: totales.total_retencion,
      total_factura: totales.total_factura,
    };
    return { emisorData, clienteData, facturaData };
  };

  const descargarPDF = async () => {
    if (Platform.OS !== 'web') {
      alertMsg('PDF', 'La descarga de PDF solo está disponible en versión web');
      return;
    }
    try {
      const { descargarPDFFactura } = await import('../components/FacturaPDF');
      const { emisorData, clienteData, facturaData } = buildPdfParams();
      await descargarPDFFactura(emisorData, clienteData, facturaData, lineas);
    } catch (e: unknown) {
      alertMsg('Error PDF', errorMessage(e, 'No se pudo generar el PDF'));
    }
  };

  const previsualizarPDF = async () => {
    if (Platform.OS !== 'web') {
      alertMsg('PDF', 'La previsualización de PDF solo está disponible en versión web');
      return;
    }
    try {
      const { generarPDFFactura } = await import('../components/FacturaPDF');
      const { emisorData, clienteData, facturaData } = buildPdfParams();
      const doc = await generarPDFFactura(emisorData, clienteData, facturaData, lineas);
      const blobUrl = doc.output('bloburl');
      window.open(String(blobUrl), '_blank');
    } catch (e: unknown) {
      alertMsg('Error PDF', errorMessage(e, 'No se pudo generar la previsualización'));
    }
  };

  // ── Adjuntos ──
  const subirAdjunto = async () => {
    if (Platform.OS !== 'web') {
      alertMsg('Info', 'Subida de adjuntos solo disponible en web');
      return;
    }
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.pdf,.jpg,.jpeg,.png,.gif,.webp,.doc,.docx,.xls,.xlsx';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      setSubiendoAdjunto(true);
      try {
        const formData = new FormData();
        formData.append('file', file);
        formData.append('usuario_id', user?.id_usuario ?? '');
        formData.append('usuario_nombre', user?.Nombre ?? '');
        const res = await apiFetch(`/api/facturacion/facturas/${facturaId}/adjuntos`, {
          method: 'POST',
          body: formData,
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? 'Error al subir');
        const adjRes = await apiFetch(`/api/facturacion/facturas/${facturaId}/adjuntos`);
        const adjData = await adjRes.json();
        setAdjuntos(adjData.adjuntos ?? []);
        fetchFactura();
      } catch (e: unknown) {
        alertMsg('Error', errorMessage(e));
      } finally {
        setSubiendoAdjunto(false);
      }
    };
    input.click();
  };

  const sustituirAdjunto = async (adjId: string, nombreActual: string) => {
    if (Platform.OS !== 'web') {
      alertMsg('Info', 'Sustituir el documento solo está disponible en web');
      return;
    }
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.pdf,.jpg,.jpeg,.png,.gif,.webp,.doc,.docx,.xls,.xlsx';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      const ok = await confirmar(
        'Sustituir documento',
        `Se eliminará «${nombreActual || 'el archivo actual'}» y se guardará «${file.name}». La fecha y el resto de datos de la factura no cambian.`,
        { confirmarLabel: 'Sustituir', variant: 'danger' },
      );
      if (!ok) return;
      setSubiendoAdjunto(true);
      try {
        const formData = new FormData();
        formData.append('file', file);
        formData.append('usuario_id', user?.id_usuario ?? '');
        formData.append('usuario_nombre', user?.Nombre ?? '');
        const res = await apiFetch(
          `/api/facturacion/facturas/${facturaId}/adjuntos/${encodeURIComponent(adjId)}`,
          { method: 'PUT', body: formData },
        );
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? 'Error al sustituir');
        if (typeof data.version === 'number') setVersion(data.version);
        const adjRes = await apiFetch(`/api/facturacion/facturas/${facturaId}/adjuntos`);
        const adjData = await adjRes.json();
        setAdjuntos(adjData.adjuntos ?? []);
      } catch (e: unknown) {
        alertMsg('Error', errorMessage(e));
      } finally {
        setSubiendoAdjunto(false);
      }
    };
    input.click();
  };

  const eliminarAdjunto = async (adjId: string) => {
    const ok = await confirmar('Eliminar adjunto', '¿Seguro que deseas eliminar este adjunto?', {
      confirmarLabel: 'Eliminar',
      variant: 'danger',
    });
    if (!ok) return;
    try {
      await apiFetch(`/api/facturacion/facturas/${facturaId}/adjuntos/${adjId}`, {
        method: 'DELETE',
        body: JSON.stringify({ usuario_id: user?.id_usuario, usuario_nombre: user?.Nombre }),
      });
      setAdjuntos((prev) => prev.filter((a) => a.id !== adjId));
    } catch (e: unknown) {
      alertMsg('Error', errorMessage(e));
    }
  };

  const descargarAdjunto = async (adjId: string) => {
    if (!facturaId) return;
    setDescargandoAdjId(adjId);
    try {
      if (tipo === 'IN') {
        await descargarAdjuntoFacturaRecibida(facturaId, adjId);
        alertMsg('Descargado', 'Documento guardado con id_Documento');
        return;
      }
      const adj = adjuntos.find((a) => a.id === adjId);
      if (adj?.url && Platform.OS === 'web') window.open(adj.url, '_blank');
    } catch (e: unknown) {
      alertMsg('Error', errorMessage(e));
    } finally {
      setDescargandoAdjId(null);
    }
  };

  // ── Email ──
  const abrirModalEmail = () => {
    setEmailDestinatario(empresaEmail || '');
    setEmailAsunto(`Factura ${facturaId}`);
    setEmailCuerpo('');
    setShowEmailModal(true);
  };

  const enviarEmail = async () => {
    if (!emailDestinatario.trim()) { alertMsg('Error', 'Indica un destinatario'); return; }
    setSendingEmail(true);
    try {
      let pdf_base64 = '';
      if (Platform.OS === 'web') {
        const { generarPDFFactura } = await import('../components/FacturaPDF');
        const emisorData = {
          nombre: emisorNombre, cif: emisorCif, direccion: emisorDireccion,
          cp: emisorCp, municipio: emisorMunicipio, provincia: emisorProvincia,
          email: emisorEmail, telefono: DATOS_EMISOR.telefono,
          iban: emisorIban,
        };
        const doc = await generarPDFFactura(
          emisorData,
          { nombre: empresaNombre, cif: empresaCif, direccion: empresaDireccion, cp: empresaCp, municipio: empresaMunicipio, provincia: empresaProvincia, email: empresaEmail },
          { id_factura: facturaId, tipo, serie, numero: 0, estado, fecha_emision: fechaEmision, fecha_operacion: fechaOperacion || undefined, fecha_vencimiento: fechaVencimiento || undefined, condiciones_pago: condicionesPago, forma_pago: formaPago, observaciones: observaciones || undefined, numero_factura_proveedor: numFacturaProveedor || undefined, base_imponible: totales.base_imponible, total_iva: totales.total_iva, total_retencion: totales.total_retencion, total_factura: totales.total_factura },
          lineas,
        );
        const arrayBuf = doc.output('arraybuffer');
        const bytes = new Uint8Array(arrayBuf);
        let binary = '';
        for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
        pdf_base64 = btoa(binary);
      }
      const res = await apiFetch(`/api/facturacion/facturas/${facturaId}/enviar-email`, {
        method: 'POST',
        body: JSON.stringify({
          destinatario: emailDestinatario,
          asunto: emailAsunto,
          cuerpo: emailCuerpo || undefined,
          pdf_base64: pdf_base64 || undefined,
          usuario_id: user?.id_usuario,
          usuario_nombre: user?.Nombre,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Error al enviar');
      alertMsg('Enviado', `Email enviado a ${emailDestinatario}`);
      setShowEmailModal(false);
      fetchFactura();
    } catch (e: unknown) {
      alertMsg('Error', errorMessage(e));
    } finally {
      setSendingEmail(false);
    }
  };

  // ── Cambios sin guardar ──
  // La huella es exactamente lo que se enviaría al guardar (sin datos del usuario ni la versión,
  // que cambian solos), así que «hay cambios» significa «guardar cambiaría algo».
  const huellaFormulario = JSON.stringify({
    ...buildPayload(),
    usuario_id: undefined,
    usuario_nombre: undefined,
    version: undefined,
  });
  const hayCambios = useCambiosSinGuardar({
    huella: huellaFormulario,
    listo: !loading && !saving && empresas.length > 0 && series.length > 0,
    activo: esEditable,
  });

  const salirDeLaFicha = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.push(backPath as never);
  }, [router, backPath]);

  const pedirSalidaSinGuardar = useCallback(
    () => confirmar(
      'Cambios sin guardar',
      'Tienes cambios sin guardar. Si sales ahora, se perderán.',
      { confirmarLabel: 'Salir sin guardar', cancelarLabel: 'Seguir editando', variant: 'danger' },
    ),
    [confirmar],
  );

  /** Vuelta al listado desde la propia ficha: pregunta antes si hay cambios sin guardar. */
  const volverAlListado = useCallback(async () => {
    if (hayCambios && !(await pedirSalidaSinGuardar())) return;
    salirDeLaFicha();
  }, [hayCambios, pedirSalidaSinGuardar, salirDeLaFicha]);

  useAvisoSalida(hayCambios, pedirSalidaSinGuardar, salirDeLaFicha);

  // ── Title ──
  const titulo = modo === 'crear'
    ? esVenta ? 'Nueva factura de venta' : 'Nueva factura de gasto'
    : `Factura ${numeroFactura || facturaId}`;
  return {
    tipo,
    modo,
    facturaId,
    router,
    hasPermiso,
    esVenta,
    backPath,
    loading,
    saving,
    error,
    ToastView,
    ConfirmarView,
    emisorId,
    setEmisorId,
    emisorNombre,
    setEmisorNombre,
    emisorCif,
    setEmisorCif,
    emisorDireccion,
    setEmisorDireccion,
    emisorCp,
    setEmisorCp,
    emisorMunicipio,
    setEmisorMunicipio,
    emisorProvincia,
    setEmisorProvincia,
    emisorEmail,
    setEmisorEmail,
    emisorIban,
    setEmisorIban,
    emisorIbanAlt,
    setEmisorIbanAlt,
    emisorSearch,
    setEmisorSearch,
    showEmisorDropdown,
    setShowEmisorDropdown,
    emisorFiltradas,
    selectEmisor,
    empresaId,
    setEmpresaId,
    empresaNombre,
    setEmpresaNombre,
    empresaCif,
    setEmpresaCif,
    empresaDireccion,
    setEmpresaDireccion,
    empresaCp,
    setEmpresaCp,
    empresaMunicipio,
    setEmpresaMunicipio,
    empresaProvincia,
    setEmpresaProvincia,
    empresaEmail,
    setEmpresaEmail,
    empresaIban,
    setEmpresaIban,
    empresaIbanAlt,
    setEmpresaIbanAlt,
    empresaSearch,
    setEmpresaSearch,
    showEmpresaDropdown,
    setShowEmpresaDropdown,
    empresasFiltradas,
    selectEmpresa,
    estado,
    saldoPendiente,
    totalCobrado,
    excesoPendiente,
    numeroFactura,
    serie,
    setSerie,
    fechaEmision,
    setFechaEmision,
    fechaVencimiento,
    fechaOperacion,
    setFechaOperacion,
    condicionesPago,
    formaPago,
    setFormaPago,
    observaciones,
    setObservaciones,
    localId,
    setLocalId,
    locales,
    esAbono,
    setEsAbono,
    numFacturaProveedor,
    setNumFacturaProveedor,
    fechaContabilizacionIso,
    contabilizadoPor,
    creadoEn,
    previewNumFactura,
    numeroProvisionalVenta,
    mostrarIdFactura,
    seriesFiltradas,
    vencimientoManual,
    plazoProveedorDias,
    vencimientoSegunProveedor,
    aplicarPlazoProveedor,
    onChangeFechaVencimiento,
    onSeleccionarCondicionesPago,
    estadoVencimientoIn,
    lineas,
    totales,
    updateLinea,
    addLinea,
    removeLinea,
    openProductModal,
    esEditable,
    esValidacionRevisionIn,
    puedeEmitir,
    puedeRegistrarPago,
    puedeVerConciliacion,
    puedeDuplicar,
    puedeRectificar,
    avisoAbono,
    guardarBorrador,
    emitirFactura,
    duplicarFactura,
    rectificarFactura,
    previsualizarPDF,
    descargarPDF,
    abrirModalEmail,
    quitarDeRemesa,
    quitandoRemesa,
    remesaActiva,
    pagos,
    abrirModalPago,
    showPagoModal,
    setShowPagoModal,
    pagoInitial,
    fechaReferenciaTarjetaPago,
    datosPagoModal,
    conciliandoEnPanel,
    setConciliandoEnPanel,
    savingPago,
    registrarPago,
    onPagoConciliadoDesdePanel,
    alertMsg,
    fetchFactura,
    showProductModal,
    setShowProductModal,
    productoSearch,
    setProductoSearch,
    loadingProductos,
    productosFiltrados,
    selectProducto,
    showEmailModal,
    setShowEmailModal,
    emailDestinatario,
    setEmailDestinatario,
    emailAsunto,
    setEmailAsunto,
    emailCuerpo,
    setEmailCuerpo,
    sendingEmail,
    enviarEmail,
    adjuntos,
    subiendoAdjunto,
    descargandoAdjId,
    subirAdjunto,
    sustituirAdjunto,
    eliminarAdjunto,
    descargarAdjunto,
    auditLog,
    titulo,
    hayCambios,
    volverAlListado,
  };
}

export type FacturaDetalleModel = ReturnType<typeof useFacturaDetalle>;
