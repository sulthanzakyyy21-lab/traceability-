const express = require('express');
const router = express.Router();
const { z } = require('zod');
const { DIVISIONS, SCANNER_CATALOG, SCANNER_CATALOG_MAP } = require('../config/scannerCatalog');
const { runDataErrorScan, cancelDataErrorScan, getScanProgress } = require('../services/scannerService');
const { loadPersistedScanResults, clearPersistedScanResults } = require('../services/scannerStorageService');
const { WhitelistApproveSchema, canUserWhitelistDivision, getWhitelistRowById, approveScanException, revokeScanException } = require('../services/scannerWhitelistService');
const { verifyToken, optionalToken, requireRole } = require('../middleware/auth');
const { recordAuditLog } = require('../services/auditLogService');

const RunScanSchema = z.object({
  scope: z.string().max(80).optional().default('all'),
  division: z.string().max(40).optional().nullable(),
  tableName: z.string().max(80).optional().nullable(),
});

const ROLE_TO_AREA = { produksi: 'Produksi', qc: 'QC', pa: 'PA', rmw: 'RMW', fgw: 'FGW' };

function resolveAllowedArea(user) {
  if (!user) return '__NONE__';
  if (user.role === 'admin' || user.job_level === 'manager') return null;
  return ROLE_TO_AREA[user.role] || '__NONE__';
}

function filterPayloadByArea(data, area) {
  if (!area || !data) return data;
  const tables = Array.isArray(data.tables) ? data.tables.filter((t) => t.division === area) : [];
  const divisionSummary = Array.isArray(data.divisionSummary) ? data.divisionSummary.filter((d) => d.division === area) : [];
  return {
    ...data,
    totalTables: tables.length,
    scannedTables: tables.filter((t) => t.status !== 'unscanned').length,
    problemTables: tables.filter((t) => t.error_count > 0 || t.warning_count > 0 || t.status === 'failed').length,
    totalErrors: tables.reduce((s, t) => s + (t.error_count || 0), 0),
    totalWarnings: tables.reduce((s, t) => s + (t.warning_count || 0), 0),
    divisionSummary,
    tables,
  };
}

router.get('/catalog', verifyToken, (req, res) => {
  const area = resolveAllowedArea(req.user);
  const visibleDivs = area ? DIVISIONS.filter((d) => d === area) : DIVISIONS;
  const visibleTables = area ? SCANNER_CATALOG.filter((t) => t.division === area) : SCANNER_CATALOG;
  const grouped = visibleDivs.map((div) => ({
    division: div,
    tables: visibleTables.filter((t) => t.division === div).map((t) => ({
      key: t.key,
      label: t.label,
      pic: t.pic,
      tower: t.tower,
      sheetName: t.sheetName,
      sheetUrl: t.sheetUrl,
    })),
  }));
  res.json({ success: true, totalTables: visibleTables.length, divisions: visibleDivs, grouped });
});

router.get('/progress', verifyToken, async (req, res) => {
  const area = resolveAllowedArea(req.user);
  try {
    const progress = getScanProgress();
    const data = filterPayloadByArea(await loadPersistedScanResults(), area);
    res.json({ success: true, progress, data });
  } catch {
    res.json({ success: true, progress: getScanProgress() });
  }
});

router.get('/results', verifyToken, async (req, res) => {
  const area = resolveAllowedArea(req.user);
  try {
    const data = filterPayloadByArea(await loadPersistedScanResults(), area);
    res.json({ success: true, progress: getScanProgress(), data });
  } catch (err) {
    console.error('[Scanner] Load results error:', err.message);
    res.status(500).json({ success: false, error: 'Gagal memuat hasil pemindaian data dari database.' });
  }
});

router.post('/run', verifyToken, requireRole('admin', 'produksi', 'qc', 'pa', 'rmw', 'fgw'), async (req, res) => {
  try {
    const parsed = RunScanSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: 'Parameter pemindaian tidak valid.' });
    }
    let { scope, division, tableName } = parsed.data;
    if (tableName && !SCANNER_CATALOG_MAP[tableName]) {
      return res.status(400).json({ success: false, error: `Tabel "${tableName}" tidak terdaftar.` });
    }
    const area = resolveAllowedArea(req.user);
    if (area) {
      if (tableName && SCANNER_CATALOG_MAP[tableName].division !== area) {
        return res.status(403).json({ success: false, error: `Akses ditolak: Anda hanya berwenang memindai area ${area}.` });
      }
      if (division && division !== 'all' && division !== area) {
        return res.status(403).json({ success: false, error: `Akses ditolak: Anda hanya berwenang memindai area ${area}.` });
      }
      scope = tableName ? 'table' : 'division';
      division = area;
    }
    const result = await runDataErrorScan({ scope, division, tableName });
    if (area && result?.data) result.data = filterPayloadByArea(result.data, area);
    await recordAuditLog({
      userId: req.user?.id,
      username: req.user?.username,
      role: req.user?.role,
      action: 'RUN_DATA_SCAN',
      tableName: tableName || (area || 'ALL'),
      reason: `Pemindaian anomali data (Scope: ${scope}, Divisi: ${division || 'all'})`,
      ipAddress: req.ip,
    }).catch((e) => console.warn('[AuditLog] Scanner log error:', e.message));
    res.json(result);
  } catch (err) {
    console.error('[Scanner] Run scan error:', err.message);
    const status = err.message && err.message.includes('sedang berlangsung') ? 409 : 500;
    res.status(status).json({ success: false, error: err.message || 'Gagal menjalankan pemindaian data.' });
  }
});

router.post('/cancel', verifyToken, requireRole('admin', 'produksi', 'qc', 'pa', 'rmw', 'fgw'), async (req, res) => {
  try {
    const result = cancelDataErrorScan();
    await recordAuditLog({
      userId: req.user?.id,
      username: req.user?.username,
      role: req.user?.role,
      action: 'CANCEL_DATA_SCAN',
      tableName: 'ALL',
      reason: `Pembatalan pemindaian anomali data (${result.completedCount ?? 0}/${result.totalCount ?? 0} selesai)`,
      ipAddress: req.ip,
    }).catch((e) => console.warn('[AuditLog] Scanner cancel log error:', e.message));
    res.json({ success: true, ...result });
  } catch (err) {
    console.error('[Scanner] Cancel scan error:', err.message);
    res.status(500).json({ success: false, error: err.message || 'Gagal membatalkan pemindaian.' });
  }
});

router.delete('/results', verifyToken, requireRole('admin'), async (req, res) => {
  try {
    const tableName = req.query.tableName ? String(req.query.tableName) : null;
    if (tableName && !SCANNER_CATALOG_MAP[tableName]) {
      return res.status(400).json({ success: false, error: 'Nama tabel tidak valid.' });
    }
    await clearPersistedScanResults(tableName);
    await recordAuditLog({
      userId: req.user?.id,
      username: req.user?.username,
      role: req.user?.role,
      action: 'CLEAR_SCAN_RESULTS',
      tableName: tableName || 'ALL',
      reason: 'Bersihkan riwayat hasil pemindaian data',
      ipAddress: req.ip,
    }).catch((e) => console.warn('[AuditLog] Scanner log error:', e.message));
    const data = await loadPersistedScanResults();
    res.json({ success: true, message: 'Hasil pemindaian berhasil dibersihkan.', data });
  } catch (err) {
    console.error('[Scanner] Clear results error:', err.message);
    res.status(500).json({ success: false, error: 'Gagal membersihkan hasil pemindaian.' });
  }
});

router.post('/whitelist', verifyToken, requireRole('admin', 'produksi', 'qc', 'pa', 'rmw', 'fgw'), async (req, res) => {
  try {
    const parsed = WhitelistApproveSchema.safeParse(req.body || {});
    if (!parsed.success) return res.status(400).json({ success: false, error: 'Data anomali tidak valid.' });
    const meta = SCANNER_CATALOG_MAP[parsed.data.table_name];
    if (!meta) return res.status(400).json({ success: false, error: 'Tabel tidak terdaftar.' });
    if (!canUserWhitelistDivision(req.user, meta.division)) return res.status(403).json({ success: false, error: `Akses ditolak: hanya Admin atau PIC divisi ${meta.division} yang dapat menandai valid.` });
    await approveScanException(parsed.data, req.user);
    await recordAuditLog({ userId: req.user?.id, username: req.user?.username, role: req.user?.role, action: 'WHITELIST_SCAN_ERROR', tableName: meta.key, reason: `Baris #${parsed.data.excel_row} (${parsed.data.column_name || '-'}) ditandai Data Tidak Error`, ipAddress: req.ip }).catch(() => {});
    const data = filterPayloadByArea(await loadPersistedScanResults(), resolveAllowedArea(req.user));
    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message || 'Gagal menandai data valid.' });
  }
});

router.delete('/whitelist/:id', verifyToken, requireRole('admin', 'produksi', 'qc', 'pa', 'rmw', 'fgw'), async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ success: false, error: 'ID whitelist tidak valid.' });
    const existing = await getWhitelistRowById(id);
    if (!existing) return res.status(404).json({ success: false, error: 'Data valid tidak ditemukan.' });
    if (!canUserWhitelistDivision(req.user, existing.division)) return res.status(403).json({ success: false, error: `Akses ditolak: hanya Admin atau PIC divisi ${existing.division} yang dapat membatalkan.` });
    await revokeScanException(id);
    await recordAuditLog({ userId: req.user?.id, username: req.user?.username, role: req.user?.role, action: 'REVOKE_SCAN_WHITELIST', tableName: existing.table_name, reason: `Baris #${existing.excel_row} (${existing.column_name || '-'}) dikembalikan ke daftar error`, ipAddress: req.ip }).catch(() => {});
    const data = filterPayloadByArea(await loadPersistedScanResults(), resolveAllowedArea(req.user));
    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message || 'Gagal membatalkan tanda valid.' });
  }
});

module.exports = router;
