const RMW_TABLE_METADATA = {
  gbb_penerimaan: {
    title: 'Penerimaan Biji Kopi (Inbound)',
    flow: 'INCOMING BAHAN',
    pic: 'RMW',
    tower: 'Non-Tower',
    description: 'Data Kedatangan Truk & Biji Kopi Mentah dari Supplier (Form F/SC/01.06)',
  },
  gbb_transaksi_keluar: {
    title: 'Pengeluaran ke UPBM (Outbound)',
    flow: 'INCOMING BAHAN',
    pic: 'RMW',
    tower: 'Non-Tower',
    description: 'Data Serah Terima Pengeluaran Biji Kopi Mentah dari GBB ke Silo UPBM (Form F/SC/01.05)',
  },
  upbm_data_kopi_mentah: {
    title: 'Data Inload Kopi Mentah UPBM',
    flow: 'UPBM',
    pic: 'RMW',
    tower: 'Non-Tower',
    description: 'Data Penerimaan & Saldo In Biji Kopi Mentah di Silo Cell UPBM',
  },
  upbm_pengisian_silo: {
    title: 'Laporan Pengisian Silo UPBM',
    flow: 'UPBM',
    pic: 'Produksi',
    tower: 'Non-Tower',
    description: 'Checklist Laporan Pengisian Silo Cell Biji Kopi Mentah (Form F/PRO/01.01)',
  },
};

module.exports = { RMW_TABLE_METADATA };

