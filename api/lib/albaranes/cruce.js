/**
 * Propone, para cada línea leída, la línea del pedido más parecida y el
 * formato de Ágora que corresponde a la unidad del proveedor.
 *
 * La puntuación junta nombre, precio y cantidad en unidad base. El precio,
 * si cuadra a ±2 %, pesa más que el nombre. El nombre se mira en las dos
 * direcciones y se queda el mejor. La cantidad pesa menos: puede llegar
 * corta o partida. El reparto mira todas las parejas a la vez.
 *
 * La propuesta no confirma la línea: no marca equivalencia ni revisión.
 * Si el artículo tiene formatos y ninguno es la unidad del proveedor, la
 * línea queda marcada y la revisión la bloquea. Sin formatos en el maestro
 * se compara contra la unidad del pedido, con ratio 1.
 */

import { codigoProveedor, normalizarDescripcion } from './keys.js';
import { tokensDescripcion } from './vinculo.js';

const PESO_PRECIO = 0.5;
const PESO_NOMBRE = 0.35;
const PESO_CANTIDAD = 0.15;
const TOL_PRECIO = 0.02;
const EPS = 0.001;

const ALIAS_UNIDAD = {
  UD: ['UD', 'UDS', 'UNIDAD', 'UNIDADES'],
  UDS: ['UD', 'UDS', 'UNIDAD', 'UNIDADES'],
  UNIDAD: ['UD', 'UDS', 'UNIDAD', 'UNIDADES'],
  UNIDADES: ['UD', 'UDS', 'UNIDAD', 'UNIDADES'],
  KG: ['KG', 'KILO', 'KILOS', 'KILOGRAMO', 'KILOGRAMOS'],
  KILO: ['KG', 'KILO', 'KILOS', 'KILOGRAMO', 'KILOGRAMOS'],
  KILOS: ['KG', 'KILO', 'KILOS', 'KILOGRAMO', 'KILOGRAMOS'],
};

function claveUnidad(valor) {
  return normalizarDescripcion(valor).replace(/ /g, '');
}

function formatosConRatio(producto) {
  const lista = Array.isArray(producto?.Formatos) ? producto.Formatos : (Array.isArray(producto?.formatos) ? producto.formatos : []);
  const out = [];
  for (const f of lista) {
    const id = String(f?.id ?? f?.Id ?? '').trim();
    const ratio = Number(f?.ratio ?? f?.Ratio);
    if (!id || !Number.isFinite(ratio) || ratio <= 0) continue;
    const nombre = String(f?.nombre ?? f?.Name ?? f?.name ?? '').trim() || id;
    out.push({ id, nombre, ratio });
  }
  return out;
}

/** Formato de Ágora cuyo nombre corresponde a la unidad impresa. `null` si no está. */
export function formatoDeUnidad(producto, unidad) {
  const u = claveUnidad(unidad);
  if (!u) return null;
  const acepta = new Set(ALIAS_UNIDAD[u] || [u]);
  return formatosConRatio(producto).find((f) => acepta.has(claveUnidad(f.nombre))) || null;
}

function formatoPorId(producto, id) {
  const buscado = String(id ?? '').trim();
  if (!buscado) return null;
  return formatosConRatio(producto).find((f) => f.id === buscado) || null;
}

/** Fracción de los tokens de `origen` que aparecen en `destino`. */
function fraccion(origen, destino) {
  if (!origen.size) return 0;
  let n = 0;
  for (const t of origen) if (destino.has(t)) n += 1;
  return n / origen.size;
}

/** Mejor de las dos direcciones. 0 si no hay palabras que comparar. */
function puntuacionNombre(leida, nombrePedido) {
  const albaran = tokensDescripcion(leida);
  const pedido = tokensDescripcion(nombrePedido);
  if (!albaran.size && !pedido.size) return 0;
  return Math.max(fraccion(albaran, pedido), fraccion(pedido, albaran));
}

function pendiente(p) {
  return Math.max(0, (Number(p.orderedQuantity) || 0) - (Number(p.deliveredQuantity) || 0));
}

/**
 * Ratios para comparar en unidad base. Sin formatos en el maestro, la unidad
 * del pedido se usa tal cual (ratio 1). Con formatos, si la unidad impresa
 * no está, no hay conversión.
 */
function ratiosDe(linea, pedido, producto) {
  const catalogo = formatosConRatio(producto);
  const pedFmt = formatoPorId(producto, pedido.purchaseUnitId);
  const impresa = linea.unidadLeida ? formatoDeUnidad(producto, linea.unidadLeida) : null;
  if (impresa && pedFmt) {
    return { ratioL: impresa.ratio, ratioP: pedFmt.ratio, formato: impresa, unidadSinFormato: false };
  }
  if (!linea.unidadLeida && pedFmt) {
    return { ratioL: pedFmt.ratio, ratioP: pedFmt.ratio, formato: pedFmt, unidadSinFormato: false };
  }
  if (catalogo.length === 0) {
    const id = String(pedido.purchaseUnitId || '').trim();
    const formato = id ? { id, nombre: String(pedido.purchaseUnitName || id), ratio: 1 } : null;
    return { ratioL: formato ? 1 : null, ratioP: formato ? 1 : null, formato, unidadSinFormato: false };
  }
  if (linea.unidadLeida && !impresa) {
    return { ratioL: null, ratioP: pedFmt?.ratio ?? null, formato: null, unidadSinFormato: true };
  }
  return { ratioL: null, ratioP: null, formato: null, unidadSinFormato: false };
}

function evaluarLinea(linea, pedido, producto) {
  const ratios = ratiosDe(linea, pedido, producto);
  const nombre = puntuacionNombre(linea.descripcionLeida, pedido.productName || '');
  let precio = 0;
  let cantidad = 0;
  if (ratios.ratioL && ratios.ratioP && Number.isFinite(Number(linea.precio)) && Number.isFinite(Number(pedido.price))) {
    const precioL = Number(linea.precio) / ratios.ratioL;
    const precioP = Number(pedido.price) / ratios.ratioP;
    if (precioP > 0 && Math.abs(precioL - precioP) / precioP <= TOL_PRECIO) precio = 1;
    const baseL = Number(linea.cantidad) * ratios.ratioL;
    const baseP = pendiente(pedido) * ratios.ratioP;
    if (Number.isFinite(baseL) && Math.abs(baseL - baseP) <= EPS) cantidad = 1;
  }
  return {
    ...ratios,
    nombre,
    precio,
    cantidad,
    score: precio * PESO_PRECIO + nombre * PESO_NOMBRE + cantidad * PESO_CANTIDAD,
  };
}

/** El grupo (mismo código, o una línea suelta) contra una línea del pedido. La cantidad es la suma. */
function evaluarGrupo(grupo, pedido, producto) {
  const partes = grupo.lineas.map((l) => evaluarLinea(l, pedido, producto));
  const precio = Math.max(...partes.map((p) => p.precio));
  const nombre = Math.max(...partes.map((p) => p.nombre));
  const puedeQty = partes.every((p) => p.ratioL && p.ratioP);
  let cantidad = 0;
  if (puedeQty) {
    const baseL = grupo.lineas.reduce((s, l, i) => s + (Number(l.cantidad) || 0) * partes[i].ratioL, 0);
    const baseP = pendiente(pedido) * partes[0].ratioP;
    if (Math.abs(baseL - baseP) <= EPS) cantidad = 1;
  }
  return {
    precio,
    nombre,
    cantidad,
    formato: partes.find((p) => p.formato)?.formato || null,
    unidadSinFormato: partes.some((p) => p.unidadSinFormato),
    score: precio * PESO_PRECIO + nombre * PESO_NOMBRE + cantidad * PESO_CANTIDAD,
  };
}

function seAcerca(ev) {
  if (ev.precio === 1) return true;
  if (ev.nombre >= 0.67) return true;
  return ev.nombre >= 0.5 && ev.cantidad === 1;
}

function textoMotivo(ev, forzada) {
  const partes = [];
  if (ev.precio === 1) partes.push('precio igual');
  if (ev.nombre > 0) partes.push(`nombre ${Math.round(ev.nombre * 100)} %`);
  if (ev.cantidad === 1) partes.push('cantidad igual');
  if (forzada) partes.push('única pendiente');
  return partes.join(' · ');
}

function aplicarGrupo(grupo, pedido, ev, forzada) {
  const motivo = textoMotivo(ev, forzada);
  for (const l of grupo.lineas) {
    l.productId = String(pedido.productId);
    l.motivoPropuesta = motivo;
    if (ev.unidadSinFormato) {
      l.unidadSinFormato = true;
      l.pedidoLineIndex = pedido.lineIndex;
      continue;
    }
    if (ev.formato) l.purchaseUnitId = ev.formato.id;
    if (pedido.lineIndex != null) l.pedidoLineIndex = pedido.lineIndex;
  }
}

/**
 * Rellena `productId`, `purchaseUnitId`, `pedidoLineIndex` y `motivoPropuesta`
 * en las líneas que todavía no tienen producto. Varias líneas del mismo
 * código de proveedor caen en la misma del pedido.
 * @param {object[]} lineas
 * @param {object[]} pedido líneas ya normalizadas
 * @param {Map<string, object>} formatos productos de Ágora, con `Formatos`
 */
export function proponerLineas(lineas, pedido, formatos) {
  const lista = (Array.isArray(pedido) ? pedido : []).filter((p) => p?.productId);
  const mapa = formatos instanceof Map ? formatos : new Map();
  const todas = Array.isArray(lineas) ? lineas : [];

  const dueno = new Map();
  for (const l of todas) {
    if (l?.pedidoLineIndex == null || dueno.has(l.pedidoLineIndex)) continue;
    dueno.set(l.pedidoLineIndex, codigoProveedor(l.codigoProveedor));
  }

  const ancla = new Map();
  for (const l of todas) {
    const cod = codigoProveedor(l?.codigoProveedor);
    if (!cod || l.productId == null && l.pedidoLineIndex == null) continue;
    if (!l.productId || ancla.has(cod)) continue;
    const ped = lista.find((p) => p.lineIndex === l.pedidoLineIndex) || lista.find((p) => String(p.productId) === String(l.productId));
    if (!ped) continue;
    ancla.set(cod, ped);
    if (!dueno.has(ped.lineIndex)) dueno.set(ped.lineIndex, cod);
  }

  const grupos = [];
  const porCodigo = new Map();
  for (const l of todas) {
    if (!l || l.productId || l.pedidoLineIndex != null || !l.descripcionLeida) continue;
    const cod = codigoProveedor(l.codigoProveedor);
    if (cod && ancla.has(cod)) {
      const ped = ancla.get(cod);
      const ev = evaluarGrupo({ lineas: [l], codigo: cod }, ped, mapa.get(String(ped.productId)) || null);
      aplicarGrupo({ lineas: [l] }, ped, ev, false);
      if (!dueno.has(ped.lineIndex)) dueno.set(ped.lineIndex, cod);
      continue;
    }
    if (cod) {
      if (!porCodigo.has(cod)) {
        const g = { lineas: [], codigo: cod };
        porCodigo.set(cod, g);
        grupos.push(g);
      }
      porCodigo.get(cod).lineas.push(l);
    } else {
      grupos.push({ lineas: [l], codigo: '' });
    }
  }

  const productoDe = (p) => mapa.get(String(p.productId)) || null;
  const pares = [];
  for (let g = 0; g < grupos.length; g += 1) {
    for (const p of lista) {
      if (dueno.has(p.lineIndex)) continue;
      pares.push({ g, p, ev: evaluarGrupo(grupos[g], p, productoDe(p)) });
    }
  }
  pares.sort((a, b) => b.ev.score - a.ev.score || b.ev.precio - a.ev.precio || b.ev.nombre - a.ev.nombre || a.g - b.g || a.p.lineIndex - b.p.lineIndex);

  const asignado = new Set();
  for (const par of pares) {
    if (asignado.has(par.g) || dueno.has(par.p.lineIndex)) continue;
    if (!seAcerca(par.ev)) continue;
    aplicarGrupo(grupos[par.g], par.p, par.ev, false);
    asignado.add(par.g);
    dueno.set(par.p.lineIndex, grupos[par.g].codigo);
  }

  for (let g = 0; g < grupos.length; g += 1) {
    if (asignado.has(g) || grupos[g].codigo || grupos[g].lineas.length !== 1) continue;
    let mejor = null;
    for (const p of lista) {
      if (!dueno.has(p.lineIndex) || dueno.get(p.lineIndex) !== '') continue;
      const ev = evaluarGrupo(grupos[g], p, productoDe(p));
      if (!mejor || ev.score > mejor.ev.score) mejor = { p, ev };
    }
    if (!mejor || !seAcerca(mejor.ev)) continue;
    aplicarGrupo(grupos[g], mejor.p, mejor.ev, false);
    asignado.add(g);
  }

  const pendientes = grupos.filter((_, g) => !asignado.has(g));
  const libres = lista.filter((p) => !dueno.has(p.lineIndex));
  if (pendientes.length === 1 && libres.length === 1) {
    const ped = libres[0];
    const ev = evaluarGrupo(pendientes[0], ped, productoDe(ped));
    aplicarGrupo(pendientes[0], ped, ev, true);
  }
}

const EPS_PCT = 1e-6;
const NOMBRE_PRODUCTO = 0.67;

function productoDeMapa(mapa, productId) {
  if (!mapa || productId == null || productId === '') return null;
  const id = String(productId);
  if (mapa instanceof Map) return mapa.get(id) || null;
  return mapa[id] || null;
}

function variacionPct(nuevo, ref) {
  if (!Number.isFinite(nuevo) || !Number.isFinite(ref) || ref === 0) return null;
  return ((nuevo - ref) / ref) * 100;
}

/** Precio dentro de la tolerancia de la revisión, en unidad base si hay ratio. */
function precioCuadra(linea, ped, producto, tolPct) {
  const ev = evaluarLinea(linea, ped, producto);
  let nuevo = null;
  let ref = null;
  if (ev.ratioL && ev.ratioP && Number.isFinite(Number(linea.precio)) && Number.isFinite(Number(ped.price))) {
    nuevo = Number(linea.precio) / ev.ratioL;
    ref = Number(ped.price) / ev.ratioP;
  } else if (String(linea.purchaseUnitId || '') && String(linea.purchaseUnitId) === String(ped.purchaseUnitId || '')) {
    nuevo = Number(linea.precio);
    ref = Number(ped.price);
  } else if (!linea.purchaseUnitId && !linea.unidadLeida) {
    nuevo = Number(linea.precio);
    ref = Number(ped.price);
  }
  const pct = variacionPct(nuevo, ref);
  return { ok: pct != null && Math.abs(pct) <= tolPct + EPS_PCT, delta: pct == null ? Infinity : Math.abs(pct) };
}

function esMismoProducto(linea, ped, productIdOriginal) {
  if (productIdOriginal && String(productIdOriginal) === String(ped.productId)) return true;
  return puntuacionNombre(linea.descripcionLeida, ped.productName || '') >= NOMBRE_PRODUCTO;
}

/**
 * Cruce de las líneas leídas con un pedido, sin usar el vínculo actual.
 * `ambos`: mismo producto y precio. `uno`: solo uno de los dos. `null`: no cuadra.
 * @param {object[]} lineas líneas del albarán
 * @param {object[]} pedidoLineas
 * @param {Map<string, object>} formatos
 * @param {number} tolPct tolerancia de precio de la revisión, en %
 */
export function cotejarPedido(lineas, pedidoLineas, formatos, tolPct = 1) {
  const todas = Array.isArray(pedidoLineas) ? pedidoLineas : [];
  const pedido = todas.filter((p) => p?.productId != null && p.productId !== '');
  const origen = Array.isArray(lineas) ? lineas : [];
  const original = origen.map((l) => (l?.productId ? String(l.productId) : null));
  const trabajo = origen.map((l) => ({
    descripcionLeida: l?.descripcionLeida || '',
    cantidad: Number(l?.cantidad) || 0,
    precio: Number(l?.precio) || 0,
    productId: l?.productId || undefined,
    purchaseUnitId: l?.purchaseUnitId || '',
    unidadLeida: l?.unidadLeida || '',
    codigoProveedor: l?.codigoProveedor || '',
  }));
  const productoDe = (p) => productoDeMapa(formatos, p?.productId);
  const tol = Number(tolPct) > 0 ? Number(tolPct) : 1;

  const porProducto = [];
  trabajo.forEach((l, i) => {
    if (!original[i]) return;
    for (const p of pedido) {
      if (String(p.productId) !== original[i]) continue;
      porProducto.push({
        i,
        lineIndex: p.lineIndex,
        precio: precioCuadra(l, p, productoDe(p), tol).ok ? 1 : 0,
      });
    }
  });
  porProducto.sort((a, b) => b.precio - a.precio || a.i - b.i || a.lineIndex - b.lineIndex);
  const tomada = new Set();
  const ocupada = new Set();
  for (const c of porProducto) {
    if (tomada.has(c.i) || ocupada.has(c.lineIndex)) continue;
    trabajo[c.i].pedidoLineIndex = c.lineIndex;
    tomada.add(c.i);
    ocupada.add(c.lineIndex);
  }
  proponerLineas(trabajo, pedido, formatos);

  const marcaAlbaran = origen.map(() => ({ marca: null, lineIndex: null }));
  const marcaPedido = new Map(todas.map((p) => [p.lineIndex, null]));
  for (let i = 0; i < trabajo.length; i += 1) {
    const ped = pedido.find((p) => p.lineIndex === trabajo[i].pedidoLineIndex);
    if (!ped) continue;
    const producto = esMismoProducto(trabajo[i], ped, original[i]);
    const precio = precioCuadra(trabajo[i], ped, productoDe(ped), tol).ok;
    const marca = producto && precio ? 'ambos' : (producto || precio ? 'uno' : null);
    if (!marca) continue;
    marcaAlbaran[i] = { marca, lineIndex: ped.lineIndex };
    marcaPedido.set(ped.lineIndex, marca);
  }

  const mejor = (actual, marca) => (marca === 'ambos' || actual == null ? marca : actual);
  for (let i = 0; i < trabajo.length; i += 1) {
    if (marcaAlbaran[i].marca) continue;
    let elegido = null;
    for (const ped of pedido) {
      if (!esMismoProducto(trabajo[i], ped, original[i])) continue;
      const precio = precioCuadra(trabajo[i], ped, productoDe(ped), tol).ok;
      const marca = precio ? 'ambos' : 'uno';
      if (!elegido || marca === 'ambos') elegido = { marca, lineIndex: ped.lineIndex };
      if (marca === 'ambos') break;
    }
    if (!elegido) continue;
    marcaAlbaran[i] = elegido;
    marcaPedido.set(elegido.lineIndex, mejor(marcaPedido.get(elegido.lineIndex), elegido.marca));
  }

  const sueltas = [];
  for (let i = 0; i < trabajo.length; i += 1) {
    if (marcaAlbaran[i].marca) continue;
    for (const ped of pedido) {
      const precio = precioCuadra(trabajo[i], ped, productoDe(ped), tol);
      if (!precio.ok) continue;
      sueltas.push({ i, lineIndex: ped.lineIndex, delta: precio.delta });
    }
  }
  sueltas.sort((a, b) => a.delta - b.delta || a.i - b.i || a.lineIndex - b.lineIndex);
  const usadaA = new Set();
  const usadaP = new Set();
  for (const s of sueltas) {
    if (usadaA.has(s.i) || usadaP.has(s.lineIndex)) continue;
    marcaAlbaran[s.i] = { marca: 'uno', lineIndex: s.lineIndex };
    marcaPedido.set(s.lineIndex, mejor(marcaPedido.get(s.lineIndex), 'uno'));
    usadaA.add(s.i);
    usadaP.add(s.lineIndex);
  }

  return {
    pedido: todas.map((p) => ({ lineIndex: p.lineIndex, marca: marcaPedido.get(p.lineIndex) ?? null })),
    albaran: marcaAlbaran,
  };
}
