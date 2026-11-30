---
name: interactive-icon-ui
description: Standar wajib UI/UX untuk setiap tombol icon-only di seluruh sistem: wajib menerapkan Floating Micro-Tooltip, efek responsif Micro-Interactions (hover & tactile active state), serta format Icon-Only Button yang seragam dan ber-kontras tinggi.
---

# Standar Wajib Icon-Only Button & Micro-Interactions

Setiap kali membuat, mengubah, atau menambahkan tombol yang hanya berupa ikon (*Icon-Only Button*) di dashboard traceability PT. Santos Jaya Abadi, WAJIB mematuhi 3 aturan baku berikut:

---

## 1. Tombol Ikon Tanpa Teks: Icon-Only Button (Compact Action Button)
- **Tujuan**: Menghemat ruang vertikal (*high data-to-ink ratio*), mencegah layout berjejal, dan menjaga antarmuka tetap industrial-clean.
- **Ukuran Baku**:
  - Ukuran standar toolbar/header: `h-9 w-9` (36×36 px), `rounded-xl`.
  - Ukuran kompak tabel/inline: `h-8 w-8` (32×32 px), `rounded-lg`.
  - Kontainer: `flex items-center justify-center shrink-0 border shadow-2xs cursor-pointer`.
- **Ketajaman Ikon (SVG)**:
  - Gunakan `stroke-width="2"` s.d. `stroke-width="2.5"` agar garis tajam dan tidak pudar.
  - Warna ikon netral wajib kontras tinggi: `text-slate-700 dark:text-slate-200` atau `text-slate-800` (hindari `text-slate-400`/`500` yang pudar di atas background putih).
  - Background tombol: `bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-700`.

---

## 2. Keterangan Melayang: Tooltip (Floating Micro-Tooltip / Info-Tip)
- **Tujuan**: Karena tombol tidak memiliki teks label, keterangannya WAJIB langsung muncul melayang saat kursor menyentuh ikon (*hover*).
- **Struktur Standar (Tailwind Group-Hover)**:
  Wajib membungkus tombol dengan wrapper `relative group`:
  ```html
  <div class="relative group">
    <button type="button" class="..." title="Deskripsi Lengkap">
      <!-- SVG Icon -->
    </button>
    <!-- Floating Micro-Tooltip -->
    <span class="pointer-events-none absolute -bottom-8.5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-lg bg-slate-900 px-2 py-1 text-[10px] font-semibold text-white shadow-lg opacity-0 group-hover:opacity-100 transition-all duration-150 z-30">
      Keterangan Ikon
    </span>
  </div>
  ```
- **Fallback Aksesibilitas**: Tetap cantumkan atribut `title="..."` pada tombol `<button>` untuk aksesibilitas dan perangkat sentuh.

---

## 3. Efek Interaktif Taktil: Micro-Interactions (Hover & Tactile Feedback State)
- **Tujuan**: Ikon harus terasa hidup, responsif, dan memberikan umpan balik taktil seperti memencet tombol panel mesin fisik pabrik.
- **Daftar Kelas Wajib**:
  - `transition-all duration-150` (animasi transisi mulus dan cepat, tidak lambat).
  - **Hover State**:
    - `hover:scale-105` (sedikit terangkat ~5%).
    - `hover:shadow-md` (bayangan naik).
    - `hover:border-slate-400 dark:hover:border-slate-500` (penegasan garis batas).
  - **Active / Click State**:
    - `active:scale-95` (efek membal ke dalam saat diklik).

---

## 4. Fitur Tambahan: Dynamic Pulsing Alert Badge (Kedip Peringatan Otomatis)
Jika tombol ikon mewakili status yang memerlukan aksi lapangan atau data belum terisi (misal: verifikasi parameter audit):
- Tambahkan lencana sudut berkedip (**`animate-ping`**):
  ```html
  <span v-if="dataBelumTerisi" class="absolute -top-1 -right-1 flex h-3 w-3 pointer-events-none">
    <span class="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-80"></span>
    <span class="relative inline-flex rounded-full h-3 w-3 bg-rose-600 border border-white text-[7.5px] font-black text-white items-center justify-center leading-none shadow-xs">!</span>
  </span>
  ```
- **Auto-Hide**: Lencana peringatan ini **WAJIB otomatis hilang** begitu seluruh data/parameter yang dibutuhkan sudah terpenuhi.

---

## Checklist Implementasi Ikon:
1. [ ] Apakah tombol berupa *icon-only* berukuran simetris (`h-9 w-9` atau `h-8 w-8`)?
2. [ ] Apakah wrapper memiliki kelas `relative group` dan di dalamnya ada balon *floating micro-tooltip*?
3. [ ] Apakah terdapat efek *hover:scale-105*, *hover:shadow-md*, dan *active:scale-95*?
4. [ ] Apakah ikon SVG memiliki kontras tinggi (`stroke-width="2.5"` / `text-slate-800`)?
5. [ ] Jika ada status pending/warning, apakah badge berdenyut (*pulsing*) dan otomatis hilang saat tuntas?

