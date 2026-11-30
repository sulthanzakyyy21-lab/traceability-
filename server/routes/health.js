const express = require('express');
const router = express.Router();
const pool = require('../db');

const DB_HEALTH_TIMEOUT_MS = 2500;

async function checkDatabaseReadiness(queryPool = pool, timeoutMs = DB_HEALTH_TIMEOUT_MS) {
  let timer = null;
  try {
    await Promise.race([
      queryPool.query('SELECT 1 AS ok'),
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`Timeout pemeriksaan database (${timeoutMs} ms)`));
        }, timeoutMs);
      }),
    ]);
    return { connected: true, error: null };
  } catch (err) {
    return { connected: false, error: err?.message || 'Database tidak dapat dijangkau.' };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// Liveness: Express server alive
router.get('/', (req, res) => {
  res.json({
    status: 'ok',
    server: 'ok',
    timestamp: new Date().toISOString(),
  });
});

// Readiness: MySQL database reachable within timeout
router.get('/db', async (req, res) => {
  const result = await checkDatabaseReadiness();
  if (result.connected) {
    return res.json({
      status: 'ok',
      server: 'ok',
      db: 'connected',
      timestamp: new Date().toISOString(),
    });
  }
  return res.status(503).json({
    status: 'degraded',
    server: 'ok',
    db: 'disconnected',
    error: 'Koneksi database MySQL gagal atau timeout.',
    timestamp: new Date().toISOString(),
  });
});

module.exports = router;
module.exports.checkDatabaseReadiness = checkDatabaseReadiness;
