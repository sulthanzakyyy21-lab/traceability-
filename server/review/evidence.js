const { FLOW_PIC_BLOCKS } = require('./blockCatalog');
const {
  batchInfo,
  queryPacking,
  queryStdProd,
  queryReworkProd,
  queryDistribusi,
  queryQcTable,
  isVf2Row,
  resolveStageDates,
  safeQuery,
} = require('./evidenceHelpers');
const { queryPaEvidence } = require('./paEvidenceHelper');
const { queryUnmappedEvidence } = require('./upstreamEvidenceHelper');

async function evidence(conn, unit, { batch, tahun, tower }, memo = {}) {
  const b = batchInfo(batch, tahun, tower);
  const dates = await resolveStageDates(conn, b, tahun, memo);

  switch (unit.kind) {
    case 'fgw_distribusi':
      return queryDistribusi(conn, b, tahun);
    case 'prod_packing':
      return dates.packRows || queryPacking(conn, b, tahun);
    case 'prod_dryer':
      return queryStdProd(conn, `dryer_tower_${b.tw}`, b, tahun, 'Tanggal ASC, Waktu ASC');
    case 'prod_evap':
      return queryStdProd(conn, `evaporation_tower_${b.tw}`, b, tahun, 'Tanggal ASC, `Start Tank` ASC');
    case 'prod_extract':
      return dates.extRows || queryStdProd(conn, `extraction_tower_${b.tw}`, b, tahun, 'Tanggal ASC, `Start Extraction` ASC');
    case 'prod_rework':
      return queryReworkProd(conn, b, tahun);
    case 'qc_rework':
      return safeQuery(conn, `SELECT * FROM \`qc_rework_t${b.tw}\` WHERE UPPER(TRIM(\`Batch Finished Good\`)) = ? ORDER BY id ASC`, [b.full.toUpperCase()], `qc_rework_t${b.tw}`);
    case 'qc_packing': {
      const [dryer, mesh] = await Promise.all([
        queryQcTable(conn, `qc_dryer_t${b.tw}`, b, tahun),
        queryQcTable(conn, `qc_mesh_t${b.tw}`, b, tahun),
      ]);
      return [...dryer.filter((r) => !isVf2Row(r)), ...mesh];
    }
    case 'qc_dryer': {
      const [dryer, feed] = await Promise.all([
        queryQcTable(conn, `qc_dryer_t${b.tw}`, b, tahun),
        queryQcTable(conn, `qc_feed_tank_t${b.tw}`, b, tahun),
      ]);
      return [...dryer.filter(isVf2Row), ...feed];
    }
    case 'qc_evap': {
      const [evap, ft] = await Promise.all([
        queryQcTable(conn, `qc_evaporasi_t${b.tw}`, b, tahun),
        queryQcTable(conn, `qc_final_tank_t${b.tw}`, b, tahun),
      ]);
      return [...evap, ...ft];
    }
    case 'qc_extract': {
      const bases = ['qc_grinding', 'qc_tank_system', 'qc_pure_aroma', 'qc_hydro', 'qc_aroma'];
      const groups = await Promise.all(bases.map((base) => queryQcTable(conn, `${base}_t${b.tw}`, b, tahun)));
      return groups.flat();
    }
    case 'pa_packing':
    case 'pa_cip_rework':
    case 'pa_cip_dryer':
    case 'pa_cip_evap':
    case 'pa_cip_extract':
    case 'pa_water':
      return queryPaEvidence(conn, unit.kind, b.tw, dates, memo);
    case 'unmapped':
      return queryUnmappedEvidence(conn, unit.id, b, dates, memo);
    default:
      return [];
  }
}

module.exports = { units: FLOW_PIC_BLOCKS, evidence };
