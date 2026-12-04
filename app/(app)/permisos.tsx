import { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  TouchableOpacity,
  TextInput,
  Platform,
  Modal,
  Alert,
  KeyboardAvoidingView,
  Pressable,
  type GestureResponderEvent,
} from 'react-native';
import { useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { apiFetch } from '../utils/api';
import { SelectorDesplegable } from '../components/SelectorDesplegable';
import { MODULOS, PERMISOS_MENU_CONFIGURACION } from '../constants/modulos';
import { MIN_TOUCH } from '../constants/layout';
import { descripcionPermiso } from '../constants/permisosDescripciones';
import { useBreakpoint } from '../hooks/useBreakpoint';
import {
  colors,
  fontFamily,
  fontSizes,
  radius,
  statusColors,
  typography,
  SPACING,
} from '../constants/theme';

type RolCatalogo = {
  nombre: string;
  descripcion?: string;
  sistema?: boolean;
  orden?: number;
  permisosCount?: number;
};

/**
 * Familias de permisos: cada módulo incluye primero el permiso de acceso (menú)
 * y después las acciones granulares. Una fila = un código; marcar/desmarcar
 * sigue bloqueando o concediendo solo ese permiso al rol.
 */
const GRUPOS_PERMISOS: { titulo: string; codigos: string[] }[] = [
  {
    titulo: 'Configuración (engranaje)',
    codigos: [
      'permisos.ver',
      'permisos.crear',
      'permisos.editar',
      'permisos.borrar',
      'ajustes.ver',
      'ajustes.sincronizaciones.agora_productos',
      'ajustes.sincronizaciones.agora_usuarios',
      'ajustes.sincronizaciones.compras_proveedor',
      'ajustes.sincronizaciones.pedidos_proveedor',
      'ajustes.sincronizaciones.closeouts',
      'ajustes.sincronizaciones.almacenes',
      'ajustes.sincronizaciones.empleados',
      'ajustes.sincronizaciones.ventas_producto',
      'ajustes.sincronizaciones.ventas_hora',
    ],
  },
  {
    titulo: 'Base de datos',
    codigos: [
      'base_datos.ver',
      'usuarios.ver',
      'usuarios.crear',
      'usuarios.editar',
      'usuarios.borrar',
      'locales.ver',
      'locales.crear',
      'locales.editar',
      'locales.borrar',
      'empresas.ver',
      'empresas.crear',
      'empresas.editar',
      'empresas.importar',
      'departamentos.editar',
      'productos.ver',
      'productos.editar',
      'productos.sincronizar',
      'almacenes.ver',
      'almacenes.crear',
      'almacenes.editar',
      'almacenes.borrar',
      'almacenes.sincronizar',
      'usuarios_agora.ver',
      'usuarios_agora.sincronizar',
      'puntos_venta.ver',
      'puntos_venta.editar',
    ],
  },
  {
    titulo: 'Compras',
    codigos: [
      'compras.ver',
      'pedidos.ver',
      'pedidos.ver_completados',
      'pedidos.preparar',
      'pedidos.exportar_traspaso',
      'pedidos.crear',
      'pedidos.crear_entre_locales',
      'pedidos.editar',
      'pedidos.borrar',
      'pedidos.editar_enviado',
      'pedidos.borrar_enviado',
      'compras_proveedor.ver',
      'compras_proveedor.sincronizar',
      'compras.facturar',
      'mia.ver',
      'mia.configurar',
      'mia.sincronizar',
      'mia.calcular',
      'mia.aprobar',
      'mia.confirmar_agora',
      'albaranes.ver',
      'albaranes.subir',
      'albaranes.confirmar',
      'albaranes.configurar',
      'inventario.gestionar',
      'inventario.contar',
      'escandallos.ver',
      'escandallos.editar',
    ],
  },
  {
    titulo: 'Cajas',
    codigos: [
      'cajas.ver',
      'cierres.ver',
      'cierres.crear',
      'cierres.editar',
      'cierres.borrar',
      'cierres.sincronizar',
      'cierres.exportar',
      'formas_pago.editar',
      'comparativa.ver',
      'festivos.editar',
      'comparativa.crear',
      'comparativa.editar',
      'comparativa.borrar',
      'comparativa.importar',
      'comparativa.exportar',
      'objetivos.ver',
      'objetivos.compartir',
      'franjas.editar',
      'prevision.ver',
      'prevision.escenarios_globales',
      'excepciones.ver',
      'excepciones.exportar',
      'top.ver',
      'top.exportar',
    ],
  },
  { titulo: 'Cashflow', codigos: ['cashflow.ver', 'cashflow.registrar', 'cashflow.validar'] },
  {
    titulo: 'Asistentes IA',
    codigos: [
      'ia.informes',
      'ia.informe_objetivos',
      'ia.informe_compras',
      'ia.informe_ventas_hora',
      'ia.informe_dia_a_dia',
      'ia.informe_ventas_articulo',
      'ia.prompts_gestionar',
      'ia.ajustes',
    ],
  },
  {
    titulo: 'Actuaciones',
    codigos: [
      'actuaciones.ver',
      'actuaciones.programacion',
      'actuaciones.crear',
      'actuaciones.editar',
      'actuaciones.borrar',
      'actuaciones.firma',
      'actuaciones.facturacion',
    ],
  },
  {
    titulo: 'Rrpp',
    codigos: [
      'rrpp.ver',
      'entradas.ver',
      'entradas.crear',
      'entradas.enviar_whatsapp',
      'entradas.reintentar_agora',
      'entradas.configurar',
      'entradas.anular',
    ],
  },
  {
    titulo: 'Recursos Humanos',
    codigos: [
      'recursos_humanos.ver',
      'personal.ver',
      'rrhh.horas',
      'rrhh.bonus.ver',
      'rrhh.bonus.editar',
      'incentivos_producto.ver',
      'incentivos_producto.gestionar',
      'incentivos_producto.editar',
      'incentivos_producto.borrar',
      'incentivos_producto.exportar',
    ],
  },
  {
    titulo: 'Marketing',
    codigos: ['marketing.proponer', 'marketing.gestionar'],
  },
  { titulo: 'Mystery Guest', codigos: ['mystery_guest.ver'] },
  {
    titulo: 'Reservas',
    codigos: ['reservas.ver', 'activaciones.ver', 'activaciones.gestionar'],
  },
  {
    titulo: 'Acuerdos',
    codigos: [
      'acuerdos.ver',
      'acuerdos.crear',
      'acuerdos.editar',
      'acuerdos.borrar',
      'acuerdos.exportar',
      'mayorista.ver',
      'mayorista.crear',
      'mayorista.editar',
      'mayorista.confirmar',
      'mayorista.borrar',
      'mayorista.exportar',
    ],
  },
  {
    titulo: 'Facturación',
    codigos: [
      'facturacion.ver',
      'facturacion.crear',
      'facturacion.editar',
      'facturacion.emitir',
      'facturacion.anular',
      'facturacion.cobrar_pagar',
      'facturacion.series',
      'facturacion.exportar',
      'refacturacion.ver',
      'refacturacion.gestionar',
      'remesas.ver',
      'remesas.gestionar',
    ],
  },
  {
    titulo: 'Banca',
    codigos: ['banca.ver', 'banca.importar'],
  },
  {
    titulo: 'Planning del Día',
    codigos: [
      'planning_dia.ver',
      'planning_dia.objetivo_card',
      'planning_dia.actuaciones',
      'planning_dia.activaciones',
      'planning_dia.arqueo',
    ],
  },
  {
    titulo: 'Mantenimiento',
    codigos: [
      'mantenimiento.ver',
      'mantenimiento.crear',
      'mantenimiento.editar',
      'mantenimiento.borrar',
      'mantenimiento.facturar',
    ],
  },
  {
    titulo: 'Limpieza',
    codigos: [
      'limpieza.ver',
      'limpieza.completar',
      'limpieza.programar',
      'limpieza.catalogo',
      'limpieza.informes',
      'limpieza.borrar',
    ],
  },
  {
    titulo: 'Activos',
    codigos: [
      'activos.ver',
      'activos.crear',
      'activos.editar',
      'activos.borrar',
    ],
  },
  {
    titulo: 'Proyectos',
    codigos: [
      'proyectos.ver',
      'proyectos.crear',
      'proyectos.editar',
      'proyectos.borrar',
      'tareas.ver_todas',
      'tareas.editar_todas',
      'proyectos.presupuesto_ver',
      'proyectos.compras_aprobar',
      'proyectos.plantillas',
      'proyectos.cuadro_mando',
    ],
  },
  {
    titulo: 'Reuniones',
    codigos: [
      'reuniones.ver',
      'reuniones.gestionar',
      'reuniones.ver_direccion',
      'reuniones.borrar_audio',
    ],
  },
  { titulo: 'Legacy / obsoleto', codigos: ['rrss.ver'] },
];

/** Catálogo plano (sin duplicados); mismo orden que los grupos. */
const PERMISOS_CODIGOS: string[] = GRUPOS_PERMISOS.flatMap((g) => g.codigos);

const PERMISOS_LABELS: Record<string, string> = {
  'rrss.ver': 'Marketing · Ver módulo (obsoleto; usar marketing.proponer)',
  'usuarios.ver': 'Usuarios · Ver',
  'usuarios.crear': 'Usuarios · Crear',
  'usuarios.editar': 'Usuarios · Editar',
  'usuarios.borrar': 'Usuarios · Borrar',
  'locales.ver': 'Locales · Ver',
  'locales.crear': 'Locales · Crear',
  'locales.editar': 'Locales · Editar',
  'locales.borrar': 'Locales · Borrar',
  'empresas.ver': 'Empresas · Ver',
  'empresas.crear': 'Empresas · Crear',
  'empresas.editar': 'Empresas · Editar',
  'empresas.importar': 'Empresas · Importar',
  'productos.ver': 'Productos · Ver',
  'productos.editar': 'Productos · Editar',
  'productos.sincronizar': 'Productos · Sincronizar',
  'almacenes.ver': 'Almacenes · Ver',
  'almacenes.crear': 'Almacenes · Crear',
  'almacenes.editar': 'Almacenes · Editar',
  'almacenes.borrar': 'Almacenes · Borrar',
  'almacenes.sincronizar': 'Almacenes · Sincronizar',
  'usuarios_agora.ver': 'Usuarios Ágora · Ver',
  'usuarios_agora.sincronizar': 'Usuarios Ágora · Sincronizar',
  'puntos_venta.ver': 'Puntos de venta · Ver',
  'puntos_venta.editar': 'Puntos de venta · Editar',
  'permisos.ver': 'Permisos · Ver',
  'permisos.crear': 'Permisos · Crear',
  'permisos.editar': 'Permisos · Editar',
  'permisos.borrar': 'Permisos · Borrar',
  'cierres.ver': 'Cierres teóricos · Ver',
  'cierres.crear': 'Cierres teóricos · Crear',
  'cierres.editar': 'Cierres teóricos · Editar',
  'cierres.borrar': 'Cierres teóricos · Borrar',
  'cierres.sincronizar': 'Cierres teóricos · Sincronizar',
  'cierres.exportar': 'Cierres teóricos · Exportar',
  'formas_pago.editar': 'Formas de pago · Editar maestro',
  'comparativa.ver': 'Comparativa fechas · Ver',
  'festivos.editar': 'Festivos · Editar',
  'comparativa.crear': 'Comparativa fechas · Crear',
  'comparativa.editar': 'Comparativa fechas · Editar',
  'comparativa.borrar': 'Comparativa fechas · Borrar',
  'comparativa.importar': 'Comparativa fechas · Importar',
  'comparativa.exportar': 'Comparativa fechas · Exportar',
  'objetivos.ver': 'Objetivos · Ver',
  'objetivos.compartir': 'Objetivos · Compartir',
  'franjas.editar': 'Franjas horarias · Editar plantillas',
  'prevision.ver': 'Previsión por franjas · Ver y calcular',
  'prevision.escenarios_globales': 'Previsión por franjas · Escenarios compartidos',
  'excepciones.ver': 'Control excepciones · Ver',
  'excepciones.exportar': 'Control excepciones · Exportar',
  'top.ver': 'Top · Ver',
  'top.exportar': 'Top · Exportar',
  'mantenimiento.crear': 'Mantenimiento · Crear',
  'mantenimiento.editar': 'Mantenimiento · Editar',
  'mantenimiento.borrar': 'Mantenimiento · Borrar',
  'mantenimiento.facturar': 'Mantenimiento · Generar las facturas mensuales de reparaciones',
  'limpieza.ver': 'Limpieza · Ver',
  'limpieza.completar': 'Limpieza · Completar checklist (foto+firma)',
  'limpieza.programar': 'Limpieza · Programar (reglas y plantillas)',
  'limpieza.catalogo': 'Limpieza · Catálogo de objetos',
  'limpieza.informes': 'Limpieza · Informes e histórico',
  'limpieza.borrar': 'Limpieza · Borrar registros',
  'activos.ver': 'Activos · Ver inventario, ficha y escáner',
  'activos.crear': 'Activos · Dar de alta activos y catálogo',
  'activos.editar': 'Activos · Editar, trasladar, etiquetar y cambiar estado',
  'activos.borrar': 'Activos · Dar de baja (no se recicla el código)',
  'pedidos.ver': 'Pedidos · Ver',
  'pedidos.ver_completados': 'Pedidos · Ver completados',
  'pedidos.preparar': 'Pedidos · Preparar (almacén)',
  'pedidos.exportar_traspaso': 'Pedidos · Exportar traspasos a Agora',
  'pedidos.crear': 'Pedidos · Crear',
  'pedidos.crear_entre_locales': 'Pedidos · Enviar desde el almacén de otro local (genera factura entre sociedades)',
  'pedidos.editar': 'Pedidos · Editar',
  'pedidos.borrar': 'Pedidos · Borrar',
  'pedidos.editar_enviado': 'Pedidos · Editar (enviado)',
  'pedidos.borrar_enviado': 'Pedidos · Borrar (enviado)',
  'compras_proveedor.ver': 'Compras proveedor · Ver',
  'compras_proveedor.sincronizar': 'Compras proveedor · Sincronizar',
  'compras.facturar':
    'Compras · Generar las facturas mensuales de ventas internas y los abonos de rappel',
  'mia.ver': 'MIA · Ver config, sync, mapa, calendario, agrupaciones de familias e informes',
  'mia.configurar': 'MIA · Configurar productos, calendario y agrupaciones de familias',
  'mia.sincronizar': 'MIA · Sincronizar stocks desde Ágora',
  'mia.calcular': 'MIA · Calcular pedido recomendado (reservado)',
  'mia.aprobar': 'MIA · Aprobar y enviar a Ágora / PDF (reservado)',
  'mia.confirmar_agora': 'MIA · Enviar el pedido a Ágora ya confirmado',
  'albaranes.ver': 'Albaranes proveedor · Ver bandeja',
  'albaranes.subir': 'Albaranes proveedor · Subir y revisar',
  'albaranes.confirmar': 'Albaranes proveedor · Confirmar y crear en Ágora (también en lote)',
  'albaranes.configurar': 'Albaranes proveedor · Configurar módulo',
  'inventario.gestionar': 'Inventario · Plantillas, revisión y estados',
  'inventario.contar': 'Inventario · Contar stock real y botellas abiertas',
  'escandallos.ver': 'Escandallos · Ver recetas de plato',
  'escandallos.editar': 'Escandallos · Crear, editar y borrar recetas',
  'acuerdos.crear': 'Acuerdos · Crear',
  'acuerdos.editar': 'Acuerdos · Editar',
  'acuerdos.borrar': 'Acuerdos · Borrar',
  'acuerdos.exportar': 'Acuerdos · Exportar',
  'mayorista.ver': 'Mayorista · Ver operaciones',
  'mayorista.crear': 'Mayorista · Crear operaciones',
  'mayorista.editar': 'Mayorista · Editar borradores',
  'mayorista.confirmar': 'Mayorista · Confirmar operaciones',
  'mayorista.borrar': 'Mayorista · Borrar borradores',
  'mayorista.exportar': 'Mayorista · Exportar PDF',
  'facturacion.crear': 'Facturación · Crear',
  'facturacion.editar': 'Facturación · Editar',
  'facturacion.emitir': 'Facturación · Emitir',
  'facturacion.anular': 'Facturación · Anular',
  'facturacion.cobrar_pagar': 'Facturación · Cobrar/Pagar',
  'facturacion.series': 'Facturación · Series',
  'facturacion.exportar': 'Facturación · Exportar',
  'refacturacion.ver': 'Refacturación · Ver',
  'refacturacion.gestionar': 'Refacturación · Gestionar',
  'banca.importar': 'Banca · Importar extractos bancarios',
  'ajustes.ver': 'Ajustes (menú)',
  'ajustes.sincronizaciones.agora_productos': 'Ajustes · Sync Productos Agora',
  'ajustes.sincronizaciones.agora_usuarios': 'Ajustes · Sync Usuarios Agora',
  'ajustes.sincronizaciones.compras_proveedor': 'Ajustes · Sync Compras Proveedor',
  'ajustes.sincronizaciones.pedidos_proveedor': 'Ajustes · Sync Pedidos a proveedor',
  'ajustes.sincronizaciones.closeouts': 'Ajustes · Sync Cierres de caja',
  'ajustes.sincronizaciones.almacenes': 'Ajustes · Sync Almacenes',
  'ajustes.sincronizaciones.empleados': 'Ajustes · Sync Empleados',
  'ajustes.sincronizaciones.ventas_producto': 'Ajustes · Sync Ventas por producto',
  'ajustes.sincronizaciones.ventas_hora': 'Ajustes · Sync Ventas por hora (previsión)',
  'marketing.gestionar': 'Marketing · Gestionar',
  'activaciones.ver': 'Activaciones · Ver / marcar realizada',
  'incentivos_producto.ver': 'RRHH · Incentivos producto · Ver',
  'incentivos_producto.gestionar': 'RRHH · Incentivos producto · Crear, cerrar RRHH y archivar',
  'incentivos_producto.editar': 'RRHH · Incentivos producto · Editar',
  'incentivos_producto.borrar': 'RRHH · Incentivos producto · Borrar',
  'incentivos_producto.exportar': 'RRHH · Incentivos producto · Exportar',
  'remesas.ver': 'Remesas de pago · Ver',
  'remesas.gestionar': 'Remesas de pago · Gestionar',
  'activaciones.gestionar': 'Activaciones · Gestionar campañas y sesiones',
  'personal.ver': 'Personal · Ver empleados',
  'rrhh.horas': 'RRHH · Horas por facturación',
  'rrhh.bonus.ver': 'RRHH · Bonus · Ver',
  'rrhh.bonus.editar': 'RRHH · Bonus · Editar % y cerrar mes',
  'planning_dia.objetivo_card': 'Planning del Día · Card objetivo mensual',
  'planning_dia.actuaciones': 'Planning del Día · Actuaciones del día',
  'planning_dia.activaciones': 'Planning del Día · Activaciones del día',
  'planning_dia.arqueo': 'Planning del Día · Arqueo de caja',
  'actuaciones.programacion': 'Actuaciones · Programación y artistas',
  'actuaciones.crear': 'Actuaciones · Crear actuaciones / huecos',
  'actuaciones.editar': 'Actuaciones · Editar actuaciones',
  'actuaciones.borrar': 'Actuaciones · Borrar actuaciones',
  'actuaciones.firma': 'Actuaciones · Firmar actuación',
  'actuaciones.facturacion': 'Actuaciones · Asociar facturas de gasto',
  'rrpp.ver': 'RRPP · Ver módulo',
  'entradas.ver': 'Entradas · Ver tipos, listado y eventos',
  'entradas.crear': 'Entradas · Emitir entrada y sincronizar con Ágora',
  'entradas.enviar_whatsapp': 'Entradas · Generar enlace WhatsApp',
  'entradas.reintentar_agora': 'Entradas · Reintentar sincronización con Ágora',
  'entradas.configurar': 'Entradas · Config Ágora del local y tipos',
  'entradas.anular': 'Entradas · Anular entrada',
  'cashflow.registrar': 'Cashflow · Registrar y firmar movimientos',
  'cashflow.validar': 'Cashflow · Validar importes altos y anular',
  'ia.informes': 'Informes IA · Operar (ver, ejecutar y leer)',
  'ia.informe_objetivos': 'Informes IA · Fuente Objetivos (con importes)',
  'ia.informe_compras': 'Informes IA · Fuente Compras',
  'ia.informe_ventas_hora': 'Informes IA · Fuente Ventas por hora',
  'ia.informe_dia_a_dia': 'Informes IA · Fuente Día a día',
  'ia.informe_ventas_articulo': 'Informes IA · Fuente Ventas por artículo',
  'ia.prompts_gestionar': 'Informes IA · Gestionar plantillas de prompt',
  'ia.ajustes': 'Ajustes de IA · Modificar el modelo de cada uso',
  // `proyectos.ver` y `reuniones.ver` los reescribirá el bucle de MODULOS cuando
  // la Fase 1A añada las entradas del menú; hasta entonces, etiqueta propia.
  'proyectos.ver': 'Proyectos · Ver módulo (menú)',
  'reuniones.ver': 'Reuniones · Ver módulo (hub de Proyectos)',
  'departamentos.editar': 'Departamentos · Crear, editar y dar de baja el maestro',
  'proyectos.crear': 'Proyectos · Crear',
  'proyectos.editar': 'Proyectos · Editar y gestionar miembros',
  'proyectos.borrar': 'Proyectos · Borrar proyectos y sus tareas',
  'tareas.ver_todas': 'Proyectos · Ver todas las tareas (sin ser responsable ni miembro)',
  'tareas.editar_todas': 'Proyectos · Editar cualquier tarea',
  'proyectos.presupuesto_ver': 'Proyectos · Ver presupuesto, comprometido y real',
  'proyectos.compras_aprobar': 'Proyectos · Aprobar o rechazar líneas de compra',
  'proyectos.plantillas': 'Proyectos · Crear y editar plantillas',
  'proyectos.cuadro_mando': 'Proyectos · Cuadro de mando de dirección',
  'reuniones.gestionar': 'Reuniones · Convocar, editar el acta y validar propuestas',
  'reuniones.ver_direccion': 'Reuniones · Ver las de dirección',
  'reuniones.borrar_audio': 'Reuniones · Borrar el audio (conserva transcripción y acta)',
};

/** Permiso de acceso al módulo en menú lateral (fuente: MODULOS). */
for (const m of MODULOS) {
  if (m.permiso) {
    PERMISOS_LABELS[m.permiso] = `${m.label} · Ver módulo (menú)`;
  }
}
for (const cod of PERMISOS_MENU_CONFIGURACION) {
  if (cod === 'permisos.ver') PERMISOS_LABELS[cod] = 'Permisos · Ver pantalla (engranaje)';
  if (cod === 'ajustes.ver') PERMISOS_LABELS[cod] = 'Ajustes · Ver pantalla (engranaje)';
}

const TOTAL_PERMISOS = PERMISOS_CODIGOS.length;
const LABEL_COL_WIDTH = 240;
const ROLE_COL_WIDTH = 104;

type ItemPermiso = { rol: string; permiso: string };

function celKey(rol: string, permiso: string): string {
  return `${rol}\u0001${permiso}`;
}

/** Etiqueta corta para la fila: quita el prefijo de familia (lo da el grupo). */
function etiquetaFila(codigo: string): string {
  const label = PERMISOS_LABELS[codigo] ?? codigo;
  const partes = label.split('·');
  return partes.length > 1 ? partes.slice(1).join('·').trim() : label;
}

type AnclaAyuda = { codigo: string; x: number; y: number; w: number; h: number };

const AYUDA_ICON_BOX = 28;
const AYUDA_HIT_SLOP = Math.max(0, (MIN_TOUCH - AYUDA_ICON_BOX) / 2);
const AYUDA_PANEL_WIDTH = 320;
const AYUDA_MARGEN = 8;

/** Ojo junto al nombre del permiso: abre la explicación sin tocar las celdas del rol. */
function BotonAyudaPermiso({
  codigo,
  onAbrir,
}: {
  codigo: string;
  onAbrir: (ancla: AnclaAyuda) => void;
}) {
  const ref = useRef<View>(null);
  const abrir = (e: GestureResponderEvent) => {
    (e as unknown as { stopPropagation?: () => void }).stopPropagation?.();
    const node = ref.current;
    if (!node) {
      onAbrir({ codigo, x: 0, y: 0, w: 0, h: 0 });
      return;
    }
    node.measureInWindow((x, y, w, h) => onAbrir({ codigo, x, y, w, h }));
  };
  return (
    <Pressable
      ref={ref}
      onPress={abrir}
      hitSlop={AYUDA_HIT_SLOP}
      style={({ pressed }) => [styles.ayudaBtn, pressed && styles.ayudaBtnPressed]}
      accessibilityRole="button"
      accessibilityLabel="Ver qué permite este permiso"
    >
      <MaterialIcons name="visibility" size={18} color={colors.textMuted} />
    </Pressable>
  );
}

/** Panel flotante con la explicación; anclado al ojo en pantallas anchas, centrado en móvil vertical. */
function PanelAyudaPermiso({ ancla, onCerrar }: { ancla: AnclaAyuda | null; onCerrar: () => void }) {
  const { width, height, shouldStackPanels } = useBreakpoint();

  useEffect(() => {
    if (!ancla || Platform.OS !== 'web' || typeof window === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCerrar();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [ancla, onCerrar]);

  if (!ancla) return null;
  const etiqueta = PERMISOS_LABELS[ancla.codigo] ?? ancla.codigo;
  const centrado = shouldStackPanels || (ancla.w === 0 && ancla.h === 0);
  const panelWidth = Math.min(AYUDA_PANEL_WIDTH, width - AYUDA_MARGEN * 2);

  let posicion: { top: number; left: number } | null = null;
  if (!centrado) {
    const cabeDerecha = ancla.x + ancla.w + AYUDA_MARGEN + panelWidth <= width - AYUDA_MARGEN;
    const left = cabeDerecha
      ? ancla.x + ancla.w + AYUDA_MARGEN
      : Math.max(AYUDA_MARGEN, ancla.x - panelWidth - AYUDA_MARGEN);
    const top = Math.max(AYUDA_MARGEN, Math.min(ancla.y - AYUDA_MARGEN, height - 200));
    posicion = { top, left };
  }

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onCerrar}>
      <Pressable
        style={[styles.ayudaOverlay, centrado && styles.ayudaOverlayCentrado]}
        onPress={onCerrar}
        accessibilityLabel="Cerrar explicación"
      >
        <Pressable
          onPress={() => {}}
          style={[
            styles.ayudaPanel,
            { width: panelWidth },
            posicion ? { position: 'absolute', top: posicion.top, left: posicion.left } : null,
          ]}
        >
          <View style={styles.ayudaHeader}>
            <MaterialIcons name="visibility" size={18} color={colors.accent} />
            <Text style={styles.ayudaTitulo}>{etiqueta}</Text>
            <Pressable
              onPress={onCerrar}
              hitSlop={AYUDA_HIT_SLOP}
              style={styles.ayudaCerrar}
              accessibilityRole="button"
              accessibilityLabel="Cerrar"
            >
              <MaterialIcons name="close" size={18} color={colors.textMuted} />
            </Pressable>
          </View>
          <Text style={styles.ayudaCodigo}>{ancla.codigo}</Text>
          <Text style={styles.ayudaTexto}>{descripcionPermiso(ancla.codigo, etiqueta)}</Text>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

export default function PermisosScreen() {
  const router = useRouter();
  const [items, setItems] = useState<ItemPermiso[]>([]);
  const [rolesCatalogo, setRolesCatalogo] = useState<RolCatalogo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busqueda, setBusqueda] = useState('');
  const [colapsados, setColapsados] = useState<Set<string>>(new Set());
  const [savingCells, setSavingCells] = useState<Set<string>>(new Set());
  const [modalNuevoRol, setModalNuevoRol] = useState(false);
  const [nombreNuevoRol, setNombreNuevoRol] = useState('');
  const [descNuevoRol, setDescNuevoRol] = useState('');
  const [clonarDeRol, setClonarDeRol] = useState('');
  const [guardandoRol, setGuardandoRol] = useState(false);
  const [errorModalRol, setErrorModalRol] = useState<string | null>(null);
  const [ayudaPermiso, setAyudaPermiso] = useState<AnclaAyuda | null>(null);
  const cerrarAyudaPermiso = useCallback(() => setAyudaPermiso(null), []);

  const rolesNombres = useMemo(
    () => rolesCatalogo.map((r) => r.nombre),
    [rolesCatalogo]
  );

  const refetch = useCallback(() => {
    setError(null);
    setLoading(true);
    Promise.all([
      apiFetch('/api/permisos/todos').then((res) => res.json()),
      apiFetch('/api/roles').then((res) => res.json()),
    ])
      .then(([permData, rolesData]) => {
        if (permData.error) setError(permData.error);
        else setItems(permData.items || []);
        if (rolesData.error && !permData.error) setError(rolesData.error);
        else setRolesCatalogo(rolesData.roles || []);
      })
      .catch((e) => setError(e?.message || 'Error de conexión'))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    refetch();
  }, [refetch]);

  const asignados = useMemo(
    () => new Set(items.map((i) => celKey(i.rol, i.permiso))),
    [items]
  );

  const conteoPorRol = useMemo(() => {
    const map: Record<string, number> = {};
    for (const rol of rolesNombres) {
      map[rol] = PERMISOS_CODIGOS.reduce(
        (acc, codigo) => acc + (asignados.has(celKey(rol, codigo)) ? 1 : 0),
        0
      );
    }
    return map;
  }, [asignados, rolesNombres]);

  const abrirModalNuevoRol = useCallback(() => {
    setNombreNuevoRol('');
    setDescNuevoRol('');
    setClonarDeRol('');
    setErrorModalRol(null);
    setModalNuevoRol(true);
  }, []);

  const cerrarModalNuevoRol = useCallback(() => {
    setModalNuevoRol(false);
    setErrorModalRol(null);
  }, []);

  const crearRol = useCallback(async () => {
    const nombre = nombreNuevoRol.trim();
    if (!nombre) {
      setErrorModalRol('El nombre del rol es obligatorio');
      return;
    }
    setGuardandoRol(true);
    setErrorModalRol(null);
    try {
      const res = await apiFetch('/api/roles', {
        method: 'POST',
        body: JSON.stringify({
          nombre,
          descripcion: descNuevoRol.trim(),
          clonarDe: clonarDeRol || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorModalRol(data.error || 'No se pudo crear el rol');
        return;
      }
      cerrarModalNuevoRol();
      refetch();
    } catch (e) {
      setErrorModalRol(e instanceof Error ? e.message : 'Error de conexión');
    } finally {
      setGuardandoRol(false);
    }
  }, [nombreNuevoRol, descNuevoRol, clonarDeRol, cerrarModalNuevoRol, refetch]);

  const confirmarEliminarRol = useCallback(
    (rol: RolCatalogo) => {
      if (rol.sistema) return;
      const ejecutar = async () => {
        setLoading(true);
        try {
          const res = await apiFetch(`/api/roles/${encodeURIComponent(rol.nombre)}`, {
            method: 'DELETE',
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            setError(data.error || 'No se pudo eliminar el rol');
            return;
          }
          setError(null);
          refetch();
        } catch (e) {
          setError(e instanceof Error ? e.message : 'Error de conexión');
        } finally {
          setLoading(false);
        }
      };

      if (Platform.OS === 'web') {
        if (window.confirm(`¿Eliminar el rol «${rol.nombre}»? Solo es posible si ningún usuario lo tiene asignado.`)) {
          ejecutar();
        }
        return;
      }
      Alert.alert(
        'Eliminar rol',
        `¿Eliminar «${rol.nombre}»? Solo es posible si ningún usuario lo tiene asignado.`,
        [
          { text: 'Cancelar', style: 'cancel' },
          { text: 'Eliminar', style: 'destructive', onPress: ejecutar },
        ]
      );
    },
    [refetch]
  );

  const opcionesClonarRol = useMemo(
    () =>
      rolesCatalogo.map((r) => ({
        id: r.nombre,
        titulo: r.nombre,
        subtitulo: r.descripcion || undefined,
        icono: 'badge' as const,
      })),
    [rolesCatalogo]
  );

  const q = busqueda.trim().toLowerCase();
  const grupos = useMemo(() => {
    return GRUPOS_PERMISOS.map((g) => {
      const codigos = q
        ? g.codigos.filter(
            (c) =>
              c.toLowerCase().includes(q) ||
              (PERMISOS_LABELS[c] ?? '').toLowerCase().includes(q) ||
              g.titulo.toLowerCase().includes(q)
          )
        : g.codigos;
      return { ...g, codigos };
    }).filter((g) => g.codigos.length > 0);
  }, [q]);

  const toggleGrupoColapsado = useCallback((titulo: string) => {
    setColapsados((prev) => {
      const next = new Set(prev);
      if (next.has(titulo)) next.delete(titulo);
      else next.add(titulo);
      return next;
    });
  }, []);

  const setCeldasGuardando = useCallback((keys: string[], on: boolean) => {
    setSavingCells((prev) => {
      const next = new Set(prev);
      for (const k of keys) {
        if (on) next.add(k);
        else next.delete(k);
      }
      return next;
    });
  }, []);

  /** Alterna un único permiso para un rol (optimista, revierte si falla). */
  const toggleCelda = useCallback(
    async (rol: string, permiso: string) => {
      const k = celKey(rol, permiso);
      if (savingCells.has(k)) return;
      const tiene = asignados.has(k);
      setItems((prev) =>
        tiene
          ? prev.filter((i) => !(i.rol === rol && i.permiso === permiso))
          : [...prev, { rol, permiso }]
      );
      setCeldasGuardando([k], true);
      try {
        const res = await apiFetch('/api/permisos', {
          method: tiene ? 'DELETE' : 'POST',
          body: JSON.stringify({ rol, permiso }),
        });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          throw new Error(data.error || 'Error al guardar el permiso');
        }
        setError(null);
      } catch (e) {
        setItems((prev) =>
          tiene
            ? [...prev, { rol, permiso }]
            : prev.filter((i) => !(i.rol === rol && i.permiso === permiso))
        );
        setError(e instanceof Error ? e.message : 'Error de conexión');
      } finally {
        setCeldasGuardando([k], false);
      }
    },
    [asignados, savingCells, setCeldasGuardando]
  );

  /** Marca o quita TODA una familia para un rol (si está completa, la vacía). */
  const toggleGrupoRol = useCallback(
    async (codigos: string[], rol: string) => {
      const todos = codigos.every((c) => asignados.has(celKey(rol, c)));
      const objetivoActivo = !todos;
      const cambios = codigos.filter(
        (c) => asignados.has(celKey(rol, c)) !== objetivoActivo
      );
      if (cambios.length === 0) return;
      const keys = cambios.map((c) => celKey(rol, c));
      setItems((prev) => {
        if (objetivoActivo) {
          const faltan = cambios.map((permiso) => ({ rol, permiso }));
          return [...prev, ...faltan];
        }
        const aQuitar = new Set(cambios);
        return prev.filter((i) => !(i.rol === rol && aQuitar.has(i.permiso)));
      });
      setCeldasGuardando(keys, true);
      try {
        const resultados = await Promise.allSettled(
          cambios.map((permiso) =>
            apiFetch('/api/permisos', {
              method: objetivoActivo ? 'POST' : 'DELETE',
              body: JSON.stringify({ rol, permiso }),
            }).then((res) => {
              if (!res.ok) throw new Error('fallo');
            })
          )
        );
        const algunFallo = resultados.some((r) => r.status === 'rejected');
        if (algunFallo) {
          setError('Algunos permisos no se pudieron guardar. Se han recargado los datos.');
          refetch();
        } else {
          setError(null);
        }
      } catch {
        setError('Error al guardar la familia. Se han recargado los datos.');
        refetch();
      } finally {
        setCeldasGuardando(keys, false);
      }
    },
    [asignados, refetch, setCeldasGuardando]
  );

  if (loading && items.length === 0) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={colors.accent} />
        <Text style={styles.loadingText}>Cargando permisos…</Text>
      </View>
    );
  }

  if (error && items.length === 0) {
    return (
      <View style={styles.container}>
        <View style={styles.headerRow}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
            <MaterialIcons name="arrow-back" size={22} color={colors.textPrimary} />
          </TouchableOpacity>
          <Text style={styles.title}>Permisos</Text>
        </View>
        <View style={styles.center}>
          <MaterialIcons name="error-outline" size={48} color={colors.danger} />
          <Text style={styles.errorText}>{error}</Text>
          <TouchableOpacity style={styles.retryBtn} onPress={refetch}>
            <Text style={styles.retryBtnText}>Reintentar</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  const todoColapsado = grupos.every((g) => colapsados.has(g.titulo));

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <MaterialIcons name="arrow-back" size={22} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.title}>Permisos</Text>
        <View style={styles.headerSpacer} />
        <TouchableOpacity
          style={styles.headerActionBtn}
          onPress={() => {
            if (todoColapsado) setColapsados(new Set());
            else setColapsados(new Set(GRUPOS_PERMISOS.map((g) => g.titulo)));
          }}
          accessibilityLabel={todoColapsado ? 'Expandir todo' : 'Colapsar todo'}
        >
          <MaterialIcons
            name={todoColapsado ? 'unfold-more' : 'unfold-less'}
            size={20}
            color={colors.accent}
          />
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.headerActionBtnPrimary}
          onPress={abrirModalNuevoRol}
          accessibilityLabel="Nuevo rol"
        >
          <MaterialIcons name="person-add" size={18} color={colors.surface} />
          <Text style={styles.headerActionBtnPrimaryText}>Nuevo rol</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.headerActionBtn}
          onPress={refetch}
          disabled={loading}
          accessibilityLabel="Actualizar"
        >
          <MaterialIcons name="refresh" size={20} color={loading ? colors.textMuted : colors.accent} />
        </TouchableOpacity>
      </View>

      <View style={styles.searchWrap}>
        <MaterialIcons name="search" size={18} color={colors.textMuted} style={styles.searchIcon} />
        <TextInput
          style={styles.searchInput}
          value={busqueda}
          onChangeText={setBusqueda}
          placeholder="Buscar permiso o familia…"
          placeholderTextColor={colors.textMuted}
        />
        {busqueda.length > 0 && (
          <TouchableOpacity onPress={() => setBusqueda('')} hitSlop={8}>
            <MaterialIcons name="close" size={16} color={colors.textMuted} />
          </TouchableOpacity>
        )}
      </View>

      {error ? (
        <View style={styles.errorBar}>
          <MaterialIcons name="error-outline" size={16} color={colors.danger} />
          <Text style={styles.errorBarText}>{error}</Text>
        </View>
      ) : null}

      <ScrollView horizontal style={styles.scroll} contentContainerStyle={styles.scrollContent}>
        <View style={{ minWidth: LABEL_COL_WIDTH + ROLE_COL_WIDTH * Math.max(rolesNombres.length, 1) }}>
          {/* Cabecera: roles + contador por rol */}
          <View style={styles.matrixHeader}>
            <View style={[styles.labelCell, styles.labelHeaderCell]}>
              <Text style={styles.labelHeaderText}>Permiso</Text>
            </View>
            {rolesNombres.length === 0 ? (
              <View style={styles.roleHeadCell}>
                <Text style={styles.roleHeadText}>Sin roles</Text>
              </View>
            ) : (
              rolesCatalogo.map((rol) => (
                <View key={rol.nombre} style={styles.roleHeadCell}>
                  <Text style={styles.roleHeadText} numberOfLines={2}>{rol.nombre}</Text>
                  <Text style={styles.roleHeadCount}>
                    {conteoPorRol[rol.nombre] ?? 0}/{TOTAL_PERMISOS}
                  </Text>
                  {!rol.sistema ? (
                    <TouchableOpacity
                      style={styles.roleDeleteBtn}
                      onPress={() => confirmarEliminarRol(rol)}
                      accessibilityLabel={`Eliminar rol ${rol.nombre}`}
                      hitSlop={6}
                    >
                      <MaterialIcons name="delete-outline" size={14} color="#fca5a5" />
                    </TouchableOpacity>
                  ) : null}
                </View>
              ))
            )}
          </View>

          <ScrollView style={styles.matrixBody} nestedScrollEnabled>
            {grupos.length === 0 ? (
              <View style={styles.emptyWrap}>
                <MaterialIcons name="search-off" size={40} color={colors.borderStrong} />
                <Text style={styles.emptyText}>Sin permisos que coincidan con «{busqueda}».</Text>
              </View>
            ) : (
              grupos.map((g) => {
                const colapsado = !q && colapsados.has(g.titulo);
                return (
                  <View key={g.titulo}>
                    <TouchableOpacity
                      style={styles.groupHeaderRow}
                      onPress={() => toggleGrupoColapsado(g.titulo)}
                      activeOpacity={0.7}
                    >
                      <View style={styles.groupHeaderLabel}>
                        <MaterialIcons
                          name={colapsado ? 'chevron-right' : 'expand-more'}
                          size={20}
                          color={colors.textPrimary}
                        />
                        <Text style={styles.groupHeaderText}>{g.titulo}</Text>
                        <Text style={styles.groupHeaderCount}>{g.codigos.length}</Text>
                      </View>
                      {rolesNombres.map((rol) => {
                        const total = g.codigos.length;
                        const activos = g.codigos.reduce(
                          (acc, c) => acc + (asignados.has(celKey(rol, c)) ? 1 : 0),
                          0
                        );
                        const estado = activos === 0 ? 'none' : activos === total ? 'all' : 'some';
                        return (
                          <TouchableOpacity
                            key={rol}
                            style={styles.groupRoleCell}
                            onPress={() => toggleGrupoRol(g.codigos, rol)}
                            accessibilityLabel={`${estado === 'all' ? 'Quitar' : 'Marcar'} todo ${g.titulo} para ${rol}`}
                          >
                            <MaterialIcons
                              name={
                                estado === 'all'
                                  ? 'check-box'
                                  : estado === 'some'
                                    ? 'indeterminate-check-box'
                                    : 'check-box-outline-blank'
                              }
                              size={18}
                              color={estado === 'none' ? colors.borderStrong : colors.accent}
                            />
                          </TouchableOpacity>
                        );
                      })}
                    </TouchableOpacity>

                    {!colapsado &&
                      g.codigos.map((codigo, idx) => (
                        <View
                          key={codigo}
                          style={[styles.matrixRow, idx % 2 === 1 && styles.matrixRowAlt]}
                        >
                          <View style={[styles.labelCell, styles.labelCellRow]}>
                            <View style={styles.labelTexts}>
                              <Text style={styles.labelText} numberOfLines={1}>
                                {etiquetaFila(codigo)}
                              </Text>
                              <Text style={styles.labelCode} numberOfLines={1}>
                                {codigo}
                              </Text>
                            </View>
                            <BotonAyudaPermiso codigo={codigo} onAbrir={setAyudaPermiso} />
                          </View>
                          {rolesNombres.map((rol) => {
                            const k = celKey(rol, codigo);
                            const activo = asignados.has(k);
                            const saving = savingCells.has(k);
                            return (
                              <TouchableOpacity
                                key={rol}
                                style={[styles.matrixCell, activo && styles.matrixCellOn]}
                                onPress={() => toggleCelda(rol, codigo)}
                                disabled={saving}
                                activeOpacity={0.6}
                                accessibilityLabel={`${activo ? 'Quitar' : 'Dar'} ${codigo} a ${rol}`}
                              >
                                {saving ? (
                                  <ActivityIndicator size="small" color={colors.accent} />
                                ) : activo ? (
                                  <MaterialIcons name="check" size={18} color={colors.success} />
                                ) : (
                                  <Text style={styles.matrixDash}>—</Text>
                                )}
                              </TouchableOpacity>
                            );
                          })}
                        </View>
                      ))}
                  </View>
                );
              })
            )}
          </ScrollView>
        </View>
      </ScrollView>

      <Modal visible={modalNuevoRol} transparent animationType="fade" onRequestClose={cerrarModalNuevoRol}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalOverlay}
        >
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Nuevo rol</Text>
            <Text style={styles.modalHint}>
              Crea un rol vacío o copia los permisos de uno existente.
            </Text>
            <Text style={styles.modalLabel}>Nombre</Text>
            <TextInput
              style={styles.modalInput}
              value={nombreNuevoRol}
              onChangeText={setNombreNuevoRol}
              placeholder="Ej. Contabilidad"
              placeholderTextColor={colors.textMuted}
              autoCapitalize="words"
            />
            <Text style={styles.modalLabel}>Descripción (opcional)</Text>
            <TextInput
              style={styles.modalInput}
              value={descNuevoRol}
              onChangeText={setDescNuevoRol}
              placeholder="Uso del rol"
              placeholderTextColor={colors.textMuted}
            />
            <SelectorDesplegable
              label="Copiar permisos de"
              placeholder="Ninguno (rol vacío)"
              icono="content-copy"
              opciones={opcionesClonarRol}
              valorId={clonarDeRol || null}
              onSeleccionar={(id) => setClonarDeRol(id)}
              tituloLista="Rol origen"
              buscador
            />
            {errorModalRol ? (
              <Text style={styles.modalError}>{errorModalRol}</Text>
            ) : null}
            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.modalBtnSec} onPress={cerrarModalNuevoRol} disabled={guardandoRol}>
                <Text style={styles.modalBtnSecText}>Cancelar</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalBtnPri, guardandoRol && styles.modalBtnDisabled]}
                onPress={crearRol}
                disabled={guardandoRol}
              >
                {guardandoRol ? (
                  <ActivityIndicator size="small" color={colors.surface} />
                ) : (
                  <Text style={styles.modalBtnPriText}>Crear rol</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <PanelAyudaPermiso ancla={ayudaPermiso} onCerrar={cerrarAyudaPermiso} />
    </View>
  );
}

/** Entre radius.sm (6) y radius.md (10). */
const RADIO_MEDIO = 8;

const styles = StyleSheet.create({
  container: { flex: 1, padding: 10 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 10 },
  loadingText: { fontFamily: fontFamily.regular, fontSize: fontSizes[12], color: colors.textMuted },
  errorText: { fontFamily: fontFamily.regular, fontSize: fontSizes[12], color: colors.danger, textAlign: 'center' },
  retryBtn: { paddingVertical: SPACING.sm, paddingHorizontal: SPACING.lg, backgroundColor: statusColors.danger.bg, borderRadius: RADIO_MEDIO },
  retryBtnText: { fontSize: fontSizes[12], color: colors.danger, fontFamily: fontFamily.semibold, fontWeight: typography.boton.fontWeight },
  headerRow: { flexDirection: 'row', alignItems: 'center', marginBottom: SPACING.sm, gap: SPACING.sm },
  backBtn: { padding: SPACING.xs },
  title: { fontSize: fontSizes[18], fontFamily: fontFamily.bold, fontWeight: typography.titulo.fontWeight, color: colors.textPrimary },
  headerSpacer: { flex: 1 },
  headerActionBtn: {
    padding: 6,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    backgroundColor: colors.bg,
  },
  headerActionBtnPrimary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: radius.md,
    backgroundColor: colors.accent,
  },
  headerActionBtnPrimaryText: { fontSize: fontSizes[12], fontFamily: fontFamily.semibold, fontWeight: typography.boton.fontWeight, color: colors.surface },
  roleDeleteBtn: { marginTop: SPACING.xs, padding: 2 },
  /** Más oscuro que colors.overlay. */
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: SPACING.lg,
  },
  modalCard: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: SPACING.lg,
    gap: SPACING.sm,
    ...(Platform.OS === 'web' ? { boxShadow: '0 8px 32px rgba(0,0,0,0.12)' } : {}),
  },
  modalTitle: { fontSize: fontSizes[18], fontFamily: fontFamily.bold, fontWeight: typography.titulo.fontWeight, color: colors.textPrimary },
  modalHint: { fontFamily: fontFamily.regular, fontSize: fontSizes[12], color: colors.textMuted, marginBottom: SPACING.xs },
  modalLabel: { fontSize: fontSizes[12], fontFamily: fontFamily.semibold, fontWeight: typography.boton.fontWeight, color: colors.textPrimary, marginTop: SPACING.xs },
  modalInput: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: RADIO_MEDIO,
    paddingHorizontal: 10,
    paddingVertical: Platform.OS === 'web' ? 8 : 10,
    fontFamily: fontFamily.regular, fontSize: fontSizes[14],
    color: colors.textPrimary,
    backgroundColor: colors.bg,
  },
  modalError: { fontFamily: fontFamily.regular, fontSize: fontSizes[12], color: colors.danger, marginTop: SPACING.xs },
  modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: SPACING.sm, marginTop: SPACING.md },
  modalBtnSec: {
    paddingVertical: SPACING.sm,
    paddingHorizontal: 14,
    borderRadius: RADIO_MEDIO,
    borderWidth: 1,
    borderColor: colors.border,
  },
  modalBtnSecText: { fontSize: fontSizes[13], color: colors.textPrimary, fontFamily: fontFamily.semibold, fontWeight: typography.boton.fontWeight },
  modalBtnPri: {
    paddingVertical: SPACING.sm,
    paddingHorizontal: 14,
    borderRadius: RADIO_MEDIO,
    backgroundColor: colors.accent,
    minWidth: 100,
    alignItems: 'center',
  },
  modalBtnPriText: { fontSize: fontSizes[13], color: colors.surface, fontFamily: fontFamily.semibold, fontWeight: typography.boton.fontWeight },
  modalBtnDisabled: { opacity: 0.7 },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 36,
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: RADIO_MEDIO,
    paddingHorizontal: 10,
    marginBottom: SPACING.sm,
    gap: 6,
  },
  searchIcon: { marginRight: 2 },
  searchInput: { flex: 1, fontFamily: fontFamily.regular, fontSize: fontSizes[13], color: colors.textPrimary, paddingVertical: 0 },
  errorBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: radius.sm,
    backgroundColor: statusColors.danger.bg,
    borderWidth: 1,
    borderColor: '#fecaca',
    marginBottom: SPACING.sm,
  },
  errorBarText: { flex: 1, fontFamily: fontFamily.regular, fontSize: fontSizes[12], color: colors.danger },
  scroll: { flex: 1 },
  scrollContent: { paddingBottom: 20 },
  /** Cromo oscuro de la matriz; no es colors.textStrong. */
  matrixHeader: {
    flexDirection: 'row',
    backgroundColor: '#1e293b',
    borderTopLeftRadius: RADIO_MEDIO,
    borderTopRightRadius: RADIO_MEDIO,
    overflow: 'hidden',
  },
  labelCell: {
    width: LABEL_COL_WIDTH,
    paddingVertical: 6,
    paddingHorizontal: 10,
    justifyContent: 'center',
    borderRightWidth: 1,
    borderRightColor: colors.border,
  },
  labelHeaderCell: { borderRightColor: colors.textPrimary },
  labelHeaderText: { fontSize: fontSizes[12], fontFamily: fontFamily.bold, fontWeight: typography.titulo.fontWeight, color: colors.bg },
  roleHeadCell: {
    width: ROLE_COL_WIDTH,
    paddingVertical: 6,
    paddingHorizontal: SPACING.xs,
    alignItems: 'center',
    justifyContent: 'center',
    borderRightWidth: 1,
    borderRightColor: colors.textPrimary,
  },
  roleHeadText: { fontSize: typography.etiqueta.fontSize, fontFamily: fontFamily.bold, fontWeight: typography.titulo.fontWeight, color: colors.bg, textAlign: 'center' },
  roleHeadCount: { fontFamily: fontFamily.regular, fontSize: fontSizes.badge, color: '#94a3b8', marginTop: 2 }, // Sobre el cromo oscuro; textMuted queda demasiado oscuro.
  matrixBody: { flex: 1 },
  groupHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.border,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderStrong,
  },
  groupHeaderLabel: {
    width: LABEL_COL_WIDTH,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    paddingVertical: 7,
    paddingHorizontal: 6,
  },
  groupHeaderText: { fontSize: fontSizes[12], fontFamily: fontFamily.bold, fontWeight: typography.titulo.fontWeight, color: colors.textPrimary, flex: 1 },
  groupHeaderCount: {
    fontSize: fontSizes.badge,
    fontFamily: fontFamily.bold, fontWeight: typography.titulo.fontWeight,
    color: colors.textMuted,
    backgroundColor: colors.bg,
    borderRadius: RADIO_MEDIO,
    paddingHorizontal: 6,
    paddingVertical: 1,
    overflow: 'hidden',
  },
  groupRoleCell: {
    width: ROLE_COL_WIDTH,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 7,
    borderLeftWidth: 1,
    borderLeftColor: colors.borderStrong,
  },
  matrixRow: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.navActive,
  },
  matrixRowAlt: { backgroundColor: '#fafbfc' },
  labelCellRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-start', gap: SPACING.xs },
  labelTexts: { flex: 1, minWidth: 0 },
  ayudaBtn: {
    width: AYUDA_ICON_BOX,
    height: AYUDA_ICON_BOX,
    borderRadius: AYUDA_ICON_BOX / 2,
    alignItems: 'center',
    justifyContent: 'center',
    ...(Platform.OS === 'web' ? ({ cursor: 'pointer' } as object) : {}),
  },
  ayudaBtnPressed: { backgroundColor: colors.border },
  /** Más claro que colors.overlay. */
  ayudaOverlay: { flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.08)' },
  /** Más oscuro que colors.overlay. */
  ayudaOverlayCentrado: {
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: SPACING.lg,
  },
  ayudaPanel: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    gap: 6,
    zIndex: 10,
    elevation: 12,
    ...(Platform.OS === 'web' ? ({ boxShadow: '0 8px 24px rgba(0,0,0,0.12)' } as object) : {}),
  },
  ayudaHeader: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  ayudaTitulo: { flex: 1, fontSize: fontSizes[14], fontFamily: fontFamily.bold, fontWeight: typography.titulo.fontWeight, color: colors.textPrimary },
  ayudaCerrar: { width: AYUDA_ICON_BOX, height: AYUDA_ICON_BOX, alignItems: 'center', justifyContent: 'center' },
  ayudaCodigo: { fontFamily: fontFamily.regular, fontSize: fontSizes[12], color: colors.textMuted },
  ayudaTexto: { fontFamily: fontFamily.regular, fontSize: fontSizes[14], lineHeight: 20, color: colors.textPrimary },
  labelText: { fontSize: fontSizes[12], color: colors.textPrimary, fontFamily: fontFamily.medium, fontWeight: typography.nav.fontWeight },
  labelCode: { fontFamily: fontFamily.regular, fontSize: fontSizes.badge, color: colors.textMuted, marginTop: 1 },
  matrixCell: {
    width: ROLE_COL_WIDTH,
    minHeight: 38,
    alignItems: 'center',
    justifyContent: 'center',
    borderLeftWidth: 1,
    borderLeftColor: colors.navActive,
  },
  matrixCellOn: { backgroundColor: '#f0fdf4' },
  matrixDash: { fontFamily: fontFamily.regular, fontSize: fontSizes[13], color: colors.borderStrong },
  emptyWrap: { alignItems: 'center', justifyContent: 'center', paddingVertical: 50, gap: 10 },
  emptyText: { fontFamily: fontFamily.regular, fontSize: fontSizes[13], color: colors.textMuted, textAlign: 'center' },
});
