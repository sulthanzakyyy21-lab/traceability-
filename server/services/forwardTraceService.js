const pool = require('../db');
const { normalizeCoffeeKey } = require('./gbbQueryHelper');
const { parseCoffeeCodes } = require('./gbbService');
const { formatUpbmInloadTime } = require('../utils/upbmSelectionHelper');
const { formatDT } = require('../utils/traceHelpers');
const { getPackingFlow } = require('./packingService');
const { getDryerFlow } = require('./dryerService');
const { getEvaporationFlow } = require('./evaporationService');
const { getExtractionFlow } = require('./extractionService');
const { getRoastingFlow } = require('./roastingService');
const { getGbbFlow } = require('./gbbService');
const { getDistribusiFlow } = require('./distribusiService');
const { cleanCoreLotKey, extractPaletNo, detectLotCoffeeAnomalies, queryInboundSourceRows, queryOutboundByInboundRows } = require('./forwardLookupService');
const { partitionInboundByConsumption, findUpbmCyclesForward, findRoastingRunsForward, findCandidateExtractionBatches } = require('./forwardChainHelper');
const { buildRawMaterialHandovers } = require('./forwardUpbmHelper');
const { NOT_FOUND, summarizeSourceInbound, summarizeOutbound, findReworkCascadeBatches, buildReconciliation } = require('./forwardSummaryHelper');
const { enrichUpbmRowsWithLot } = require('./upbmLotEnricher');
const { queryQcBkmForDeliveries } = require('./qcBkmQueryService');

async function runPool(items, limit, worker) {
  const results = new Array(items.length);
  let idx = 0;
  async function next() {
    while (idx < items.length) {
      const cur = idx++;
      results[cur] = await worker(items[cur], cur);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, next));
  return results;
}

async function verifyCandidateBatch(cand, ctx) {
  const { tower, batch, tahun, normalizedBatchFull } = cand;
  const [pack, ext, evap, dryer, dist] = await Promise.all([
    getPackingFlow(batch, tahun, tower),
    getExtractionFlow(batch, tahun, tower),
    getEvaporationFlow(batch, tahun, tower),
    getDryerFlow(batch, tahun, tower),
    getDistribusiFlow(normalizedBatchFull, tahun),
  ]);
  if (!ext || ext.error || !ext.siloNumbers?.length) return null;

  const packKg = (pack?.output_status?.startsWith('OK') ? Number(pack?.bo_kg || 0) : 0) + Number(pack?.total_output_kg || 0);
  const roastRes = await getRoastingFlow(
    ext.siloNumbers, ext.extractionStartStr, null, packKg, batch,
    { tower, extractionEndStr: ext.extractionEndStr }
  );
  if (!roastRes?.roasting || roastRes.roasting.error) return null;

  const roastCodes = parseCoffeeCodes(roastRes.roasting.jenis_biji_mentah);
  if (ctx.normCoffee && roastCodes.length > 0 && !roastCodes.includes(ctx.normCoffee)) return null;

  const gbbRes = await getGbbFlow(
    batch, tahun, roastRes.roasting.jenis_biji_mentah, ext.extractionStartStr,
    roastRes.upbm?.palets, roastRes.upbm?.paletShiftMap, roastRes.upbm?.raw_rows
  );

  const normPol = (v) => String(v || '').replace(/\s+/g, '').toUpperCase();
  const matchSourceDelivery = (d) => (
    d.tgl === ctx.targetDmy
    && normalizeCoffeeKey(d.jenis_bahan) === ctx.normCoffee
    && (!ctx.noPol || normPol(d.no_pol) === normPol(ctx.noPol))
    && (!ctx.suratJalan || normPol(d.surat_jalan) === normPol(ctx.suratJalan))
  );
  const outHit = Boolean(gbbRes?.outbound_rows?.some((r) => (
    ctx.outIdKeluar.has(String(r.id_keluar || '').trim())
    || ctx.inRawIds.has(String(r.id_lot || '').trim())
    || ctx.inCoreKeys.has(cleanCoreLotKey(r.id_lot, '', r.no_palet))
  )));
  const delivHit = Boolean(gbbRes?.deliveries?.some(matchSourceDelivery));
  const upbmRaw = roastRes.upbm?.raw_rows || [];
  const upbmMatchedRows = upbmRaw.filter((r) => ctx.exactSourceUpbmIds.has(r.id));
  const upbmPaletHit = upbmMatchedRows.length > 0;

  if (!outHit && !delivHit && !upbmPaletHit) return null;

  let uniqueOther = [];
  if (gbbRes?.deliveries?.length) {
    uniqueOther = [...new Set(gbbRes.deliveries.filter((d) => !matchSourceDelivery(d)).map((d) => `${d.jenis_bahan} (${d.tgl}${d.surat_jalan ? ` • SJ ${d.surat_jalan}` : ''})`))];
  }
  if (uniqueOther.length === 0 && upbmRaw.length > upbmMatchedRows.length) {
    const otherPaletCount = upbmRaw.length - upbmMatchedRows.length;
    uniqueOther = [`${otherPaletCount} palet UPBM lain (${roastRes.roasting.jenis_biji_mentah || ctx.normCoffee})`];
  }

  return {
    generation: 1, source_type: 'primary_extraction', parent_batch: null,
    verification_via: (outHit || delivHit) ? 'GBB_FULL' : 'UPBM_PALET',
    matched_palets_count: upbmMatchedRows.length,
    noBatchFull: normalizedBatchFull, batch, tahun, tower,
    blend_status: uniqueOther.length > 0 ? 'BLENDED' : 'MURNI',
    other_sources: uniqueOther,
    nama_produk: pack?.nama_produk || dryer?.nama_produk || NOT_FOUND,
    tanggal_produksi: pack?.tanggal || dryer?.tanggal || ext.tanggal || NOT_FOUND,
    waktu_extraction: ext.waktu_proses || NOT_FOUND,
    ext_mode: ext.mode_ekstraksi || '-', ext_percolator: ext.jumlah_percolator || 0, ext_operator: ext.operator_produksi || '-',
    silo_degassing: ext.silo_degassing || NOT_FOUND,
    mesin_roasting: roastRes.roasting?.mesin_goreng || NOT_FOUND,
    silo_cell: roastRes.roasting?.silo_cell_terpakai || NOT_FOUND,
    bstb_matched: gbbRes?.bstb_list || [],
    ok_box: Number(pack?.ok_box || 0), hold_box: Number(pack?.hold_box || 0), bo_box: Number(pack?.bo_box || 0),
    total_output_text: pack?.total_output || NOT_FOUND,
    total_output_kg: Number(pack?.total_output_kg || 0),
    output_status: pack?.output_status || (pack?.error ? 'WIP' : 'OK'),
    mass_balance: roastRes.mass_balance || null,
    evaporation_waktu: evap?.waktu_proses || NOT_FOUND,
    evap_tank: evap?.no_final_tank || '-', evap_operator: evap?.operator_produksi || '-',
    dryer_waktu: dryer?.waktu_proses || NOT_FOUND,
    dryer_tank: dryer?.final_tank || '-', dryer_mode: dryer?.mode || '-', dryer_operator: dryer?.operator_produksi || '-',
    packing_waktu: pack?.waktu_proses || NOT_FOUND,
    packing_shift: pack?.shift || '-', packing_operator: pack?.operator_packing || '-',
    packing_suhu_rh: pack?.suhu_rh_packing || '-', packing_berat_box: pack?.berat_box || '30 kg/box',
    distribusi: dist || null,
  };
}

async function getForwardTrace({ supplier = '', jenisKopi, tanggalMasuk, noPol = '', suratJalan = '' }, dbPool = pool) {
  const normCoffee = normalizeCoffeeKey(jenisKopi);
  const inboundRows = await queryInboundSourceRows({ supplier, jenisKopi: normCoffee, tanggalMasuk, noPol, suratJalan }, dbPool);
  if (inboundRows.length === 0) {
    return {
      found: false, status: 'NOT_FOUND',
      message: `Data tidak ditemukan di gbb_penerimaan untuk jenis kopi ${normCoffee || jenisKopi} kedatangan ${tanggalMasuk}${noPol ? ` (Truk ${noPol})` : ''}.`,
      input: { supplier, jenisKopi: normCoffee || jenisKopi, rawJenisKopi: jenisKopi, tanggalMasuk, noPol, suratJalan },
      source: null, outbound: null, upbm: null, roasting: null, affected_batches: [], anomalies: [], reconciliation: null,
    };
  }

  const anomalies = detectLotCoffeeAnomalies(inboundRows, normCoffee);
  const outboundRows = await queryOutboundByInboundRows(inboundRows, dbPool);
  const upbmFound = await findUpbmCyclesForward(inboundRows, outboundRows, normCoffee, tanggalMasuk, dbPool);
  const { matchedInbound, directUpbmInbound, remainingInbound } = partitionInboundByConsumption(inboundRows, outboundRows, upbmFound.directPalets);
  const source = summarizeSourceInbound(inboundRows, remainingInbound, normCoffee, tanggalMasuk, suratJalan);
  const outbound = summarizeOutbound(outboundRows);
  outbound.direct_upbm_palets = directUpbmInbound.length;
  outbound.direct_upbm_kg = Number(directUpbmInbound.reduce((s, r) => s + (parseFloat(r.berat_netto) || 0), 0).toFixed(1));
  outbound.total_consumed_palets = matchedInbound.length + directUpbmInbound.length;
  outbound.total_consumed_kg = Number((outbound.total_kg + outbound.direct_upbm_kg).toFixed(1));

  const exactUpbmRows = upbmFound.matchedUpbmRows
    .filter((r) => upbmFound.exactSourceRowIds.has(r.id))
    .sort((a, b) => String(a.tanggal_inload || '').localeCompare(String(b.tanggal_inload || '')) || String(a.jam_mulai || '').localeCompare(String(b.jam_mulai || '')) || (a.id - b.id));
  source.gudang_list = [...new Set(inboundRows.map((r) => r.gudang).filter(Boolean))];
  source.raw_material_handovers = buildRawMaterialHandovers(inboundRows, outboundRows, exactUpbmRows);
  source.qc_bkm = await queryQcBkmForDeliveries(source.raw_material_handovers, dbPool);

  if (outboundRows.length === 0 && upbmFound.matchedUpbmRows.length === 0) {
    return {
      found: true, status: 'STILL_IN_GBB',
      message: 'Bahan baku tercatat masuk di GBB, namun belum ada transaksi keluar ke UPBM maupun inload silo di database.',
      input: { supplier: source.suppliers[0] || supplier, jenisKopi: normCoffee, rawJenisKopi: jenisKopi, tanggalMasuk, noPol: source.no_pol_list[0] || noPol, suratJalan },
      source, outbound, upbm: null, roasting: null, affected_batches: [], anomalies,
      reconciliation: buildReconciliation(source, outbound, []),
    };
  }

  const { roastingRows, siloSpans } = await findRoastingRunsForward(upbmFound.cycles, normCoffee, dbPool);
  const candidates = await findCandidateExtractionBatches(siloSpans, dbPool);
  const ctx = {
    normCoffee, targetDmy: source.tanggal_dmy, noPol, suratJalan,
    outIdKeluar: new Set(outboundRows.map((r) => String(r.id_keluar || '').trim()).filter(Boolean)),
    inRawIds: new Set(inboundRows.map((r) => String(r.id_lot || '').trim()).filter(Boolean)),
    inCoreKeys: new Set(inboundRows.map((r) => cleanCoreLotKey(r.id_lot, r.no_lot, extractPaletNo(r))).filter(Boolean)),
    exactSourceUpbmIds: upbmFound.exactSourceRowIds,
  };
  const verifiedRaw = await runPool(candidates, 5, (c) => verifyCandidateBatch(c, ctx));
  const primaryBatches = verifiedRaw.filter(Boolean).sort((a, b) => String(a.tanggal_produksi).localeCompare(String(b.tanggal_produksi)) || Number(a.batch) - Number(b.batch));
  const allBatches = [...primaryBatches, ...(await findReworkCascadeBatches(primaryBatches, dbPool))];

  const upbmRaw = exactUpbmRows.length > 0 ? await enrichUpbmRowsWithLot(exactUpbmRows.slice(0, 300), dbPool) : [];
  const upbm = exactUpbmRows.length > 0 ? {
    table: 'upbm_pengisian_silo', totalRows: exactUpbmRows.length,
    cycleRows: upbmFound.matchedUpbmRows.length,
    silo_cells: [...new Set(exactUpbmRows.map((r) => parseInt(r.silo_cell, 10)).filter((n) => !isNaN(n)))].sort((a, b) => a - b),
    waktu_inload: formatUpbmInloadTime(exactUpbmRows) || NOT_FOUND,
    raw_rows: upbmRaw,
  } : null;
  const roasting = roastingRows.length > 0 ? {
    totalRows: roastingRows.length, machines: [...new Set(roastingRows.map((r) => r._machine))],
    silo_degassing: [...new Set(siloSpans.map((s) => s.siloNum))].sort((a, b) => a - b),
    waktu_proses: `${formatDT(roastingRows[0].Stamp, roastingRows[0].Stamp)} - ${formatDT(roastingRows[roastingRows.length - 1].Stamp, roastingRows[roastingRows.length - 1].Stamp)}`,
    raw_rows: roastingRows.slice(0, 300),
  } : null;

  const status = allBatches.length > 0 ? 'TRACED_TO_FG' : (roasting ? 'TRACED_TO_ROASTING' : (upbm ? 'TRACED_TO_UPBM' : 'OUTBOUND_NO_UPBM'));
  return {
    found: true, status,
    message: allBatches.length > 0
      ? `Berhasil melacak ${allBatches.length} batch produk jadi terdampak (terverifikasi sinkron dengan Backward).`
      : 'Data keluar/inload ditemukan, namun belum ada batch produk jadi yang terhubung di database.',
    input: { supplier: source.suppliers[0] || supplier, jenisKopi: normCoffee, rawJenisKopi: jenisKopi, tanggalMasuk, noPol: source.no_pol_list[0] || noPol, suratJalan },
    source, outbound, upbm, roasting, affected_batches: allBatches, anomalies,
    reconciliation: buildReconciliation(source, outbound, allBatches),
  };
}

module.exports = { getForwardTrace };
