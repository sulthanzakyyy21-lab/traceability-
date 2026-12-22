window.SJA_ACCESS_MATRIX = {
  roles: [
    { key: 'admin', label: 'Super Admin', short: 'Admin', scope: 'Administrasi, Sync, Explorer & Setting' },
    { key: 'manager_all', label: 'Manager (Semua Divisi)', short: 'Manager', scope: 'Persetujuan Checklist Semua Divisi (Produksi, QC, PA, FGW, RMW)' },
    { key: 'produksi', label: 'Produksi', short: 'Produksi', scope: 'Traceability + Pemeriksaan Blok Produksi' },
    { key: 'qc', label: 'Analis QC', short: 'QC', scope: 'Traceability + Pemeriksaan Blok QC' },
    { key: 'pa', label: 'Analis PA', short: 'PA', scope: 'Traceability + Pemeriksaan Blok PA' },
    { key: 'fgw', label: 'FGW', short: 'FGW', scope: 'Traceability + Pemeriksaan Blok FGW' },
    { key: 'rmw', label: 'RMW', short: 'RMW', scope: 'Traceability + Pemeriksaan Blok RMW' },
    { key: 'viewer', label: 'Viewer / Auditor', short: 'Viewer', scope: 'Pantau Traceability & Status Blok' }
  ],

  moduleMatrix: [
    {
      module: 'Traceability Lengkap & Alur 12 Flow Batch',
      endpoint: 'GET /api/trace & /api/trace/work-orders',
      access: {
        admin: { level: 'full', text: 'Penuh' },
        staff: { level: 'full', text: 'Lihat alur' },
        spv: { level: 'full', text: 'Lihat alur' },
        manager: { level: 'full', text: 'Lihat alur' },
        viewer: { level: 'full', text: 'Lihat alur' }
      }
    },
    {
      module: 'Pemeriksaan Departemen: Bukti Mentah MySQL Blok PIC',
      endpoint: 'GET /api/review',
      access: {
        admin: { level: 'limited', text: 'Pantau status' },
        staff: { level: 'scoped', text: 'Dept. sendiri' },
        spv: { level: 'scoped', text: 'Dept. sendiri' },
        manager: { level: 'full', text: 'Semua Divisi (Tinjau)' },
        viewer: { level: 'limited', text: 'Status semua' }
      }
    },
    {
      module: 'Pemeriksaan Tahap 1 & Pengajuan ke Manager',
      endpoint: 'POST /api/review/:unit (submit)',
      access: {
        admin: { level: 'none', text: 'Tidak' },
        staff: { level: 'scoped', text: 'Dept. sendiri' },
        spv: { level: 'scoped', text: 'Dept. sendiri (Sama)' },
        manager: { level: 'none', text: 'Tidak' },
        viewer: { level: 'none', text: 'Tidak' }
      }
    },
    {
      module: 'Pemeriksaan Tahap 2: Setujui / Kembalikan Checklist Divisi (1 Klik)',
      endpoint: 'POST /api/review/division (approve / return)',
      access: {
        admin: { level: 'none', text: 'Tidak' },
        staff: { level: 'none', text: 'Tidak' },
        spv: { level: 'none', text: 'Tidak' },
        manager: { level: 'full', text: 'Semua Divisi (1 klik / per blok)' },
        viewer: { level: 'none', text: 'Tidak' }
      }
    },
    {
      module: 'Dashboard Integritas Data per Area (Scanner)',
      endpoint: '/api/scanner/* (terfilter role)',
      access: {
        admin: { level: 'full', text: 'Semua Area' },
        staff: { level: 'scoped', text: 'Area sendiri' },
        spv: { level: 'scoped', text: 'Area sendiri' },
        manager: { level: 'full', text: 'Semua Area' },
        viewer: { level: 'none', text: 'Terkunci' }
      }
    },
    {
      module: 'Data Ingestion, Explorer & Google Sync',
      endpoint: '/api/import, /api/gsheet',
      access: {
        admin: { level: 'full', text: 'Penuh' },
        staff: { level: 'none', text: 'Ditolak' },
        spv: { level: 'none', text: 'Ditolak' },
        manager: { level: 'none', text: 'Ditolak' },
        viewer: { level: 'none', text: 'Ditolak' }
      }
    },
    {
      module: 'Setting: Kelola Akun (Buat, Penugasan, Reset Sandi, Hapus), Backup & Audit Log',
      endpoint: '/api/auth/users*, /api/backup*, /api/audit-logs',
      access: {
        admin: { level: 'full', text: 'Khusus Super Admin' },
        staff: { level: 'none', text: 'Ditolak' },
        spv: { level: 'none', text: 'Ditolak' },
        manager: { level: 'none', text: 'Ditolak' },
        viewer: { level: 'none', text: 'Ditolak' }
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
      units: 'Packing, Rework, Dryer, Evaporation, Extraction (disahkan) · Roasting, UPBM, Mass Balance (SOP belum sah)',
      hasSource: true,
      staff: 'Isi parameter, periksa bukti & ajukan ke Manager',
      spv: 'Isi parameter, periksa bukti & ajukan ke Manager (hak sama Staff)',
      manager: '1 klik Setujui Checklist Divisi / Kembalikan (tanpa edit parameter)'
    },
    {
      role: 'qc',
      label: 'Analis QC',
      units: 'Packing, Rework, Dryer, Evaporation, Extraction (disahkan) · Distribusi, Roasting, Incoming Bahan/Kemas (SOP belum sah)',
      hasSource: true,
      staff: 'Isi parameter, periksa bukti & ajukan ke Manager',
      spv: 'Isi parameter, periksa bukti & ajukan ke Manager (hak sama Staff)',
      manager: '1 klik Setujui Checklist Divisi / Kembalikan (tanpa edit parameter)'
    },
    {
      role: 'pa',
      label: 'Analis PA',
      units: 'Packing, Rework, Dryer, Evaporation, Extraction (tanggal packing) · Water Process (SOP belum sah)',
      hasSource: true,
      staff: 'Isi parameter, periksa bukti & ajukan ke Manager',
      spv: 'Isi parameter, periksa bukti & ajukan ke Manager (hak sama Staff)',
      manager: '1 klik Setujui Checklist Divisi / Kembalikan (tanpa edit parameter)'
    },
    {
      role: 'fgw',
      label: 'FGW',
      units: 'Distribusi fgw_distribusi (disahkan) · Incoming Kemas (SOP belum sah)',
      hasSource: true,
      staff: 'Periksa Distribusi & ajukan ke Manager',
      spv: 'Periksa Distribusi & ajukan ke Manager',
      manager: '1 klik Setujui Checklist FGW / Kembalikan (akun berbeda)'
    },
    {
      role: 'rmw',
      label: 'RMW',
      units: 'Incoming Bahan (keterkaitan lot ke batch belum disahkan SOP)',
      hasSource: false,
      staff: 'Lihat status · pengajuan ditahan SOP',
      spv: 'Lihat status · pengajuan ditahan SOP',
      manager: 'Pantau status · belum dapat disetujui'
    }
  ],

  summarizeRole(role, jobLevel) {
    if (role === 'admin') return 'Akses Penuh Administrasi, Sync, Explorer & Setting';
    if (role === 'manager_all' || jobLevel === 'manager') {
      return 'Manager (Semua Divisi) · Tinjau bukti MySQL & setujui/kembalikan checklist seluruh divisi (Produksi, QC, PA, FGW, RMW)';
    }
    if (role === 'viewer') return 'Lihat Traceability Lengkap & Pantau Status Semua Blok (Tanpa Mutasi)';
    const div = this.divisionMatrix.find((d) => d.role === role);
    if (!div) return 'Peran tidak dikenali';
    if (!jobLevel) return `${div.label} · Jabatan belum ditetapkan (Aksi pemeriksaan terkunci)`;
    const lvlAction = jobLevel === 'staff' ? div.staff : div.spv;
    return `Traceability Lengkap + ${div.label}: ${lvlAction}`;
  }
};
