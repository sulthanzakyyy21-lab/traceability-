const FGW_TABLE_METADATA = {
  fgw_distribusi: {
    key: 'fgw_distribusi',
    label: 'Distribusi Finished Goods (FGW)',
    title: 'Distribusi Finished Goods (FGW)',
    flow: 'DISTRIBUSI',
    pic: 'FGW',
    tower: 'Non-Tower',
    sheetKeyword: 'database',
    keywords: [
      'asal barang',
      'tanggal produksi',
      'jumlah in (box)',
      'tanggal keluar',
      'no. sj',
      'no pol',
      'penyebaran',
      'stock',
      'sisa box',
    ],
    description: 'Data Stok Gudang & Pengiriman Barang Jadi (Upload CSV/Excel)',
  },
};

module.exports = { FGW_TABLE_METADATA };
