const express = require('express');
const router = express.Router();
const multer = require('multer');
const xlsx = require('xlsx');
const pool = require('../db');
const { ALLOWED_TABLES, TABLE_COLUMNS_MAP } = require('../tableConfig');
const { TableNameParamSchema, PicRowsQuerySchema, InspectBodySchema } = require('../schemas/importSchema');
const { inspectExcelWorkbook, bulkInsertExcelData, sanitizePackingRow, excelCellToString } = require('../services/excelService');
const { inspectExcelWithDiff } = require('../services/excelUploadDiffService');
const { verifyToken, optionalToken, requireRole } = require('../middleware/auth');
const { recordAuditLog } = require('../services/auditLogService');
const { requireRecentBackup } = require('../services/backupService');
const { getTableEquipments, getTableRows } = require('../services/importQueryService');
const { isTransferKopiTable } = require('../utils/transferKopiHelper');
const { validateSpreadsheetUpload } = require('../utils/excelMagic');

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 },
  fileFilter: (req, f, cb) => {
    const ok = ['xlsx', 'xls', 'xlsm', 'csv'].includes(f.originalname.split('.').pop().toLowerCase());
    cb(ok ? null : new Error('Hanya format file Excel atau CSV (.xlsx, .xls, .csv) yang diizinkan.'), ok);
  },
});

router.post('/inspect', verifyToken, requireRole('admin'), upload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Tidak ada file yang diunggah.' });
    if (!validateSpreadsheetUpload(req.file.buffer, req.file.originalname)) {
      return res.status(400).json({ error: 'File biner/teks tidak valid: bukan format arsip Excel atau CSV resmi (.xlsx/.xls/.csv).' });
    }
    const b = InspectBodySchema.safeParse(req.body);
    res.json(await inspectExcelWithDiff(req.file.buffer, b.success ? b.data.pic : null, b.success ? b.data.tower : null, { inspectExcelWorkbook, sanitizePackingRow, excelCellToString }));
  } catch (err) { res.status(500).json({ error: 'Terjadi kesalahan internal saat inspeksi file.' }); }
});

router.post('/:tableName', verifyToken, requireRole('admin'), upload.single('file'), async (req, res) => {
  try {
    const v = TableNameParamSchema.safeParse(req.params);
    if (!v.success) return res.status(400).json({ error: v.error.issues?.[0]?.message });
    if (!req.file) return res.status(400).json({ error: 'No file uploaded.' });
    if (!validateSpreadsheetUpload(req.file.buffer, req.file.originalname)) {
      return res.status(400).json({ error: 'File biner/teks tidak valid: bukan format arsip Excel atau CSV resmi (.xlsx/.xls/.csv).' });
    }
    const result = await bulkInsertExcelData(v.data.tableName, req.file.buffer, null, { uploadUpdateBySheetRow: !isTransferKopiTable(v.data.tableName) });
    await recordAuditLog({
      userId: req.user?.id, username: req.user?.username, role: req.user?.role,
      action: 'BULK_IMPORT', tableName: v.data.tableName, reason: `Upload ${req.file.originalname}`,
      afterData: { imported: result?.imported, updated: result?.updated, duplicates: result?.duplicates }
    });
    res.json(result);
  } catch (err) { console.error('[IMPORT ERROR]', req.params?.tableName, err.message); res.status(500).json({ error: 'Terjadi kesalahan internal saat impor data ke database.' }); }
});

router.post('/:tableName/row', verifyToken, requireRole('admin'), async (req, res) => {
  try {
    const v = TableNameParamSchema.safeParse(req.params);
    if (!v.success) return res.status(400).json({ error: v.error.issues?.[0]?.message });
    const { tableName } = v.data;
    const rowData = req.body;
    if (!rowData || typeof rowData !== 'object' || Object.keys(rowData).length === 0) {
      return res.status(400).json({ error: 'Data baris tidak boleh kosong.' });
    }
    const [cols] = await pool.query(`SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME NOT IN ('id', 'sheet_row') ORDER BY ORDINAL_POSITION`, [tableName]);
    const filtered = {};
    cols.forEach(c => { if (rowData[c.COLUMN_NAME] !== undefined && rowData[c.COLUMN_NAME] !== '') filtered[c.COLUMN_NAME] = rowData[c.COLUMN_NAME]; });
    if (Object.keys(filtered).length === 0) return res.status(400).json({ error: 'Tidak ada kolom valid yang terisi.' });
    const keys = Object.keys(filtered);
    const whereSql = keys.map(k => `\`${k}\` <=> ?`).join(' AND ');
    const [existing] = await pool.execute(`SELECT 1 FROM \`${tableName}\` WHERE ${whereSql} LIMIT 1`, Object.values(filtered));
    if (existing.length > 0) return res.status(409).json({ error: `Data baris ini sudah ada di tabel ${tableName} (duplikasi ditolak).` });
    const [result] = await pool.execute(`INSERT INTO \`${tableName}\` (${keys.map(k => `\`${k}\``).join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`, Object.values(filtered));
    await recordAuditLog({
      userId: req.user?.id, username: req.user?.username, role: req.user?.role,
      action: 'INSERT', tableName, recordId: result.insertId, afterData: filtered, reason: 'Manual row insert'
    });
    res.json({ success: true, insertId: result.insertId, message: `1 baris berhasil ditambahkan ke ${tableName}.` });
  } catch (err) { res.status(500).json({ error: 'Terjadi kesalahan internal saat menambahkan baris data.' }); }
});

router.get('/:tableName/columns', verifyToken, async (req, res) => {
  try {
    const v = TableNameParamSchema.safeParse(req.params);
    if (!v.success) return res.status(400).json({ error: v.error.issues?.[0]?.message });
    const [cols] = await pool.query(`SELECT COLUMN_NAME, DATA_TYPE, IS_NULLABLE, COLUMN_DEFAULT FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME NOT IN ('id', 'sheet_row') ORDER BY ORDINAL_POSITION`, [v.data.tableName]);
    res.json({ table: v.data.tableName, columns: cols });
  } catch (err) { res.status(500).json({ error: 'Terjadi kesalahan internal saat membaca kolom tabel.' }); }
});

router.get('/:tableName/template', verifyToken, async (req, res) => {
  try {
    const v = TableNameParamSchema.safeParse(req.params);
    if (!v.success) return res.status(400).json({ error: v.error.issues?.[0]?.message });
    const columns = TABLE_COLUMNS_MAP[v.data.tableName];
    if (!columns || columns.length === 0) return res.status(404).json({ error: `Definisi kolom untuk tabel ${v.data.tableName} tidak ditemukan.` });
    const wb = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(wb, xlsx.utils.aoa_to_sheet([columns]), 'Template');
    const buf = xlsx.write(wb, { type: 'buffer', bookType: 'xlsx' });
    res.setHeader('Content-Disposition', `attachment; filename="template_${v.data.tableName}.xlsx"`);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.send(buf);
  } catch (err) { res.status(500).json({ error: 'Terjadi kesalahan internal saat membuat file template Excel.' }); }
});

router.delete('/all/clear-all', verifyToken, requireRole('admin'), requireRecentBackup(24), async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const raw = typeof req.query.tables === 'string' ? req.query.tables.split(',').map((s) => s.trim()).filter(Boolean) : [];
    const targetTables = raw.length > 0 ? raw.filter((t) => ALLOWED_TABLES.includes(t)) : ALLOWED_TABLES;
    if (targetTables.length === 0) return res.status(400).json({ error: 'Tidak ada tabel valid yang dipilih untuk dikosongkan.' });
    await conn.execute('SET FOREIGN_KEY_CHECKS = 0');
    for (const tbl of targetTables) {
      try { await conn.execute(`TRUNCATE TABLE \`${tbl}\``); }
      catch { await conn.execute(`DELETE FROM \`${tbl}\``); await conn.execute(`ALTER TABLE \`${tbl}\` AUTO_INCREMENT = 1`); }
    }
    await conn.execute('SET FOREIGN_KEY_CHECKS = 1');
    await recordAuditLog({
      userId: req.user?.id, username: req.user?.username, role: req.user?.role,
      action: 'CLEAR_DATA', tableName: targetTables.length === ALLOWED_TABLES.length ? 'ALL_TABLES' : targetTables.join(','),
      reason: targetTables.length === ALLOWED_TABLES.length ? 'Admin truncate all tables' : `Admin truncate ${targetTables.length} division tables`
    });
    res.json({ success: true, count: targetTables.length, message: `Seluruh data pada ${targetTables.length} tabel berhasil dikosongkan.` });
  } catch (err) {
    try { await conn.execute('SET FOREIGN_KEY_CHECKS = 1'); } catch {}
    res.status(500).json({ error: 'Terjadi kesalahan internal saat mengosongkan data.' });
  } finally { conn.release(); }
});

router.delete('/:tableName/row/:id', verifyToken, requireRole('admin'), async (req, res) => {
  try {
    const v = TableNameParamSchema.safeParse(req.params);
    if (!v.success) return res.status(400).json({ error: v.error.issues?.[0]?.message });
    const rowId = parseInt(req.params.id, 10);
    if (!rowId || isNaN(rowId)) return res.status(400).json({ error: 'ID baris tidak valid.' });
    const [existing] = await pool.execute(`SELECT * FROM \`${v.data.tableName}\` WHERE id = ? LIMIT 1`, [rowId]);
    const [result] = await pool.execute(`DELETE FROM \`${v.data.tableName}\` WHERE id = ?`, [rowId]);
    if (result.affectedRows === 0) return res.status(404).json({ error: 'Baris data tidak ditemukan.' });
    await recordAuditLog({
      userId: req.user?.id, username: req.user?.username, role: req.user?.role,
      action: 'DELETE', tableName: v.data.tableName, recordId: rowId, beforeData: existing[0] || null, reason: 'Admin row delete'
    });
    res.json({ success: true, message: `Baris data ID ${rowId} berhasil dihapus dari ${v.data.tableName}.` });
  } catch (err) { res.status(500).json({ error: 'Terjadi kesalahan internal saat menghapus baris data.' }); }
});

router.delete('/:tableName', verifyToken, requireRole('admin'), requireRecentBackup(24), async (req, res) => {
  try {
    const v = TableNameParamSchema.safeParse(req.params);
    if (!v.success) return res.status(400).json({ error: v.error.issues?.[0]?.message });
    try { await pool.execute(`TRUNCATE TABLE \`${v.data.tableName}\``); }
    catch { await pool.execute(`DELETE FROM \`${v.data.tableName}\``); await pool.execute(`ALTER TABLE \`${v.data.tableName}\` AUTO_INCREMENT = 1`); }
    await recordAuditLog({
      userId: req.user?.id, username: req.user?.username, role: req.user?.role,
      action: 'CLEAR_DATA', tableName: v.data.tableName, reason: 'Admin truncate table'
    });
    res.json({ message: `Tabel ${v.data.tableName} berhasil dikosongkan.` });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/all/counts', optionalToken, async (req, res) => {
  try {
    const unionSql = ALLOWED_TABLES.map(t => `SELECT '${t}' as tbl, COUNT(*) as cnt FROM \`${t}\``).join(' UNION ALL ');
    const [rows] = await pool.query(unionSql);
    const counts = {};
    rows.forEach(r => { counts[r.tbl] = Number(r.cnt) || 0; });
    res.json({ success: true, counts });
  } catch (err) { res.status(500).json({ success: false, error: err.message }); }
});

router.get('/:tableName/count', optionalToken, async (req, res) => {
  try {
    const v = TableNameParamSchema.safeParse(req.params);
    if (!v.success) return res.status(400).json({ error: v.error.issues?.[0]?.message });
    const [rows] = await pool.execute(`SELECT COUNT(*) as cnt FROM \`${v.data.tableName}\``);
    res.json({ table: v.data.tableName, count: Number(rows[0].cnt) || 0 });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/:tableName/equipments', optionalToken, async (req, res) => {
  try {
    const v = TableNameParamSchema.safeParse(req.params);
    if (!v.success) return res.status(400).json({ error: v.error.issues?.[0]?.message });
    res.json(await getTableEquipments(v.data.tableName));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/:tableName/rows', verifyToken, async (req, res) => {
  try {
    const v = TableNameParamSchema.safeParse(req.params);
    if (!v.success) return res.status(400).json({ error: v.error.issues?.[0]?.message });
    const q = PicRowsQuerySchema.safeParse(req.query);
    if (!q.success) return res.status(400).json({ error: q.error.issues?.[0]?.message });
    res.json(await getTableRows(v.data.tableName, q.data));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

module.exports = router;
