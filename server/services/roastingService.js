const pool = require('../db');
const { TABLE_COLUMNS_MAP } = require('../tableConfig');
const { formatDT, uniqueJoin } = require('../utils/traceHelpers');
const { selectBestRoastingMachines } = require('../utils/roastingFilterHelper');
const { computeMassBalance } = require('../utils/transferKopiHelper');
const { enrichUpbmRowsWithLot } = require('./upbmLotEnricher');
const { toIsoDate, selectUpbmCyclesForRoasting, formatUpbmInloadTime } = require('../utils/upbmSelectionHelper');

async function getRoastingFlow(siloNumbers, extractionStartStr, totalOutputVal, packingOutputKg, batch, options = {}) {
  if (!siloNumbers || siloNumbers.length === 0 || !extractionStartStr) {
    return { roasting: { error: 'Tidak ada data silo degassing dari extraction untuk melacak roasting.' }, upbm: null, mass_balance: null };
  }

  try {
    const siloPlaceholders = siloNumbers.map(() => '?').join(', ');
    const roastingTables = [
      { name: 'roasting_probat', machine: 'PRB', machineName: 'Probat' },
      { name: 'roasting_scolari_1', machine: 'SCL 1', machineName: 'Scolari 1' },
      { name: 'roasting_scolari_2', machine: 'SCL 2', machineName: 'Scolari 2' },
    ];

    const candidates = await Promise.all(roastingTables.map(async (t) => {
      const [rows48] = await pool.query(
        `SELECT * FROM \`${t.name}\` WHERE CAST(\`Silo Degassing\` AS UNSIGNED) IN (${siloPlaceholders})
         AND Stamp >= DATE_SUB(?, INTERVAL 48 HOUR) AND Stamp <= ? ORDER BY Stamp ASC`,
        [...siloNumbers, extractionStartStr, extractionStartStr]
      );
      return { ...t, rows48, rows96: [] };
    }));

    const found48Silos = new Set(candidates.flatMap((c) => c.rows48.map((r) => parseInt(String(r['Silo Degassing'] || '').replace(/\D+/g, ''), 10))));
    const missingSilos = siloNumbers.filter((s) => !found48Silos.has(Number(s)));
    if (missingSilos.length > 0) {
      const mPh = missingSilos.map(() => '?').join(', ');
      await Promise.all(candidates.map(async (c) => {
        const [rows96] = await pool.query(
          `SELECT * FROM \`${c.name}\` WHERE CAST(\`Silo Degassing\` AS UNSIGNED) IN (${mPh})
           AND Stamp >= DATE_SUB(?, INTERVAL 96 HOUR) AND Stamp <= ? ORDER BY Stamp ASC`,
          [...missingSilos, extractionStartStr, extractionStartStr]
        );
        c.rows96 = rows96;
      }));
    }

    const { combinedRows: roastRows, machineTables: rawMachineTables } = selectBestRoastingMachines(siloNumbers, candidates);
    const machineTables = rawMachineTables.map((m) => ({
      ...m,
      columns: TABLE_COLUMNS_MAP[m.table] || TABLE_COLUMNS_MAP['roasting_probat'] || [],
    }));
    const matchedMachine = machineTables.map((m) => m.machine).join(' & ') || 'PRB';
    const matchedTable = machineTables[0]?.table || 'roasting_probat';

    if (roastRows.length === 0) {
      return {
        roasting: { error: `Tidak ada data roasting untuk silo [${siloNumbers.join(', ')}] sebelum ${extractionStartStr} di database MySQL.`, columns: TABLE_COLUMNS_MAP['roasting_probat'] || [], raw_rows: [] },
        upbm: null, mass_balance: null,
      };
    }

    const first = roastRows[0];
    const last = roastRows[roastRows.length - 1];
    const modeGoreng = [...new Set(roastRows.map((r) => r['Mode Goreng']).filter(Boolean))];
    const jenisKopi = [...new Set(roastRows.map((r) => r['Jenis Kopi Mentah']).filter(Boolean))];

    const siloCellCols = ['SiloCell 1', 'SiloCell 2', 'SiloCell 3', 'SiloCell 4', 'SiloCell 5', 'SiloCell 6', 'SiloCell 7', 'SiloCell 8'];
    const usedSiloCells = [];
    let totalKopiMentah = 0, totalKopiMatang = 0;
    roastRows.forEach((r) => {
      siloCellCols.forEach((cellCol, idx) => {
        const v = parseFloat(String(r[cellCol] || '').replace(',', '.'));
        if (!isNaN(v) && v > 0) {
          const cellNum = idx + 1;
          if (!usedSiloCells.includes(cellNum)) usedSiloCells.push(cellNum);
          totalKopiMentah += v;
        }
      });
      const v = parseFloat(String(r['berat kopi matang'] || '').replace(',', '.'));
      if (!isNaN(v)) totalKopiMatang += v;
    });

    const siloCellDisplay = usedSiloCells.length > 1
      ? usedSiloCells.slice(0, -1).join(', ') + ' & ' + usedSiloCells[usedSiloCells.length - 1]
      : (usedSiloCells.length === 1 ? String(usedSiloCells[0]) : null);

    const roasting = {
      table: matchedTable, totalRows: roastRows.length,
      tanggal: first.Tanggal ? String(first.Tanggal).split('T')[0].split(' ')[0] : (first.Stamp ? String(first.Stamp).split(' ')[0] : null),
      waktu_proses: `${formatDT(first.Stamp, first.Stamp)} - ${formatDT(last.Stamp, last.Stamp)}`,
      mesin_goreng: matchedMachine, jenis_kopi_goreng: modeGoreng.join(', ') || null,
      silo_degassing: siloNumbers.join(' & '), jumlah_batch: roastRows.length,
      operator_produksi: uniqueJoin(roastRows.map((r) => r['Nama Petugas']), ', ') || 'Data tidak ditemukan',
      jenis_biji_mentah: jenisKopi.join(', ') || null, silo_cell_terpakai: siloCellDisplay || null,
      total_kopi_mentah_kg: null, total_kopi_matang_kg: null, yield_roasting: '', yield_roasting_num: null,
      columns: TABLE_COLUMNS_MAP[matchedTable] || TABLE_COLUMNS_MAP['roasting_probat'] || [], raw_rows: roastRows,
      machine_tables: machineTables,
    };

    // UPBM data derived pure from MySQL tables (upbm_pengisian_silo)
    let upbmInloadTime = null, upbmPalets = [], upbmRawRows = [];
    const paletShiftMap = {};

    if (usedSiloCells.length > 0) {
      try {
        const firstRoastDateStr = toIsoDate(roastRows[0].Tanggal || roastRows[0].Stamp);
        const lastRoastDateStr = toIsoDate(roastRows[roastRows.length - 1].Tanggal || roastRows[roastRows.length - 1].Stamp) || firstRoastDateStr;

        const [candidateUpbm] = await pool.query(
          `SELECT * FROM upbm_pengisian_silo
           WHERE silo_cell IN (?)
             AND tanggal_inload >= DATE_SUB(DATE(?), INTERVAL 3 DAY)
             AND tanggal_inload <= DATE(?)
           ORDER BY tanggal_inload ASC, jam_mulai ASC, id ASC`,
          [usedSiloCells, firstRoastDateStr, lastRoastDateStr]
        );

        const psRows = selectUpbmCyclesForRoasting(roastRows, candidateUpbm);
        if (psRows.length > 0) {
          upbmRawRows = await enrichUpbmRowsWithLot(psRows, pool.promise ? pool.promise() : pool);
          upbmPalets = [...new Set(psRows.map((p) => p.no_palet).filter(Boolean))];
          const formatDmy = (iso) => { const p = String(iso || '').split('-'); return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : iso; };
          psRows.forEach((r) => {
            if (r.no_palet) {
              const k = `${formatDmy(toIsoDate(r.tanggal_inload))} ${r.shift || ''}`.trim();
              if (!paletShiftMap[r.no_palet]) paletShiftMap[r.no_palet] = [];
              if (!paletShiftMap[r.no_palet].includes(k)) paletShiftMap[r.no_palet].push(k);
            }
          });
          upbmInloadTime = formatUpbmInloadTime(psRows);
        }
      } catch (_) {}
    }

    const notFound = 'Data tidak ditemukan';
    // Tabel UPBM MySQL hanya menyimpan shift/team, bukan nama operator
    const upbmOps = notFound;
    const upbmTotalDisplay = '-'; // Sesuai instruksi audit, dikosongkan karena nilai sama dengan Mass Balance

    // Abnormalitas UPBM: jika tidak ada kecacatan nyata di proses pengisian silo, isi 'tidak ada'
    const hasUpbmDefect = upbmRawRows.some((r) => {
      const k = String(r.keterangan || '').trim().toLowerCase();
      return k && !['ok', 'pass', 'tidak ada', 'manual'].includes(k) && !k.startsWith('total silo cell') && k !== 'split';
    });
    const upbmAbnorm = hasUpbmDefect
      ? upbmRawRows.map((r) => r.keterangan).filter(Boolean).join('; ')
      : 'tidak ada';

    const upbm = {
      waktu_inload: upbmInloadTime || notFound, bstb: notFound, nomor_bstb: notFound, pic_qc: notFound,
      jenis_biji: jenisKopi.join(', ') || notFound, jenis_biji_kopi_mentah: jenisKopi.join(', ') || notFound,
      silo_cell: siloCellDisplay || notFound, disposisi: upbmRawRows.length > 0 ? '100%' : notFound,
      total_biji: upbmTotalDisplay, total_kopi_mentah_dipakai: upbmTotalDisplay,
      abnormalitas: upbmAbnorm, catatan_abnormalitas: upbmAbnorm, operator: upbmOps, operator_produksi: upbmOps,
      palets: upbmPalets, paletShiftMap, raw_rows: upbmRawRows,
    };

    const mass_balance = await computeMassBalance({
      siloNumbers, extractionStartStr,
      extractionEndStr: options.extractionEndStr || extractionStartStr,
      tower: options.tower,
      totalKopiMentahRoasting: totalKopiMentah,
      totalKopiMatangRoasting: totalKopiMatang,
      packingOutputKg,
    });
    if (mass_balance) {
      Object.assign(roasting, {
        total_kopi_mentah_kg: mass_balance.total_kopi_mentah_kg,
        total_kopi_matang_kg: mass_balance.total_kopi_goreng_transfer_kg,
        yield_roasting: mass_balance.yield_roasting,
        yield_roasting_num: mass_balance.yield_roasting_num,
      });
    }

    return { roasting, upbm, mass_balance };
  } catch (e) {
    return { roasting: { error: e.message, columns: [], raw_rows: [] }, upbm: null, mass_balance: null };
  }
}

module.exports = { getRoastingFlow };
