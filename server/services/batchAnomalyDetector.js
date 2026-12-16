const xlsx = require('xlsx');
const { isSpreadsheetFormulaError, parseBatchNumber } = require('./scannerHelpers');

const STRICT_BATCH_SLASH_RE = /^(?:trial\s+)?(?:[AB])?\s*(\d{1,4})[A-Za-z]?(?:[\s-_]+(?:trial|rework|sample|uji))?\s*\/\s*\d{2,4}(?:[\s._-]*[A-Za-z])?$/i;
const STRICT_BATCH_TRIAL_RE = /^trial\s+(\d{1,4})(?:[\s-_]*[A-Za-z])?$/i;
const STRICT_BATCH_MAIN_RE = /^(?:[AB]\s*)?(\d{1,4})(?:\s*[-_.]*\s*[A-Za-z])?(?:[\s-_]+(?:trial(?:\s*\d+)?|rework|hold|sample|uji(?:\s*coba)?))?(?:\s*\([^)]*\))?$/i;

/**
 * Validasi format nomor batch ketat untuk tabel sekuensial (menolak typo huruf acak seperti "t28").
 */
function parseStrictSequentialBatch(rawVal) {
  if (rawVal === null || rawVal === undefined) return { status: 'empty', num: null, fallbackNum: null };
  const s = String(rawVal).trim();
  if (!s || s === '-') return { status: 'empty', num: null, fallbackNum: null };
  if (s.startsWith('=') || isSpreadsheetFormulaError(s)) return { status: 'formula', num: null, fallbackNum: null };
  if ((s.match(/\//g) || []).length > 1) return { status: 'invalid', num: null, fallbackNum: null };

  const m = s.match(STRICT_BATCH_SLASH_RE) || s.match(STRICT_BATCH_TRIAL_RE) || s.match(STRICT_BATCH_MAIN_RE);
  if (m) {
    const num = parseInt(m[1], 10);
    return Number.isInteger(num) && num > 0 ? { status: 'valid', num, fallbackNum: num } : { status: 'invalid', num: null, fallbackNum: null };
  }
  return { status: 'invalid', num: null, fallbackNum: parseBatchNumber(s) };
}

function findNextValidBatches(entries, startIdx, year, maxLookahead = 5) {
  const out = [];
  for (let j = startIdx + 1; j < entries.length && out.length < maxLookahead; j++) {
    const e = entries[j];
    if (e.effectiveYear !== year) break;
    if (e.parsedStrict.status === 'valid') out.push(e.parsedStrict.num);
  }
  return out;
}

function resolveNeighborContext(prevBatch, nextBatches, rawVal) {
  const nextB = nextBatches[0] || null;
  const digits = String(rawVal || '').replace(/\D+/g, '');
  if (digits && prevBatch && String(prevBatch).endsWith(digits)) return String(prevBatch);
  if (digits && nextB && String(nextB).endsWith(digits)) return String(nextB);
  const ctx = new Set();
  if (prevBatch) ctx.add(String(prevBatch));
  if (nextB) ctx.add(String(nextB));
  return [...ctx].join(',') || null;
}

/**
 * Analisis berurutan 28 tabel ber-batch (kecuali Roasting).
 * Lonjakan/penurunan sementara yg kembali ke urutan asal tidak menyeret batch di antaranya.
 */
function analyzeBatchSequence(entries, columns, batchColIdx, colMapping, emitBatchIssue) {
  if (!Array.isArray(entries) || entries.length === 0 || batchColIdx === -1) return;
  const bLetter = colMapping[batchColIdx] !== -1 ? xlsx.utils.encode_col(colMapping[batchColIdx]) : null;
  const colName = columns[batchColIdx] || 'Batch';

  for (const entry of entries) {
    entry.parsedStrict = entry.hasBatchFormulaErr
      ? { status: 'formula', num: null, fallbackNum: null }
      : parseStrictSequentialBatch(entry.parsedBatch || entry.rawBatch);
  }

  let prevBatch = null;
  let prevYear = null;

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const res = entry.parsedStrict;
    const nextBatches = findNextValidBatches(entries, i, entry.effectiveYear, 5);

    if (res.status === 'formula') continue;
    if (res.status === 'empty') {
      if (entry.meaningfulCount >= 3) {
        emitBatchIssue(entry, 'error', colName, entry.rawBatch, 'Nomor Batch kosong pada baris aktif — baris gagal masuk pelacakan batch.', bLetter, null);
      }
      continue;
    }
    if (res.status === 'invalid') {
      const ctx = resolveNeighborContext(prevBatch, nextBatches, entry.rawBatch);
      emitBatchIssue(
        entry, 'error', colName, entry.rawBatch,
        `Format nomor batch tidak valid ("${entry.rawBatch}") — kemungkinan salah ketik nomor batch.`,
        bLetter, ctx
      );
      continue;
    }

    const bNum = res.num;
    entry.resolvedBatchNum = bNum;

    if (prevBatch !== null && prevYear === entry.effectiveYear) {
      const diffDown = prevBatch - bNum;
      const diffUp = bNum - prevBatch;

      if (diffDown > 0 && diffDown <= 30) {
        emitBatchIssue(
          entry, 'error', colName, entry.rawBatch,
          `Urutan Batch mundur (Batch ${bNum} setelah Batch ${prevBatch}) — periksa salah ketik nomor batch.`,
          bLetter, String(bNum)
        );
      } else if (diffDown > 30) {
        const backCount = nextBatches.filter((nb) => nb >= prevBatch - 2).length;
        const immediateBack = nextBatches[0] !== undefined && nextBatches[0] >= prevBatch - 2;
        if (immediateBack || backCount >= 2) {
          emitBatchIssue(
            entry, 'error', colName, entry.rawBatch,
            `Nomor Batch anjlok drastis ke ${bNum} di tengah urutan ${prevBatch} — kemungkinan salah ketik nomor batch.`,
            bLetter, `${bNum},${prevBatch}`
          );
          continue;
        }
      } else if (diffUp > 1) {
        // Cek apakah ini typo lonjakan sementara yg segera turun kembali (mis. 318->328->318 atau 339->341->340)
        const returnedBelow = nextBatches.find((nb) => nb < bNum && (nb === prevBatch || nb === prevBatch + 1));
        if (returnedBelow !== undefined) {
          const ctxSet = new Set([String(bNum), String(returnedBelow)]);
          if (returnedBelow === prevBatch) ctxSet.add(String(prevBatch));
          emitBatchIssue(
            entry, 'error', colName, entry.rawBatch,
            `Nomor Batch melompat ke ${bNum} mendahului Batch ${returnedBelow} (setelah ${prevBatch}) — kemungkinan salah ketik nomor batch.`,
            bLetter, [...ctxSet].join(',')
          );
          continue;
        }
        if (diffUp <= 15) {
          const missed = [];
          for (let m = prevBatch + 1; m < bNum; m++) missed.push(String(m));
          const ctx = [String(bNum), ...missed].join(',');
          emitBatchIssue(
            entry, 'error', colName, entry.rawBatch,
            `Nomor Batch melompat dari ${prevBatch} ke ${bNum} (terlewat Batch ${missed.join(', ')}) — mohon periksa kembali urutan batch, kemungkinan salah ketik atau ada baris yang belum tercatat.`,
            bLetter, ctx
          );
        } else {
          const backCount = nextBatches.filter((nb) => nb <= prevBatch + 5).length;
          const immediateBack = nextBatches[0] !== undefined && nextBatches[0] <= prevBatch + 5;
          if (immediateBack || backCount >= 2) {
            emitBatchIssue(
              entry, 'error', colName, entry.rawBatch,
              `Nomor Batch melonjak drastis ke ${bNum} di tengah urutan ${prevBatch} — kemungkinan salah ketik nomor batch.`,
              bLetter, `${bNum},${prevBatch}`
            );
            continue;
          }
        }
      }
    }

    prevBatch = bNum;
    prevYear = entry.effectiveYear;
  }
}

module.exports = {
  parseStrictSequentialBatch,
  analyzeBatchSequence,
};
