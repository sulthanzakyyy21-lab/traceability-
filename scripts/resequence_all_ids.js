const pool = require('../server/db');
const { ALLOWED_TABLES } = require('../server/tableConfig');

async function resequenceAll() {
  console.log('=== MERAPIKAN NOMOR ID SEMUA TABEL AGAR TEPAT 1 SAMPAI N (GAP = 0) ===\n');

  const [tables] = await pool.query('SHOW TABLES');
  const tblNames = tables.map(r => Object.values(r)[0]).filter(t => ALLOWED_TABLES.includes(t));

  const results = [];
  for (const tbl of tblNames) {
    try {
      const [[{ cnt, minId, maxId }]] = await pool.query(`SELECT COUNT(*) as cnt, MIN(id) as minId, MAX(id) as maxId FROM \`${tbl}\``);
      if (cnt === 0) {
        results.push({ tabel: tbl, baris: 0, min_id: 0, max_id: 0, gap: 0, status: '✅ Kosong / Rapi' });
        continue;
      }

      if (minId === 1 && maxId === cnt) {
        results.push({ tabel: tbl, baris: cnt, min_id: 1, max_id: cnt, gap: 0, status: '✅ Sudah Rapi' });
        continue;
      }

      // Jalankan re-sequencing ID secara aman
      const conn = await pool.getConnection();
      try {
        await conn.query('SET FOREIGN_KEY_CHECKS = 0');
        await conn.query('SET @new_id = 0');
        await conn.query(`UPDATE \`${tbl}\` SET \`id\` = (@new_id := @new_id + 1) ORDER BY \`id\` ASC`);
        await conn.query(`ALTER TABLE \`${tbl}\` AUTO_INCREMENT = ${cnt + 1}`);
        await conn.query('SET FOREIGN_KEY_CHECKS = 1');
      } finally {
        conn.release();
      }

      const [[after]] = await pool.query(`SELECT MIN(id) as minId, MAX(id) as maxId FROM \`${tbl}\``);
      results.push({
        tabel: tbl,
        baris: cnt,
        min_id: after.minId,
        max_id: after.maxId,
        gap: after.maxId - cnt,
        status: after.minId === 1 && after.maxId === cnt ? '✅ 100% Rapi' : '⚠️ Periksa',
      });
    } catch (err) {
      results.push({ tabel: tbl, baris: 0, min_id: 0, max_id: 0, gap: 0, status: `❌ Error: ${err.message}` });
    }
  }

  console.table(results.slice(0, 25));
  if (results.length > 25) {
    console.table(results.slice(25));
  }

  pool.end();
}

resequenceAll().catch(e => {
  console.error(e);
  pool.end();
});
