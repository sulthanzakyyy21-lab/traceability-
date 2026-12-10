/**
 * Extract normalized raw coffee bean family codes from `Jenis Kopi Mentah`.
 * Examples:
 *  - "019 VP" -> ["19"]
 *  - "019 VO & 019 VP" -> ["19"]
 *  - "019 VO & VP" -> ["19"]
 *  - "018 IN" / "18 LT" -> ["18"]
 *  - "06 BY" -> ["6"]
 */
function extractBeanTypeCodes(rawVal) {
  const clean = String(rawVal || '').trim().toUpperCase();
  if (!clean || clean === '-' || clean === 'N/A') return [];

  const numMatches = clean.match(/\d+/g);
  if (numMatches && numMatches.length > 0) {
    const normalized = numMatches.map((n) => String(parseInt(n, 10)));
    return [...new Set(normalized)];
  }
  return [clean];
}

/**
 * Filter roasting rows so only rows matching the single dominant raw coffee
 * bean type (`Jenis Kopi Mentah`) are kept for a traced batch.
 * Rows with empty/blank `Jenis Kopi Mentah` are preserved so valid operator
 * rows with missing text are not accidentally dropped.
 */
function filterConsistentBeanType(rows) {
  if (!Array.isArray(rows) || rows.length <= 1) return rows || [];

  const codeCounts = new Map();
  for (const row of rows) {
    const codes = extractBeanTypeCodes(row['Jenis Kopi Mentah']);
    if (codes.length === 1) {
      codeCounts.set(codes[0], (codeCounts.get(codes[0]) || 0) + 1);
    }
  }

  if (codeCounts.size <= 1) return rows;

  let dominantCode = null;
  let maxCount = -1;
  for (const [code, count] of codeCounts.entries()) {
    if (count > maxCount) {
      maxCount = count;
      dominantCode = code;
    }
  }

  if (!dominantCode) return rows;

  const filtered = rows.filter((row) => {
    const codes = extractBeanTypeCodes(row['Jenis Kopi Mentah']);
    if (codes.length === 0) return true;
    return codes.every((c) => c === dominantCode);
  });

  return filtered.length > 0 ? filtered : rows;
}

module.exports = { extractBeanTypeCodes, filterConsistentBeanType };
