# Matriks akses dan verifikasi batch

**Aturan keputusan:** centang berarti SPV dari divisi pemilik telah memeriksa revisi bukti bagian tersebut. Centang bukan tanda bahwa batch boleh dirilis. Jam selesai WO, dua tanda tangan lapangan lama, keberadaan baris MySQL, serta hasil sinkronisasi bukan persetujuan SPV.

## Lima divisi × tiga jabatan

| Divisi / bagian yang tampil di form | Staff | SPV | Manager |
|---|---|---|---|
| Produksi: packing, dryer, evaporasi, ekstraksi dalam **satu form batch** | Periksa dan ajukan per bagian | Verifikasi atau kembalikan | Pantau dan buka kembali |
| QC: hasil dryer, feed tank, final tank, evaporasi, tank system, pure aroma, hydro, aroma, grinding, mesh | Periksa dan ajukan per kelompok uji | Verifikasi atau kembalikan | Pantau dan buka kembali |
| FGW: distribusi barang jadi | Lihat status; pengajuan terkunci tanpa sumber | Terkunci tanpa bukti | Pantau status |
| RMW: penerimaan bahan baku | Lihat status; pengajuan terkunci tanpa sumber | Terkunci tanpa bukti | Pantau status |
| PA: air proses, CIP, EMP, ABE pada tanggal packing di tower yang dipilih | Periksa dan ajukan per kelompok | Verifikasi atau kembalikan | Pantau dan buka kembali |

Semua tanda tangan berlaku untuk satu **batch + tahun + tower + bagian**. Akun SPV tidak boleh memeriksa pengajuan yang dibuat akun yang sama, termasuk setelah pindah jabatan. Manager tidak mengambil alih tugas SPV. Admin mengelola penugasan, bukan menandatangani. Departemen teks bebas pada profil bukan sumber izin.

## Matriks tampilan

| Tampilan / fungsi | Staff | SPV | Manager | Viewer | Admin |
|---|---|---|---|---|---|
| Login, profil sendiri, ubah kata sandi (API) | Sendiri | Sendiri | Sendiri | Sendiri | Sendiri |
| Pemeriksaan batch: bukti mentah MySQL | Divisi sendiri | Divisi sendiri | Divisi sendiri | Tidak | Tidak di form review |
| Progres bagian lain | Status | Status | Status | Status semua | Status semua |
| Ajukan setelah memeriksa bukti | Ya, sendiri¹ | Tidak | Tidak | Tidak | Tidak |
| Verifikasi / kembalikan dengan alasan | Tidak | Ya, sendiri¹ | Tidak | Tidak | Tidak |
| Buka kembali dengan alasan | Tidak | Tidak | Ya, sendiri¹ | Tidak | Tidak |
| Dashboard lama, Batch Traceability menyeluruh, Inspect, Quality Audit Report / cetak, direktori WO & timer | Tidak | Tidak | Tidak | Tidak | Ya, administrasi |
| Data Explorer lintas divisi, ekspor, input/impor, sinkronisasi dan scanner | Tidak | Tidak | Tidak | Tidak | Ya |
| Akun, penugasan, backup/restore, audit log global | Tidak | Tidak | Tidak | Tidak | Ya |

¹ Hanya bagian milik divisi akun aktif. Staff tidak mengubah data sumber melalui form ini. Koreksi di sumber dilakukan melalui proses yang berwenang, lalu data diperiksa kembali. API memproyeksikan hanya nama bagian, divisi, kode bagian dan status untuk divisi lain; baris sumber, catatan dan identitas pemeriksa tidak dikirim. Halaman `/app` sementara mengarah ke portal utama karena klien React lama belum memiliki form dan autentikasi terlingkup.

## Status dan pengecualian

| Kondisi | Yang terlihat | Langkah berikutnya |
|---|---|---|
| Tidak ada sumber atau tidak ada baris cocok | Data tidak ditemukan | Tidak dapat diajukan; jangan isi dengan contoh audit |
| Penarikan berhasil, ada bukti | Belum diverifikasi | Staff memeriksa baris, mencentang konfirmasi pemeriksaan, lalu mengajukan |
| Sudah diajukan | Menunggu SPV | SPV meninjau bukti yang sama, memverifikasi atau mengembalikan dengan alasan |
| SPV menyetujui | ✓ Terverifikasi SPV | Divisi pemilik dapat melihat akun SPV dan waktu; divisi lain hanya status |
| SPV mengembalikan atau Manager membuka kembali | Belum diverifikasi | Staff melihat alasan dan mengajukan ulang |
| Bukti saat ini tidak sama dengan bukti pengajuan/persetujuan | Belum diverifikasi, atau Data tidak ditemukan | Ulangi dari Staff; klik dengan revisi usang ditolak |
| Database gagal diakses | Pesan gagal dan tidak ada keputusan baru | Pulihkan koneksi; tarik ulang, jangan menganggap hasilnya kosong atau sah |

FGW/RMW adalah **peran organisasi**, bukan domain data tambahan. Meskipun ada modul gudang lama di repositori, belum ada pemetaan yang disahkan untuk form ini dalam batas tiga domain proyek. Roasting, UPBM, neraca massa, rework dan incoming bahan kemas juga tidak diberi centang oleh bagian lain. PA pada tanggal packing adalah bukti harian tower, bukan klaim bahwa setiap sampel berasal dari batch tersebut. Cocokkan cakupan ini dengan SOP sebelum memperluas atau menggunakan untuk keputusan rilis.

## Aktivasi aman (belum dijalankan)

1. Siapkan salinan staging dan backup teruji. Pastikan schema aktual memiliki `users`, `audit_logs`, tabel sumber dan kolom yang diperlukan. Jalankan skrip `server/db/migrations/division-review-v1.sql` **sekali** pada schema staging yang dipilih sebelum memasang kode baru. Skrip memperluas enum, menambah jabatan nullable dan tabel keputusan; tidak mempromosikan akun atau mengubah tanda tangan lama. Untuk instalasi kosong, siapkan tabel dasar dan provision akun Admin pribadi melalui prosedur DBA lebih dahulu; migrasi tidak membuat akun dengan sandi bawaan.
2. Admin menugaskan akun **pribadi** lewat Kelola Akun → Ubah penugasan atau Buat Akun Baru. Jangan gunakan akun bersama. Nonaktifkan atau ganti kredensial bawaan lama sebelum aktivasi, dan batasi akses workstation bersama yang masih menyimpan salinan lokal dari versi lama. Rilis ini tidak menghapus cache pengguna lama atau bukti historis.
3. Uji kelima divisi dan tiga jabatan dengan data staging: tarik tanpa centang; Staff → SPV berbeda; penolakan lintas divisi; akses URL langsung; perubahan data di antara dua klik; dua SPV bersamaan; reopen dengan alasan; akun nonaktif; kebersihan tampilan saat ganti akun. Bandingkan baris form dengan MySQL untuk kedua tower dan format batch/tanggal aktual. Uji kasus tanpa tabel/kolom, DB putus, dan log audit gagal. Wajibkan verifikasi negatif untuk FGW/RMW tanpa sumber.
4. Periksa tiap aksi pada `audit_logs` (identitas, bagian, status sebelum/sesudah, revisi, waktu, alasan). Kegagalan menulis audit membatalkan mutasi. Persetujuan lama dan WO `completed` tidak dimigrasikan menjadi verifikasi baru. Jangan hitung semua batch selesai dari form ini.
5. Setelah UAT dan persetujuan pemilik proses, lakukan backup produksi, jadwalkan downtime singkat untuk perubahan enum, baru migrasikan dan deploy. Jika gagal: hentikan aksi baru, pertahankan tabel review dan audit, pulihkan versi aplikasi di lingkungan dengan akses dibatasi. Jangan membuka kembali endpoint lama ke semua divisi; jangan mengecilkan enum yang sudah dipakai atau menghapus riwayat. Pemulihan data memerlukan keputusan DBA berdasarkan backup teruji.
