const pool = require('../db');
const { TABLE_COLUMNS_MAP } = require('../tableConfig');
const { getTableSheetUrl } = require('../config/sheetConfig');
const { formatDT, uniqueJoin } = require('../utils/traceHelpers');

async function queryPrinterLabelWaktu(batch, tahun, tower) {
  const labelTable = tower === '1' ? 'printer_label_t1' : 'printer_label_t2';
  const batchInt = parseInt(String(batch || '').replace(/\D+/g, ''), 10);
  if (!Number.isInteger(batchInt) || batchInt <= 0) {
    return { table: labelTable, totalRows: 0, waktu_proses: 'Data tidak ditemukan', raw_rows: [] };
  }
  try {
    const [labelRows] = await pool.execute(
      `SELECT id, sheet_row, stamp, produk, shift, team, no_pallet, tanggal, batch_raw, no_karton, jam, status, keterangan
       FROM \`${labelTable}\`
       WHERE batch_num = ? AND YEAR(tanggal) = ?
       ORDER BY tanggal ASC, jam ASC, sheet_row ASC`,
      [batchInt, Number(tahun)]
    );
    if (!labelRows || labelRows.length === 0) {
      return { table: labelTable, totalRows: 0, waktu_proses: 'Data tidak ditemukan', raw_rows: [] };
    }
    const pFirst = labelRows[0];
    const pLast = labelRows[labelRows.length - 1];
    const pStart = formatDT(pFirst.tanggal || pFirst.stamp, pFirst.jam);
    const pEnd = formatDT(pLast.tanggal || pLast.stamp, pLast.jam);
    const waktuProses = (pStart && pEnd && pStart !== pEnd) ? `${pStart} - ${pEnd}` : (pStart || 'Data tidak ditemukan');
    return {
      table: labelTable,
      totalRows: labelRows.length,
      waktu_proses: waktuProses,
      sheetUrl: getTableSheetUrl(labelTable),
      raw_rows: labelRows.slice(0, 500),
    };
  } catch {
    return { table: labelTable, totalRows: 0, waktu_proses: 'Data tidak ditemukan', raw_rows: [] };
  }
}

async function getPackingFlow(batch, tahun, tower) {
  const packingTable = tower === '1' ? 'packing_tower_1' : 'packing_tower_2';
  try {
    let [rows] = await pool.execute(
      `SELECT * FROM \`${packingTable}\`
       WHERE batch = ? AND (YEAR(tanggal) = ? OR YEAR(stamp) = ?)
       ORDER BY tanggal ASC, waktu ASC`,
      [batch, tahun, tahun]
    );

    if (rows.length === 0) {
      return {
        error: `Tidak ada data di ${packingTable} untuk batch ${batch} tahun ${tahun}`,
        columns: TABLE_COLUMNS_MAP[packingTable] || [],
        raw_rows: [],
      };
    }

    const first = rows[0];
    const last = rows[rows.length - 1];
    const namaProduk = [...new Set(rows.map((r) => r.nama_produk).filter(Boolean))].join(', ');
    const totalOkBox = rows.reduce((sum, r) => sum + parseInt(r.ok_box || 0, 10), 0);
    const totalHoldBox = rows.reduce((sum, r) => sum + parseInt(r.hold_box || 0, 10), 0);
    const totalBoBox = rows.reduce((sum, r) => sum + parseInt(r.bo_box || 0, 10), 0);
    const totalBoKg = rows.reduce((sum, r) => sum + parseFloat(r.bo_kg || 0), 0);

    const kgPerBox = 30;
    const okOutputKg = totalOkBox * kgPerBox;
    const holdOutputKg = totalHoldBox * kgPerBox;
    const boOutputKg = totalBoKg > 0 ? totalBoKg : (totalBoBox * kgPerBox);

    const isHoldOnly = totalOkBox === 0 && totalHoldBox > 0 && totalBoBox === 0;
    const isBoOnly = totalOkBox === 0 && totalBoBox > 0 && totalHoldBox === 0;

    let totalOutputKg = 0;
    let outputStatus = 'OK';
    let totalOutputText = '';

    if (isHoldOnly) {
      totalOutputKg = holdOutputKg;
      outputStatus = 'HOLD';
      totalOutputText = `${totalHoldBox.toLocaleString()} Box Hold (${holdOutputKg.toLocaleString()} kg) — Status HOLD`;
    } else if (isBoOnly) {
      totalOutputKg = boOutputKg;
      outputStatus = 'BO';
      totalOutputText = `${totalBoBox.toLocaleString()} Box BO (${boOutputKg.toLocaleString()} kg) — Status BO`;
    } else if (totalOkBox === 0 && totalHoldBox > 0 && totalBoBox > 0) {
      totalOutputKg = holdOutputKg + boOutputKg;
      outputStatus = 'HOLD_BO';
      totalOutputText = `${totalHoldBox.toLocaleString()} Box Hold + ${totalBoBox.toLocaleString()} Box BO (${(holdOutputKg + boOutputKg).toLocaleString()} kg)`;
    } else {
      totalOutputKg = okOutputKg;
      outputStatus = (totalHoldBox > 0 && totalBoBox > 0)
        ? 'OK_PARTIAL_HOLD_BO'
        : (totalHoldBox > 0 ? 'OK_PARTIAL_HOLD' : (totalBoBox > 0 ? 'OK_PARTIAL_BO' : 'OK'));
      const parts = [`${totalOkBox.toLocaleString('id-ID')} Box (${okOutputKg.toLocaleString('id-ID')} kg)`];
      if (totalHoldBox > 0) {
        parts.push(`${totalHoldBox.toLocaleString('id-ID')} Box Hold${holdOutputKg > 0 ? ` (${holdOutputKg.toLocaleString('id-ID')} kg)` : ''}`);
      }
      if (totalBoBox > 0) {
        parts.push(`${totalBoBox.toLocaleString('id-ID')} Box BO${boOutputKg > 0 ? ` (${boOutputKg.toLocaleString('id-ID')} kg)` : ''}`);
      }
      totalOutputText = parts.join(' + ');
    }

    const validTemps = rows.map((r) => parseFloat(r.temp_ruang_packing)).filter((n) => !isNaN(n) && n > 0 && n < 60);
    const validRHs = rows.map((r) => parseFloat(r.rh_ruang_packing)).filter((n) => !isNaN(n) && n > 0 && n < 100);
    const avgTemp = validTemps.length ? (validTemps.reduce((a, b) => a + b, 0) / validTemps.length).toFixed(1) : null;
    const avgRH = validRHs.length ? Math.round(validRHs.reduce((a, b) => a + b, 0) / validRHs.length) : null;

    const validTempsTransit = rows.map((r) => parseFloat(r.temp_ruang_transit)).filter((n) => !isNaN(n) && n > 0 && n < 60);
    const validRHsTransit = rows.map((r) => parseFloat(r.rh_ruang_transit)).filter((n) => !isNaN(n) && n > 0 && n < 100);
    const avgTempTransit = validTempsTransit.length ? (validTempsTransit.reduce((a, b) => a + b, 0) / validTempsTransit.length).toFixed(1) : null;
    const avgRHTransit = validRHsTransit.length ? Math.round(validRHsTransit.reduce((a, b) => a + b, 0) / validRHsTransit.length) : null;

    const dehumidifier = [...new Set(rows.map((r) => r.kondisi_dehumidifier).filter(Boolean))].join(', ') || null;
    const ketList = [...new Set(rows.map((r) => r.keterangan).filter((v) => v && v !== '-' && v !== 'null'))];

    const labelInfo = await queryPrinterLabelWaktu(batch, tahun, tower);

    return {
      table: packingTable,
      totalRows: rows.length,
      tanggal: first.tanggal || first.stamp || null,
      waktu_proses: labelInfo.waktu_proses,
      printer_label: labelInfo,
      shift: uniqueJoin(rows.map((r) => r.shift)) || '-',
      team: uniqueJoin(rows.map((r) => r.team)) || '-',
      operator_packing: uniqueJoin(rows.map((r) => r.nama)) || '-',
      nama_produk: namaProduk || '-',
      pin: [...new Set(rows.map((r) => r.pin).filter(Boolean))].join(', ') || '-',
      ok_box: totalOkBox,
      hold_box: totalHoldBox,
      bo_box: totalBoBox,
      bo_kg: totalBoKg,
      output_status: outputStatus,
      hold_output_kg: holdOutputKg,
      bo_output_kg: boOutputKg,
      berat_box: `${kgPerBox} kg/box`,
      total_output: totalOutputText,
      total_output_kg: totalOutputKg,
      suhu_rh_packing: (avgTemp && avgRH) ? `${avgTemp}°C / ${avgRH}%` : '-',
      suhu_rh_transit: (avgTempTransit && avgRHTransit) ? `${avgTempTransit}°C / ${avgRHTransit}%` : '-',
      dehumidifier: dehumidifier || '-',
      abnormalitas: ketList.length ? ketList.join('; ') : 'tidak ada',
      columns: TABLE_COLUMNS_MAP[packingTable] || [],
      raw_rows: rows,
    };
  } catch (e) {
    return { error: e.message, columns: [], raw_rows: [] };
  }
}

module.exports = { getPackingFlow };
