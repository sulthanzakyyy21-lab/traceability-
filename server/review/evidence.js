const { fail } = require('./policy');
const units = [
  ...[['packing','Packing'],['dryer','Dryer'],['evaporation','Evaporasi'],['extraction','Ekstraksi']].map(([id,label])=>({id,label,role:'produksi',src:id})),
  ...['dryer','feed_tank','final_tank','evaporasi','tank_system','pure_aroma','hydro','aroma','grinding','mesh'].map(key=>({id:`qc_${key}`,label:`QC · ${key.replaceAll('_',' ')}`,role:'qc',src:`qc_${key}`})),
  ...[['pa_fwt','Air proses'],['pa_cip','CIP'],['pa_emp','Environmental swab'],['pa_abe','Air Bacteria Exposed']].map(([src,label])=>({id:src,label:`${label} · pada tanggal packing`,role:'pa',src})),
  {id:'fgw',label:'Distribusi barang jadi',role:'fgw'}, {id:'rmw',label:'Penerimaan bahan baku',role:'rmw'}
];
async function evidence(conn, unit, {batch,tahun,tower}) {
  if (!unit.src) return [];
  const full = `${tower === '1'?'A':'B'}${batch.padStart(3,'0')}/${String(tahun).slice(-2)}`;
  let sql, params;
  if (unit.role === 'pa') {
    const dateCol=unit.src==='pa_fwt' || (unit.src==='pa_cip' && tower==='1') ? 'Tanggal & Waktu' : 'Tanggal';
    sql = `SELECT p.* FROM ${unit.src}_t${tower} p WHERE DATE(p.\`${dateCol}\`) IN (SELECT DATE(tanggal) FROM packing_tower_${tower} WHERE batch=? AND YEAR(tanggal)=?) ORDER BY p.id`;
    params = [batch,tahun];
  } else {
    const tbl = unit.role === 'qc' ? `${unit.src}_t${tower}` : `${unit.src}_tower_${tower}`;
    sql = `SELECT * FROM \`${tbl}\` WHERE TRIM(Batch) IN (?,?,?,?,?) AND (YEAR(Tanggal)=? OR RIGHT(TRIM(Tanggal),5)=CONCAT('/',?)) ORDER BY id`;
    params = [batch,batch.padStart(3,'0'),`${batch}.0`,full,`${batch}/${String(tahun).slice(-2)}`,tahun,tahun];
  }
  try {
    const [rows] = await conn.query(`${sql} LIMIT 2001`,params);
    if(rows.length>2000) fail(422,'Bukti melebihi batas formulir. Jangan verifikasi potongan data.');
    return rows;
  } catch (err) {
    if (['ER_NO_SUCH_TABLE','ER_BAD_FIELD_ERROR'].includes(err.code)) return [];
    throw err;
  }
}
module.exports={units,evidence};
