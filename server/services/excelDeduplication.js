const pool = require('../db');

function normalizeVal(val) {
  if (val === null || val === undefined) return '';
  if (val instanceof Date) {
    let dObj = val;
    const hRaw = dObj.getHours(), miRaw = dObj.getMinutes(), sRaw = dObj.getSeconds();
    if (hRaw === 23 && miRaw >= 59 && sRaw >= 40) {
      dObj = new Date(dObj.getTime() + (60 - sRaw + 5) * 1000);
    }
    const pad = (n) => String(n).padStart(2, '0');
    const y = dObj.getFullYear(), mo = pad(dObj.getMonth() + 1), d = pad(dObj.getDate());
    const h = pad(dObj.getHours()), mi = pad(dObj.getMinutes()), s = pad(dObj.getSeconds());
    val = (h === '00' && mi === '00' && dObj.getSeconds() <= 15) ? `${y}-${mo}-${d}` : `${y}-${mo}-${d} ${h}:${mi}:${s}`;
  }
  let s = String(val).trim();
  if (s === '' || s === '-' || s === 'null' || s === 'undefined') return '';
  s = s.replace(/(\d)T(\d)/i, '$1 $2').replace(/\.000Z?$/i, '');
  if (s.includes('23:59:')) {
    const dt = new Date(s.replace(' ', 'T'));
    if (!isNaN(dt.getTime())) {
      const rolled = new Date(dt.getTime() + 60000);
      const pad = (n) => String(n).padStart(2, '0');
      s = `${rolled.getFullYear()}-${pad(rolled.getMonth() + 1)}-${pad(rolled.getDate())}`;
    }
  }
  const dm = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})(.*)$/);
  if (dm) {
    let p1 = parseInt(dm[1], 10), p2 = parseInt(dm[2], 10), yr = parseInt(dm[3], 10);
    const rest = dm[4] ? dm[4].trim() : '';
    const isMMDD = p1 <= 12 && p2 > 12;
    const day = isMMDD ? p2 : p1, month = isMMDD ? p1 : p2;
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      const pad = (n) => String(n).padStart(2, '0');
      s = rest ? `${yr}-${pad(month)}-${pad(day)} ${rest}` : `${yr}-${pad(month)}-${pad(day)}`;
    }
  }
  const timeMatch = s.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (timeMatch) {
    return `${timeMatch[1].padStart(2, '0')}:${timeMatch[2]}:${(timeMatch[3] || '00').padStart(2, '0')}`;
  }
  const numStr = s.replace(',', '.');
  if (/^-?\d+(\.\d+)?$/.test(numStr)) {
    const n = parseFloat(numStr);
    if (!isNaN(n)) return String(n);
  }
  return s.toLowerCase();
}

function buildSignature(row, columns) {
  if (Array.isArray(row)) {
    return row.map((v) => normalizeVal(v)).join('|||');
  }
  return columns.map((c) => normalizeVal(row[c])).join('|||');
}

function findKeyColIndex(columns) {
  const idIdx = columns.findIndex((c) => /^id(_no)?$/i.test(c.trim()));
  if (idIdx !== -1) return { idx: idIdx, type: 'id' };
  const bIdx = columns.findIndex((c) => /batch/i.test(c.trim()));
  if (bIdx !== -1) return { idx: bIdx, type: 'batch' };
  const sIdx = columns.findIndex((c) => /^stamp$/i.test(c.trim()));
  if (sIdx !== -1) return { idx: sIdx, type: 'stamp' };
  const dIdx = columns.findIndex((c) => /(tanggal|tgl|waktu|date)/i.test(c.trim()));
  if (dIdx !== -1) return { idx: dIdx, type: 'date' };
  return { idx: -1, type: 'none' };
}

async function filterExistingDbRows(tableName, columns, rowsToProcess) {
  if (!rowsToProcess || rowsToProcess.length === 0) {
    return { finalRows: [], dbDuplicates: 0 };
  }

  const { idx: keyIdx } = findKeyColIndex(columns);
  let whereClause = '';
  let whereParams = [];

  if (keyIdx !== -1) {
    const keyCol = columns[keyIdx];
    const keyVals = [...new Set(rowsToProcess.map((r) => r[keyIdx]).filter((v) => v !== null && v !== undefined && String(v).trim() !== ''))];
    const hasNull = rowsToProcess.some((r) => r[keyIdx] === null || r[keyIdx] === undefined || String(r[keyIdx]).trim() === '');

    if (keyVals.length > 0 && keyVals.length <= 1000) {
      const inSql = `\`${keyCol}\` IN (${keyVals.map(() => '?').join(', ')})`;
      whereClause = hasNull ? ` WHERE (${inSql} OR \`${keyCol}\` IS NULL OR \`${keyCol}\` = '')` : ` WHERE ${inSql}`;
      whereParams = keyVals;
    }
  }

  const escapedCols = columns.map((c) => `\`${c}\``).join(', ');
  // Jika whereClause tidak dibentuk, query seluruh tabel agar 100% aman dari duplikasi
  const querySql = `SELECT ${escapedCols} FROM \`${tableName}\`${whereClause}`;
  const [existingRows] = await pool.query(querySql, whereParams);

  if (!existingRows || existingRows.length === 0) {
    return { finalRows: rowsToProcess, dbDuplicates: 0 };
  }

  const existingSignatures = new Set();
  for (const er of existingRows) {
    existingSignatures.add(buildSignature(er, columns));
  }

  let dbDuplicates = 0;
  const finalRows = rowsToProcess.filter((r) => {
    const sig = buildSignature(r, columns);
    if (existingSignatures.has(sig)) {
      dbDuplicates++;
      return false;
    }
    return true;
  });

  return { finalRows, dbDuplicates };
}

module.exports = { filterExistingDbRows, normalizeVal, buildSignature };
