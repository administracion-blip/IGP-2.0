/**
 * Cliente HTTP para el API de exportación de Ágora.
 * Guía del Integrador Ágora 8.9.3 (docs/Guía del Integrador Agora - 8.9.3.pdf),
 * sección API HTTP: /api/export/?business-day=YYYY-MM-DD&filter=PosCloseOuts,SystemCloseOuts
 */

const DEFAULT_TIMEOUT_MS = 120_000;
const MAX_RETRIES = 3;

/** 4xx de Ágora: su respuesta va en el mensaje (solo para el log) y el código en agoraStatus. */
function errorAgora(status, detalle) {
  const err = new Error(`Ágora ${status}: ${detalle}`);
  err.agoraStatus = status;
  return err;
}

async function fetchWithTimeout(url, options = {}, opts = {}) {
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      ...options,
      signal: controller.signal,
      headers: { Accept: 'application/json', ...options.headers },
    });
    clearTimeout(timeoutId);
    return res;
  } catch (err) {
    clearTimeout(timeoutId);
    throw err;
  }
}

/** Exporta cierres de sistema (SystemCloseOuts). */
export async function exportSystemCloseOuts(businessDay, workplaces = null) {
  const baseUrl = (process.env.AGORA_BASE_URL || process.env.AGORA_API_BASE_URL || '').replace(/\/$/, '');
  const token = process.env.AGORA_API_TOKEN || '';
  if (!baseUrl || !token) throw new Error('AGORA_BASE_URL y AGORA_API_TOKEN son obligatorios');

  const params = new URLSearchParams();
  params.set('filter', 'SystemCloseOuts');
  params.set('business-day', businessDay);
  if (workplaces != null && Array.isArray(workplaces) && workplaces.length > 0) {
    params.set('workplaces', workplaces.join(','));
  }
  const url = `${baseUrl}/api/export/?${params.toString()}`;
  let lastError;
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      if (attempt > 0) {
        console.log(`[agora] Reintento ${attempt}/${MAX_RETRIES} SystemCloseOuts business-day=${businessDay}`);
        await new Promise((r) => setTimeout(r, (attempt + 1) * 2000));
      }
      const res = await fetchWithTimeout(url, {
        method: 'GET',
        headers: { 'Api-Token': token },
      });
      if (res.status >= 500) throw new Error(`Ágora respondió ${res.status}`);
      if (!res.ok) {
        const text = await res.text();
        throw errorAgora(res.status, text.slice(0, 200));
      }
      return await res.json();
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError;
}

/** Exporta cierres combinando PosCloseOuts y SystemCloseOuts en una sola petición. */
export async function exportCloseOutsCombined(businessDay, workplaces = null) {
  const baseUrl = (process.env.AGORA_BASE_URL || process.env.AGORA_API_BASE_URL || '').replace(/\/$/, '');
  const token = process.env.AGORA_API_TOKEN || '';
  if (!baseUrl || !token) throw new Error('AGORA_BASE_URL y AGORA_API_TOKEN son obligatorios');
  const params = new URLSearchParams();
  params.set('filter', 'PosCloseOuts,SystemCloseOuts');
  params.set('business-day', businessDay);
  if (workplaces != null && Array.isArray(workplaces) && workplaces.length > 0) {
    params.set('workplaces', workplaces.join(','));
  }
  const url = `${baseUrl}/api/export/?${params.toString()}`;
  const res = await fetch(url, {
    method: 'GET',
    headers: { 'Api-Token': token, Accept: 'application/json' },
  });
  if (!res.ok) throw errorAgora(res.status, await res.text());
  return await res.json();
}

/**
 * Exporta facturas (Invoices) para agregar por TPV y obtener Ventas/Efectivo/Tarjeta por TPV.
 * `opciones.timeoutMs` y `opciones.reintentos` solo cambian esta llamada; el resto sigue a 120 s y 3 reintentos.
 */
export async function exportInvoices(businessDay, workplaces = null, opciones = {}) {
  const baseUrl = (process.env.AGORA_BASE_URL || process.env.AGORA_API_BASE_URL || '').replace(/\/$/, '');
  const token = process.env.AGORA_API_TOKEN || '';
  if (!baseUrl || !token) throw new Error('AGORA_BASE_URL y AGORA_API_TOKEN son obligatorios');
  const timeoutMs = Number.isFinite(opciones.timeoutMs) && opciones.timeoutMs > 0
    ? opciones.timeoutMs
    : DEFAULT_TIMEOUT_MS;
  const reintentos = Number.isInteger(opciones.reintentos) && opciones.reintentos >= 0
    ? opciones.reintentos
    : MAX_RETRIES;

  const params = new URLSearchParams();
  params.set('filter', 'Invoices');
  params.set('business-day', businessDay);
  params.set('include-processed', 'true');
  if (workplaces != null && Array.isArray(workplaces) && workplaces.length > 0) {
    params.set('workplaces', workplaces.join(','));
  }
  const url = `${baseUrl}/api/export/?${params.toString()}`;
  let lastError;
  for (let attempt = 0; attempt <= reintentos; attempt++) {
    try {
      if (attempt > 0) {
        console.log(`[agora] Reintento ${attempt}/${reintentos} Invoices business-day=${businessDay}`);
        await new Promise((r) => setTimeout(r, (attempt + 1) * 2000));
      }
      const res = await fetchWithTimeout(url, {
        method: 'GET',
        headers: { 'Api-Token': token },
      }, { timeoutMs });
      if (res.status >= 500) throw new Error(`Ágora respondió ${res.status}`);
      if (!res.ok) {
        const text = await res.text();
        throw errorAgora(res.status, text.slice(0, 200));
      }
      return await res.json();
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError;
}

/** Exporta cierres de caja por TPV (PosCloseOuts). */
export async function exportPosCloseOuts(businessDay, workplaces = null) {
  const baseUrl = (process.env.AGORA_BASE_URL || process.env.AGORA_API_BASE_URL || '').replace(/\/$/, '');
  const token = process.env.AGORA_API_TOKEN || '';
  if (!baseUrl || !token) throw new Error('AGORA_BASE_URL y AGORA_API_TOKEN son obligatorios');

  const params = new URLSearchParams();
  params.set('filter', 'PosCloseOuts');
  params.set('business-day', businessDay);
  if (workplaces != null && Array.isArray(workplaces) && workplaces.length > 0) {
    params.set('workplaces', workplaces.join(','));
  }
  const url = `${baseUrl}/api/export/?${params.toString()}`;
  let lastError;
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      if (attempt > 0) {
        console.log(`[agora] Reintento ${attempt}/${MAX_RETRIES} PosCloseOuts business-day=${businessDay}`);
        await new Promise((r) => setTimeout(r, (attempt + 1) * 2000));
      }
      const res = await fetchWithTimeout(url, {
        method: 'GET',
        headers: { 'Api-Token': token },
      });
      if (res.status >= 500) throw new Error(`Ágora respondió ${res.status}`);
      if (!res.ok) {
        const text = await res.text();
        throw errorAgora(res.status, text.slice(0, 200));
      }
      return await res.json();
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError;
}

/** Exporta albaranes de entrada (IncomingDeliveryNotes) para un día. Guía 8.9.3, sección Albaranes de Entrada / API export. */
export async function exportIncomingDeliveryNotes(businessDay, workplaces = null) {
  const baseUrl = (process.env.AGORA_BASE_URL || process.env.AGORA_API_BASE_URL || '').replace(/\/$/, '');
  const token = process.env.AGORA_API_TOKEN || '';
  if (!baseUrl || !token) throw new Error('AGORA_BASE_URL y AGORA_API_TOKEN son obligatorios');

  const params = new URLSearchParams();
  params.set('filter', 'IncomingDeliveryNotes');
  params.set('business-day', businessDay);
  params.set('include-processed', 'true');
  if (workplaces != null && Array.isArray(workplaces) && workplaces.length > 0) {
    params.set('workplaces', workplaces.join(','));
  }
  const url = `${baseUrl}/api/export/?${params.toString()}`;
  let lastError;
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      if (attempt > 0) {
        console.log(`[agora] Reintento ${attempt}/${MAX_RETRIES} IncomingDeliveryNotes business-day=${businessDay}`);
        await new Promise((r) => setTimeout(r, (attempt + 1) * 2000));
      }
      const res = await fetchWithTimeout(url, {
        method: 'GET',
        headers: { 'Api-Token': token },
      });
      if (res.status >= 500) throw new Error(`Ágora respondió ${res.status}`);
      if (!res.ok) {
        const text = await res.text();
        throw errorAgora(res.status, text.slice(0, 200));
      }
      return await res.json();
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError;
}

/** Exporta pedidos de compra (PurchaseOrders) de un día. Solo lectura. El business-day es la Date del pedido. */
export async function exportPurchaseOrders(businessDay) {
  const baseUrl = (process.env.AGORA_BASE_URL || process.env.AGORA_API_BASE_URL || '').replace(/\/$/, '');
  const token = process.env.AGORA_API_TOKEN || '';
  if (!baseUrl || !token) throw new Error('AGORA_BASE_URL y AGORA_API_TOKEN son obligatorios');

  const params = new URLSearchParams();
  params.set('filter', 'PurchaseOrders');
  params.set('business-day', businessDay);
  params.set('include-processed', 'true');
  const url = `${baseUrl}/api/export/?${params.toString()}`;
  let lastError;
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      if (attempt > 0) {
        console.log(`[agora] Reintento ${attempt}/${MAX_RETRIES} PurchaseOrders business-day=${businessDay}`);
        await new Promise((r) => setTimeout(r, (attempt + 1) * 2000));
      }
      const res = await fetchWithTimeout(url, {
        method: 'GET',
        headers: { 'Api-Token': token },
      });
      if (res.status >= 500) throw new Error(`Ágora respondió ${res.status}`);
      if (!res.ok) {
        const text = await res.text();
        throw errorAgora(res.status, text.slice(0, 200));
      }
      return await res.json();
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError;
}

/** Exporta maestros de familias desde Ágora (export-master filter=Families). Guía 8.9.3, sección Familias. */
export async function exportFamilies() {
  const baseUrl = (process.env.AGORA_BASE_URL || process.env.AGORA_API_BASE_URL || '').replace(/\/$/, '');
  const token = process.env.AGORA_API_TOKEN || '';
  if (!baseUrl || !token) throw new Error('AGORA_BASE_URL y AGORA_API_TOKEN son obligatorios');

  const url = `${baseUrl}/api/export-master/?filter=Families`;
  const res = await fetch(url, {
    method: 'GET',
    headers: { 'Api-Token': token, Accept: 'application/json' },
  });
  if (!res.ok) throw errorAgora(res.status, (await res.text()).slice(0, 200));
  const data = await res.json();
  return data.Families || data.families || [];
}

/** Exporta maestros de impuestos desde Ágora (export-master filter=Vats). Guía 8.9.3, sección Tipos de Impuesto. */
export async function exportVats() {
  const baseUrl = (process.env.AGORA_BASE_URL || process.env.AGORA_API_BASE_URL || '').replace(/\/$/, '');
  const token = process.env.AGORA_API_TOKEN || '';
  if (!baseUrl || !token) throw new Error('AGORA_BASE_URL y AGORA_API_TOKEN son obligatorios');

  const url = `${baseUrl}/api/export-master/?filter=Vats`;
  const res = await fetch(url, {
    method: 'GET',
    headers: { 'Api-Token': token, Accept: 'application/json' },
  });
  if (!res.ok) throw errorAgora(res.status, (await res.text()).slice(0, 200));
  const data = await res.json();
  return data.Vats || data.vats || [];
}

/** Exporta maestros de almacenes desde Ágora (export-master filter=Warehouses). Guía 8.9.3, sección Almacenes. */
export async function exportWarehouses() {
  const baseUrl = (process.env.AGORA_BASE_URL || process.env.AGORA_API_BASE_URL || '').replace(/\/$/, '');
  const token = process.env.AGORA_API_TOKEN || '';
  if (!baseUrl || !token) throw new Error('AGORA_BASE_URL y AGORA_API_TOKEN son obligatorios');

  const url = `${baseUrl}/api/export-master/?filter=Warehouses`;
  const res = await fetch(url, {
    method: 'GET',
    headers: { 'Api-Token': token, Accept: 'application/json' },
  });
  if (!res.ok) throw errorAgora(res.status, (await res.text()).slice(0, 200));
  const data = await res.json();
  return data.Warehouses || data.warehouses || [];
}

/** Exporta maestros de proveedores desde Ágora (export-master filter=Suppliers). Solo lectura. */
export async function exportSuppliers() {
  const baseUrl = (process.env.AGORA_BASE_URL || process.env.AGORA_API_BASE_URL || '').replace(/\/$/, '');
  const token = process.env.AGORA_API_TOKEN || '';
  if (!baseUrl || !token) throw new Error('AGORA_BASE_URL y AGORA_API_TOKEN son obligatorios');

  const url = `${baseUrl}/api/export-master/?filter=Suppliers`;
  const res = await fetch(url, {
    method: 'GET',
    headers: { 'Api-Token': token, Accept: 'application/json' },
  });
  if (!res.ok) throw errorAgora(res.status, (await res.text()).slice(0, 200));
  const data = await res.json();
  return data.Suppliers || data.suppliers || [];
}

/**
 * Exporta stocks actuales desde Ágora (export-master filter=Stocks).
 * Guía 8.9.3: where-stock-warehouse-id (opcional), where-product-category-id (opcional).
 * @param {{ warehouseId?: string|number, categoryId?: string|number }} [opts]
 * @returns {Promise<Array>}
 */
export async function exportStocks(opts = {}) {
  const baseUrl = (process.env.AGORA_BASE_URL || process.env.AGORA_API_BASE_URL || '').replace(/\/$/, '');
  const token = process.env.AGORA_API_TOKEN || '';
  if (!baseUrl || !token) throw new Error('AGORA_BASE_URL y AGORA_API_TOKEN son obligatorios');

  const params = new URLSearchParams();
  params.set('filter', 'Stocks');
  const warehouseId = opts?.warehouseId;
  if (warehouseId != null && String(warehouseId).trim() !== '') {
    // Ágora espera el id numérico del almacén (sin padding).
    const n = parseInt(String(warehouseId).replace(/^0+/, '') || '0', 10);
    if (Number.isFinite(n) && n > 0) params.set('where-stock-warehouse-id', String(n));
  }
  const categoryId = opts?.categoryId;
  if (categoryId != null && String(categoryId).trim() !== '') {
    const n = parseInt(String(categoryId).replace(/^0+/, '') || '0', 10);
    if (Number.isFinite(n) && n > 0) params.set('where-product-category-id', String(n));
  }

  const url = `${baseUrl}/api/export-master/?${params.toString()}`;
  let lastError;
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      if (attempt > 0) {
        console.log(`[agora] Reintento ${attempt}/${MAX_RETRIES} Stocks warehouseId=${warehouseId ?? 'all'}`);
        await new Promise((r) => setTimeout(r, (attempt + 1) * 2000));
      }
      const res = await fetchWithTimeout(url, {
        method: 'GET',
        headers: { 'Api-Token': token },
      });
      if (res.status >= 500) throw new Error(`Ágora respondió ${res.status}`);
      if (!res.ok) {
        const text = await res.text();
        throw errorAgora(res.status, text.slice(0, 200));
      }
      const data = await res.json();
      const list = data.Stocks || data.stocks || [];
      return Array.isArray(list) ? list : [];
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError;
}

/**
 * Exporta maestros de usuarios desde Ágora (export-master filter=Users). Guía 8.9.3, sección Usuarios.
 * Filtra las cuentas borradas (DeletionDate != null) y, por seguridad, las contraseñas.
 */
export async function exportUsers() {
  const baseUrl = (process.env.AGORA_BASE_URL || process.env.AGORA_API_BASE_URL || '').replace(/\/$/, '');
  const token = process.env.AGORA_API_TOKEN || '';
  if (!baseUrl || !token) throw new Error('AGORA_BASE_URL y AGORA_API_TOKEN son obligatorios');

  const url = `${baseUrl}/api/export-master/?filter=Users`;
  const res = await fetch(url, {
    method: 'GET',
    headers: { 'Api-Token': token, Accept: 'application/json' },
  });
  if (!res.ok) throw errorAgora(res.status, (await res.text()).slice(0, 200));
  const data = await res.json();
  const list = data.Users || data.users || [];
  if (!Array.isArray(list)) return [];
  return list
    .filter((u) => u && u.DeletionDate == null && u.deletionDate == null)
    .map((u) => {
      // No persistimos contraseñas, aunque Ágora las exporte
      const { Password, password, SmartphonePassword, smartphonePassword, WebAdminPassword, webAdminPassword, ...rest } = u;
      return rest;
    });
}

/**
 * Exporta maestros de formas de pago desde Ágora (export-master filter=PaymentMethods).
 * Guía 8.9.3, sección Formas de Pago.
 * Filtra las formas borradas (DeletionDate != null).
 */
export async function exportPaymentMethods() {
  const baseUrl = (process.env.AGORA_BASE_URL || process.env.AGORA_API_BASE_URL || '').replace(/\/$/, '');
  const token = process.env.AGORA_API_TOKEN || '';
  if (!baseUrl || !token) throw new Error('AGORA_BASE_URL y AGORA_API_TOKEN son obligatorios');

  const url = `${baseUrl}/api/export-master/?filter=PaymentMethods`;
  const res = await fetch(url, {
    method: 'GET',
    headers: { 'Api-Token': token, Accept: 'application/json' },
  });
  if (!res.ok) throw errorAgora(res.status, (await res.text()).slice(0, 200));
  const data = await res.json();
  const list = data.PaymentMethods || data.paymentMethods || [];
  return Array.isArray(list)
    ? list.filter((pm) => pm && pm.DeletionDate == null && pm.deletionDate == null)
    : [];
}
