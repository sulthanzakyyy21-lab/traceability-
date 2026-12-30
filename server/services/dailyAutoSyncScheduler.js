const pool = require('../db');
const { recordAuditLog } = require('./auditLogService');
const {
  DEFAULT_TIME_ZONE,
  parseDailySyncTime,
  getWallClockParts,
  getActiveCycleDate,
  computeNextDailyRun,
} = require('../utils/dailySyncTimeHelper');

const state = {
  enabled: false,
  timeLabel: '00:00',
  hour: 0,
  minute: 0,
  timeZone: DEFAULT_TIME_ZONE,
  isRunning: false,
  nextRunAt: null,
  lastRunAt: null,
  lastStatus: null,
  lastTrigger: null,
  lastCycleDate: null,
  lastSummary: null,
};

let dailyTimer = null;
let catchUpTimer = null;
let intervalTimer = null;

async function defaultHasCycleCompleted(cycleDate) {
  const [rows] = await pool.query(
    "SELECT 1 FROM `audit_logs` WHERE action = 'DAILY_AUTO_SYNC' AND record_id = ? LIMIT 1",
    [cycleDate]
  );
  return rows.length > 0;
}

async function executeScheduledDailySync({ syncFn, auditFn = recordAuditLog, trigger = 'scheduled', now = new Date() } = {}) {
  if (state.isRunning) return null;
  state.isRunning = true;
  const cycleDate = getActiveCycleDate(now, { hour: state.hour, minute: state.minute, timeZone: state.timeZone });
  const tag = trigger === 'catchup' ? `DailySync Catch-Up (${cycleDate})` : `DailySync ${state.timeLabel}`;
  try {
    const syncUnified = syncFn || require('./googleSheetService').syncUnifiedTables;
    console.log(`[${tag}] Memulai penarikan otomatis...`);
    const triggerSource = trigger === 'catchup' ? 'daily_catchup' : 'daily_auto';
    const result = await syncUnified({ division: 'all', tower: 'all', force: false, triggerSource });
    const ok = result?.success !== false;
    state.lastRunAt = new Date().toISOString();
    state.lastStatus = ok ? 'success' : 'error';
    state.lastTrigger = trigger;
    state.lastCycleDate = ok ? cycleDate : state.lastCycleDate;
    state.lastSummary = {
      totalTables: result?.totalTables || 0,
      totalImported: result?.totalImported || 0,
      totalDuplicates: result?.totalDuplicates || 0,
      failedCount: result?.failedCount || 0,
      durationSeconds: result?.durationSeconds || '0.0s',
      cached: Boolean(result?.cached),
      cancelled: Boolean(result?.cancelled),
      error: result?.error || null,
    };
    const failNote = state.lastSummary.failedCount > 0 ? `, ${state.lastSummary.failedCount} GAGAL` : '';
    console.log(`[${tag}] Selesai: +${state.lastSummary.totalImported} baru, ${state.lastSummary.totalDuplicates} duplikat dari ${state.lastSummary.totalTables} tabel${failNote} (${state.lastSummary.durationSeconds})`);
    await auditFn({
      username: 'system',
      role: 'system',
      action: ok ? 'DAILY_AUTO_SYNC' : 'DAILY_AUTO_SYNC_ERROR',
      tableName: 'all_tables',
      recordId: cycleDate,
      afterData: { ...state.lastSummary, trigger, cycleDate },
      reason: trigger === 'catchup'
        ? `Tarik susulan otomatis (jadwal ${state.timeLabel} ${state.timeZone} terlewat saat server mati)`
        : `Tarik otomatis harian pukul ${state.timeLabel} (${state.timeZone})`,
    }).catch(() => {});
    return result;
  } catch (err) {
    state.lastRunAt = new Date().toISOString();
    state.lastStatus = 'error';
    state.lastTrigger = trigger;
    state.lastSummary = { error: err.message };
    console.error(`[${tag}] Error:`, err.message);
    return null;
  } finally {
    state.isRunning = false;
  }
}

async function runMissedDailySyncIfNeeded(deps = {}) {
  if (!state.enabled || state.isRunning) return { ran: false, reason: 'disabled_or_busy' };
  const now = deps.now || new Date();
  const { delayMs } = computeNextDailyRun(now, { hour: state.hour, minute: state.minute, timeZone: state.timeZone });
  if (delayMs <= 60000) return { ran: false, reason: 'next_run_imminent' };

  const cycleDate = getActiveCycleDate(now, { hour: state.hour, minute: state.minute, timeZone: state.timeZone });
  const hasCompletedFn = deps.hasCycleCompletedFn || defaultHasCycleCompleted;
  try {
    const alreadyDone = await hasCompletedFn(cycleDate);
    if (alreadyDone) return { ran: false, reason: 'already_completed', cycleDate };
  } catch (err) {
    console.warn(`[DailySync Catch-Up] Gagal cek histori ${cycleDate}:`, err.message);
    return { ran: false, reason: 'history_check_failed' };
  }
  const result = await executeScheduledDailySync({ ...deps, trigger: 'catchup', now });
  return { ran: true, cycleDate, result };
}

function scheduleNextTick(deps, minDelayMs = 0) {
  if (dailyTimer) { clearTimeout(dailyTimer); dailyTimer = null; }
  if (!state.enabled) { state.nextRunAt = null; return; }
  const { nextRunAt, delayMs } = computeNextDailyRun(new Date(), {
    hour: state.hour,
    minute: state.minute,
    timeZone: state.timeZone,
    minDelayMs,
  });
  state.nextRunAt = nextRunAt.toISOString();
  dailyTimer = setTimeout(async () => {
    await executeScheduledDailySync({ ...deps, trigger: 'scheduled' });
    scheduleNextTick(deps, 60000);
  }, Math.max(50, delayMs));
  dailyTimer.unref?.();
}

function startIntervalAutoSyncIfEnabled(syncFn) {
  if (intervalTimer) { clearInterval(intervalTimer); intervalTimer = null; }
  if (process.env.AUTO_SYNC_ENABLED !== 'true') return;
  const intervalMinutes = parseInt(process.env.AUTO_SYNC_INTERVAL_MINUTES, 10) || 5;
  const runPoll = async () => {
    try {
      const fn = syncFn || require('./googleSheetService').syncUnifiedTables;
      await fn({ division: 'all', tower: 'all', force: false });
    } catch (e) { console.error('[AutoSync] Error:', e.message); }
  };
  setTimeout(runPoll, 10000).unref?.();
  intervalTimer = setInterval(runPoll, intervalMinutes * 60 * 1000);
  intervalTimer.unref?.();
  console.log(`🔄 Auto-sync interval aktif setiap ${intervalMinutes} menit`);
}

function startDailyAutoSyncScheduler(options = {}) {
  if (catchUpTimer) { clearTimeout(catchUpTimer); catchUpTimer = null; }
  const isTest = process.env.NODE_ENV === 'test' || String(process.env.DB_NAME || '').endsWith('_test');
  const parsed = parseDailySyncTime(options.timeStr || process.env.DAILY_SYNC_TIME || '00:00');
  const enabledFlag = options.enabled !== undefined ? Boolean(options.enabled) : process.env.DAILY_SYNC_ENABLED !== 'false';

  state.enabled = Boolean(enabledFlag && !isTest);
  state.hour = parsed.hour;
  state.minute = parsed.minute;
  state.timeLabel = parsed.label;
  state.timeZone = options.timeZone || process.env.DAILY_SYNC_TIMEZONE || DEFAULT_TIME_ZONE;

  const deps = {
    syncFn: options.syncFn,
    auditFn: options.auditFn || recordAuditLog,
    hasCycleCompletedFn: options.hasCycleCompletedFn,
  };
  scheduleNextTick(deps, 0);

  if (state.enabled) {
    console.log(`🕛 Tarik otomatis harian aktif: setiap pukul ${state.timeLabel} (${state.timeZone}) -> berikutnya ${state.nextRunAt}`);
    const catchUpDelay = Number.isFinite(options.catchUpDelayMs) ? options.catchUpDelayMs : 12000;
    catchUpTimer = setTimeout(() => { runMissedDailySyncIfNeeded(deps); }, Math.max(50, catchUpDelay));
    catchUpTimer.unref?.();
  } else {
    console.log('⏸️ Tarik otomatis harian dinonaktifkan.');
  }
  if (!isTest) startIntervalAutoSyncIfEnabled(options.syncFn);
  return { ...state };
}

function stopDailyAutoSyncScheduler() {
  state.enabled = false;
  state.nextRunAt = null;
  if (dailyTimer) { clearTimeout(dailyTimer); dailyTimer = null; }
  if (catchUpTimer) { clearTimeout(catchUpTimer); catchUpTimer = null; }
  if (intervalTimer) { clearInterval(intervalTimer); intervalTimer = null; }
}

module.exports = {
  parseDailySyncTime,
  getWallClockParts,
  getActiveCycleDate,
  computeNextDailyRun,
  executeScheduledDailySync,
  runMissedDailySyncIfNeeded,
  startDailyAutoSyncScheduler,
  stopDailyAutoSyncScheduler,
  getDailySyncScheduleState: () => ({ ...state }),
};
