/**
 * Helper functions for QC formatting calculations.
 */

function pickColValue(row, colOrCols) {
  if (!row) return undefined;
  const cols = Array.isArray(colOrCols) ? colOrCols : [colOrCols];
  for (const c of cols) {
    if (row[c] !== undefined && row[c] !== null && String(row[c]).trim() !== '') {
      return row[c];
    }
  }
  return undefined;
}

function avg(arr, col, decimals = 2, trimZeros = false) {
  if (!arr || !arr.length) return '-';
  const nums = arr
    .map((r) => parseFloat(String(pickColValue(r, col)).replace(',', '.')))
    .filter((n) => !isNaN(n) && n > 0);
  if (!nums.length) return '-';
  const a = nums.reduce((s, x) => s + x, 0) / nums.length;
  const fixed = a.toFixed(decimals);
  return trimZeros ? String(parseFloat(fixed)) : fixed;
}

function getUniquePic(rows) {
  if (!rows || !rows.length) return '-';
  const pics = [...new Set(rows.map((r) => r['TTD'] || r['PIC']).filter((t) => t && t !== 'null' && String(t).trim() !== ''))];
  return pics.length ? pics.join(', ') : '-';
}

function getUniqueVal(rows, col, sep = ', ') {
  if (!rows || !rows.length) return '-';
  const vals = [...new Set(rows.map((r) => pickColValue(r, col)).filter((t) => t && t !== 'null' && String(t).trim() !== '' && String(t).trim() !== '0'))];
  return vals.length ? vals.join(sep) : '-';
}

function formatPerSiloMetric(perSilo, field, { dedupeText = false } = {}) {
  if (!Array.isArray(perSilo) || perSilo.length === 0) return '';
  if (perSilo.length === 1) return perSilo[0][field] || '-';
  const vals = perSilo.map((s) => String(s[field] ?? '-').trim() || '-');
  if (dedupeText) {
    const nonEmpty = [...new Set(vals.filter((v) => v !== '-'))];
    if (nonEmpty.length === 1) return nonEmpty[0];
    if (nonEmpty.length === 0) return '-';
  }
  const multiMachine = new Set(perSilo.map((s) => s.machine)).size > 1;
  return perSilo.map((s, idx) => `${multiMachine ? `${s.machine} ` : ''}S${s.silo}: ${vals[idx]}`).join(' | ');
}

function formatQcRoastingMap(perSilo) {
  if (!Array.isArray(perSilo) || perSilo.length === 0) {
    return {
      qc_roast_visual_fm: '', qc_roast_warna: '', qc_roast_kadar_air: '', qc_roast_ph: '',
      qc_roast_brix: '', qc_roast_wangi: '', qc_roast_asam: '', qc_roast_pahit: '',
      qc_roast_sepat: '', qc_roast_body: '', qc_roast_bau_asing: '', qc_roast_pic: '',
    };
  }
  const pics = [...new Set(
    perSilo.flatMap((s) => String(s.pic || '').split(',').map((p) => p.trim())).filter((p) => p && p !== '-')
  )];
  return {
    qc_roast_visual_fm: formatPerSiloMetric(perSilo, 'visual_fm', { dedupeText: true }),
    qc_roast_warna: formatPerSiloMetric(perSilo, 'warna'),
    qc_roast_kadar_air: formatPerSiloMetric(perSilo, 'kadar_air'),
    qc_roast_ph: formatPerSiloMetric(perSilo, 'ph'),
    qc_roast_brix: formatPerSiloMetric(perSilo, 'brix'),
    qc_roast_wangi: formatPerSiloMetric(perSilo, 'wangi'),
    qc_roast_asam: formatPerSiloMetric(perSilo, 'asam'),
    qc_roast_pahit: formatPerSiloMetric(perSilo, 'pahit'),
    qc_roast_sepat: formatPerSiloMetric(perSilo, 'sepat'),
    qc_roast_body: formatPerSiloMetric(perSilo, 'body'),
    qc_roast_bau_asing: formatPerSiloMetric(perSilo, 'bau_asing', { dedupeText: true }),
    qc_roast_pic: pics.length ? pics.join(', ') : '-',
  };
}

module.exports = { avg, getUniquePic, getUniqueVal, formatPerSiloMetric, formatQcRoastingMap };
