---
name: clean-dashboard-ui
description: Aturan UI/UX untuk dashboard industri yang bersih, simpel, dan tidak ramai. Gunakan setiap kali membuat atau mengubah tampilan halaman.
---

# Prinsip Utama & Standar Visual
1. Satu layar, satu tugas utama. Tampilkan langkah yang sedang dikerjakan saja.
2. Maksimal 1 tombol utama (solid) per layar; tombol lain berupa outline/ghost.
3. Hindari kotak di dalam kotak. Maksimal 1 level card (`bg-white`); pisahkan bagian dengan spasi, bukan garis atau border berlebihan.
4. Progressive disclosure: opsi muncul bertahap setelah pilihan sebelumnya dibuat.
5. **Palet Warna Industri Kopi Matang (SJA Standard)**:
   - **Sidebar Utama**: `#0f625c` (Deep Pine Forest Teal).
   - **Header Brand**: `#0f625c` dengan logo badge `bg-white/10 border border-white/20 rounded-2xl` berikon cangkir emas `#c2ba59` dan garis `border-b border-white/10`.
   - **Section Headers**: `#93cec5` (`MAIN MENU`, `DATA MANAGEMENT`) huruf kapital berjarak renggang.
   - **Kanvas / Background Halaman**: `#EFF2F5` (Cool Soft Light Gray) agar card `bg-white` terangkat secara visual dengan kedalaman alami tanpa silau.
   - **Menu Aktif (Active State)**: White Pill `#ffffff` (radius 14px) dengan teks & ikon `#134e4a` (kontras balik tegas 10.2:1 WCAG AAA).
   - **Menu Inaktif**: Solid white `#ffffff` (100% opasitas, font-weight 700) bebas dari color fringing dan blur subpixel Windows. Hover `hover:bg-white/12`.
   - **Tombol Bawah**: White pill Logout button (`bg-white text-[#134e4a] rounded-xl font-extrabold`).
   - **Status DB**: Label `#a6dad1` dan status aktif `#4ca853`.
6. **Ukuran Layout Baku (Dimensions)**:
   - Sidebar Terbuka (*Expanded*): `w-64` / `256px` (`16rem`) agar label panjang (*Batch Traceability*, *Quality Audit Report*) tidak terpotong.
   - Sidebar Menciut (*Collapsed Rail*): `w-18` / `72px` (`4.5rem`) simetris untuk floating logo dan indikator status database.
   - Tinggi Brand Header: `h-16` / `64px` (`4rem`).
7. **Ketajaman Tipografi & Rendering Teks**:
   - Wajib aktifkan CSS smoothing: `-webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale;`.
   - Font UI: **Plus Jakarta Sans** (x-height tinggi, tajam di resolusi kecil).
   - Font Angka/Batch/Kode: **JetBrains Mono** monospaced (angka nol berlubang, zero misinterpretation).
   - Kontras Slate Opacity: `text-slate-900` (`#0f172a`) untuk judul/metrik, `text-slate-500` (`#64748b`) untuk deskripsi, `text-slate-400` untuk sub-badge. Hindari hitam murni `#000000` di atas putih untuk mencegah *vibration glare*.
   - Auto-DPI Normalizer: Mengunci kerapatan piksel monitor (`var targetZoom = 1.25 / dpr; document.documentElement.style.zoom = targetZoom;`) agar tidak pecah/blur pada display DPI 150%.
8. Spasi lega: padding card minimal 24px, jarak antar bagian minimal 24px.
9. Pilihan sedikit (2-6) tampil sebagai chip/segmented control, bukan dropdown atau kartu besar.
10. **Standar Icon-Only Button & Micro-Interactions**:
    - Tombol aksi sekunder wajib berupa **Icon-Only Button** simetris (`h-9 w-9` / `h-8 w-8`) tanpa teks untuk efisiensi ruang vertikal.
    - Wajib ada **Floating Micro-Tooltip** (`group-hover:opacity-100`) agar keterangan langsung muncul melayang saat kursor menyentuh ikon.
    - Wajib ada **Micro-Interactions** taktil: `hover:scale-105`, `hover:shadow-md`, dan `active:scale-95`.
    - Ikon SVG ber-kontras tinggi (`text-slate-800`, `stroke-width="2.5"`). Peringatan dinamis wajib berdenyut (`animate-ping`) dan hilang otomatis saat data lengkap (lihat skill `interactive-icon-ui`).

# Pola halaman data
- Stepper: Pilih sumber -> Periksa data -> Kirim.
- Preview wajib sebelum kirim, dengan kode warna baru/duplikat/error.
- Tombol kirim terkunci sampai ada konfirmasi centang.

# Animasi
- Hanya `transform` dan `opacity`, durasi 200-350ms, easing cubic-bezier(0.22, 1, 0.36, 1).
- Hormati prefers-reduced-motion.
- Animasi untuk memberi umpan balik, bukan dekorasi. Icon mengambang hanya pada elemen aktif.

# Checklist sebelum selesai
- Apakah ada elemen yang bisa dihapus tanpa mengurangi fungsi?
- Apakah mata langsung tahu aksi utama?
- Apakah teks terbaca di mode terang dan gelap, dan layout rapi di HP?