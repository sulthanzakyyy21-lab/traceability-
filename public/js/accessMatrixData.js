window.SJA_ACCESS_MATRIX = {
  roles: [
    { key: 'admin', label: 'Super Admin', short: 'Admin', scope: 'Semua Modul & Administrasi' },
    { key: 'produksi', label: 'Produksi', short: 'Produksi', scope: 'Review Divisi Produksi' },
    { key: 'qc', label: 'Analis QC', short: 'QC', scope: 'Review Divisi QC' },
    { key: 'pa', label: 'Analis PA', short: 'PA', scope: 'Review Divisi PA' },
    { key: 'fgw', label: 'FGW', short: 'FGW', scope: 'Status Distribusi (Terkunci)' },
    { key: 'rmw', label: 'RMW', short: 'RMW', scope: 'Status Bahan Baku (Terkunci)' },
    { key: 'viewer', label: 'Viewer / Auditor', short: 'Viewer', scope: 'Pantau Status Batch' }
  ],

  moduleMatrix: [
    {
      module: 'Dashboard Overview & Direktori WO',
      endpoint: '/ & /api/trace/work-orders',
      access: {
        admin: { level: 'full', text: 'Penuh' },
        staff: { level: 'none', text: 'Ditolak' },
        spv: { level: 'none', text: 'Ditolak' },
        manager: { level: 'none', text: 'Ditolak' },
        viewer: { level: 'none', text: 'Ditolak' }
      }
    },
    {
      module: 'Batch Traceability & Form F/QC/01.030',
      endpoint: '/api/trace & /api/trace/session',
      access: {
        admin: { level: 'full', text: 'Penuh' },
        staff: { level: 'none', text: 'Ditolak' },
        spv: { level: 'none', text: 'Ditolak' },
        manager: { level: 'none', text: 'Ditolak' },
        viewer: { level: 'none', text: 'Ditolak' }
      }
    },
    {
      module: 'Data Ingestion, Google Sheets Sync & Scanner',
      endpoint: '/api/import, /api/gsheet, /api/scanner',
      access: {
        admin: { level: 'full', text: 'Penuh' },
        staff: { level: 'none', text: 'Ditolak' },
        spv: { level: 'none', text: 'Ditolak' },
        manager: { level: 'none', text: 'Ditolak' },
        viewer: { level: 'none', text: 'Ditolak' }
      }
    },
    {
      module: 'Data Explorer Lintas Divisi & Ekspor',
      endpoint: '/api/trace/table*',
      access: {
        admin: { level: 'full', text: 'Penuh' },
        staff: { level: 'none', text: 'Ditolak' },
        spv: { level: 'none', text: 'Ditolak' },
        manager: { level: 'none', text: 'Ditolak' },
        viewer: { level: 'none', text: 'Ditolak' }
      }
    },
    {
      module: 'Setting: Kelola Akun, Backup & Jejak Audit Global',
      endpoint: '/api/auth/users*, /api/backup*, /api/audit-logs',
      access: {
        admin: { level: 'full', text: 'Penuh' },
        staff: { level: 'none', text: 'Ditolak' },
        spv: { level: 'none', text: 'Ditolak' },
        manager: { level: 'none', text: 'Ditolak' },
        viewer: { level: 'none', text: 'Ditolak' }
      }
    },
    {
      module: 'Pemeriksaan Bukti Mentah MySQL Divisi',
      endpoint: 'GET /api/review',
      access: {
        admin: { level: 'limited', text: 'Bukan form review' },
        staff: { level: 'scoped', text: 'Divisi sendiri' },
        spv: { level: 'scoped', text: 'Divisi sendiri' },
        manager: { level: 'scoped', text: 'Divisi sendiri' },
        viewer: { level: 'none', text: 'Tidak ada baris' }
      }
    },
    {
      module: 'Ajukan Verifikasi Bagian ke SPV',
      endpoint: 'POST /api/review/:unit (submit)',
      access: {
        admin: { level: 'none', text: 'Tidak' },
        staff: { level: 'scoped', text: 'Divisi sendiri' },
        spv: { level: 'none', text: 'Tidak' },
        manager: { level: 'none', text: 'Tidak' },
        viewer: { level: 'none', text: 'Tidak' }
      }
    },
    {
      module: 'Verifikasi / Kembalikan Pengajuan',
      endpoint: 'POST /api/review/:unit (verify / return)',
      access: {
        admin: { level: 'none', text: 'Tidak' },
        staff: { level: 'none', text: 'Tidak' },
        spv: { level: 'scoped', text: 'Akun berbeda' },
        manager: { level: 'none', text: 'Tidak' },
        viewer: { level: 'none', text: 'Tidak' }
      }
    },
    {
      module: 'Buka Kembali Bagian Terverifikasi',
      endpoint: 'POST /api/review/:unit (reopen)',
      access: {
        admin: { level: 'none', text: 'Tidak' },
        staff: { level: 'none', text: 'Tidak' },
        spv: { level: 'none', text: 'Tidak' },
        manager: { level: 'scoped', text: 'Dengan alasan' },
        viewer: { level: 'none', text: 'Tidak' }
      }
    },
    {
      module: 'Pantau Progres Status Bagian Lintas Divisi',
      endpoint: 'GET /api/review (proyeksi status)',
      access: {
        admin: { level: 'limited', text: 'Status semua' },
        staff: { level: 'limited', text: 'Status div. lain' },
        spv: { level: 'limited', text: 'Status div. lain' },
        manager: { level: 'limited', text: 'Status div. lain' },
        viewer: { level: 'limited', text: 'Status semua' }
      }
    },
    {
      module: 'Profil & Ubah Kata Sandi Pribadi',
      endpoint: 'GET /api/auth/me & PUT /api/auth/change-password',
      access: {
        admin: { level: 'full', text: 'Sendiri' },
        staff: { level: 'full', text: 'Sendiri' },
        spv: { level: 'full', text: 'Sendiri' },
        manager: { level: 'full', text: 'Sendiri' },
        viewer: { level: 'full', text: 'Sendiri' }
      }
    }
  ],

  divisionMatrix: [
    {
      role: 'produksi',
      label: 'Produksi',
      units: 'Packing, Dryer, Evaporasi, Ekstraksi (Tower 1 & 2)',
      hasSource: true,
      staff: 'Periksa & ajukan per bagian',
      spv: 'Verifikasi / kembalikan (akun berbeda)',
      manager: 'Pantau & buka kembali'
    },
    {
      role: 'qc',
      label: 'Analis QC',
      units: 'Dryer, Feed Tank, Final Tank, Evaporasi, Tank System, Pure Aroma, Hydro, Aroma, Grinding, Mesh',
      hasSource: true,
      staff: 'Periksa & ajukan per kelompok uji',
      spv: 'Verifikasi / kembalikan (akun berbeda)',
      manager: 'Pantau & buka kembali'
    },
    {
      role: 'pa',
      label: 'Analis PA',
      units: 'Air Proses (FWT), CIP, EMP, ABE pada tanggal packing',
      hasSource: true,
      staff: 'Periksa & ajukan per kelompok',
      spv: 'Verifikasi / kembalikan (akun berbeda)',
      manager: 'Pantau & buka kembali'
    },
    {
      role: 'fgw',
      label: 'FGW',
      units: 'Distribusi barang jadi (belum ada tabel sumber terpetakan)',
      hasSource: false,
      staff: 'Lihat status · terkunci',
      spv: 'Terkunci tanpa bukti',
      manager: 'Pantau status'
    },
    {
      role: 'rmw',
      label: 'RMW',
      units: 'Penerimaan bahan baku (belum ada tabel sumber terpetakan)',
      hasSource: false,
      staff: 'Lihat status · terkunci',
      spv: 'Terkunci tanpa bukti',
      manager: 'Pantau status'
    }
  ],

  summarizeRole(role, jobLevel) {
    if (role === 'admin') return 'Akses Penuh Administrasi, Explorer, Sync & Setting';
    if (role === 'viewer') return 'Pantau Status Lintas Divisi (Tanpa Baris Mentah)';
    const div = this.divisionMatrix.find((d) => d.role === role);
    if (!div) return 'Peran tidak dikenali';
    if (!jobLevel) return `${div.label} · Belum ada jabatan (Terkunci)`;
    const lvlAction = jobLevel === 'staff' ? div.staff : jobLevel === 'spv' ? div.spv : div.manager;
    return `${div.label}: ${lvlAction}`;
  }
};
