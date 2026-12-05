/**
 * RRHH — Horas por facturación: descargas en Excel y PDF (por periodo y por franjas).
 *
 * El contenido y el diseño de los archivos se movieron tal cual desde la pantalla.
 * Web usa Blob / `doc.save`; nativo escribe en caché y comparte con `expo-sharing`.
 */
import { useCallback, useState } from 'react';
import { Platform } from 'react-native';
import * as FileSystemLegacy from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import * as XLSX from 'xlsx';
import type { Franja } from '../lib/ventasPorHoraApi';
import {
  type AcumuladoHoras,
  type FilaLocalHoras,
  type ResultadoFranjasLocal,
  type ResultadoLocal,
  type ResumenFranjasLocal,
  cabeceraFranjaDosLineas,
  etiquetaDiaSemanaFecha,
  formatEur,
  formatFecha,
  formatHoras,
} from '../components/rrhh/horas-facturacion/modelo';

type jsPDF = import('jspdf').jsPDF;

type GrupoExport = AcumuladoHoras & { id: string; nombre: string };

type Params = {
  resultados: ResultadoLocal[] | null;
  filasLocales: FilaLocalHoras[];
  gruposVisibles: GrupoExport[];
  totalesTabla: AcumuladoHoras | null;
  resultadosFranjas: ResultadoFranjasLocal[] | null;
  resumenFranjas: ResumenFranjasLocal[] | null;
  etiquetasFranjas: string[];
  franjasUsadas: Franja[];
  /** Rango con el que se calculó el periodo (no el del filtro, que pudo cambiar después). */
  from: string;
  to: string;
  /** Rango con el que se calcularon las franjas. */
  fromFranjas: string;
  toFranjas: string;
};

export function useExportesHorasFacturacion({
  resultados,
  filasLocales,
  gruposVisibles,
  totalesTabla,
  resultadosFranjas,
  resumenFranjas,
  etiquetasFranjas,
  franjasUsadas,
  from,
  to,
  fromFranjas,
  toFranjas,
}: Params) {
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [franjasExportMenuOpen, setFranjasExportMenuOpen] = useState(false);

  // Saneado de nombre de hoja Excel (máx. 31 chars, sin : \ / ? * [ ]).
  const sanearHoja = useCallback((nombre: string, idx: number): string => {
    const limpio = nombre.replace(/[:\\/?*[\]]/g, ' ').trim().slice(0, 28);
    return limpio ? `${idx + 1}. ${limpio}`.slice(0, 31) : `Local ${idx + 1}`;
  }, []);

  const exportarFranjasExcel = useCallback(() => {
    if (!resultadosFranjas || resultadosFranjas.length === 0) return;
    setFranjasExportMenuOpen(false);
    const round2 = (n: number) => Math.round(n * 100) / 100;
    const stamp = new Date().toISOString().slice(0, 10);
    const fname = `horas_franjas_${stamp}.xlsx`;
    const wb = XLSX.utils.book_new();

    // Hoja resumen: locales × franjas (horas posibles del rango).
    const resumenAoa: (string | number)[][] = [
      ['Horas por franjas — Resumen'],
      ['Periodo', `${formatFecha(fromFranjas)} → ${formatFecha(toFranjas)}`],
      ['Generado', new Date().toLocaleString('es-ES')],
      [],
      ['Local', ...etiquetasFranjas, 'Total horas'],
    ];
    for (const r of resumenFranjas ?? []) {
      resumenAoa.push([
        r.nombre,
        ...r.horasPorFranja.map((h) => (r.tieneAgora && r.totalHoras != null ? round2(h) : (r.tieneAgora ? '' : 'sin Ágora'))),
        r.totalHoras != null ? round2(r.totalHoras) : '',
      ]);
    }
    const wsResumen = XLSX.utils.aoa_to_sheet(resumenAoa);
    XLSX.utils.book_append_sheet(wb, wsResumen, 'Resumen');

    // Una hoja por local: matriz días × franjas (horas posibles; comparativa en filas alternas).
    resultadosFranjas.forEach((loc, idx) => {
      const aoa: (string | number)[][] = [
        [loc.nombre],
        ['Periodo', `${formatFecha(fromFranjas)} → ${formatFecha(toFranjas)}`],
        [],
        ['Día', ...etiquetasFranjas, 'Total horas'],
      ];
      if (loc.tieneAgora) {
        for (const d of loc.dias) {
          aoa.push([
            etiquetaDiaSemanaFecha(d.fecha),
            ...d.celdas.map((c) => (c.horasPosibles != null ? round2(c.horasPosibles) : '')),
            d.totalHorasPosibles != null ? round2(d.totalHorasPosibles) : '',
          ]);
          aoa.push([
            '  € comparativa',
            ...d.celdas.map((c) => round2(c.comparativa)),
            round2(d.totalComparativa),
          ]);
        }
        // Sumatorio del rango por franja (horas e importes).
        const res = resumenFranjas?.find((r) => r.localId === loc.localId);
        if (res) {
          aoa.push([]);
          aoa.push([
            'TOTAL horas',
            ...res.horasPorFranja.map((h) => (res.totalHoras != null ? round2(h) : '')),
            res.totalHoras != null ? round2(res.totalHoras) : '',
          ]);
          aoa.push([
            'TOTAL € comparativa',
            ...res.compPorFranja.map((c) => round2(c)),
            round2(res.totalComp),
          ]);
        }
      } else {
        aoa.push([loc.aviso ?? 'Sin datos']);
      }
      const ws = XLSX.utils.aoa_to_sheet(aoa);
      XLSX.utils.book_append_sheet(wb, ws, sanearHoja(loc.nombre, idx));
    });

    if (Platform.OS === 'web') {
      const wbout = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
      const blob = new Blob([wbout], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fname;
      a.click();
      URL.revokeObjectURL(url);
    } else {
      const base64 = XLSX.write(wb, { bookType: 'xlsx', type: 'base64' });
      const cacheDir = FileSystemLegacy.cacheDirectory ?? '';
      const fileUri = `${cacheDir}${fname}`;
      FileSystemLegacy.writeAsStringAsync(fileUri, base64, { encoding: FileSystemLegacy.EncodingType.Base64 })
        .then(() => Sharing.shareAsync(fileUri, {
          mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          dialogTitle: fname,
        }))
        .catch(() => {});
    }
  }, [resultadosFranjas, resumenFranjas, etiquetasFranjas, fromFranjas, toFranjas, sanearHoja]);

  const exportarFranjasPDF = useCallback(async () => {
    if (!resultadosFranjas || resultadosFranjas.length === 0) return;
    setFranjasExportMenuOpen(false);
    const stamp = new Date().toISOString().slice(0, 10);
    const fname = `horas_franjas_${stamp}.pdf`;
    // Celda en dos líneas: horas posibles arriba, venta comparativa debajo.
    // Los valores a 0 (o sin dato) se ocultan; si ambos son 0 la celda queda vacía.
    const celdaTexto = (horas: number | null, comp: number) => {
      const hPart = horas != null && horas > 0 ? formatHoras(horas) : '';
      const cPart = comp > 0 ? formatEur(comp) : '';
      return [hPart, cPart].filter(Boolean).join('\n');
    };
    const cabFranjas = franjasUsadas.map(cabeceraFranjaDosLineas);

    const { jsPDF: JsPDF } = await import('jspdf');
    const { default: autoTable } = await import('jspdf-autotable');
    const doc: jsPDF = new JsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });

    const resumenById = new Map((resumenFranjas ?? []).map((r) => [r.localId, r]));

    // Una página por local: matriz días × franjas (sin página de resumen aparte).
    resultadosFranjas.forEach((loc, idx) => {
      if (idx > 0) doc.addPage();
      let yl = 12;
      doc.setFontSize(13);
      doc.setFont('helvetica', 'bold');
      doc.text(loc.nombre, 14, yl);
      yl += 5;
      doc.setFontSize(9);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(60);
      doc.text(`Periodo: ${formatFecha(fromFranjas)} → ${formatFecha(toFranjas)}`, 14, yl);
      yl += 4;
      doc.setTextColor(0);

      if (!loc.tieneAgora) {
        doc.setFontSize(10);
        doc.setTextColor(180, 83, 9);
        doc.text(loc.aviso ?? 'Sin datos', 14, yl + 2);
        doc.setTextColor(0);
        return;
      }

      const res = resumenById.get(loc.localId);
      const body = loc.dias.map((d) => [
        etiquetaDiaSemanaFecha(d.fecha),
        ...d.celdas.map((c) => celdaTexto(c.horasPosibles, c.comparativa)),
        celdaTexto(d.totalHorasPosibles, d.totalComparativa),
      ]);
      // Fila de totales del rango por franja + total general del local.
      if (res) {
        body.push([
          'TOTAL',
          ...res.horasPorFranja.map((h, i) => celdaTexto(res.totalHoras != null ? h : null, res.compPorFranja[i] ?? 0)),
          celdaTexto(res.totalHoras, res.totalComp),
        ]);
      }
      const totalRowIndex = body.length - 1;

      autoTable(doc, {
        startY: yl,
        head: [['Día', ...cabFranjas, 'Total']],
        body,
        styles: { fontSize: 8 },
        headStyles: { fillColor: [14, 165, 233] },
        margin: { left: 14, right: 14 },
        didParseCell: (data) => {
          if (data.section === 'body' && res && data.row.index === totalRowIndex) {
            data.cell.styles.fillColor = [224, 242, 254];
            data.cell.styles.textColor = [12, 74, 110];
            data.cell.styles.fontStyle = 'bold';
          }
        },
      });
    });

    if (Platform.OS === 'web') {
      doc.save(fname);
    } else {
      const dataUri = doc.output('datauristring');
      const base64 = dataUri.split(',')[1] || '';
      const cacheDir = FileSystemLegacy.cacheDirectory ?? '';
      const fileUri = `${cacheDir}${fname}`;
      FileSystemLegacy.writeAsStringAsync(fileUri, base64, { encoding: FileSystemLegacy.EncodingType.Base64 })
        .then(() => Sharing.shareAsync(fileUri, { mimeType: 'application/pdf', dialogTitle: fname }))
        .catch(() => {});
    }
  }, [resultadosFranjas, resumenFranjas, franjasUsadas, fromFranjas, toFranjas]);

  const exportarExcel = useCallback(() => {
    if (!resultados || resultados.length === 0) return;
    setExportMenuOpen(false);
    const stamp = new Date().toISOString().slice(0, 10);
    const fname = `horas_facturacion_${stamp}.xlsx`;

    const meta: (string | number)[][] = [
      ['Horas por facturación'],
      ['Periodo', `${formatFecha(from)} → ${formatFecha(to)}`],
      ['Generado', new Date().toLocaleString('es-ES')],
      [],
    ];

    const header = ['Local', 'Comparativa (€)', 'Real (€)', 'Ratio personal (%)', '€ a personal', '€/hora', 'Horas posibles', 'Horas cuadradas', 'Δ horas'];
    const round2 = (n: number) => Math.round(n * 100) / 100;
    const body: (string | number)[][] = filasLocales.map((f) => [
      f.nombre,
      round2(f.comparativa),
      round2(f.real),
      f.ratioPersonal != null ? f.ratioPersonal : '',
      f.importePersonal != null ? round2(f.importePersonal) : '',
      f.costeHora != null ? f.costeHora : '',
      f.horasPosibles != null ? round2(f.horasPosibles) : '',
      f.horasCuadradas != null ? round2(f.horasCuadradas) : '',
      f.delta != null ? round2(f.delta) : '',
    ]);

    const aoa: (string | number)[][] = [...meta];
    if (gruposVisibles.length > 0) {
      aoa.push(['Agrupaciones']);
      aoa.push(['Agrupación', 'Comparativa (€)', 'Real (€)', '€ a personal', 'Horas posibles', 'Horas cuadradas']);
      for (const g of gruposVisibles) {
        aoa.push([
          g.nombre,
          round2(g.comparativa),
          round2(g.real),
          g.importePersonal != null ? round2(g.importePersonal) : '',
          g.horasPosibles != null ? round2(g.horasPosibles) : '',
          g.horasCuadradas != null ? round2(g.horasCuadradas) : '',
        ]);
      }
      aoa.push([]);
    }
    aoa.push(['Por local']);
    aoa.push(header);
    aoa.push(...body);
    if (totalesTabla && resultados.length > 1) {
      aoa.push([
        'TOTAL',
        round2(totalesTabla.comparativa),
        round2(totalesTabla.real),
        '',
        totalesTabla.importePersonal != null ? round2(totalesTabla.importePersonal) : '',
        '',
        totalesTabla.horasPosibles != null ? round2(totalesTabla.horasPosibles) : '',
        totalesTabla.horasCuadradas != null ? round2(totalesTabla.horasCuadradas) : '',
        '',
      ]);
    }

    const ws = XLSX.utils.aoa_to_sheet(aoa);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Horas');

    if (Platform.OS === 'web') {
      const wbout = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
      const blob = new Blob([wbout], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fname;
      a.click();
      URL.revokeObjectURL(url);
    } else {
      const base64 = XLSX.write(wb, { bookType: 'xlsx', type: 'base64' });
      const cacheDir = FileSystemLegacy.cacheDirectory ?? '';
      const fileUri = `${cacheDir}${fname}`;
      FileSystemLegacy.writeAsStringAsync(fileUri, base64, { encoding: FileSystemLegacy.EncodingType.Base64 })
        .then(() => Sharing.shareAsync(fileUri, {
          mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          dialogTitle: fname,
        }))
        .catch(() => {});
    }
  }, [resultados, filasLocales, gruposVisibles, totalesTabla, from, to]);

  const exportarPDF = useCallback(async () => {
    if (!resultados || resultados.length === 0) return;
    setExportMenuOpen(false);
    const stamp = new Date().toISOString().slice(0, 10);
    const fname = `horas_facturacion_${stamp}.pdf`;

    const eur = (n: number | null) => (n != null ? formatEur(n) : '—');
    const hrs = (n: number | null) => (n != null ? formatHoras(n) : '—');

    const tDelta = totalesTabla && totalesTabla.horasPosibles != null && totalesTabla.horasCuadradas != null
      ? totalesTabla.horasPosibles - totalesTabla.horasCuadradas
      : null;

    const body = filasLocales.map((f) => [
      f.nombre,
      eur(f.comparativa),
      eur(f.real),
      f.ratioPersonal != null ? `${f.ratioPersonal}%` : '—',
      eur(f.importePersonal),
      f.costeHora != null ? `${f.costeHora} €/h` : '—',
      hrs(f.horasPosibles),
      hrs(f.horasCuadradas),
      hrs(f.delta),
    ]);
    if (totalesTabla && resultados.length > 1) {
      body.push([
        'TOTAL',
        eur(totalesTabla.comparativa),
        eur(totalesTabla.real),
        '—',
        eur(totalesTabla.importePersonal),
        '—',
        hrs(totalesTabla.horasPosibles),
        hrs(totalesTabla.horasCuadradas),
        hrs(tDelta),
      ]);
    }

    const COL_DELTA = 8;
    const verdeFill: [number, number, number] = [220, 252, 231];
    const rojoFill: [number, number, number] = [254, 226, 226];
    const grisFill: [number, number, number] = [241, 245, 249];
    const verdeText: [number, number, number] = [22, 163, 74];
    const rojoText: [number, number, number] = [220, 38, 38];
    const grisText: [number, number, number] = [100, 116, 139];

    const aplicarEstiloDeltaPdf = (styles: { fontStyle?: string; fillColor?: [number, number, number]; textColor?: [number, number, number] }, delta: number | null) => {
      if (delta == null) return;
      styles.fontStyle = 'bold';
      if (delta > 0) {
        styles.fillColor = verdeFill;
        styles.textColor = verdeText;
      } else if (delta < 0) {
        styles.fillColor = rojoFill;
        styles.textColor = rojoText;
      } else {
        styles.fillColor = grisFill;
        styles.textColor = grisText;
      }
    };

    const { jsPDF: JsPDF } = await import('jspdf');
    const { default: autoTable } = await import('jspdf-autotable');
    const doc: jsPDF = new JsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    let y = 12;
    doc.setFontSize(14);
    doc.setFont('helvetica', 'bold');
    doc.text('Horas por facturación', 14, y);
    y += 6;
    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(60);
    doc.text(`Periodo: ${formatFecha(from)} → ${formatFecha(to)}`, 14, y);
    y += 4;
    doc.text(`Generado: ${new Date().toLocaleString('es-ES')}`, 14, y);
    y += 5;
    doc.setTextColor(0);

    if (gruposVisibles.length > 0) {
      autoTable(doc, {
        startY: y,
        head: [['Agrupación', 'Comparativa', 'Real', '€ a personal', 'Horas posibles', 'Horas cuadradas']],
        body: gruposVisibles.map((g) => [
          g.nombre,
          eur(g.comparativa),
          eur(g.real),
          eur(g.importePersonal),
          hrs(g.horasPosibles),
          hrs(g.horasCuadradas),
        ]),
        styles: { fontSize: 8 },
        headStyles: { fillColor: [14, 165, 233] },
        margin: { left: 14, right: 14 },
      });
      const after = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable;
      y = (after?.finalY ?? y) + 6;
    }

    autoTable(doc, {
      startY: y,
      head: [['Local', 'Comparativa', 'Real', 'Ratio pers.', '€ a personal', '€/hora', 'Horas posibles', 'Horas cuadradas', 'Δ']],
      body,
      styles: { fontSize: 8 },
      headStyles: { fillColor: [14, 165, 233] },
      margin: { left: 14, right: 14 },
      didParseCell: (data) => {
        if (data.column.index !== COL_DELTA || data.section !== 'body') return;
        const delta = data.row.index < filasLocales.length
          ? filasLocales[data.row.index]?.delta ?? null
          : tDelta;
        aplicarEstiloDeltaPdf(data.cell.styles as unknown as Parameters<typeof aplicarEstiloDeltaPdf>[0], delta);
      },
    });

    if (Platform.OS === 'web') {
      doc.save(fname);
    } else {
      const dataUri = doc.output('datauristring');
      const base64 = dataUri.split(',')[1] || '';
      const cacheDir = FileSystemLegacy.cacheDirectory ?? '';
      const fileUri = `${cacheDir}${fname}`;
      FileSystemLegacy.writeAsStringAsync(fileUri, base64, { encoding: FileSystemLegacy.EncodingType.Base64 })
        .then(() => Sharing.shareAsync(fileUri, { mimeType: 'application/pdf', dialogTitle: fname }))
        .catch(() => {});
    }
  }, [resultados, filasLocales, gruposVisibles, totalesTabla, from, to]);

  return {
    exportMenuOpen,
    setExportMenuOpen,
    franjasExportMenuOpen,
    setFranjasExportMenuOpen,
    exportarExcel,
    exportarPDF,
    exportarFranjasExcel,
    exportarFranjasPDF,
  };
}
