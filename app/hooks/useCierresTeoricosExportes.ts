/**
 * Cierres teóricos (Cajas): descargas en Excel y PDF de lo que se ve en la tabla.
 * El contenido y el diseño de los ficheros no cambian con el rediseño de la pantalla.
 */
import { useCallback, useMemo, useState } from 'react';
import { Platform } from 'react-native';
import * as XLSX from 'xlsx-js-style';
import {
  columnasExportacion,
  etiquetaColumna,
  formatMoneda,
  type CloseOut,
} from '../components/cajas/cierres-teoricos/modelo';

type Params = {
  closeoutsFiltrados: CloseOut[];
  paymentCols: string[];
  getValorCelda: (item: CloseOut, col: string) => string;
  totalFacturado: number;
};

export function useCierresTeoricosExportes({ closeoutsFiltrados, paymentCols, getValorCelda, totalFacturado }: Params) {
  const [menuAbierto, setMenuAbierto] = useState(false);
  const exportColumnas = useMemo(() => columnasExportacion(paymentCols), [paymentCols]);

  const buildExportRows = useCallback(() => {
    return closeoutsFiltrados.map((item) => {
      const row: Record<string, string> = {};
      for (const col of exportColumnas) {
        row[etiquetaColumna(col)] = getValorCelda(item, col);
      }
      return row;
    });
  }, [closeoutsFiltrados, exportColumnas, getValorCelda]);

  const handleExportExcel = useCallback(() => {
    setMenuAbierto(false);
    const rows = buildExportRows();
    const ws = XLSX.utils.json_to_sheet(rows);

    const MONEY_W = 16;
    const colWidthMap: Record<string, number> = {
      BusinessDay: 12, DiaSemana: 5, Local: 18, PosName: 12,
      InvoicePayments: MONEY_W,
    };
    // Las columnas de método de pago (dinámicas) usan ancho de moneda.
    ws['!cols'] = exportColumnas.map((col) => ({
      wch: colWidthMap[col] ?? (paymentCols.includes(col) ? MONEY_W : 14),
    }));

    const boldCols = new Set([2, 4]);
    const headerBold = { font: { bold: true, color: { rgb: 'FFFFFF' } }, fill: { fgColor: { rgb: '0EA5E9' } } };
    const boldStyle = { font: { bold: true } };
    const range = XLSX.utils.decode_range(ws['!ref'] ?? 'A1');

    for (let c = range.s.c; c <= range.e.c; c++) {
      const headerAddr = XLSX.utils.encode_cell({ r: 0, c });
      if (ws[headerAddr]) ws[headerAddr].s = headerBold;
    }

    for (let r = range.s.r + 1; r <= range.e.r; r++) {
      for (const ci of boldCols) {
        const addr = XLSX.utils.encode_cell({ r, c: ci });
        if (ws[addr]) ws[addr].s = boldStyle;
      }
    }

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Cierres Teóricos');
    XLSX.writeFile(wb, `cierres_teoricos_${new Date().toISOString().slice(0, 10)}.xlsx`);
  }, [buildExportRows, exportColumnas, paymentCols]);

  const handleExportPDF = useCallback(async () => {
    setMenuAbierto(false);
    if (Platform.OS !== 'web') return;

    const g = globalThis as Record<string, unknown>;
    const loadScript = (src: string, check: () => boolean): Promise<void> =>
      new Promise((resolve, reject) => {
        if (check()) { resolve(); return; }
        const s = document.createElement('script');
        s.src = src;
        s.onload = () => resolve();
        s.onerror = () => reject(new Error(`No se pudo cargar ${src}`));
        document.head.appendChild(s);
      });

    try {
      await loadScript(
        'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',
        () => !!(g.jspdf),
      );
      await loadScript(
        'https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.4/jspdf.plugin.autotable.min.js',
        () => !!(g.jspdf_autotable),
      );
    } catch {
      alert('No se pudo cargar la librería de PDF. Comprueba tu conexión a internet.');
      return;
    }

    const jspdfNs = g.jspdf as Record<string, unknown>;
    const jsPDF = jspdfNs.jsPDF as new (opts: Record<string, string>) => Record<string, unknown>;
    const autoTableMod = g.jspdf_autotable as Record<string, unknown> | undefined;
    const autoTableFn = (autoTableMod?.default ?? autoTableMod) as
      ((doc: unknown, opts: Record<string, unknown>) => void) | undefined;

    const headers = exportColumnas.map(etiquetaColumna);
    const body = closeoutsFiltrados.map((item) =>
      exportColumnas.map((col) => getValorCelda(item, col)),
    );

    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    (doc.setFontSize as (n: number) => void)(14);
    (doc.text as (t: string, x: number, y: number) => void)('Cierres de ventas teóricas', 14, 15);
    (doc.setFontSize as (n: number) => void)(8);
    (doc.text as (t: string, x: number, y: number) => void)(
      `Generado: ${new Date().toLocaleString('es-ES')}  |  Registros: ${closeoutsFiltrados.length}  |  Total facturado: ${formatMoneda(totalFacturado)}`,
      14, 21,
    );

    const localIdx = exportColumnas.indexOf('Local');
    const totalIdx = exportColumnas.indexOf('InvoicePayments');
    const moneyW = 22;
    const columnStyles: Record<number, Record<string, unknown>> = {};
    exportColumnas.forEach((col, i) => {
      if (col === 'BusinessDay') columnStyles[i] = { cellWidth: 20 };
      else if (col === 'DiaSemana') columnStyles[i] = { cellWidth: 10 };
      else if (col === 'Local') columnStyles[i] = { cellWidth: 30, fontStyle: 'bold' };
      else if (col === 'PosName') columnStyles[i] = { cellWidth: 32 };
      else if (col === 'InvoicePayments') columnStyles[i] = { cellWidth: moneyW, fontStyle: 'bold' };
      else columnStyles[i] = { cellWidth: moneyW };
    });

    const tableOpts = {
      startY: 25,
      head: [headers],
      body,
      theme: 'grid',
      styles: { fontSize: 6, cellPadding: 1.5 },
      headStyles: { fillColor: [14, 165, 233], fontSize: 6, fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      margin: { left: 8, right: 8 },
      columnStyles,
    };

    if (typeof autoTableFn === 'function') {
      autoTableFn(doc, tableOpts);
    } else if (typeof doc.autoTable === 'function') {
      (doc.autoTable as (o: Record<string, unknown>) => void)(tableOpts);
    }

    (doc.save as (f: string) => void)(`cierres_teoricos_${new Date().toISOString().slice(0, 10)}.pdf`);
  }, [closeoutsFiltrados, exportColumnas, getValorCelda, totalFacturado]);
  return { menuAbierto, setMenuAbierto, exportarExcel: handleExportExcel, exportarPdf: handleExportPDF };
}