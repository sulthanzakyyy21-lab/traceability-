const pool = require('../db');
const { TABLE_COLUMNS_MAP } = require('../tableConfig');

const NOT_FOUND = 'Data tidak ditemukan';

function formatDmy(val) {
  if (!val) return '';
  if (val instanceof Date && !isNaN(val)) {
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(val.getDate())}/${pad(val.getMonth() + 1)}/${val.getFullYear()}`;
  }
  const s = String(val).trim().split('T')[0].split(' ')[0];
  const p = s.split('-');
  return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : s;
}

function uniqueJoin(arr) {
  const seen = new Set();
  const out = [];
  for (const raw of arr || []) {
    const s = raw === null || raw === undefined ? '' : String(raw).trim();
    if (!s || s === '-' || seen.has(s)) continue;
    seen.add(s);
    out.push(s);
  }
  return out.join(', ');
}

function isReworkOrBoRow(r) {
  const status = String(r.status || '').trim().toUpperCase();
  const tujuan = String(r.tujuan || '').trim().toUpperCase();
  return status === 'BO' || tujuan === 'PRODUKSI' || tujuan.startsWith('TUANG ULANG');
}

function buildShipmentBreakdown(shippedRows) {
  const map = new Map();
  for (const r of shippedRows) {
    const tgl = formatDmy(r.tanggal_keluar) || '-';
    const sj = String(r.no_sj || '-').trim();
    const pol = String(r.no_pol || '-').trim();
    const tujuan = String(r.tujuan || '-').trim();
    const key = `${sj}|${tgl}|${pol}|${tujuan}`;
    if (!map.has(key)) {
      map.set(key, { no_sj: sj, tanggal_keluar: tgl, no_pol: pol, tujuan, jumlah_box: 0, berat_kg: 0, pallets: [] });
    }
    const g = map.get(key);
    g.jumlah_box += parseInt(r.jumlah_out_box || r.jumlah_in_box || 0, 10);
    g.berat_kg += parseFloat(r.berat_out_kg || r.berat_in_kg || 0);
    if (r.pallet) g.pallets.push(String(r.pallet).trim());
  }
  return Array.from(map.values()).map((g, idx) => ({
    no: idx + 1,
    no_sj: g.no_sj,
    tanggal_keluar: g.tanggal_keluar,
    no_pol: g.no_pol,
    tujuan: g.tujuan,
    jumlah_box: g.jumlah_box,
    berat_kg: Math.round(g.berat_kg * 100) / 100,
    pallets: uniqueJoin(g.pallets) || '-',
  }));
}

async function getDistribusiFlow(normalizedBatchFull, tahun) {
  try {
    const cleanBatch = String(normalizedBatchFull || '').trim().toUpperCase();
    if (!cleanBatch) return null;
    const cleanYear = parseInt(tahun, 10) || new Date().getFullYear();

    const [rows] = await pool.query(
      `SELECT * FROM \`fgw_distribusi\`
       WHERE UPPER(TRIM(\`batch\`)) = ?
         AND (\`tahun_produksi\` IS NULL OR \`tahun_produksi\` = ? OR YEAR(\`tanggal_produksi\`) = ?)
       ORDER BY (sheet_row IS NULL) ASC, sheet_row ASC, id ASC`,
      [cleanBatch, cleanYear, cleanYear]
    );
    if (!rows || rows.length === 0) return null;

    const reworkRows = rows.filter(isReworkOrBoRow);
    const distRows = rows.filter((r) => !isReworkOrBoRow(r));
    const shippedRows = distRows.filter((r) => String(r.stock || '').trim().toUpperCase() === 'HABIS');
    const availableRows = distRows.filter((r) => String(r.stock || '').trim().toUpperCase() !== 'HABIS');

    const reworkBox = reworkRows.reduce((s, r) => s + parseInt(r.jumlah_in_box || r.jumlah_out_box || 0, 10), 0);
    const reworkSj = uniqueJoin(reworkRows.map((r) => r.no_sj));
    const reworkTargets = uniqueJoin(reworkRows.map((r) => r.batch_rework));
    const reworkInfo = reworkRows.length > 0
      ? `${reworkBox} Box dipisahkan (BO/Rework ke Produksi${reworkSj ? ` • SJ: ${reworkSj}` : ''}${reworkTargets ? ` • Rework: ${reworkTargets}` : ''})`
      : '';

    const totalAvailBox = availableRows.reduce((s, r) => s + parseInt(r.sisa_box || r.jumlah_in_box || 0, 10), 0);
    const availGudang = uniqueJoin(availableRows.map((r) => (r.penyebaran ? `GBJ ${String(r.penyebaran).trim()}` : '')));
    const availRak = availableRows.map((r) => r.lokasi).filter(Boolean).map((v) => String(v).trim()).join(', ');
    const availPallet = availableRows.map((r) => r.pallet).filter(Boolean).map((v) => String(v).trim()).join(', ');

    const base = {
      table: 'fgw_distribusi',
      columns: TABLE_COLUMNS_MAP.fgw_distribusi || [],
      totalRows: rows.length,
      raw_rows: rows,
      no_coa: NOT_FOUND,
      verifikasi_kendaraan: NOT_FOUND,
      pic_qc: NOT_FOUND,
      rework_box: reworkBox,
      rework_sj: reworkSj,
      rework_targets: reworkTargets,
      rework_info: reworkInfo,
      rework_rows: reworkRows,
    };

    if (shippedRows.length > 0) {
      const totalShippedBox = shippedRows.reduce((s, r) => s + parseInt(r.jumlah_out_box || r.jumlah_in_box || 0, 10), 0);
      const rawShippedKg = shippedRows.reduce((s, r) => s + parseFloat(r.berat_out_kg || r.berat_in_kg || 0), 0);
      const totalShippedKg = rawShippedKg > 0 ? Math.round(rawShippedKg * 100) / 100 : (totalShippedBox * 30);
      const sisaStokInfo = availableRows.length > 0
        ? `${totalAvailBox} Box masih tersedia di ${availGudang || 'Gudang'} (Rak: ${availRak || '-'} | Pallet: ${availPallet || '-'})`
        : '';
      return {
        ...base,
        status_pengiriman: availableRows.length > 0 ? 'TERKIRIM_SEBAGIAN' : 'TERKIRIM_SEMUA',
        posisi_produk: 'Produk sudah dikirim',
        waktu_pengiriman: uniqueJoin(shippedRows.map((r) => formatDmy(r.tanggal_keluar))) || '-',
        no_sj: uniqueJoin(shippedRows.map((r) => r.no_sj)) || '-',
        no_truk: uniqueJoin(shippedRows.map((r) => r.no_pol)) || '-',
        jumlah: `${totalShippedBox} Box`,
        tujuan: uniqueJoin(shippedRows.map((r) => r.tujuan)) || '-',
        lokasi_gudang: '',
        nomer_rak: '',
        nomer_pallet: '',
        pic_fgw: '',
        total_box_terkirim: totalShippedBox,
        total_kg_terkirim: totalShippedKg,
        sisa_box: totalAvailBox,
        sisa_gudang: availGudang,
        sisa_rak: availRak,
        sisa_pallet: availPallet,
        sisa_stok_info: sisaStokInfo,
        shipment_breakdown: buildShipmentBreakdown(shippedRows),
      };
    }

    if (availableRows.length > 0) {
      return {
        ...base,
        status_pengiriman: 'BELUM_DIKIRIM',
        posisi_produk: uniqueJoin(availableRows.map((r) => r.penyebaran)) || '-',
        waktu_pengiriman: 'Belum dikirim',
        no_sj: '-',
        no_truk: '-',
        jumlah: `${totalAvailBox} Box`,
        tujuan: '-',
        lokasi_gudang: availGudang || '-',
        nomer_rak: availRak || '-',
        nomer_pallet: availPallet || '-',
        pic_fgw: NOT_FOUND,
        total_box_terkirim: 0,
        total_kg_terkirim: 0,
        sisa_box: totalAvailBox,
        sisa_stok_info: '',
        shipment_breakdown: [],
      };
    }

    return {
      ...base,
      status_pengiriman: 'REWORK_ONLY',
      posisi_produk: 'Dikembalikan ke Produksi (BO/Rework)',
      waktu_pengiriman: '-',
      no_sj: '-',
      no_truk: '-',
      jumlah: '0 Box',
      tujuan: '-',
      lokasi_gudang: '',
      nomer_rak: '',
      nomer_pallet: '',
      pic_fgw: NOT_FOUND,
      total_box_terkirim: 0,
      total_kg_terkirim: 0,
      sisa_box: 0,
      sisa_stok_info: '',
      shipment_breakdown: [],
    };
  } catch (err) {
    console.error('[Distribusi Service Error]:', err.message);
    return null;
  }
}

module.exports = { getDistribusiFlow, isReworkOrBoRow, buildShipmentBreakdown };
