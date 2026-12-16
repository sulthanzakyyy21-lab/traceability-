const pool = require('../db');
const { getWaterProcessFlow } = require('./paWaterService');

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

async function getLatestCip(tower, equipKeywords, targetDate) {
  const isT2 = String(tower).includes('2');
  const tbl = isT2 ? 'pa_cip_t2' : 'pa_cip_t1';
  const dateCol = isT2 ? 'Tanggal' : 'Tanggal & Waktu';
  const cutoff = getCutoff(targetDate);

  try {
    const [rows] = await pool.query(
      `SELECT * FROM \`${tbl}\` WHERE \`${dateCol}\` <= ? ORDER BY id DESC LIMIT 500`,
      [cutoff]
    );
    if (rows.length === 0) return null;

    const matched = rows.find(r => {
      const alat = (r.Peralatan || '').toLowerCase();
      return equipKeywords.some(kw => alat.includes(kw.toLowerCase()));
    });
    if (!matched) return null;

    return {
      tanggal: formatDmy(matched.Tanggal || matched['Tanggal & Waktu'] || matched.Stamp),
      alat: matched.Peralatan,
      ph_lab: matched['pH Lab'] || '-',
      conductivity: matched.Conductivity || '-',
      swab: (matched.Swab !== null && matched.Swab !== undefined && String(matched.Swab).trim() !== '') ? String(matched.Swab) : '-',
    };
  } catch (err) {
    console.error('getLatestCip error:', err.message);
    return null;
  }
}

async function getPaFlow(batch, tahun, tower, extractionDate, packingDate, dryerDate, evaporationDate) {
  const isT2 = String(tower).includes('2');
  const refDate = extractionDate || packingDate;
  const evapRefDate = evaporationDate || extractionDate;
  const dryerRefDate = dryerDate || extractionDate;
  const cutoff = getCutoff(refDate);

  const water = await getWaterProcessFlow(tower, extractionDate);
  const cipExt = await getLatestCip(tower, ['ekstrak', 'c01', 'flash tank', 'kolom c03', 'tank system'], extractionDate);
  const cipEvap = await getLatestCip(tower, ['evap', 'k1', 'k2', 'phe evap'], evapRefDate);
  const cipFinalTank = await getLatestCip(tower, ['final tank'], evapRefDate);
  const cipDryer = await getLatestCip(tower, ['dryer', 'sfb', 'chamber'], dryerRefDate);
  const cipRework = await getLatestCip(tower, ['rework'], extractionDate);

  const empTbl = isT2 ? 'pa_emp_t2' : 'pa_emp_t1';
  let empDate = null;
  try {
    const [empRows] = await pool.query(
      `SELECT Tanggal FROM \`${empTbl}\` WHERE Area = 'Packing' AND Tanggal <= ? ORDER BY Tanggal DESC, id DESC LIMIT 1`,
      [cutoff]
    );
    if (empRows.length > 0) empDate = formatDmy(empRows[0].Tanggal);
  } catch { }

  const abeTbl = isT2 ? 'pa_abe_t2' : 'pa_abe_t1';
  let abeDate = null;
  try {
    const [abeRows] = await pool.query(
      `SELECT Tanggal FROM \`${abeTbl}\` WHERE Area LIKE '%Packing%' AND Tanggal <= ? ORDER BY Tanggal DESC, id DESC LIMIT 1`,
      [cutoff]
    );
    if (abeRows.length > 0) abeDate = formatDmy(abeRows[0].Tanggal);
  } catch { }

  const { getSessionCipRows, getWaterProcessTable } = require('./paTableHelper');
  const { getExtractionCipChecklist } = require('./paCipChecklistService');
  const { getDryerCipChecklist, getPackingCopChecklist } = require('./paDryerPackingService');
  const { getEvaporatorCipChecklist } = require('./paEvaporatorCipService');
  const { getFinalTankCipChecklist } = require('./paFinalTankCipService');
  const { getEmpInternalChecklist, getEmpExternalChecklist } = require('./paEmpChecklistService');
  const { getAbeChecklist } = require('./paAbeChecklistService');
  const extCutoff = getCutoff(extractionDate);
  const waterTable = await getWaterProcessTable(tower, extCutoff, extractionDate);
  const extCipTable = await getSessionCipRows(tower, ['ekstrak', 'c01', 'flash tank', 'kolom c03', 'tank system', 'aroma', 'reboiler', 'hydrolis'], extCutoff, ['selang biru']);
  const dryerCipTable = await getSessionCipRows(tower, ['dryer', 'sfb', 'chamber', 'feed tank dryer', 'feed line'], extCutoff);
  const reworkCipTable = await getSessionCipRows(tower, ['rework'], extCutoff);
  const copTable = await getSessionCipRows(tower, ['cop hopper', 'sieveter', 'screw', 'weighing hopper'], cutoff);
  const extCipChecklist = await getExtractionCipChecklist(tower, extractionDate);
  const dryerCipChecklist = await getDryerCipChecklist(tower, dryerRefDate);
  const packingCopChecklist = await getPackingCopChecklist(tower, packingDate || dryerRefDate);
  const evapCipChecklist = await getEvaporatorCipChecklist(tower, evapRefDate);
  const ftCipChecklist = await getFinalTankCipChecklist(tower, evapRefDate);
  const empInternalChecklist = await getEmpInternalChecklist(tower, packingDate || cutoff);
  const empExternalChecklist = await getEmpExternalChecklist(tower, packingDate || cutoff);
  const abeChecklist = await getAbeChecklist(tower, packingDate || cutoff);

  const evapSummary = {
    tanggal: (evapCipChecklist?.latestCipDate && evapCipChecklist.latestCipDate !== '-') ? evapCipChecklist.latestCipDate : (cipEvap?.tanggal || '-'),
    konsentrasi_lye: '-', rinse: (evapCipChecklist?.recordedItems > 0 || cipEvap) ? 'OK' : '-', pic: '-'
  };

  const hasFtRinse = Boolean(ftCipChecklist?.items?.some(i => i.stage === 'Final Rinse' && i.status === 'OK'));
  const hasFtSwab = Boolean(ftCipChecklist?.items?.some(i => i.stage === 'Swab ATP' && i.status === 'OK'));
  const finalTankSummary = {
    tanggal: (ftCipChecklist?.latestCipDate && ftCipChecklist.latestCipDate !== '-') ? ftCipChecklist.latestCipDate : (cipFinalTank?.tanggal || '-'),
    konsentrasi_lye: '-',
    rinse: (hasFtRinse || cipFinalTank) ? 'OK' : '-',
    swab: (cipFinalTank?.swab && cipFinalTank.swab !== '-') ? String(cipFinalTank.swab) : (hasFtSwab ? 'OK' : '-'),
    pic: '-'
  };

  const copSwabVal = copTable?.rows?.find(r => r.Swab && String(r.Swab).trim() !== '' && String(r.Swab).trim() !== '-') ? String(copTable.rows.find(r => r.Swab).Swab) : null;
  const copSummary = {
    tanggal: (packingCopChecklist?.latestCipDate && packingCopChecklist.latestCipDate !== '-') ? packingCopChecklist.latestCipDate : (copTable?.rows?.[0] ? formatDmy(copTable.rows[0]['Tanggal & Waktu'] || copTable.rows[0].Stamp) : '-'),
    swab: copSwabVal || (packingCopChecklist?.recordedItems > 0 ? `${packingCopChecklist.recordedItems} Titik Terverifikasi` : 'Data tidak ditemukan di database'),
    pic: 'Data tidak ditemukan di database'
  };

  const formatTeamPic = (items) => {
    const teams = [...new Set((items || []).map(i => String(i.team || '').trim()).filter(v => v && v !== '-'))];
    return teams.length > 0 ? teams.map(t => (/^team/i.test(t) ? t : `Team ${t}`)).join(', ') : null;
  };
  const empIntPic = formatTeamPic(empInternalChecklist?.items);
  const empExtPic = formatTeamPic(empExternalChecklist?.items);
  const abeTeamPic = formatTeamPic(abeChecklist?.items);

  const empSummary = {
    internal_tanggal: empInternalChecklist?.sessionDate || (empDate || 'Data tidak ditemukan di database'),
    internal_hasil: empInternalChecklist?.items?.length > 0 ? `${empInternalChecklist.items.length} Titik Sampling Terverifikasi` : 'Data tidak ditemukan di database',
    internal_pic: empIntPic || 'Data tidak ditemukan di database',
    external_tanggal: empExternalChecklist?.sessionDate || 'Data tidak ditemukan di database',
    external_hasil: empExternalChecklist?.items?.length > 0 ? 'Titik sampling terverifikasi di DB' : 'Data tidak ditemukan di database',
    external_pic: empExtPic || 'Data tidak ditemukan di database',
    pic: empIntPic || empExtPic || 'Data tidak ditemukan di database'
  };

  const isAbeAllOk = abeChecklist?.items?.length > 0 && abeChecklist.items.every(it => it.status === 'Sesuai Standar');
  const abeSummary = {
    tanggal: abeChecklist?.sessionDate || (abeDate || 'Data tidak ditemukan di database'),
    hasil: abeChecklist?.items?.length > 0 ? (isAbeAllOk ? 'Sesuai Standar (≤1000 CFU/m³)' : 'Evaluasi Standar Mikrobiologi') : 'Data tidak ditemukan di database',
    pic: abeTeamPic || 'Data tidak ditemukan di database'
  };

  return {
    water,
    cip: { extraction: cipExt, evaporation: evapSummary, final_tank: finalTankSummary, dryer: cipDryer, rework: cipRework },
    cop: copSummary,
    emp: empSummary,
    abe: abeSummary,
    tables: { water: waterTable, extraction: extCipTable, dryer: dryerCipTable, rework: reworkCipTable, cop: copTable },
    extraction_cip_checklist: extCipChecklist,
    evaporator_cip_checklist: evapCipChecklist,
    final_tank_cip_checklist: ftCipChecklist,
    dryer_cip_checklist: dryerCipChecklist,
    packing_cop_checklist: packingCopChecklist,
    emp_internal_checklist: empInternalChecklist,
    emp_external_checklist: empExternalChecklist,
    abe_checklist: abeChecklist,
    env_swab_date: empDate, air_bacteria_date: abeChecklist?.sessionDate || abeDate || null,
  };
}

module.exports = { getPaFlow, getWaterProcessFlow, getLatestCip, getExtractionCipChecklist: require('./paCipChecklistService').getExtractionCipChecklist };

