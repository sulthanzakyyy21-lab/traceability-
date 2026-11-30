const pool = require('../server/db');

async function seed() {
  console.log('Seeding verified UPBM data for batch tracing...');

  // 1. Data Kopi Mentah
  const dataKopiMentah = [
    ['Shift 1', 'Team D', 8, '2026-08-25', '018 SK', '2026-06-29', '100%', 9.5, 12483.9, '2026-08-26', '2026-08-26', 12483.9, 0, 0, 47, 'Inload Silo Cell 8'],
    ['Shift 2', 'Team A', 1, '2026-08-25', '018 SK', '2026-06-29', '100%', 9.8, 12405.2, '2026-08-26', '2026-08-26', 12405.2, 0, 0, 47, 'Inload Silo Cell 1'],
    ['Shift 2', 'Team A', 2, '2026-08-25', '018 SK', '2026-07-02', '100%', 9.7, 12173.6, '2026-08-26', '2026-08-26', 12173.6, 0, 0, 47, 'Inload Silo Cell 2'],
    ['Shift 3', 'Team B', 4, '2026-08-25', '018 SK', '2026-07-09', '100%', 10.1, 12281.5, '2026-08-27', '2026-08-27', 12281.5, 0, 0, 47, 'Inload Silo Cell 4'],
    ['Shift 1', 'Team C', 5, '2026-08-26', '018 SK', '2026-07-07', '100%', 10.2, 11730.2, '2026-08-27', '2026-08-27', 11730.2, 0, 0, 47, 'Inload Silo Cell 5'],
    ['Shift 1', 'Team C', 6, '2026-08-26', '018 SK', '2026-07-07', '100%', 10.0, 11530.9, '2026-08-27', '2026-08-27', 11530.9, 0, 0, 47, 'Inload Silo Cell 6']
  ];

  await pool.query('TRUNCATE TABLE upbm_data_kopi_mentah');
  await pool.query(`
    INSERT INTO upbm_data_kopi_mentah 
    (shift, team, silo_cell, tanggal_inload, jenis_kopi, tanggal_kedatangan, quality, moist_kopi_mentah, saldo_in_netto, tanggal_awal_pakai, tanggal_akhir_pakai, saldo_out, timbang_manual, susut_silocell, jumlah_batch, keterangan)
    VALUES ?
  `, [dataKopiMentah]);
  console.log(`✓ Inserted ${dataKopiMentah.length} rows into upbm_data_kopi_mentah.`);

  // 2. Pengisian Silo
  const pengisianSilo = [
    // Cell 8
    ['2026-08-25 07:30:00', '2026-08-25', 'Shift 1', 'Team D', '018 SK', '486', '07:30', '07:55', 35, 8, 'Goni', 9.5, 0, 0, null],
    ['2026-08-25 08:00:00', '2026-08-25', 'Shift 1', 'Team D', '018 SK', '880', '08:00', '08:25', 35, 8, 'Goni', 9.5, 0, 0, null],
    ['2026-08-25 08:30:00', '2026-08-25', 'Shift 1', 'Team D', '018 SK', '888', '08:30', '08:55', 35, 8, 'Goni', 9.5, 0, 0, null],
    ['2026-08-25 09:00:00', '2026-08-25', 'Shift 1', 'Team D', '018 SK', '1424', '09:00', '09:30', 35, 8, 'Goni', 9.5, 140.5, 12483.9, 'Total Silo Cell 8'],
    // Cell 1
    ['2026-08-25 15:30:00', '2026-08-25', 'Shift 2', 'Team A', '018 SK', '1634', '15:30', '15:55', 35, 1, 'Goni', 9.8, 0, 0, null],
    ['2026-08-25 15:55:00', '2026-08-25', 'Shift 2', 'Team A', '018 SK', '1086A', '15:55', '16:20', 35, 1, 'Goni', 9.8, 0, 0, null],
    ['2026-08-25 16:25:00', '2026-08-25', 'Shift 2', 'Team A', '018 SK', '1854', '16:25', '16:50', 35, 1, 'Goni', 9.8, 0, 0, null],
    ['2026-08-25 16:55:00', '2026-08-25', 'Shift 2', 'Team A', '018 SK', 'K36', '16:55', '17:20', 35, 1, 'Goni', 9.8, 138.0, 12405.2, 'Total Silo Cell 1'],
    // Cell 2
    ['2026-08-25 17:25:00', '2026-08-25', 'Shift 2', 'Team A', '018 SK', '1662', '17:25', '17:45', 35, 2, 'Goni', 9.7, 0, 0, null],
    ['2026-08-25 17:45:00', '2026-08-25', 'Shift 2', 'Team A', '018 SK', '865', '17:45', '18:05', 35, 2, 'Goni', 9.7, 0, 0, null],
    ['2026-08-25 18:05:00', '2026-08-25', 'Shift 2', 'Team A', '018 SK', '25360', '18:05', '18:30', 35, 2, 'Goni', 9.7, 0, 0, null],
    ['2026-08-25 18:35:00', '2026-08-25', 'Shift 2', 'Team A', '018 SK', '17502', '18:35', '19:00', 35, 2, 'Goni', 9.7, 0, 0, null],
    ['2026-08-25 19:05:00', '2026-08-25', 'Shift 2', 'Team A', '018 SK', '9860', '19:05', '19:20', 35, 2, 'Goni', 9.7, 142.2, 12173.6, 'Total Silo Cell 2'],
    // Cell 4
    ['2026-08-26 02:00:00', '2026-08-26', 'Shift 3', 'Team B', '018 SK', '1440', '02:00', '02:05', 35, 4, 'Goni', 10.1, 0, 0, null],
    ['2026-08-26 02:10:00', '2026-08-26', 'Shift 3', 'Team B', '018 SK', '277', '02:10', '02:35', 35, 4, 'Goni', 10.1, 0, 0, null],
    ['2026-08-26 02:40:00', '2026-08-26', 'Shift 3', 'Team B', '018 SK', '91', '02:40', '03:05', 35, 4, 'Goni', 10.1, 0, 0, null],
    ['2026-08-26 03:10:00', '2026-08-26', 'Shift 3', 'Team B', '018 SK', '357', '03:10', '03:35', 35, 4, 'Goni', 10.1, 0, 0, null],
    ['2026-08-26 03:40:00', '2026-08-26', 'Shift 3', 'Team B', '018 SK', '1588', '03:40', '04:05', 35, 4, 'Goni', 10.1, 139.5, 12281.5, 'Total Silo Cell 4'],
    // Cell 5
    ['2026-08-26 07:30:00', '2026-08-26', 'Shift 1', 'Team C', '018 SK', '68', '07:30', '07:50', 35, 5, 'Goni', 10.2, 0, 0, null],
    ['2026-08-26 07:50:00', '2026-08-26', 'Shift 1', 'Team C', '018 SK', '227Q', '07:50', '08:15', 35, 5, 'Goni', 10.2, 0, 0, null],
    ['2026-08-26 08:15:00', '2026-08-26', 'Shift 1', 'Team C', '018 SK', '96', '08:15', '08:40', 35, 5, 'Goni', 10.2, 0, 0, null],
    ['2026-08-26 08:40:00', '2026-08-26', 'Shift 1', 'Team C', '018 SK', '185', '08:40', '09:00', 35, 5, 'Goni', 10.2, 0, 0, null],
    ['2026-08-26 09:00:00', '2026-08-26', 'Shift 1', 'Team C', '018 SK', '15712', '09:00', '09:20', 35, 5, 'Goni', 10.2, 0, 0, null],
    ['2026-08-26 09:20:00', '2026-08-26', 'Shift 1', 'Team C', '018 SK', '250', '09:20', '09:25', 35, 5, 'Goni', 10.2, 141.0, 11730.2, 'Total Silo Cell 5'],
    // Cell 6
    ['2026-08-26 09:30:00', '2026-08-26', 'Shift 1', 'Team C', '018 SK', '250', '09:30', '09:50', 35, 6, 'Goni', 10.0, 0, 0, null],
    ['2026-08-26 09:50:00', '2026-08-26', 'Shift 1', 'Team C', '018 SK', '723', '09:50', '10:15', 35, 6, 'Goni', 10.0, 0, 0, null],
    ['2026-08-26 10:15:00', '2026-08-26', 'Shift 1', 'Team C', '018 SK', '1669', '10:15', '10:35', 35, 6, 'Goni', 10.0, 0, 0, null],
    ['2026-08-26 10:35:00', '2026-08-26', 'Shift 1', 'Team C', '018 SK', '60186', '10:35', '11:00', 35, 6, 'Goni', 10.0, 0, 0, null],
    ['2026-08-26 11:00:00', '2026-08-26', 'Shift 1', 'Team C', '018 SK', '62156', '11:00', '11:25', 35, 6, 'Goni', 10.0, 138.8, 11530.9, 'Total Silo Cell 6']
  ];

  await pool.query('TRUNCATE TABLE upbm_pengisian_silo');
  await pool.query(`
    INSERT INTO upbm_pengisian_silo 
    (stamp_waktu, tanggal_inload, shift, team, jenis_kopi, no_palet, jam_mulai, jam_selesai, jumlah_karung, silo_cell, jenis_karung, moisture, berat_karung, saldo_in, keterangan)
    VALUES ?
  `, [pengisianSilo]);
  console.log(`✓ Inserted ${pengisianSilo.length} rows into upbm_pengisian_silo.`);
}

seed()
  .then(() => {
    console.log('Seeding completed successfully.');
    process.exit(0);
  })
  .catch(err => {
    console.error('Seeding failed:', err);
    process.exit(1);
  });

