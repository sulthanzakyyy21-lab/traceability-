const pool = require('../db');
const { parseBatch } = require('../utils/traceHelpers');
const { getPackingFlow } = require('./packingService');
const { getDistribusiFlow } = require('./distribusiService');

const NOT_FOUND = 'Data tidak ditemukan';

function summarizeSourceInbound(inboundRows, remainingInbound, normCoffee, tanggalMasuk, suratJalan) {
  const totalKg = Number(inboundRows.reduce((s, r) => s + (parseFloat(r.berat_netto) || 0), 0).toFixed(1));
  const remKg = Number(remainingInbound.reduce((s, r) => s + (parseFloat(r.berat_netto) || 0), 0).toFixed(1));
  const bySj = new Map();
  for (const r of inboundRows) {
    const sj = String(r.surat_jalan || '-').trim();
    if (!bySj.has(sj)) {
      bySj.set(sj, {
        surat_jalan: sj, tgl: r.tgl_dmy, supplier: r.supplier || NOT_FOUND,
        no_pol: r.no_pol || NOT_FOUND, jenis_kopi: r.jenis_kopi || normCoffee,
        palet_count: 0, total_kg: 0, kadar_air: r.kadar_air || NOT_FOUND,
        status_mutu: r.status_mutu || NOT_FOUND, pic_rmw: r.pic_rmw || NOT_FOUND,
      });
    }
    const g = bySj.get(sj);
    g.palet_count += 1;
    g.total_kg = Number((g.total_kg + (parseFloat(r.berat_netto) || 0)).toFixed(1));
  }
  const srList = inboundRows.map((r) => Number(r.sheet_row)).filter((n) => Number.isFinite(n) && n > 0);
  return {
    table: 'gbb_penerimaan', jenis_kopi: normCoffee, tanggal_masuk: tanggalMasuk,
    tanggal_dmy: inboundRows[0]?.tgl_dmy || tanggalMasuk, surat_jalan_filter: suratJalan || null,
    total_palets: inboundRows.length, total_kg: totalKg,
    remaining_palets: remainingInbound.length, remaining_kg: remKg,
    sheet_row_start: srList.length ? Math.min(...srList) : null,
    sheet_row_end: srList.length ? Math.max(...srList) : null,
    suppliers: [...new Set(inboundRows.map((r) => r.supplier).filter(Boolean))],
    no_pol_list: [...new Set(inboundRows.map((r) => r.no_pol).filter(Boolean))],
    pic_rmw: [...new Set(inboundRows.map((r) => r.pic_rmw).filter(Boolean))].join(', ') || NOT_FOUND,
    deliveries: Array.from(bySj.values()), remaining_rows: remainingInbound, raw_rows: inboundRows,
  };
}

function summarizeOutbound(outboundRows) {
  const byBstb = new Map();
  for (const r of outboundRows) {
    const key = `${r.id_permintaan || '-'}|${r.tgl_iso}|${r.shift_keluar || ''}`;
    if (!byBstb.has(key)) {
      byBstb.set(key, {
        id_permintaan: r.id_permintaan || NOT_FOUND, tanggal_keluar: r.tgl_keluar || r.tgl_iso,
        tgl_iso: r.tgl_iso, shift_keluar: r.shift_keluar || NOT_FOUND,
        palet_count: 0, kg_keluar: 0, palets: [],
      });
    }
    const g = byBstb.get(key);
    g.palet_count += 1;
    g.kg_keluar = Number((g.kg_keluar + (parseFloat(r.kg_keluar) || 0)).toFixed(1));
    if (r.no_palet) g.palets.push(String(r.no_palet).trim());
  }
  return {
    table: 'gbb_transaksi_keluar', total_palets: outboundRows.length,
    total_kg: Number(outboundRows.reduce((s, r) => s + (parseFloat(r.kg_keluar) || 0), 0).toFixed(1)),
    bstb_list: [...new Set(outboundRows.map((r) => r.id_permintaan).filter(Boolean))],
    groups: Array.from(byBstb.values()), raw_rows: outboundRows,
  };
}

async function findReworkCascadeBatches(primaryBatches, dbPool = pool) {
  if (!primaryBatches.length) return [];
  const primarySet = new Set(primaryBatches.map((b) => b.noBatchFull.toUpperCase()));
  const cascadeTargets = new Map();
  for (const pb of primaryBatches) {
    const [fgwRw] = await dbPool.query(
      `SELECT DISTINCT UPPER(TRIM(batch_rework)) AS target_batch FROM fgw_distribusi
       WHERE UPPER(TRIM(batch)) = ? AND batch_rework IS NOT NULL AND TRIM(batch_rework) <> ''`,
      [pb.noBatchFull.toUpperCase()]
    ).catch(() => [[]]);
    for (const r of fgwRw || []) {
      const tb = String(r.target_batch || '').trim();
      if (tb && !primarySet.has(tb) && !cascadeTargets.has(tb)) cascadeTargets.set(tb, pb.noBatchFull);
    }
    for (const qcTbl of ['qc_rework_t1', 'qc_rework_t2']) {
      const [qcRw] = await dbPool.query(
        `SELECT DISTINCT UPPER(TRIM(\`Batch Finished Good\`)) AS target_batch FROM \`${qcTbl}\`
         WHERE UPPER(COALESCE(Batch, '')) LIKE ? AND \`Batch Finished Good\` IS NOT NULL`,
        [`%${pb.noBatchFull.toUpperCase()}%`]
      ).catch(() => [[]]);
      for (const r of qcRw || []) {
        const tb = String(r.target_batch || '').trim();
        if (tb && !primarySet.has(tb) && !cascadeTargets.has(tb)) cascadeTargets.set(tb, pb.noBatchFull);
      }
    }
  }
  const parentDateMap = new Map(primaryBatches.map((b) => [b.noBatchFull.toUpperCase(), String(b.tanggal_produksi || '').slice(0, 10)]));
  const out = [];
  for (const [targetFull, parentBatch] of cascadeTargets.entries()) {
    const parsed = parseBatch(targetFull);
    const tower = targetFull.startsWith('B') ? '2' : '1';
    const tahun = parsed.tahun || new Date().getFullYear();
    const batch = parsed.batch || targetFull;
    const [pack, dist] = await Promise.all([getPackingFlow(batch, tahun, tower), getDistribusiFlow(targetFull, tahun)]);
    const targetDate = pack?.tanggal ? String(pack.tanggal).slice(0, 10) : '';
    const parentDate = parentDateMap.get(parentBatch.toUpperCase()) || '';
    if (targetDate && parentDate && /^\d{4}-\d{2}-\d{2}$/.test(targetDate) && /^\d{4}-\d{2}-\d{2}$/.test(parentDate) && targetDate < parentDate) continue;
    out.push({
      generation: 2, source_type: 'rework_cascade', parent_batch: parentBatch,
      noBatchFull: targetFull, batch, tahun, tower,
      blend_status: 'REWORK', other_sources: [`Rework dari ${parentBatch}`],
      nama_produk: pack?.nama_produk || NOT_FOUND, tanggal_produksi: pack?.tanggal || NOT_FOUND,
      waktu_extraction: '-', silo_degassing: '-', mesin_roasting: '-', silo_cell: '-', bstb_matched: [],
      ok_box: Number(pack?.ok_box || 0), hold_box: Number(pack?.hold_box || 0), bo_box: Number(pack?.bo_box || 0),
      total_output_text: pack?.total_output || NOT_FOUND, total_output_kg: Number(pack?.total_output_kg || 0),
      output_status: pack?.output_status || 'REWORK', mass_balance: null,
      evaporation_waktu: '-', dryer_waktu: '-', packing_waktu: pack?.waktu_proses || NOT_FOUND,
      distribusi: dist || null,
    });
  }
  return out;
}

function buildReconciliation(source, outbound, batches) {
  const shipmentMap = new Map();
  let totalOutputBox = 0, totalOutputKg = 0, totalShippedBox = 0, totalShippedKg = 0, totalSisaBox = 0, totalReworkBox = 0;
  for (const b of batches) {
    totalOutputBox += (b.ok_box || 0) + (b.hold_box || 0) + (b.bo_box || 0);
    totalOutputKg += b.total_output_kg || 0;
    const d = b.distribusi;
    if (!d) continue;
    totalShippedBox += Number(d.total_box_terkirim || 0);
    totalShippedKg += Number(d.total_kg_terkirim || 0);
    totalSisaBox += Number(d.sisa_box || 0);
    totalReworkBox += Number(d.rework_box || 0);
    for (const sh of d.shipment_breakdown || []) {
      const k = `${sh.no_sj}|${sh.tanggal_keluar}|${sh.no_pol}|${sh.tujuan}`;
      if (!shipmentMap.has(k)) shipmentMap.set(k, { ...sh, batches: [] });
      else {
        const g = shipmentMap.get(k);
        g.jumlah_box += sh.jumlah_box;
        g.berat_kg = Number((g.berat_kg + sh.berat_kg).toFixed(2));
      }
      if (!shipmentMap.get(k).batches.includes(b.noBatchFull)) shipmentMap.get(k).batches.push(b.noBatchFull);
    }
  }
  return {
    gbb_masuk_palets: source.total_palets, gbb_masuk_kg: source.total_kg,
    gbb_keluar_palets: outbound.total_palets, gbb_keluar_kg: outbound.total_kg,
    gbb_sisa_palets: source.remaining_palets, gbb_sisa_kg: source.remaining_kg,
    total_batches: batches.length, primary_batches: batches.filter((b) => b.generation === 1).length,
    rework_cascade_batches: batches.filter((b) => b.generation === 2).length,
    total_output_box: totalOutputBox, total_output_kg: Number(totalOutputKg.toFixed(1)),
    total_shipped_box: totalShippedBox, total_shipped_kg: Number(totalShippedKg.toFixed(1)),
    total_sisa_gbj_box: totalSisaBox, total_rework_box: totalReworkBox,
    shipments: Array.from(shipmentMap.values()),
  };
}

module.exports = {
  NOT_FOUND, summarizeSourceInbound, summarizeOutbound,
  findReworkCascadeBatches, buildReconciliation,
};
