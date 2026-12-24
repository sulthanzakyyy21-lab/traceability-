const pool = require('../db');
const { PROD_TABLE_MAP, QC_TABLES_BY_TOWER, PA_TABLE_METADATA } = require('../config/sheetConfig');
const { updateLiveSyncProgress, getLiveSyncProgress } = require('./googleSheetStatusService');

function computeExpectedSyncCount(division = 'all', tower = 'all') {
  const activeTower = String(tower).toLowerCase();
  let count = 0;
  if (division === 'all' || division === 'produksi') {
    for (const [tblKey, cfg] of Object.entries(PROD_TABLE_MAP)) {
      if (tblKey === 'upbm_data_kopi_mentah' || tblKey === 'upbm_pengisian_silo') continue;
      if (activeTower === '1' && cfg.tower !== 'Tower 1') continue;
      if (activeTower === '2' && cfg.tower !== 'Tower 2') continue;
      if ((activeTower === 'non-tower' || activeTower === 'nontower') && cfg.tower !== 'Non-Tower') continue;
      count++;
    }
  }
  if (division === 'all' || division === 'qc') {
    const towers = (activeTower === 'all' || activeTower === 'both') ? ['1', '2'] : ((activeTower === '1' || activeTower === '2') ? [activeTower] : []);
    for (const t of towers) count += (QC_TABLES_BY_TOWER[t] || []).length;
    if (['all', 'both', 'non-tower', 'nontower'].includes(activeTower) || division === 'qc') count += 4;
  }
  if (division === 'all' || division === 'pa') {
    for (const meta of Object.values(PA_TABLE_METADATA)) {
      if (tower === 'all' || tower === 'both') count++;
      else if (tower === '1' && meta.tower === 'Tower 1') count++;
      else if (tower === '2' && meta.tower === 'Tower 2') count++;
    }
  }
  if (division === 'all' || division === 'rmw') {
    if (['all', 'both', 'non-tower', 'nontower'].includes(activeTower) || division === 'rmw') count += 4;
  }
  return Math.max(count, 1);
}

function reportSyncTableStart(tableName, label, division) {
  updateLiveSyncProgress({
    currentTable: tableName,
    currentLabel: label || tableName,
    currentDivision: division,
  });
}

function reportSyncTableDone(importedDelta = 0, duplicatesDelta = 0) {
  const cur = getLiveSyncProgress();
  updateLiveSyncProgress({
    completedCount: (cur.completedCount || 0) + 1,
    totalImported: (cur.totalImported || 0) + (Number(importedDelta) || 0),
    totalDuplicates: (cur.totalDuplicates || 0) + (Number(duplicatesDelta) || 0),
  });
}

async function hasEmptyTablesInScope(division, tower) {
  try {
    const activeTower = String(tower).toLowerCase();
    if (division === 'all' || division === 'produksi') {
      for (const [tblKey, config] of Object.entries(PROD_TABLE_MAP)) {
        if (activeTower === '1' && config.tower !== 'Tower 1' && config.tower !== 'Non-Tower') continue;
        if (activeTower === '2' && config.tower !== 'Tower 2' && config.tower !== 'Non-Tower') continue;
        if ((activeTower === 'non-tower' || activeTower === 'nontower') && config.tower !== 'Non-Tower') continue;
        const [r] = await pool.query(`SELECT 1 FROM \`${tblKey}\` LIMIT 1`);
        if (r.length === 0) return true;
      }
    }
    if (division === 'all' || division === 'qc') {
      const towers = (activeTower === 'all' || activeTower === 'both') ? ['1', '2'] : ((activeTower === '1' || activeTower === '2') ? [activeTower] : []);
      for (const t of towers) {
        for (const tbl of (QC_TABLES_BY_TOWER[t] || [])) {
          const [r] = await pool.query(`SELECT 1 FROM \`${tbl}\` LIMIT 1`);
          if (r.length === 0) return true;
        }
      }
      if (['all', 'both', 'non-tower', 'nontower'].includes(activeTower) || division === 'qc') {
        for (const ntQc of ['qc_bkm', 'qc_roasting_probat', 'qc_roasting_scolari_1', 'qc_roasting_scolari_2']) {
          const [r] = await pool.query(`SELECT 1 FROM \`${ntQc}\` LIMIT 1`);
          if (r.length === 0) return true;
        }
      }
    }
    if (division === 'all' || division === 'pa') {
      for (const [tblKey, config] of Object.entries(PA_TABLE_METADATA)) {
        if (activeTower === '1' && config.tower !== 'Tower 1') continue;
        if (activeTower === '2' && config.tower !== 'Tower 2') continue;
        const [r] = await pool.query(`SELECT 1 FROM \`${tblKey}\` LIMIT 1`);
        if (r.length === 0) return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}

module.exports = {
  hasEmptyTablesInScope,
  computeExpectedSyncCount,
  reportSyncTableStart,
  reportSyncTableDone,
};
