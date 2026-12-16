function parseDate(val) {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'string' && val.startsWith('=')) return null;
  const num = typeof val === 'number' ? val : (typeof val === 'string' && /^\d+(\.\d+)?$/.test(val.trim()) ? parseFloat(val.trim()) : NaN);
  if (!isNaN(num)) {
    if (num >= 40000 && num <= 55000) {
      const d = new Date(Math.round((num - 25569) * 86400 * 1000));
      return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
    }
    return null;
  }
  const s = String(val).trim();
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) {
    let p1 = parseInt(m[1], 10), p2 = parseInt(m[2], 10), yr = parseInt(m[3], 10);
    if (yr < 2000 || yr > 2099) return null;
    const isMMDD = p1 <= 12 && p2 > 12;
    const d = isMMDD ? p2 : p1, mo = isMMDD ? p1 : p2;
    return `${yr}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) {
    const yr = parseInt(iso[1], 10);
    if (yr < 2000 || yr > 2099) return null;
    return `${iso[1]}-${iso[2]}-${iso[3]}`;
  }
  return null;
}

function parseTime(val) {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'string' && val.startsWith('=')) return null;
  const num = typeof val === 'number' ? val : (typeof val === 'string' && /^\d*\.?\d+$/.test(val.trim()) ? parseFloat(val.trim()) : NaN);
  if (!isNaN(num) && num >= 0 && num < 2) {
    const frac = num % 1;
    const totalSec = Math.round(frac * 86400);
    const h = Math.floor(totalSec / 3600) % 24;
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  const s = String(val).trim();
  const tm = s.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (tm) {
    const sec = tm[3] ? tm[3].padStart(2, '0') : '00';
    return `${tm[1].padStart(2, '0')}:${tm[2].padStart(2, '0')}:${sec}`;
  }
  return null;
}

function parseDateTime(val) {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'string' && val.startsWith('=')) return null;
  const num = typeof val === 'number' ? val : (typeof val === 'string' && /^\d+(\.\d+)?$/.test(val.trim()) ? parseFloat(val.trim()) : NaN);
  if (!isNaN(num)) {
    if (num >= 40000 && num <= 55000) {
      const dStr = parseDate(Math.floor(num));
      const tStr = parseTime(num - Math.floor(num)) || '00:00:00';
      return dStr ? `${dStr} ${tStr}` : null;
    }
    return null;
  }
  const s = String(val).trim();
  const d = parseDate(s);
  if (!d) return null;
  const t = parseTime(s) || '00:00:00';
  return `${d} ${t}`;
}

function parseNum(val) {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number') return isNaN(val) ? null : val;
  const s = String(val).trim();
  if (s === '' || s === '-') return null;
  if (s.startsWith('=')) {
    const expr = s.slice(1).trim().replace(/,/g, '.');
    if (/^[+-]?\d+(?:\.\d+)?(?:\s*[+-]\s*\d+(?:\.\d+)?)*$/.test(expr)) {
      const terms = expr.match(/[+-]?\s*\d+(?:\.\d+)?/g) || [];
      const sum = terms.reduce((acc, t) => acc + parseFloat(t.replace(/\s+/g, '')), 0);
      return Number.isFinite(sum) ? Math.round(sum * 10000) / 10000 : null;
    }
    return null;
  }
  const cleaned = s.replace(/\./g, '').replace(',', '.').replace(/[^0-9.-]/g, '');
  const n = parseFloat(cleaned);
  return isNaN(n) ? null : n;
}

function cleanStr(val) {
  if (val === null || val === undefined) return null;
  const s = String(val).trim();
  if (s === '' || s === '-' || s.startsWith('=')) return null;
  return s;
}

function mapProbatRow(row, ctx = null) {
  if (!row || row.length < 5) return null;
  let tanggal = parseDate(row[1]);
  const batch = cleanStr(row[4]);
  const start = parseTime(row[7]);
  if (tanggal && ctx) { ctx.pDate = tanggal; if (batch) ctx.pBatch = batch; }
  else if (!tanggal && batch && ctx?.pDate && batch === ctx.pBatch) { tanggal = ctx.pDate; }
  if (!tanggal || !batch || !start) return null;

  const stamp = parseDateTime(row[0]) || `${tanggal} ${start}`;
  const beratMatang = parseNum(row[25]);
  let sumMentah = 0;
  for (let i = 15; i <= 22; i++) {
    sumMentah += parseNum(row[i]) || 0;
  }
  let susut = cleanStr(row[28]);
  if (!susut && sumMentah > 0 && beratMatang !== null) {
    susut = (((beratMatang - sumMentah) / sumMentah) * 100).toFixed(2) + '%';
  }

  return [
    stamp, tanggal, cleanStr(row[2]), cleanStr(row[3]), batch, cleanStr(row[5]),
    cleanStr(row[6]), start, parseNum(row[8]), parseNum(row[9]), parseNum(row[10]),
    cleanStr(row[11]), cleanStr(row[12]), cleanStr(row[13]), parseTime(row[14]),
    parseNum(row[15]), parseNum(row[16]), parseNum(row[17]), parseNum(row[18]),
    parseNum(row[19]), parseNum(row[20]), parseNum(row[21]), parseNum(row[22]),
    cleanStr(row[23]), parseTime(row[24]), beratMatang, parseNum(row[26]),
    parseNum(row[27]), susut, cleanStr(row[29]), cleanStr(row[30]),
  ];
}

function mapScolariRow(row, ctx = null) {
  if (!row || row.length < 5) return null;
  let tanggal = parseDate(row[1]);
  const batch = cleanStr(row[4]);
  const start = parseTime(row[7]);
  if (tanggal && ctx) { ctx.pDate = tanggal; if (batch) ctx.pBatch = batch; }
  else if (!tanggal && batch && ctx?.pDate && batch === ctx.pBatch) { tanggal = ctx.pDate; }
  if (!tanggal || !batch || !start) return null;

  const stamp = parseDateTime(row[0]) || `${tanggal} ${start}`;
  const rMin = parseNum(row[8]);
  const rSec = parseNum(row[9]);
  const roastingTime = (rMin !== null && rSec !== null) ? String((rMin * 60) + rSec) : cleanStr(row[10]);

  const beratMatang = parseNum(row[27]);
  let sumMentah = 0;
  for (let i = 17; i <= 24; i++) {
    sumMentah += parseNum(row[i]) || 0;
  }
  let susut = cleanStr(row[28]);
  if (!susut && sumMentah > 0 && beratMatang !== null) {
    susut = (((beratMatang - sumMentah) / sumMentah) * 100).toFixed(2) + '%';
  }

  return [
    stamp, tanggal, cleanStr(row[2]), cleanStr(row[3]), batch, cleanStr(row[5]),
    cleanStr(row[6]), start, rMin, rSec, roastingTime, parseNum(row[11]),
    parseNum(row[12]), cleanStr(row[13]), cleanStr(row[14]), cleanStr(row[15]),
    parseTime(row[16]), parseNum(row[17]), parseNum(row[18]), parseNum(row[19]),
    parseNum(row[20]), parseNum(row[21]), parseNum(row[22]), parseNum(row[23]),
    parseNum(row[24]), cleanStr(row[25]), parseTime(row[26]), beratMatang,
    susut, cleanStr(row[29]), cleanStr(row[30]),
  ];
}

module.exports = {
  parseDate,
  parseTime,
  parseDateTime,
  parseNum,
  cleanStr,
  mapProbatRow,
  mapScolariRow,
};
