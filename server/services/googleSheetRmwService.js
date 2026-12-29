const { syncGbbData } = require('./gbbSyncService');
const { getProdAccessToken } = require('./prodGoogleAuthService');
const { syncDataKopiMentah, syncPengisianSilo } = require('./upbmSyncService');
const { reportSyncTableStart, reportSyncTableDone } = require('./googleSheetScopeService');

async function syncRmwDivision(allResults, cancelOpts = {}) {
  const { isCancelled } = cancelOpts;
  let imported = 0, duplicates = 0;
  if (isCancelled?.()) return { imported, duplicates, cancelled: true };
  reportSyncTableStart('gbb_penerimaan', 'Penerimaan Kopi Mentah & Pengeluaran UPBM (GBB)', 'RMW');
  try {
    const gbbRes = await syncGbbData();
    const okIn = !gbbRes.errorPenerimaan;
    const okOut = !gbbRes.errorKeluar;
    allResults.push({ table: 'gbb_penerimaan', label: 'Penerimaan Kopi Mentah', pic: 'RMW', tower: 'Non-Tower', imported: gbbRes.insertedPenerimaan || 0, duplicates: 0, message: gbbRes.errorPenerimaan || 'Sinkronisasi GBB Penerimaan berhasil.', success: okIn });
    reportSyncTableDone(gbbRes.insertedPenerimaan || 0, 0);
    reportSyncTableStart('gbb_transaksi_keluar', 'Pengeluaran ke UPBM', 'RMW');
    allResults.push({ table: 'gbb_transaksi_keluar', label: 'Pengeluaran ke UPBM', pic: 'RMW', tower: 'Non-Tower', imported: gbbRes.insertedKeluar || 0, duplicates: 0, message: gbbRes.errorKeluar || 'Sinkronisasi GBB Pengeluaran berhasil.', success: okOut });
    reportSyncTableDone(gbbRes.insertedKeluar || 0, 0);
    imported += (gbbRes.insertedPenerimaan || 0) + (gbbRes.insertedKeluar || 0);
  } catch (rmwErr) {
    console.error('[RMW Sync] GBB gagal:', rmwErr.message);
    allResults.push({ table: 'gbb_penerimaan', label: 'Penerimaan Kopi Mentah', pic: 'RMW', tower: 'Non-Tower', imported: 0, duplicates: 0, message: rmwErr.message, success: false });
    allResults.push({ table: 'gbb_transaksi_keluar', label: 'Pengeluaran ke UPBM', pic: 'RMW', tower: 'Non-Tower', imported: 0, duplicates: 0, message: rmwErr.message, success: false });
    reportSyncTableDone(0, 0);
    reportSyncTableDone(0, 0);
  }

  if (!isCancelled?.() && !allResults.some(r => r.table === 'upbm_data_kopi_mentah')) {
    const { syncAndScanRoastingOrUpbm } = require('./syncScannerBridge');
    try {
      const token = await getProdAccessToken();
      reportSyncTableStart('upbm_data_kopi_mentah', 'Data Kopi Mentah UPBM', 'RMW');
      const dk = await syncDataKopiMentah(token);
      await syncAndScanRoastingOrUpbm('upbm_data_kopi_mentah', token);
      allResults.push({ table: 'upbm_data_kopi_mentah', label: 'Data Kopi Mentah UPBM', pic: 'RMW', tower: 'Non-Tower', imported: dk.inserted || 0, duplicates: dk.updated || 0, message: `Sinkronisasi UPBM KM: ${dk.inserted} baru, ${dk.updated} diperbarui.`, success: true });
      imported += dk.inserted || 0; duplicates += dk.updated || 0;
      reportSyncTableDone(dk.inserted, dk.updated);

      reportSyncTableStart('upbm_pengisian_silo', 'Laporan Pengisian Silo UPBM', 'RMW');
      const ps = await syncPengisianSilo(token);
      await syncAndScanRoastingOrUpbm('upbm_pengisian_silo', token);
      allResults.push({ table: 'upbm_pengisian_silo', label: 'Laporan Pengisian Silo UPBM', pic: 'RMW', tower: 'Non-Tower', imported: ps.inserted || 0, duplicates: ps.updated || 0, message: `Sinkronisasi UPBM Silo: ${ps.inserted} baru, ${ps.updated} diperbarui.`, success: true });
      imported += ps.inserted || 0; duplicates += ps.updated || 0;
      reportSyncTableDone(ps.inserted, ps.updated);
    } catch (uErr) {
      if (!allResults.some(r => r.table === 'upbm_data_kopi_mentah')) {
        allResults.push({ table: 'upbm_data_kopi_mentah', label: 'Data Kopi Mentah UPBM', pic: 'RMW', tower: 'Non-Tower', imported: 0, duplicates: 0, message: uErr.message, success: false });
        reportSyncTableDone(0, 0);
      }
      if (!allResults.some(r => r.table === 'upbm_pengisian_silo')) {
        allResults.push({ table: 'upbm_pengisian_silo', label: 'Laporan Pengisian Silo UPBM', pic: 'RMW', tower: 'Non-Tower', imported: 0, duplicates: 0, message: uErr.message, success: false });
        reportSyncTableDone(0, 0);
      }
    }
  }
  return { imported, duplicates };
}

module.exports = { syncRmwDivision };

