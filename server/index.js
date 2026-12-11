const express = require('express');
const cors = require('cors');
const compression = require('compression');
const path = require('path');
const fs = require('fs');

// Load environment variables from .env before loading application modules
const envPath = path.join(__dirname, '../.env');
if (fs.existsSync(envPath)) {
  fs.readFileSync(envPath, 'utf8').split(/\r?\n/).forEach((line) => {
    const trimmed = line.trim();
    if (trimmed && !trimmed.startsWith('#') && trimmed.includes('=')) {
      const idx = trimmed.indexOf('=');
      const key = trimmed.slice(0, idx).trim();
      const val = trimmed.slice(idx + 1).trim();
      if (process.env[key] === undefined) process.env[key] = val;
    }
  });
}

const { securityHeaders } = require('./middleware/securityHeaders');
const { migrateUsersTable } = require('./db/migrations/createUsersTable');
const { migrateAuditLogsTable } = require('./db/migrations/createAuditLogsTable');
const { verifyToken, requireRole } = require('./middleware/auth');
const { getRecentAuditLogs } = require('./services/auditLogService');

// Keep server alive on unhandled errors
process.on('uncaughtException', (err) => console.error('[uncaughtException]', err.message, err.stack));
process.on('unhandledRejection', (reason) => console.error('[unhandledRejection]', reason));

try {
  const { buildHtml } = require('../scripts/build-html');
  buildHtml();
} catch (e) {
  console.warn('[build-html] Auto-build skipped:', e.message);
}

const app = express();
const PORT = process.env.PORT || 3001;

// Security & Standard Middleware
app.use(securityHeaders);
app.use(compression({ level: 6, threshold: 1024 }));
// Strict CORS configuration compliant with SJA-PRAS v1.0 & OWASP ASVS 5.0.0
const defaultAllowedOrigins = [
  'http://localhost:3001',
  'http://127.0.0.1:3001',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
];
const customOrigins = process.env.ALLOWED_ORIGINS
  ? process.env.ALLOWED_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean)
  : [];
const allowedOrigins = [...defaultAllowedOrigins, ...customOrigins];

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin) return callback(null, true);
      if (
        allowedOrigins.includes(origin) ||
        /^http:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)(:\d+)?$/.test(origin)
      ) {
        return callback(null, true);
      }
      return callback(new Error('Akses CORS ditolak oleh kebijakan keamanan SJA-PRAS v1.0.'));
    },
    credentials: true,
  })
);
app.use(express.json({ limit: '15mb' }));
app.use(express.urlencoded({ extended: true, limit: '15mb' }));

// Serve static frontend files (Dual-Running: /app for React, / for stable fallback)
// The React preview has no scoped session handling: route users to the authenticated workspace.
app.use('/app', (req, res) => res.redirect(302, '/'));
app.use(express.static(path.join(__dirname, '../public'), {
  maxAge: '1h',
  setHeaders: (res, p) => {
    if (/\.(html|js|css)$/i.test(p)) res.setHeader('Cache-Control', 'no-cache, must-revalidate');
  }
}));

// Never let shared workstations or intermediaries cache scoped API responses.
app.use('/api', (_req,res,next)=>{ res.set('Cache-Control','no-store'); next(); });
// API Routes
app.use('/api/auth', require('./routes/auth'));
app.use('/api/review', require('./review/router'));
// Admin-only endpoints for mutations, imports, sync, backup, and audit logs.
app.use(['/api/import','/api/gsheet','/api/backup'], verifyToken, requireRole('admin'));
// Scanner is authenticated and filtered per area inside routes/scanner.js (Admin sees all areas).
app.use('/api/scanner', verifyToken);
// Traceability Complete is readable by all authenticated departments; writes/decisions stay role-scoped.
app.use('/api/trace', verifyToken);
app.use('/api/import', require('./routes/import'));
app.use('/api/trace', require('./routes/trace'));
app.use('/api/trace/export-form', require('./routes/formExportRoute'));
app.use('/api/trace/work-orders', require('./routes/workOrderRoute'));
app.use('/api/trace/session', require('./routes/sessionRoute'));
app.use('/api/trace/verify', require('./routes/verificationRoute'));
app.use('/api/gsheet', require('./routes/gsheet'));
app.use('/api/scanner', require('./routes/scanner'));
app.use('/api/backup', require('./routes/backupRoute'));

// Audit Logs Endpoint (Admin only)
app.get('/api/audit-logs', verifyToken, requireRole('admin'), async (req, res) => {
  try {
    const logs = await getRecentAuditLogs({ limit: req.query.limit, tableName: req.query.tableName });
    res.json({ success: true, count: logs.length, logs });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Auto-migrate tables on start
migrateUsersTable().catch(e => console.error('[AuthMigration] Error:', e.message));
migrateAuditLogsTable().catch(e => console.error('[AuditMigration] Error:', e.message));
require('./services/verificationService').initVerificationTable().catch(e => console.error('[VerificationMigration] Error:', e.message));
require('./services/auditSessionService').initSessionTable().catch(e => console.error('[AuditSessionMigration] Error:', e.message));
require('./services/workOrderService').initWorkOrderTable().catch(e => console.error('[WorkOrderMigration] Error:', e.message));
require('./services/scannerStorageService').initScannerTables().catch(e => console.error('[ScannerMigration] Error:', e.message));
require('./db/migrations/createFgwDistribusiTable').migrateFgwDistribusiTable().catch(e => console.error('[FgwMigration] Error:', e.message));
require('./db/migrations/createFgwIncomingKemas').createFgwIncomingKemasTable().catch(e => console.error('[FgwKemasMigration] Error:', e.message));
require('./db/migrations/createPemakaianKemasTables').createPemakaianKemasTables().catch(e => console.error('[KemasMigration] Error:', e.message));
require('./db/migrations/createProsesReworkTables').createProsesReworkTables().catch(e => console.error('[ReworkMigration] Error:', e.message));
require('./db/migrations/createPrinterLabelTables').ensurePrinterLabelTables().catch(e => console.error('[PrinterLabelMigration] Error:', e.message));

// Health check (liveness at /api/health, MySQL readiness at /api/health/db)
app.use('/api/health', require('./routes/health'));

// Reject unknown /api/* routes with JSON 404 instead of SPA HTML
app.use('/api', (req, res) => {
  res.status(404).json({ success: false, error: 'Endpoint API tidak ditemukan.' });
});

// SPA fallback
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/index.html'));
});

// Express Global JSON Error Handler (Mencegah SyntaxError HTML saat upload Multer gagal)
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  const status = err.status || err.statusCode || 400;
  res.status(status).json({
    success: false,
    message: err.message || 'Terjadi kesalahan pada server.'
  });
});

const server = app.listen(PORT, () => {
  console.log(`\n🏭 Traceability System - PT. Santos Jaya Abadi`);
  console.log(`📡 Server running at http://localhost:${PORT}`);
  console.log(`📊 Database: db_traceability_sja @ localhost\n`);

  const isAutoSyncEnabled = process.env.AUTO_SYNC_ENABLED === 'true';
  const intervalMinutes = parseInt(process.env.AUTO_SYNC_INTERVAL_MINUTES, 10) || 5;

  if (isAutoSyncEnabled) {
    const { syncUnifiedTables } = require('./services/googleSheetService');
    const AUTO_SYNC_INTERVAL_MS = intervalMinutes * 60 * 1000;

    async function runAutoSync() {
      try {
        console.log('[AutoSync] Memulai sinkronisasi otomatis...', new Date().toISOString());
        const result = await syncUnifiedTables({ division: 'all', tower: 'all', force: false });
        console.log(`[AutoSync] Selesai: ${result.totalImported} baris baru dari ${result.totalTables} tabel dalam ${result.durationSeconds}`);
      } catch (e) {
        console.error('[AutoSync] Error:', e.message);
      }
    }

    setTimeout(runAutoSync, 10000);
    setInterval(runAutoSync, AUTO_SYNC_INTERVAL_MS);
    console.log(`🔄 Auto-sync aktif setiap ${intervalMinutes} menit`);
  } else {
    console.log(`⏸️ Auto-sync otomatis dinonaktifkan (AUTO_SYNC_ENABLED=false). Sinkronisasi dapat dilakukan manual.`);
  }
}).on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`[ERROR] Port ${PORT} sudah digunakan. Coba port lain atau hentikan proses yang memakai port tersebut.`);
  } else {
    console.error('[ERROR] Server error:', err.message);
  }
  process.exit(1);
});
