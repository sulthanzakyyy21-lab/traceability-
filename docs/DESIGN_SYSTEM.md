# Industrial Design System & Visual Specification
**PT. Santos Jaya Abadi — Traceability Platform**

---

## 1. Dimensi Layout (*Layout Dimensions*)

| Elemen | Nilai Tailwind | Nilai CSS | Alasan Teknis |
| :--- | :--- | :--- | :--- |
| **Sidebar Terbuka (*Expanded*)** | `w-64` | `256px` (`16rem`) | Ruang napas optimal agar label panjang (*Batch Traceability*, *Quality Audit Report*) tidak terpotong atau berhimpitan dengan badge counter. |
| **Sidebar Menciut (*Collapsed / Mini Rail*)** | `w-18` | `72px` (`4.5rem`) | Lebar presisi untuk memusatkan ikon menu, *floating logo*, dan indikator live database secara simetris. |
| **Header Brand (*Logo Section*)** | `h-16` | `64px` (`4rem`) | Sejajar rasio pandang mata pertama (*first-fold focal point*). |
| **Topbar Navigasi Header** | `h-14` | `56px` (`3.5rem`) | Header sticky solid opaque tanpa efek tembus pandang (*zero transparency*). |

---

## 2. Palet Warna (*Industrial Color Palette*)

Warna sidebar mengadopsi nuansa **Deep Pine Teal Industri Kopi yang Sejuk & Berkontras Tinggi**:

* **Latar Belakang Sidebar Utama:** `#0f625c` (*Deep Pine Forest Teal*). Memberikan kontras solid dan mewah terhadap kanvas halaman tanpa rasa silau atau suram.
* **Header Brand & Logo Badge:** `#0f625c` dengan garis pembatas halus `border-b border-white/10`. Badge logo berlatar `bg-white/10 border border-white/20 rounded-2xl` dengan ikon kopi bernuansa emas `#c2ba59`.
* **Section Headers (`MAIN MENU`, `DATA MANAGEMENT`):** `#93cec5` (minty teal lembut, `text-[10.5px] font-extrabold uppercase tracking-widest`).
* **Warna Teks Menu Inaktif:** Solid `#ffffff` (Putih murni 100% tanpa penurunan opasitas agar teks tetap padat, tebal, dan bebas dari efek blur/fringe Windows DirectWrite).
* **Warna Teks Menu Saat Di-hover:** `#ffffff` (`text-white`) dengan latar lembut `hover:bg-white/12`.
* **Warna Tombol / Tab Aktif (*Active State*):**
  * **Background Pill Aktif:** `#ffffff` (Kapsul meluncur putih murni dengan radius sudut lengkung `rounded-2xl` / 14px).
  * **Teks & Ikon Menu Aktif:** `#134e4a` (Deep rich teal / *Tailwind Teal-900*).
  * *Hasil Visual:* Kontras balik (*inverted contrast*) sebesar **10.2:1 (WCAG AAA)** yang sangat tajam dan terbaca seketika.
* **Tombol Bawah (Logout White Pill Button):**
  * Bentuk pill putih murni: `bg-white text-[#134e4a] rounded-xl font-extrabold text-[13px] py-2.5 px-4 shadow-sm hover:bg-slate-50`.
* **Indikator Database MySQL:**
  * Label: `Database MySQL:` bernuansa `#a6dad1`.
  * Status: Titik berkedip hijau `#4ca853` dengan teks `Active` `#4ca853`.

---

## 3. Warna Kanvas Halaman (*Canvas / Background Color*)

* **Warna Latar Utama Seluruh Web:** `#EFF2F5` (*Cool Soft Light Gray* / Abu-abu terang sejuk).
* **Mengapa bukan putih `#ffffff`?**
  Jika latar belakangnya putih murni dan kartu di dalamnya juga putih, mata tidak bisa membedakan batas antar-kartu tanpa garis tepi tebal. Dengan latar `#EFF2F5`, semua kartu putih di atasnya (`bg-white`) otomatis tampak "terangkat" dengan sendirinya, memberikan kedalaman visual (*depth*) alami yang tenang dan tidak melelahkan mata meski ditatap berjam-jam saat jam kerja pabrik.

---

## 4. Rahasia Ketajaman Teks & Font (*High-Definition Typography*)

Ketajaman font yang tinggi dihasilkan dari kombinasi **4 teknik rendering CSS modern**:

### 1. Anti-Aliasing Mesin Render (`antialiased`)
Pada tag `<body>`, disematkan properti:
```css
-webkit-font-smoothing: antialiased;
-moz-osx-font-smoothing: grayscale;
```
Secara *default*, browser di Windows cenderung merender font tebal dengan teknik *subpixel rendering* yang kerap memunculkan bayangan warna pelangi/blur di pinggir huruf. Perintah `antialiased` memaksa piksel font dihaluskan menggunakan skala abu-abu murni (*grayscale smoothing*), sehingga lekukan huruf menjadi padat, tegas, dan tajam seperti cetakan kertas.

### 2. Tipografi Modern Berdasarkan Fungsi
* **Antarmuka Utama:** **Plus Jakarta Sans**. Memiliki *x-height* (tinggi huruf kecil) lebih tinggi dan rongga dalam (*counters*) yang lebar, menjaga keterbacaan huruf kecil (`e`, `a`, `c`, `s`) pada ukuran `10px`–`12px`.
* **Data Angka, Batch & Kode Mesin:** **JetBrains Mono**. Huruf monospaced dengan bentuk angka nol berlubang/bertitik untuk mencegah kekeliruan pembacaan data penting.

### 3. Kontras Teks Berdasarkan Nilai Opasitas Slate (Bukan Hitam Pekat)
Teks tidak menggunakan warna hitam pekat `#000000` (untuk mencegah *vibration glare* di atas kanvas terang), melainkan:
* **Judul Utama & Angka Metrik:** `text-slate-900` (`#0f172a` — biru-arang gelap berkontras tinggi).
* **Label Kolom & Deskripsi:** `text-slate-500` (`#64748b` — abu-abu netral seimbang).
* **Badge & Sub-label:** `text-slate-400` dengan gaya huruf kapital berjarak renggang (`tracking-wider`).

### 4. Penerapan *Auto-DPI Normalizer*
Pada tag `<head>` file template utama, terdapat skrip yang mendeteksi skala layar monitor:
```javascript
var targetZoom = 1.25 / dpr;
document.documentElement.style.zoom = targetZoom;
```
Skrip ini mengunci kepadatan piksel (*visual density*) agar browser merender antarmuka pada skala optimal, menghindari efek peregangan piksel kabur (*pixel blur*) yang umum terjadi pada laptop dengan penskalaan layar bawaan 125%–150%.

