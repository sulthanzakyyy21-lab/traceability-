const DEFAULT_TIME_ZONE = 'Asia/Jakarta';

function parseDailySyncTime(raw = '00:00') {
  const m = String(raw || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return { hour: 0, minute: 0, label: '00:00' };
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (!Number.isInteger(h) || !Number.isInteger(min) || h < 0 || h > 23 || min < 0 || min > 59) {
    return { hour: 0, minute: 0, label: '00:00' };
  }
  return { hour: h, minute: min, label: `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}` };
}

function getWallClockParts(date, timeZone = DEFAULT_TIME_ZONE) {
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const p = Object.fromEntries(fmt.formatToParts(date).map((x) => [x.type, x.value]));
  return {
    year: Number(p.year),
    month: Number(p.month),
    day: Number(p.day),
    hour: Number(p.hour) % 24,
    minute: Number(p.minute),
    second: Number(p.second),
  };
}

function getActiveCycleDate(now = new Date(), { hour = 0, minute = 0, timeZone = DEFAULT_TIME_ZONE } = {}) {
  const cur = getWallClockParts(now, timeZone);
  const curSec = cur.hour * 3600 + cur.minute * 60 + cur.second;
  const targetSec = hour * 3600 + minute * 60;
  const ref = curSec < targetSec ? getWallClockParts(new Date(now.getTime() - 86400 * 1000), timeZone) : cur;
  return `${ref.year}-${String(ref.month).padStart(2, '0')}-${String(ref.day).padStart(2, '0')}`;
}

function computeNextDailyRun(now = new Date(), { hour = 0, minute = 0, timeZone = DEFAULT_TIME_ZONE, minDelayMs = 0 } = {}) {
  const nowMs = now.getTime();
  const cur = getWallClockParts(now, timeZone);
  const targetSec = hour * 3600 + minute * 60;
  let deltaSec = targetSec - (cur.hour * 3600 + cur.minute * 60 + cur.second);
  if (deltaSec <= 0) deltaSec += 86400;

  let candidateMs = Math.floor(nowMs / 1000) * 1000 + deltaSec * 1000;
  const check = getWallClockParts(new Date(candidateMs), timeZone);
  let diffSec = targetSec - (check.hour * 3600 + check.minute * 60 + check.second);
  if (diffSec > 43200) diffSec -= 86400;
  if (diffSec < -43200) diffSec += 86400;
  candidateMs += diffSec * 1000;

  while (candidateMs - nowMs <= Math.max(0, minDelayMs)) candidateMs += 86400 * 1000;
  return { nextRunAt: new Date(candidateMs), delayMs: candidateMs - nowMs };
}

module.exports = {
  DEFAULT_TIME_ZONE,
  parseDailySyncTime,
  getWallClockParts,
  getActiveCycleDate,
  computeNextDailyRun,
};
