const pool = require('../db');

function formatDmy(d) {
  if (!d) return '-';
  const dt = new Date(d);
  if (isNaN(dt.getTime())) return String(d);
  const pad = n => String(n).padStart(2, '0');
  const dmy = `${pad(dt.getDate())}/${pad(dt.getMonth() + 1)}/${dt.getFullYear()}`;
  const hrs = pad(dt.getHours());
  const mins = pad(dt.getMinutes());
  return (hrs !== '00' || mins !== '00') ? `${dmy} ${hrs}:${mins}` : dmy;
}

function cleanStr(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

const EVAPORATOR_CHECKLIST = [
  { no: 1, item: 'Evap K1', floor: 'Lt. 2', swab: '-' },
  { no: 2, item: 'Evap K2', floor: 'Lt. 2', swab: '-' },
  { no: 3, item: 'Evap K3', floor: 'Lt. 2', swab: '-' },
  { no: 4, item: 'Evap K4', floor: 'Lt. 2', swab: '-' },
  { no: 5, item: 'PHE Evap', floor: 'Lt. 2', swab: '-' },
];

async function getEvaporatorCipChecklist(tower, targetDate) {
  const isT2 = String(tower).includes('2');
  const tbl = isT2 ? 'pa_cip_t2' : 'pa_cip_t1';
  const dateCol = isT2 ? 'Tanggal' : 'Tanggal & Waktu';
  const cutoff = targetDate
    ? `${String(targetDate).slice(0, 10)} 23:59:59`
    : new Date().toISOString().slice(0, 10) + ' 23:59:59';

  try {
    const [rows] = await pool.query(
      `SELECT * FROM \`${tbl}\` WHERE (COALESCE(\`Stamp\`, \`${dateCol}\`) <= ? OR \`${dateCol}\` <= ?) AND (LOWER(\`Peralatan\`) LIKE '%evap%' OR LOWER(\`Peralatan\`) LIKE '%phe%') ORDER BY COALESCE(\`Stamp\`, \`${dateCol}\`) DESC, id DESC`,
      [cutoff, cutoff]
    );

    const hasSwab = (v) => {
      if (v === null || v === undefined) return false;
      const s = String(v).trim();
      if (!s || s === '-' || s === '0') return false;
      const n = parseFloat(s.replace(',', '.'));
      return isNaN(n) ? true : n > 0;
    };
    const getRowDate = (r) => (!isT2 && r && r.Stamp) ? r.Stamp : (r[dateCol] || r.Stamp);

    let recordedCount = 0;
    const foundDates = [];
    const items = EVAPORATOR_CHECKLIST.map(def => {
      const matched = rows.filter(r => cleanStr(r.Peralatan) === cleanStr(def.item));
      const row = matched.find(r => parseFloat(r['pH Lab']) > 0 && parseFloat(r.Conductivity) > 0)
        || matched.find(r => parseFloat(r['pH Lab']) > 0 || parseFloat(r.Conductivity) > 0)
        || matched[0]
        || null;

      if (!row) {
        return {
          no: def.no,
          item: def.item,
          peralatan: def.item,
          floor: def.floor,
          tanggal: '-',
          teamGroup: '-',
          waktu: '-',
          waktuCip: '-',
          samplingKe: '-',
          visual: '-',
          phLab: '-',
          conductivity: '-',
          swabResult: '-',
          phInline: '-',
          verifikasiTangki: '-',
          status: 'Belum tercatat'
        };
      }

      recordedCount++;
      const timeVal = row.Waktu ? String(row.Waktu).slice(0, 5) : '';
      const datePart = formatDmy(getRowDate(row)).slice(0, 10);
      foundDates.push(datePart);

      return {
        no: def.no,
        item: def.item,
        peralatan: def.item,
        floor: def.floor,
        tanggal: datePart,
        teamGroup: '-',
        waktu: timeVal || '-',
        waktuCip: timeVal ? `${datePart} ${timeVal}` : datePart,
        samplingKe: '-',
        visual: '-',
        phLab: parseFloat(row['pH Lab']) > 0 ? String(row['pH Lab']) : '-',
        conductivity: parseFloat(row.Conductivity) > 0 ? String(row.Conductivity) : '-',
        swabResult: hasSwab(row.Swab) ? String(row.Swab) : '-',
        phInline: parseFloat(row['pH in line']) > 0 ? String(row['pH in line']) : '-',
        verifikasiTangki: '-',
        sheetRow: row.sheet_row || null,
        status: 'OK'
      };
    });

    const latestDatePart = foundDates.find(d => d && d !== '-') || '-';

    return {
      tower: isT2 ? 'Tower 2' : 'Tower 1',
      plantName: isT2 ? 'Plant 2' : 'Plant 1',
      tableName: tbl,
      totalItems: EVAPORATOR_CHECKLIST.length,
      recordedItems: recordedCount,
      latestCipDate: latestDatePart,
      averages: null,
      items
    };
  } catch (err) {
    console.error('getEvaporatorCipChecklist error:', err.message);
    return null;
  }
}

module.exports = {
  getEvaporatorCipChecklist,
  EVAPORATOR_CHECKLIST
};
