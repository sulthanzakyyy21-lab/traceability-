const pool = require('../db');
const { TABLE_COLUMNS_MAP } = require('../tableConfig');
const { formatDT, uniqueJoin } = require('../utils/traceHelpers');
const { filterConsistentBeanType } = require('../utils/roastingFilterHelper');
const { computeMassBalance } = require('../utils/transferKopiHelper');

async function getRoastingFlow(siloNumbers, extractionStartStr, totalOutputVal, packingOutputKg, batch, options = {}) {
  if (!siloNumbers || siloNumbers.length === 0 || !extractionStartStr) {
    return { roasting: { error: 'Tidak ada data silo degassing dari extraction untuk melacak roasting.' }, upbm: null, mass_balance: null };
  }

  try {
    const siloPlaceholders = siloNumbers.map(() => '?').join(', ');
    const roastingTables = [
      { name: 'roasting_probat', machine: 'PRB' },
      { name: 'roasting_scolari_1', machine: 'SCL 1' },
      { name: 'roasting_scolari_2', machine: 'SCL 2' },
    ];
    let roastRows = [], matchedMachine = 'PRB', matchedTable = 'roasting_probat';

    for (const t of roastingTables) {
      let [rows] = await pool.query(
        `SELECT * FROM \`${t.name}\` WHERE CAST(\`Silo Degassing\` AS UNSIGNED) IN (${siloPlaceholders})
         AND Stamp >= DATE_SUB(?, INTERVAL 48 HOUR) AND Stamp <= ? ORDER BY Stamp ASC`,
        [...siloNumbers, extractionStartStr, extractionStartStr]
      );
      if (rows.length === 0) {
        [rows] = await pool.query(
          `SELECT * FROM \`${t.name}\` WHERE CAST(\`Silo Degassing\` AS UNSIGNED) IN (${siloPlaceholders})
           AND Stamp >= DATE_SUB(?, INTERVAL 96 HOUR) AND Stamp <= ? ORDER BY Stamp ASC`,
          [...siloNumbers, extractionStartStr, extractionStartStr]
        );
      }
      if (rows.length > 0) {
        roastRows = filterConsistentBeanType(rows);
        matchedMachine = t.machine;
        matchedTable = t.name;
        break;
      }
    }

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
    };

    // UPBM data derived pure from MySQL tables (upbm_pengisian_silo)
    let upbmInloadTime = null, upbmPalets = [], upbmRawRows = [];
    const paletShiftMap = {};

    if (usedSiloCells.length > 0) {
      try {
        const firstRoastDate = roastRows[0].Tanggal || roastRows[0].Stamp;
        const firstRoastDateStr = String(firstRoastDate).split('T')[0].split(' ')[0];
        const rawClean = (jenisKopi[0] || 'SK').replace(/\s+/g, '').replace(/^[0]+/, '').toUpperCase();

        const [psRows] = await pool.query(
          `SELECT * FROM upbm_pengisian_silo 
           WHERE silo_cell IN (?) 
             AND (
               (tanggal_inload = DATE_SUB(DATE(?), INTERVAL 1 DAY))
               OR (tanggal_inload = DATE(?) AND jam_selesai <= '12:00:00')
             )
             AND REPLACE(UPPER(jenis_kopi), ' ', '') LIKE ?
           ORDER BY tanggal_inload ASC, stamp_waktu ASC, jam_mulai ASC`,
          [usedSiloCells, firstRoastDateStr, firstRoastDateStr, `%${rawClean}%`]
        );

        if (psRows.length > 0) {
          upbmRawRows = psRows;
          upbmPalets = [...new Set(psRows.map((p) => p.no_palet).filter(Boolean))];

          const formatDmy = (iso) => {
            const p = String(iso || '').split('-');
            return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : iso;
          };

          const byDate = {};
          psRows.forEach((r) => {
            if (!byDate[r.tanggal_inload]) byDate[r.tanggal_inload] = [];
            byDate[r.tanggal_inload].push(r);

            if (r.no_palet) {
              const p = String(r.tanggal_inload || '').split('-');
              const ddmmyyyy = p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : r.tanggal_inload;
              const k = `${ddmmyyyy} ${r.shift || ''}`.trim();
              if (!paletShiftMap[r.no_palet]) paletShiftMap[r.no_palet] = [];
              if (!paletShiftMap[r.no_palet].includes(k)) paletShiftMap[r.no_palet].push(k);
            }
          });

          const dateKeys = Object.keys(byDate).sort();
          const runs = dateKeys.map((d, idx) => {
            const dRows = byDate[d];
            const first = dRows[0];
            const last = dRows[dRows.length - 1];
            const jAwal = String(first.jam_mulai || '').slice(0, 5);
            const jAkhir = String(last.jam_selesai || '').slice(0, 5);
            // If shift 3 started after midnight from the previous production day
            let dStartStr = formatDmy(d);
            if (first.shift === 'Shift 3' && idx > 0) {
              const prevDate = dateKeys[idx - 1];
              dStartStr = formatDmy(prevDate);
            }
            return `${dStartStr} ${first.shift || ''} ${jAwal} - ${formatDmy(d)} ${last.shift || ''} ${jAkhir}`.replace(/\s+/g, ' ').trim();
          });

          upbmInloadTime = runs.length > 2 ? runs.slice(0, 2).join(' & ') : (runs.length > 0 ? runs.join(' & ') : null);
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
