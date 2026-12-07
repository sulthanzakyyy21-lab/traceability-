const { safeQuery, toYmd } = require('./evidenceHelpers');

const EVAP_ITEMS = ['Evap K1', 'Evap K2', 'Evap K3', 'Evap K4', 'PHE Evap'];
const FT_T1 = ['Final Tank 1', 'Final Tank 2', 'Final Tank 3'];
const FT_T2 = ['Final Tank 100', 'Final Tank 200', 'Final Tank 300'];

const clean = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

function getCutoff(targetDate) {
  if (!targetDate) return new Date().toISOString().slice(0, 10) + ' 23:59:59';
  return `${String(targetDate).slice(0, 10)} 23:59:59`;
}

async function queryCipRows(conn, tw, cutoff, memo) {
  const key = `cip:${tw}:${cutoff}`;
  if (memo[key]) return memo[key];
  const tbl = `pa_cip_t${tw}`;
  const dateCol = String(tw) === '2' ? 'Tanggal' : 'Tanggal & Waktu';
  const rows = await safeQuery(
    conn,
    `SELECT * FROM \`${tbl}\` WHERE \`${dateCol}\` <= ? ORDER BY id DESC`,
    [cutoff],
    tbl,
    500
  );
  memo[key] = { rows, dateCol };
  return memo[key];
}

async function filterSessionCip(conn, tw, cutoff, equipKeywords, excludeKeywords, memo) {
  const { rows, dateCol } = await queryCipRows(conn, tw, cutoff, memo);
  const matchEquip = (r) => {
    const alat = String(r.Peralatan || '').toLowerCase();
    if (excludeKeywords.some((ex) => alat.includes(ex.toLowerCase()))) return false;
    return equipKeywords.some((kw) => alat.includes(kw.toLowerCase()));
  };
  const matched = rows.find(matchEquip);
  if (!matched) return [];
  const mTime = new Date(toYmd(matched[dateCol] || matched.Stamp)).getTime();
  return rows.filter((r) => {
    const dTime = new Date(toYmd(r[dateCol] || r.Stamp)).getTime();
    return matchEquip(r) && Math.abs(dTime - mTime) / 86400000 <= 1.5;
  });
}

async function queryEvapAndFtCip(conn, tw, cutoff, memo) {
  const { rows, dateCol } = await queryCipRows(conn, tw, cutoff, memo);
  const pickedIds = new Set();
  const out = [];
  const addUnique = (list) => list.forEach((r) => {
    if (!pickedIds.has(r.id)) { pickedIds.add(r.id); out.push(r); }
  });

  const evapAll = rows.filter((r) => EVAP_ITEMS.some((it) => clean(it) === clean(r.Peralatan)));
  if (evapAll.length > 0) {
    const t0 = new Date(evapAll[0].Stamp || evapAll[0][dateCol]).getTime();
    addUnique(evapAll.filter((r) => Math.abs(t0 - new Date(r.Stamp || r[dateCol]).getTime()) <= 36 * 3600 * 1000));
  }

  const ftDefs = (String(tw) === '2' ? FT_T2 : FT_T1).map(clean);
  const ftAll = rows.filter((r) => ftDefs.includes(clean(r.Peralatan)));
  const ftValid = ftAll.find((r) => parseFloat(r['pH Lab']) > 0 || parseFloat(r.Conductivity) > 0 || (r.Swab && r.Swab !== '0' && r.Swab !== ''));
  if (ftValid) {
    const t0 = new Date(ftValid.Stamp || ftValid[dateCol]).getTime();
    addUnique(ftAll.filter((r) => Math.abs(t0 - new Date(r.Stamp || r[dateCol]).getTime()) <= 48 * 3600 * 1000));
  }
  return out;
}

async function queryPaPacking(conn, tw, cutoff, memo) {
  const cop = await filterSessionCip(conn, tw, cutoff, ['cop hopper', 'sieveter', 'screw', 'weighing hopper'], [], memo);
  const emp = await safeQuery(conn, `SELECT * FROM \`pa_emp_t${tw}\` WHERE Area LIKE '%Packing%' AND Tanggal <= ? ORDER BY Tanggal DESC, id DESC`, [cutoff], `pa_emp_t${tw}`, 15);
  const abe = await safeQuery(conn, `SELECT * FROM \`pa_abe_t${tw}\` WHERE Area LIKE '%Packing%' AND Tanggal <= ? ORDER BY Tanggal DESC, id DESC`, [cutoff], `pa_abe_t${tw}`, 15);
  return [...cop, ...emp, ...abe];
}

async function queryPaWater(conn, tw, extractionDate) {
  const tbl = `pa_fwt_t${tw}`;
  const cutoff = getCutoff(extractionDate);
  const ymd = extractionDate ? toYmd(extractionDate) : String(cutoff).slice(0, 10);
  const weekly = await safeQuery(
    conn,
    `SELECT * FROM \`${tbl}\` WHERE \`Tanggal & Waktu\` <= ? AND (\`Kesadahan*\` > 0 OR Noted LIKE ? OR \`Mangan\` > 0) ORDER BY \`Tanggal & Waktu\` DESC`,
    [cutoff, '%mingguan%'],
    tbl,
    1
  );
  let daily = ymd
    ? await safeQuery(conn, `SELECT * FROM \`${tbl}\` WHERE \`Tanggal & Waktu\` LIKE CONCAT(?, '%') ORDER BY \`Tanggal & Waktu\` ASC`, [ymd], tbl)
    : [];
  if (daily.length === 0) {
    daily = await safeQuery(conn, `SELECT * FROM \`${tbl}\` WHERE \`Tanggal & Waktu\` <= ? ORDER BY \`Tanggal & Waktu\` DESC`, [cutoff], tbl, 12);
  }
  return [...weekly.map((r) => ({ Kategori: 'Uji Mingguan Lab', ...r })), ...daily.map((r) => ({ Kategori: 'Harian Ekstraksi', ...r }))];
}

async function queryPaEvidence(conn, kind, tw, dates, memo) {
  const extCutoff = getCutoff(dates.extractionDate);
  const packCutoff = getCutoff(dates.extractionDate || dates.packingDate);
  switch (kind) {
    case 'pa_packing': return queryPaPacking(conn, tw, packCutoff, memo);
    case 'pa_cip_rework': return filterSessionCip(conn, tw, extCutoff, ['rework'], [], memo);
    case 'pa_cip_dryer': return filterSessionCip(conn, tw, extCutoff, ['dryer', 'sfb', 'chamber', 'feed tank dryer', 'feed line'], [], memo);
    case 'pa_cip_evap': return queryEvapAndFtCip(conn, tw, extCutoff, memo);
    case 'pa_cip_extract': return filterSessionCip(conn, tw, extCutoff, ['ekstrak', 'c01', 'flash tank', 'kolom c03', 'tank system', 'aroma', 'reboiler', 'hydrolis'], ['selang biru'], memo);
    case 'pa_water': return queryPaWater(conn, tw, dates.extractionDate);
    default: return [];
  }
}

module.exports = { queryPaEvidence };
