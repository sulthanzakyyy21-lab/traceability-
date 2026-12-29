const RETRYABLE_CODES = new Set([
  'ECONNRESET',
  'ETIMEDOUT',
  'EPIPE',
  'ECONNREFUSED',
  'ENOTFOUND',
  'EAI_AGAIN',
  'UND_ERR_SOCKET',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_BODY_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT',
]);

const RETRYABLE_HTTP_STATUS = new Set([429, 500, 502, 503, 504]);

function isAbortError(err, signal) {
  if (signal?.aborted) return true;
  return Boolean(err && (err.name === 'AbortError' || err.code === 'ABORT_ERR'));
}

function getErrorCode(err) {
  return err?.cause?.code || err?.code || '';
}

function isRetryableFetchError(err, signal) {
  if (isAbortError(err, signal)) return false;
  const code = getErrorCode(err);
  if (code && RETRYABLE_CODES.has(code)) return true;
  const msg = String(err?.message || '').toLowerCase();
  return msg.includes('fetch failed') || msg.includes('econnreset') || msg.includes('socket hang up') || msg.includes('network');
}

function sleepWithAbort(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      const abortErr = new Error('The operation was aborted.');
      abortErr.name = 'AbortError';
      return reject(abortErr);
    }
    const timer = setTimeout(() => {
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      const abortErr = new Error('The operation was aborted.');
      abortErr.name = 'AbortError';
      reject(abortErr);
    };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
  });
}

async function retryableFetch(url, fetchOptions = {}, retryOptions = {}) {
  const { maxAttempts = 3, baseDelayMs = 2000, label = 'Google Sheets', fetchImpl = fetch } = retryOptions;
  const signal = fetchOptions?.signal;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await fetchImpl(url, fetchOptions);
      if (RETRYABLE_HTTP_STATUS.has(res.status) && attempt < maxAttempts) {
        const delayMs = baseDelayMs * Math.pow(2, attempt - 1);
        console.warn(`[AutoRetry] ${label} HTTP ${res.status}, coba ulang ${attempt + 1}/${maxAttempts} dalam ${delayMs}ms...`);
        await sleepWithAbort(delayMs, signal);
        continue;
      }
      return res;
    } catch (err) {
      if (!isRetryableFetchError(err, signal) || attempt >= maxAttempts) throw err;
      const delayMs = baseDelayMs * Math.pow(2, attempt - 1);
      const reason = getErrorCode(err) || err.message || 'network error';
      console.warn(`[AutoRetry] ${label} gagal (${reason}), coba ulang ${attempt + 1}/${maxAttempts} dalam ${delayMs}ms...`);
      await sleepWithAbort(delayMs, signal);
    }
  }
}

async function fetchBufferWithRetry(url, fetchOptions = {}, retryOptions = {}) {
  const { maxAttempts = 3, baseDelayMs = 2000, label = 'Google Sheets', fetchImpl = fetch, onErrorStatus } = retryOptions;
  const signal = fetchOptions?.signal;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await fetchImpl(url, fetchOptions);
      if (!res.ok) {
        if (RETRYABLE_HTTP_STATUS.has(res.status) && attempt < maxAttempts) {
          const delayMs = baseDelayMs * Math.pow(2, attempt - 1);
          console.warn(`[AutoRetry] ${label} HTTP ${res.status}, coba ulang ${attempt + 1}/${maxAttempts} dalam ${delayMs}ms...`);
          await sleepWithAbort(delayMs, signal);
          continue;
        }
        if (typeof onErrorStatus === 'function') throw onErrorStatus(res);
        throw new Error(`${label} gagal (HTTP ${res.status}).`);
      }
      const arrayBuffer = await res.arrayBuffer();
      return Buffer.from(arrayBuffer);
    } catch (err) {
      if (!isRetryableFetchError(err, signal) || attempt >= maxAttempts) throw err;
      const delayMs = baseDelayMs * Math.pow(2, attempt - 1);
      const reason = getErrorCode(err) || err.message || 'network error';
      console.warn(`[AutoRetry] ${label} terputus (${reason}), coba ulang ${attempt + 1}/${maxAttempts} dalam ${delayMs}ms...`);
      await sleepWithAbort(delayMs, signal);
    }
  }
}

module.exports = {
  isRetryableFetchError,
  retryableFetch,
  fetchBufferWithRetry,
};
