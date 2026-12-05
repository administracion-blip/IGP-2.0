/**
 * Las filas de IVA que ya se leyeron no se borran
 * si un paso posterior no trae otras.
 */

import test from 'node:test';
import { strict as assert } from 'node:assert';
import { conservarFilasDesglose } from '../lib/ocrFacturaDesglose.js';
import { parseTextoFacturaCompleto, reconciliarFacturaOcr } from '../lib/ocrFacturaEntidades.js';
import { mergeExtraccionConIa } from '../lib/ocrEnriquecerIa.js';

const FILAS = [
  { tipo: 'iva', base: 1000, porcentaje: 21, cuota: 210, origen: 'faseD_tabla_resumen' },
  { tipo: 'iva', base: 200, porcentaje: 10, cuota: 20, origen: 'faseD_tabla_resumen' },
];

const TEXTO_SIN_CUADRO = 'Albaran de entrega de mercancia. Pagina de transporte sin cuadro fiscal.';

function deps() {
  return {
    buscarEmpresaPorCif: async () => null,
    getNombreFromEmpresaItem: (e) => e?.Nombre || '',
    getIdEmpresaFromItem: (e) => (e?.id_empresa != null ? String(e.id_empresa) : ''),
    esCifGrupoParipe: () => false,
  };
}

function iaVacia() {
  return {
    proveedor_cif: '',
    proveedor_nombre: '',
    proveedor_iban: '',
    numero_factura_proveedor: '',
    fecha_emision: '',
    base_imponible: 0,
    total_iva: 0,
    retencion: 0,
    total_factura: 0,
    recargo_equivalencia_total: 0,
    desglose_impuestos: [],
    lineas_articulos: [],
    confianza_campos: {},
    coherencia_importes: false,
    motivos_revision: [],
    tipo_documento: 'factura',
  };
}

test('si el paso nuevo no trae filas, se quedan las anteriores', () => {
  const quedan = conservarFilasDesglose(FILAS, []);
  assert.equal(quedan.length, 2);
  assert.equal(quedan[0].base, 1000);
  assert.equal(quedan[0].porcentaje, 21);
  assert.equal(quedan[0].cuota, 210);
  assert.equal(quedan[0].origen, 'faseD_tabla_resumen');
  assert.equal(quedan[1].base, 200);
});

test('si el paso nuevo sí trae filas, mandan esas', () => {
  const nuevas = [{ tipo: 'iva', base: 50, porcentaje: 21, cuota: 10.5, origen: 'faseA' }];
  const quedan = conservarFilasDesglose(FILAS, nuevas);
  assert.equal(quedan.length, 1);
  assert.equal(quedan[0].base, 50);
  assert.equal(quedan[0].origen, 'faseA');
});

test('sin filas legibles no se inventa nada', () => {
  assert.deepEqual(conservarFilasDesglose([], []), []);
  assert.deepEqual(conservarFilasDesglose([], [{ tipo: 'nota', base: 9, cuota: 1 }]), []);
  const parseo = parseTextoFacturaCompleto(TEXTO_SIN_CUADRO);
  assert.deepEqual(parseo.desglose_impuestos, []);
});

test('la IA sin filas nuevas no borra las de la extracción', () => {
  const datos = {
    proveedor_cif: 'B11223344',
    numero_factura_proveedor: 'F-2026/001',
    fecha_emision: '2026-03-15',
    base_imponible: 1200,
    total_iva: 230,
    retencion: 0,
    total_factura: 1430,
    desglose_impuestos: FILAS,
  };
  const merged = mergeExtraccionConIa(datos, iaVacia());
  const filas = conservarFilasDesglose(datos.desglose_impuestos, merged.desglose_impuestos);
  assert.equal(filas.length, 2);
  assert.equal(filas[0].base, 1000);
  assert.equal(filas[1].cuota, 20);
  assert.equal(merged.proveedor_cif, 'B11223344');
  assert.equal(merged.numero_factura_proveedor, 'F-2026/001');
  assert.equal(merged.fecha_emision, '2026-03-15');
});

test('reconciliar sin cuadro nuevo conserva las filas y no toca proveedor, fecha ni número', async () => {
  const out = await reconciliarFacturaOcr(
    {
      sociedad_cif: 'B99887766',
      entidades_candidatas: [
        { cif: 'B99887766', score_emisor: 1, score_receptor: 8 },
        { cif: 'B11223344', score_emisor: 6, score_receptor: 0, nombre_candidato: 'SUMINISTROS SUR' },
      ],
      texto_extraido: TEXTO_SIN_CUADRO,
      extraction_snapshot: {
        proveedor_cif: 'B11223344',
        numero_factura_proveedor: 'F-2026/001',
        fecha_emision: '2026-03-15',
        base_imponible: 0,
        total_iva: 0,
        retencion: 0,
        total_factura: 0,
        desglose_impuestos: FILAS,
      },
      campos_manuales: {},
    },
    deps(),
  );
  assert.equal(out.desglose_impuestos.length, 2);
  assert.equal(out.desglose_impuestos[0].base, 1000);
  assert.equal(out.desglose_impuestos[0].porcentaje, 21);
  assert.equal(out.proveedor_cif, 'B11223344');
  assert.equal(out.numero_factura_proveedor, 'F-2026/001');
  assert.equal(out.fecha_emision, '2026-03-15');
});

test('reconciliar sin ninguna fila legible deja el desglose vacío', async () => {
  const out = await reconciliarFacturaOcr(
    {
      sociedad_cif: 'B99887766',
      entidades_candidatas: [{ cif: 'B11223344', score_emisor: 4, score_receptor: 0 }],
      texto_extraido: TEXTO_SIN_CUADRO,
      extraction_snapshot: {
        proveedor_cif: 'B11223344',
        numero_factura_proveedor: 'F-2026/001',
        fecha_emision: '2026-03-15',
        base_imponible: 0,
        total_iva: 0,
        retencion: 0,
        total_factura: 0,
        desglose_impuestos: [],
      },
      campos_manuales: {},
    },
    deps(),
  );
  assert.deepEqual(out.desglose_impuestos, []);
});
