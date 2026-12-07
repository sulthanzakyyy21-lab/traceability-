const pool = require('../db');
const { TABLE_COLUMNS_MAP } = require('../tableConfig');
const { uniqueJoin } = require('../utils/traceHelpers');

const fmtDmy = (v) => {
  if (!v) return '';
  if (v instanceof Date && !isNaN(v.getTime())) {
    const p = (n) => String(n).padStart(2, '0');
    return `${p(v.getDate())}/${p(v.getMonth() + 1)}/${v.getFullYear()}`;
  }
  const m = String(v).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : String(v);
};

const uniq = (arr, sep = '; ') => [...new Set(arr.map((v) => (v == null ? '' : String(v).trim())).filter((v) => v && v !== '-' && v !== 'null'))].join(sep);

async function getReworkFlow(batch, tahun, tower, normalizedBatchFull) {
  const isT1 = String(tower) === '1';
  const qcTbl = isT1 ? 'qc_rework_t1' : 'qc_rework_t2';
  const prodTbl = isT1 ? 'proses_rework_t1' : 'proses_rework_t2';

  const [qcRows] = await pool.query(
    `SELECT * FROM \`${qcTbl}\` WHERE UPPER(TRIM(\`Batch Finished Good\`)) = ? ORDER BY id ASC`,
    [String(normalizedBatchFull || '').toUpperCase()]
  );

  const cleanNumericBatch = String(batch || '').replace(/[^0-9A-Za-z]/g, '');
  const [prodRows] = await pool.query(
    `SELECT * FROM \`${prodTbl}\` WHERE (TRIM(batch) = ? OR TRIM(batch) = ?) AND YEAR(tanggal) = ? ORDER BY tanggal ASC, waktu ASC`,
    [String(batch || ''), cleanNumericBatch, Number(tahun)]
  );

  const [fgwRows] = await pool.query(
    `SELECT * FROM fgw_distribusi WHERE UPPER(TRIM(batch_rework)) = ? ORDER BY tanggal_keluar ASC, id ASC`,
    [String(normalizedBatchFull || '').toUpperCase()]
  );

  if (qcRows.length === 0 && prodRows.length === 0 && fgwRows.length === 0) return null;

  // 1. Produksi + Serah Terima GBJ
  const fgwBoxSum = fgwRows.reduce((s, r) => s + parseInt(r.jumlah_out_box || r.jumlah_in_box || 0, 10), 0);
  const prodKgSum = prodRows.reduce((s, r) => s + (parseFloat(r.total_penimbangan_kg) || 0), 0);
  const qcKgSum = qcRows.reduce((s, r) => s + (parseFloat(r['Total berat Bahan rework']) || 0), 0);
  const weightKg = prodKgSum > 0 ? prodKgSum : qcKgSum;
  const kartonCount = prodRows.reduce((s, r) => s + (r.no_karton ? String(r.no_karton).split(',').filter((x) => x.trim()).length : 0), 0);
  const boxCount = fgwBoxSum > 0 ? fgwBoxSum : kartonCount;

  const jumlahBoxText = boxCount > 0 && weightKg > 0
    ? `${boxCount} box (${Math.round(weightKg).toLocaleString('id-ID')} kg)`
    : (boxCount > 0 ? `${boxCount} box` : (weightKg > 0 ? `${Math.round(weightKg).toLocaleString('id-ID')} kg` : ''));

  const tglSerah = uniq(fgwRows.map((r) => fmtDmy(r.tanggal_keluar)), ' & ');
  const sjSerah = uniq(fgwRows.map((r) => r.no_sj), ', ');
  const tglSerahDisplay = tglSerah ? (sjSerah ? `${tglSerah} (SJ: ${sjSerah})` : tglSerah) : '';

  const splitList = (v) => String(v || '').split(/[;,]+/).map((x) => x.trim()).filter((x) => x && x !== '-');
  const pairedIdentitas = [];
  for (const r of qcRows) {
    const bList = splitList(r['Bahan Rework'] || r['Produk']);
    const btList = splitList(r.Batch);
    const pList = splitList(r['No Pack']);
    const n = Math.max(bList.length, btList.length, 1);
    for (let i = 0; i < n; i++) {
      const item = [bList[i] || bList[0], btList[i] || btList[0], n === 1 ? pList.join(',') : (pList[i] || '')].filter(Boolean).join(' • ');
      if (item && !pairedIdentitas.includes(`(${item})`)) pairedIdentitas.push(`(${item})`);
    }
  }
  if (pairedIdentitas.length === 0) {
    const fb = [uniq(fgwRows.map((r) => r.batch), ', '), uniq(prodRows.map((r) => r.no_karton), ', ')].filter(Boolean).join(' • ');
    if (fb) pairedIdentitas.push(`(${fb})`);
  }

  const waktuRuns = prodRows.map((r) => {
    const d = fmtDmy(r.tanggal);
    const st = String(r.waktu_start_proses || r.waktu || '').slice(0, 5);
    const sp = String(r.waktu_stop_proses || '').slice(0, 5);
    return d && st && sp ? `${d} ${st} - ${sp}` : (d && st ? `${d} ${st}` : d);
  }).filter(Boolean);

  const formulaRaw = uniq(qcRows.map((r) => r.Formula)) || uniq(prodRows.map((r) => r.formula ? `${r.formula}%` : ''));
  const levelRaw = uniq(qcRows.map((r) => r['Level Rework'])) || uniq(prodRows.map((r) => r.jumlah_masakan));
  const transferRaw = uniq(qcRows.map((r) => r['Transfer ke-'])) || uniq(prodRows.map((r) => r.transfer_ke));

  return {
    table: prodTbl,
    columns: TABLE_COLUMNS_MAP[prodTbl] || [],
    raw_rows: prodRows,
    fgw_rows: fgwRows,
    jumlah_box: jumlahBoxText,
    tgl_serah_terima: tglSerahDisplay,
    identitas: pairedIdentitas.join(', '),
    waktu_proses: uniq(waktuRuns, ' & '),
    lokasi: isT1 ? 'Tower 1' : 'Tower 2',
    formula: formulaRaw,
    target_ts: uniq(qcRows.map((r) => r['Target TS'])),
    level_tank: levelRaw,
    transfer_ke: transferRaw,
    abnormalitas: prodRows.length > 0 || qcRows.length > 0 ? 'tidak ada' : '',
    operator: uniqueJoin(prodRows.map((r) => r.nama)) || '',

    // 2. QC Analisa Rework (QF/PDQC/QC/016)
    qc_table: qcTbl,
    qc_columns: TABLE_COLUMNS_MAP[qcTbl] || [],
    qc_raw_rows: qcRows,
    qc_verifikasi: uniq(qcRows.map((r) => r.Verifikasi)),
    qc_visual_fm: uniq(qcRows.map((r) => r['Visual / Foreign Matter'])),
    qc_brix_ts: uniq(qcRows.map((r) => r['Brix (°brix) / TS (%)'])),
    qc_viskositas: uniq(qcRows.map((r) => r['Viscosity (cP)'])),
    qc_density: uniq(qcRows.map((r) => r['Density (g/L)'])),
    qc_screening: uniq(qcRows.map((r) => r['Screening Test'])),
    qc_wangi: uniq(qcRows.map((r) => r['Cuptest Wangi'])),
    qc_pahit: uniq(qcRows.map((r) => r['Cuptest Pahit'])),
    qc_asam: uniq(qcRows.map((r) => r['Cuptest Asam'])),
    qc_status: uniq(qcRows.map((r) => r.Status)),
    qc_pic: uniqueJoin(qcRows.map((r) => r['Dianalisa Oleh'] || r['Di Analisa Oleh'])) || '',
  };
}

module.exports = { getReworkFlow };
