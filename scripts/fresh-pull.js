const pool = require('../server/db');
const { ALLOWED_TABLES } = require('../server/tableConfig');
const { syncUnifiedTables } = require('../server/services/googleSheetService');
const { hasRecentBackup } = require('../server/services/backupService');

async function runFreshPull() {
  console.log('=== MEMULAI PROSES FRESH PULL (OPSI 2) ===\n');

  // 1. Verifikasi Keberadaan Backup
  if (!hasRecentBackup(24)) {
    console.error('❌ GAGAL: Tidak ditemukan backup dalam 24 jam terakhir. Eksekusi dibatalkan demi keamanan.');
    process.exit(1);
  }
  console.log('✅ Safety Guard Terpenuhi: Backup valid terverifikasi dalam 24 jam terakhir.\n');

  // 2. Kosongkan Tabel Operasional secara Aman
  const conn = await pool.getConnection();
  try {
    await conn.execute('SET FOREIGN_KEY_CHECKS = 0');
    console.log(`Mengosongkan ${ALLOWED_TABLES.length} tabel operasional dan mereset AUTO_INCREMENT ke 1...`);
    for (const tbl of ALLOWED_TABLES) {
      try {
        await conn.execute(`TRUNCATE TABLE \`${tbl}\``);
      } catch {
        await conn.execute(`DELETE FROM \`${tbl}\``);
        await conn.execute(`ALTER TABLE \`${tbl}\` AUTO_INCREMENT = 1`);
      }
    }
    await conn.execute('SET FOREIGN_KEY_CHECKS = 1');
    console.log('✅ Seluruh tabel operasional berhasil dikosongkan. AUTO_INCREMENT = 1.\n');
  } finally {
    conn.release();
  }

  // 3. Jalankan Penarikan Bersih dari Google Sheets
  console.log('Mengunduh dan memproses seluruh data mutakhir dari Google Spreadsheet resmi...');
  const startTime = Date.now();
  const summary = await syncUnifiedTables({ division: 'all', tower: 'all', force: true });
  const duration = ((Date.now() - startTime) / 1000).toFixed(1);

  console.log(`\n✅ Penarikan Google Sheets selesai dalam ${duration} detik.`);
  console.log(`Total Tabel Diproses: ${summary.totalTables}`);
  console.log(`Total Baris Diimpor : ${summary.totalImported.toLocaleString()}`);

  // 4. Verifikasi dan Audit Status Tabel
  console.log('\n=== AUDIT HASIL DATABASE SETELAH FRESH PULL ===');
  const [tables] = await pool.query('SHOW TABLES');
  const tblNames = tables.map(r => Object.values(r)[0]).filter(t => ALLOWED_TABLES.includes(t));

  const stats = [];
  for (const tbl of tblNames) {
    try {
      const [[{ cnt, minId, maxId }]] = await pool.query(`SELECT COUNT(*) as cnt, MIN(id) as minId, MAX(id) as maxId FROM \`${tbl}\``);
      const gap = cnt > 0 && maxId ? maxId - cnt : 0;
      stats.push({
        tabel: tbl,
        baris: cnt,
        min_id: minId || 0,
        max_id: maxId || 0,
        gap,
        status: gap === 0 ? '✅ 100% Rapi' : '⚠️ Ada Celah',
      });
    } catch {}
  }

  console.table(stats.slice(0, 25));
  if (stats.length > 25) {
    console.table(stats.slice(25));
  }

  pool.end();
  console.log('\n🎉 Fresh Pull berhasil diselesaikan secara sempurna dan aman!');
}

runFreshPull().catch(err => {
  console.error('\n❌ Terjadi kesalahan saat Fresh Pull:', err);
  pool.end();
  process.exit(1);
});
