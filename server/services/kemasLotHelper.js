const normD = (v) => {
  if (!v) return null;
  if (v instanceof Date && !isNaN(v.getTime())) {
    const p = (n) => String(n).padStart(2, '0');
    return `${v.getFullYear()}-${p(v.getMonth() + 1)}-${p(v.getDate())}`;
  }
  const m = String(v).trim().match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : null;
};

const fmtDmy = (v) => {
  const iso = normD(v);
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
};

const addDays = (iso, delta) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + delta)).toISOString().slice(0, 10);
};

const normShift = (v) => {
  const m = String(v || '').match(/(\d)/);
  return m ? m[1] : '';
};

const uniq = (arr) => [...new Set(arr.map((x) => (x == null ? '' : String(x).trim())).filter((x) => x && x !== '-' && x !== 'null'))];

function splitLots(val, kind = 'karton') {
  if (!val) return [];
  const raw = String(val).replace(/\([^)]*\)/g, ' ');
  const parts = raw
    .split(/\s*[-:;&+,/]\s*(?=[A-Za-z0-9])|[:;&+,/]+/)
    .map((x) => x.replace(/\s+/g, '').toUpperCase())
    .filter((x) => x && x !== '-' && x !== 'NULL');
  return uniq(parts.map((x) => {
    if (kind === 'plastik') {
      if (/^\d{6}$/.test(x)) return `${x.slice(0, 2)}.${x.slice(2, 4)}.${x.slice(4)}`;
      const m4 = x.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
      if (m4) return `${m4[1]}.${m4[2]}.${m4[3].slice(-2)}`;
    }
    return x;
  }));
}

function normFgwLot(noBatch, isPlastik, tglRef) {
  const s = String(noBatch || '').trim();
  if (!s) return '';
  const m = isPlastik && s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) {
    const [, yyyy, a, b] = m;
    const yy = yyyy.slice(-2);
    const ref = normD(tglRef);
    const d1 = `${yyyy}-${a}-${b}`, l1 = `${b}.${a}.${yy}`;
    const d2 = (Number(b) <= 12 && Number(a) <= 31) ? `${yyyy}-${b}-${a}` : null;
    const l2 = d2 ? `${a}.${b}.${yy}` : null;
    if (d2 && ref) {
      const ok1 = d1 <= ref, ok2 = d2 <= ref;
      if (ok2 && (!ok1 || d2 > d1)) return l2;
      if (ok1) return l1;
    }
    return l2 || l1;
  }
  const clean = s.replace(/\s+/g, '').toUpperCase();
  if (isPlastik && /^\d{6}$/.test(clean)) return `${clean.slice(0, 2)}.${clean.slice(2, 4)}.${clean.slice(4)}`;
  return clean;
}

function expandLotQueryVariants(lots, isPlastik) {
  const out = new Set();
  for (const lot of lots || []) {
    const up = String(lot || '').replace(/\s+/g, '').toUpperCase();
    if (!up) continue;
    out.add(up);
    const m = isPlastik && up.match(/^(\d{2})\.(\d{2})\.(\d{2})$/);
    if (m) {
      const [, dd, mm, yy] = m;
      out.add(`${dd}${mm}${yy}`);
      out.add(`20${yy}-${mm}-${dd}`);
      if (Number(dd) <= 12) out.add(`20${yy}-${dd}-${mm}`);
    }
  }
  return [...out];
}

function pickRowsByExactLots(incRows, keywordRe, isPlastik, lots, hMinus1, maxDate) {
  if (!Array.isArray(lots) || lots.length === 0) return [];
  const byType = (incRows || []).filter((r) => keywordRe.test(String(r.nama_barang || '')));
  if (byType.length === 0) return [];
  const inWindow = (r) => { const d = normD(r.tanggal_keluar); return d && d >= hMinus1 && d <= maxDate; };
  const seen = new Set();
  const picked = [];
  for (const lot of lots) {
    const key = lot.toUpperCase();
    const lotRows = byType.filter((r) => {
      const d = normD(r.tanggal_keluar);
      if (!d || d > maxDate) return false;
      return normFgwLot(r.no_batch, isPlastik, r.tgl_kedatangan || r.tanggal_keluar) === key;
    });
    if (lotRows.length === 0) continue;
    const tight = lotRows.filter(inWindow);
    const chosen = tight.length > 0
      ? tight
      : lotRows.filter((r) => normD(r.tanggal_keluar) === lotRows.map((x) => normD(x.tanggal_keluar)).sort().pop());
    for (const r of chosen) {
      const rid = r.id ?? `${r.no_batch}|${r.tanggal_keluar}|${r.no_bon_packing || ''}`;
      if (!seen.has(rid)) { seen.add(rid); picked.push(r); }
    }
  }
  return picked.sort((a, b) => (normD(a.tgl_kedatangan) || '').localeCompare(normD(b.tgl_kedatangan) || '') || (normD(a.tanggal_keluar) || '').localeCompare(normD(b.tanggal_keluar) || '') || (a.id || 0) - (b.id || 0));
}

module.exports = { normD, fmtDmy, addDays, normShift, uniq, splitLots, normFgwLot, expandLotQueryVariants, pickRowsByExactLots };
