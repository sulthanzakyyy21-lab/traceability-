const { test } = require('node:test');
const assert = require('node:assert/strict');
const { fetchBufferWithRetry, retryableFetch } = require('../server/utils/fetchWithRetry');

function makeEconnresetError() {
  const cause = new Error('read ECONNRESET');
  cause.code = 'ECONNRESET';
  const err = new TypeError('fetch failed');
  err.cause = cause;
  return err;
}

test('AutoRetry: pulih otomatis saat ECONNRESET di fetch() dan di tengah stream arrayBuffer()', async () => {
  let calls = 0;
  const mockFetch = async () => {
    calls++;
    if (calls === 1) throw makeEconnresetError();
    if (calls === 2) {
      return {
        ok: true,
        status: 200,
        async arrayBuffer() { throw makeEconnresetError(); },
      };
    }
    return {
      ok: true,
      status: 200,
      async arrayBuffer() { return Uint8Array.from([80, 75, 3, 4]).buffer; },
    };
  };

  const buf = await fetchBufferWithRetry('https://example.test/pa', {}, {
    maxAttempts: 3,
    baseDelayMs: 5,
    label: 'PA Test',
    fetchImpl: mockFetch,
  });
  assert.equal(calls, 3);
  assert.deepEqual([...buf], [80, 75, 3, 4]);
});

test('AutoRetry: retry pada HTTP 503 dan tidak retry pada HTTP 403', async () => {
  let calls503 = 0;
  const res503 = await retryableFetch('https://example.test/meta', {}, {
    maxAttempts: 3,
    baseDelayMs: 5,
    fetchImpl: async () => {
      calls503++;
      return calls503 === 1 ? { ok: false, status: 503 } : { ok: true, status: 200 };
    },
  });
  assert.equal(calls503, 2);
  assert.equal(res503.status, 200);

  let calls403 = 0;
  await assert.rejects(
    () => fetchBufferWithRetry('https://example.test/forbidden', {}, {
      maxAttempts: 3,
      baseDelayMs: 5,
      fetchImpl: async () => {
        calls403++;
        return { ok: false, status: 403 };
      },
      onErrorStatus: (res) => new Error(`HTTP ${res.status}`),
    }),
    /HTTP 403/
  );
  assert.equal(calls403, 1);
});

test('AutoRetry: langsung berhenti saat dibatalkan (AbortSignal)', async () => {
  const ac = new AbortController();
  let calls = 0;
  await assert.rejects(
    () => fetchBufferWithRetry('https://example.test/abort', { signal: ac.signal }, {
      maxAttempts: 3,
      baseDelayMs: 50,
      fetchImpl: async () => {
        calls++;
        ac.abort();
        const err = new Error('Aborted');
        err.name = 'AbortError';
        throw err;
      },
    }),
    (err) => err.name === 'AbortError'
  );
  assert.equal(calls, 1);
});
