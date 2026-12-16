const pool = require('../db');

function formatDmy(d) {
  if (!d) return null;
  const dt = new Date(d);
  if (isNaN(dt.getTime())) return String(d);
  const pad = n => String(n).padStart(2, '0');
  return `${pad(dt.getDate())}/${pad(dt.getMonth() + 1)}/${dt.getFullYear()}`;
}

function getCutoff(targetDate) {
  if (!targetDate) return new Date().toISOString().slice(0, 10) + ' 23:59:59';
  return `${String(targetDate).slice(0, 10)} 23:59:59`;
}

async function getWaterProcessFlow(tower, targetDate) {
  const isT2 = String(tower).includes('2');
  const tbl = isT2 ? 'pa_fwt_t2' : 'pa_fwt_t1';
  const cutoff = getCutoff(targetDate);
  const ymd = targetDate ? String(targetDate).slice(0, 10) : null;

  try {
    const [weeklyRows] = await pool.query(
      `SELECT * FROM \`${tbl}\` WHERE \`Tanggal & Waktu\` <= ? AND (\`Kesadahan*\` > 0 OR Noted LIKE ? OR \`Mangan\` > 0) ORDER BY \`Tanggal & Waktu\` DESC LIMIT 1`,
      [cutoff, '%mingguan%']
    );

    let [dailyRows] = [];
    if (ymd) {
      [dailyRows] = await pool.query(
        `SELECT * FROM \`${tbl}\` WHERE \`Tanggal & Waktu\` LIKE CONCAT(?, '%') ORDER BY \`Tanggal & Waktu\` ASC`,
        [ymd]
      );
    }
    if (!dailyRows || dailyRows.length === 0) {
      [dailyRows] = await pool.query(
        `SELECT * FROM \`${tbl}\` WHERE \`Tanggal & Waktu\` <= ? ORDER BY \`Tanggal & Waktu\` DESC LIMIT 24`,
        [cutoff]
      );
    }

    if (dailyRows.length === 0 && weeklyRows.length === 0) return null;
    const weeklyRow = weeklyRows[0] || dailyRows[0] || {};

    const activeDaily = dailyRows;

    let phSum = 0, phCount = 0, tdsSum = 0, tdsCount = 0, kekeruhanSum = 0, kekeruhanCount = 0;
    activeDaily.forEach(r => {
      const p = parseFloat(String(r.pH || '').replace(',', '.'));
      const t = parseFloat(String(r.TDS || '').replace(',', '.'));
      const k = parseFloat(String(r.Kekeruhan || '').replace(',', '.'));
      if (!isNaN(p) && p > 0) { phSum += p; phCount++; }
      if (!isNaN(t) && t > 0) { tdsSum += t; tdsCount++; }
      if (!isNaN(k)) { kekeruhanSum += k; kekeruhanCount++; }
    });

    const avgPh = phCount > 0 ? (Math.round((phSum / phCount) * 1000) / 1000).toFixed(3) : (weeklyRow.pH || '-');
    let avgTds = weeklyRow.TDS || '-';
    if (tdsCount > 0) {
      const rawTds = Math.round((tdsSum / tdsCount) * 100) / 100;
      avgTds = rawTds % 1 === 0 ? String(rawTds) : rawTds.toFixed(2);
    }
    const avgKekeruhan = kekeruhanCount > 0
      ? (kekeruhanSum / kekeruhanCount % 1 === 0 ? String(kekeruhanSum / kekeruhanCount) : (kekeruhanSum / kekeruhanCount).toFixed(2))
      : (weeklyRow.Kekeruhan !== null && weeklyRow.Kekeruhan !== undefined && String(weeklyRow.Kekeruhan).trim() !== '' ? String(weeklyRow.Kekeruhan) : '-');

    const weeklyDate = formatDmy(weeklyRow['Tanggal & Waktu']);
    const dailyDate = formatDmy(activeDaily[0]?.['Tanggal & Waktu']);
    const sampleDate = (weeklyDate && dailyDate && weeklyDate !== dailyDate)
      ? `${weeklyDate} dan ${dailyDate}`
      : (dailyDate || weeklyDate || '-');

    const parseNum = (val) => (val === null || val === undefined || String(val).trim() === '') ? '-' : String(val);
    const formatMicrobio = (val) => {
      if (val === null || val === undefined || String(val).trim() === '') return '-';
      const s = String(val).trim();
      if (s === '0') return '0 (Negatif)';
      return s.toLowerCase() === 'negatif' ? 'Negatif' : s;
    };

    return {
      waktu_analisa: sampleDate,
      ph: String(avgPh).replace('.', ','),
      tds: String(avgTds).replace('.', ','),
      kekeruhan: String(avgKekeruhan),
      kesadahan: parseNum(weeklyRow['Kesadahan*']),
      sisa_khlor: parseNum(weeklyRow['Sisa Khlor']),
      mangan: parseNum(weeklyRow.Mangan),
      besi: parseNum(weeklyRow.Besi),
      warna: parseNum(weeklyRow.Warna),
      aluminium: parseNum(weeklyRow.Aluminium),
      e_coli: formatMicrobio(weeklyRow['E. Coli']),
      total_coliform: formatMicrobio(weeklyRow['Total Coliform']),
      pic_pa: 'Data tidak ditemukan',
    };
  } catch (err) {
    console.error('getWaterProcessFlow error:', err.message);
    return null;
  }
}

module.exports = {
  getWaterProcessFlow
};

