const { syncGbbData } = require('./gbbSyncService');
const { getProdAccessToken } = require('./prodGoogleAuthService');
const { syncDataKopiMentah, syncPengisianSilo } = require('./upbmSyncService');

async function syncRmwDivision(allResults, cancelOpts = {}) {
  const { isCancelled } = cancelOpts;
  let imported = 0, duplicates = 0;
  if (isCancelled?.()) return { imported, duplicates, cancelled: true };
  try {
    const gbbRes = await syncGbbData();
    allResults.push({ table: 'gbb_penerimaan', label: 'Penerimaan Kopi Mentah', pic: 'RMW', tower: 'Non-Tower', imported: gbbRes.insertedPenerimaan || 0, duplicates: 0, message: 'Sinkronisasi GBB Penerimaan berhasil.', success: true });
    allResults.push({ table: 'gbb_transaksi_keluar', label: 'Pengeluaran ke UPBM', pic: 'RMW', tower: 'Non-Tower', imported: gbbRes.insertedKeluar || 0, duplicates: 0, message: 'Sinkronisasi GBB Pengeluaran berhasil.', success: true });
    imported += (gbbRes.insertedPenerimaan || 0) + (gbbRes.insertedKeluar || 0);
  } catch (rmwErr) {
    allResults.push({ table: 'gbb_penerimaan', label: 'Penerimaan Kopi Mentah', pic: 'RMW', tower: 'Non-Tower', imported: 0, duplicates: 0, message: rmwErr.message, success: false });
    allResults.push({ table: 'gbb_transaksi_keluar', label: 'Pengeluaran ke UPBM', pic: 'RMW', tower: 'Non-Tower', imported: 0, duplicates: 0, message: rmwErr.message, success: false });
  }

  if (!isCancelled?.() && !allResults.some(r => r.table === 'upbm_data_kopi_mentah')) {
    try {
      const token = await getProdAccessToken();
      const dk = await syncDataKopiMentah(token);
      allResults.push({ table: 'upbm_data_kopi_mentah', label: 'Data Kopi Mentah UPBM', pic: 'RMW', tower: 'Non-Tower', imported: dk.inserted || 0, duplicates: dk.updated || 0, message: `Sinkronisasi UPBM KM: ${dk.inserted} baru, ${dk.updated} diperbarui.`, success: true });
      imported += dk.inserted || 0;
      duplicates += dk.updated || 0;

      const ps = await syncPengisianSilo(token);
      allResults.push({ table: 'upbm_pengisian_silo', label: 'Laporan Pengisian Silo UPBM', pic: 'RMW', tower: 'Non-Tower', imported: ps.inserted || 0, duplicates: ps.updated || 0, message: `Sinkronisasi UPBM Silo: ${ps.inserted} baru, ${ps.updated} diperbarui.`, success: true });
      imported += ps.inserted || 0;
      duplicates += ps.updated || 0;

      const { syncAndScanRoastingOrUpbm } = require('./syncScannerBridge');
      syncAndScanRoastingOrUpbm('upbm_data_kopi_mentah', token).catch(() => {});
      syncAndScanRoastingOrUpbm('upbm_pengisian_silo', token).catch(() => {});
    } catch (uErr) {
      allResults.push({ table: 'upbm_data_kopi_mentah', label: 'Data Kopi Mentah UPBM', pic: 'RMW', tower: 'Non-Tower', imported: 0, duplicates: 0, message: uErr.message, success: false });
      allResults.push({ table: 'upbm_pengisian_silo', label: 'Laporan Pengisian Silo UPBM', pic: 'RMW', tower: 'Non-Tower', imported: 0, duplicates: 0, message: uErr.message, success: false });
    }
  }
  return { imported, duplicates };
}

module.exports = { syncRmwDivision };

