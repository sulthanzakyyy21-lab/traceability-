function excelValueToString(val) {
  if (val === null || val === undefined || val === '') return null;
  if (val instanceof Date) {
    const pad = (n) => String(n).padStart(2, '0');
    let dObj = val;
    const hRaw = dObj.getHours(), miRaw = dObj.getMinutes(), sRaw = dObj.getSeconds();
    // Kompensasi pergeseran timezone SheetJS (misal 23:59:48): bulatkan ke hari berikutnya
    if (hRaw === 23 && miRaw >= 59 && sRaw >= 40) {
      dObj = new Date(dObj.getTime() + (60 - sRaw + 5) * 1000);
    }
    let y = dObj.getFullYear();
    if (y === 1899 || y === 1900) return `${pad(dObj.getHours())}:${pad(dObj.getMinutes())}:${pad(dObj.getSeconds())}`;
    if (y === 2055) y = 2025;
    if (y > 2030 || y < 2000) y = new Date().getFullYear();
    const mo = pad(dObj.getMonth() + 1), d = pad(dObj.getDate());
    const finalH = pad(dObj.getHours()), finalMi = pad(dObj.getMinutes()), finalS = pad(dObj.getSeconds());
    if (finalH === '00' && finalMi === '00' && dObj.getSeconds() <= 15) {
      return `${y}-${mo}-${d}`;
    }
    return `${y}-${mo}-${d} ${finalH}:${finalMi}:${finalS}`;
  }

  let str = String(val).trim();
  if (str === '' || str === '1/0/00' || str === '0/0/00' || str.includes('/00/') || str.startsWith('0000-00-00') || str.endsWith('-00')) {
    return null;
  }

  const dateMatch = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})(.*)$/);
  if (dateMatch) {
    let p1 = parseInt(dateMatch[1], 10), p2 = parseInt(dateMatch[2], 10), yr = parseInt(dateMatch[3], 10);
    const rest = dateMatch[4] ? dateMatch[4].trim() : '';
    if (yr < 100) yr = 2000 + yr;
    if (yr === 2055) yr = 2025;
    if (yr < 2000 || yr > 2030) yr = new Date().getFullYear();
    const isMMDD = (p1 <= 12 && p2 > 12);
    const day = isMMDD ? p2 : p1;
    const month = isMMDD ? p1 : p2;
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      const pad = (n) => String(n).padStart(2, '0');
      const datePart = `${yr}-${pad(month)}-${pad(day)}`;
      const cleanRest = rest ? rest.replace(/^(\d):/, '0$1:') : '';
      return cleanRest ? `${datePart} ${cleanRest}` : datePart;
    }
  }

  if (/^2020\d-/.test(str)) str = str.replace(/^2020(\d)-/, '202$1-');
  return str;
}

module.exports = { excelValueToString };
